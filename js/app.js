import { openStore } from "./store.js";
import * as Save from "./savecode.js";
import { updates, KINDS } from "./feed.js";
import * as Char from "./character.js";
import * as Perks from "./perks.js";
import * as Gear from "./gear.js";
import * as Goals from "./goals.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const PROS = [0,4,9,15,22,30,39,50,64]; // checks needed for levels 1..9
const S = { info:null, ach:[], progList:[], prog:{}, res:{}, sf:"all", notes:[], ret:[], tr:[], retEditing:null, ledger:[], me:null, confirm:null, showAllLog:false, editing:null, loaded:new Set(), owner:false, members:[], book:undefined, chars:[], charsOff:false, charEditing:null, sheetId:null, retChar:null, invites:[], invitesOff:false, needName:false, goalPicking:false, itemPicking:false, itemSlot:"", party:"", parties:[], partiesOff:false, keeper:false, game:"gh" };
// S.party: "" for the first party, otherwise the id of the open one. S.owner runs the open party; S.keeper runs the whole tracker.
// S.game: "gh" or "jotl". Elements marked data-gh or data-jotl only show for that game (style.css).
const GAME = { gh:"Gloomhaven", jotl:"Jaws of the Lion" }, jotl = () => S.game==="jotl";
const NOT_IN_JOTL = { pages:["achievements","retirements"], log:["rep","pros","gold","achievement","retirement","town"] };
const names = {}; // author id -> name
let db = null, store = null; // db reaches the open party only; root, further down, what all parties share

// ---------- book data ----------
// Scenarios, achievements, setup lists and pictures come from the private database, not from this public code.
let SCEN = [], UNLOCKS = {}, REQS = {}, LAST_CAMPAIGN = 0, CHOOSER = 0, BOOK = [], SETUP = {}, TR = [], CLASSES = [], ICONS = {};
let SRC = {}, BLOCKED_BY = {}, SC_BY = {}, SC_AW = {}, SC_LOST = {}, ACH_NAME = new Map();
function applyBook(b){
  SCEN = b.scenarios; UNLOCKS = b.unlocks; REQS = b.requirements; LAST_CAMPAIGN = b.lastCampaign; CHOOSER = b.chooser;
  BOOK = b.achievements; SETUP = b.setup; TR = b.townRecords; CLASSES = b.classes;
  SRC = {}; for (const s in UNLOCKS) for (const t of UNLOCKS[s]) (SRC[t] = SRC[t] || []).push(+s);
  BLOCKED_BY = {}; for (const s in b.blocks || {}) for (const t of b.blocks[s]) (BLOCKED_BY[t] = BLOCKED_BY[t] || []).push(+s);
  SC_BY = Object.fromEntries(SCEN.map(r => [r[0], r]));
  ({ AW: SC_AW, LOST: SC_LOST } = buildAwards(BOOK));
  ACH_NAME = new Map(BOOK.map(a => [achKey(a[1], a[0]), a[0]]));
  $("suScen").innerHTML = "";
  const cls = $("retClass").value;
  $("retClass").innerHTML = `<option value="">Class…</option>` + CLASSES.map(c=>`<option>${esc(c)}</option>`).join("");
  $("retClass").value = cls;
  const chr = $("charClass").value; fillCharClass(chr);
}

// ---------- rules ----------
// [lowest reputation, highest reputation, gold added to (+) or taken off (−) every item]
const TIERS = [[-20,-19,5],[-18,-15,4],[-14,-11,3],[-10,-7,2],[-6,-3,1],[-2,2,0],[3,6,-1],[7,10,-2],[11,14,-3],[15,18,-4],[19,20,-5]];
const priceMod = r => (TIERS.find(t => r>=t[0] && r<=t[1]) || [0,0,0])[2];
const fmtN = n => (n<0?"−":"")+Math.abs(n);
const fmtRange = t => t[0]===t[1] ? fmtN(t[0]) : fmtN(t[0])+" to "+fmtN(t[1]);
function renderTiers(rep){
  const cur = TIERS.find(t => rep>=t[0] && rep<=t[1]);
  const row = (t,cls) => `<div class="tier ${cls}${t===cur?" now":""}"><span>${fmtRange(t)}</span><b>${t[2]>0?"+":t[2]<0?"−":""}${Math.abs(t[2])}</b></div>`;
  const disc = TIERS.filter(t=>t[2]<0), sur = TIERS.filter(t=>t[2]>0).reverse(), zero = TIERS.find(t=>t[2]===0);
  $("repTiers").innerHTML =
    `<div><h4>Discounts</h4>${disc.map(t=>row(t,"disc")).join("")}</div>`+
    `<div><h4>Surcharges</h4>${sur.map(t=>row(t,"sur")).join("")}</div>`+
    `<div class="zero"><div class="tier${zero===cur?" now":""}"><span>${fmtRange(zero)}</span><b>No change</b></div></div>`;
  const next = TIERS.find(t=>t[0]>rep && t[2]<priceMod(rep));
  $("repNext").textContent = next ? `Price drops at ${fmtN(next[0])}` : "Best price reached";
}
function totals(){
  let rep=0, pros=0, gold=0;
  const asc = [...S.ledger].sort((a,b)=>(a.at||0)-(b.at||0));
  for (const e of asc){
    const d = Number(e.delta)||0;
    if (e.track==="rep") rep = clamp(rep+d,-20,20);
    else if (e.track==="pros") pros = clamp(pros+d,0,64);
    else if (e.track==="gold") gold = Math.max(0,gold+d);
  }
  return {rep,pros,gold};
}
const levelOf = p => PROS.filter(t => p >= t).length;

// ---------- helpers ----------
let toastT;
function toast(msg,ms){ const t=$("toast"); t.textContent=msg; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,ms||3500); }
async function write(fn){
  if (!store) { toast("Saving is unavailable in this view."); return false; }
  try { await fn(); return true; }
  catch(e){
    const c = e && e.code;
    if (c==="permission-denied") toast("This change wasn't saved: you don't have permission to make it.");
    else if (c==="resource-exhausted") toast("The free daily limit is used up. Try again tomorrow.", 7000);
    else toast("Couldn't save just now. Check your connection and try again.");
    return false;
  }
}
const who = id => id ? (names[id] || "Someone") : "Someone";
const when = ms => ms ? new Date(ms).toLocaleDateString(undefined,{day:"numeric",month:"short"}) : "";
function rmBtn(key,label="Remove"){
  return `<button class="x w ${S.confirm===key?"armed":""}" data-rm="${esc(key)}">${S.confirm===key?"Confirm":label}</button>`;
}

// ---------- render ----------
function render(){
  computeScen();
  const {rep,pros,gold} = totals();
  // party name
  const pn=$("partyName"); if (document.activeElement!==pn) pn.value = (S.info && S.info.name) || "";
  renderParties();
  const loading = !ready() && db;
  $("status").textContent = loading ? "Opening the ledger…" : `${Object.values(S.res).filter(r=>r.done).length} scenarios completed · ${jotl() ? "" : `${S.ach.length} achievements · ${S.ret.length} retired · `}${S.notes.length} notes`;

  // reputation
  $("repVal").textContent = (rep>0?"+":"")+rep;
  const m = priceMod(rep);
  const mod=$("repMod");
  mod.textContent = m===0 ? "Shop prices unchanged" : m<0 ? `Items cost ${-m} gold less` : `Items cost ${m} gold more`;
  mod.className = "chip " + (m<0?"good":m>0?"bad":"");
  let t="";
  for (let v=-20; v<=20; v++){
    let c = v===0?"zero":"";
    if (rep>0 && v>0 && v<=rep) c+=" pos";
    if (rep<0 && v<0 && v>=rep) c+=" neg";
    if (v===rep) c+=" cur";
    t += `<i class="${c}"></i>`;
  }
  $("repTrack").innerHTML=t;
  renderTiers(rep);
  $("repUp").disabled = rep>=20; $("repDown").disabled = rep<=-20;

  // prosperity
  const lvl = levelOf(pros);
  $("prosLvl").textContent = "Level "+lvl;
  $("prosChecks").textContent = `${pros} of 64 checks`;
  $("prosNext").textContent = lvl>=9 ? "Maximum prosperity" : `${PROS[lvl]-pros} to level ${lvl+1}`;
  let p="", idx=0;
  for (let L=1; L<9; L++){
    const n = PROS[L]-PROS[L-1];
    p += `<span class="lvl">`;
    for (let k=0;k<n;k++,idx++) p += `<i class="${idx<pros?"on":""}"></i>`;
    p += `<b>${L+1}</b></span>`;
  }
  $("prosTrack").innerHTML=p;
  $("prosUp").disabled = pros>=64; $("prosDown").disabled = pros<=0;

  // donations
  $("goldVal").textContent = gold+" gold";
  $("goldNote").textContent = gold>=100 ? "Envelope B threshold reached" : `${100-gold} gold to open envelope B`;
  renderDonor(gold);

  renderChars(lvl);
  renderSheet(lvl);
  renderLog();
  renderHome(rep, pros);

  // achievements
  const achRow = a => `<li><span class="grow1"><div>${esc(a.name)}</div><div class="meta">${esc(who(a.by))} · ${when(a.at)}</div></span>${rmBtn("achievements/"+a.id)}</li>`;
  const byName = (a,b)=>String(a.name).localeCompare(String(b.name));
  const party = S.ach.filter(a=>a.kind!=="global").sort(byName), glob = S.ach.filter(a=>a.kind==="global").sort(byName);
  $("achParty").innerHTML = party.length ? party.map(achRow).join("") : `<li class="empty">No party achievements yet. They're earned from scenario rewards and city or road events.</li>`;
  $("achGlobal").innerHTML = glob.length ? glob.map(achRow).join("") : `<li class="empty">No global achievements yet. These change the world for every party.</li>`;
  $("achPartyCount").textContent = party.length || ""; $("achGlobalCount").textContent = glob.length || "";

  renderScen();

  // notes
  const ns = [...S.notes].sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0) || (b.at||0)-(a.at||0));
  $("noteList").innerHTML = ns.length ? ns.map(n=>`<li class="note"><span class="grow1">
      <h4>${n.pinned?'<span class="pin" title="Pinned">◆ </span>':""}${esc(n.title||"Untitled note")}</h4>
      <div class="meta">${esc(who(n.by))} · ${when(n.at)}${n.editedAt?" · edited "+when(n.editedAt)+(n.editedBy?" by "+esc(who(n.editedBy)):""):""}</div>
      ${n.body?`<p>${esc(n.body)}</p>`:""}</span>
      <span class="row" style="flex-wrap:nowrap"><button class="x w" data-edit="${esc(n.id)}">Edit</button>${rmBtn("notes/"+n.id,"Delete")}</span></li>`).join("")
    : `<li class="empty">Rumours, quest hooks, sealed-envelope reminders, who owes whom gold: write them here so the whole party sees them.</li>`;

  // retirements
  const rs = [...S.ret].sort((a,b)=>(b.at||0)-(a.at||0));
  const rDone = rs.filter(r=>r.done).length;
  $("retCount").textContent = rs.length ? `${rs.length} retired · ${rDone} quest${rDone===1?"":"s"} completed` : "";
  $("retList").innerHTML = rs.length ? rs.map(r=>`<li class="note"><span class="grow1">
      <h4>${esc(r.name||"Unnamed")}${r.done?' <span class="chip good">Quest completed</span>':""}</h4>
      <div class="meta">${[r.cls, r.level?("level "+r.level):"", (r.perks||r.perks===0)&&r.perks!==""?(r.perks+" perk"+(r.perks===1?"":"s")):"", r.player?("played by "+r.player):""].filter(Boolean).map(esc).join(" · ")}</div>
      ${r.quest?`<div class="meta">Personal quest: ${esc(r.quest)}</div>`:""}
      ${r.notes?`<p>${esc(r.notes)}</p>`:""}
      <div class="meta">Recorded ${when(r.at)} by ${esc(who(r.by))}${r.editedAt?" · edited "+when(r.editedAt)+(r.editedBy?" by "+esc(who(r.editedBy)):""):""}</div></span>
      <span class="row" style="flex-wrap:nowrap"><button class="x w" data-redit="${esc(r.id)}">Edit</button>${rmBtn("retirements/"+r.id,"Delete")}</span></li>`).join("")
    : `<li class="empty">No retirements yet. When a character retires, record them here so the party's history stays in one place.</li>`;

  renderTR(pros);
  renderSetup();

  renderBook();
  renderOwner();
  renderWelcome();
}

// ---------- log ----------
const LOG_ICON = { scenario:"scenarios", achievement:"achievements", character:"party", retirement:"retirements", town:"town", note:"notes", party:"party" };
const NOBODY = "Not recorded";
const byline = id => id ? who(id) : NOBODY;
const whenFull = ms => { if (!ms) return "Date not recorded"; const d = new Date(ms);
  return d.toLocaleString(undefined, {day:"numeric", month:"short", ...(d.getFullYear()===new Date().getFullYear() ? {} : {year:"numeric"}), hour:"2-digit", minute:"2-digit"}); };
const allUpdates = () => updates({ ledger:S.ledger, achievements:S.ach, progress:S.progList, retirements:S.ret, townrecords:S.tr, notes:S.notes, characters:S.chars, info:S.info }, n => SC_BY[n] ? `Scenario ${n}, ${SC_BY[n][1]}` : `Scenario ${n}`);
$("logKind").innerHTML += Object.entries(KINDS).map(([k,v])=>`<option value="${k}" ${NOT_IN_JOTL.log.includes(k)?"data-gh":""}>${v}</option>`).join("");
const updateRow = (u, time, action="") => `<li>${u.delta===undefined
    ? `<span class="delta"><svg class="ic" aria-hidden="true"><use href="#i-${LOG_ICON[u.kind]||"log"}"/></svg></span>`
    : `<span class="delta ${u.delta>0?"up":"down"}">${u.delta>0?"+":"−"}${Math.abs(u.delta)}</span>`}
    <span class="grow1"><div class="wrapany">${esc(u.title)}${u.detail?` · ${esc(u.detail)}`:""}</div><div class="meta"><b>${esc(byline(u.by))}</b>${time?" · "+time:""}</div></span>
    ${action}</li>`;
