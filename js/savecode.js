// Save code = "GHT1." + base64url(deflate(JSON)); "GHT0." = base64url(JSON) when compression is unavailable.
// The JSON doesn't depend on the storage: {app, format, exportedAt, collections:{name:{id:fields}}}.
// "people" (author id -> name) is optional: codes from the first tracker don't have it.
export const COLLECTIONS = ["ledger", "achievements", "progress", "notes", "retirements", "townrecords", "party", "characters"];
// Kinds of data added later. A code without them says nothing about them, so restoring it must leave them alone.
const ADDED = ["characters"];
const ID = /^(?!\.{1,2}$)(?!__.*__$)[A-Za-z0-9_.-]{1,100}$/;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

const b64u = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = t => { t = t.replace(/-/g, "+").replace(/_/g, "/"); while (t.length % 4) t += "="; return Uint8Array.from(atob(t), c => c.charCodeAt(0)); };
const pipe = async (u8, stream) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());

export async function encode(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === "function") return "GHT1." + b64u(await pipe(raw, new CompressionStream("deflate")));
  return "GHT0." + b64u(raw);
}

// Accepts a save code or the contents of a backup .json file. Throws if anything in it can't be restored.
export async function decode(text) {
  let json = String(text || "").trim();
  if (/^GHT[01]\./.test(json)) {
    const bytes = unb64u(json.slice(5).replace(/\s+/g, ""));
    json = new TextDecoder().decode(json[3] === "1" ? await pipe(bytes, new DecompressionStream("deflate")) : bytes);
  }
  const o = JSON.parse(json);
  if (!isObj(o) || o.app !== "gloomhaven-tracker" || !isObj(o.collections)) throw new Error("not a save");
  for (const name of COLLECTIONS) {
    if (ADDED.includes(name) && !(name in o.collections)) continue;
    const c = o.collections[name] ??= {};
    if (!isObj(c)) throw new Error("bad collection " + name);
    for (const [id, rec] of Object.entries(c)) if (!ID.test(id) || !isObj(rec)) throw new Error(`bad record ${name}/${id}`);
  }
  if (Object.keys(o.collections.party).some(id => id !== "info")) throw new Error("bad party record");
  return o;
}

export const count = o => COLLECTIONS.reduce((n, c) => n + Object.keys(o.collections[c] || {}).length, 0);

// Same content regardless of key order.
export const canonical = v => Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]"
  : isObj(v) ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}"
  : JSON.stringify(v);

// Lists the "collection/id" paths where `stored` doesn't match the save. With `exact`, extra stored records count too.
export function differences(save, stored, exact) {
  const out = [];
  for (const c of COLLECTIONS) {
    if (!save.collections[c]) continue;
    const want = save.collections[c] || {}, have = stored[c] || {};
    for (const id of Object.keys(want)) if (!(id in have) || canonical(want[id]) !== canonical(have[id])) out.push(c + "/" + id);
    if (exact) for (const id of Object.keys(have)) if (!(id in want)) out.push(c + "/" + id);
  }
  return out;
}

// How many records each person made, edited or unlocked.
export function authors(save) {
  const n = {};
  for (const c of COLLECTIONS) for (const r of Object.values(save.collections[c] || {}))
    for (const id of new Set([r.by, r.editedBy, r.unlockedBy, r.choiceBy, r.levelBy])) if (typeof id === "string" && id) n[id] = (n[id] || 0) + 1;
  return n;
}
