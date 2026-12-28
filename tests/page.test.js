// Drives the real page in a phone-sized browser against the Firebase emulator.
// PAGE_BOOK and PAGE_SAVE can point at private files outside the repository to test with real data; SHOTS saves screenshots.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import * as Save from "../js/savecode.js";
import * as fixtures from "./fixtures.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), SHOTS = process.env.SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const book = process.env.PAGE_BOOK ? await readFile(process.env.PAGE_BOOK, "utf8") : JSON.stringify(fixtures.book);
const save = await Save.decode(process.env.PAGE_SAVE ? await readFile(process.env.PAGE_SAVE, "utf8") : JSON.stringify(fixtures.save));
const FS = "http://127.0.0.1:8080/v1/projects/demo-gctracker/databases/(default)/documents/";
const admin = { Authorization: "Bearer owner", "Content-Type": "application/json" };
let server, browser, base;

before(async () => {
  server = createServer(async (q, r) => {
    const p = normalize(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html");
    try { const b = await readFile(join(ROOT, p)); r.writeHead(200, { "Content-Type": TYPES[extname(p)] || "text/plain" }).end(b); } catch { r.writeHead(404).end(); }
  }).listen(0, "127.0.0.1");
  await new Promise(ok => server.once("listening", ok));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  assert.ok((await fetch(FS.replace("/v1/", "/emulator/v1/").slice(0, -1), { method: "DELETE" })).ok);
  await fetch(FS + "members/owner@example.com", { method: "PATCH", headers: admin, body: JSON.stringify({ fields: { role: { stringValue: "owner" } } }) });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(path = "?emulator") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  // The same SDK files that gstatic serves, from the installed package, so the test needs no network.
  await ctx.route("https://www.gstatic.com/firebasejs/**", async r => r.fulfill({ contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" }, body: await readFile(join(ROOT, "node_modules/firebase", new URL(r.request().url()).pathname.split("/").pop())) }));
  await ctx.route("**/js/store.js", async r => {
    const src = await readFile(join(ROOT, "js/store.js"), "utf8"), popup = "A.signInWithPopup(auth, provider)";
    assert.ok(src.includes(popup));
    await r.fulfill({ contentType: "text/javascript", body: src.replace(popup, "A.signInWithCredential(auth, A.GoogleAuthProvider.credential(window.testToken))") });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const page = await ctx.newPage();
  page.errors = []; page.on("pageerror", e => page.errors.push(e.message));
  await page.goto(base + path);
  return page;
}
// Google's pop-up needs the internet, so the page's one signInWithPopup call is swapped for a test Google account.
async function signIn(page, email, name) {
  await page.evaluate(token => { window.testToken = token; }, JSON.stringify({ sub: email, email, email_verified: true, name }));
  await page.click("#signIn");
}
const text = (page, sel) => page.locator(sel).innerText();
const until = (page, sel, re) => page.locator(sel).filter({ hasText: re }).waitFor({ timeout: 8000 });
async function restore(page, code) {
  await page.click('[data-tab="notes"]'); await page.fill("#bkIn", code); await page.click("#bkImport");
  await until(page, "#bkImport", /records now/); await page.click("#bkImport");
  await until(page, "#bkMsg", /Restored|failed/); return text(page, "#bkMsg");
}

test("without Firebase settings the page says so", async () => {
  const p = await open(""); await p.locator("#gateMsg").waitFor();
  const cfg = await readFile(join(ROOT, "js/firebase-config.js"), "utf8");
  if (/apiKey: ""/.test(cfg)) await until(p, "#gateMsg", /isn't connected/);
  await p.context().close();
});

test("owner loads the book, restores, invites; player edits live and is shut out", async () => {
  const owner = await open(); await signIn(owner, "owner@example.com", "Olive Owner");
  await until(owner, "#bookMissing", /isn't loaded/);
  await owner.setInputFiles("#bookFile", { name: "book.json", mimeType: "application/json", buffer: Buffer.from(book) });
  await until(owner, "#bookState", /Loaded:/);

  const n = Save.count(save);
  assert.match(await restore(owner, await Save.encode(save)), new RegExp(`all ${n} records match`));
  const totals = t => Object.values(save.collections.ledger).filter(e => e.track === t).reduce((a, e) => a + e.delta, 0);
  await owner.click('[data-tab="party"]');
  assert.equal(await text(owner, "#repVal"), "+" + totals("rep"));
  assert.match(await text(owner, "#prosChecks"), new RegExp(`^${totals("pros")} of`));
  assert.equal(await text(owner, "#goldVal"), totals("gold") + " gold");
  await until(owner, "#logList li >> nth=0", /Olive Owner/); // old entries got the owner's name
  assert.equal(await owner.inputValue("#partyName"), save.collections.party.info.name);
  assert.match(await text(owner, "#status"), new RegExp(`^${Object.values(save.collections.progress).filter(p => p.done).length} scenarios completed`));

  for (const tab of ["party", "achievements", "scenarios", "setup", "retirements", "notes"]) {
    await owner.click(`[data-tab="${tab}"]`);
    const w = await owner.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(w[0] <= w[1], `${tab} is wider than the phone: ${w}`);
    if (SHOTS) await owner.screenshot({ path: `${SHOTS}/${tab}.png`, fullPage: true });
  }

  const player = await open(); await signIn(player, "pat@example.com", "Pat Player");
  await until(player, "#gateMsg", /isn't on the invite list/);
  if (SHOTS) await player.screenshot({ path: `${SHOTS}/gate.png` });
  await owner.click('[data-tab="party"]'); await owner.fill("#inviteEmail", "Pat@Example.com"); await owner.click("#inviteForm button");
  await player.locator("#app").waitFor(); // opens by itself
  await until(player, "#status", /scenarios completed/);
  assert.equal(await player.locator("#ownerPanel").isVisible(), false);
  await player.click('[data-tab="notes"]'); assert.equal(await player.locator("#bkRestore").isVisible(), false);

  await player.click('[data-tab="party"]'); await player.fill("#repReason", "Live test"); await player.click("#repUp");
  await until(owner, "#logList li >> nth=0", /Live test[\s\S]*Pat Player/);
  assert.equal(await text(owner, "#repVal"), "+" + (totals("rep") + 1));

  // every kind of edit, as the player
  await player.click('[data-tab="scenarios"]');
  const next = player.locator("#scenNow [data-done]").first(), num = await next.getAttribute("data-done");
  await next.click(); await until(player, "#toast", new RegExp(`Scenario ${num} completed`));
  await player.click('[data-tab="achievements"]');
  const add = player.locator("#bookList [data-book]").first(), earned = parseInt(await text(player, "#bookCount"));
  await add.click(); await until(player, "#bookCount", new RegExp(`^${earned + 1} of`));
  await player.click('[data-tab="notes"]'); await player.fill("#noteTitle", "A note"); await player.click("#noteSave"); await until(player, "#noteList", /A note/);
  await player.click('[data-tab="retirements"]'); await player.fill("#retName", "Robin"); await player.selectOption("#retClass", { index: 1 }); await player.click("#retSave"); await until(player, "#retList", /Robin/);
  await player.click('[data-tab="setup"]'); await player.selectOption("#suScen", "1"); await player.click('#suPlayers [data-p="4"]'); await until(player, "#suOut", /4 players/);
  assert.ok(await player.locator("#suOut img").count() > 0);

  // an exact restore puts everything back and keeps a copy of what was there
  await owner.click('[data-tab="notes"]'); await owner.check("#bkWipe");
  const dl = owner.waitForEvent("download");
  assert.match(await restore(owner, await Save.encode(save)), new RegExp(`all ${n} records match[\\s\\S]*before`));
  const kept = await Save.decode(await readFile(await (await dl).path(), "utf8"));
  assert.ok(Object.values(kept.collections.notes).some(x => x.title === "A note"));
  await player.click('[data-tab="retirements"]'); await until(player, "#retCount", new RegExp(`^${Object.keys(save.collections.retirements).length} retired`));

  await owner.click('[data-tab="party"]');
  const rm = owner.locator('[data-rm="members/pat@example.com"]'); await rm.click(); await rm.click();
  await until(player, "#gateMsg", /isn't on the invite list/);
  await owner.click("#signOut"); await until(owner, "#gateMsg", /Sign in to open/);
  assert.deepEqual([...owner.errors, ...player.errors], []);
});