function renderLog(){
  const all = allUpdates();
  // By name, because one person can have two ids: their account's and one from an older save code.
  const people = [...new Set(all.map(u=>byline(u.by)))].sort((a,b)=>(a===NOBODY)-(b===NOBODY) || a.localeCompare(b));
  const sel = $("logWho"), opts = `<option value="">Everyone</option>` + people.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (sel.dataset.opts !== opts){ const v = sel.value; sel.dataset.opts = opts; sel.innerHTML = opts; sel.value = people.includes(v) ? v : ""; }
  const kind = $("logKind").value, person = sel.value;
  const log = all.filter(u => (!kind || u.kind===kind) && (!person || byline(u.by)===person));
  const shown = S.showAllLog ? log : log.slice(0,50);
  $("logList").innerHTML = shown.length ? shown.map(u=>updateRow(u, whenFull(u.at), u.undo?rmBtn(u.undo,"Undo"):"")).join("")
    : `<li class="empty">${all.length ? "No changes match." : "Everything the party records appears here, with who made the change and when."}</li>`;
  $("logCount").textContent = all.length ? `${log.length} of ${all.length}` : "";
  $("logMore").hidden = log.length<=50;
  $("logMore").textContent = S.showAllLog ? "Show recent" : `Show all ${log.length}`;
}
$("logKind").addEventListener("change",renderLog);
$("logWho").addEventListener("change",renderLog);

// ---------- characters ----------
// {name, cls, level, uid (account, or null), player (typed name, used without an account), status: active | away | retired}
let CLASS_FILE = null, findClass = Perks.classFinder(null);
const iconStyle = document.head.appendChild(document.createElement("style")); // each icon once, however often it's shown
function applyClasses(file){
  try { CLASS_FILE = file ? Perks.readClassFile(file) : null; } catch(e){ CLASS_FILE = null; }
  findClass = Perks.classFinder(CLASS_FILE);
  iconStyle.textContent = (CLASS_FILE ? CLASS_FILE.classes : []).filter(c=>c.icon).map(c=>`.ci-${c.id}{--icon:url("data:image/svg+xml;base64,${c.icon}")}`).join("\n");
  fillCharClass($("charClass").value);
}
const classBadge = name => { const c = findClass(name);
  return `<span class="badge" aria-hidden="true">${c && c.icon ? `<i class="ci-${c.id}"></i>` : esc((Array.from(name||"")[0]||"?").toUpperCase())}</span>`; };
const dataFile = () => jotl() ? "Jaws of the Lion file" : "class data file";
const playerOf = c => c.uid ? who(c.uid) : c.player || "";
function fillCharClass(value){
  const all = CLASSES.length ? CLASSES : CLASS_FILE ? CLASS_FILE.classes.map(c=>c.names[0]||c.id).sort() : [];
  const known = !value || all.includes(value);
  $("charClass").innerHTML = `<option value="">Class…</option>` + [...all, ...(known?[]:[value])].map(c=>`<option>${esc(c)}</option>`).join("");
  $("charClass").value = value || "";
}
function fillCharUser(value){
  // Accounts have 28-character ids. Other ids are authors from older save codes, who can't sign in.
  const ids = Object.keys(names).filter(id => /^[A-Za-z0-9]{28}$/.test(id) || id===S.me || id===value).sort((a,b)=>names[a].localeCompare(names[b]));
  const sel = $("charUser"), opts = `<option value="">No account</option>` + ids.map(id=>`<option value="${esc(id)}">${esc(names[id])}${id===S.me?" (you)":""}</option>`).join("");
  if (sel.dataset.opts !== opts){ sel.dataset.opts = opts; sel.innerHTML = opts; }
  sel.value = value || ""; $("charPlayer").hidden = !!sel.value;
}
function renderChars(prosLevel){
  const active = S.chars.filter(c=>c.status==="active").sort((a,b)=>(a.at||0)-(b.at||0)), away = S.chars.filter(c=>c.status!=="active").sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const row = c => `<li class="char">${classBadge(c.cls)}<span class="grow1"><h4><a href="#character/${esc(c.id)}">${esc(c.name||"Unnamed")}</a>${c.uid&&c.uid===S.me?' <span class="chip">You</span>':""}</h4>
      <div class="meta">${[c.cls, c.level&&"level "+c.level, playerOf(c)&&"played by "+playerOf(c), c.status==="retired"&&"retired"].filter(Boolean).map(esc).join(" · ")}</div></span>
      ${c.status==="active" ? "" : `<span class="act">${rmBtn("characters/"+c.id,"Delete")}</span>`}</li>`;
  $("charBox").hidden = S.charsOff;
  $("charList").innerHTML = active.map(row).join("") || `<li class="empty">${S.charsOff ? "Characters aren't switched on yet. The campaign owner needs to publish the new database rules in Firebase."
    : S.loaded.has("characters") ? "No characters yet. Add the ones you're playing now." : "Loading…"}</li>`;
  $("charCount").textContent = active.length ? `${active.length} active` : "";
  $("charAway").hidden = !away.length; $("charAwayTitle").textContent = `Not in the party now (${away.length})`; $("charAwayList").innerHTML = away.map(row).join("");
  $("charHint").textContent = jotl() ? "" : `New characters can start at up to level ${prosLevel}, the city's prosperity level.`;
  fillCharUser($("charUser").value);
}
// One form adds characters on the Party page and edits them on their own page.
function resetCharForm(){
  const edited = S.charEditing, back = $("editBox").contains(document.activeElement);
  $("charBox").append($("charForm")); $("editBox").hidden = true;
  S.charEditing = null; $("charName").value = $("charLevel").value = $("charPlayer").value = ""; fillCharClass(""); fillCharUser(""); $("charActive").checked = true;
  $("charSave").textContent = "Add character"; $("charCancel").hidden = true; $("charHint").hidden = false; $("charBox").open = false;
  if (edited && charHash()===edited){ renderSheet(); const b = $("sheetHead").querySelector("[data-cedit]"); if (back && b) b.focus({preventScroll:true}); }
}
$("charCancel").onclick = resetCharForm;
$("charUser").addEventListener("change", e => { $("charPlayer").hidden = !!e.target.value; });
$("charForm").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("charName").value.trim(), lv = parseInt($("charLevel").value,10), uid = $("charUser").value || null;
  if (!name){ toast("Give the character a name first."); return; }
  if (!$("charClass").value && $("charClass").options.length>1){ toast("Choose the character's class."); return; }
  const old = S.chars.find(c=>c.id===S.charEditing), on = $("charActive").checked;
  const data = { name, cls:$("charClass").value, level:Number.isFinite(lv)?clamp(lv,1,9):1, uid, player:uid ? "" : $("charPlayer").value.trim(), status:on ? "active" : old&&old.status==="retired" ? "retired" : "away" };
  const id = S.charEditing;
  $("charSave").disabled = true; // a double tap must not add the character twice
  write(() => id ? db.doc("characters/"+id).update({...data, editedBy:S.me, editedAt:Date.now()}) : db.collection("characters").add({...data, by:S.me, at:Date.now()})).then(ok=>{ $("charSave").disabled = false; if (ok) resetCharForm(); });
});
document.addEventListener("click", e => {
  const ed = e.target.closest("[data-cedit]"), rt = e.target.closest("[data-cret]"), c = (ed||rt) && S.chars.find(x=>x.id===(ed ? ed.dataset.cedit : rt.dataset.cret));
  if (!c) return;
  if (ed) editChar(c);
  else {
    // Retiring goes through the usual form. The character leaves the party when that's saved.
    resetRetForm(); S.retChar = c.id;
    $("retName").value = c.name||""; $("retClass").value = c.cls||""; $("retPlayer").value = playerOf(c); $("retLevel").value = c.level||"";
    $("retPerks").value = Char.sheet(c).perks.total; const goal = goalState(c); $("retQuest").value = (goal ? goal.quest.name : c.quest||"").slice(0,100); $("retDone").checked = !!goal && goal.done;
    $("retFormTitle").textContent = "Retire "+(c.name||"character"); $("retCancel").hidden = false; location.hash = "retirements";
  }
});
function editChar(c){
  S.charEditing = c.id; $("charName").value = c.name||""; $("charLevel").value = c.level||""; $("charPlayer").value = c.player||""; fillCharClass(c.cls); fillCharUser(c.uid); $("charActive").checked = c.status==="active";
  $("editTitle").textContent = "Edit "+(c.name||"character"); $("charSave").textContent = "Save changes"; $("charCancel").hidden = false; $("charHint").hidden = true;
  $("editBox").append($("charForm")); $("editBox").hidden = false; renderSheet(); $("editTitle").focus(); // not a field, or a phone would open its keyboard over the form
}

// ---------- first visit ----------
// Shown on Home to a player who has never had a character of their own, until they choose one, add one or skip.
const skipKey = () => "gctracker-welcomed-"+S.me+S.party;
const skipped = () => { try { return !!localStorage.getItem(skipKey()); } catch(e){ return false; } };
let welcomeDone = false;
function renderWelcome(){
  const show = !!S.me && !welcomeDone && !skipped() && S.loaded.has("people") && (S.needName || !S.owner && !S.charsOff && S.loaded.has("characters") && !S.chars.some(c=>c.uid===S.me));
  $("welcome").hidden = !show; if (!show) return;
  const free = S.chars.filter(c=>c.status==="active" && !c.uid).sort((a,b)=>(a.at||0)-(b.at||0));
  $("welcomeNameBox").hidden = !S.needName;
  $("welcomeNote").textContent = free.length ? "The character gets linked to your account. You can change this later on the Party page." : "Every character already has a player. Add yours, or skip and do it later on the Party page.";
  $("welcomeList").innerHTML = free.map(c=>`<li>${classBadge(c.cls)}<span class="grow1"><div class="wrapany">${esc(c.name||"Unnamed")}</div><div class="meta">${[c.cls, c.level&&"level "+c.level, c.player&&"played by "+c.player].filter(Boolean).map(esc).join(" · ")}</div></span><button class="b w" data-claim="${esc(c.id)}" aria-label="I play ${esc(c.name||"Unnamed")}">That's me</button></li>`).join("");
}
// People who sign in by email have no name yet, and the log needs one.
async function welcomeName(){
  if (!S.needName) return true;
  const name = $("welcomeName").value.trim();
  if (!name){ toast("Type your name first, so the party can see who made a change."); $("welcomeName").focus(); return false; }
  if (!await write(()=>db.doc("people/"+S.me).set({name}))) return false;
  S.needName = false; names[S.me] = name; return true;
}
let welcoming = false;
async function welcomeStep(then){
  if (welcoming) return; welcoming = true; // a double tap mustn't run it twice
  try { if (await welcomeName() && await then() !== false){ welcomeDone = true; } } finally { welcoming = false; render(); }
}
$("welcomeList").addEventListener("click", e => {
  const b = e.target.closest("[data-claim]"); if (!b) return;
  welcomeStep(async () => {
    const c = S.chars.find(x=>x.id===b.dataset.claim);
    if (!c || c.uid){ toast("Someone else just chose that character."); return false; }
    if (!await saveChar(c.id, {uid:S.me})) return false;
    location.hash = "character/"+c.id; toast(`You're playing ${c.name||"this character"}.`);
  });
});
$("welcomeAdd").onclick = () => welcomeStep(() => {
  const open = () => { resetCharForm(); fillCharUser(S.me); $("charBox").open = true; $("charBox").scrollIntoView({block:"start"}); $("charName").focus({preventScroll:true}); };
  addEventListener("hashchange", open, {once:true}); location.hash = "party";
});
$("welcomeSkip").onclick = () => welcomeStep(() => { try { localStorage.setItem(skipKey(), "1"); } catch(e){} });

