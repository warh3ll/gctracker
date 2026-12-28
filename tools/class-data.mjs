// Builds the private class data file (icons, perks, ability cards, items) from the Gloomhaven Secretariat project:
//   node tools/class-data.mjs <folder outside this repository>
// The result holds game content, so it must never be committed. Upload it on the tracker's Data page.
// Extra class names can be put in names.json in the same folder: {"class-id": ["Name", "Other name"]}.
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { readClassFile } from "../js/perks.js";
import { writer, GAP } from "./card-text.mjs";

const SOURCE = "https://raw.githubusercontent.com/Lurkars/gloomhavensecretariat/", LIST = "https://api.github.com/repos/Lurkars/gloomhavensecretariat/";
const WORDS = ["no", "one", "two", "three", "four", "five", "six"], cap = s => s[0].toUpperCase() + s.slice(1);
const MODIFIER = { minus2: "−2", minus1: "−1", plus0: "+0", plus1: "+1", plus2: "+2", plus3: "+3", plus4: "+4" };
const CUSTOM = { "%game.custom.perks.ignoreNegativeItem%": "Ignore negative item effects", "%game.custom.perks.ignoreNegativeScenario%": "Ignore negative scenario effects" };

function effect(e) {
  const self = (e.effects || []).map(x => { if (x.type !== "specialTarget" || x.value !== "self") throw new Error("unknown effect " + JSON.stringify(x)); return ", Self"; }).join("");
  if (e.type === "condition" || e.type === "element") return cap(e.value) + self;
  if (e.type === "target") return "Add Target" + self;
  if (e.type === "refreshItem") return "Refresh an Item" + self;
  if (["heal", "pierce", "pull", "push", "shield"].includes(e.type)) return `${cap(e.type)} ${e.value}${self}`;
  throw new Error("unknown effect " + JSON.stringify(e));
}
function card({ count, attackModifier: m }) {
  if (!(m.type in MODIFIER) || !WORDS[count]) throw new Error("unknown card " + JSON.stringify(m));
  const fx = (m.effects || []).map(effect).join(", ");
  const value = m.rolling && m.type === "plus0" && fx ? "" : MODIFIER[m.type]; // printed without the +0
  return { text: [WORDS[count], m.rolling && "rolling", value, fx].filter(Boolean).join(" "), many: count > 1 };
}
const cards = list => { const c = list.map(card); return c.map(x => x.text).join(" and ") + (c.at(-1).many ? " cards" : " card"); };
export function perkText(p) {
  if (p.custom && !CUSTOM[p.custom]) throw new Error("unknown perk " + p.custom);
  const lead = CUSTOM[p.custom], c = p.cards || [];
  if (!c.length) { if (!lead) throw new Error("empty perk"); return lead; }
  const text = p.type === "remove" ? "remove " + cards(c) : p.type === "add" ? "add " + cards(c)
    : p.type === "replace" && c.length > 1 ? `replace ${cards(c.slice(0, 1))} with ${cards(c.slice(1))}` : null;
  if (!text) throw new Error("unknown perk type " + p.type);
  return lead ? `${lead} and ${text}` : cap(text);
}

// The label files hold the same tree, with the texts of locked content in a second file.
const merge = (a, b) => { for (const k in b) a[k] = a[k] && typeof a[k] === "object" && typeof b[k] === "object" ? merge(a[k], b[k]) : b[k]; return a; };

async function build(folder) {
  const inside = relative(fileURLToPath(new URL("..", import.meta.url)), folder);
  if (!inside.startsWith("..") && !isAbsolute(inside)) throw new Error("Choose a folder outside this repository: the file must not be committed.");
  const get = async (url, as) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r[as](); };
  const commit = (await get(LIST + "commits/main", "json")).sha, file = path => SOURCE + commit + "/" + path;
  const ids = (await get(LIST + "contents/data/gh/character?ref=" + commit, "json")).filter(f => f.type === "file" && f.name.endsWith(".json")).map(f => f.name.slice(0, -5));
  let names = {}; try { names = JSON.parse(await readFile(join(folder, "names.json"), "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const [label, spoiler, app] = await Promise.all(["data/gh/label/en.json", "data/gh/label/spoiler/en.json", "src/assets/locales/en.json"].map(f => get(file(f), "json")));
  const write = writer({ data: merge(label, spoiler), app });
  const classes = await Promise.all(ids.map(async id => {
    const [c, d, svg] = await Promise.all([get(file(`data/gh/character/${id}.json`), "json"), get(file(`data/gh/character/deck/${id}.json`), "json"), get(file(`src/assets/images/character/icons/gh-${id}.svg`), "text")]);
    return { id, names: [...new Set([...(names[id] || []), id.split("-").map(cap).join(" ")])], hand: c.handSize, hp: c.stats.map(s => s.health), icon: Buffer.from(svg).toString("base64"),
      perks: c.perks.map(p => ({ text: perkText(p), count: p.count })), cards: d.abilities.map(a => ({ id: a.cardId, name: a.name, level: a.level, initiative: a.initiative, text: write.card(a) })) };
  }));
  const items = (await get(file("data/gh/items.json"), "json")).map(i => ({ id: i.id, name: i.name, slot: i.slot, cost: i.cost, count: i.count, prosperity: i.unlockProsperity, text: write.item(i) }));
  // names.json can also correct a quest's name: {"quest-1": ["Name"]}.
  const quests = (await get(file("data/gh/personal-quests.json"), "json")).map(write.quest).map(q => ({ ...q, name: names["quest-" + q.id]?.[0] ?? q.name }));
  const out = readClassFile({ app: "gloomhaven-tracker-classes", format: 1, source: "github.com/Lurkars/gloomhavensecretariat @ " + commit, classes, items, quests });
  const path = join(folder, "gloomhaven-class-book-data.json"); // .gitignore blocks *book-data*.json too
  await writeFile(path, JSON.stringify(out));
  const gaps = classes.reduce((n, c) => n + c.cards.filter(x => JSON.stringify(x.text).includes(GAP)).length, 0);
  console.log(`${path}\n${classes.length} classes, ${classes.reduce((n, c) => n + c.perks.length, 0)} perks, ${classes.reduce((n, c) => n + c.cards.length, 0)} cards, ${items.length} items, ${quests.length} personal quests, ${JSON.stringify(out).length} characters. ${gaps} cards have text missing in the source.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error("Give a folder outside this repository."); process.exitCode = 1; }
  else await build(resolve(process.argv[2]));
}
