import test from "node:test";
import assert from "node:assert/strict";
import { updates, KINDS } from "../js/feed.js";
import { save } from "./fixtures.js";

const lists = c => ({ ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Object.entries(v).map(([id, r]) => ({ ...r, id }))])), info: c.party.info });
const freeze = v => { if (v && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const name = n => "Scenario " + n;

test("every record from an old save is listed, newest first, and nothing is changed", () => {
  const u = updates(freeze(lists(structuredClone(save.collections))), name);
  assert.deepEqual(u.map(x => x.at), [7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepEqual(u.at(-1), { kind: "scenario", at: 0, by: "", title: "Scenario 1 completed", detail: "" }); // no date or author stored
  assert.ok(u.every(x => KINDS[x.kind]));
});
test("each update names the person who made it, not the one who made the record", () => {
  const u = updates({ ledger: [], achievements: [], townrecords: [], info: null,
    progress: [{ id: "2", done: true, doneAt: 10, by: "a", unlocked: true, unlockedAt: 5, unlockedBy: "b", choice: 3, choiceAt: 11, choiceBy: "c" }, { id: "4", done: false, doneAt: 1, by: "a", unlocked: false, choice: null }],
    notes: [{ id: "n", title: "Clue", at: 1, by: "a", editedAt: 20, editedBy: "b" }],
    retirements: [{ id: "r", name: "Pat", at: 2, by: "a", editedAt: 19 }] }, name);
  assert.deepEqual(u.map(x => [x.title, x.by]), [["Note edited: Clue", "b"], ["Retirement edited: Pat", ""], ["Scenario 3 chosen", "c"], ["Scenario 2 completed", "a"], ["Scenario 2 unlocked", "b"], ["Pat retired", "a"], ["Note added: Clue", "a"]]);
});
test("levelling up is listed once, with the level reached then", () => {
  const list = more => updates({ ledger: [], achievements: [], townrecords: [], progress: [], notes: [], retirements: [], info: null, characters: [{ id: "c", name: "Robin", level: 5, at: 1, by: "a", levelReached: 3, levelAt: 7, levelBy: "b", ...more }] }, name).map(x => x.title);
  assert.deepEqual(list({ editedAt: 7, editedBy: "b" }), ["Robin reached level 3", "Robin added"]);
  assert.deepEqual(list({ editedAt: 9, editedBy: "a" }), ["Robin updated", "Robin reached level 3", "Robin added"]);
});
test("characters are listed when added and when updated", () => {
  const u = updates({ ledger: [], achievements: [], townrecords: [], progress: [], notes: [], retirements: [], info: null, characters: [{ id: "c", name: "Robin", cls: "Tester", level: 2, at: 1, by: "a", editedAt: 2, editedBy: "b" }] }, name);
  assert.deepEqual(u.map(x => [x.title, x.detail, x.by]), [["Robin updated", "", "b"], ["Robin added", "Tester, level 2", "a"]]);
});
test("a donation names the character; older ones read as before", () => {
  const u = updates({ achievements: [], townrecords: [], progress: [], notes: [], retirements: [], info: null, ledger: [{ id: "n", track: "gold", delta: 10, reason: "", charId: "c", charName: "Robin", charGold: -10, at: 2, by: "a" }, { id: "o", track: "gold", delta: 10, reason: "", at: 1, by: "a" }] }, name);
  assert.deepEqual(u.map(x => [x.title, x.detail]), [["gold donated", "by Robin"], ["gold donated", ""]]);
});
