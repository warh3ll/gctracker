// Class data: icons and perk lists. The content comes from the private class data file, never from this public code.
const plain = s => String(s || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]/g, "").replace(/s$/, "");

// The text of a card half or an item: {lines: [{t: text, d: indent} | {hex: "x,y,a|x,y,t", d}], tags: [text], lost: 1 | 2}. Older files have none.
function checkText(x, where) {
  const ok = x && Array.isArray(x.lines) && Array.isArray(x.tags) && x.tags.every(t => typeof t === "string") && [undefined, 1, 2].includes(x.lost)
    && x.lines.every(l => l && Number.isInteger(l.d) && l.d >= 0 && l.d <= 9 && (l.hex === undefined ? typeof l.t === "string" : /^\d,\d,[at](\|\d,\d,[at])*$/.test(l.hex)));
  if (!ok) throw new Error("bad text on " + where);
}
// file = {app, format, classes: [{id, names: [], hand, hp: [], icon: base64 svg, perks: [{text, count}], cards}], items, quests}. Throws if it can't be used.
export function readClassFile(file) {
  if (!file || file.app !== "gloomhaven-tracker-classes" || !Array.isArray(file.classes) || !file.classes.length) throw new Error("not a class data file");
  for (const c of file.classes) {
    if (!/^[a-z0-9-]{1,40}$/.test(c.id) || !Array.isArray(c.names) || !Array.isArray(c.perks)) throw new Error("bad class " + c.id);
    if (c.icon && !/^[A-Za-z0-9+/]+=*$/.test(c.icon)) throw new Error("bad icon " + c.id);
    for (const p of c.perks) if (typeof p.text !== "string" || !(p.count >= 1 && p.count <= 9)) throw new Error("bad perk in " + c.id);
    for (const x of c.cards || []) {
      if (!Number.isInteger(x.id) || typeof x.name !== "string") throw new Error("bad card in " + c.id);
      if (x.text) for (const half of [x.text.top, x.text.bottom]) checkText(half, "card " + x.id);
    }
  }
  for (const i of file.items || []) {
    if (!Number.isInteger(i.id) || typeof i.name !== "string" || !Number.isFinite(i.cost)) throw new Error("bad item");
    if (i.text) checkText(i.text, "item " + i.id);
  }
  for (const q of file.quests || []) {
    const goal = (g, i) => g && typeof g.text === "string" && Number.isInteger(g.count) && g.count >= 1 && g.count <= 9999
      && (g.after === undefined || Array.isArray(g.after) && g.after.every(n => Number.isInteger(n) && n >= 1 && n <= i)) && (g.from === undefined || /^(gold|donated|slots:[a-z]+(\|[a-z]+)*)$/.test(g.from));
    if (!Number.isInteger(q.id) || typeof q.name !== "string" || !Array.isArray(q.goals) || !q.goals.length || !q.goals.every(goal)
      || !(q.box === undefined || /^[a-z0-9-]{1,40}$/.test(q.box)) || !(q.envelope === undefined || /^[A-Z]$/.test(q.envelope))) throw new Error("bad quest " + q.id);
  }
  return file;
}
// Finds a class by any of its names, however it's spelled in the book data.
export function classFinder(file) {
  const by = new Map();
  for (const c of file ? file.classes : []) for (const n of [c.id, ...c.names]) by.set(plain(n), c);
  // "Test Folk Tester" also finds "Tester": the longest ending that is a class name wins.
  return name => { const w = String(name || "").trim().split(/\s+/); for (let i = 0; i < w.length; i++) { const c = by.get(plain(w.slice(i).join(" "))); if (c) return c; } return null; };
}
// c.perkMarks = {classId: [how many boxes are marked for each perk]}. Kept per class, so changing class by mistake loses nothing.
export function marks(c, cls) {
  const saved = (c.perkMarks && c.perkMarks[cls.id]) || [];
  return cls.perks.map((p, i) => Math.max(0, Math.min(p.count, Math.trunc(Number(saved[i])) || 0)));
}
export const setMark = (c, cls, i, on) => marks(c, cls).map((n, k) => k === i ? Math.max(0, Math.min(cls.perks[i].count, n + (on ? 1 : -1))) : n);
