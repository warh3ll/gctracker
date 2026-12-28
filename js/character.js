// The parts of a character sheet that are the same for every class. Nothing here reads or saves anything.
export const XP = [0, 45, 95, 150, 210, 275, 345, 420, 500]; // experience needed for levels 1..9
export const MAX_CHECKS = 18; // battle goal checkmarks: every 3 give a perk, 6 perks at most
const num = (v, min, max) => Math.max(min, Math.min(max, Math.trunc(Number(v)) || 0));

// Every field can be missing: characters start with just a name, class and level.
export function sheet(c, prosperityLevel = 1) {
  const level = num(c.level, 1, 9), floor = XP[level - 1];
  const xp = Math.max(floor, num(c.xp, 0, 9999)); // never below what the level needs
  const next = level < 9 ? XP[level] : null, checks = num(c.checks, 0, MAX_CHECKS), extra = num(c.extraPerks, 0, 30);
  const earned = next !== null && xp >= next, byCity = next !== null && !earned && level < prosperityLevel;
  return { level, xp, floor, next, gold: num(c.gold, 0, 99999), startGold: 15 * (level + 1), checks, extra,
    earned, byCity, // may level up because of experience, or because the city's prosperity is higher
    progress: next === null ? 1 : Math.min(1, (xp - floor) / (next - floor)),
    perks: { level: level - 1, goals: Math.floor(checks / 3), extra, total: level - 1 + Math.floor(checks / 3) + extra } };
}
export const changeXp = (c, by) => { const s = sheet(c); return Math.max(s.floor, num(s.xp + by, 0, 9999)); };
export const changeGold = (c, by) => num(sheet(c).gold + by, 0, 99999);
export const levelUp = c => { const s = sheet(c); return s.next === null ? null : { level: s.level + 1, xp: Math.max(s.xp, s.next) }; };
