// Personal quests on a character's page. Their names and requirements come from the private class data file.
// A character has goal: the quest's card number, and goalMarks: {card number: [how far each requirement is]}.
const plain = s => String(s || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const whole = v => Math.max(0, Math.trunc(Number(v)) || 0);

export const goalOf = (c, quests) => (quests || []).find(q => q.id === c.goal) || null;
// Matches from the first character: any part of a card number, or of a name. A single letter only matches the start of a word.
export function findGoals(quests, query) {
  const q = plain(query), number = /^#?\s*0*(\d+)$/.exec(String(query || "").trim());
  if (number) { const at = x => String(x.id).indexOf(number[1]); return quests.filter(x => at(x) >= 0).sort((a, b) => at(a) - at(b) || a.id - b.id); }
  if (!q) return [];
  const word = x => (" " + plain(x.name)).includes(" " + q); // names with a word that starts this way come first
  return quests.filter(x => word(x) || q.length > 1 && plain(x.name).includes(q)).sort((a, b) => word(b) - word(a) || a.name.localeCompare(b.name));
}
export const numbers = quests => { const ids = quests.map(q => q.id); return `${Math.min(...ids)} to ${Math.max(...ids)}`; };
// known = {gold, donated, slots: {slot: number of items}}: what the tracker already knows about the character.
// Marks are kept per quest, so choosing the wrong one by mistake loses nothing.
export function progress(c, quest, known = {}) {
  const saved = (c.goalMarks && c.goalMarks[quest.id]) || [], rows = [];
  quest.goals.forEach((g, i) => {
    const mark = Math.min(g.count, whole(saved[i])), slots = /^slots:(.+)$/.exec(g.from || "");
    const have = g.from === "gold" ? whole(known.gold) : slots ? slots[1].split("|").reduce((n, s) => n + whole((known.slots || {})[s]), 0)
      : g.from === "donated" ? whole(known.donated) + mark : mark; // donations from before they named a character are added by hand
    rows.push({ text: g.text, count: g.count, have: Math.min(g.count, have), done: have >= g.count, from: g.from ? g.from.split(":")[0] : "", mark, step: g.from === "donated" ? 10 : 1,
      byHand: !g.from || g.from === "donated", waits: (g.after || []).some(n => !rows[n - 1].done) });
  });
  return { rows, done: rows.every(r => r.done) };
}
export function setGoal(c, quest, i, sign) {
  return progress(c, quest).rows.map((r, k) => k === i ? Math.max(0, Math.min(r.count, r.mark + sign * r.step)) : r.mark);
}
