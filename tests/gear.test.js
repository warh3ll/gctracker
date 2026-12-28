import test from "node:test";
import assert from "node:assert/strict";
import { skills, setCard, itemsOf, inUse, price, forSale, shop } from "../js/gear.js";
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
const groups = (q, slot, p, chars = []) => shop(classFile.items, q, slot, p, chars).map(g => [g.level || Object.keys(g)[0], g.items.map(i => i.id)]);
test("the shop follows the city's prosperity level", () => {
  assert.deepEqual(groups("", "", 1), [[1, [1]]]); assert.deepEqual(groups("", "", 2), [[1, [1]], [2, [2]]]); assert.deepEqual(groups("", "head", 9), [[2, [2]]]); assert.deepEqual(groups("", "body", 9), []);
  assert.deepEqual([groups("hat", "", 1), groups("hat", "", 2), groups("2", "", 2), groups("2", "legs", 1)], [[], [[2, [2]]], [[2, [2]]], [["other", [2]]]]);
  assert.equal(forSale(classFile.items, 1).length, 1); assert.equal(forSale(classFile.items, 9).length, 2);
});
test("items nobody has found stay hidden until someone has the card", () => {
  const all = q => groups(q, "", 9).flatMap(g => g[1]);
  assert.deepEqual([all("secret"), all("test secret ha"), all("9"), all("").includes(90)], [[], [], [], false]);
  for (const q of ["Test  Secret Hat", "90", "#090"]) assert.deepEqual(groups(q, "legs", 9), [["other", [90]]]);
});
test("found items can be chosen by the others, also after a retirement", () => {
  for (const status of ["active", "retired"]) { const chars = [{ status, items: [90, 1] }, {}]; assert.deepEqual(groups("", "", 1, chars), [[1, [1]], ["found", [90]]]); assert.deepEqual(groups("secr", "head", 1, chars), [["found", [90]]]); assert.deepEqual(groups("9", "", 1, chars), [["found", [90]]]); }
  assert.deepEqual(groups("", "", 1, [{ items: "x" }, { items: [999] }]), [[1, [1]]]);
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
