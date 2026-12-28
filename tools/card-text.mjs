// Writes out the source project's card actions in plain words. Anything unknown is an error, so a card can't silently lose text.
// A side of a card is {lines: [{t: text, d: how far it's indented} | {hex: "x,y,kind|...", d}], tags: ["1 experience", ...], lost: 1 (used up for the scenario) | 2 (for good)}.
export const GAP = "Part of this text is missing here. Read the physical card.";
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s, signed = (n, plus) => String(n).startsWith("-") ? "−" + String(n).slice(1) : (plus ? "+" : "") + n;
const PLAIN = new Set(["attack", "move", "range", "target", "heal", "shield", "retaliate", "loot", "push", "pull", "pierce", "jump", "fly", "teleport"]);
const MODIFIER = { double: "2×", plus0: "+0", minus1: "−1", minus2: "−2", plus1: "+1", plus2: "+2" }, SLOT = { small: "small", head: "head", body: "body", legs: "legs", onehand: "one-hand", twohand: "two-hand" };
const words = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l.at(-1);
const element = v => words(String(v).split(":").map(e => e === "wild" ? "any element" : cap(e)));

// labels = {data, app}: the project's own label files. Keys can contain dots, and "" holds the text of a label that also has children.
export function writer(labels) {
  const find = (o, path) => {
    for (let i = 0; i < path.length && o && typeof o === "object"; i++) { const rest = path.slice(i).join("."); if (rest in o) { o = o[rest]; break; } o = o[path[i]]; if (o === undefined) return; }
    return o && typeof o === "object" ? o[""] : o;
  };
  function label(key) {
    const [name, ...args] = key.split(":").map(s => s.trim()), p = name.split("."), arg = args[0], last = p.at(-1);
    if (last === "wip") return GAP; // marked as unfinished in the source
    if (p[0] === "data") {
      if (p[1] === "characterColored" || p[1] === "characterIconColored") return arg || "";
      const v = find(labels.data, p.slice(1));
      return v === undefined ? GAP : text(v);
    }
    if (p[1]?.startsWith("characterIcon")) return "";
    if (p[1] === "action") {
      if (last === "valueSign") return `${signed(arg, true)} ${cap(p[2])}`;
      if (!PLAIN.has(last)) throw new Error("unknown action label " + key);
      return cap(last) + (arg ? " " + arg : "");
    }
    if (p[1] === "condition") return cap(p[2]);
    if (p[1] === "element") return p[2] === "consume" || arg === "minus" ? "Consume " + element(p[2] === "consume" ? p[3] : p[2]) : element(p[2]);
    if (p[1] === "checkmark") return "checkmarks";
    if (p[1] === "damage") return arg ? arg + " damage" : "damage";
    if (p[1] === "attackmodifier" && MODIFIER[last]) return MODIFIER[last];
    if (p[1] === "items" && SLOT[last]) return SLOT[last];
    if (p[1] === "card") { if (last === "experience") return arg ? arg + " experience" : "experience"; if (["recover", "refresh", "lost"].includes(last)) return cap(last); }
    const v = find(labels.app, p);
    if (v === undefined) throw new Error("unknown label " + key);
    return text(String(v).replace(/\{(\d)\}/g, (_, n) => args[n] ?? ""));
  }
  const text = s => String(s).replace(/<br\s*\/?>/g, " ").replace(/%([^%]+)%/g, (_, k) => label(k)).replace(/<[^>]*>/g, "").replace(/&mdash;/g, "—").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").replace(/ ([.,:;])/g, "$1")
    .replace(/\badd target target\b/gi, "Add Target").replace(/\b([A-Za-z]{3,}) \1\b/g, "$1").trim(); // an icon followed by its own name

  function value(a) {
    const add = ["add", "plus", "addition"].includes(a.valueType), v = a.value === undefined ? "" : text(a.value);
    if (a.type === "jump") return "Jump";
    if (!v) return cap(a.type);
    return add ? `${signed(v, true)} ${cap(a.type)}` : a.valueType === "minus" ? `−${v} ${cap(a.type)}` : `${cap(a.type)} ${v}`;
  }
  // One action in words, without what belongs to it. null = nothing to say.
  function phrase(a) {
    if (PLAIN.has(a.type)) return value(a);
    switch (a.type) {
      case "custom": case "hint": return text(a.value); // a hint explains the actions above it, on the cards for the first scenarios
      case "condition": { const [c, n] = String(a.value).split(":"); return cap(c) + (n ? " " + n : ""); }
      case "sufferDamage": return `Suffer ${a.value} damage`;
      case "specialTarget": { const [k, ...args] = String(a.value).split(":"); return k === "self" ? "Self" : label(["game.specialTarget." + k, ...args].join(":")); }
      case "element": return (a.valueType === "minus" ? "Consume " : "Create ") + element(a.value);
      case "card": { const [k, n] = String(a.value).split(":"); if (k === "experience") return n + " experience"; if (k === "round") return "Round bonus"; if (k === "persistent") return "Persistent bonus"; if (k === "lost") return "Lost"; throw new Error("unknown card mark " + a.value); }
      case "concatenationSpacer": return null;
    }
    throw new Error("unknown action " + JSON.stringify(a).slice(0, 200));
  }

  function side(actions, lost, loss) {
    const lines = [], tags = [], slots = [];
    let depthInBonus = 0;
    const say = (t, d) => { if (t) lines.push({ t, d }); };
    const isConsume = a => a.type === "element" && a.valueType === "minus";
    const mark = a => { // things printed at the edge of the card, not part of the text
      if (a.type === "concatenationSpacer") return true;
      if (depthInBonus) return false;
      if (a.type === "element" && !isConsume(a) && !a.subActions?.length) { tags.push(phrase(a)); return true; }
      if (a.type !== "card") return false;
      const [k, n] = String(a.value).split(":");
      if (k === "slot" || k === "slotXp") slots.push(k === "slotXp" ? +n : 0); else if (k === "lost") lost = true; else tags.push(phrase(a));
      return true;
    };
    const summon = (s, d) => {
      const stat = [s.health && "Hit points " + text(s.health), s.movement && "Move " + text(s.movement), s.attack && "Attack " + text(s.attack), s.range && "Range " + text(s.range), s.flying && "Flying"].filter(Boolean);
      say(`Summon ${s.count > 1 ? s.count + " × " : ""}${text(find(labels.data, ["summon", s.name]) ?? s.name.split("-").map(cap).join(" "))}`, d); say(stat.join(" · "), d + 1);
      for (const x of [s.action, s.additionalAction]) if (x) one(x, d + 1);
    };
    function one(a, d) {
      if (mark(a)) return;
      const subs = a.subActions || [];
      if (a.type === "area") {
        const hex = String(a.value).split("|").map(h => { const m = /^\((\d+),(\d+),(\w+)\)$/.exec(h); if (!m) throw new Error("unknown area " + a.value); return m; }).filter(m => m[3] !== "enhance" && m[3] !== "invisible");
        for (const m of hex) if (!["active", "target"].includes(m[3])) throw new Error("unknown hex " + m[3]);
        lines.push({ hex: hex.map(m => `${m[1]},${m[2]},${m[3] === "active" ? "a" : "t"}`).join("|"), d });
      } else if (a.type === "summon") summon(a.valueObject, d);
      else if (a.type === "grid") for (const x of subs) one(x, d);
      else if (a.type === "concatenation") row(subs, a.value, d);
      else if (isConsume(a)) bonus([a], subs, d);
      else if (a.type === "box") { say(text(a.value), d); for (const x of subs) one(x, d + 1); }
      else { say(phrase(a), d); for (const x of subs) one(x, d + 1); }
    }
    // "Consume Fire: +1 Attack, 1 experience"
    function bonus(consumed, subs, d) {
      depthInBonus++;
      const at = lines.length; for (const x of subs) one(x, 0);
      depthInBonus--;
      const got = lines.splice(at), first = got.filter(l => l.t).map(l => l.t);
      const join = subs.every(x => x.type === "custom") ? " " : ", "; // two pieces of one sentence, or separate bonuses
      say(`Consume ${words(consumed.flatMap(c => String(c.value).split(":")).map(element))}${first.length ? ": " + first.join(join) : ""}`, d);
      for (const l of got) if (l.hex) lines.push({ hex: l.hex, d: d + 1 });
    }
    // Several actions printed on one row
    function row(list, join, d) {
      const parts = [], after = []; let waiting = [];
      for (const a of list) {
        if (mark(a)) continue;
        if (isConsume(a)) { waiting.push(a); if (a.subActions?.length) { const w = waiting; waiting = []; after.push(() => bonus(w, a.subActions, d)); } continue; }
        if (["concatenation", "grid", "box", "area", "summon"].includes(a.type)) { after.push(() => one(a, d)); continue; }
        parts.push(phrase(a)); for (const x of a.subActions || []) after.push(() => one(x, d + 1));
      }
      if (waiting.length) { const w = waiting; after.unshift(() => bonus(w, [], d)); }
      const and = /^and(?::(\d))?$/.exec(join || ""), n = and ? +(and[1] || parts.length) : 0;
      say([...(n ? [words(parts.slice(0, n))] : []), ...parts.slice(n)].filter(Boolean).join(", "), d);
      for (const f of after) f();
    }
    for (const a of actions || []) one(a, 0);
    if (slots.length) { const xp = slots.flatMap((x, i) => x ? [`${x} experience on use ${i + 1}`] : []); tags.push(slots.length + (slots.length > 1 ? " uses" : " use") + (xp.length ? ` (${xp.join(", ")})` : "")); }
    return { lines, tags: [...new Set(tags)], ...((loss || lost) && { lost: loss ? 2 : 1 }) };
  }
  // Requirements the tracker can count from what it already holds get a "from".
  const FROM = { gold: ["gold", "Gold owned"], donatedGold: ["donated"], exhaustedSelf: [undefined, "Times exhausted"] };
  return {
    words: text,
    quest: q => ({ id: Number(q.cardId), name: text(find(labels.data, ["personalQuest", "gh", q.cardId])), ...(q.unlockCharacter && { box: q.unlockCharacter }), ...(q.openEnvelope && { envelope: q.openEnvelope }),
      goals: q.requirements.map(r => {
        const [kind, arg] = (r.autotrack || "").split(":"), [from, own] = kind === "itemType" ? ["slots:" + arg] : FROM[kind] || [];
        return { text: own || cap(text(r.name)), count: r.counter, ...(from && { from }), ...(r.requires?.length && { after: r.requires }) };
      }) }),
    card: a => ({ top: side(a.actions, a.lost, a.loss), bottom: side(a.bottomActions, a.bottomLost, a.bottomLoss) }),
    item: i => {
      const s = side(i.actions, false, false);
      if (i.summon) { const x = side([{ type: "summon", valueObject: { ...i.summon, count: 1 } }]); s.lines.push(...x.lines); }
      if (i.slots) s.tags.push(i.slots + " uses");
      if (i.minusOne) s.tags.push(`Adds ${i.minusOne} −1 ${i.minusOne > 1 ? "cards" : "card"} to your attack modifier deck`);
      if (i.spent) s.tags.push("Spent after use"); if (i.consumed) s.tags.push("Consumed after use"); if (i.loss) s.tags.push("Lost after use");
      return { lines: s.lines, tags: s.tags };
    }
  };
}
