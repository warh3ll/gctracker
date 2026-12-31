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
// city = Gloomhaven's prosperity level, or for Jaws of the Lion the Set of completed scenarios. The shelf is the level or
// the scenario that put the item in the shop, or 0 if it isn't sold.
const shelf = (i, city) => (city instanceof Set ? city.has(i.after) && i.after : i.prosperity <= city && i.prosperity) || 0;
export const forSale = (items, city) => items.filter(i => shelf(i, city));
// What a character can choose from, in groups: [{level, items}] for what the city sells, by shelf, then [{found: true, items}] for
// other items somebody in the party has or had, or got from a completed scenario. Anything else is a surprise: it only shows up ({other: true}) for its exact number or whole name.
export function shop(items, query, slot, city, chars) {
  const q = plain(query), number = /^#?\s*0*(\d+)$/.exec(String(query || "").trim()), seen = new Set(chars.flatMap(itemsOf)), groups = new Map();
  for (const i of [...items].sort((a, b) => a.id - b.id)) {
    const sold = shelf(i, city), known = sold || seen.has(i.id) || city instanceof Set && (i.gives || []).some(n => city.has(n)), exact = number ? i.id === +number[1] : !!q && plain(i.name) === q;
    const match = number ? String(i.id).includes(number[1]) : plain(i.name).includes(q);
    if (!exact && !(known && match && (!slot || i.slot === slot))) continue;
    const key = sold || (known ? "found" : "other");
    if (!groups.has(key)) groups.set(key, { ...(sold ? { level: sold } : { [key]: true }), items: [] });
    groups.get(key).items.push(i);
  }
  const order = g => g.level || (g.found ? 98 : 99);
  return [...groups.values()].sort((a, b) => order(a) - order(b));
}
