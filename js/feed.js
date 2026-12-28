// Turns what's stored into one list of updates, newest first. It only reads: nothing here is saved.
// Older records can lack a date or an author. They're still listed: at = 0 and by = "" mean "not recorded".
export const KINDS = { rep: "Reputation", pros: "Prosperity", gold: "Donations", scenario: "Scenarios", achievement: "Achievements", retirement: "Retirements", town: "Town Records", note: "Notes", character: "Characters", party: "Party name" };
const LEDGER = { rep: "reputation", pros: "prosperity", gold: "gold donated" };

// d = {ledger, achievements, progress, retirements, townrecords, notes: [{id, ...fields}], info}
export function updates(d, scenName) {
  const out = [];
  const add = (kind, at, by, title, detail = "", more = {}) => out.push({ kind, at: Number(at) || 0, by: by || "", title, detail, ...more });
  for (const e of d.ledger) add(e.track, e.at, e.by, LEDGER[e.track] || String(e.track), [e.charName && "by " + e.charName, e.reason].filter(Boolean).join(", "), { delta: Number(e.delta) || 0, undo: "ledger/" + e.id });
  for (const a of d.achievements) add("achievement", a.at, a.by, "Achievement earned: " + a.name, a.kind === "global" ? "Global" : "Party");
  for (const p of d.progress) {
    const name = scenName(+p.id);
    if (p.done) add("scenario", p.doneAt, p.by, name + " completed");
    if (p.unlocked) add("scenario", p.unlockedAt, p.unlockedBy, name + " unlocked");
    if (p.done && p.choice) add("scenario", p.choiceAt, p.choiceBy, scenName(+p.choice) + " chosen", "After " + name);
  }
  for (const r of d.retirements) {
    const name = r.name || "Unnamed";
    add("retirement", r.at, r.by, name + " retired", [r.cls, r.player && "played by " + r.player].filter(Boolean).join(", "));
    if (r.editedAt) add("retirement", r.editedAt, r.editedBy, "Retirement edited: " + name);
  }
  for (const t of d.townrecords) if (t.read) add("town", t.at, t.by, `Entry ${String(t.id).replace(/^e/, "")} read`);
  for (const n of d.notes) {
    const name = n.title || "Untitled note";
    add("note", n.at, n.by, "Note added: " + name);
    if (n.editedAt) add("note", n.editedAt, n.editedBy, "Note edited: " + name);
  }
  for (const c of d.characters || []) {
    const name = c.name || "Unnamed";
    add("character", c.at, c.by, name + " added", [c.cls, c.level && "level " + c.level].filter(Boolean).join(", "));
    if (c.levelAt) add("character", c.levelAt, c.levelBy, `${name} reached level ${c.levelReached}`);
    if (c.editedAt && c.editedAt !== c.levelAt) add("character", c.editedAt, c.editedBy, name + " updated");
  }
  if (d.info && d.info.name) add("party", d.info.at, d.info.by, "Party named " + d.info.name);
  return out.sort((a, b) => b.at - a.at);
}
