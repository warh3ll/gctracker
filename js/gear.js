// Skills (ability cards) and items on a character's page. Names and numbers come from the private class data file.
const ints = v => (Array.isArray(v) ? v : []).filter(Number.isInteger);
const plain = s => String(s || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const SLOTS = { head: "Head", body: "Body", legs: "Legs", onehand: "One hand", twohand: "Two hands", small: "Small item" };

// Level 1 and X cards come with the character. Each later level gives one card of that level or lower.
// c.cards = {classId: [card ids]}, kept per class like perks.
export function skills(c, cls, level) {
  const known = new Set((cls.cards || []).map(x => x.id)), owned = new Set(ints(c.cards && c.cards[cls.id]).filter(id => known.has(id)));
  const byInitiative = (a, b) => a.initiative - b.initiative, start = [], open = [], later = [];
  for (const x of cls.cards || []) (!Number.isInteger(x.level) || x.level <= 1 ? start : x.level <= level || owned.has(x.id) ? open : later).push(x);
  const byLevel = (a, b) => a.level - b.level || byInitiative(a, b);
  const chosen = open.filter(x => owned.has(x.id)).length;
  return { start: start.sort(byInitiative), open: open.sort(byLevel), later: later.sort(byLevel), owned, chosen, left: level - 1 - chosen };
}
export const setCard = (c, cls, id, on) => { const l = ints(c.cards && c.cards[cls.id]).filter(x => x !== id); return on ? [...l, id] : l; };

export const itemsOf = c => [...new Set(ints(c.items))];
// Copies in use. A retired character's items go back to the shop.
export const inUse = (id, chars) => chars.filter(c => c.status !== "retired" && itemsOf(c).includes(id)).length;
export const price = (item, reputation) => Math.max(0, item.cost + reputation);
// Items the city sells at its prosperity level can be browsed. The rest are found through play, so they only
// show up for someone who has the card: by its exact number or its whole name.
export function findItems(items, query, slot, prosperity) {
  const q = plain(query), number = /^#?\s*0*(\d+)$/.exec(String(query || "").trim());
  if (!q && !slot) return [];
  return items.filter(i => {
    const exact = number ? i.id === +number[1] : q && plain(i.name) === q;
    if (exact) return true;
    return !!i.prosperity && i.prosperity <= prosperity && !number && (!slot || i.slot === slot) && plain(i.name).includes(q);
  }).sort((a, b) => a.id - b.id);
}