// ---------- character page ----------
const sheetById = id => S.chars.find(c=>c.id===id), sheetChar = () => sheetById(S.sheetId);
const saveChar = (id, fields) => write(() => db.doc("characters/"+id).update({...fields, editedBy:S.me, editedAt:Date.now()}));
const sheetTexts = [...document.querySelectorAll("#sheet [data-field]")];
// Text is kept on the page until it's saved, and always goes to the character it was typed for.
function saveSheetText(el){
  if (!el.dataset.dirty || !el.dataset.char) return;
  const text = el.value;
  delete el.dataset.dirty;
  saveChar(el.dataset.char, {[el.dataset.field]: text.trim()}).then(ok => { if (!ok && el.value===text) el.dataset.dirty = "1"; });
}
for (const el of sheetTexts){
  el.addEventListener("input", () => { el.dataset.dirty = "1"; });
  el.addEventListener("change", () => saveSheetText(el));
}
function renderSheet(prosLevel = levelOf(totals().pros)){
  const id = charHash();
  if (id !== S.sheetId){ sheetTexts.forEach(saveSheetText); sheetTexts.forEach(el => { delete el.dataset.dirty; el.dataset.char = id || ""; el.value = (sheetById(id)||{})[el.dataset.field] || ""; }); $("xpBy").value = $("goldBy").value = $("itemSearch").value = $("goalSearch").value = S.itemSlot = ""; S.goalPicking = S.itemPicking = false; S.sheetId = id;
    if (S.charEditing && S.charEditing!==id) resetCharForm(); } // leaving the page closes the form
  if (!id) return;
  const c = sheetChar();
  $("sheet").hidden = !c; $("sheetNone").hidden = !!c;
  $("sheetNoneText").textContent = S.loaded.has("characters") ? "This character isn't in the tracker." : "Loading…";
  if (!c) return;
  const s = Char.sheet(c, prosLevel), cls = findClass(c.cls);
  $("sheetHead").innerHTML = `${classBadge(c.cls)}<span class="grow1"><h2>${esc(c.name||"Unnamed")}</h2><div class="sub">${[c.cls, "level "+s.level, playerOf(c)&&"played by "+playerOf(c), c.status==="retired" ? "retired" : c.status==="away" && "not in the party now"].filter(Boolean).map(esc).join(" · ")}</div>${cls ? `<div class="sub">${[cls.hp && cls.hp[s.level-1] && cls.hp[s.level-1]+" hit points", cls.hand && "hand of "+cls.hand+" cards"].filter(Boolean).map(esc).join(" · ")}</div>` : ""}</span>
    <span class="row">${S.charEditing===c.id ? "" : `<button class="x w" data-cedit="${esc(c.id)}">Edit</button>`}${c.status==="active" && !jotl() ? `<button class="x w" data-cret="${esc(c.id)}">Retire</button>` : ""}</span>`;
  $("xpVal").textContent = s.xp; $("xpBar").style.width = s.progress*100+"%";
  $("xpNext").textContent = s.next===null ? "Highest level" : s.earned ? `Level ${s.level+1} reached` : `${s.next-s.xp} to level ${s.level+1}`;
  $("levelUp").hidden = !(s.earned || s.byCity); $("levelUp").textContent = `Level up to ${s.level+1}`;
  $("levelNote").hidden = $("levelUp").hidden;
  $("levelNote").textContent = s.byCity ? `Allowed because the city is at prosperity level ${prosLevel}. Experience rises to ${s.next}.` : "Do this in town, between scenarios.";
  $("xpLess").disabled = s.xp<=s.floor;
  $("charGold").textContent = s.gold; $("goldLess").disabled = s.gold<=0;
  $("goldStart").hidden = c.gold!==undefined || jotl(); $("goldStart").textContent = `A new level ${s.level} character starts with ${s.startGold} gold.`;
  $("checkTrack").innerHTML = Array.from({length:6}, (_,g) => `<span class="lvl">${[0,1,2].map(k=>`<i class="${g*3+k<s.checks?"on":""}"></i>`).join("")}</span>`).join("");
  $("checkVal").textContent = `${s.checks} of ${Char.MAX_CHECKS} checkmarks`;
  $("checkNext").textContent = s.checks>=Char.MAX_CHECKS ? "All perks earned" : `${3-s.checks%3} to the next perk`;
  $("checkDown").disabled = s.checks<=0; $("checkUp").disabled = s.checks>=Char.MAX_CHECKS;
  $("perkTotal").textContent = s.perks.total; $("extraVal").textContent = s.extra; $("extraDown").disabled = s.extra<=0;
  $("perkFrom").textContent = `${s.perks.level} from levels · ${s.perks.goals} from battle goals · ${s.perks.extra} ${jotl() ? "extra" : "from retirements"}`;
  renderPerks(c, s); renderSkills(c, s); renderItems(c); renderGoal(c);
  for (const el of sheetTexts) if (!el.dataset.dirty && document.activeElement!==el) el.value = c[el.dataset.field] || "";
}
function renderPerks(c, s){
  const cls = findClass(c.cls), list = $("perkList");
  $("perkMarked").hidden = !cls;
  if (!cls){
    list.innerHTML = `<li class="empty">${CLASS_FILE ? (c.cls ? `There's no perk list for “${esc(c.cls)}”.` : "Choose this character's class to see its perks.") : S.keeper ? `Load the ${dataFile()} on the Data page to see this class's perks.` : "The tracker's owner hasn't loaded the class data yet."}</li>`;
    return;
  }
  const m = Perks.marks(c, cls), used = m.reduce((a,b)=>a+b,0), over = used - s.perks.total;
  $("perkMarked").textContent = over>0 ? `${used} marked, ${over} more than earned` : over<0 ? `${-over} left to mark` : `All ${used} marked`;
  $("perkMarked").className = "chip" + (over>0 ? " bad" : "");
  const focus = document.activeElement && document.activeElement.dataset.perk; // keep the keyboard's place when the list is redrawn
  list.innerHTML = cls.perks.map((p,i)=>`<li><span class="boxes">${Array.from({length:p.count},(_,k)=>`<label><input type="checkbox" data-perk="${i}.${k}" ${k<m[i]?"checked":""} aria-label="${esc(p.text)}${p.count>1?` (${k+1} of ${p.count})`:""}"></label>`).join("")}</span><span class="grow1${m[i]>=p.count?" all":""}">${esc(p.text)}</span></li>`).join("");
  if (focus){ const el = list.querySelector(`[data-perk="${focus}"]`); if (el) el.focus({preventScroll:true}); }
}
$("perkList").addEventListener("change", e => {
  const c = sheetChar(), cls = c && findClass(c.cls); if (!cls || !e.target.dataset.perk) return;
  // One field per class, so a mark never touches another class's marks.
  saveChar(c.id, {["perkMarks."+cls.id]: Perks.setMark(c, cls, parseInt(e.target.dataset.perk,10), e.target.checked)}).then(ok => { if (!ok) renderSheet(); });
});
// The text of skill and item cards, opened with "Read". READING survives the redraw when someone else changes something.
const READING = new Set();
const readKey = (kind, id) => kind+id;
const readButton = (key, x) => x.text ? `<button class="x read" data-read="${key}" aria-expanded="${READING.has(key)}" aria-label="Read ${esc(x.name)}">${READING.has(key)?"Close":"Read"}</button>` : "";
// Rows are offset by half a hex. a = the character's own hex, t = a targeted hex.
function hexes(hex){
  const all = hex.split("|").map(h=>h.split(",")).map(([x,y,k])=>({x:+x*20+(y%2)*10+10, y:+y*17+11, k})), left = Math.min(...all.map(h=>h.x))-10, top = Math.min(...all.map(h=>h.y))-11;
  const w = Math.max(...all.map(h=>h.x))+10-left, h = Math.max(...all.map(h=>h.y))+11-top, own = all.some(h=>h.k==="a"), n = all.filter(h=>h.k==="t").length;
  return `<svg class="hexes" viewBox="${left} ${top} ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Area of ${n} ${n===1?"hex":"hexes"}${own?" next to the character":""}">${all.map(p=>`<path class="${p.k}" d="M${p.x} ${p.y-10}l9 5v10l-9 5l-9 -5v-10z"/>`).join("")}</svg>`;
}
const LOST = ["", "Lost", "Lost, can't be recovered"];
const textLines = s => `<div class="lines">${s.lines.map(l=>`<div style="padding-left:${l.d*14}px"${l.d?"":` class="main"`}>${l.hex ? hexes(l.hex) : esc(l.t)}</div>`).join("")}</div>`
  + (s.tags.length || s.lost ? `<div class="tags">${s.tags.map(t=>`<span class="chip">${esc(t)}</span>`).join("")}${s.lost?`<span class="chip bad">${LOST[s.lost]}</span>`:""}</div>` : "");
