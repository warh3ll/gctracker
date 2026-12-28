// Personal quests on a character's page.
import test from "node:test";
import assert from "node:assert/strict";
import { goalOf, findGoals, numbers, progress, setGoal } from "../js/goals.js";
import * as Save from "../js/savecode.js";
import { classFile, save } from "./fixtures.js";

const [waters, riches] = classFile.quests, haves = p => p.rows.map(r => r.have);
test("quests are found from the first character, by part of the name or the card number", () => {
  const ids = q => findGoals(classFile.quests, q).map(x => x.id);
  assert.deepEqual([ids(""), ids(" "), ids("t"), ids("w"), ids("a"), ids("WATERS"), ids("ater"), ids("of rich"), ids("nothing")], [[], [], [702, 701], [701], [], [701], [701], [702], []]);
  assert.deepEqual([ids("7"), ids("70"), ids("2"), ids("702"), ids("#0702"), ids("35")], [[701, 702], [701, 702], [702], [702], [702], []]);
  assert.equal(numbers(classFile.quests), "701 to 702");
});
test("characters from before the quests have none, and odd values can't break the counts", () => {
  assert.equal(goalOf({ quest: "Typed" }, classFile.quests), null); assert.equal(goalOf({ goal: 999 }, classFile.quests), null); assert.equal(goalOf({ goal: 701 }, undefined), null);
  assert.deepEqual(haves(progress({}, waters)), [0, 0]);
  assert.deepEqual(haves(progress({ goalMarks: { 701: [99, "x"] } }, waters)), [2, 0]);
});
test("later requirements wait for earlier ones", () => {
  let c = { goal: 701 }; const tap = (i, by) => { c = { ...c, goalMarks: { ...c.goalMarks, 701: setGoal(c, waters, i, by) } }; };
  assert.deepEqual(progress(c, waters).rows.map(r => r.waits), [false, true]);
  tap(0, 1); tap(0, 1); tap(0, 1); assert.deepEqual(c.goalMarks[701], [2, 0]); assert.equal(progress(c, waters).rows[1].waits, false); assert.equal(progress(c, waters).done, false);
  tap(1, 1); assert.equal(progress(c, waters).done, true); tap(0, -1); assert.deepEqual(c.goalMarks[701], [1, 1]); assert.equal(progress(c, waters).done, false);
});
test("gold, items and donations are counted from what's recorded", () => {
  const c = { goal: 702, goalMarks: { 702: setGoal({}, riches, 1, 1), 701: [1, 0] } };
  assert.deepEqual(c.goalMarks[702], [0, 10, 0]);
  const p = progress(c, riches, { gold: 45, donated: 20, slots: { head: 1, body: 4 } });
  assert.deepEqual(haves(p), [30, 30, 1]); assert.deepEqual(p.rows.map(r => r.byHand), [false, true, false]); assert.equal(p.done, false);
});
test("a save code keeps the quest and its counts", async () => {
  const s = structuredClone(save); s.collections.characters = { c: { name: "Fern", quest: "Typed", goal: 701, goalMarks: { 701: [2, 0], 702: [0, 10, 0] } } };
  assert.deepEqual((await Save.decode(await Save.encode(s))).collections.characters, s.collections.characters);
});
