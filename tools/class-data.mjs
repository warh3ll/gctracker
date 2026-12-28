// Builds the private class data file (icons, perks, ability cards, items) from the Gloomhaven Secretariat project:
//   node tools/class-data.mjs <folder outside this repository>        Gloomhaven
//   node tools/class-data.mjs <folder outside this repository> jotl   Jaws of the Lion, with its scenarios
// The result holds game content, so it must never be committed. Upload it on the tracker's Data page.
// Extra class names can be put in names.json in the same folder: {"class-id": ["Name", "Other name"]}.
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { readClassFile, readGameFile } from "../js/perks.js";
import { writer, GAP } from "./card-text.mjs";
import { lists } from "./jotl.mjs";

const SOURCE = "https://raw.githubusercontent.com/Lurkars/gloomhavensecretariat/", LIST = "https://api.github.com/repos/Lurkars/gloomhavensecretariat/";
const WORDS = ["no", "one", "two", "three", "four", "five", "six"], cap = s => s[0].toUpperCase() + s.slice(1);
const MODIFIER = { minus2: "−2", minus1: "−1", plus0: "+0", plus1: "+1", plus2: "+2", plus3: "+3", plus4: "+4" };
const CUSTOM = { "%game.custom.perks.ignoreNegativeItem%": "Ignore negative item effects", "%game.custom.perks.ignoreNegativeScenario%": "Ignore negative scenario effects" };

const TARGET = { self: ", Self", allyShort: ", Ally" };
// say turns the source's own text into words, for effects that are a sentence of their own.
function effect(e, say) {
  const self = (e.effects || []).map(x => { if (x.type !== "specialTarget" || !TARGET[x.value]) throw new Error("unknown effect " + JSON.stringify(x)); return TARGET[x.value]; }).join("");
  if (e.type === "custom" && say) return `“${say(e.value)}”`;
  if (e.type === "condition" || e.type === "element") return cap(e.value) + self;
  if (e.type === "target") return "Add Target" + self;
  if (e.type === "refreshItem") return "Refresh an Item" + self;
  if (["heal", "pierce", "pull", "push", "shield"].includes(e.type)) return `${cap(e.type)} ${e.value}${self}`;
  throw new Error("unknown effect " + JSON.stringify(e));
}
function card({ count, attackModifier: m }, say) {
  if (!(m.type in MODIFIER) || !WORDS[count]) throw new Error("unknown card " + JSON.stringify(m));
  const fx = (m.effects || []).map(e => effect(e, say)).join(", ");
  const value = m.rolling && m.type === "plus0" && fx ? "" : MODIFIER[m.type]; // printed without the +0
  return { text: [WORDS[count], m.rolling && "rolling", value, fx].filter(Boolean).join(" "), many: count > 1 };
}
const cards = (list, say) => { const c = list.map(x => card(x, say)); return c.map(x => x.text).join(" and ") + (c.at(-1).many ? " cards" : " card"); };
export function perkText(p, say) {
  if (p.custom && !CUSTOM[p.custom]) throw new Error("unknown perk " + p.custom);
  const lead = CUSTOM[p.custom], c = p.cards || [];
  if (!c.length) { if (!lead) throw new Error("empty perk"); return lead; }
  const text = p.type === "remove" ? "remove " + cards(c, say) : p.type === "add" ? "add " + cards(c, say)
    : p.type === "replace" && c.length > 1 ? `replace ${cards(c.slice(0, 1), say)} with ${cards(c.slice(1), say)}` : null;
  if (!text) throw new Error("unknown perk type " + p.type);
  return lead ? `${lead} and ${text}` : cap(text);
}

// The label files hold the same tree, with the texts of locked content in a second file.
const merge = (a, b) => { for (const k in b) a[k] = a[k] && typeof a[k] === "object" && typeof b[k] === "object" ? merge(a[k], b[k]) : b[k]; return a; };