const skillText = x => !x.text || !READING.has(readKey("c",x.id)) ? "" : `<div class="cardtext"><section><h4>Top</h4>${textLines(x.text.top)}</section><div class="init"><span>Initiative</span> <b>${esc(x.initiative)}</b></div><section><h4>Bottom</h4>${textLines(x.text.bottom)}</section></div>`;
const itemText = i => !i.text || !READING.has(readKey("i",i.id)) ? "" : `<div class="cardtext"><section>${textLines(i.text)}</section></div>`;
const cardName = x => `<span class="grow1"><span class="cardname">${esc(x.name)}</span><span class="meta">${Number.isInteger(x.level) ? "Level "+x.level : "Level "+esc(x.level)} · initiative ${esc(x.initiative)}</span></span>`;
$("sheet").addEventListener("click", e => {
  const b = e.target.closest("[data-read]"), c = b && sheetChar(); if (!c) return;
  const key = b.dataset.read, list = b.closest("ul").id;
  if (!READING.delete(key)) READING.add(key);
  renderSkills(c, Char.sheet(c)); renderItems(c);
  const again = document.querySelector(`#${list} [data-read="${key}"]`); if (again) again.focus({preventScroll:true});
});
function renderSkills(c, s){
  const cls = findClass(c.cls), list = $("skillList");
  $("skillLeft").hidden = !cls;
  if (!cls || !(cls.cards||[]).length){
    list.innerHTML = `<li class="empty">${!CLASS_FILE ? S.keeper ? `Load the ${dataFile()} on the Data page to see this class's cards.` : "The tracker's owner hasn't loaded the class data yet." : c.cls ? `There are no cards for “${esc(c.cls)}”.` : "Choose this character's class to see its cards."}</li>`;
    $("skillLeft").hidden = $("skillStart").hidden = $("skillLater").hidden = true; return;
  }
  const k = Gear.skills(c, cls, s.level);
  $("skillLeft").textContent = k.left<0 ? `${k.chosen} chosen, ${-k.left} too many` : k.left ? `${k.left} left to choose` : s.level===1 ? "Choose from level 2" : "All chosen";
  $("skillLeft").className = "chip" + (k.left<0 ? " bad" : "");
  const focus = document.activeElement && document.activeElement.dataset.card;
  list.innerHTML = k.open.map(x=>`<li><label><input type="checkbox" data-card="${x.id}" ${k.owned.has(x.id)?"checked":""}>${cardName(x)}</label>${readButton(readKey("c",x.id),x)}${skillText(x)}</li>`).join("") || `<li class="empty">Each new level gives one more card. The ones to choose from appear here.</li>`;
  if (focus){ const el = list.querySelector(`[data-card="${focus}"]`); if (el) el.focus({preventScroll:true}); }
  for (const [box, cards] of [["skillStart", k.start], ["skillLater", k.later]]){ $(box).hidden = !cards.length; $(box+"List").innerHTML = cards.map(x=>`<li>${cardName(x)}${readButton(readKey("c",x.id),x)}${skillText(x)}</li>`).join(""); }
}
$("skillList").addEventListener("change", e => {
  const c = sheetChar(), cls = c && findClass(c.cls); if (!cls || !e.target.dataset.card) return;
  saveChar(c.id, {["cards."+cls.id]: Gear.setCard(c, cls, parseInt(e.target.dataset.card,10), e.target.checked)}).then(ok => { if (!ok) renderSheet(); });
});
$("itemSlots").innerHTML = [["","All"], ...Object.entries(Gear.SLOTS)].map(([k,v])=>`<button type="button" data-slot="${k}">${v}</button>`).join("");
function renderItems(c){
  const all = CLASS_FILE && CLASS_FILE.items || [], {rep, pros} = totals(), mine = Gear.itemsOf(c), byId = new Map(all.map(i=>[i.id,i]));
  const about = i => `<span class="num">${String(i.id).padStart(3,"0")}</span><span class="grow1"><div>${esc(i.name)}</div><div class="meta">${[Gear.SLOTS[i.slot]||i.slot, Gear.price(i, jotl() ? 0 : priceMod(rep))+" gold"].filter(Boolean).map(esc).join(" · ")}`;
  $("itemCount").textContent = mine.length || "";
  $("itemList").innerHTML = mine.sort((a,b)=>a-b).map(id=>{ const i = byId.get(id);
    return `<li>${i ? about(i)+"</div></span>" : `<span class="num">${id}</span><span class="grow1">Item ${id}</span>`}${i ? readButton(readKey("i",id),i) : ""}<button class="x w" data-itemrm="${id}">Remove</button>${i ? itemText(i) : ""}</li>`; }).join("") || `<li class="empty">No items yet.</li>`;
  $("itemAdd").hidden = !all.length;
  $("itemPick").textContent = S.itemPicking ? "Done adding" : "Add items"; $("itemPick").setAttribute("aria-expanded", String(S.itemPicking)); $("itemPicker").hidden = !S.itemPicking;
  if (!S.itemPicking) return;
  const q = $("itemSearch").value, slot = S.itemSlot, city = jotl() ? new Set(S.progList.filter(p=>p.done).map(p=>+p.id)) : levelOf(pros), sale = Gear.forSale(all, city).length;
  $("itemShop").textContent = !jotl() ? `The city sells ${sale} items at prosperity level ${city}.` : sale ? `The city sells ${sale} items now. Completing scenarios adds more.` : "The shop isn't open yet. Completing scenarios opens it.";
  document.querySelectorAll("#itemSlots button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.slot === slot)));
  const shelf = g => `<li class="shelf">${g.level ? jotl() ? `Since scenario ${g.level}` : `Prosperity level ${g.level}` : g.found ? "Found by the party" : "Not sold by the city"}</li>`;
  $("itemFound").innerHTML = Gear.shop(all, q, slot, city, S.chars).map(g => shelf(g) + g.items.map(i=>{ const used = Gear.inUse(i.id, S.chars), out = used>=i.count, has = mine.includes(i.id);
    return `<li>${about(i)} · ${out ? "all copies in use" : `${i.count-used} of ${i.count} left`}</div></span>${readButton(readKey("i",i.id),i)}${has ? `<span class="got">✓ Owned</span>` : `<button class="b w" data-itemadd="${i.id}" ${out?"disabled":""}>Add</button>`}${itemText(i)}</li>`; }).join("")).join("")
    || `<li class="empty">${q.trim() ? "Nothing the city sells matches. For an item you found, type its whole number or its full name." : "The city doesn't sell anything here yet."}</li>`;
}
$("itemPick").onclick = () => { S.itemPicking = !S.itemPicking; $("itemSearch").value = S.itemSlot = ""; const c = sheetChar(); if (c) renderItems(c); };
$("itemSearch").addEventListener("input", () => { const c = sheetChar(); if (c) renderItems(c); });
$("itemSlots").addEventListener("click", e => { const b = e.target.closest("[data-slot]"), c = b && sheetChar(); if (!c) return; S.itemSlot = b.dataset.slot; $("itemFound").parentElement.scrollTop = 0; renderItems(c); });
$("sheet").addEventListener("click", e => {
  const add = e.target.closest("[data-itemadd]"), rm = e.target.closest("[data-itemrm]"), c = (add||rm) && sheetChar(); if (!c) return;
  const id = parseInt(add ? add.dataset.itemadd : rm.dataset.itemrm, 10), rest = Gear.itemsOf(c).filter(x=>x!==id);
  saveChar(c.id, {items: add ? [...rest, id] : rest}).then(() => { // the button that was pressed is gone, so keyboard users continue from the same item
    const b = add && document.activeElement===document.body && $("itemFound").querySelector(`[data-read="i${id}"]`); if (b) b.focus({preventScroll:true});
  });
});
// ---------- personal quest ----------
const quests = () => CLASS_FILE && CLASS_FILE.quests || [];
// Gold, items and donations are read from what's already recorded. Everything else is counted by hand.
function goalState(c){
  const quest = Goals.goalOf(c, quests()); if (!quest) return null;
  const slots = {}, byId = new Map((CLASS_FILE.items||[]).map(i=>[i.id,i]));
  for (const id of Gear.itemsOf(c)){ const i = byId.get(id); if (i) slots[i.slot] = (slots[i.slot]||0)+1; }
  return { quest, ...Goals.progress(c, quest, { gold:Char.sheet(c).gold, donated:Math.max(0, donated(c.id)), slots }) };
}
const GOAL_FROM = { gold:"Counted from the gold above", slots:"Counted from the items above", donated:"Counts donations recorded for this character. Add older ones here." };
function renderGoal(c){
  $("sheetQuest").placeholder = quests().length ? "Notes on the quest" : "Name and progress";
  const g = goalState(c), pick = quests().length>0 && (!g || S.goalPicking), focus = document.activeElement && document.activeElement.dataset.goal;
  $("goalDone").hidden = !g || !g.done; $("goalCard").hidden = !g; $("goalPick").hidden = !pick; $("goalPickEnd").hidden = !g;
  if (g){
    const box = CLASS_FILE.classes.find(x=>x.id===g.quest.box && x.icon);
    $("goalCard").innerHTML = `<div class="spread"><span class="goalname">${esc(g.quest.name)}</span>${S.goalPicking ? "" : `<button class="x w" type="button" id="goalChange">Change</button>`}</div>
      <ul class="list">${g.rows.map((r,i)=>`<li><span class="grow1"><div>${esc(r.text)}</div><div class="meta">${r.done ? `<span class="got">✓ ${r.count} of ${r.count}</span>` : `${r.have} of ${r.count}`}${r.waits ? " · after the one above" : GOAL_FROM[r.from] ? " · "+GOAL_FROM[r.from] : ""}</div></span>${r.byHand ? `<span class="row w" style="flex-wrap:nowrap">
        <button class="b step" type="button" data-goal="${i}-" aria-label="${r.step} less: ${esc(r.text)}" ${r.mark<=0?"disabled":""}>−${r.step}</button><button class="b step" type="button" data-goal="${i}+" aria-label="${r.step} more: ${esc(r.text)}" ${r.done||r.waits?"disabled":""}>+${r.step}</button></span>` : ""}</li>`).join("")}</ul>
      ${box ? `<div class="goalreward meta"><span>Opens the box with this symbol</span><span class="badge" role="img" aria-label="Class symbol"><i class="ci-${box.id}"></i></span></div>` : g.quest.envelope ? `<div class="meta">Opens envelope ${g.quest.envelope}</div>` : ""}
      ${g.done && c.status!=="retired" ? `<p style="margin:0"><b>This quest is fulfilled.</b> ${esc(c.name||"The character")} retires on the next visit to Gloomhaven.</p>` : ""}`;
    if (focus){ const el = $("goalCard").querySelector(`[data-goal="${focus}"]`); if (el) el.focus({preventScroll:true}); }
  }
  if (!pick) return;
  $("goalSearch").placeholder = `Search by name or card number (${Goals.numbers(quests())})`;
  const q = $("goalSearch").value, found = Goals.findGoals(quests(), q);
  $("goalFound").innerHTML = found.map(x=>{ const other = S.chars.find(o=>o.id!==c.id && o.goal===x.id);
    return `<li><span class="num">${x.id}</span><span class="grow1"><div>${esc(x.name)}</div>${other ? `<div class="meta">${esc(other.name||"Unnamed")} ${other.status==="retired"?"had":"has"} this one</div>` : ""}</span><button class="b w" type="button" data-goalset="${x.id}">Choose</button></li>`; }).join("")
    || (q.trim() ? `<li class="empty">No quest matches. The cards are numbered ${Goals.numbers(quests())}. You can also type part of the name.</li>` : "");
}
$("goalSearch").addEventListener("input", () => { const c = sheetChar(); if (c) renderGoal(c); });
function pickGoal(on){ S.goalPicking = on; $("goalSearch").value = ""; const c = sheetChar(); if (c) renderGoal(c); if (on) $("goalSearch").focus(); }
$("goalKeep").onclick = () => pickGoal(false);
const setQuest = goal => { const c = sheetChar(); if (c){ pickGoal(false); saveChar(c.id, {goal}); } }; // the search is cleared at once, so it can't wipe what's typed next
$("goalNone").onclick = () => setQuest(null);
$("goalFound").addEventListener("click", e => { const b = e.target.closest("[data-goalset]"); if (b) setQuest(parseInt(b.dataset.goalset,10)); });
$("goalCard").addEventListener("click", e => {
  if (e.target.closest("#goalChange")){ pickGoal(true); return; }
  const b = e.target.closest("[data-goal]"), c = b && sheetChar(), quest = c && Goals.goalOf(c, quests()); if (!quest) return;
  // One field per quest, so a count never touches another quest's counts.
  saveChar(c.id, {["goalMarks."+quest.id]: Goals.setGoal(c, quest, parseInt(b.dataset.goal,10), b.dataset.goal.endsWith("+") ? 1 : -1)});
});
const amount = el => { const n = parseInt(el.value,10); if (n>0) return n; toast("Type an amount first."); el.focus(); return 0; };
function changeBy(el, sign, fields){
  const c = sheetChar(), n = c && amount(el); if (!n) return;
  el.value = ""; // cleared at once, so a double tap can't count twice
  saveChar(c.id, fields(c, sign*n)).then(ok => { if (!ok && !el.value) el.value = n; });
}
const xpFields = (c,n) => ({ xp: Char.changeXp(c,n) }), goldFields = (c,n) => ({ gold: Char.changeGold(c,n) });
$("xpForm").addEventListener("submit", e => { e.preventDefault(); changeBy($("xpBy"), 1, xpFields); });
$("xpLess").onclick = () => changeBy($("xpBy"), -1, xpFields);
$("goldForm").addEventListener("submit", e => { e.preventDefault(); changeBy($("goldBy"), 1, goldFields); });
$("goldLess").onclick = () => changeBy($("goldBy"), -1, goldFields);
$("levelUp").onclick = () => {
  const c = sheetChar(), up = c && Char.levelUp(c); if (!up) return;
  const now = Date.now();
  write(() => db.doc("characters/"+c.id).update({...up, levelReached:up.level, levelAt:now, levelBy:S.me, editedAt:now, editedBy:S.me})).then(ok => { if (ok) toast(`${c.name} is now level ${up.level}. Pick a new card and mark a perk.`, 6000); });
};
const step = (field, key, by, max) => () => { const c = sheetChar(); if (c) saveChar(c.id, {[field]: clamp(Char.sheet(c)[key]+by, 0, max)}); };
$("checkUp").onclick = step("checks","checks",1,Char.MAX_CHECKS); $("checkDown").onclick = step("checks","checks",-1,Char.MAX_CHECKS);
$("extraUp").onclick = step("extraPerks","extra",1,30); $("extraDown").onclick = step("extraPerks","extra",-1,30);

// ---------- home ----------
function dayName(ms){
  if (!ms) return "Date not recorded";
  const d = new Date(ms), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now)-day(d))/864e5);
  return ago===0 ? "Today" : ago===1 ? "Yesterday"
    : d.toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long", ...(d.getFullYear()===now.getFullYear() ? {} : {year:"numeric"})});
}
function renderHome(rep, pros){
  const loading = !ready();
  // reputation: the bar grows from the middle, left when negative
  $("homeRep").textContent = (rep>0?"+":"")+fmtN(rep);
  const m = priceMod(rep), bar = $("homeRepBar"), w = Math.abs(rep)/20*50;
  bar.className = rep<0 ? "neg" : "pos"; bar.style.width = w+"%"; bar.style.left = (rep<0 ? 50-w : 50)+"%";
  $("homeRepNote").textContent = m===0 ? "Shop prices unchanged" : `Items cost ${Math.abs(m)} gold ${m<0?"less":"more"}`;
  // prosperity: the bar shows the way to the next level
  const lvl = levelOf(pros), from = PROS[lvl-1], to = PROS[lvl];
  $("homePros").textContent = "Level "+lvl;
  $("homeProsBar").style.width = (lvl>=9 ? 100 : (pros-from)/(to-from)*100)+"%";
  $("homeProsNote").textContent = lvl>=9 ? "Maximum prosperity" : `${pros-from} of ${to-from} checks to level ${lvl+1}`;

  const done = S.progList.filter(p=>p.done), last = done.filter(p=>p.doneAt).sort((a,b)=>b.doneAt-a.doneAt)[0];
  const open = SCEN.filter(r=>S.res[r[0]].state==="available"), n = last && +last.id;
  $("homeScenario").innerHTML = (loading ? `<h3>Last completed scenario</h3><p class="sub" style="margin:0">Loading…</p>`
    : last ? `<h3>Last completed scenario</h3><div class="last"><span class="sn">${n}</span><span class="grow1"><div class="lastname">${esc(SC_BY[n] ? SC_BY[n][1] : "Scenario "+n)}</div>
        <div class="meta"><b>${esc(byline(last.by))}</b> · ${whenFull(last.doneAt)}</div></span></div>`
    : done.length ? `<h3>Scenarios</h3><div class="lastname">${done.length} completed</div>` // older records have no dates, so the last one isn't known
    : `<h3>Scenarios</h3><p class="sub" style="margin:0">No scenario completed yet.</p>`)
    + (!loading && open.length ? `<div class="next"><span class="sub">Ready to play</span>${open.slice(0,5).map(r=>`<a class="chip" href="#setup" data-su="${r[0]}">#${r[0]} ${esc(r[1])}</a>`).join("")}${open.length>5 ? `<a class="more" href="#scenarios">${open.length-5} more</a>` : ""}</div>` : "");

  let day = null;
  $("homeFeed").innerHTML = allUpdates().slice(0,12).map(u=>{
    const d = dayName(u.at), head = d===day ? "" : `<li class="grp">${d}</li>`; day = d;
    return head + updateRow(u, u.at ? new Date(u.at).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"}) : "");
  }).join("") || `<li class="empty">${loading ? "Loading…" : "Nothing yet. Completed scenarios, notes and more show up here as the party plays."}</li>`;
}

// ---------- Setup ----------
const icon=(n,sz)=>ICONS[n]?`<img src="data:image/webp;base64,${ICONS[n]}" alt="" width="${sz||40}" height="${sz||40}" style="object-fit:contain;flex:none">`:"";
let suN=null, suP=3; const suTick={};
try{ suP=parseInt(localStorage.getItem("gh-players"),10)||3; }catch(e){}
const nameOfScen=n=>{ const r=SCEN.find(x=>x[0]===n); return r?r[1]:""; };
function fillSuSelect(){
  const sel=$("suScen"); if(sel.options.length) return;
  sel.innerHTML=SCEN.map(r=>`<option value="${r[0]}">#${r[0]} ${esc(r[1])}${r[2] ? ` (${esc(r[2])})` : ""}</option>`).join("");
}
function renderSetup(){
  fillSuSelect();
  const av=SCEN.filter(r=>S.res[r[0]]&&S.res[r[0]].state==="available").map(r=>r[0]);
  $("suAvail").innerHTML = av.length ? "Available now: "+av.map(n=>`<button class="x" data-su="${n}">#${n}</button>`).join(" ") : "";
  if (suN===null && SCEN.length && ready()) suN = av.length?av[0]:SCEN[0][0];
  if (suN!==null) $("suScen").value=String(suN);
  document.querySelectorAll("#suPlayers button").forEach(b=>b.setAttribute("aria-pressed",String(parseInt(b.dataset.p,10)===suP)));
  const d=SETUP[suN]; const out=$("suOut");
  if(!d){ out.innerHTML=`<div class="panel"><p class="sub">No setup data for this scenario.</p></div>`; return; }
  const [maps,mons,bosses,extra,items,doors,coins]=d; const k=(suP-2)*2;
  const key=(g,t)=>suN+"|"+suP+"|"+g+"|"+t;
  const row=(g,label,count,ic)=>{ const kk=key(g,label); return `<li class="note"><label class="row" style="flex:1;flex-wrap:nowrap;gap:10px"><input type="checkbox" data-suk="${esc(kk)}" ${suTick[kk]?"checked":""} style="min-height:0">${icon(ic||label,44)}<span class="grow1">${label}</span><b>${count}</b></label></li>`; };
  let h=`<div class="panel"><h3>#${suN} ${esc(nameOfScen(suN))} · ${suP} players</h3>`;
  if(maps.length) h+=`<div class="meta">Map tiles: ${maps.map(esc).join(", ")}</div>`;
  h+=`</div>`;
  const used=mons.map(([n,c])=>[n,c[k],c[k+1]]).filter(m=>m[1]+m[2]>0), unused=mons.filter(([n,c])=>c[k]+c[k+1]===0).map(m=>m[0]);
  if(used.length||bosses.length||extra.length||unused.length){
    h+=`<div class="panel"><div class="spread"><h3>Monsters</h3><span class="sub">${used.reduce((a,m)=>a+m[1]+m[2],0)} standees</span></div><ul class="list">`;
    for(const [n,nr,el] of used){ const parts=[]; if(nr) parts.push(`${nr} normal`); if(el) parts.push(`<span class="chip">${el} elite</span>`); h+=row("m",esc(n),parts.join(" "));}
    for(const b of bosses) h+=row("b",esc(b)+" (boss)","1",b);
    h+=`</ul>`;
    if(unused.length) h+=`<p class="sub">Not used at ${suP} players: ${unused.map(esc).join(", ")}.</p>`;
    if(extra.length) h+=`<p class="sub">Also listed in the book with no hex on the map (summoned or spawned): ${extra.map(n=>icon(n,24)+" "+esc(n)).join(", ")}.</p>`;
    h+=`</div>`;
  }
  if(items.length||Object.keys(doors).length||coins){
    h+=`<div class="panel"><h3>Overlays and tokens</h3><ul class="list">`;
    for(const [n,c] of items) h+=row("i",esc(n),"×"+c);
    for(const [n,c] of Object.entries(doors)) h+=row("d",esc(n),"×"+c);
    if(coins) h+=row("c","Coin tokens","×"+coins,"Coin tokens");
    h+=`</ul></div>`;
  }
  out.innerHTML=h;
}
$("suScen").addEventListener("change",e=>{ suN=parseInt(e.target.value,10); renderSetup(); });
$("suPlayers").addEventListener("click",e=>{ const b=e.target.closest("button[data-p]"); if(!b) return; suP=parseInt(b.dataset.p,10); try{localStorage.setItem("gh-players",String(suP));}catch(x){} renderSetup(); });
document.addEventListener("click",e=>{ const b=e.target.closest("[data-su]"); if(b){ suN=parseInt(b.dataset.su,10); renderSetup(); } });
document.addEventListener("change",e=>{ const c=e.target.closest("input[data-suk]"); if(c) suTick[c.dataset.suk]=c.checked; });

// ---------- Town Records book ----------
// Each entry: printed pages, what lets you start reading it (from the previous STOP line), what it unlocks.
const trRead = i => S.tr.some(d => d.id === "e"+(i+1) && d.read);
const scenName = n => { const r = SCEN.find(x => x[0] === n); return r ? `Scenario ${n}, ${r[1]}${r[2] ? ` (${r[2]})` : ""}` : `Scenario ${n}`; };
function trNeed(req, pros){
  const lvl = levelOf(pros);
  if (req.ret) return {ok: S.ret.length >= req.ret, text: "Record your first retired character"};
  if (req.pros) return {ok: lvl >= req.pros, text: `Gloomhaven must reach prosperity level ${req.pros} (now ${lvl})`};
  if (req.scen) return {ok: !!(S.res[req.scen] && S.res[req.scen].done), text: `Complete ${scenName(req.scen)}`};
  return {ok:true, text:""};
}
function renderTR(pros){
  const n = TR.filter((_,i)=>trRead(i)).length;
  $("trCount").textContent = `${n} of ${TR.length} read`;
  let html = "", shownNext = false;
  TR.forEach((e,i) => {
    const read = trRead(i), prevRead = i===0 || trRead(i-1);
    const title = `Entry ${i+1} · pp. ${e.pages}`;
    if (read){
      const gives = (e.gives||[]).map(g => g.scen ? `Unlocked ${esc(scenName(g.scen))}` : esc(g.text)).join(" · ");
      html += `<li class="note"><span class="grow1"><h4>${title} <span class="chip good">Read</span></h4>${gives?`<div class="meta">${gives}</div>`:""}</span>
        <span class="row" style="flex-wrap:nowrap"><button class="x w ${S.confirm==="trun"+i?"armed":""}" data-trun="${i}">${S.confirm==="trun"+i?"Confirm":"Unmark"}</button></span></li>`;
    } else if (prevRead && !shownNext){
      shownNext = true;
      const need = trNeed(e.req, pros);
      html += need.ok
        ? `<li class="note"><span class="grow1"><h4>${title} <span class="chip good">Ready</span></h4><div class="meta">Open the book to these pages. Stop where the yellow line says to.</div></span>
           <span class="row" style="flex-wrap:nowrap"><button class="b primary w" data-tr="${i}">Mark as read</button></span></li>`
        : `<li class="note"><span class="grow1"><h4>${title} <span class="chip">Locked</span></h4><div class="meta">${esc(need.text)}</div></span></li>`;
    } else {
      html += `<li class="note" style="opacity:.55"><span class="grow1"><h4>${title}</h4><div class="meta">Later</div></span></li>`;
    }
  });
  $("trList").innerHTML = html;
}
async function markTR(i, on){
  const e = TR[i], id = "e"+(i+1);
  if (on){
    const ok = await write(() => db.doc("townrecords/"+id).set({read:true, by:S.me, at:Date.now()}));
    if (!ok) return;
    const got = [];
    for (const g of (e.gives||[])){
      if (g.scen){ await setUnlocked(g.scen, true); got.push(scenName(g.scen)+" unlocked"); }
      else got.push(g.text);
    }
    toast(got.length ? "Marked read. " + got.join(". ") + "." : "Marked read.", 7000);
  } else {
    const ok = await write(() => db.doc("townrecords/"+id).delete());
    if (!ok) return;
    for (const g of (e.gives||[])) if (g.scen) await setUnlocked(g.scen, false);
  }
}


// ---------- scenario book picker ----------
const keyOf=(k,n)=>k+"|"+String(n).toLowerCase().replace(/[\u2019']/g,"'").trim();
const slug=n=>String(n).toLowerCase().replace(/[\u2019']/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
const scenTxt=a=>a.map(n=>n===0?"campaign start":"#"+n).join(", ");
function renderBook(){
  const have=new Set(S.ach.map(a=>keyOf(a.kind==="global"?"global":"party",a.name)));
  const q=$("bookSearch").value.trim().toLowerCase().replace(/[\u2019]/g,"'"), f=$("bookFilter").value;
  const earnedN=BOOK.filter(b=>have.has(keyOf(b[1],b[0]))).length;
  $("bookCount").textContent=`${earnedN} of ${BOOK.length} earned`;
  let html="";
  for (const kind of ["party","global"]){
    if (f==="party" && kind!=="party") continue;
    if (f==="global" && kind!=="global") continue;
    let rows="";
    BOOK.forEach((b,i)=>{
      if (b[1]!==kind) return;
      const got=have.has(keyOf(b[1],b[0]));
      if (f==="todo" && got) return;
      if (q && !b[0].toLowerCase().replace(/[\u2019]/g,"'").includes(q)) return;
      let meta = b[4] ? "Only named in scenario requirements" : "Awarded in "+scenTxt(b[2]);
      if (b[3].length) meta += " \u00b7 lost in "+scenTxt(b[3]);
      rows += `<li><span class="grow1"><div>${esc(b[0])}</div><div class="meta">${esc(meta)}</div></span>`
        + (got ? `<span class="got">\u2713 Earned</span>` : `<button class="b w" data-book="${i}">Add</button>`) + `</li>`;
    });
    if (rows) html += `<li class="grp">${kind==="party"?"Party achievements":"Global achievements"}</li>`+rows;
  }
  $("bookList").innerHTML = html || `<li class="empty">${f==="todo"&&!q?"Every achievement in the list is earned.":"No achievements match."}</li>`;
}
$("bookSearch").addEventListener("input",renderBook);
$("bookFilter").addEventListener("change",renderBook);
function addBook(i){
  const b=BOOK[i]; if(!b) return;
  write(()=>db.doc("achievements/"+b[1]+"-"+slug(b[0])).set({name:b[0],kind:b[1],src:"book",by:S.me,at:Date.now()}));
}


// ---------- scenario progress ----------
// ---- scenario rules (built from the scenario book's "New Location" boxes and Requirements lines) ----
// UNLOCKS[s] = scenarios opened by completing s. Scenario CHOOSER opens only the one the party chooses.
// REQS[n] = requirements for the campaign scenarios (1 to LAST_CAMPAIGN). Others are unlocked by hand.
const normName = s => String(s).toLowerCase().replace(/[’]/g, "'").trim();
const achKey = (kind, name) => kind + "|" + normName(name);

// BOOK = [name, kind, awardedIn[], lostIn[], onlyReferenced]
function buildAwards(BOOK){
  const AW = {}, LOST = {};
  for (const b of BOOK){
    const k = achKey(b[1], b[0]);
    for (const s of b[2]) if (s > 0) (AW[s] = AW[s] || []).push(k);
    for (const s of b[3]) if (s > 0) (LOST[s] = LOST[s] || []).push(k);
  }
  return {AW, LOST};
}

// prog: {n: {done, choice, unlocked}}; manual: Map(achKey -> count) from the Achievements tab
function evaluate(prog, manual, AW, LOST){
  const done = n => !!(prog[n] && prog[n].done);
  const out = {};
  for (const row of SCEN){
    const n = row[0], type = row[3];
    const chained = !!SRC[n] && n > LAST_CAMPAIGN;
    let unlocked;
    if (n === 1) unlocked = true;
    else if (SRC[n]) unlocked = SRC[n].some(s => done(s) && (s !== CHOOSER || (prog[CHOOSER] && prog[CHOOSER].choice === n)));
    else unlocked = false;
    if (n > LAST_CAMPAIGN && !chained) unlocked = !!(prog[n] && prog[n].unlocked);
    // achievements as seen by this scenario: everything earned elsewhere (its own awards don't block it)
    const counts = new Map(manual);
    const lost = new Set();
    for (const s of Object.keys(prog)){
      const sn = +s; if (!done(sn) || sn === n) continue;
      for (const k of (AW[sn] || [])) counts.set(k, (counts.get(k) || 0) + 1);
      for (const k of (LOST[sn] || [])) lost.add(k);
    }
    for (const k of lost) counts.delete(k);
    let unmet = null;
    for (const c of (REQS[n] || [])){
      const have = c.names.map(([kind, nm]) => counts.get(achKey(kind, nm)) || 0);
      const ok = c.want ? (c.mode === "all" ? have.every(h => h >= c.min) : have.some(h => h >= c.min)) : have.every(h => h === 0);
      if (!ok){ unmet = {c, have}; break; }
    }
    const instead = done(n) ? undefined : (BLOCKED_BY[n] || []).find(done); // playing one of two scenarios closes the other
    const avail = unlocked && !unmet && !instead;
    out[n] = {unlocked, unmet, instead, avail, done: done(n), state: done(n) ? "completed" : avail ? "available" : unlocked ? "blocked" : "locked"};
  }
  return out;
}

const MANUAL = n => n > LAST_CAMPAIGN && !SRC[n];
function evalProg(prog){
  const manual = new Map();
  for (const a of S.ach){ const k = achKey(a.kind === "global" ? "global" : "party", a.name); manual.set(k, (manual.get(k) || 0) + 1); }
  return evaluate(prog, manual, SC_AW, SC_LOST);
}
function computeScen(){
  const prog = {}; for (const d of S.progList) prog[+d.id] = d;
  S.prog = prog; S.res = evalProg(prog);
}
const achNames = keys => keys.map(k => ACH_NAME.get(k) || k);
function unmetText(u){
  const c = u.c, nm = c.names.map(x => ACH_NAME.get(achKey(x[0], x[1])) || x[1]);
  if (c.want) return "Needs " + nm.join(c.mode === "any" ? " or " : " and ") + (c.min > 1 ? ` ×${c.min} (${Math.max(...u.have)} so far)` : "");
  return "Can't be played: " + nm.filter((_, i) => u.have[i] > 0).join(" and ") + " already earned";
}
const cleanReq = t => t.replace(/ INCOMPLETE/g, " not yet earned").replace(/ COMPLETE/g, "").replace(/\((Party|Global)\)/g, m => m.toLowerCase());
function scRow(n, compact){
  const r = SC_BY[n], st = S.res[n], pg = S.prog[n] || {};
  const label = {completed:"Completed", available:"Available", blocked:"Blocked", locked:"Locked"}[st.state];
  const cls = {completed:"good", available:"", blocked:"bad", locked:"mute"}[st.state];
  let why = "";
  if (st.state === "completed") why = [pg.doneAt ? when(pg.doneAt) : "", pg.by ? who(pg.by) : ""].filter(Boolean).join(" · ");
  else if (st.state === "blocked") why = st.instead ? `Closed when #${st.instead} was completed` : unmetText(st.unmet);
  else if (st.state === "locked") why = SRC[n] ? "Opens after " + SRC[n].map(s => s === CHOOSER ? `#${s} (if chosen)` : "#" + s).join(" or ") : "Switch on Unlocked when the game opens it";
  else if (n === 1) why = "Start of the campaign";
  else if (SRC[n]) why = "Opened by " + SRC[n].filter(s => S.res[s] && S.res[s].done).map(s => "#" + s).join(", ");
  else why = "Unlocked by hand";
  let extra = "";
  if (n === CHOOSER && st.done){
    extra = `<select class="choice w" data-choice="${n}" aria-label="Scenario unlocked by ${n}"><option value="">Which one did you unlock?</option>`
      + UNLOCKS[n].map(t => `<option value="${t}" ${pg.choice === t ? "selected" : ""}>#${t} ${esc(SC_BY[t][1])}</option>`).join("") + `</select>`;
    if (!pg.choice) why = "Choose what it unlocked";
  }
  if (!compact){
    const aw = achNames(SC_AW[n] || []), lo = achNames(SC_LOST[n] || []);
    const bits = [];
    if (aw.length) bits.push("Awards " + aw.join(", "));
    if (lo.length) bits.push("Loses " + lo.join(", "));
    if (n > LAST_CAMPAIGN && SC_BY[n][4]) bits.push("Needs " + cleanReq(SC_BY[n][4]));
    if (bits.length) extra += `<div class="awards">${esc(bits.join(" · "))}</div>`;
  }
  let act = st.done
    ? `<button class="x w ${S.confirm === "undo" + n ? "armed" : ""}" data-undo="${n}">${S.confirm === "undo" + n ? "Confirm" : "Undo"}</button>`
    : `<button class="b w${st.state === "available" ? " primary" : ""}" data-done="${n}">Complete</button>`;
  if (MANUAL(n)) act += `<label class="tog w"><input type="checkbox" data-unlock="${n}" ${pg.unlocked ? "checked" : ""}> Unlocked</label>`;
  return `<li class="scn ${st.state}"><span class="sn">${n}</span><span class="grow1">
    <div class="nm">${esc(r[1])}</div>
    <div class="meta">${[r[2], r[3]].filter(Boolean).map(esc).join(" · ")}</div>
    <div class="meta"><span class="pill ${cls}">${label}</span>${esc(why)}</div>${extra}</span><span class="act">${act}</span></li>`;
}
function renderScen(){
  const nums = SCEN.map(r => r[0]);
  const doneN = nums.filter(n => S.res[n].done).length;
  $("scenSummary").textContent = `${doneN} of ${nums.length} completed`;
  const now = nums.filter(n => S.res[n].state === "available");
  $("scenNow").innerHTML = now.length ? now.map(n => scRow(n, true)).join("")
    : `<li class="empty">Nothing is open right now. Complete a scenario to open the next ones, or switch on Unlocked for a side scenario.</li>`;
  const q = $("scenSearch").value.trim().toLowerCase().replace(/’/g, "'"), ty = $("scenType").value;
  const isNum = /^#?\d+$/.test(q);
  const shown = nums.filter(n => {
    const r = SC_BY[n], st = S.res[n].state;
    if (S.sf !== "all" && st !== S.sf) return false;
    if (ty !== "all" && r[3] !== ty) return false;
    if (q && (isNum ? String(n) !== q.replace("#", "") : !(r[1].toLowerCase().includes(q) || r[2].toLowerCase() === q))) return false;
    return true;
  });
  $("scenCount").textContent = `${shown.length} of ${nums.length}`;
  $("scenList").innerHTML = shown.length ? shown.map(n => scRow(n, false)).join("") : `<li class="empty">No scenarios match.</li>`;
  document.querySelectorAll("#scenFilter button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sf === S.sf)));
}
function setProg(n, patch){
  const { id, ...cur } = S.prog[n] || {};
  return write(() => db.doc("progress/" + n).set({ ...cur, ...patch }));
}
const setUnlocked = (n, on) => setProg(n, on ? { unlocked: true, unlockedAt: Date.now(), unlockedBy: S.me } : { unlocked: false, unlockedAt: null, unlockedBy: null });
function completeScenario(n, on){
  const before = S.res;
  const { id, ...cur } = S.prog[n] || {};
  const next = { ...S.prog, [n]: { ...cur, done: on } };
  const after = evalProg(next);
  setProg(n, on ? { done: true, doneAt: Date.now(), by: S.me } : { done: false, choice: null }).then(ok => {
    if (!ok) return;
    if (!on){ toast(`Scenario ${n} marked not completed.`); return; }
    const opened = Object.keys(after).filter(k => after[k].state === "available" && before[k].state !== "available" && +k !== n);
    const closed = Object.keys(after).filter(k => after[k].state === "blocked" && before[k].state === "available");
    let msg = `Scenario ${n} completed.`;
    if (opened.length) msg += " Now available: " + opened.map(k => "#" + k).join(", ") + ".";
    else msg += " No new scenarios opened.";
    if (closed.length) msg += " No longer available: " + closed.map(k => "#" + k).join(", ") + ".";
    if (n === CHOOSER) msg += " Pick which scenario it unlocked.";
    toast(msg, 7000);
  });
}
$("scenSearch").addEventListener("input", renderScen);
$("scenType").addEventListener("change", renderScen);

// ---------- pages ----------
// Each page has its own address (#scenarios), so links and the back button work.
const PAGES = [...document.querySelectorAll("#pages a")].map(a => a.hash.slice(1));
const wide = matchMedia("(min-width: 900px)"); // same width as in style.css
function showPage(name){
  document.querySelectorAll("#pages a, #bottomBar a").forEach(a => a.hash === "#"+(name==="character" ? "party" : name) ? a.setAttribute("aria-current","page") : a.removeAttribute("aria-current"));
  document.querySelectorAll("section").forEach(s => s.hidden = s.id !== "tab-"+name);
}
const MOVED = { notes: "party" }; // pages that used to exist
const realPage = p => PAGES.includes(p = MOVED[p] || p) && !(jotl() && NOT_IN_JOTL.pages.includes(p)) ? p : null;
const charHash = () => (location.hash.match(/^#character\/([A-Za-z0-9_.-]+)$/) || [])[1] || null; // #character/id
const hashPage = () => charHash() ? "character" : realPage(location.hash.slice(1));
addEventListener("hashchange", () => { const p = hashPage(); if (!p) return; showPage(p); renderSheet(); closeDrawer(); scrollTo(0,0); });
{ const page = hashPage() || PAGES[0]; // Home, unless the link names a page
  if (page!=="character") history.replaceState(null, "", "#"+page);
  showPage(page); }

// On a phone the sidebar is a drawer. While it's open the rest of the page can't be reached.
function setDrawer(open){
  const modal = open && !wide.matches;
  $("sidebar").classList.toggle("open", modal);
  $("scrim").hidden = !modal; $("main").inert = $("bottomBar").inert = modal;
  $("menuButton").setAttribute("aria-expanded", String(modal));
  document.body.classList.toggle("locked", modal);
  if (!modal) setAccountMenu(false);
}
function closeDrawer(){
  if (!$("sidebar").classList.contains("open")) return;
  setDrawer(false); $("menuButton").focus();
}
$("menuButton").onclick = () => { setDrawer(true); $("drawerClose").focus(); };
$("drawerClose").onclick = $("scrim").onclick = closeDrawer;
$("pages").addEventListener("click", e => { if (e.target.closest("a")) closeDrawer(); });
wide.addEventListener("change", () => setDrawer(false));

function setAccountMenu(open){ $("accountMenu").hidden = !open; $("accountButton").setAttribute("aria-expanded", String(open)); }
$("accountButton").onclick = () => setAccountMenu($("accountMenu").hidden);
document.addEventListener("click", e => { if (!e.target.closest("#account")) setAccountMenu(false); });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("switchMenu").hidden){ setSwitch(false); $("switchButton").focus(); }
  else if (!$("accountMenu").hidden){ setAccountMenu(false); $("accountButton").focus(); } else closeDrawer();
});
function showAccount(user){
  const email = (user.email||"").toLowerCase(), name = user.displayName || email;
  $("accountName").textContent = name; $("accountEmail").textContent = email;
  $("accountInitial").textContent = (Array.from(name)[0] || "?").toUpperCase();
  const img = $("accountPhoto"); img.hidden = true;
  img.onload = () => { img.hidden = false; }; // the initial shows until then, or if there's no photo
  if (user.photoURL) img.src = user.photoURL; else img.removeAttribute("src");
}

// ---------- actions ----------
function addLedger(track, delta, reasonEl){
  const reason = reasonEl ? reasonEl.value.trim() : "";
  write(()=>db.collection("ledger").add({track, delta, reason, by:S.me, at:Date.now()})).then(ok=>{ if(ok && reasonEl) reasonEl.value=""; });
}
$("repUp").onclick = ()=>addLedger("rep",1,$("repReason"));
$("repDown").onclick = ()=>addLedger("rep",-1,$("repReason"));
$("prosUp").onclick = ()=>addLedger("pros",1,$("prosReason"));
$("prosDown").onclick = ()=>addLedger("pros",-1,$("prosReason"));
// Sanctuary donations. A donation can name the character it came from; the gold is then taken from that character too.
// {track:"gold", delta, charId, charName, charGold: what was added to the character's gold}. Older donations have no character.
const OTHER = "other";
let donating = false;
const donated = id => S.ledger.filter(e=>e.track==="gold" && (e.charId||OTHER)===id).reduce((n,e)=>n+(Number(e.delta)||0), 0);
function renderDonor(gold){
  const chars = S.chars.filter(c=>c.status==="active").sort((a,b)=>String(a.name).localeCompare(String(b.name))), sel = $("donor");
  const opts = `<option value="">Who donated?</option>` + chars.map(c=>`<option value="${esc(c.id)}">${esc(c.name||"Unnamed")}</option>`).join("") + `<option value="${OTHER}">Someone not listed</option>`;
  if (sel.dataset.opts !== opts){
    const mine = chars.filter(c=>c.uid===S.me), keep = sel.dataset.opts ? sel.value : mine.length===1 ? mine[0].id : "";
    sel.dataset.opts = opts; sel.innerHTML = opts; sel.value = keep===OTHER || chars.some(c=>c.id===keep) ? keep : "";
  }
  $("donorRow").hidden = !chars.length;
  const c = chars.find(x=>x.id===sel.value), who = chars.length ? sel.value : OTHER;
  $("donorGold").textContent = !c ? "" : c.gold===undefined ? "No gold recorded" : `Has ${Char.sheet(c).gold} gold`;
  $("goldUp").disabled = donating; $("goldDown").disabled = donating || gold<=0 || (!!who && donated(who)<=0);
}
$("donor").addEventListener("change", () => renderDonor(totals().gold));
function donate(sign){
  const id = $("donorRow").hidden ? OTHER : $("donor").value, c = S.chars.find(x=>x.id===id);
  if (!id){ toast("Choose who donated first."); $("donor").focus(); return; }
  if (donating) return;
  const gold = c && c.gold!==undefined ? Char.sheet(c).gold : null; // null: this character's gold isn't tracked, so it's left alone
  if (sign>0 && gold!==null && gold<10){ toast(`${c.name} only has ${gold} gold.`); return; }
  const entry = {track:"gold", delta:sign*10, reason:"", by:S.me, at:Date.now(), ...(c && {charId:c.id, charName:c.name||"Unnamed"}), ...(gold!==null && {charGold:-sign*10})};
  const ops = [["ledger/"+db.newId("ledger"), entry]];
  if (gold!==null) ops.push(["characters/"+c.id, {gold:db.increment(-sign*10)}, true]);
  donating = true; renderDonor(totals().gold);
  write(()=>db.commit(ops)).then(ok => { donating = false; render();
    if (ok && c) toast(sign>0 ? gold===null ? `${c.name} donated 10 gold. Their own gold isn't recorded, so it wasn't changed.` : `${c.name} donated 10 gold and has ${gold-10} left.` : gold===null ? "Donation undone." : `Donation undone. ${c.name} got 10 gold back.`); });
}
$("goldUp").onclick = ()=>donate(1);
$("goldDown").onclick = ()=>donate(-1);
// Undo in the log: a donation's gold goes back to the character, unless the character has been deleted.
function removeRecord(path){
  if (path.startsWith("members/")){ // a removed player may still have the link, so it stops working too
    const links = S.invites.map(i=>["invites/"+i.id, null]);
    write(()=>db.commit([[path, null], ...links])).then(ok => { if (ok) toast(links.length ? "Removed. The invite link was turned off too, so it can't be used to come back." : "Removed.", 6000); });
    return;
  }
  const e = path.startsWith("ledger/") && S.ledger.find(x=>"ledger/"+x.id===path), c = e && e.charGold && S.chars.find(x=>x.id===e.charId);
  if (!c){ write(()=>db.doc(path).delete()); return; }
  write(()=>db.commit([[path, null], ["characters/"+c.id, {gold:db.increment(-e.charGold)}, true]])).then(ok => { if (ok) toast(e.charGold<0 ? `Undone. ${c.name} got ${-e.charGold} gold back.` : `Undone. ${e.charGold} gold was taken from ${c.name}.`); });
}
$("logMore").onclick = ()=>{ S.showAllLog=!S.showAllLog; render(); };

function saveName(){
  const v=$("partyName").value.trim();
  if (!db || v === ((S.info&&S.info.name)||"")) return;
  write(()=>db.doc("party/info").set({...(S.info||{}), name:v, by:S.me, at:Date.now()}));
}
$("partyName").addEventListener("change", saveName);
$("partyName").addEventListener("keydown", e=>{ if(e.key==="Enter") e.target.blur(); });

$("achForm").addEventListener("submit", e=>{
  e.preventDefault(); const name=$("achName").value.trim(); if(!name) return;
  write(()=>db.collection("achievements").add({name, kind:$("achKind").value, by:S.me, at:Date.now()})).then(ok=>{ if(ok) $("achName").value=""; });
});
function resetNoteForm(){ S.editing=null; $("noteTitle").value=""; $("noteBody").value=""; $("notePin").checked=false; $("noteFormTitle").textContent="New note"; $("noteSave").textContent="Save note"; $("noteCancel").hidden=true; $("noteBox").open=false; }
$("noteCancel").onclick = resetNoteForm;
$("noteForm").addEventListener("submit", e=>{
  e.preventDefault();
  const title=$("noteTitle").value.trim(), body=$("noteBody").value.trim(), pinned=$("notePin").checked;
  if(!title && !body) { toast("Write a title or some text first."); return; }
  if (S.editing){ const id=S.editing;
    write(()=>db.doc("notes/"+id).update({title, body, pinned, editedAt:Date.now(), editedBy:S.me})).then(ok=>{ if(ok) resetNoteForm(); });
  } else {
    write(()=>db.collection("notes").add({title, body, pinned, by:S.me, at:Date.now()})).then(ok=>{ if(ok) resetNoteForm(); });
  }
});

function resetRetForm(){ S.retEditing=S.retChar=null; $("retProsRow").hidden=false; $("retPros").checked=true; ["retName","retPlayer","retLevel","retPerks","retQuest","retNotes"].forEach(i=>$(i).value=""); $("retClass").value=""; $("retDone").checked=false; $("retFormTitle").textContent="Record a retirement"; $("retSave").textContent="Save to town records"; $("retCancel").hidden=true; }
$("retCancel").onclick = resetRetForm;
$("retForm").addEventListener("submit", e=>{
  e.preventDefault();
  const name=$("retName").value.trim();
  if(!name){ toast("Give the character a name first."); return; }
  const lv=parseInt($("retLevel").value,10);
  const pk=parseInt($("retPerks").value,10);
  const data={ name, cls:$("retClass").value, player:$("retPlayer").value.trim(), level:Number.isFinite(lv)?clamp(lv,1,9):null, perks:Number.isFinite(pk)?clamp(pk,0,30):null, quest:$("retQuest").value.trim(), notes:$("retNotes").value.trim(), done:$("retDone").checked };
  if (S.retEditing){ const id=S.retEditing;
    write(()=>db.doc("retirements/"+id).update({...data, editedAt:Date.now(), editedBy:S.me})).then(ok=>{ if(ok) resetRetForm(); });
  } else {
    const addPros = $("retPros").checked, charId = S.retChar;
    write(()=>db.collection("retirements").add({...data, by:S.me, at:Date.now()})).then(async ok=>{
      if(!ok) return;
      if (charId) await write(()=>db.doc("characters/"+charId).update({status:"retired"}));
      if (addPros) { await write(()=>db.collection("ledger").add({track:"pros", delta:1, reason:"Retirement: "+name, by:S.me, at:Date.now()})); toast("Saved. Prosperity +1."); }
      resetRetForm();
    });
  }
});

document.addEventListener("click", e=>{
  const trb = e.target.closest("[data-tr]");
  if (trb){ markTR(parseInt(trb.dataset.tr,10), true); return; }
  const tru = e.target.closest("[data-trun]");
  if (tru){ const i=parseInt(tru.dataset.trun,10), key="trun"+i;
    if (S.confirm===key){ S.confirm=null; markTR(i,false); } else { S.confirm=key; render(); }
    return; }
  const re = e.target.closest("[data-redit]");
  if (re){ const r=S.ret.find(x=>x.id===re.dataset.redit); if(!r) return;
    $("retProsRow").hidden=true; $("retPerks").value=(r.perks||r.perks===0)?r.perks:"";
    S.retChar=null; S.retEditing=r.id; $("retName").value=r.name||""; $("retClass").value=r.cls||""; $("retPlayer").value=r.player||""; $("retLevel").value=r.level||""; $("retQuest").value=r.quest||""; $("retNotes").value=r.notes||""; $("retDone").checked=!!r.done;
    $("retFormTitle").textContent="Edit retirement"; $("retSave").textContent="Save changes"; $("retCancel").hidden=false;
    $("retForm").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth", block:"start"}); return; }
  const bk = e.target.closest("[data-book]");
  if (bk){ addBook(parseInt(bk.dataset.book,10)); return; }
  const sf = e.target.closest("[data-sf]");
  if (sf){ S.sf = sf.dataset.sf; renderScen(); return; }
  const dn = e.target.closest("[data-done]");
  if (dn){ completeScenario(parseInt(dn.dataset.done,10), true); return; }
  const un = e.target.closest("[data-undo]");
  if (un){ const n = parseInt(un.dataset.undo,10), key = "undo"+n;
    if (S.confirm === key){ S.confirm = null; completeScenario(n, false); } else { S.confirm = key; render(); }
    return; }
  const rm = e.target.closest("[data-rm]");
  if (rm){ const key=rm.dataset.rm;
    if (S.confirm===key){ S.confirm=null; removeRecord(key); }
    else { S.confirm=key; render(); }
    return;
  }
  const ed = e.target.closest("[data-edit]");
  if (ed){ const n=S.notes.find(x=>x.id===ed.dataset.edit); if(!n) return;
    S.editing=n.id; $("noteTitle").value=n.title||""; $("noteBody").value=n.body||""; $("notePin").checked=!!n.pinned;
    $("noteFormTitle").textContent="Edit note"; $("noteSave").textContent="Save changes"; $("noteCancel").hidden=false; $("noteBox").open=true;
    $("noteBox").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth", block:"start"}); return;
  }
  if (S.confirm){ S.confirm=null; render(); }
});
document.addEventListener("change", e=>{
  const ch = e.target.closest("select[data-choice]");
  if (ch){ const v = parseInt(ch.value,10); setProg(CHOOSER, Number.isFinite(v) ? { choice: v, choiceAt: Date.now(), choiceBy: S.me } : { choice: null, choiceAt: null, choiceBy: null }); return; }
  const ul = e.target.closest("input[data-unlock]");
  if (ul){ setUnlocked(parseInt(ul.dataset.unlock,10), ul.checked); return; }
});

// ---------- players and book data (owner only) ----------
function renderOwner(){
  const missing = S.book === null;
  $("bookMissing").hidden = !missing;
  if (jotl()) $("bookMissing").textContent = S.keeper ? "The Jaws of the Lion file isn't loaded yet, so classes, scenarios and items are empty. Load it on the Data page." : "The Jaws of the Lion file isn't loaded yet, so classes, scenarios and items are empty. The tracker's owner can load it.";
  else $("bookMissing").textContent = S.keeper
    ? "The book data isn't loaded yet, so scenarios, setup and Town Records are empty. Load the file on the Data page."
    : "The book data isn't loaded yet, so scenarios, setup and Town Records are empty. The tracker's owner can load it.";
  $("ownerPanel").hidden = $("bkRestore").hidden = !S.owner; $("bookPanel").hidden = !S.keeper;
  $("bookState").textContent = missing ? "Not loaded yet. Choose the book data file."
    : S.book ? `Loaded: ${SCEN.length} scenarios, ${Object.keys(ICONS).length} pictures. Choose a file to replace it.` : "Checking…";
  const unmatched = CLASS_FILE ? CLASSES.filter(n=>!findClass(n)) : [];
  $("classState").textContent = !CLASS_FILE ? "Not loaded yet. It adds class icons, perks, skills, items and personal quests."
    : `Loaded: ${CLASS_FILE.classes.length} classes.${unmatched.length ? ` No match for these names in the book data: ${unmatched.join(", ")}.` : ""} Choose a file to replace it.`;
  $("jotlState").textContent = !jotl() ? "For Jaws of the Lion parties. Choose the file to load or replace it." : S.book ? `Loaded: ${SCEN.length} scenarios, ${CLASS_FILE.classes.length} classes, ${CLASS_FILE.items.length} items. Choose a file to replace it.` : missing ? "Not loaded yet. It holds the classes, scenarios and items." : "Checking…";
  if (!S.owner) return;
  $("memberList").innerHTML = [...S.members].sort((a,b)=>a.id.localeCompare(b.id)).map(m=>
    `<li><span class="grow1"><div style="overflow-wrap:anywhere">${esc(m.id)}</div><div class="meta">${m.role==="owner"?"Owner":"Player"}</div></span>${m.role==="owner"?"":rmBtn("members/"+m.id)}</li>`).join("");
  $("inviteAddress").textContent = backUrl("", S.party || null);
  const link = S.invites[0];
  $("linkRow").hidden = !link; $("linkMake").hidden = !!link || S.invitesOff || !S.loaded.has("invites"); $("linkShare").hidden = !navigator.share;
  $("linkText").value = link ? inviteUrl(link.id) : "";
  $("linkOff").innerHTML = link ? rmBtn("invites/"+link.id, "Turn off the link") : "";
  $("linkNote").textContent = S.invitesOff ? "Invite links aren't switched on yet. Publish the new database rules in Firebase first."
    : link ? `Anyone who opens this link and signs in joins as a player, until you turn it off (created ${when(link.at)}).` : "With an invite link, players join by themselves. You don't need to know their addresses.";
}
// The page's own address, with only what has to come back: the invite, the party, and the emulator in tests.
// party is an id, "" to name the first party, or null to leave it out.
const backUrl = (code, party = null) => {
  const u = new URL(location.pathname, location.origin);
  if (new URLSearchParams(location.search).has("emulator")) u.searchParams.set("emulator", "");
  if (code) u.searchParams.set("join", code);
  if (party !== null) u.searchParams.set("party", party || "first");
  return u.href;
};
const inviteUrl = code => backUrl(code, S.party || null);
$("linkMake").onclick = () => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", code = Array.from(crypto.getRandomValues(new Uint32Array(24)), n => abc[n % abc.length]).join("");
  $("linkMake").disabled = true;
  write(()=>db.doc("invites/"+code).set({at:Date.now()})).then(()=>{ $("linkMake").disabled = false; });
};
$("linkText").onfocus = e => e.target.select();
$("linkCopy").onclick = async () => {
  try { await navigator.clipboard.writeText($("linkText").value); toast("Link copied. Send it to your party."); }
  catch(e){ $("linkText").focus(); toast("Couldn't copy it. The link is selected, so you can copy it yourself."); }
};
$("linkShare").onclick = () => navigator.share({title:GAME[S.game]+" campaign", text:"Join our "+GAME[S.game]+" campaign tracker. Open the link and sign in:", url:$("linkText").value}).catch(()=>{});
$("inviteForm").addEventListener("submit", e=>{
  e.preventDefault();
  const email = $("inviteEmail").value.trim().toLowerCase();
  if (!email || email.includes("/")) return;
  if (S.members.some(m=>m.id===email)){ toast("They're already on the list."); return; }
  write(()=>db.doc("members/"+email).set({role:"player", at:Date.now()})).then(ok=>{ if(ok){ $("inviteEmail").value=""; toast("Invited. Send them the address below, so they can sign in."); } });
});
$("bookFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  let b;
  try { b = JSON.parse(await f.text()); if (b.app!=="gloomhaven-tracker-book" || !Array.isArray(b.lists.scenarios) || !b.pictures) throw 0; }
  catch(err){ toast(b && b.app==="gloomhaven-tracker-classes" ? "That's the class data file. Load it under Class data." : "That isn't the book data file."); return; }
  // Stored as text because Firestore can't hold lists inside lists.
  if (await write(()=>root.commit([["book/lists",{json:JSON.stringify(b.lists)}],["book/pictures",{json:JSON.stringify(b.pictures)}]]))) toast("Book data loaded.");
};

$("classFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  let b;
  try { b = Perks.readClassFile(JSON.parse(await f.text())); } catch(err){ toast("That isn't the class data file."); return; }
  if (await write(()=>root.commit([["book/classes",{json:JSON.stringify(b)}]]))) toast("Class data loaded.");
};

$("jotlFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  let b;
  try { b = Perks.readGameFile(JSON.parse(await f.text())); } catch(err){ toast("That isn't the Jaws of the Lion file."); return; }
  if (await write(()=>root.commit([["book/jotl",{json:JSON.stringify(b)}]]))) toast("Jaws of the Lion loaded.");
};

// ---------- backup / restore ----------
const BK_COLS = [["ledger","ledger"],["achievements","ach"],["progress","progList"],["notes","notes"],["retirements","ret"],["townrecords","tr"],["characters","chars"]];
const ready = () => S.loaded.size > BK_COLS.length; // every collection, and the party record
function bkData(){
  const c = {};
  for (const [name,key] of BK_COLS){ if (name==="characters" && S.charsOff) continue; c[name] = {}; for (const {id,...rec} of S[key]) c[name][id] = rec; }
  c.party = S.info ? { info: S.info } : {};
  const obj = { app:"gloomhaven-tracker", format:1, ...(jotl() && {game:S.game}), exportedAt:new Date().toISOString(), collections:c }; // no game means Gloomhaven, as in older codes
  c.people = Object.fromEntries(Object.keys(Save.authors(obj)).filter(id=>names[id]).map(id=>[id,{name:names[id]}]));
  return obj;
}
async function makeCode(){
  const obj = bkData(), code = await Save.encode(obj);
  $("bkOut").value = code; $("bkCopy").disabled = false;
  $("bkInfo").textContent = Save.count(obj)+" records, "+code.length+" characters";
  return code;
}
$("bkMake").onclick = () => { if (!ready()) toast("Still loading. Try again in a moment."); else makeCode(); };
$("bkCopy").onclick = async () => {
  const el = $("bkOut"); el.focus(); el.select();
  try { await navigator.clipboard.writeText(el.value); toast("Save code copied."); }
  catch(e){ toast("Select the code and copy it by hand."); }
};
function download(name, text){
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text],{type:"text/plain"})); a.download = name;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 10000);
}
let bkPlan = null; // {obj, unknown author ids} once the code has been read and is waiting for the second tap
function bkReset(){ bkPlan = null; $("bkPlan").hidden = $("bkCancel").hidden = true; $("bkPlan").innerHTML = ""; $("bkImport").textContent = "Restore"; }
$("bkCancel").onclick = () => { bkReset(); $("bkMsg").textContent = "Nothing was changed."; };
$("bkIn").addEventListener("input", bkReset);
$("bkFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { $("bkIn").value = await f.text(); bkReset(); $("bkMsg").textContent = "Loaded "+f.name+". Now tap Restore."; }
  catch(err){ toast("Couldn't read that file."); }
};
async function bkRead(){
  let obj;
  try { obj = await Save.decode($("bkIn").value); } catch(e){ $("bkMsg").textContent = "That isn't a valid save code. Nothing was changed."; return; }
  const n = Save.count(obj), c = obj.collections;
  if (!n){ $("bkMsg").textContent = "That save code is empty."; return; }
  if ((obj.game||"gh")!==S.game){ $("bkMsg").textContent = `This code is from a ${GAME[obj.game||"gh"]||"different"} party, and this is a ${GAME[S.game]} party. Nothing was changed.`; return; }
  const by = Save.authors(obj), unknown = Object.keys(by).filter(id=>!names[id]);
  bkPlan = { obj, unknown };
  const size = k => Object.keys(c[k]||{}).length;
  $("bkPlan").innerHTML = `<p class="sub" style="margin:0">This code holds ${n} records: ${size("ledger")} log entries, ${size("achievements")} achievements, ${size("progress")} scenarios, ${size("retirements")} retirements, ${size("townrecords")} Town Records entries, ${size("notes")} notes, ${size("characters")} characters${c.party.info?" and the party name":""}.</p>`
    + (c.party.info && c.party.info.name && S.info && S.info.name && c.party.info.name!==S.info.name ? `<p class="banner" style="margin:0">This code was made in “${esc(c.party.info.name)}”. You're restoring it into “${esc(S.info.name)}”.</p>` : "")
    + unknown.map((id,i)=>`<label class="sub" style="display:grid;gap:4px">Who made these ${by[id]} entries?<input data-author="${i}" maxlength="80" value="${esc((c.people&&c.people[id]&&c.people[id].name) || (unknown.length===1?names[S.me]:"") || "")}"></label>`).join("");
  $("bkPlan").hidden = $("bkCancel").hidden = false;
  $("bkImport").textContent = `Restore ${n} records now`; $("bkMsg").textContent = "";
}
async function bkWrite(){
  const { obj, unknown } = bkPlan, exact = $("bkWipe").checked, ops = [];
  for (const name of Save.COLLECTIONS) for (const [id,rec] of Object.entries(obj.collections[name]||{})) ops.push([name+"/"+id, rec]);
  if (exact) for (const [name,key] of BK_COLS) if (obj.collections[name]) for (const d of S[key]) if (!(d.id in obj.collections[name])) ops.push([name+"/"+d.id, null]);
  unknown.forEach((id,i)=>{ const v = document.querySelector(`[data-author="${i}"]`).value.trim(); if (v) ops.push(["people/"+id, {name:v}]); });
  let kept = exact && !obj.collections.characters && S.chars.length ? " The code is older than the character list, so your characters were left as they are." : "";
  if (Save.count(bkData())){
    download(`gloomhaven-save-code-before-restore-${new Date().toISOString().slice(0,10)}.txt`, await makeCode());
    kept += " A save code of what was here before is in the box above, and was downloaded.";
  }
  if (!await write(()=>db.commit(ops))){ $("bkMsg").textContent = "The restore failed, so nothing was changed. Try again."; return; }
  bkReset();
  try {
    const diff = Save.differences(obj, await db.readAll(Save.COLLECTIONS.filter(c=>obj.collections[c])), exact);
    $("bkMsg").textContent = (diff.length ? `Restored, but ${diff.length} records don't match the code: ${diff.slice(0,5).join(", ")}.` : `Restored and checked: all ${Save.count(obj)} records match the code.`) + kept;
  } catch(e){ $("bkMsg").textContent = "Restored, but the check couldn't run. Reload the page and look it over." + kept; }
}
$("bkImport").onclick = async () => {
  if (!ready()){ toast("Still loading. Try again in a moment."); return; }
  $("bkImport").disabled = true;
  try { await (bkPlan ? bkWrite() : bkRead()); } finally { $("bkImport").disabled = false; }
};

// ---------- parties ----------
let root = null, account = null; // account = {parties: [ids], last: id}: the parties this person has joined, apart from the first one
const otherParties = new Map(); // id -> {name, deletedAt, mine}, for the parties that aren't open now. No name: not to be listed.
function watchParty(id){
  if (id === S.party || otherParties.has(id)) return;
  const p = {name:"", deletedAt:0, mine:false}; let stop = null; otherParties.set(id, p); // not listed until the server confirms they're still in it
  const gone = () => { p.name = ""; renderParties(); };
  const readName = () => { if (stop) stop(); stop = root.doc((id ? `parties/${id}/` : "")+"party/info").onSnapshot(s=>{ p.name = (s.exists && s.data().name) || "Unnamed party"; renderParties(); }, gone); };
  if (!id) readName();
  else root.doc("parties/"+id).onSnapshot(s=>{ if (!s.exists || s.pending) return; p.deletedAt = s.data().deletedAt||0; p.mine = s.data().by===S.me; readName(); }, gone);
}
function renderParties(){
  $("switchName").textContent = !S.loaded.has("info") ? "Opening…" : (S.info && S.info.name) || "Unnamed party";
  const listed = [...otherParties].map(([id,p])=>({id, ...p})).filter(p=>p.name).sort((a,b)=>a.name.localeCompare(b.name)), others = listed.filter(p=>!p.deletedAt), deleted = listed.filter(p=>p.deletedAt && p.mine);
  $("switchList").innerHTML = `<li><b aria-current="true">${esc($("switchName").textContent)}</b></li>` + others.map(({id,name})=>`<li><a href="${esc(backUrl("", id))}#home">${esc(name)}</a></li>`).join("");
  $("deletedBox").hidden = !deleted.length;
  $("deletedList").innerHTML = deleted.map(p=>`<li><span class="grow1"><div class="wrapany">${esc(p.name)}</div><div class="meta">Deleted ${when(p.deletedAt)}</div></span><button class="b" type="button" data-bringback="${esc(p.id)}">Bring back</button></li>`).join("");
  $("deleteBox").hidden = !S.party || !S.owner; $("deleteLabel").textContent = `Type “${$("switchName").textContent}” to confirm`;
  $("partyNew").hidden = S.partiesOff; $("switchNote").hidden = !S.partiesOff;
}
function setSwitch(open){ $("switchMenu").hidden = !open; $("switchButton").setAttribute("aria-expanded", String(open)); }
$("switchButton").onclick = () => setSwitch($("switchMenu").hidden);
document.addEventListener("click", e => { if (!e.target.closest("#switch")) setSwitch(false); });
$("partyNew").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("partyNewName").value.trim(), at = Date.now(), game = $("partyNewGame").value; if (!name || !GAME[game]) return;
  const id = root.newId("parties");
  $("partyNewSave").disabled = true;
  if (await write(()=>root.commit([
    [`parties/${id}`, {game, by:S.me, at}], [`parties/${id}/members/${S.email}`, {role:"owner", at}],
    [`parties/${id}/party/info`, {name, by:S.me, at}], ["accounts/"+S.me, {parties:root.union(id), last:id}, "merge"]
  ]))) location.assign(backUrl("", id)+"#party");
  else $("partyNewSave").disabled = false;
});

