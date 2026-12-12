import {
  uid,
  dateKey,
  shuffle,
  parseRanges,
  selectCards,
  validateDeck,
  mergeDeck,
  choicesFor,
  studyChoices,
  mergeMarks,
  sampleState,
} from "./model.js";
const app = document.querySelector("#app");
const modal = document.querySelector("#modal");
const buildVersion = "__BUILD_VERSION__";
let publishedVersion = null;
const versionText = () =>
  `版 ${buildVersion === ["__BUILD", "_VERSION__"].join("") ? "開発版" : buildVersion}${publishedVersion && publishedVersion !== buildVersion ? ` · 新版 ${publishedVersion}` : publishedVersion ? " · 最新" : ""}`;
function updateVersionText() {
  document.querySelector("#version-status")?.replaceChildren(versionText());
}
async function checkVersion() {
  try {
    const response = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data.version === "string") publishedVersion = data.version;
    updateVersionText();
  } catch {
    // The current version remains visible while studying offline.
    publishedVersion = null;
    updateVersionText();
  }
}
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const db = await new Promise((resolve, reject) => {
  const request = indexedDB.open("yohaku-study", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("app");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const saved = await new Promise((resolve, reject) => {
  const request = db.transaction("app").objectStore("app").get("state");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let state = saved || sampleState();
let theme = localStorage.getItem("yohaku-theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
let tab = "library",
  active = null,
  revealed = false,
  selectedAnswer = null;
let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let pendingImport = null;
let importTarget = "auto";
let saving = Promise.resolve();
function save() {
  const snapshot = structuredClone(state);
  saving = saving
    .catch(() => {})
    .then(
      () =>
        new Promise((resolve, reject) => {
          const transaction = db.transaction("app", "readwrite");
          transaction.objectStore("app").put(snapshot, "state");
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        }),
    );
  saving.catch(() =>
    toast(
      "保存できませんでした。空き容量を確認して、データを書き出してください。",
    ),
  );
  return saving;
}
if (!saved) await save();
function toast(message) {
  if (modal.open) {
    let feedback = modal.querySelector(".feedback");
    if (!feedback) {
      feedback = document.createElement("p");
      feedback.className = "feedback";
      feedback.setAttribute("role", "status");
      modal.append(feedback);
    }
    feedback.textContent = message;
  }
  const el = document.querySelector("#toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 4500);
}
function showDialog(content) {
  modal.innerHTML = `<button class="close" data-action="close" aria-label="閉じる">×</button>${content}`;
  if (!modal.open) modal.showModal();
}
const formatRanges = (ranges) =>
  ranges.map(([a, b]) => (a === b ? a : `${a}〜${b}`)).join("、");
const deckById = (id) => state.decks.find((d) => d.id === id);
const dateLabel = (value) =>
  new Date(value + "T00:00:00").toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
function partsFor(key) {
  if (key.startsWith("test:"))
    return state.tests.find((t) => t.id === key.slice(5)).parts;
  const deck = deckById(key.slice(5));
  return [
    {
      deckId: deck.id,
      ranges: [
        [
          Math.min(...deck.cards.map((c) => c.number)),
          Math.max(...deck.cards.map((c) => c.number)),
        ],
      ],
    },
  ];
}
function titleFor(key) {
  return key.startsWith("test:")
    ? state.tests.find((t) => t.id === key.slice(5)).name
    : deckById(key.slice(5)).name;
}
function scopeFor(key) {
  return key.startsWith("test:") ? key : "library";
}
function shell(content, studying = false) {
  if (studying) {
    app.innerHTML = `<main class="study-main">${content}<small id="version-status" class="version-status">${versionText()}</small></main>`;
    return;
  }
  app.innerHTML = `<aside><a class="brand" href="./">余白<span>学習ノート</span></a><nav>${[
    ["library", "▤", "一覧"],
    ["quiz", "✓", "小テスト"],
    ["exam", "▧", "定期テスト"],
    ["calendar", "▦", "カレンダー"],
  ]
    .map(
      ([id, icon, label]) =>
        `<button data-action="tab" data-tab="${id}" class="${tab === id ? "current" : ""}"><span aria-hidden="true">${icon}</span>${label}</button>`,
    )
    .join(
      "",
    )}</nav><div class="sidebar-bottom"><button data-action="theme" aria-label="表示色を切り替える">${theme === "dark" ? "☀ 明るい色にする" : "☾ 黒い色にする"}</button><button data-action="transfer">⇄ データを移す</button><small id="connection">端末に保存して学習</small></div></aside><main>${content}</main>`;
}
function render() {
  if (active) return renderStudy();
  const titles = {
    library: ["あなたのペースで、ひとつずつ。", "教材一覧"],
    quiz: ["次のテストに向けて。", "小テスト"],
    exam: ["少しずつ積み重ねよう。", "定期テスト"],
    calendar: ["学ぶ予定を、見渡そう。", "カレンダー"],
  };
  shell(
    `<header><div><p class="eyebrow">${titles[tab][0]}</p><h1>${titles[tab][1]}</h1><small id="version-status" class="version-status">${versionText()}</small></div><div class="header-actions"><button class="theme-header" data-action="theme" aria-label="表示色を切り替える">${theme === "dark" ? "☀ 明るい色" : "☾ 黒い色"}</button><button class="primary" data-action="${tab === "library" ? "import" : "new-test"}">＋ ${tab === "library" ? "教材を追加" : "テストを登録"}</button></div></header>${tab === "library" ? libraryView() : tab === "calendar" ? calendarView() : testsView()}`,
  );
}
function deckCard(deck, index) {
  const key = "deck:" + deck.id;
  return `<article class="deck-card tone-${index % 4}" ${deck.cover ? `style="background-image:linear-gradient(90deg,rgba(255,255,255,.94),rgba(255,255,255,.72)),url('${deck.cover}')"` : ""}><div class="book-mark">${deck.mode === "choice" ? "選択問題" : "暗記カード"}</div><div class="card-body"><h2>${escape(deck.name)}</h2><button class="condition" data-action="configure" data-key="${escape(key)}">${deck.cards.length}問 · 全範囲 · 絞り込みなし <span>調整 ↗</span></button><p class="muted">${deck.mode === "choice" ? "選んで答える" : "タップして答えを確認"}${deck.imports?.length ? ` · 取込済み ${deck.imports.map((part) => `${part.start}〜${part.end}`).join("、")}` : ""}</p></div><div class="card-actions"><button class="study-button" data-action="quick-start" data-key="${escape(key)}" aria-label="${escape(deck.name)}を学習">学習する →</button>${state.sessions[key] ? `<button data-action="resume" data-key="${escape(key)}">続きから</button>` : ""}<button class="subtle" data-action="deck-edit" data-id="${escape(deck.id)}">教材設定</button></div></article>`;
}
function libraryView() {
  return `<section class="welcome"><div><span class="eyebrow">今日の学び</span><h2>覚える時間に、<br>少しの余白を。</h2><p>範囲を選んで、さっそく始めましょう。</p></div><div class="paper-stack" aria-hidden="true"><div class="paper back"></div><div class="paper front">remember<small>覚えている</small><span>○ ○ ○</span></div></div></section><div class="section-heading"><h2>すべての教材 <span>${state.decks.length}</span></h2><button data-action="transfer">インポート・エクスポート ↗</button></div><div class="deck-list">${state.decks.map(deckCard).join("")}</div><p class="footnote">最初の３冊はオリジナルのサンプル教材です。自分の教材を追加して使えます。</p>`;
}
function testCard(test) {
  const key = "test:" + test.id;
  return `<article class="test-card"><div class="test-date">${dateLabel(test.date)}</div><div class="card-body"><h2>${escape(test.name)}</h2>${test.parts.map((p) => `<p>${escape(deckById(p.deckId)?.name || "未登録教材")} <strong>${formatRanges(p.ranges)}</strong></p>`).join("")}<button class="condition" data-action="configure" data-key="${escape(key)}">全範囲 · 絞り込みなし · 順番に <span>調整 ↗</span></button></div><div class="card-actions"><button class="study-button" data-action="quick-start" data-key="${escape(key)}">学習する →</button>${state.sessions[key] ? `<button data-action="resume" data-key="${escape(key)}">続きから</button>` : ""}<button class="subtle" data-action="edit-test" data-id="${escape(test.id)}">予定を編集</button></div></article>`;
}
function testsView() {
  const all = state.tests
    .filter((t) => t.type === tab)
    .sort((a, b) => a.date.localeCompare(b.date));
  const future = all.filter((t) => t.date >= dateKey()),
    past = all.filter((t) => t.date < dateKey());
  return `<p class="intro">日付の近いテストから表示します。○×はテストごとに保存されます。</p>${future.length ? future.map(testCard).join("") : '<div class="empty">予定されているテストはありません。<br>日付と範囲を登録すると、ここからすぐに学習できます。</div>'}${past.length ? `<details class="past"><summary>過去のテスト (${past.length})</summary>${past.reverse().map(testCard).join("")}</details>` : ""}`;
}
function calendarView() {
  const year = month.getFullYear(),
    m = month.getMonth(),
    first = new Date(year, m, 1).getDay(),
    days = new Date(year, m + 1, 0).getDate();
  return `<div class="month-heading"><button data-action="month" data-delta="-1" aria-label="前月">←</button><h2>${year}年 ${m + 1}月</h2><button data-action="month" data-delta="1" aria-label="翌月">→</button></div><div class="calendar">${["日", "月", "火", "水", "木", "金", "土"].map((d) => `<div class="weekday">${d}</div>`).join("")}${'<div class="blank"></div>'.repeat(first)}${Array.from(
    { length: days },
    (_, i) => {
      const date = dateKey(new Date(year, m, i + 1));
      return `<div class="day ${date === dateKey() ? "today" : ""}"><button class="day-number" data-action="new-test" data-date="${date}" aria-label="${date}にテストを登録">${i + 1}</button>${state.tests
        .filter((t) => t.date === date)
        .map(
          (t) =>
            `<button class="event ${t.type}" data-action="configure" data-key="test:${escape(t.id)}">${escape(t.name)}</button>`,
        )
        .join("")}</div>`;
    },
  ).join(
    "",
  )}</div><p class="footnote">日付をタップしてテストを登録できます。</p>`;
}
function optionGroup(name, label, choices, selected = choices[0][0]) {
  return `<fieldset class="option-group"><legend>${label}</legend><div class="option-buttons">${choices.map(([value, text]) => `<label><input type="radio" name="${name}" value="${value}" ${value === selected ? "checked" : ""}><span>${text}</span></label>`).join("")}</div></fieldset>`;
}
function configure(key) {
  const parts = partsFor(key);
  showDialog(
    `<h2>${escape(titleFor(key))}</h2><p class="muted">新しく始める範囲と出題方法</p><form id="study-form" data-key="${escape(key)}">${parts.map((p, i) => `<fieldset><legend>${escape(deckById(p.deckId).name)}</legend>${p.ranges.map(([a, b], j) => `<div class="range-row" data-part="${i}" data-range="${j}"><label><input type="checkbox" checked class="include-range"> ${a}〜${b}を含める</label><div class="range-values"><label>開始 <input type="number" class="range-start" min="${a}" max="${b}" value="${a}" required></label><label>終了 <input type="number" class="range-end" min="${a}" max="${b}" value="${b}" required></label></div><input aria-label="開始番号のスライダー" type="range" class="slider-start" min="${a}" max="${b}" value="${a}"><input aria-label="終了番号のスライダー" type="range" class="slider-end" min="${a}" max="${b}" value="${b}"></div>`).join("")}</fieldset>`).join("")}${optionGroup(
      "filter",
      "○×で絞り込む",
      [
        ["all", "すべて"],
        ["circle", "○で絞る"],
        ["cross", "×で絞る"],
      ],
    )}${optionGroup(
      "threshold",
      "○の数が１以下",
      [
        ["0", "０"],
        ["1", "１"],
        ["2", "２"],
        ["3", "３"],
        ["4", "４"],
      ],
      "1",
    )}${optionGroup("order", "出題順", [
      ["ordered", "順番に"],
      ["random", "ランダム"],
    ])}<div class="form-grid compact-settings"><label>学習形式<select name="mode"><option value="default">教材の設定</option><option value="flash">答えをめくる（全問）</option><option value="choice">四択（対応問題だけ）</option></select></label><label>四択の選択肢<select name="alternate"><option value="original">教材通り</option><option value="random">追加候補から選ぶ</option></select></label></div><p class="muted">四択では元の選択肢が４つある問題だけ出題します。追加候補から選ぶ場合、候補が足りない問題も除外します。答えをめくる形式では穴埋めも含めて全問出題します。</p><button class="primary wide">新しく始める</button></form>${state.sessions[key] ? `<button class="wide" data-action="resume" data-key="${escape(key)}">保存した続きから再開</button>` : ""}`,
  );
  syncFilterControls();
}
function syncFilterControls() {
  const form = document.querySelector("#study-form");
  if (!form) return;
  const filter = form.querySelector('input[name="filter"]:checked').value;
  const fieldset = form
    .querySelector('input[name="threshold"]')
    .closest("fieldset");
  fieldset.hidden = filter === "all";
  fieldset.querySelector("legend").textContent =
    filter === "circle" ? "○の数がいくつ以下" : "×の数がいくつ以上";
  for (const input of fieldset.querySelectorAll("input"))
    input.closest("label").hidden =
      (filter === "circle" && input.value === "4") ||
      (filter === "cross" && input.value === "0");
  const checked = fieldset.querySelector('input[name="threshold"]:checked');
  if (checked.closest("label").hidden)
    fieldset.querySelector('input[name="threshold"][value="1"]').checked = true;
}
function start(
  key,
  parts,
  options = {
    filter: "all",
    threshold: 1,
    order: "ordered",
    mode: "default",
    alternate: "original",
  },
) {
  let items = selectCards(
    state,
    parts,
    scopeFor(key),
    options.filter,
    Number(options.threshold),
  );
  items = items.map((item) => {
    const deck = deckById(item.deckId),
      card = deck.cards.find((c) => c.id === item.cardId);
    const mode = options.mode === "default" ? deck.mode : options.mode;
    return {
      ...item,
      choices: studyChoices(card, mode, options.alternate === "random"),
    };
  }).filter((item) => item.choices !== null);
  if (!items.length) {
    toast("条件に合う問題がありません。四択では選択肢のある問題だけ出題します。範囲や学習形式を確認してください。");
    return;
  }
  if (options.order === "random") items = shuffle(items);
  state.sessions[key] = { items, index: 0, seen: [], parts, options };
  active = key;
  revealed = false;
  selectedAnswer = null;
  save();
  modal.close();
  render();
}
function markControls(item, scope, previous = false) {
  const mark = state.marks[scope]?.[item.deckId]?.[item.cardId] || {
    circle: 0,
    cross: 0,
  };
  return `<div class="marks" aria-label="${previous ? "前の問題" : "今の問題"}の印">${[
    ["circle", "○", 3],
    ["cross", "×", 4],
  ]
    .map(
      ([type, symbol, max]) =>
        `<div class="mark-row ${type}"><span>${symbol}の数</span>${Array.from({ length: max }, (_, i) => `<button class="mark ${i < mark[type] ? "filled" : ""}" data-action="mark" data-type="${type}" data-value="${i + 1}" data-previous="${previous}" aria-label="${previous ? "前の問題の" : ""}${symbol}${i + 1}" aria-pressed="${mark[type] === i + 1}">${i < mark[type] ? "■" : "□"}</button>`).join("")}</div>`,
    )
    .join("")}</div>`;
}
function renderStudy() {
  const session = state.sessions[active];
  const item = session.items[session.index];
  const deck = deckById(item.deckId);
  const card = deck.cards.find((candidate) => candidate.id === item.cardId);
  const seen = session.seen.length;
  const total = session.items.length;
  const choiceButtons = item.choices
    .map(
      (choice, index) =>
        `<button data-action="answer" data-choice="${index}" class="${revealed && choice === card.answer ? "correct" : ""} ${selectedAnswer === index && choice !== card.answer ? "incorrect" : ""}" ${revealed ? "disabled" : ""}>${escape(choice)}</button>`,
    )
    .join("");
  const answer = revealed
    ? `<div class="answer"><span>${selectedAnswer !== null ? (item.choices[selectedAnswer] === card.answer ? "正解" : "答えを確認") : "答え"}</span><h2>${escape(card.answer)}</h2>${card.explanation ? `<p>${escape(card.explanation)}</p>` : ""}${card.related ? `<p class="related">関連 · ${escape(card.related)}</p>` : ""}</div>`
    : "";
  const advanceAction = revealed || item.choices.length ? "next" : "reveal";
  const advanceLabel =
    revealed || item.choices.length
      ? session.index === total - 1
        ? "学習を終える"
        : "次の問題 →"
      : "タップして答えを見る";
  const previousItem = session.index > 0 ? session.items[session.index - 1] : null;
  const previousCard = previousItem
    ? deckById(previousItem.deckId).cards.find((candidate) => candidate.id === previousItem.cardId)
    : null;
  shell(
    `<div class="study-layout"><div class="study-top"><button data-action="leave">← 学習を中断</button><span>${escape(titleFor(active))}</span><span>${session.index + 1} / ${total}</span></div><div class="study-progress"><span>残り${total - seen}問</span><progress value="${seen}" max="${total}" aria-label="学習の進捗"></progress></div><section class="flashcard"><p class="eyebrow">${escape(deck.name)} · ${card.number}</p><h1>${escape(card.question)}</h1>${item.choices.length && !revealed ? `<div class="choices">${choiceButtons}</div>` : answer}<button class="study-advance" data-action="${advanceAction}" ${item.choices.length && !revealed ? "disabled" : ""}>${item.choices.length && !revealed ? "答えを選んでください" : advanceLabel}</button></section><div class="study-tools"><div class="study-heading">${markControls(item, scopeFor(active))}</div>${previousItem ? `<div class="previous-inline" id="previous-controls"><span>前の問題 · ${previousCard.number}</span>${markControls(previousItem, scopeFor(active), true)}</div>` : ""}<div class="study-bottom"><button data-action="previous" ${session.index === 0 ? "disabled" : ""}>← 前の問題</button></div></div></div>`,
    true,
  );
}
function reveal(choice = null) {
  const session = state.sessions[active];
  revealed = true;
  selectedAnswer = choice;
  if (!session.seen.includes(session.index)) session.seen.push(session.index);
  save();
  render();
}
function testEditor(id, date) {
  const test = state.tests.find((t) => t.id === id);
  showDialog(
    `<h2>${test ? "テストを編集" : "テストを登録"}</h2><form id="test-form" data-id="${escape(id || "")}"><label>テスト名<input name="name" required value="${escape(test?.name || "")}" placeholder="例：月曜日の英単語テスト"></label><div class="form-grid"><label>日付<input type="date" name="date" required value="${test?.date || date || dateKey()}"></label><label>種類<select name="type"><option value="quiz" ${(test?.type || tab) === "quiz" ? "selected" : ""}>小テスト</option><option value="exam" ${(test?.type || tab) === "exam" ? "selected" : ""}>定期テスト</option></select></label></div><p>教材を選び、範囲を入力してください。飛び飛びの範囲も１つのテストにまとまります。</p>${state.decks
      .map((deck) => {
        const part = test?.parts.find((p) => p.deckId === deck.id);
        return `<fieldset><label><input type="checkbox" name="deck" value="${escape(deck.id)}" ${part ? "checked" : ""}> ${escape(deck.name)}</label><input aria-label="${escape(deck.name)}の範囲" name="range-${escape(deck.id)}" value="${part ? formatRanges(part.ranges) : `${Math.min(...deck.cards.map((c) => c.number))}-${Math.max(...deck.cards.map((c) => c.number))}`}" placeholder="1-20, 31-40"></fieldset>`;
      })
      .join("")}<button class="primary wide">予定を保存</button></form>`,
  );
}
const template = {
  version: 1,
  type: "decks",
  warnings: [],
  decks: [
    {
      id: "my-book-001",
      name: "自分の単語帳",
      mode: "flash",
      coverage: { start: 1, end: 1, pages: "p.12" },
      cards: [
        {
          id: "word-001",
          number: 1,
          question: "example",
          answer: "例",
          explanation: "右ページにある対応番号の解説を、改行を保って入力",
          related: "",
          choices: [],
          distractors: [],
        },
      ],
    },
  ],
};
function importDialog() {
  pendingImport = null;
  importTarget = "auto";
  showDialog(
    `<h2>教材をインポート</h2><p>JSONを貼り付けるか、ファイルを選んでください。少しずつ同じ教材へ追加できます。</p><button class="ai-guide-button" data-action="format-guide">AIに渡す指示文を見る・コピーする →</button><button data-action="template">JSONの見本を入れる</button><form id="import-form"><label>JSONデータ<textarea name="json" rows="9" required placeholder='{"version":1,"type":"decks","decks":[…]}'></textarea></label><label>ファイルから読み込む<input type="file" accept=".json,application/json" data-file="import"></label><label>追加先<select name="target"><option value="auto">JSONの教材IDで自動判定</option>${state.decks.map((deck) => `<option value="${escape(deck.id)}">${escape(deck.name)}に追加</option>`).join("")}</select></label><label>学習形式<select name="mode"><option value="preserve">データの設定を使う</option><option value="flash">暗記カード</option><option value="choice">四択</option></select></label><button class="primary wide">内容を確認</button></form><div id="import-preview"></div>`,
  );
}
function transferDialog() {
  showDialog(
    `<h2>データを移す</h2><p>○×は文字列やファイルで、教材はファイルで移せます。</p><form id="export-form"><label>対象教材<select name="deck"><option value="all">すべての教材</option>${state.decks.map((d) => `<option value="${escape(d.id)}">${escape(d.name)}</option>`).join("")}</select></label><label>内容<select name="type"><option value="marks">○×の記録</option><option value="decks">教材データ（画像を含む）</option></select></label><button class="primary">ファイルに書き出す</button><button type="button" data-action="export-string">○×の文字列を作る</button><textarea id="export-text" rows="3" hidden readonly aria-label="書き出した文字列"></textarea></form><hr><form id="marks-form"><label>○×の文字列またはJSON<textarea name="json" rows="4" required></textarea></label><label>○×ファイル<input type="file" accept=".json,application/json" data-file="marks"></label><p class="muted">同じ教材・カードのIDで照合します。未登録教材はスキップします。テストごとの印には、対応するテストの名前・日付・範囲も含まれます。</p><button>取り込み内容を確認</button></form><button class="wide" data-action="import">教材を取り込む</button></div>`,
  );
}
function exportPayload(form) {
  const data = new FormData(form),
    decks = state.decks.filter(
      (d) => data.get("deck") === "all" || d.id === data.get("deck"),
    );
  if (data.get("type") === "decks") return { version: 1, type: "decks", decks };
  const ids = new Set(decks.map((d) => d.id));
  const marks = Object.fromEntries(
    Object.entries(state.marks).map(([scope, values]) => [
      scope,
      Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id))),
    ]),
  );
  return {
    version: 1,
    type: "marks",
    decks: decks.map(({ id, name }) => ({ id, name })),
    marks,
    tests: state.tests
      .filter((t) => t.parts.some((p) => ids.has(p.deckId)))
      .map((t) => ({ ...t, parts: t.parts.filter((p) => ids.has(p.deckId)) })),
  };
}
function download(payload) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `yohaku-${payload.type}-${dateKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function deckEditor(id) {
  const deck = deckById(id);
  showDialog(
    `<h2>教材設定</h2><form id="deck-form" data-id="${escape(id)}"><label>教材名<input name="name" value="${escape(deck.name)}" required></label><label>標準の学習形式<select name="mode"><option value="flash" ${deck.mode === "flash" ? "selected" : ""}>暗記カード</option><option value="choice" ${deck.mode === "choice" ? "selected" : ""}>四択</option></select></label><label>表紙画像<input type="file" name="cover" accept="image/png,image/jpeg,image/webp"></label><button class="primary wide">保存</button></form><button class="danger wide" data-action="delete-deck" data-id="${escape(id)}">教材を削除</button>`,
  );
}
async function handleAction(button) {
  const action = button.dataset.action,
    key = button.dataset.key;
  if (action === "close") modal.close();
  if (action === "theme") {
    theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("yohaku-theme", theme);
    render();
  }
  if (action === "tab") {
    active = null;
    tab = button.dataset.tab;
    render();
  }
  if (action === "import") importDialog();
  if (action === "delete-deck") {
    const deck = deckById(button.dataset.id);
    showDialog(
      `<h2>${escape(deck.name)}を削除</h2><p>この教材の問題、○×、学習途中の記録を削除します。この教材だけを使うテスト予定も削除されます。</p><p>残したい場合は先にデータ移行画面で書き出してください。</p><button class="danger wide" data-action="confirm-delete-deck" data-id="${escape(deck.id)}">教材を削除する</button>`,
    );
  }
  if (action === "confirm-delete-deck") {
    const id = button.dataset.id;
    state.decks = state.decks.filter((deck) => deck.id !== id);
    for (const scope of Object.values(state.marks)) delete scope[id];
    for (const [key, session] of Object.entries(state.sessions))
      if (session.items.some((item) => item.deckId === id))
        delete state.sessions[key];
    const removedTests = state.tests.filter((test) =>
      test.parts.every((part) => part.deckId === id),
    );
    state.tests = state.tests
      .filter((test) => !removedTests.includes(test))
      .map((test) => ({
        ...test,
        parts: test.parts.filter((part) => part.deckId !== id),
      }));
    for (const test of removedTests) {
      delete state.marks["test:" + test.id];
      delete state.sessions["test:" + test.id];
    }
    delete state.sessions["deck:" + id];
    await save();
    modal.close();
    render();
    toast("教材を削除しました。");
  }
  if (action === "transfer") transferDialog();
  if (action === "configure") configure(key);
  if (action === "quick-start") start(key, partsFor(key));
  if (action === "resume") {
    active = key;
    revealed = false;
    selectedAnswer = null;
    modal.close();
    render();
  }
  if (action === "new-test") testEditor(null, button.dataset.date);
  if (action === "edit-test") testEditor(button.dataset.id);
  if (action === "deck-edit") deckEditor(button.dataset.id);
  if (action === "month") {
    month = new Date(
      month.getFullYear(),
      month.getMonth() + Number(button.dataset.delta),
      1,
    );
    render();
  }
  if (action === "leave") {
    active = null;
    await save();
    render();
  }
  if (action === "reveal") reveal();
  if (action === "answer") reveal(Number(button.dataset.choice));
  if (action === "previous") {
    state.sessions[active].index--;
    revealed = false;
    selectedAnswer = null;
    save();
    render();
  }
  if (action === "next") {
    const session = state.sessions[active];
    if (session.index < session.items.length - 1) {
      session.index++;
      revealed = false;
      selectedAnswer = null;
      save();
      render();
    } else {
      const count = session.seen.length,
        total = session.items.length;
      active = null;
      await save();
      render();
      toast(`${count} / ${total}問を確認しました。おつかれさまでした。`);
    }
  }
  if (action === "mark") {
    const session = state.sessions[active],
      previous = button.dataset.previous === "true",
      item = session.items[session.index - (previous ? 1 : 0)],
      scope = scopeFor(active),
      type = button.dataset.type,
      value = Number(button.dataset.value);
    state.marks[scope] ??= {};
    state.marks[scope][item.deckId] ??= {};
    const mark = (state.marks[scope][item.deckId][item.cardId] ??= {
      circle: 0,
      cross: 0,
    });
    mark[type] = mark[type] === value ? 0 : value;
    save();
    if (previous)
      document.querySelector("#previous-controls .marks").outerHTML = markControls(
        item,
        scope,
        true,
      );
    else render();
  }
  if (action === "template")
    modal.querySelector("textarea").value = JSON.stringify(template, null, 2);
  if (action === "format-guide") {
    showDialog(
      `<h2>AIに教材を読み取ってもらう形式</h2><p>教材のページ画像やPDFを、利用するAIに渡します。下の指示文をコピーして一緒に送り、返ってきたJSONを「教材を追加」に貼り付けてください。</p><textarea readonly rows="11" id="ai-guide"></textarea><button data-action="copy-guide">指示文をコピー</button><p>問題番号・問題・正解は必須です。元から四択の問題だけ choices に４択を入れ、穴埋め・記述問題の choices と distractors は空にします。左の問題と右の解説を番号で照合し、説明を各問題のexplanationに入れます。読めない箇所はwarningsに残します。</p><button data-action="import" class="primary wide">教材を追加する</button>`,
    );
    modal.querySelector("#ai-guide").value =
      `教材の画像・PDFから問題と正解を正確に読み取り、JSONで出力してください。説明文やMarkdownのコード枠は付けないでください。
写真のように左ページが問題で右ページが解説なら、問題番号で必ず対応付けてください。各カードのexplanationには、右ページの同じ番号にある解説・和訳・正解の理由・語法・注意書き・例文を読み取れる限り省略せず入れ、改行も保ってください。説明を短く要約しないでください。別の問題の解説を混ぜないでください。
versionは1、typeはdecks。トップレベルのwarningsには読めない番号、答えや右ページの解説が見つからない番号を文字列の配列で書いてください。decksは教材の配列です。各教材に固定のid、name、mode（flashまたはchoice）、cardsを入れてください。四択と穴埋めが混在する教材のmodeはchoiceにしてください。今回作成した範囲をcoverage:{start:開始番号,end:終了番号,pages:"ページ範囲"}に書いてください。既存教材に追加するときは同じ教材idを使い、今回作った問題だけをcardsに入れてください。各カードには固定のid、number（整数）、question、answer、explanation、related、choices、distractorsを入れてください。元から四択の問題だけ、choicesに元の４択を正解も含めて順番通りに入れ、distractorsに追加の誤答候補があれば入れてください。穴埋め・記述問題は元の空欄をquestionに残し、answerに解答を入れ、choicesとdistractorsは空配列にしてください。穴埋めを勝手に四択へ変換しないでください。relatedには、教材に載っている関連語・派生語・類義語・反意語・熟語があれば「教材記載: ...」と書いてください。教材に載っていなくても記憶の助けになる確かな関連があれば、必要なカードだけ１〜２件を「AI補足: ...」と明記して加えてください。関連がないカードは空文字にしてください。読み取れない問題や確信のない関連を推測で作らず、該当番号と不明な内容をwarningsに書いてください。
以下を形式の見本にしてください。
${JSON.stringify(template, null, 2)}`;
  }
  if (action === "copy-guide") {
    await navigator.clipboard.writeText(modal.querySelector("#ai-guide").value);
    toast("指示文をコピーしました。");
  }
  if (action === "confirm-import") {
    if (!pendingImport) return;
    const changed = new Set();
    let added = 0;
    for (const incoming of pendingImport) {
      const targetId = importTarget === "auto" ? incoming.id : importTarget;
      const index = state.decks.findIndex((deck) => deck.id === targetId);
      if (index >= 0) {
        const result = mergeDeck(state.decks[index], incoming);
        state.decks[index] = result.deck;
        added += result.added;
        if (result.added) changed.add(targetId);
      } else {
        state.decks.push(incoming);
        added += incoming.cards.length;
      }
    }
    for (const [id, session] of Object.entries(state.sessions)) {
      if (session.items.some((item) => changed.has(item.deckId)))
        delete state.sessions[id];
    }
    await save();
    modal.close();
    render();
    toast(`${pendingImport.length}冊に${added}問を追加しました。`);
    pendingImport = null;
  }
  if (action === "export-string") {
    const form = document.querySelector("#export-form");
    form.elements.type.value = "marks";
    const payload = JSON.stringify(exportPayload(form));
    const bytes = new TextEncoder().encode(payload);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const out = document.querySelector("#export-text");
    out.hidden = false;
    out.value = "YHK1." + btoa(binary);
    out.select();
  }
  if (action === "confirm-marks") {
    state = pendingImport;
    pendingImport = null;
    await save();
    modal.close();
    render();
    toast("○×の記録を取り込みました。");
  }
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (button) handleAction(button).catch((error) => toast(error.message));
});
document.addEventListener("input", (event) => {
  if (event.target.name === "filter") syncFilterControls();
  const row = event.target.closest(".range-row");
  if (!row) return;
  const pairs = [
    ["slider-start", "range-start"],
    ["slider-end", "range-end"],
  ];
  for (const [slider, number] of pairs) {
    if (event.target.classList.contains(slider))
      row.querySelector("." + number).value = event.target.value;
    if (event.target.classList.contains(number))
      row.querySelector("." + slider).value = event.target.value;
  }
});
document.addEventListener("change", async (event) => {
  const kind = event.target.dataset.file;
  if (!kind) return;
  try {
    const file = event.target.files[0];
    if (file) {
      if (file.size > 20 * 1024 * 1024)
        throw new Error("ファイルは20MB以下にしてください。");
      document.querySelector(
        `#${kind === "import" ? "import" : "marks"}-form textarea`,
      ).value = await file.text();
    }
  } catch (error) {
    toast(error.message);
  }
});
document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target,
    data = new FormData(form);
  try {
    if (form.id === "study-form") {
      const original = partsFor(form.dataset.key),
        parts = original.map((p) => ({ ...p, ranges: [] }));
      for (const row of form.querySelectorAll(".range-row"))
        if (row.querySelector(".include-range").checked) {
          const a = Number(row.querySelector(".range-start").value),
            b = Number(row.querySelector(".range-end").value);
          if (a > b) throw new Error("開始番号は終了番号以下にしてください。");
          parts[Number(row.dataset.part)].ranges.push([a, b]);
        }
      if (data.get("filter") === "circle" && data.get("threshold") === "4")
        throw new Error("○は最大３つです。");
      start(form.dataset.key, parts, Object.fromEntries(data));
    }
    if (form.id === "test-form") {
      const parts = data.getAll("deck").map((deckId) => ({
        deckId,
        ranges: parseRanges(data.get("range-" + deckId)),
      }));
      if (!parts.length) throw new Error("教材を１つ以上選んでください。");
      for (const p of parts)
        for (const [a, b] of p.ranges)
          if (
            !deckById(p.deckId).cards.some(
              (c) => c.number >= a && c.number <= b,
            )
          )
            throw new Error("問題が含まれない範囲があります。");
      const test = {
        id: form.dataset.id || uid(),
        name: data.get("name").trim(),
        date: data.get("date"),
        type: data.get("type"),
        parts,
      };
      if (!test.name) throw new Error("テスト名を入力してください。");
      const index = state.tests.findIndex((t) => t.id === test.id);
      if (index >= 0) state.tests[index] = test;
      else state.tests.push(test);
      delete state.sessions["test:" + test.id];
      await save();
      modal.close();
      render();
    }
    if (form.id === "import-form") {
      const payload = JSON.parse(data.get("json"));
      if (
        payload.version !== 1 ||
        payload.type !== "decks" ||
        !Array.isArray(payload.decks) ||
        !payload.decks.length
      )
        throw new Error("version:1、type:decks、decks配列を指定してください。");
      importTarget = data.get("target");
      if (importTarget !== "auto" && payload.decks.length !== 1)
        throw new Error("既存教材への追加は、１冊分のJSONを指定してください。");
      if (
        payload.warnings !== undefined &&
        (!Array.isArray(payload.warnings) ||
          !payload.warnings.every((warning) => typeof warning === "string"))
      )
        throw new Error("warningsは文字列の配列にしてください。");
      pendingImport = payload.decks.map((raw) => {
        const deck = validateDeck(raw);
        if (raw.coverage) {
          const { start, end, pages } = raw.coverage;
          if (
            !Number.isInteger(start) ||
            !Number.isInteger(end) ||
            start < 1 ||
            end < start ||
            (pages !== undefined && typeof pages !== "string") ||
            deck.cards.some((card) => card.number < start || card.number > end)
          )
            throw new Error(
              "今回の範囲と問題番号が一致しません。coverageを確認してください。",
            );
        }
        return deck;
      });
      if (
        new Set(pendingImport.map((deck) => deck.id)).size !==
        pendingImport.length
      )
        throw new Error("教材IDが重複しています。");
      if (data.get("mode") !== "preserve")
        pendingImport.forEach((deck) => (deck.mode = data.get("mode")));
      const previews = pendingImport.map((deck, index) => {
        const source = payload.decks[index].coverage;
        const targetId = importTarget === "auto" ? deck.id : importTarget;
        const existing = state.decks.find((item) => item.id === targetId);
        const result = existing
          ? mergeDeck(existing, deck)
          : { added: deck.cards.length, skipped: 0 };
        const coverage = source
          ? `${source.start}〜${source.end}${source.pages ? ` · ${escape(source.pages)}` : ""}`
          : `${Math.min(...deck.cards.map((card) => card.number))}〜${Math.max(...deck.cards.map((card) => card.number))}`;
        return `<p>${escape(existing?.name || deck.name)} · 今回 ${coverage}</p><p>追加 ${result.added}問 · 同じ問題 ${result.skipped}問</p><small>四択の候補不足 ${deck.cards.filter((card) => !choicesFor(card, false).length).length}問 · 追加候補不足 ${deck.cards.filter((card) => !choicesFor(card, true).length).length}問</small>`;
      });
      document.querySelector("#import-preview").innerHTML =
        `<h3>取り込み内容</h3>${previews.join("")}${payload.warnings?.length ? `<h3>確認が必要な箇所</h3><ul>${payload.warnings.map((warning) => `<li>${escape(warning)}</li>`).join("")}</ul>` : ""}<button class="primary wide" data-action="confirm-import">この内容で取り込む</button>`;
    }
    if (form.id === "export-form") download(exportPayload(form));
    if (form.id === "marks-form") {
      let text = data.get("json").trim();
      if (text.startsWith("YHK1."))
        text = new TextDecoder().decode(
          Uint8Array.from(atob(text.slice(5)), (c) => c.charCodeAt(0)),
        );
      const result = mergeMarks(state, JSON.parse(text));
      pendingImport = result.state;
      showDialog(
        `<h2>○×の取り込み確認</h2><p>${result.updated}件の印を取り込み元の値で更新します。</p><p>未登録教材 ${result.skipped}冊をスキップします。</p><button class="primary" data-action="confirm-marks">取り込む</button>`,
      );
    }
    if (form.id === "deck-form") {
      const deck = deckById(form.dataset.id),
        name = data.get("name").trim();
      if (!name) throw new Error("教材名を入力してください。");
      const file = data.get("cover");
      let cover = deck.cover;
      if (file.size) {
        if (
          file.size > 5 * 1024 * 1024 ||
          !["image/png", "image/jpeg", "image/webp"].includes(file.type)
        )
          throw new Error("画像は5MB以下のPNG・JPEG・WebPにしてください。");
        cover = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }
      Object.assign(deck, { name, mode: data.get("mode"), cover });
      await save();
      modal.close();
      render();
    }
  } catch (error) {
    toast(error.message || "データを確認してください。");
  }
});
render();
checkVersion();
window.addEventListener("online", checkVersion);
window.addEventListener("offline", () => {
  publishedVersion = null;
  updateVersionText();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkVersion();
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() =>
      toast("オフライン準備に失敗しました。接続中に再読み込みしてください。"),
    );
