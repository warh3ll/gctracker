import test from "node:test";
import assert from "node:assert/strict";
import { skills, setCard, itemsOf, inUse, price, findItems } from "../js/gear.js";
import { readClassFile } from "../js/perks.js";
import { classFile } from "./fixtures.js";
const cls = classFile.classes[0], names = l => l.map(x => x.name);

test("starting cards come with the character and each level gives one more", () => {
  const s = skills({}, cls, 2);
  assert.deepEqual([names(s.start), names(s.open), names(s.later), s.left], [["Test Poke", "Test Trick"], ["Test Jab", "Test Hop"], ["Test Slam"], 1]);
  const c = { cards: { "test-er": setCard({}, cls, 13, true) } };
  assert.deepEqual([skills(c, cls, 2).left, skills(c, cls, 3).left], [0, 1]);
  assert.deepEqual(setCard(c, cls, 13, true), [13]); assert.deepEqual(setCard(c, cls, 13, false), []);
  assert.equal(skills({ cards: { "test-er": [15] } }, cls, 1).left, -1); // a card above the level still shows, so it can be unticked
  assert.equal(skills({ cards: { "test-er": [999, "x"] } }, cls, 2).left, 1);
  assert.deepEqual(skills({}, { id: "x" }, 3).open, []);
});
test("items that aren't for sale yet stay hidden until someone has the card", () => {
  const ids = (q, slot, p = 1) => findItems(classFile.items, q, slot, p).map(i => i.id);
  assert.deepEqual(ids(""), []); assert.deepEqual(ids("test"), [1]); assert.deepEqual(ids("test", "", 2), [1, 2]); assert.deepEqual(ids("", "head", 9), [2]);
  assert.deepEqual([ids("secret"), ids("test secret ha"), ids("Test  Secret Hat"), ids("90"), ids("#090"), ids("9")], [[], [], [90], [90], [90], []]);
  assert.deepEqual(ids("", "head", 9).includes(90), false);
});
test("copies and prices", () => {
  const chars = [{ status: "active", items: [1, 1] }, { status: "away", items: [1] }, { status: "retired", items: [1] }, {}];
  assert.equal(inUse(1, chars), 2); assert.deepEqual(itemsOf(chars[0]), [1]); assert.deepEqual(itemsOf({ items: "x" }), []);
  assert.deepEqual([price({ cost: 20 }, -2), price({ cost: 3 }, -5), price({ cost: 20 }, 5)], [18, 0, 25]);
});
test("a class file with broken cards or items is refused; one without them still works", () => {
  assert.throws(() => readClassFile({ ...classFile, items: [{ id: "1", name: "x" }] }));
  assert.throws(() => readClassFile({ ...classFile, classes: [{ ...cls, cards: [{ id: 1 }] }] }));
  assert.doesNotThrow(() => readClassFile({ ...classFile, items: undefined, classes: [{ ...cls, cards: undefined }] }));
});