let leaving = false; // this page is about to open another address, so it doesn't also reload
// Deleting only closes a party: its records stay, and the person who runs it can bring it back.
const bringBack = async id => { leaving = true; if (await write(()=>root.commit([["parties/"+id, {deletedAt:null, deletedBy:null}, true]]))) location.assign(backUrl("", id)+"#home"); else leaving = false; };
$("deletedList").addEventListener("click", e => { const b = e.target.closest("[data-bringback]"); if (b){ b.disabled = true; bringBack(b.dataset.bringback).finally(()=>{ b.disabled = false; }); } });

$("deleteForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready() || !S.party){ toast("Still loading. Try again in a moment."); return; }
  const same = t => t.trim().replace(/\s+/g, " ").toLowerCase();
  if (same($("deleteName").value)!==same($("switchName").textContent)){ toast("That isn't the party's name. Nothing was deleted."); $("deleteName").focus(); return; }
  $("deleteSave").disabled = true;
  download(`save-code-before-deleting-party-${new Date().toISOString().slice(0,10)}.txt`, await makeCode());
  leaving = true;
  if (await write(()=>root.commit([["parties/"+S.party, {deletedAt:Date.now(), deletedBy:S.me}, true]]))) setTimeout(()=>location.assign(backUrl("")+"#home"), 500); // gives the download time to start
  else { leaving = false; $("deleteSave").disabled = false; }
});

