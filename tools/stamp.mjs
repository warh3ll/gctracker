// Puts a version on every script and stylesheet address in index.html, so a browser never runs a new page with old files:
//   npm run stamp
// The version is made from the files' contents. tests/stamp.test.js fails when it's out of date.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = new URL("../", import.meta.url), read = async path => (await readFile(new URL(path, root), "utf8")).replace(/\r\n/g, "\n"); // the same on Windows and elsewhere
export async function stamped() {
  const scripts = (await readdir(new URL("js/", root))).filter(f => f.endsWith(".js")).sort().map(f => "js/" + f), hash = createHash("sha256");
  for (const f of [...scripts, "css/style.css"]) hash.update(f + "\n" + await read(f) + "\n");
  const v = "?v=" + hash.digest("hex").slice(0, 10), put = (html, re, to) => { if (html.match(new RegExp(re, "g"))?.length !== 1) throw new Error("index.html should have one " + re); return html.replace(re, () => to); };
  let html = await read("index.html");
  html = put(html, /href="css\/style\.css[^"]*"/, `href="css/style.css${v}"`);
  html = put(html, /src="js\/app\.js[^"]*"/, `src="js/app.js${v}"`);
  // The scripts import each other by their plain names. This map sends those imports to the versioned addresses too.
  return put(html, /<script type="importmap">[^<]*<\/script>/, `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(scripts.map(f => ["./" + f, "./" + f + v])) })}</script>`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { await writeFile(new URL("index.html", root), await stamped()); console.log("index.html is up to date."); }
