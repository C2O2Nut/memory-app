import test from "node:test";
import assert from "node:assert/strict";
import {
  sampleState,
  parseRanges,
  selectCards,
  choicesFor,
  studyChoices,
  mergeMarks,
  validateDeck,
} from "../public/model.js";
test("disjoint ranges form one deduplicated set", () => {
  const state = sampleState();
  const parts = [
    { deckId: "sample-english", ranges: parseRanges("1-2, 2-3, 6〜7") },
  ];
  assert.deepEqual(
    selectCards(state, parts, "library").map((x) => x.cardId),
    ["en-0", "en-1", "en-2", "en-5", "en-6"],
  );
  assert.throws(() => parseRanges("4-1"));
});
test("marks are isolated between library and individual tests", () => {
  const state = sampleState();
  state.marks["test:monday"] = {
    "sample-english": { "en-0": { circle: 3, cross: 4 } },
  };
  const parts = [{ deckId: "sample-english", ranges: [[1, 8]] }];
  assert.equal(selectCards(state, parts, "test:monday", "cross", 4).length, 1);
  assert.equal(selectCards(state, parts, "test:friday", "cross", 1).length, 0);
  assert.equal(selectCards(state, parts, "library", "circle", 1).length, 8);
  assert.equal(selectCards(state, parts, "test:monday", "circle", 1).length, 7);
  assert.equal(selectCards(state, parts, "test:monday", "circle", 0).length, 7);
});
test("choices retain textbook order and alternate choices contain exactly one answer", () => {
  const card = sampleState().decks[2].cards[0];
  assert.deepEqual(choicesFor(card, false), card.choices);
  const choices = choicesFor(card, true);
  assert.equal(choices.length, 4);
  assert.equal(new Set(choices).size, 4);
  assert.ok(choices.includes(card.answer));
  assert.deepEqual(choicesFor({ ...card, distractors: [] }, true), []);
});
test("written answers appear in flash study but not four-choice study", () => {
  const original = sampleState().decks[2].cards[0];
  const written = {
    ...original,
    choices: [],
    distractors: ["go", "goes", "going"],
  };
  assert.deepEqual(studyChoices(original, "choice"), original.choices);
  assert.equal(studyChoices(written, "choice"), null);
  assert.deepEqual(studyChoices(written, "flash"), []);
  assert.deepEqual(studyChoices(original, "flash"), []);
  assert.equal(studyChoices({ ...original, distractors: [] }, "choice", true), null);
});
test("marks transfer skips missing decks, includes test metadata and rejects invalid marks atomically", () => {
  const state = sampleState();
  const payload = {
    version: 1,
    type: "marks",
    decks: [{ id: "sample-english" }, { id: "missing" }],
    marks: {
      "test:one": { "sample-english": { "en-0": { circle: 3, cross: 4 } } },
    },
    tests: [
      {
        id: "one",
        name: "英語",
        date: "2026-12-12",
        type: "quiz",
        parts: [{ deckId: "sample-english", ranges: [[1, 2]] }],
      },
    ],
  };
  const result = mergeMarks(state, payload);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.state.tests[0].id, "one");
  assert.deepEqual(state.marks, {});
  payload.marks["test:one"]["sample-english"]["en-0"].circle = 4;
  assert.throws(() => mergeMarks(state, payload));
  assert.deepEqual(state.marks, {});
});
test("import validation preserves identifiers and rejects missing answers and duplicates", () => {
  const deck = sampleState().decks[0];
  assert.equal(validateDeck(deck).cards[0].id, deck.cards[0].id);
  assert.throws(() =>
    validateDeck({ ...deck, cards: [deck.cards[0], deck.cards[0]] }),
  );
  assert.throws(() => validateDeck({ ...deck, cards: [{ question: "a" }] }));
});

test("incremental pages append without losing existing cards or marks", async () => {
  const { mergeDeck } = await import("../public/model.js");
  const existing = sampleState().decks[0];
  const incoming = validateDeck({
    id: existing.id,
    name: existing.name,
    cards: [
      {
        id: existing.cards[0].id,
        number: 1,
        question: existing.cards[0].question,
        answer: existing.cards[0].answer,
      },
      { id: "en-9", number: 10, question: "study", answer: "勉強する" },
    ],
  });
  const result = mergeDeck(existing, incoming);
  assert.equal(result.added, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.deck.cards.length, existing.cards.length + 1);
  assert.equal(existing.cards.length, 8);
  assert.throws(() =>
    mergeDeck(
      existing,
      validateDeck({
        name: "競合",
        cards: [
          { id: "different", number: 1, question: "違う", answer: "違う" },
        ],
      }),
    ),
  );
});
