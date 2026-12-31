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
    const p = normalize(new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
    try { const b = await readFile(join(ROOT, p)); r.writeHead(200, { "Content-Type": TYPES[extname(p)] || "text/plain" }).end(b); } catch { r.writeHead(404).end(); }
  }).listen(0, "127.0.0.1");
  await new Promise(ok => server.once("listening", ok));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  assert.ok((await fetch(FS.replace("/v1/", "/emulator/v1/").slice(0, -1), { method: "DELETE" })).ok);
  await fetch(FS + "members/owner@example.com", { method: "PATCH", headers: admin, body: JSON.stringify({ fields: { role: { stringValue: "owner" } } }) });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(path = "?emulator", reducedMotion = "reduce") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, reducedMotion });
  // The same SDK files that gstatic serves, from the installed package, so the test needs no network.
  await ctx.route("https://www.gstatic.com/firebasejs/**", async r => r.fulfill({ contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" }, body: await readFile(join(ROOT, "node_modules/firebase", new URL(r.request().url()).pathname.split("/").pop())) }));
  await ctx.route(/\/js\/store\.js(\?|$)/, async r => {
    const src = await readFile(join(ROOT, "js/store.js"), "utf8"), popup = "A.signInWithPopup(auth, provider)";
    assert.ok(src.includes(popup));
    await r.fulfill({ contentType: "text/javascript", body: src.replace(popup, "A.signInWithCredential(auth, A.GoogleAuthProvider.credential(window.testToken))") });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.errors = []; page.on("pageerror", e => page.errors.push(e.message));
  await page.goto(base + path);
  return page;
}
// Google's pop-up needs the internet, so the page's one signInWithPopup call is swapped for a test Google account.
const PHOTO = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'%3E%3Crect width='9' height='9' fill='teal'/%3E%3C/svg%3E";
async function signIn(page, email, name, picture = PHOTO) {
  await page.evaluate(token => { window.testToken = token; }, JSON.stringify({ sub: email, email, email_verified: true, name, picture }));
  await page.click("#signIn");
}
const text = (page, sel) => page.locator(sel).innerText();
const until = (page, sel, re) => page.locator(sel).filter({ hasText: re }).waitFor({ timeout: 8000 });
// Pages are reached the way a phone user would: the menu button, then the drawer.
async function go(page, name) {
  await page.click("#menuButton"); await page.click(`#pages [href="#${name}"]`);
  await page.locator(`#tab-${name}`).waitFor(); await page.locator("#sidebar").waitFor({ state: "hidden" });
}
async function restore(page, code) {
  await go(page, "data"); await page.fill("#bkIn", code); await page.click("#bkImport");
  await until(page, "#bkImport", /records now/); await page.click("#bkImport");
  await until(page, "#bkMsg", /Restored|failed/); return text(page, "#bkMsg");
}

test("without Firebase settings the page says so", async () => {
  const p = await open(""); await p.locator("#gateMsg").waitFor();
  const cfg = await readFile(join(ROOT, "js/firebase-config.js"), "utf8");
  if (/apiKey: ""/.test(cfg)) await until(p, "#gateMsg", /isn't connected/);
  await p.context().close();
});

test("a browser that still has the old scripts gets the new ones with the new page", async () => {
  const ctx = await browser.newContext(), p = await ctx.newPage(), asked = []; let release = "old";
  // Like GitHub Pages: every file may be reused for 10 minutes. The old release has no versions in its page.
  const s = createServer(async (q, r) => {
    const u = new URL(q.url, "http://x"), path = u.pathname === "/" ? "/index.html" : u.pathname; asked.push(release + " " + u.pathname + u.search);
    let b; try { b = await readFile(join(ROOT, normalize(path)), "utf8"); } catch { return r.writeHead(404).end(); }
    if (path === "/index.html") b = b.replace(/<link[^>]*fonts\.googleapis[^>]*>/, ""); // not blocked with a route, because that turns the browser's cache off
    if (path === "/index.html" && release === "old") b = b.replace(/<script type="importmap">.*?<\/script>/, "").replace(/\?v=[0-9a-f]+/g, "");
    if (path === "/js/app.js") b = `import "./store.js"; document.title = "app ${release}";`;
    if (path === "/js/store.js") b = `document.documentElement.dataset.store = "${release}";`;
    r.writeHead(200, { "Content-Type": TYPES[extname(path)] || "text/plain", "Cache-Control": path === "/index.html" ? "no-cache" : "max-age=600" }).end(b);
  }).listen(0, "127.0.0.1");
  await new Promise(ok => s.once("listening", ok));
  const ran = async () => { await p.goto(`http://localhost:${s.address().port}/`); await p.waitForFunction(() => document.title.startsWith("app")); return p.evaluate(() => [document.title, document.documentElement.dataset.store]); };
  try {
    assert.deepEqual(await ran(), ["app old", "old"]); release = "new";
    assert.deepEqual(await ran(), ["app new", "new"]);
    assert.ok(asked.some(a => /^new \/js\/store\.js\?v=/.test(a)) && asked.some(a => /^new \/css\/style\.css\?v=/.test(a)));
  } finally { await ctx.close(); s.closeAllConnections(); s.close(); }
});
test("owner loads the book, restores, invites; player edits live and is shut out", async () => {
  const owner = await open(); await signIn(owner, "owner@example.com", "Olive Owner");
  await until(owner, "#bookMissing", /isn't loaded/);
  await owner.click("#menuButton"); await owner.locator("#accountPhoto").waitFor(); await owner.click("#drawerClose");
  await go(owner, "data");
  await owner.setInputFiles("#bookFile", { name: "book.json", mimeType: "application/json", buffer: Buffer.from(book) });
  await until(owner, "#bookState", /Loaded:/);

  const n = Save.count(save);
  assert.match(await restore(owner, await Save.encode(save)), new RegExp(`all ${n} records match`));
  const totals = t => Object.values(save.collections.ledger).filter(e => e.track === t).reduce((a, e) => a + e.delta, 0);
  await go(owner, "party");
  assert.equal(await text(owner, "#repVal"), "+" + totals("rep"));
  assert.match(await text(owner, "#prosChecks"), new RegExp(`^${totals("pros")} of`));
  assert.equal(await text(owner, "#goldVal"), totals("gold") + " gold");
  await go(owner, "log"); await until(owner, "#logList li >> nth=0", /Olive Owner/); // old entries got the owner's name
  assert.equal(await owner.inputValue("#partyName"), save.collections.party.info.name);
  assert.match(await text(owner, "#status"), new RegExp(`^${Object.values(save.collections.progress).filter(p => p.done).length} scenarios completed`));

  // old records have no completion date, so Home doesn't claim to know which scenario was last
  await go(owner, "home"); assert.equal(await text(owner, "#homeRep"), "+" + totals("rep"));
  if (!process.env.PAGE_SAVE) { assert.match(await text(owner, "#homeScenario"), /1 completed[\s\S]*#2 Test Attic/); assert.equal(await text(owner, "#homePros"), "Level 2"); assert.equal(await text(owner, "#homeProsNote"), "0 of 5 checks to level 3"); }

  for (const tab of ["home", "party", "achievements", "scenarios", "setup", "retirements", "log", "data"]) {
    await go(owner, tab);
    const w = await owner.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(w[0] <= w[1], `${tab} is wider than the phone: ${w}`);
    if (SHOTS) await owner.screenshot({ path: `${SHOTS}/${tab}.png`, fullPage: true });
  }

  const player = await open(); await signIn(player, "pat@example.com", "Pat Player");
  await until(player, "#gateMsg", /isn't on the invite list/);
  if (SHOTS) await player.screenshot({ path: `${SHOTS}/gate.png` });
  await go(owner, "party"); await owner.click("#inviteByAddress summary"); await owner.fill("#inviteEmail", "Pat@Example.com"); await owner.click("#inviteForm button");
  await player.locator("#app").waitFor(); // opens by itself
  await until(player, "#status", /scenarios completed/);
  assert.equal(await player.locator("#ownerPanel").isVisible(), false);
  await go(player, "data"); assert.equal(await player.locator("#bkMake").isVisible(), true);
  for (const id of ["#bkRestore", "#bookPanel"]) assert.equal(await player.locator(id).isVisible(), false);

  await go(player, "party"); await player.fill("#repReason", "Live test"); await player.click("#repUp");
  await go(owner, "log"); await until(owner, "#logList li >> nth=0", /Live test[\s\S]*Pat Player/);
  await go(owner, "party"); assert.equal(await text(owner, "#repVal"), "+" + (totals("rep") + 1));

  // every kind of edit, as the player
  await go(player, "scenarios");
  const next = player.locator("#scenNow [data-done]").first(), num = await next.getAttribute("data-done");
  await next.click(); await until(player, "#toast", new RegExp(`Scenario ${num} completed`));
  await go(owner, "home"); await until(owner, "#homeScenario", /Last completed scenario[\s\S]*Pat Player/); // appears live for everyone
  assert.equal(await text(owner, "#homeScenario .sn"), num);
  assert.match(await text(owner, "#homeFeed"), new RegExp(`^today[\\s\\S]*Scenario ${num},.* completed`, "i"));
  if (!process.env.PAGE_SAVE) assert.match(await text(owner, "#homeFeed"), /thursday,? 1 january 1970/i); // headings are English whatever the browser's language
  await go(player, "achievements");
  const add = player.locator("#bookList [data-book]").first(), earned = parseInt(await text(player, "#bookCount"));
  await add.click(); await until(player, "#bookCount", new RegExp(`^${earned + 1} of`));
  await go(player, "party"); await player.click("#noteFormTitle"); await player.fill("#noteTitle", "A note"); await player.click("#noteSave"); await until(player, "#noteList", /A note/);
  await go(player, "retirements"); await player.fill("#retName", "Robin"); await player.selectOption("#retClass", { index: 1 }); await player.click("#retSave"); await until(player, "#retList", /Robin/);
  await go(player, "setup"); await player.selectOption("#suScen", "1"); await player.click('#suPlayers [data-p="4"]'); await until(player, "#suOut", /4 players/);
  assert.ok(await player.locator("#suOut img").count() > 0);

  // characters: one linked to the player's account, one without; anyone can edit either
  const addChar = async (page, name, level, user, by) => {
    await page.click("#charFormTitle"); await page.fill("#charName", name); await page.selectOption("#charClass", { index: 1 }); await page.fill("#charLevel", level);
    if (user) await page.selectOption("#charUser", { label: user }); else await page.fill("#charPlayer", by);
    assert.equal(await page.locator("#charPlayer").isVisible(), !user);
    await page.dblclick("#charSave"); await until(page, "#charList li", new RegExp(name)); await page.locator("#charSave").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#charList li").filter({ hasText: name }).count(), 1);
  };
  await go(player, "party");
  assert.deepEqual((await player.locator("#charUser option").allTextContents()).sort(), ["No account", "Olive Owner", "Pat Player (you)"]); // not the old save code's author
  await addChar(player, "Wren", "3", "Pat Player (you)"); await until(player, "#charList li", /Wren You/);
  await addChar(player, "Moss <i>", "9", null, "Kim");
  await go(owner, "party"); await until(owner, "#charList", /Moss <i>/);
  assert.match(await text(owner, "#charList"), /Wren\s+Tester · level 3 · played by Pat Player[\s\S]*Moss <i>\s+Tester · level 9 · played by Kim/);
  const char = (page, name) => page.locator("#charList li, #charAwayList li").filter({ hasText: name });
  assert.equal(await owner.locator("#tab-party [data-cedit], #tab-party [data-cret]").count(), 0); // both are on the character's own page
  const sheet = async name => { await go(owner, "party"); if (await owner.locator("#charAway").isVisible() && !await owner.locator("#charAwayList").isVisible()) await owner.click("#charAwayTitle"); await char(owner, name).locator("a").click(); await until(owner, "#sheetHead", new RegExp(name)); };
  await sheet("Wren"); await owner.click("#sheetHead [data-cedit]"); assert.equal(await owner.inputValue("#charName"), "Wren"); await owner.locator("#tab-character #charForm").waitFor(); assert.equal(await owner.locator("#sheetHead [data-cedit]").count(), 0);
  await owner.fill("#charLevel", "4"); await owner.click("#charSave"); await until(player, "#charList", /Wren[\s\S]*level 4 · played by Pat Player/); await until(owner, "#sheetHead", /level 4/); await owner.locator("#editBox").waitFor({ state: "hidden" });
  await go(owner, "party");
  if (SHOTS) for (const colorScheme of ["dark", "light"]) {
    await owner.emulateMedia({ colorScheme }); await owner.evaluate(() => scrollTo(0, 0)); await owner.screenshot({ path: `${SHOTS}/characters-phone-${colorScheme}.png` });
    await owner.setViewportSize({ width: 1280, height: 900 }); await owner.click("#charFormTitle"); await owner.evaluate(() => scrollTo(0, 0)); await owner.screenshot({ path: `${SHOTS}/characters-desktop-${colorScheme}.png` });
    await owner.setViewportSize({ width: 390, height: 844 }); await owner.screenshot({ path: `${SHOTS}/characters-form-${colorScheme}.png` }); await owner.click("#charFormTitle");
  }
  // stepping out of the party, and retiring through the usual form
  await sheet("Moss"); await owner.click("#sheetHead [data-cedit]"); await owner.uncheck("#charActive"); await owner.click("#charSave"); await until(owner, "#sheetHead", /not in the party now/); await go(owner, "party");
  await until(owner, "#charAwayTitle", /\(1\)/); assert.equal(await text(owner, "#charCount"), "1 active");
  await sheet("Wren"); await owner.click("#sheetHead [data-cret]"); await owner.locator("#tab-retirements").waitFor();
  assert.deepEqual([await owner.inputValue("#retName"), await owner.inputValue("#retPlayer"), await owner.inputValue("#retLevel")], ["Wren", "Pat Player", "4"]);
  await owner.uncheck("#retPros"); await owner.click("#retSave"); await until(owner, "#retList", /Wren/);
  await go(owner, "party"); await until(owner, "#charAwayTitle", /\(2\)/); if (!await owner.locator("#charAwayList").isVisible()) await owner.click("#charAwayTitle"); assert.match(await text(owner, "#charAwayList"), /Wren[\s\S]*retired/);

  // the log shows all of it, names who edited, and can be filtered
  await go(owner, "party"); const note = owner.locator("#noteList li").filter({ hasText: "A note" });
  await note.locator("[data-edit]").click(); await owner.fill("#noteBody", "More"); await owner.click("#noteSave"); await until(owner, "#noteList", /edited .* by Olive Owner/);
  await go(player, "log");
  for (const re of [/Note edited: A note[\s\S]*Olive Owner/, /Note added: A note[\s\S]*Pat Player/, /Robin retired[\s\S]*Pat Player/, new RegExp(`Scenario ${num},.* completed[\\s\\S]*Pat Player`), /Achievement earned[\s\S]*Pat Player/, /Live test[\s\S]*Pat Player/, /Wren updated[\s\S]*Olive Owner/, /Wren added[\s\S]*Pat Player/])
    await until(player, "#logList li", re).catch(() => assert.fail(`not in the log: ${re}`));
  if (SHOTS) for (const page of ["log", "home"]) {
    await go(player, page);
    for (const colorScheme of ["dark", "light"]) { await player.emulateMedia({ colorScheme }); await player.screenshot({ path: `${SHOTS}/${page}-phone-${colorScheme}.png`, fullPage: true }); }
    if (page === "home") for (const colorScheme of ["dark", "light"]) { await player.setViewportSize({ width: 1280, height: 900 }); await player.emulateMedia({ colorScheme }); await player.screenshot({ path: `${SHOTS}/home-desktop-${colorScheme}.png` }); }
  }
  await player.setViewportSize({ width: 390, height: 844 }); await go(player, "log");
  await player.selectOption("#logKind", "note"); assert.equal(await player.locator("#logList li").count(), 2);
  await player.selectOption("#logWho", "Olive Owner"); assert.equal(await player.locator("#logList li").count(), 1);
  await player.selectOption("#logKind", "rep"); await player.selectOption("#logWho", "Pat Player");
  const undo = player.locator("#logList [data-rm]"); await undo.click(); await undo.click(); await until(player, "#logList", /No changes match/);

  // an exact restore puts everything back and keeps a copy of what was there
  await go(owner, "data"); await owner.check("#bkWipe");
  const dl = owner.waitForEvent("download");
  assert.match(await restore(owner, await Save.encode(save)), new RegExp(`all ${n} records match[\\s\\S]*characters were left[\\s\\S]*before`));
  await go(owner, "party"); assert.equal(await text(owner, "#charAwayTitle"), "Not in the party now (2)"); // an old code never removes characters
  const kept = await Save.decode(await readFile(await (await dl).path(), "utf8"));
  assert.ok(Object.values(kept.collections.notes).some(x => x.title === "A note"));
  await go(player, "retirements"); await until(player, "#retCount", new RegExp(`^${Object.keys(save.collections.retirements).length} retired`));

  await go(owner, "party");
  const rm = owner.locator('[data-rm="members/pat@example.com"]'); await rm.click(); await rm.click();
  await until(player, "#gateMsg", /isn't on the invite list/);

  // opening every page writes nothing: the stored campaign is still exactly the old save
  for (const page of ["achievements", "scenarios", "setup", "retirements", "log", "data"]) await go(owner, page);
  await go(owner, "data"); await owner.click("#bkMake"); await until(owner, "#bkInfo", new RegExp(`^${n + 2} records`));
  assert.equal(Object.keys((await Save.decode(await owner.inputValue("#bkOut"))).collections.characters).length, 2);
  assert.deepEqual(Save.differences(save, (await Save.decode(await owner.inputValue("#bkOut"))).collections, true), []);
  await owner.click("#menuButton"); await owner.click("#accountButton"); await owner.click("#signOut"); await until(owner, "#gateMsg", /Sign in to open/);
  assert.deepEqual([...owner.errors, ...player.errors], []);
});

test("navigation: drawer, bottom bar, page addresses, account menu and desktop sidebar", async () => {
  const p = await open("?emulator#setup", "no-preference"); await p.locator("#signIn").waitFor();
  for (const id of ["#sidebar", "#bottomBar"]) assert.equal(await p.locator(id).isVisible(), false); // nothing to navigate until signed in
  await signIn(p, "owner@example.com", "Olive Owner"); await p.locator("#app").waitFor();
  const shown = () => p.locator("section:visible").evaluateAll(l => l.map(s => s.id).join());
  const width = async () => { const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w[0] <= w[1], `too wide: ${w}`); };
  assert.equal(await shown(), "tab-setup"); // a link opens its own page
  assert.deepEqual((await p.locator("#bottomBar > *").allInnerTexts()).map(t => t.trim()), ["Menu", "Home", "Party", "Scenarios"]);
  await p.click('#bottomBar [href="#scenarios"]'); assert.equal(await shown(), "tab-scenarios");
  assert.equal(await p.locator('#pages [aria-current="page"]').getAttribute("href"), "#scenarios");
  await p.goBack(); await p.locator("#tab-setup").waitFor(); assert.equal(await shown(), "tab-setup");
  await p.reload(); await p.locator("#tab-setup").waitFor();
  await p.evaluate(() => { location.hash = "notes"; }); assert.equal(await p.locator("#noteList").isVisible(), true); // old links still find the notes
  await p.goBack(); await p.locator("#tab-setup").waitFor();

  const sidebar = p.locator("#sidebar"), menu = p.locator("#menuButton");
  assert.equal(await sidebar.isVisible(), false);
  assert.ok((await menu.boundingBox()).x < 20, "the menu button is on the left");
  await menu.click(); await sidebar.waitFor();
  assert.equal(await p.locator("#main").evaluate(e => e.inert), true);
  await p.click("#accountButton");
  assert.equal(await text(p, "#accountName"), "Olive Owner"); assert.equal(await text(p, "#accountEmail"), "owner@example.com");
  assert.equal(await text(p, "#accountInitial"), "O");
  await p.waitForTimeout(300); if (SHOTS) await p.screenshot({ path: `${SHOTS}/drawer.png` });
  await p.keyboard.press("Escape"); assert.equal(await p.locator("#accountMenu").isVisible(), false); assert.equal(await sidebar.isVisible(), true);
  await p.keyboard.press("Escape"); await sidebar.waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => document.activeElement.id), "menuButton");
  await menu.click(); await p.locator("#scrim").click({ position: { x: 370, y: 300 } }); await sidebar.waitFor({ state: "hidden" });
  await menu.click(); await p.click('#pages [href="#setup"]'); await sidebar.waitFor({ state: "hidden" }); // the page that's already open

  // without a page in the link, the tracker starts on Home; "Ready to play" opens that scenario's setup
  await p.goto(base + "?emulator"); await p.locator("#tab-home").waitFor(); assert.equal(await shown(), "tab-home");
  const chip = p.locator("#homeScenario [data-su]").first(), su = await chip.getAttribute("data-su");
  await chip.click(); await p.locator("#tab-setup").waitFor(); assert.equal(await p.inputValue("#suScen"), su);

  // a wider window while the drawer is open leaves a normal, usable desktop page
  await menu.click(); await p.setViewportSize({ width: 1280, height: 800 });
  await p.locator("#bottomBar").waitFor({ state: "hidden" }); assert.equal(await sidebar.isVisible(), true);
  assert.equal(await p.locator("#main").evaluate(e => e.inert), false);
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    await p.click('#pages [href="#party"]'); assert.equal(await shown(), "tab-party"); await width();
    const side = await sidebar.boundingBox(), main = await p.locator("#main").boundingBox();
    assert.ok(main.x >= side.x + side.width, "the sidebar covers the page");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/desktop-${colorScheme}.png` });
  }
  await p.click('#pages [href="#home"]');
  for (const w of [900, 899, 320]) { await p.setViewportSize({ width: w, height: 700 }); await width(); }
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test("character page: experience, levels, gold, checkmarks, perks and text", async () => {
  const p = await open(); await signIn(p, "owner@example.com", "Olive Owner"); await go(p, "party");
  for (const [name, by] of [["Fern", "Kim"], ["Ash", "Lee"]]) {
    await p.click("#charFormTitle"); await p.fill("#charName", name); await p.selectOption("#charClass", { index: 1 }); await p.fill("#charPlayer", by); await p.click("#charSave");
    await until(p, "#charList li", new RegExp(name)); await p.locator("#charSave").waitFor({ state: "hidden" });
  }
  await p.click("#charList a >> text=Fern"); await until(p, "#sheetHead", /Fern[\s\S]*Tester · level 1 · played by Kim/);
  const url = p.url(); assert.match(url, /#character\/\w+$/);
  assert.equal(await p.locator('#bottomBar [aria-current="page"]').getAttribute("href"), "#party");
  assert.match(await text(p, "#goldStart"), /starts with 30 gold/);
  // the city is level 2, so a level 1 character may go up without experience; use experience instead
  await p.fill("#xpBy", "50"); await p.locator("#xpForm button[type=submit]").dblclick(); await until(p, "#xpVal", /^50$/); // not 100
  await until(p, "#xpNext", /Level 2 reached/); await p.click("#levelUp"); await until(p, "#sheetHead", /level 2/); await until(p, "#xpNext", /45 to level 3/);
  assert.equal(await p.locator("#levelUp").isVisible(), false);
  await p.fill("#xpBy", "30"); await p.click("#xpLess"); await until(p, "#xpVal", /^45$/); // not below what level 2 needs
  await p.fill("#goldBy", "40"); await p.keyboard.press("Enter"); await until(p, "#charGold", /^40$/);
  await p.fill("#goldBy", "15"); await p.click("#goldLess"); await until(p, "#charGold", /^25$/);
  for (let i = 1; i <= 4; i++) { await p.click("#checkUp"); await until(p, "#checkVal", new RegExp(`^${i} of 18`)); }
  await p.click("#extraUp"); await until(p, "#perkTotal", /^3$/); await until(p, "#perkFrom", /1 from levels · 1 from battle goals · 1 from retirements/);
  // icons and perks: nothing until the owner loads the class file, then boxes that save per class
  await until(p, "#perkList", /Load the class data file/); assert.equal(await text(p, "#sheetHead .badge"), "T");
  await go(p, "data"); await p.setInputFiles("#classFile", { name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") }); await until(p, "#toast", /isn't the class data file/);
  await p.setInputFiles("#classFile", { name: "classes.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(fixtures.classFile)) });
  await until(p, "#classState", /Loaded: 2 classes\. Choose/); await p.goBack(); await until(p, "#sheetHead", /Fern[\s\S]*7 hit points · hand of 9 cards/);
  assert.match(await p.locator("#sheetHead .badge i").evaluate(e => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage), /^url\("data:image\/svg/);
  const boxes = p.locator("#perkList input"); assert.equal(await boxes.count(), 3); await until(p, "#perkList", /Remove two <b> cards/); await until(p, "#perkMarked", /3 left/);
  await boxes.nth(0).click(); await until(p, "#perkMarked", /2 left/); await boxes.nth(1).click(); await boxes.nth(2).click(); await until(p, "#perkMarked", /All 3 marked/);
  await p.click("#extraDown"); await until(p, "#perkMarked", /1 more than earned/); await p.click("#extraUp");
  await boxes.nth(2).click(); await until(p, "#perkMarked", /1 left/); assert.deepEqual(await boxes.evaluateAll(l => l.map(b => b.checked)), [true, true, false]);
  // skills: starting cards are given, higher levels wait, one choice per level
  await until(p, "#skillLeft", /1 left to choose/); assert.deepEqual(await p.locator("#skillList .cardname").allTextContents(), ["Test Jab", "Test Hop"]);
  await p.click("#skillList li >> nth=1"); await until(p, "#skillLeft", /All chosen/); await p.click("#skillList li >> nth=0"); await until(p, "#skillLeft", /1 too many/); await p.click("#skillList li >> nth=0"); await until(p, "#skillLeft", /All chosen/);
  assert.deepEqual([await p.locator("#skillStartList li").count(), await p.locator("#skillLaterList li").count()], [2, 1]);
  // Reading a card shows its halves apart and doesn't choose it. Cards from a file without texts have no button.
  assert.equal(await p.locator("#skillList [data-read], #skillStartList [data-read]").count(), 1);
  await p.click('#skillList [data-read="c13"]'); await until(p, "#skillList .cardtext", /Top\s*Attack 9 <b>\s*Range 8\s*7 experience\s*Initiative\s*60\s*Bottom\s*Move 9\s*Lost/i);
  assert.deepEqual(await p.locator("#skillList .cardtext section h4").allTextContents(), ["Top", "Bottom"]); assert.equal(await p.locator("#skillList .hexes .t").count(), 2); assert.equal(await p.locator("#skillList .cardtext b b").count(), 0);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.read), "c13"); await until(p, "#skillLeft", /All chosen/);
  // items: only what the city sells can be browsed; one copy can't be owned twice; gold stays the same
  assert.equal(await p.locator("#itemPicker").isVisible(), false); await p.click("#itemPick"); await until(p, "#itemShop", /sells 2 items at prosperity level 2/);
  assert.match(await text(p, "#itemFound"), /^Prosperity level 1\s*001\s*Test Boots[\s\S]*Prosperity level 2\s*002\s*Test Hat/); assert.doesNotMatch(await text(p, "#itemFound"), /Secret/);
  await p.click('#itemSlots [data-slot="head"]'); await until(p, "#itemFound", /^\s*Prosperity level 2\s*002/); await p.click('#itemSlots [data-slot="body"]'); await until(p, "#itemFound", /doesn't sell anything here yet/); await p.click('#itemSlots [data-slot=""]');
  await p.fill("#itemSearch", "secret"); await until(p, "#itemFound", /Nothing the city sells matches/);
  await p.fill("#itemSearch", "90"); await until(p, "#itemFound", /Not sold by the city\s*090\s*Test Secret Hat/); assert.equal(await p.locator("#itemFound [data-read]").count(), 0); await p.click("[data-itemadd]"); await until(p, "#itemList", /090\s*Test Secret Hat\s*Head · 50 gold/);
  await p.fill("#itemSearch", "boo"); await until(p, "#itemFound", /Legs · 20 gold · 1 of 1 left/); await p.click("[data-itemadd]"); await until(p, "#itemFound", /all copies in use[\s\S]*Owned/); await p.fill("#itemSearch", ""); await until(p, "#itemFound", /Found by the party\s*090/);
  await until(p, "#itemCount", /^2$/); await p.click('[data-itemrm="90"]'); await until(p, "#itemCount", /^1$/); assert.equal(await text(p, "#charGold"), "25");
  // donations: the character pays, and both ways of undoing give the gold back
  const total = parseInt(await (await p.locator("#goldVal")).textContent()), sheet = p.url();
  const see = async (sum, note) => { await until(p, "#goldVal", new RegExp(`^${sum} gold$`)); await p.waitForFunction(([src]) => new RegExp(src).test(document.getElementById("donorGold").textContent), [note.source]); };
  await go(p, "party"); await p.click("#goldUp"); await until(p, "#toast", /Choose who donated/);
  await p.selectOption("#donor", { label: "Fern" }); await see(total, /Has 25 gold/); assert.equal(await p.locator("#goldDown").isDisabled(), true); // Fern has given nothing yet
  if (SHOTS) {
    for (const [name, width, colorScheme] of [["phone-light", 390, "light"], ["phone-dark", 390, "dark"], ["desktop-dark", 1280, "dark"], ["desktop-light", 1280, "light"]]) {
      await p.setViewportSize({ width, height: 844 }); await p.emulateMedia({ colorScheme }); await p.locator("#donorRow").evaluate(e => e.scrollIntoView({ block: "center" })); await p.screenshot({ path: `${SHOTS}/donate-${name}.png` });
    }
    await p.setViewportSize({ width: 390, height: 844 });
  }
  await p.dblclick("#goldUp"); await see(total + 10, /Has 15 gold/);
  await p.click("#goldUp"); await see(total + 20, /Has 5 gold/); await p.click("#goldUp"); await until(p, "#toast", /only has 5 gold/); await see(total + 20, /Has 5 gold/);
  await p.click("#goldDown"); await see(total + 10, /Has 15 gold/);
  await p.selectOption("#donor", { label: "Ash" }); await p.click("#goldUp"); await see(total + 20, /No gold recorded/); await p.click("#goldDown"); await see(total + 10, /No gold recorded/);
  await p.selectOption("#donor", "other"); await p.click("#goldUp"); await see(total + 20, /^$/); await p.click("#goldDown"); await see(total + 10, /^$/); // as donations worked before
  await go(p, "log"); await p.selectOption("#logKind", "gold");
  for (const left of [2, 1, 0]) { // the undo entry (−10), then both of Fern's donations
    const b = p.locator("#logList li").filter({ hasText: "by Fern" }).first().locator("[data-rm]"); await b.click(); await b.click(); await until(p, "#toast", /Undone/);
    await p.waitForFunction(n => [...document.querySelectorAll("#logList li")].filter(l => l.textContent.includes("by Fern")).length === n, left);
  }
  await p.selectOption("#logKind", ""); await go(p, "party"); await p.selectOption("#donor", { label: "Fern" }); await see(total, /Has 25 gold/);
  await p.goto(sheet); await until(p, "#charGold", /^25$/);
  // text typed just before leaving goes to the character it was typed for
  await p.fill("#sheetQuest", "Find <b>it</b>"); await p.fill("#sheetNotes", "For Fern");
  const ash = await p.evaluate(() => [...document.querySelectorAll("#charList a")].find(a => a.textContent === "Ash").hash);
  await p.evaluate(h => { location.hash = h; }, ash); await until(p, "#sheetHead", /Ash/); assert.equal(await p.inputValue("#sheetNotes"), "");
  assert.equal(await p.locator("#itemPicker").isVisible(), false); await p.click("#itemPick"); await p.fill("#itemSearch", "boo"); await until(p, "#itemFound", /all copies in use/); assert.equal(await p.locator("[data-itemadd]").isDisabled(), true); // Fern has the only one
  await p.goBack(); await until(p, "#sheetHead", /Fern/); await p.waitForFunction(() => document.getElementById("sheetNotes").value === "For Fern");
  await p.click("#itemPick"); await until(p, "#itemFound", /Test Hat/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) {
    await p.emulateMedia({ colorScheme }); await p.setViewportSize({ width: 390, height: 844 }); await p.screenshot({ path: `${SHOTS}/sheet-phone-${colorScheme}.png`, fullPage: true });
    await p.locator("#itemAdd").scrollIntoViewIfNeeded(); await p.evaluate(() => document.getElementById("itemCount").scrollIntoView()); await p.waitForTimeout(150); await p.screenshot({ path: `${SHOTS}/items-phone-${colorScheme}.png` });
    await p.setViewportSize({ width: 1280, height: 900 }); await p.evaluate(() => document.getElementById("skillLeft").scrollIntoView()); await p.waitForTimeout(150); await p.screenshot({ path: `${SHOTS}/items-desktop-${colorScheme}.png` });
    await p.screenshot({ path: `${SHOTS}/sheet-desktop-${colorScheme}.png`, fullPage: true });
  }
  for (const w of [320, 390, 900, 1280]) { await p.setViewportSize({ width: w, height: 844 }); const sw = await p.evaluate(() => document.documentElement.scrollWidth); assert.ok(sw <= w, `sheet is ${sw} wide at ${w}`); }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload(); await until(p, "#sheetHead", /Fern/); assert.equal(p.url(), url); await until(p, "#skillLeft", /All chosen/); await until(p, "#itemList", /Test Boots/); await p.click("#itemList [data-read]"); await until(p, "#itemList .cardtext", /Test your step\.\s*Spent after use/); await p.click("#itemList [data-read]"); await p.waitForFunction(() => !document.querySelector("#itemList .cardtext")); assert.equal(await p.inputValue("#sheetQuest"), "Find <b>it</b>"); await until(p, "#perkMarked", /1 left/);
  // Personal quest: only matching names show, some requirements count themselves, and what was typed before stays.
  assert.equal(await p.locator("#goalCard").isVisible(), false); assert.equal(await p.locator("#goalFound li").count(), 0); assert.match(await p.getAttribute("#goalSearch", "placeholder"), /701 to 702/);
  await p.locator("#goalSearch").pressSequentially("7"); await until(p, "#goalFound", /701[\s\S]*702/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await p.emulateMedia({ colorScheme }); for (const [size, width] of [["phone", 390], ["desktop", 1280]]) { await p.setViewportSize({ width, height: 844 }); await p.evaluate(() => document.getElementById("goalPick").scrollIntoView({ block: "center" })); await p.waitForTimeout(100); await p.screenshot({ path: `${SHOTS}/search-${size}-${colorScheme}.png` }); } }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.fill("#goalSearch", "3"); await until(p, "#goalFound", /No quest matches. The cards are numbered 701 to 702/); await p.fill("#goalSearch", "w"); await until(p, "#goalFound", /Waters/);
  await p.fill("#goalSearch", "waters"); await until(p, "#goalFound", /^\s*701\s*Test the <b> Waters\s*Choose\s*$/); await p.click("[data-goalset]"); await until(p, "#goalCard", /Test the <b> Waters[\s\S]*Test puddles crossed\s*0 of 2[\s\S]*Test lake crossed\s*0 of 1 · after the one above/);
  assert.equal(await p.locator("#goalPick").isVisible(), false); assert.equal(await p.inputValue("#sheetQuest"), "Find <b>it</b>"); assert.equal(await p.locator('[data-goal="1+"]').isDisabled(), true); assert.equal(await p.locator("#goalCard .goalreward .ci-checker").count(), 1);
  await p.click('[data-goal="0+"]'); await until(p, "#goalCard", /puddles crossed\s*1 of 2/); assert.equal(await p.evaluate(() => document.activeElement.dataset.goal), "0+");
  await p.click('[data-goal="0+"]'); await until(p, "#goalCard", /puddles crossed\s*✓ 2 of 2/); assert.equal(await p.locator("#goalDone").isVisible(), false);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await p.emulateMedia({ colorScheme }); for (const [size, width] of [["phone", 390], ["desktop", 1280]]) { await p.setViewportSize({ width, height: 844 }); await p.evaluate(() => document.getElementById("goalCard").parentElement.scrollIntoView({ block: "center" })); await p.waitForTimeout(100); await p.screenshot({ path: `${SHOTS}/goal-${size}-${colorScheme}.png` }); } }
  await p.setViewportSize({ width: 390, height: 844 });
  // Another quest: its own counts, and the first one's are kept.
  await p.click("#goalChange"); await p.fill("#goalSearch", "702"); await p.click("[data-goalset]"); await until(p, "#goalCard", /Gold owned\s*25 of 30[\s\S]*Test gifts\s*0 of 40[\s\S]*Leg items\s*✓ 1 of 1[\s\S]*Opens envelope Q/); assert.equal(await p.locator('[data-goal^="0"], [data-goal^="2"]').count(), 0);
  await p.click('[data-goal="1+"]'); await until(p, "#goalCard", /Test gifts\s*10 of 40/); assert.equal(await text(p, "#charGold"), "25"); // counting never touches the character's gold
  await p.click("#goalChange");
  // Typing right after "No quest" stays, also when the server takes a moment to answer.
  await p.evaluate(() => { document.getElementById("goalNone").click(); const s = document.getElementById("goalSearch"); s.value = "Waters"; s.dispatchEvent(new Event("input")); });
  await p.locator("#goalCard").waitFor({ state: "hidden" }); await p.waitForTimeout(400); assert.equal(await p.inputValue("#goalSearch"), "Waters"); await p.click("[data-goalset]"); await until(p, "#goalCard", /puddles crossed\s*✓ 2 of 2/);
  await p.click('[data-goal="1+"]'); await until(p, "#goalCard", /This quest is fulfilled/); assert.equal(await p.locator("#goalDone").isVisible(), true); await p.reload(); await until(p, "#goalCard", /This quest is fulfilled/);
  await p.goto(p.url().replace(/#.*/, "#party")); await p.locator("#charList .badge i").first().waitFor(); if (SHOTS) await p.screenshot({ path: `${SHOTS}/party-icons.png` }); await p.goBack(); await until(p, "#sheetHead", /Fern/);
  const own = p.url(); await p.click("#sheetHead [data-cedit]"); await p.locator("#editBox #charSave").waitFor(); assert.equal(await p.inputValue("#charName"), "Fern"); assert.equal(await p.evaluate(() => document.activeElement.id), "editTitle"); assert.equal(p.url(), own);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await p.emulateMedia({ colorScheme }); for (const [size, width] of [["phone", 390], ["desktop", 1280]]) { await p.setViewportSize({ width, height: 844 }); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100); await p.screenshot({ path: `${SHOTS}/edit-${size}-${colorScheme}.png` }); } }
  await p.setViewportSize({ width: 390, height: 844 }); await p.click("#charCancel"); await p.locator("#editBox").waitFor({ state: "hidden" }); assert.equal(await p.evaluate(() => "cedit" in document.activeElement.dataset), true);
  // Leaving the page closes the form, and the Party page has its empty "add" form back.
  await p.click("#sheetHead [data-cedit]"); await p.fill("#charName", "Unsaved"); await go(p, "party"); await p.click("#charFormTitle"); assert.deepEqual([await text(p, "#charFormTitle"), await p.inputValue("#charName"), await text(p, "#charSave")], ["Add a character", "", "Add character"]);
  if (SHOTS) { await p.click("#charFormTitle"); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `${SHOTS}/party-list.png` }); await p.click("#charFormTitle"); }
  await p.click("#charFormTitle"); await p.goto(own); await until(p, "#sheetHead", /Fern/); assert.equal(await p.locator("#editBox").isVisible(), false);
  await go(p, "log"); await until(p, "#logList li", /Fern reached level 2[\s\S]*Olive Owner/);
  await p.goto(own); await until(p, "#sheetHead", /Fern/); await p.click("#sheetHead [data-cret]"); await p.locator("#tab-retirements").waitFor();
  assert.deepEqual([await p.inputValue("#retPerks"), await p.inputValue("#retQuest")], ["3", "Test the <b> Waters"]); assert.equal(await p.isChecked("#retDone"), true);
  await p.evaluate(() => { location.hash = "character/gone"; }); await until(p, "#sheetNoneText", /isn't in the tracker/);
  assert.deepEqual(p.errors, []); await p.context().close();
});

test("invite link: players join by themselves, choose a character, and a removed player stays out", async () => {
  const owner = await open(); await signIn(owner, "owner@example.com", "Olive Owner"); await go(owner, "party"); assert.equal(await owner.locator("#welcome").isVisible(), false);
  const addChar = async (name, by) => { await owner.click("#charFormTitle"); await owner.fill("#charName", name); await owner.fill("#charPlayer", by); await owner.selectOption("#charClass", { index: 1 }).catch(() => {}); await owner.click("#charSave"); await until(owner, "#charList", new RegExp(name)); await owner.locator("#charSave").waitFor({ state: "hidden" }); };
  await addChar("Ivy", "Lou <b>"); await addChar("Ash", "");
  await owner.click("#linkMake"); await owner.locator("#linkRow").waitFor(); const link = await owner.inputValue("#linkText");
  assert.match(link, /\?emulator=&join=[A-Za-z0-9]{24}$/); const path = link.slice(base.length);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await owner.emulateMedia({ colorScheme }); await owner.locator("#ownerPanel").scrollIntoViewIfNeeded(); await owner.evaluate(() => document.getElementById("ownerPanel").scrollIntoView()); await owner.screenshot({ path: `${SHOTS}/invite-phone-${colorScheme}.png` }); }

  // With Google: the invite survives a reload, leaves the address once used, and Home asks which character they play.
  const lou = await open(path); await until(lou, "#gateMsg", /You've been invited/); await lou.reload(); await until(lou, "#gateMsg", /You've been invited/);
  await signIn(lou, "lou@example.com", "Lou Player"); await until(lou, "#welcome", /Ivy[\s\S]*played by Lou <b>[\s\S]*Ash/); assert.doesNotMatch(lou.url(), /join/);
  assert.equal(await lou.locator("#welcomeNameBox").isVisible(), false);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await lou.emulateMedia({ colorScheme }); await lou.screenshot({ path: `${SHOTS}/welcome-phone-${colorScheme}.png` }); await lou.setViewportSize({ width: 1280, height: 900 }); await lou.screenshot({ path: `${SHOTS}/welcome-desktop-${colorScheme}.png` }); await lou.setViewportSize({ width: 390, height: 844 }); }
  await lou.locator("#welcomeList li").filter({ hasText: "Ivy" }).locator("button").dblclick(); await until(lou, "#sheetHead", /Ivy/);
  await until(owner, "#charList", /Ivy[\s\S]*played by Lou Player/); await go(lou, "home"); assert.equal(await lou.locator("#welcome").isVisible(), false);

  // By email: the sent link brings the invite along, asks for the address on another device, and then for a name.
  const kai = await open(path); await kai.click("#mailShow"); await kai.fill("#mailAddress", "kai@example.com"); if (SHOTS) await kai.screenshot({ path: `${SHOTS}/gate-mail.png` });
  await kai.click("#mailSend"); await until(kai, "#gateMsg", /sent a sign-in link to kai@example.com/);
  const mails = (await (await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-gctracker/oobCodes")).json()).oobCodes, sent = mails.filter(m => m.email === "kai@example.com").at(-1).oobLink;
  const landing = new URL(new URL(sent).searchParams.get("continueUrl")); for (const k of ["mode", "oobCode", "apiKey", "lang"]) landing.searchParams.set(k, new URL(sent).searchParams.get(k) || "");
  assert.equal(landing.origin + "/", base); assert.match(landing.search, /join=/);
  const phone = await open(landing.href.slice(base.length)); await until(phone, "#mailLabel", /address the link was sent to/); assert.doesNotMatch(phone.url(), /oobCode/);
  await phone.fill("#mailAddress", "wrong@example.com"); await phone.click("#mailSend"); await until(phone, "#gateMsg", /isn't the right email address/);
  await phone.fill("#mailAddress", "kai@example.com"); await phone.click("#mailSend"); await until(phone, "#welcome", /What should the party call you\?[\s\S]*Ash/); assert.doesNotMatch(await text(phone, "#welcomeList"), /Ivy/); // already taken
  await phone.click("#welcomeAdd"); await until(phone, "#toast", /Type your name first/); await phone.fill("#welcomeName", "Kai"); await phone.click("#welcomeAdd");
  await phone.locator("#charName").waitFor(); assert.equal(await phone.locator("#charUser option:checked").innerText(), "Kai (you)"); assert.equal(await phone.locator("#accountName").textContent(), "Kai");
  await phone.click("#charFormTitle"); await phone.click("#repUp"); await go(phone, "log"); await until(phone, "#logList li >> nth=0", /Kai/);
  await phone.reload(); await phone.locator("#app").waitFor(); await go(phone, "home"); await until(phone, "#welcome", /Ash/); assert.equal(await phone.locator("#welcomeNameBox").isVisible(), false);
  await phone.click("#welcomeSkip"); await phone.locator("#welcome").waitFor({ state: "hidden" }); await phone.reload(); await phone.locator("#homeFeed li").first().waitFor(); assert.equal(await phone.locator("#welcome").isVisible(), false);
  // The same email link can't be used twice.
  await kai.goto(landing.href); await until(kai, "#gateMsg", /expired or was already used/);

  // Removing a player turns the link off, so it doesn't let them back in. Everyone else stays.
  const rm = owner.locator('[data-rm="members/lou@example.com"]'); await rm.click(); await rm.click(); await until(lou, "#gateMsg", /isn't on the invite list/); await owner.locator("#linkMake").waitFor();
  await lou.goto(link); await until(lou, "#gateMsg", /doesn't work any more/); await phone.locator("#app").waitFor(); assert.equal(await phone.locator("#gate").isVisible(), false);
  await until(owner, "#charList", /Ivy[\s\S]*played by Lou Player/); // what they did stays
  assert.deepEqual([...owner.errors, ...lou.errors, ...kai.errors, ...phone.errors], []);
  for (const p of [owner, lou, kai, phone]) await p.context().close();
});
test("parties: start another one, switch, invite to it, and the first one stays as it was", async () => {
  const code = async p => { await go(p, "data"); await p.click("#bkMake"); await until(p, "#bkInfo", /records/); return Save.decode(await p.inputValue("#bkOut")); };
  const menu = async p => { if (!await p.locator("#sidebar.open").count()) await p.click("#menuButton"); await p.click("#switchButton"); };
  const create = async (p, name) => { await menu(p); await p.fill("#partyNewName", name); await p.click("#partyNewSave"); await p.waitForURL(/party=[A-Za-z0-9]{20}#party/); await p.locator("#tab-party").waitFor(); };
  const partyName = (p, name) => p.waitForFunction(n => document.getElementById("partyName").value === n && document.getElementById("switchName").textContent === n, name);
  const owner = await open(); await signIn(owner, "owner@example.com", "Olive Owner"); await owner.locator("#app").waitFor(); assert.doesNotMatch(owner.url(), /party=/);
  const before = await code(owner), first = before.collections.party.info.name; assert.ok(Save.count(before) > 5);
  await create(owner, "Second <b> crew"); await partyName(owner, "Second <b> crew");
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await owner.emulateMedia({ colorScheme }); await menu(owner); await until(owner, "#switchList", new RegExp(first)); await owner.screenshot({ path: `${SHOTS}/parties-phone-${colorScheme}.png` }); await owner.click("#drawerClose"); await owner.setViewportSize({ width: 1280, height: 900 }); await owner.click("#switchButton"); await owner.screenshot({ path: `${SHOTS}/parties-desktop-${colorScheme}.png` }); await owner.keyboard.press("Escape"); await owner.setViewportSize({ width: 390, height: 844 }); }
  assert.match(await text(owner, "#status"), /^0 scenarios completed · 0 achievements · 0 retired · 0 notes/); await until(owner, "#charList", /No characters|character/);
  await owner.fill("#repReason", "Second party only"); await owner.click("#repUp"); await go(owner, "scenarios"); await owner.locator("#tab-scenarios li").first().waitFor(); // the book data is shared

  // The invite link leads to this party only.
  await go(owner, "party"); await owner.click("#linkMake"); await owner.locator("#linkRow").waitFor(); const link = await owner.inputValue("#linkText"); assert.match(link, /join=[A-Za-z0-9]{24}&party=[A-Za-z0-9]{20}$/);
  const jo = await open(link.slice(base.length)); await signIn(jo, "jo@example.com", "Jo Player"); await partyName(jo, "Second <b> crew"); assert.doesNotMatch(jo.url(), /join/);
  await jo.locator("#welcomeSkip").click(); await go(jo, "log"); await until(jo, "#logList", /Second party only/); await go(jo, "scenarios"); await jo.locator("#tab-scenarios li").first().waitFor();
  await menu(jo); assert.equal(await jo.locator("#switchList li").count(), 1); await jo.click("#drawerClose"); await go(jo, "data"); assert.equal(await jo.locator("#bookPanel").isVisible(), false); assert.equal(await jo.locator("#bkRestore").isVisible(), false);
  // The plain address opens the party used last, and a party they aren't in can't be opened.
  await jo.goto(base + "?emulator"); await partyName(jo, "Second <b> crew");
  await jo.goto(base + "?emulator&party=first"); await partyName(jo, "Second <b> crew"); await until(jo, "#toast", /aren't in that party/);
  // Any player can start a party, and only they run it. The book data stays with whoever runs the tracker.
  await create(jo, "Jo's own"); await partyName(jo, "Jo's own"); await jo.locator("#ownerPanel").waitFor(); await go(jo, "data"); await jo.locator("#bkRestore").waitFor(); assert.equal(await jo.locator("#bookPanel").isVisible(), false);
  await menu(jo); await jo.locator("#switchList a").filter({ hasText: "Second <b> crew" }).click(); await partyName(jo, "Second <b> crew");

  // Back in the first party everything is as it was, and the other party's changes aren't there.
  await menu(owner); assert.doesNotMatch(await text(owner, "#switchList"), /Jo's own/); await owner.locator("#switchList a").filter({ hasText: first }).click(); await partyName(owner, first); await owner.locator("#homeFeed li").first().waitFor();
  assert.deepEqual((await code(owner)).collections, before.collections); await owner.locator("#bookPanel").waitFor();
  // A save code from one party says so before it goes into another.
  await owner.fill("#bkIn", await Save.encode({ ...before, collections: { ...before.collections, party: { info: { name: "Elsewhere", at: 1 } } } })); await owner.click("#bkImport"); await until(owner, "#bkPlan", /made in “Elsewhere”/); await owner.click("#bkCancel");

  // Someone removed from the open party lands in another of theirs.
  await menu(owner); await owner.locator("#switchList a").filter({ hasText: "Second <b> crew" }).click(); await partyName(owner, "Second <b> crew"); await go(owner, "party");
  const rm = owner.locator('[data-rm="members/jo@example.com"]'); await rm.click(); await rm.click(); await partyName(jo, "Jo's own");
  await jo.goto(link); await until(jo, "#gateMsg", /doesn't work any more/); await jo.click("#gateHome"); await partyName(jo, "Jo's own");
  // An address invited by hand opens the party with the address shown there.
  await owner.click("#inviteByAddress summary"); await owner.fill("#inviteEmail", "jo@example.com"); await owner.click("#inviteForm button"); await owner.locator('[data-rm="members/jo@example.com"]').waitFor();
  await jo.goto(await text(owner, "#inviteAddress")); await partyName(jo, "Second <b> crew"); await menu(jo); await until(jo, "#switchList", /Jo's own/);
  assert.deepEqual([...owner.errors, ...jo.errors], []); for (const p of [owner, jo]) await p.context().close();
});
test("a Jaws of the Lion party only has what that game has", async () => {
  const p = await open("?emulator&party=first"); await signIn(p, "owner@example.com", "Olive Owner"); await p.locator("#app").waitFor();
  const gh = await (async () => { await go(p, "data"); await p.click("#bkMake"); await until(p, "#bkInfo", /records/); return p.inputValue("#bkOut"); })();
  await p.click("#menuButton"); await p.click("#switchButton"); await p.selectOption("#partyNewGame", "jotl"); await p.fill("#partyNewName", "The Lions"); await p.click("#partyNewSave"); await p.waitForURL(/party=[A-Za-z0-9]{20}#party/);
  await until(p, "#bookMissing", /Jaws of the Lion file isn't loaded/); assert.equal(await p.locator("#gameName").textContent(), "Jaws of the Lion"); assert.doesNotMatch(await text(p, "#status"), /retired|achievements/);
  for (const hidden of ["#repUp", "#prosUp", "#goldUp"]) assert.equal(await p.locator(hidden).isVisible(), false);
  await go(p, "data"); assert.equal(await p.locator("#bookFile").isVisible(), false); const load = data => p.setInputFiles("#jotlFile", { name: "j.json", mimeType: "application/json", buffer: Buffer.from(data) });
  await load(JSON.stringify(fixtures.classFile)); await until(p, "#toast", /isn't the Jaws of the Lion file/); await load(JSON.stringify(fixtures.jotlFile)); await until(p, "#jotlState", /Loaded: \d+ scenarios/);
  await p.click("#menuButton"); assert.equal(await p.locator('#pages a:visible').count(), 6); await p.click("#drawerClose");
  await p.goto(p.url().replace(/#.*/, "#retirements")); await p.reload(); await p.locator("#tab-home").waitFor(); assert.equal(await p.locator("#homeRep").isVisible(), false); await until(p, "#homeScenario", /Test Lane/);

  // Scenarios: the end of one opens the next, and playing one of two closes the other.
  const row = n => p.locator("#scenList li").filter({ has: p.locator(".sn", { hasText: new RegExp(`^${n}$`) }) }), done = async n => { await row(n).locator("[data-done]").click(); await until(p, "#toast", new RegExp(`Scenario ${n} completed`)); };
  await go(p, "party"); await p.click("#charBox summary"); await p.fill("#charName", "Mew"); await p.selectOption("#charClass", "Prowler"); await p.click("#charSave"); await p.click('#charList a:has-text("Mew")'); await until(p, "#sheetHead", /6 hit points · hand of 9/);
  assert.equal(await p.locator("[data-cret]").count(), 0); for (const hidden of ["#goldStart", "#sheetQuest"]) assert.equal(await p.locator(hidden).isVisible(), false); await p.locator("#sheetNotes").waitFor();
  await p.click("#itemPick"); await until(p, "#itemShop", /isn't open yet/); await go(p, "scenarios"); assert.equal(await row(6).locator("[data-unlock]").count(), 1);
  await done(1); await done(2); await until(p, "#scenNow", /Test Left[\s\S]*Test Right/); await done(3); await until(p, "#toast", /Now available: #5\. No longer available: #4/); await until(p, "#scenList", /Closed when #3 was completed/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await p.emulateMedia({ colorScheme }); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `${SHOTS}/jotl-scenarios-${colorScheme}.png` }); }
  await go(p, "setup"); await p.selectOption("#suScen", "2"); await p.click('#suPlayers [data-p="4"]'); await until(p, "#suOut", /Test Frog[\s\S]*1 normal[\s\S]*1 elite[\s\S]*Test King \(boss\)[\s\S]*Test Newt/);
  // The shop follows the scenarios, prices have no reputation change, and gold stays as it was.
  await go(p, "party"); await p.click('#charList a:has-text("Mew")'); await p.click("#itemPick"); await until(p, "#itemShop", /sells 2 items now/); await until(p, "#itemFound", /Since scenario 2[\s\S]*Test Cap[\s\S]*20 gold[\s\S]*Found by the party[\s\S]*Test Medal/i);
  await p.click('[data-itemadd="3"]'); await until(p, "#itemList", /Test Medal/); assert.equal(await text(p, "#charGold"), "0"); await until(p, "#skillStart", /start with/); await p.click("#skillStart summary"); await until(p, "#skillStartList", /Test Creep[\s\S]*Level A/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await p.emulateMedia({ colorScheme }); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `${SHOTS}/jotl-character-${colorScheme}.png`, fullPage: true }); }
  assert.deepEqual(await p.locator("#logKind option:not([data-gh])").allInnerTexts(), ["All changes", "Scenarios", "Notes", "Characters", "Party name"]);
  // Save codes only go into a party of the same game.
  await go(p, "data"); await p.click("#bkMake"); await until(p, "#bkInfo", /records/); const code = await p.inputValue("#bkOut"); assert.equal((await Save.decode(code)).game, "jotl"); assert.equal((await Save.decode(gh)).game, undefined);
  await p.fill("#bkIn", gh); await p.click("#bkImport"); await until(p, "#bkMsg", /from a Gloomhaven party, and this is a Jaws of the Lion party/); assert.match(await restore(p, code), /all \d+ records match/);
  await p.goto(base + "?emulator&party=first#achievements"); await p.locator("#tab-achievements").waitFor(); assert.equal(await p.locator("#gameName").textContent(), "Gloomhaven"); await go(p, "data"); await p.fill("#bkIn", code); await p.click("#bkImport"); await until(p, "#bkMsg", /from a Jaws of the Lion party/);
  await p.click("#bkMake"); await until(p, "#bkInfo", /records/); assert.deepEqual((await Save.decode(await p.inputValue("#bkOut"))).collections, (await Save.decode(gh)).collections);
  assert.deepEqual(p.errors, []); await p.context().close();
});
test("deleting a party closes it for everyone, and it comes back with everything in it", async () => {
  const menu = async p => { if (!await p.locator("#sidebar.open").count()) await p.click("#menuButton"); await p.click("#switchButton"); };
  const named = (p, name) => p.waitForFunction(n => document.getElementById("partyName").value === n && document.getElementById("switchName").textContent === n, name);
  const create = async (p, name) => { await menu(p); await p.fill("#partyNewName", name); await p.click("#partyNewSave"); await p.waitForURL(/party=[A-Za-z0-9]{20}#party/); await named(p, name); };
  const owner = await open("?emulator&party=first"); await signIn(owner, "owner@example.com", "Olive Owner"); await owner.locator("#app").waitFor(); await go(owner, "data"); assert.equal(await owner.locator("#deleteBox").isVisible(), false); // not the first party
  await create(owner, "Short <i> lived"); await owner.fill("#repReason", "Kept reason"); await owner.click("#repUp"); await owner.click("#linkMake"); await owner.locator("#linkRow").waitFor(); const link = await owner.inputValue("#linkText");
  const kim = await open(link.slice(base.length)); await signIn(kim, "kim@example.com", "Kim Player"); await named(kim, "Short <i> lived"); await go(kim, "data"); assert.equal(await kim.locator("#deleteBox").isVisible(), false); // only whoever runs it

  await go(owner, "data"); await owner.click("#deleteBox summary"); await until(owner, "#deleteLabel", /Type “Short <i> lived”/); await owner.fill("#deleteName", "Something else"); await owner.click("#deleteSave"); await until(owner, "#toast", /Nothing was deleted/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await owner.emulateMedia({ colorScheme }); await owner.locator("#deleteBox").scrollIntoViewIfNeeded(); await owner.screenshot({ path: `${SHOTS}/delete-phone-${colorScheme}.png` }); }
  await owner.fill("#deleteName", " short <I>  lived"); const [file] = await Promise.all([owner.waitForEvent("download"), owner.click("#deleteSave")]);
  const code = await Save.decode(await readFile(await file.path(), "utf8")); assert.equal(Object.values(code.collections.ledger)[0].reason, "Kept reason");
  await owner.waitForURL(u => u.hash === "#home"); await owner.waitForFunction(() => document.body.classList.contains("inside") && document.getElementById("switchName").textContent !== "Short <i> lived");
  await until(kim, "#gateMsg", /was deleted\. Only the person who runs it/); assert.equal(await kim.locator("#gateBring").isVisible(), false); // Kim has no other party
  const late = await open(link.slice(base.length)); await signIn(late, "late@example.com", "Late Player"); await until(late, "#gateMsg", /doesn't work any more/);

  // An address that still points at it opens another party. Whoever ran it can bring it back from the menu.
  await owner.goto(link.replace(/join=[^&]+&/, "")); await until(owner, "#toast", /That party was deleted/); await menu(owner); await until(owner, "#deletedList", /Short <i> lived/); assert.doesNotMatch(await text(owner, "#switchList"), /Short/);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await owner.emulateMedia({ colorScheme }); await owner.screenshot({ path: `${SHOTS}/deleted-phone-${colorScheme}.png` }); }
  await owner.click("[data-bringback]"); await named(owner, "Short <i> lived"); await go(owner, "log"); await until(owner, "#logList", /Kept reason/); await named(kim, "Short <i> lived"); // Kim's page opens by itself

  // Someone whose only party is deleted can bring it back without the menu.
  await create(kim, "Kim's own"); const rm = async (p, name) => { await go(p, "data"); await p.click("#deleteBox summary"); await p.fill("#deleteName", name); await p.click("#deleteSave"); };
  await rm(owner, "Short <i> lived"); await rm(kim, "Kim's own"); await until(kim, "#gateMsg", /You deleted this party/); await kim.click("#gateBring"); await named(kim, "Kim's own");
  await menu(kim); await kim.waitForTimeout(300); assert.doesNotMatch(await text(kim, "#switchMenu"), /Short/); // not listed for a player
  assert.deepEqual([...owner.errors, ...kim.errors, ...late.errors], []); for (const p of [owner, kim, late]) await p.context().close();
});
test("the page keeps working while the published rules don't know about characters", async () => {
  const url = "http://127.0.0.1:8080/emulator/v1/projects/demo-gctracker:securityRules", now = await readFile(join(ROOT, "firestore.rules"), "utf8");
  const publish = async content => assert.ok((await fetch(url, { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content }] } }) })).ok);
  await publish(now.replaceAll(", 'characters'", "").replaceAll("match /invites/{code}", "match /nothing/{code}").replace("match /accounts/{uid}", "match /nothing2/{uid}").replace("match /parties/{party}", "match /nothing3/{party}"));
  try {
    const p = await open(); await signIn(p, "owner@example.com", "Olive Owner"); await go(p, "party");
    await until(p, "#charList", /publish the new database rules/); await until(p, "#linkNote", /Publish the new database rules/); assert.equal(await p.locator("#linkMake").isVisible(), false); assert.equal(await p.locator("#charBox").isVisible(), false);
    await until(p, "#status", /scenarios completed/); await p.click("#menuButton"); await p.click("#switchButton"); await until(p, "#switchNote", /publish the new database rules/); assert.equal(await p.locator("#partyNew").isVisible(), false); await p.keyboard.press("Escape"); await p.click("#drawerClose");
    await p.fill("#repReason", "Older rules"); await p.click("#repUp"); await go(p, "log"); await until(p, "#logList", /Older rules/);
    await go(p, "data"); await p.click("#bkMake"); await until(p, "#bkInfo", /records/);
    assert.equal("characters" in (await Save.decode(await p.inputValue("#bkOut"))).collections, false); // the code doesn't claim there are none
    assert.deepEqual(p.errors, []); await p.context().close();
  } finally { await publish(now); }
});
