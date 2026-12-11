export const uid = () => crypto.randomUUID();
export const dateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function parseRanges(text) {
  const ranges = text
    .replaceAll("〜", "-")
    .replaceAll("～", "-")
    .replaceAll("、", ",")
    .split(",")
    .map((part) => {
      const match = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
      if (!match)
        throw new Error("範囲は「1-20, 31-40」の形で入力してください。");
      const start = Number(match[1]),
        end = Number(match[2] || match[1]);
      if (start < 1 || end < start)
        throw new Error("範囲の開始と終了を確認してください。");
      return [start, end];
    });
  return ranges;
}
export const inRanges = (number, ranges) =>
  ranges.some(([start, end]) => number >= start && number <= end);
export function selectCards(
  state,
  parts,
  scope,
  filter = "all",
  threshold = 1,
) {
  return parts
    .flatMap((part) => {
      const deck = state.decks.find((d) => d.id === part.deckId);
      if (!deck) return [];
      return deck.cards
        .filter((card) => {
          const mark = state.marks[scope]?.[deck.id]?.[card.id] || {
            circle: 0,
            cross: 0,
          };
          return (
            inRanges(card.number, part.ranges) &&
            (filter === "all" ||
              (filter === "circle"
                ? mark.circle <= threshold
                : mark.cross >= threshold))
          );
        })
        .sort((a, b) => a.number - b.number)
        .map((card) => ({ deckId: deck.id, cardId: card.id }));
    })
    .filter(
      (item, index, all) =>
        all.findIndex(
          (x) => x.deckId === item.deckId && x.cardId === item.cardId,
        ) === index,
    );
}
function validateId(id) {
  if (["__proto__", "prototype", "constructor"].includes(id))
    throw new Error("このIDは使用できません。");
  return id;
}
export function validateDeck(raw) {
  if (
    !raw ||
    typeof raw.name !== "string" ||
    !raw.name.trim() ||
    !Array.isArray(raw.cards) ||
    !raw.cards.length
  )
    throw new Error("教材名と１件以上のcardsが必要です。");
  const ids = new Set(),
    numbers = new Set();
  const cards = raw.cards.map((card, index) => {
    const number = card.number ?? index + 1;
    if (!Number.isInteger(number) || number < 1 || numbers.has(number))
      throw new Error("番号は重複のない正の整数にしてください。");
    numbers.add(number);
    if (
      typeof card.question !== "string" ||
      !card.question.trim() ||
      typeof card.answer !== "string" ||
      !card.answer.trim()
    )
      throw new Error(`${number}番の問題または正解がありません。`);
    const id = validateId(
      typeof card.id === "string" && card.id ? card.id : uid(),
    );
    if (ids.has(id)) throw new Error("カードIDが重複しています。");
    ids.add(id);
    for (const key of ["choices", "distractors"]) {
      if (
        card[key] !== undefined &&
        (!Array.isArray(card[key]) ||
          !card[key].every((x) => typeof x === "string" && x.trim()))
      )
        throw new Error(`${number}番の${key}は文字列の配列にしてください。`);
    }
    return {
      id,
      number,
      question: card.question,
      answer: card.answer,
      explanation: String(card.explanation || ""),
      related: String(card.related || ""),
      choices: card.choices || [],
      distractors: card.distractors || [],
    };
  });
  const cover =
    typeof raw.cover === "string" &&
    /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(raw.cover)
      ? raw.cover
      : "";
  const imports = Array.isArray(raw.imports)
    ? raw.imports
    : raw.coverage
      ? [raw.coverage]
      : [];
  if (
    imports.some(
      (part) =>
        !part ||
        !Number.isInteger(part.start) ||
        !Number.isInteger(part.end) ||
        part.start < 1 ||
        part.end < part.start ||
        (part.pages !== undefined && typeof part.pages !== "string"),
    )
  )
    throw new Error("取り込み範囲を確認してください。");
  return {
    id: validateId(typeof raw.id === "string" && raw.id ? raw.id : uid()),
    name: raw.name.trim(),
    mode: raw.mode === "choice" ? "choice" : "flash",
    cover,
    cards,
    imports,
  };
}
export function mergeDeck(existing, incoming) {
  const merged = structuredClone(existing);
  const byId = new Map(merged.cards.map((card) => [card.id, card]));
  const byNumber = new Map(merged.cards.map((card) => [card.number, card]));
  let added = 0;
  let skipped = 0;
  for (const card of incoming.cards) {
    const sameId = byId.get(card.id);
    const sameNumber = byNumber.get(card.number);
    if (sameId || sameNumber) {
      if (
        sameId &&
        sameNumber === sameId &&
        sameId.question === card.question &&
        sameId.answer === card.answer
      ) {
        skipped++;
        continue;
      }
      throw new Error(
        `${card.number}番は既存の問題と重複しています。番号と内容を確認してください。`,
      );
    }
    merged.cards.push(card);
    byId.set(card.id, card);
    byNumber.set(card.number, card);
    added++;
  }
  merged.cards.sort((a, b) => a.number - b.number);
  if (added)
    merged.imports = [...(merged.imports || []), ...(incoming.imports || [])];
  return { deck: merged, added, skipped };
}

