import test from "node:test";
import assert from "node:assert/strict";
import { readClassFile, classFinder, marks, setMark } from "../js/perks.js";
import { perkText } from "../tools/class-data.mjs";
import { classFile } from "./fixtures.js";

test("a class is found by any of its names", () => {
  const find = classFinder(classFile), id = n => find(n)?.id;
  assert.deepEqual(["Tester", "the testers", "TEST-ER", "Quality Person", "checker", "Test Folk Tester", "Nobody", "", undefined].map(id), ["test-er", "test-er", "test-er", "test-er", "checker", "test-er", undefined, undefined, undefined]);
  assert.equal(classFinder(null)("Tester"), null);
});
test("files that could break the page are refused", () => {
  const bad = c => () => readClassFile({ ...classFile, classes: [{ ...classFile.classes[0], ...c }] });
  assert.doesNotThrow(bad({}));
  for (const c of [{ id: "a b" }, { icon: '");x' }, { perks: [{ text: "x", count: 0 }] }, { names: null }]) assert.throws(bad(c));
  for (const f of [null, {}, { app: "gloomhaven-tracker-book" }, { ...classFile, classes: [] }]) assert.throws(() => readClassFile(f));
});
test("marks are kept per class and within the boxes", () => {
  const [a, b] = classFile.classes;
  assert.deepEqual(marks({}, a), [0, 0]); assert.deepEqual(marks({ perkMarks: { "test-er": [9, "x"] } }, a), [1, 0]);
  const c = { perkMarks: { "test-er": setMark({}, a, 1, true) } };
  assert.deepEqual(c.perkMarks["test-er"], [0, 1]); assert.deepEqual(setMark(c, a, 1, true), [0, 2]); assert.deepEqual(setMark(c, a, 0, false), [0, 1]);
  assert.deepEqual(marks(c, b), [0]);
});
test("perks are written out in words", () => {
  const card = (count, type, effects, rolling) => ({ count, attackModifier: { type, effects, rolling } });
  assert.equal(perkText({ type: "remove", cards: [card(2, "minus1")] }), "Remove two −1 cards");
  assert.equal(perkText({ type: "replace", cards: [card(1, "minus1"), card(1, "plus1")] }), "Replace one −1 card with one +1 card");
  assert.equal(perkText({ type: "add", cards: [card(1, "plus0", [{ type: "condition", value: "stun" }], true), card(1, "plus1", [{ type: "shield", value: 1, effects: [{ type: "specialTarget", value: "self" }] }])] }), "Add one rolling Stun and one +1 Shield 1, Self card");
  assert.equal(perkText({ type: "add", custom: "%game.custom.perks.ignoreNegativeItem%", cards: [card(1, "plus1")] }), "Ignore negative item effects and add one +1 card");
  assert.throws(() => perkText({ type: "add", cards: [card(1, "plus0", [{ type: "new" }])] })); assert.throws(() => perkText({ type: "add", custom: "%new%" }));
});