// ---------- sign-in ----------
let joinCode = "", mailLink = "", askedParty = null; // from an invite link, from a sign-in email, and the party named in the address
function gate(msg, {signIn=false, other=false, finish=false} = {}){
  $("app").hidden = $("sidebar").hidden = $("bottomBar").hidden = true; document.body.classList.remove("inside"); $("gate").hidden = false; $("partyName").hidden = true; $("gateTitle").hidden = false; $("status").textContent = "";
  $("gateMsg").textContent = msg; $("gateHome").hidden = $("gateBring").hidden = true; $("signIn").hidden = !signIn; $("gateOut").hidden = !other;
  $("mailShow").hidden = !signIn; $("mailForm").hidden = !finish;
  $("mailLabel").textContent = finish ? "The address the link was sent to" : "You get an email with a link that signs you in, without a password."; $("mailSend").textContent = finish ? "Finish signing in" : "Send the link";
}
const MAIL_KEY = "gctracker-mail"; // so the address needn't be typed again when the link is opened on the same device
const mailError = code => code==="auth/operation-not-allowed" || code==="auth/admin-restricted-operation" ? "Sign-in by email isn't switched on yet. Use Google, or ask the person who runs your campaign."
  : code==="auth/quota-exceeded" || code==="auth/too-many-requests" ? "No more sign-in emails can be sent today, because only a few a day are free. Use Google, or try again tomorrow."
  : code==="auth/invalid-email" || code==="auth/missing-email" ? "That isn't the right email address. Check it and try again."
  : code==="auth/invalid-action-code" || code==="auth/expired-action-code" ? "That sign-in link has expired or was already used. Ask for a new one."
  : code==="auth/unauthorized-continue-uri" || code==="auth/unauthorized-domain" ? "This web address isn't allowed to sign in yet. Add it under Authorized domains in Firebase."
  : "That didn't work. Check your connection and try again.";