export function choicesFor(card, alternate) {
  const candidates = [
    ...new Set(alternate ? card.distractors : card.choices),
  ].filter((x) => x !== card.answer);
  if (candidates.length < 3) return [];
  const wrong = alternate
    ? shuffle(candidates).slice(0, 3)
    : candidates.slice(0, 3);
  if (
    !alternate &&
    card.choices.length === 4 &&
    card.choices.includes(card.answer) &&
    new Set(card.choices).size === 4
  )
    return [...card.choices];
  return shuffle([card.answer, ...wrong]);
}
export function studyChoices(card, mode, alternate = false) {
  if (mode !== "choice") return [];
  // A written-answer card must never become a multiple-choice question just
  // because extra distractors were imported for it.
  if (
    card.choices.length !== 4 ||
    new Set(card.choices).size !== 4 ||
    !card.choices.includes(card.answer)
  ) return null;
  const choices = choicesFor(card, alternate);
  return choices.length === 4 ? choices : null;
}
export function mergeMarks(state, payload) {
  if (
    payload.version !== 1 ||
    payload.type !== "marks" ||
    !Array.isArray(payload.decks) ||
    !payload.marks ||
    typeof payload.marks !== "object"
  )
    throw new Error("○×データの形式を確認してください。");
  const draft = structuredClone(state);
  const known = new Set(draft.decks.map((d) => d.id));
  let updated = 0,
    skipped = 0;
  for (const deck of payload.decks) {
    if (!known.has(deck.id)) {
      skipped++;
      continue;
    }
    const target = draft.decks.find((d) => d.id === deck.id);
    const cardIds = new Set(target.cards.map((c) => c.id));
    for (const [scope, decks] of Object.entries(payload.marks)) {
      if (!decks || typeof decks !== "object")
        throw new Error("○×の内容が不正です。");
      if (scope !== "library" && !scope.startsWith("test:"))
        throw new Error("保存先が不正です。");
      for (const [cardId, mark] of Object.entries(decks[deck.id] || {})) {
        if (!cardIds.has(cardId)) continue;
        if (
          !mark ||
          !Number.isInteger(mark.circle) ||
          mark.circle < 0 ||
          mark.circle > 3 ||
          !Number.isInteger(mark.cross) ||
          mark.cross < 0 ||
          mark.cross > 4
        )
          throw new Error("○は0〜3、×は0〜4で指定してください。");
        draft.marks[scope] ??= {};
        draft.marks[scope][deck.id] ??= {};
        draft.marks[scope][deck.id][cardId] = mark;
        updated++;
      }
    }
  }
  // Schedule metadata keeps imported test-specific marks accessible on the other device.
  for (const test of payload.tests || []) {
    if (draft.tests.some((t) => t.id === test.id)) continue;
    if (
      typeof test.id !== "string" ||
      !["quiz", "exam"].includes(test.type) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(test.date) ||
      typeof test.name !== "string" ||
      !Array.isArray(test.parts)
    )
      throw new Error("テスト情報が不正です。");
    const parts = test.parts.filter((p) => known.has(p.deckId));
    if (
      !parts.every(
        (p) =>
          Array.isArray(p.ranges) &&
          p.ranges.every(
            (r) =>
              Array.isArray(r) &&
              r.length === 2 &&
              r.every(Number.isInteger) &&
              r[0] > 0 &&
              r[1] >= r[0],
          ),
      )
    )
      throw new Error("テスト範囲が不正です。");
    if (parts.length) draft.tests.push({ ...test, parts });
  }
  return { state: draft, updated, skipped };
}
export function sampleState() {
  const words = [
    ["discover", "発見する"],
    ["improve", "改善する"],
    ["remember", "覚えている"],
    ["prepare", "準備する"],
    ["continue", "続ける"],
    ["connect", "つなぐ"],
    ["describe", "説明する"],
    ["achieve", "達成する"],
  ];
  const decks = [
    validateDeck({
      id: "sample-english",
      name: "英単語の小さなノート",
      cards: words.map(([question, answer], i) => ({
        id: `en-${i}`,
        number: i + 1,
        question,
        answer,
        explanation: `例文を思い浮かべながら、${answer}という意味を確認しましょう。`,
      })),
    }),
    validateDeck({
      id: "sample-kanji",
      name: "漢字をたしかめる",
      cards: [
        ["研鑽", "けんさん"],
        ["示唆", "しさ"],
        ["遵守", "じゅんしゅ"],
        ["推敲", "すいこう"],
      ].map(([question, answer], i) => ({
        id: `ja-${i}`,
        number: i + 1,
        question,
        answer,
      })),
    }),
    validateDeck({
      id: "sample-grammar",
      name: "英文法の基礎",
      mode: "choice",
      cards: [
        {
          id: "gr-1",
          number: 1,
          question: "She ____ to school every day.",
          answer: "goes",
          choices: ["go", "goes", "going", "gone"],
          distractors: ["go", "going", "gone", "went"],
          explanation: "主語が三人称単数、現在の習慣なので goes を使います。",
        },
        {
          id: "gr-2",
          number: 2,
          question: "I have lived here ____ 2020.",
          answer: "since",
          choices: ["for", "since", "during", "until"],
          distractors: ["for", "during", "until", "from"],
          explanation: "継続の起点には since を使います。",
        },
      ],
    }),
  ];
  return { version: 1, decks, tests: [], marks: {}, sessions: {} };
}
