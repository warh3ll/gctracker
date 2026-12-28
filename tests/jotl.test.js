import test from "node:test";
import assert from "node:assert/strict";
import { lists } from "../tools/jotl.mjs";
import { perkText } from "../tools/class-data.mjs";
import { readGameFile, readClassFile } from "../js/perks.js";
import { forSale, shop } from "../js/gear.js";
import { jotlSource, jotlFile } from "./fixtures.js";

test("scenarios, links and monsters are read from the source", () => {
  const { lists: l, after, gives } = lists(jotlSource.scenarios, jotlSource.conclusions, m => m === "test-king" ? "The Test King" : undefined);
  assert.deepEqual(l.scenarios, [[1, "Test Lane", "", "Campaign", ""], [2, "Test Pond", "B2", "Campaign", ""], [3, "Test Left", "", "Campaign", ""], [4, "Test Right", "", "Campaign", ""], [5, "Test End", "", "Campaign", ""], [6, "Test Errand", "", "City", ""]]);
  assert.deepEqual([l.unlocks, l.blocks, l.lastCampaign], [{ 1: [2], 2: [3, 4], 3: [5], 4: [5] }, { 3: [4], 4: [3] }, 5]); // the end of 3 and 4 opens 5; a section that isn't an ending opens nothing
  assert.deepEqual([after, gives], [{ 1: 2, 2: 2 }, { 3: [3, 4] }]);
  assert.deepEqual(l.setup[2], [[], [["Test Frog", [2, 0, 1, 0, 1, 1]]], ["The Test King"], ["Test Newt"], [], {}, 0]);
  assert.deepEqual(l.setup[1][3], ["Test Frog"]);
  assert.throws(() => lists([{ ...jotlSource.scenarios[0], flowChartGroup: "new" }], [], () => ""));
});
test("the shop grows with completed scenarios", () => {
  const items = jotlFile.classFile.items, groups = (q, done, chars = []) => shop(items, q, "", new Set(done), chars).map(g => [g.level || Object.keys(g)[0], g.items.map(i => i.id)]);
  assert.deepEqual([groups("", []), groups("", [1]), groups("", [1, 2])], [[], [], [[2, [1, 2]]]]); assert.equal(forSale(items, new Set([2])).length, 2);
  assert.deepEqual(groups("", [1, 2, 4]), [[2, [1, 2]], ["found", [3]]]); // a scenario gave the party this one
  assert.deepEqual([groups("ring", [1, 2]), groups("4", []), groups("test riddle ring", [])], [[], [["other", [4]]], [["other", [4]]]]);
  assert.deepEqual(groups("", [], [{ items: [4] }]), [["found", [4]]]);
});
test("a broken file is refused", () => {
  assert.equal(readGameFile(jotlFile), jotlFile);
  const bad = l => ({ ...jotlFile, lists: { ...jotlFile.lists, ...l } });
  for (const f of [null, jotlFile.classFile, bad({ scenarios: [] }), bad({ scenarios: [[1, "x"]] }), bad({ unlocks: { 1: [99] } }), bad({ blocks: undefined }), bad({ setup: [] }), bad({ lastCampaign: "5" }), { ...jotlFile, classFile: {} }]) assert.throws(() => readGameFile(f));
  assert.throws(() => readClassFile({ ...jotlFile.classFile, items: [{ id: 1, name: "x", cost: 1, after: "2" }] })); assert.throws(() => readClassFile({ ...jotlFile.classFile, items: [{ id: 1, name: "x", cost: 1, gives: 2 }] }));
});
test("perks that name an ally or are a sentence of their own", () => {
  const add = effects => ({ type: "add", cards: [{ count: 1, attackModifier: { type: "plus0", effects } }] });
  assert.equal(perkText(add([{ type: "heal", value: 1, effects: [{ type: "specialTarget", value: "allyShort" }] }])), "Add one +0 Heal 1, Ally card");
  assert.equal(perkText(add([{ type: "custom", value: "%x%" }]), v => v + " done"), "Add one +0 “%x% done” card"); assert.throws(() => perkText(add([{ type: "custom", value: "%x%" }])));
});
