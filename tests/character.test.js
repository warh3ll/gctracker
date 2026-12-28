import test from "node:test";
import assert from "node:assert/strict";
import { sheet, changeXp, changeGold, levelUp } from "../js/character.js";

test("a character with only a level gets a sensible sheet", () => {
  const s = sheet({ name: "Wren", level: 4 });
  assert.deepEqual([s.xp, s.next, s.gold, s.checks, s.progress, s.perks.total, s.startGold], [150, 210, 0, 0, 0, 3, 75]);
  assert.deepEqual(sheet({}).level, 1);
});
test("levelling up needs the experience, or a city that's ahead", () => {
  assert.deepEqual([sheet({ level: 1, xp: 44 }).earned, sheet({ level: 1, xp: 45 }).earned], [false, true]);
  assert.deepEqual([sheet({ level: 2, xp: 50 }, 3).byCity, sheet({ level: 3, xp: 95 }, 3).byCity], [true, false]);
  assert.deepEqual(levelUp({ level: 1, xp: 60 }), { level: 2, xp: 60 });
  assert.deepEqual(levelUp({ level: 2, xp: 50 }), { level: 3, xp: 95 }); // raised by the city: at least the new level's minimum
  assert.equal(levelUp({ level: 9, xp: 500 }), null); assert.equal(sheet({ level: 9, xp: 900 }, 9).earned, false);
});
test("experience stays above the level's minimum and gold above zero", () => {
  assert.equal(changeXp({ level: 2, xp: 50 }, -20), 45); assert.equal(changeXp({ level: 2 }, 12), 57);
  assert.equal(changeGold({ gold: 5 }, -20), 0); assert.equal(changeGold({}, 30), 30);
});
test("perks come from levels, every third checkmark and earlier retirements", () => {
  assert.deepEqual(sheet({ level: 3, checks: 8, extraPerks: 1 }).perks, { level: 2, goals: 2, extra: 1, total: 5 });
  assert.equal(sheet({ level: 9, checks: 99 }).perks.goals, 6);
});
