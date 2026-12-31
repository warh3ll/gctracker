// Turns the source project's Jaws of the Lion scenarios into the lists the tracker reads. See class-data.mjs.
const cap = s => s[0].toUpperCase() + s.slice(1);
const TYPE = { intro: "Campaign", main: "Campaign", "city-events": "City", characters: "Personal" };
const numbers = l => (l || []).map(Number);
const span = s => { const [a, b = a] = String(s).split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); };

// scenarios and conclusions are the source's files; label gives a monster's name, if there is one.
export function lists(scenarios, conclusions, label) {
  const all = [...scenarios].sort((a, b) => a.index - b.index), unlocks = {}, blocks = {}, setup = {}, scenRows = [], after = {}, gives = {};
  // "x-scenario-16-1" is x with other numbers for one scenario.
  const monster = id => { const base = id.replace(/-scenario-.*$/, ""); return label(base) || base.split("-").map(cap).join(" "); };
  for (const s of all) {
    const n = Number(s.index), type = TYPE[s.flowChartGroup]; if (!type) throw new Error("unknown kind of scenario: " + s.flowChartGroup);
    scenRows.push([n, s.name, s.coordinates?.gridLocation || "", type, ""]);
    // Some scenarios open the next one only in the text read at the end.
    const next = [...new Set(numbers([...(s.unlocks || []), ...conclusions.filter(c => c.conclusion && c.parent === s.index).flatMap(c => c.unlocks || [])]))];
    if (next.length) unlocks[n] = next;
    if (s.blocks) blocks[n] = numbers(s.blocks);
    for (const i of (s.rewards?.itemDesigns || []).flatMap(span)) after[i] = n; // the shop sells them from then on
    for (const i of (s.rewards?.items || []).flatMap(span)) (gives[i] ||= []).push(n); // the party gets the card
    const counts = new Map(), bosses = [];
    for (const m of s.rooms.flatMap(r => r.monster || [])) {
      const name = monster(m.name);
      if (m.type === "boss") { if (!bosses.includes(name)) bosses.push(name); continue; }
      if (!counts.has(name)) counts.set(name, [0, 0, 0, 0, 0, 0]);
      [2, 3, 4].forEach((players, i) => { const kind = m.type || m["player" + players]; if (kind) counts.get(name)[i * 2 + (kind === "elite" ? 1 : 0)]++; });
    }
    const extra = [...new Set((s.monsters || []).map(monster))].filter(x => !counts.has(x) && !bosses.includes(x));
    setup[n] = [[], [...counts], bosses, extra, [], {}, 0];
  }
  const lastCampaign = Math.max(...scenRows.filter(r => r[3] === "Campaign").map(r => r[0]));
  return { lists: { scenarios: scenRows, unlocks, blocks, requirements: {}, lastCampaign, chooser: 0, achievements: [], setup, townRecords: [], classes: [] }, after, gives };
}