const game = { gh: { file: "gloomhaven-class-book-data.json" }, jotl: { file: "jaws-of-the-lion-book-data.json" } };
async function build(folder, id = "gh") {
  if (!game[id]) throw new Error("Unknown game: " + id);
  const inside = relative(fileURLToPath(new URL("..", import.meta.url)), folder);
  if (!inside.startsWith("..") && !isAbsolute(inside)) throw new Error("Choose a folder outside this repository: the file must not be committed.");
  const get = async (url, as) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r[as](); };
  const commit = (await get(LIST + "commits/main", "json")).sha, file = path => SOURCE + commit + "/" + path;
  const data = `data/${id}/`, folderOf = async name => (await get(LIST + `contents/${data}${name}?ref=` + commit, "json")).filter(f => f.type === "file" && f.name.endsWith(".json")).map(f => f.name.slice(0, -5));
  const ids = await folderOf("character");
  let names = {}; try { names = JSON.parse(await readFile(join(folder, "names.json"), "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const [label, spoiler, app] = await Promise.all([data + "label/en.json", data + "label/spoiler/en.json", "src/assets/locales/en.json"].map(f => get(file(f), "json")));
  const labels = merge(label, spoiler), write = writer({ data: labels, app });
  const classes = await Promise.all(ids.map(async cls => {
    const [c, d, svg] = await Promise.all([get(file(`${data}character/${cls}.json`), "json"), get(file(`${data}character/deck/${cls}.json`), "json"), get(file(`src/assets/images/character/icons/${id}-${cls}.svg`), "text")]);
    return { id: cls, names: [...new Set([...(names[cls] || []), cls.split("-").map(cap).join(" ")])], hand: c.handSize, hp: c.stats.map(s => s.health), icon: Buffer.from(svg).toString("base64"),
      perks: c.perks.map(p => ({ text: perkText(p, write.words), count: p.count })), cards: d.abilities.map(a => ({ id: a.cardId, name: a.name, level: a.level, initiative: a.initiative, text: write.card(a) })) };
  }));
  let story = null;
  if (id === "jotl") {
    const all = async name => Promise.all((await folderOf(name)).map(f => get(file(`${data}${name}/${f}.json`), "json")));
    story = lists(await all("scenarios"), await all("sections"), m => labels.monster[m]);
    story.lists.classes = classes.map(c => c.names[0]).sort();
  }
  const items = (await get(file(data + "items.json"), "json")).map(i => ({ id: i.id, name: i.name, slot: i.slot, cost: i.cost, count: i.count,
    ...(story ? { after: story.after[i.id], gives: story.gives[i.id] } : { prosperity: i.unlockProsperity }), text: write.item(i) }));
  // names.json can also correct a quest's name: {"quest-1": ["Name"]}.
  const quests = (story ? [] : await get(file(data + "personal-quests.json"), "json")).map(write.quest).map(q => ({ ...q, name: names["quest-" + q.id]?.[0] ?? q.name }));
  const classFile = readClassFile({ app: "gloomhaven-tracker-classes", format: 1, source: "github.com/Lurkars/gloomhavensecretariat @ " + commit, classes, items, quests });
  const out = story ? readGameFile({ app: "gloomhaven-tracker-jotl", format: 1, lists: story.lists, classFile }) : classFile;
  const path = join(folder, game[id].file); // .gitignore blocks *book-data*.json too
  await writeFile(path, JSON.stringify(out));
  const gaps = classes.reduce((n, c) => n + c.cards.filter(x => JSON.stringify(x.text).includes(GAP)).length, 0);
  console.log(`${path}\n${classes.length} classes, ${classes.reduce((n, c) => n + c.perks.length, 0)} perks, ${classes.reduce((n, c) => n + c.cards.length, 0)} cards, ${items.length} items, ${story ? story.lists.scenarios.length + " scenarios" : quests.length + " personal quests"}, ${JSON.stringify(out).length} characters. ${gaps} cards have text missing in the source.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error("Give a folder outside this repository."); process.exitCode = 1; }
  else await build(resolve(process.argv[2]), process.argv[3]);
}