$("mailShow").onclick = () => { $("mailForm").hidden = false; $("mailShow").hidden = true; $("mailAddress").focus(); };
async function finishMail(email){
  try { await store.finishMail(email, mailLink); try { localStorage.removeItem(MAIL_KEY); } catch(e){} mailLink = ""; }
  catch(e){
    if (e.code==="auth/invalid-email") gate(mailError(e.code), {finish:true});
    else { mailLink = ""; gate(mailError(e.code), {signIn:true}); }
  }
}
$("mailForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("mailAddress").value.trim(); if (!email) return;
  $("mailSend").disabled = true;
  try {
    if (mailLink) await finishMail(email);
    else {
      await store.sendMail(email, backUrl(joinCode, askedParty));
      try { localStorage.setItem(MAIL_KEY, email); } catch(err){}
      $("mailForm").hidden = true; $("mailShow").hidden = false; $("mailShow").textContent = "Send it again";
      $("gateMsg").textContent = `We sent a sign-in link to ${email}. Open it on this device. If it isn't there in a few minutes, look in your spam folder.`;
    }
  } catch(err){ $("gateMsg").textContent = mailError(err.code); }
  finally { $("mailSend").disabled = false; }
});
$("signIn").onclick = () => store.signIn().catch(e => {
  if (e.code==="auth/popup-closed-by-user" || e.code==="auth/cancelled-popup-request") return;
  $("gateMsg").textContent = e.code==="auth/popup-blocked" ? "Your browser blocked the sign-in window. Allow pop-ups for this page and try again."
    : e.code==="auth/unauthorized-domain" ? "This web address isn't allowed to sign in yet. Add it under Authorized domains in Firebase."
    : "Sign-in didn't work. If you opened this link inside a chat app, open it in Safari or Chrome instead.";
});
$("signOut").onclick = $("gateOut").onclick = () => store.signOut();
const online = () => { $("offline").hidden = navigator.onLine; };
addEventListener("online", online); addEventListener("offline", online); online();

