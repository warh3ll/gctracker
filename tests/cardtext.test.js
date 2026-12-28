// Card texts are written out from the source project's data by tools/card-text.mjs. Everything here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { writer, GAP } from "../tools/card-text.mjs";
import { readClassFile } from "../js/perks.js";
import { classFile } from "./fixtures.js";

const w = writer({
  data: { custom: { t: { 1: "Gain %game.condition.stun%,<br>then %game.action.move.valueSign:2%.", 2: "First half", 3: "of a sentence.", box: "Chant", twice: "%game.card.recover% Recover one %game.items.slots.small% item.", wip: "%character.abilities.wip%" } }, summon: { "test-rat": "Test Rat" }, personalQuest: { gh: { 701: { "": "Test Quest", 1: "%game.items.slots.head% items", 2: "Test rats killed" } } } },
  app: { game: { specialTarget: { enemiesRange: "Target all enemies within Range {0}", self: "Self" } } }
});
const top = (...actions) => w.card({ actions, bottomActions: [] }).top, lines = s => s.lines.map(l => "-".repeat(l.d) + (l.t ?? l.hex));
const xp = n => ({ type: "card", value: "experience:" + n });

test("the two halves stay apart, each with its own marks", () => {
  const c = w.card({ actions: [{ type: "attack", value: 3, subActions: [{ type: "pierce", value: 2 }] }], bottomActions: [{ type: "move", value: 4, subActions: [{ type: "jump" }] }, xp(2)], bottomLost: true });
  assert.deepEqual(c, { top: { lines: [{ t: "Attack 3", d: 0 }, { t: "Pierce 2", d: 1 }], tags: [] }, bottom: { lines: [{ t: "Move 4", d: 0 }, { t: "Jump", d: 1 }], tags: ["2 experience"], lost: 1 } });
  assert.equal(w.card({ actions: [xp(1)], loss: true, lost: true, bottomActions: [] }).top.lost, 2);
});
test("elements are created or consumed, and a bonus stays with what pays for it", () => {
  const s = top({ type: "attack", value: 2, subActions: [
    { type: "element", value: "fire:earth", valueType: "minus", subActions: [{ type: "concatenation", value: ",", subActions: [{ type: "attack", value: 1, valueType: "add" }, xp(1)] }] },
    { type: "element", value: "wild", valueType: "minus", subActions: [{ type: "custom", value: "%data.custom.t.2%" }, { type: "custom", value: "%data.custom.t.3%" }] }] }, { type: "element", value: "dark" });
  assert.deepEqual(lines(s), ["Attack 2", "-Consume Fire and Earth: +1 Attack, 1 experience", "-Consume any element: First half of a sentence."]);
  assert.deepEqual(s.tags, ["Create Dark"]);
});
test("labels, targets, areas, groups, uses and summons are written out", () => {
  assert.deepEqual(lines(top({ type: "custom", value: "%data.custom.t.1%" })), ["Gain Stun, then +2 Move."]);
  assert.deepEqual(lines(top({ type: "custom", value: "%data.custom.t.twice%" })), ["Recover one small item."]);
  assert.deepEqual(lines(top({ type: "heal", value: "X", subActions: [{ type: "specialTarget", value: "enemiesRange:3" }, { type: "area", value: "(0,1,active)|(1,0,target)|(2,0,enhance)" }] })), ["Heal X", "-Target all enemies within Range 3", "-0,1,a|1,0,t"]);
  assert.deepEqual(lines(top({ type: "concatenation", value: "and:2", subActions: [{ type: "condition", value: "curse" }, { type: "push", value: 1 }, { type: "range", value: 2 }] })), ["Curse and Push 1, Range 2"]);
  assert.deepEqual(lines(top({ type: "box", value: "%data.custom.t.box%", subActions: [{ type: "shield", value: 1 }] })), ["Chant", "-Shield 1"]);
  const used = top({ type: "concatenation", subActions: ["persistent", "slot", "slotXp:1", "lost"].map(value => ({ type: "card", value })) });
  assert.deepEqual([used.tags, used.lost], [["Persistent bonus", "2 uses (1 experience on use 2)"], 1]);
  assert.deepEqual(lines(top({ type: "summon", value: "summonData", valueObject: { name: "test-rat", health: "4", attack: "2", movement: "3", count: 1, action: { type: "pierce", value: 1 } } })), ["Summon Test Rat", "-Hit points 4 · Move 3 · Attack 2", "-Pierce 1"]);
  assert.deepEqual(w.item({ actions: [{ type: "custom", value: "%data.custom.t.1%" }], spent: true, minusOne: 2 }).tags, ["Adds 2 −1 cards to your attack modifier deck", "Spent after use"]);
});
test("personal quests keep their order, counts and what the tracker can count itself", () => {
  const q = w.quest({ cardId: "701", requirements: [{ name: "%data.personalQuest.gh.701.1%", counter: 2, autotrack: "itemType:head" }, { name: "%data.personalQuest.gh.701.2%", counter: 5, autotrack: "kill:test-rat", requires: [1] }, { name: "x", counter: 90, autotrack: "gold" }], unlockCharacter: "checker" });
  assert.deepEqual(q, { id: 701, name: "Test Quest", box: "checker", goals: [{ text: "Head items", count: 2, from: "slots:head" }, { text: "Test rats killed", count: 5, after: [1] }, { text: "Gold owned", count: 90, from: "gold" }] });
});
test("missing texts are admitted, and anything unknown stops the build", () => {
  for (const value of ["%data.custom.t.404%", "%data.custom.t.wip%"]) assert.deepEqual(lines(top({ type: "custom", value })), [GAP]);
  assert.throws(() => top({ type: "teapot", value: 1 }), /unknown action/);
  assert.throws(() => top({ type: "card", value: "teapot" }), /unknown card mark/);
  assert.throws(() => top({ type: "area", value: "(0,0,teapot)" }), /unknown hex/);
  assert.throws(() => top({ type: "custom", value: "%game.teapot%" }), /unknown label/);
});
test("the page takes files with and without texts, and refuses broken ones", () => {
  const copy = change => { const f = structuredClone(classFile); change(f.classes[0].cards.find(x => x.text), f.items[0]); return () => readClassFile(f); };
  copy(() => {})(); copy((c, i) => { delete c.text; delete i.text; })();
  assert.throws(copy(c => { delete c.text.bottom; }), /bad text on card 13/);
  assert.throws(copy(c => { c.text.top.lines[2].hex = '0,1,a"onload'; }), /bad text/);
  assert.throws(copy(c => { c.text.top.lines[0].d = "1px;x"; }), /bad text/);
  assert.throws(copy((c, i) => { i.text.tags = [{}]; }), /bad text on item 1/);
  const quest = change => () => { const f = structuredClone(classFile); change(f.quests[0]); return readClassFile(f); };
  { const f = structuredClone(classFile); delete f.quests; readClassFile(f); } // files from before the quests
  for (const bad of [q => { q.box = '"x'; }, q => { q.goals = []; }, q => { q.goals[0].count = "2"; }, q => { q.goals[0].after = [1]; }, q => { q.goals[0].from = "teapot"; }, q => { q.envelope = "<b>"; }]) assert.throws(quest(bad), /bad quest 701/);
});