function enter(user, role, game){
  S.game = GAME[game] ? game : "gh"; document.body.dataset.game = S.game; $("gameName").textContent = GAME[S.game];
  if (!hashPage()){ history.replaceState(null, "", "#home"); showPage("home"); } // a page this game doesn't have
  S.me = user.uid; S.email = (user.email||"").toLowerCase(); S.owner = role === "owner"; S.keeper = S.owner && !S.party;
  $("gate").hidden = true; $("gateTitle").hidden = true; $("partyName").hidden = false; $("app").hidden = $("sidebar").hidden = $("bottomBar").hidden = false; document.body.classList.add("inside");
  showAccount(user);
  const fail = () => toast("Live updates stopped. Reload the page to reconnect.", 7000);
  const list = (name, key) => db.collection(name).onSnapshot(q=>{ S[key]=q.docs.map(d=>({...d.data(), id:d.id})); S.loaded.add(name); render(); }, e=>{
    // The page can be newer than the published rules. Everything else has to keep working until they catch up.
    if (name==="characters" && e.code==="permission-denied"){ S.charsOff = true; S.loaded.add(name); render(); } else fail(e);
  });
  db.doc("party/info").onSnapshot(s=>{ S.info = s.exists ? s.data() : null; S.loaded.add("info"); render(); }, fail);
  for (const [name,key] of BK_COLS) list(name, key);
  if (S.party) root.doc("members/"+S.email).onSnapshot(s=>{ S.keeper = s.exists && s.data().role==="owner"; render(); }, ()=>{});
  if (S.party) root.doc("parties/"+S.party).onSnapshot(s=>{ if (s.exists && s.data().deletedAt && !s.pending && !leaving) location.reload(); }, ()=>{}); // deleted while it was open
  if (S.party) watchParty("");
  if (account) account.parties.forEach(watchParty);
  if (S.owner){
    db.collection("members").onSnapshot(q=>{ S.members=q.docs.map(d=>({...d.data(), id:d.id})); renderOwner(); }, fail);
    db.collection("invites").onSnapshot(q=>{ S.invites=q.docs.map(d=>({...d.data(), id:d.id})); S.loaded.add("invites"); renderOwner(); }, e=>{ if (e.code==="permission-denied"){ S.invitesOff = true; renderOwner(); } else fail(e); });
  }
  const myName = (user.displayName || "").slice(0,80);
  names[S.me] = myName || "Player";
  // Google gives a name. With sign-in by email, the welcome asks for one.
  db.doc("people/"+S.me).onSnapshot(s=>{
    S.needName = !myName && !s.exists;
    if (myName && (!s.exists || s.data().name!==myName)) db.doc("people/"+S.me).set({name:myName}).catch(()=>{});
    if (!myName && s.exists) showAccount({email:user.email, displayName:s.data().name});
    S.loaded.add("people"); render();
  }, fail);
  db.collection("people").onSnapshot(q=>{ q.docs.forEach(d=>{ names[d.id]=d.data().name; }); render(); }, fail);
  if (jotl()) root.doc("book/jotl").onSnapshot(s=>{
    const b = s.exists ? JSON.parse(s.data().json) : null; S.book = b && b.lists;
    applyClasses(b && b.classFile); if (b) applyBook(b.lists); render();
  }, fail);
  else {
    root.doc("book/lists").onSnapshot(s=>{ S.book = s.exists ? JSON.parse(s.data().json) : null; if (S.book) applyBook(S.book); render(); }, fail);
    root.doc("book/classes").onSnapshot(s=>{ applyClasses(s.exists ? JSON.parse(s.data().json) : null); render(); }, fail);
    root.doc("book/pictures").onSnapshot(s=>{ ICONS = s.exists ? JSON.parse(s.data().json) : {}; render(); }, fail);
  }
  render();
}

// ---------- boot ----------
(async()=>{
  try { store = await openStore(); }
  catch(e){ gate("The page couldn't reach Firebase. Check your connection and reload."); return; }
  if (!store){ gate("This tracker isn't connected to its database yet."); return; }
  root = store.within("");
  const q = new URLSearchParams(location.search), found = q.get("join") || "", wanted = q.get("party");
  if (/^[A-Za-z0-9]{20,40}$/.test(found)) joinCode = found;
  if (wanted === "first") askedParty = ""; else if (/^[A-Za-z0-9]{20}$/.test(wanted || "")) askedParty = wanted;
  if (store.isMailLink(location.href)) mailLink = location.href;
  // The sign-in code works once, so it leaves the address bar at once. The invite stays until it's used, so a reload keeps it.
  const tidy = () => { const to = backUrl(joinCode, askedParty); if (location.search !== new URL(to).search) history.replaceState(null, "", to+location.hash); };
  if (mailLink) tidy();
  let stops = [], inside = false, joining = false, turn = 0; // joining: the invite link was tried, and its own messages stay on the page
  const memberPath = (id, email) => (id ? `parties/${id}/` : "")+"members/"+email;
  const once = path => new Promise((ok, no) => { let stop = null, done = false; stop = root.doc(path).onSnapshot(s => { if (done || s.pending) return; done = true; if (stop) stop(); ok(s); }, no); if (done) stop(); });

  async function status(id, email){
    if (!(await once(memberPath(id, email))).exists) return "out";
    return id && (await once("parties/"+id)).data().deletedAt ? "deleted" : "in";
  }
  let firstStatus = "";
  // The party in the address, or the one opened last. If they aren't in it, any other party they are in.
  async function choose(email){
    const first = askedParty ?? (joinCode ? "" : (account && account.last) || "");
    if (joinCode) return first;
    const ids = [...new Set([first, "", ...(account ? account.parties : [])])];
    for (const id of ids) if (ids.length > 1){ const st = await status(id, email).catch(()=>"out"); if (id===first) firstStatus = st; if (st==="in") return id; }
    return first;
  }
  // Remembers the party for next time. The rules also go by this to let people outside the first party read the book data.
  const remember = (user, id) => !id && !account || account && account.last===id && (!id || account.parties.includes(id)) ? null
    : root.commit([["accounts/"+user.uid, id ? {parties:root.union(id), last:id} : {last:id}, "merge"]]);

  async function join(user, email, id){
    const code = joinCode, member = {role:"player", at:Date.now(), invite:code}; joinCode = ""; joining = true; tidy(); gate("Joining the party…");
    try { // the listener below then lets them in
      if (id) await root.commit([[memberPath(id, email), member], ["accounts/"+user.uid, {parties:root.union(id), last:id}, "merge"]]);
      else await root.doc(memberPath(id, email)).set(member);
    } catch(e){
      if (inside) return;
      gate(e.code==="permission-denied" ? "This invite link doesn't work any more. Ask the person who runs the party for a new one." : "Joining didn't work. Check your connection, then open the invite link again.", {other:true});
      askedParty = null; tidy(); // so a reload opens a party they're in, if there is one
      const home = await choose(email);
      if (!inside && await status(home, email).catch(()=>"out")==="in"){ $("gateHome").href = backUrl("", home || null)+"#home"; $("gateHome").hidden = false; }
    }
  }
  let closed = false;
  function showDeleted(user, id, party){
    if (closed) return; closed = true;
    const mine = party.by===user.uid;
    gate(mine ? "You deleted this party. Everything in it is still there, and you can bring it back." : "This party was deleted. Only the person who runs it can bring it back.", {other:true});
    $("gateBring").hidden = !mine; $("gateBring").onclick = () => bringBack(id);
    stops.push(root.doc("parties/"+id).onSnapshot(s=>{ if (s.exists && !s.pending && !s.data().deletedAt && !leaving) location.reload(); }, ()=>{}));
  }
  function open(user, email, id){
    // The player's own invite: they get in as soon as it's added, and are shut out as soon as it's removed.
    stops.push(root.doc(memberPath(id, email)).onSnapshot(async m => {
      if (m.pending) return; // joining only counts once the server has accepted it
      if (m.exists && !inside){
        inside = true; let game = "gh";
        try {
          const party = id ? (await once("parties/"+id)).data() : {game};
          if (party.deletedAt){ inside = false; joinCode = ""; showDeleted(user, id, party); return; }
          game = party.game;
        }
        catch(e){ inside = false; gate("The party couldn't be opened. Reload the page to try again.", {other:true}); return; }
        joinCode = "";
        try { await remember(user, id); } catch(e){} // the party still opens; only the memory of it is missing
        if (askedParty !== null && askedParty !== id) toast(firstStatus==="deleted" ? "That party was deleted, so another one of yours was opened." : "You aren't in that party, so another one of yours was opened.", 6000);
        askedParty = id || account && account.parties.length ? id : null; tidy();
        S.party = id; db = store.within(id ? `parties/${id}/` : ""); enter(user, m.data().role, game);
      }
      else if (!m.exists && inside) location.reload();
      else if (!m.exists && joinCode) join(user, email, id);
      else if (!m.exists && !joining) gate(`${email} isn't on the invite list. Ask the person who runs your party to invite this address. This page opens by itself once they do.`, {other:true});
    }, () => { if (!inside) gate("Your invite couldn't be checked. Reload the page to try again.", {other:true}); }));
  }
  store.onUser(user => {
    stops.forEach(f=>f()); stops = []; account = null; closed = false; const mine = ++turn;
    joining = false;
    if (inside){ location.reload(); return; } // signed out: start again with nothing left on the page
    if (!user){
      let saved = ""; try { saved = localStorage.getItem(MAIL_KEY) || ""; } catch(e){}
      if (mailLink && saved){ gate("Signing you in…"); finishMail(saved); }
      else if (mailLink) gate("Type your email address once more to finish signing in.", {finish:true});
      else gate(joinCode ? "You've been invited to a Gloomhaven campaign. Sign in to join the party." : "Sign in to open your party's campaign. You need an invite from the person who runs it.", {signIn:true});
      return;
    }
    mailLink = "";
    const email = (user.email||"").toLowerCase();
    let started = false;
    const start = async () => { if (started) return; started = true; const id = await choose(email); if (mine === turn) open(user, email, id); };
    stops.push(root.doc("accounts/"+user.uid).onSnapshot(s => {
      account = s.exists ? {parties:s.data().parties||[], last:s.data().last||""} : null;
      if (inside && db && account) { account.parties.forEach(watchParty); renderParties(); }
      start();
    }, () => { S.partiesOff = true; start(); })); // the page can be newer than the published rules: the first party has to keep opening
  });
})();
