import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails as no, assertSucceeds as yes } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, deleteDoc, updateDoc, collection, writeBatch, increment, setLogLevel } from "firebase/firestore";

setLogLevel("silent");
let env;
const as = (uid, email, verified = true) => env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
const DATA = ["ledger", "achievements", "progress", "notes", "retirements", "townrecords", "party", "characters"];
before(async () => { env = await initializeTestEnvironment({ projectId: "demo-rules", firestore: { host: "127.0.0.1", port: 8080, rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") } }); });
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const d = c.firestore();
    await setDoc(doc(d, "members/owner@example.com"), { role: "owner" });
    await setDoc(doc(d, "members/pat@example.com"), { role: "player", at: 1 });
    await setDoc(doc(d, "ledger/x"), { delta: 1, by: "someone" });
    await setDoc(doc(d, "book/lists"), { json: "{}" });
  });
});

test("strangers, unverified addresses and signed-out visitors get nothing", async () => {
  for (const d of [env.unauthenticatedContext().firestore(), as("s", "stranger@example.com"), as("p", "pat@example.com", false)]) {
    for (const c of [...DATA, "book", "people", "members", "invites"]) {
      await no(getDocs(collection(d, c)));
      await no(setDoc(doc(d, c + "/new"), { a: 1 }));
    }
    await no(deleteDoc(doc(d, "ledger/x")));
  }
});
test("a stranger can only learn that they aren't invited", async () => {
  const d = as("s", "stranger@example.com");
  await yes(getDoc(doc(d, "members/stranger@example.com")));
  await no(getDoc(doc(d, "members/pat@example.com")));
  await no(setDoc(doc(d, "members/stranger@example.com"), { role: "owner" }));
});
test("players edit the campaign but not the invite list or book data", async () => {
  const d = as("pat", "Pat@Example.com"); // Google may report capitals
  for (const c of DATA) { await yes(getDocs(collection(d, c))); await yes(setDoc(doc(d, c + "/new"), { by: "pat", at: 1 })); }
  await yes(deleteDoc(doc(d, "ledger/x")));
  await yes(getDoc(doc(d, "book/lists")));
  await no(setDoc(doc(d, "book/lists"), { json: "x" }));
  await no(getDocs(collection(d, "members")));
  await no(updateDoc(doc(d, "members/pat@example.com"), { role: "owner" }));
  await no(setDoc(doc(d, "members/new@example.com"), { role: "player", at: 1 }));
  await no(setDoc(doc(d, "other/x"), { a: 1 }));
});
test("players can't sign as someone else", async () => {
  const d = as("pat", "pat@example.com");
  await no(setDoc(doc(d, "ledger/y"), { delta: 1, by: "someone" }));
  await yes(updateDoc(doc(d, "ledger/x"), { delta: 2 }));
  await no(setDoc(doc(d, "people/someone"), { name: "x" }));
  await yes(setDoc(doc(d, "people/pat"), { name: "Pat" }));
});
test("players can't put someone else's name on an edit", async () => {
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), "progress/9"), { unlocked: true, unlockedBy: "someone" }); });
  const d = as("pat", "pat@example.com");
  for (const f of ["editedBy", "unlockedBy", "choiceBy"]) {
    await no(updateDoc(doc(d, "ledger/x"), { [f]: "someone" }));
    await yes(updateDoc(doc(d, "ledger/x"), { [f]: "pat" }));
    await yes(updateDoc(doc(d, "ledger/x"), { [f]: null }));
  }
  await yes(updateDoc(doc(d, "progress/9"), { done: true, by: "pat" })); // someone else's unlock stays on the record
  await yes(updateDoc(doc(d, "progress/9"), { unlocked: false, unlockedBy: null }));
});
test("any player can edit any character, whoever it's assigned to", async () => {
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), "characters/c"), { name: "Robin", uid: "someone", by: "someone" }); });
  const d = as("pat", "pat@example.com");
  await yes(updateDoc(doc(d, "characters/c"), { level: 2, editedBy: "pat" }));
  await yes(updateDoc(doc(d, "characters/c"), { uid: "pat", editedBy: "pat" }));
  await no(setDoc(doc(as("s", "stranger@example.com"), "characters/c"), { name: "x" }));
  await yes(deleteDoc(doc(d, "characters/c")));
});
test("a player can donate for a character and undo it, in one step each", async () => {
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), "characters/c"), { name: "Robin", gold: 25, by: "someone", editedBy: "someone" }); });
  const d = as("pat", "pat@example.com"), gold = async () => (await getDoc(doc(d, "characters/c"))).data().gold;
  let b = writeBatch(d); b.set(doc(d, "ledger/g"), { track: "gold", delta: 10, by: "pat", charId: "c", charGold: -10 }); b.update(doc(d, "characters/c"), { gold: increment(-10) }); await yes(b.commit());
  assert.equal(await gold(), 15);
  b = writeBatch(d); b.delete(doc(d, "ledger/g")); b.update(doc(d, "characters/c"), { gold: increment(10) }); await yes(b.commit());
  assert.equal(await gold(), 25);
});
test("a removed player is shut out", async () => {
  await yes(deleteDoc(doc(as("o", "owner@example.com"), "members/pat@example.com")));
  await no(getDocs(collection(as("pat", "pat@example.com"), "ledger")));
});
test("the owner invites players, but can't add owners or lock themselves out", async () => {
  const d = as("o", "owner@example.com");
  await yes(getDocs(collection(d, "members")));
  await yes(setDoc(doc(d, "members/new@example.com"), { role: "player", at: 1 }));
  await no(setDoc(doc(d, "members/New2@example.com"), { role: "player", at: 1 }));
  await no(setDoc(doc(d, "members/new@example.com"), { role: "owner", at: 1 }));
  await no(deleteDoc(doc(d, "members/owner@example.com")));
});
test("the owner can restore a big save in one step; a player can't", async () => {
  const fill = d => { const b = writeBatch(d); for (let i = 0; i < 600; i++) b.set(doc(d, "ledger/r" + i), { delta: 1, by: "old", at: i }); return b.commit(); };
  await no(fill(as("pat", "pat@example.com")));
  await yes(fill(as("o", "owner@example.com")));
});
test("an invite link lets people add themselves as players, while it's on", async () => {
  const code = "TestInviteCode2345678901", owner = as("o", "owner@example.com"), d = as("n", "New@Example.com"), me = doc(d, "members/new@example.com"), join = { role: "player", at: 1, invite: code };
  await no(setDoc(me, join)); // no such link yet
  await yes(setDoc(doc(owner, "invites/" + code), { at: 1 }));
  for (const bad of [{ role: "owner" }, { invite: "TestInviteCode2345678902" }, { invite: "short" }, { invite: 5 }, { invite: code + "/a/b" }, { at: "x" }, { extra: 1 }]) await no(setDoc(me, { ...join, ...bad }));
  await no(setDoc(me, { role: "player", at: 1 }));
  await no(setDoc(doc(d, "members/other@example.com"), join)); // only themselves
  await no(setDoc(doc(as("n", "new@example.com", false), "members/new@example.com"), join)); // unverified address
  await no(getDocs(collection(d, "notes")));
  await yes(setDoc(me, join)); await yes(getDocs(collection(d, "notes")));
  await no(setDoc(me, { ...join, role: "owner" })); await no(updateDoc(me, { at: 2 }));
  await no(setDoc(doc(as("o", "owner@example.com"), "members/owner@example.com"), join)); // the owner stays the owner
  // Removing a player and the link together keeps them out.
  const b = writeBatch(owner); b.delete(doc(owner, "members/new@example.com")); b.delete(doc(owner, "invites/" + code)); await yes(b.commit());
  await no(getDocs(collection(d, "notes"))); await no(setDoc(me, join));
});
test("only the owner sees and makes invite links", async () => {
  const code = "TestInviteCode2345678901", owner = as("o", "owner@example.com");
  await no(setDoc(doc(owner, "invites/short"), { at: 1 })); await no(setDoc(doc(owner, "invites/" + code), { at: 1, extra: 1 }));
  await yes(setDoc(doc(owner, "invites/" + code), { at: 1 })); await yes(getDocs(collection(owner, "invites")));
  for (const d of [as("pat", "pat@example.com"), as("s", "stranger@example.com")]) {
    await no(getDoc(doc(d, "invites/" + code))); await no(getDocs(collection(d, "invites")));
    await no(setDoc(doc(d, "invites/" + code.replace("T", "U")), { at: 1 })); await no(deleteDoc(doc(d, "invites/" + code)));
  }
});

// Parties after the first one live under parties/{id}.
const PID = "TestParty00000000001", PID2 = "TestParty00000000002", at = (d, path, id = PID) => doc(d, `parties/${id}/${path}`);
const found = (d, uid, email, id = PID, { party = {}, member = {}, info = {} } = {}) => {
  const b = writeBatch(d);
  if (party) b.set(doc(d, "parties/" + id), { game: "gh", by: uid, at: 1, ...party });
  if (member) b.set(at(d, "members/" + email, id), { role: "owner", at: 1, ...member });
  if (info) b.set(at(d, "party/info", id), { name: "Second", by: uid, at: 1, ...info });
  b.set(doc(d, "accounts/" + uid), { parties: [id], last: id });
  return b.commit();
};
test("any player can start a party and runs it; strangers can't", async () => {
  const d = as("pat", "pat@example.com");
  for (const bad of [{ party: null }, { member: null }, { party: { by: "someone" } }, { party: { game: "x" } }, { party: { extra: 1 } }, { member: { role: "player" } }, { member: { extra: 1 } }, { info: { by: "someone" } }]) await no(found(d, "pat", "pat@example.com", PID, bad));
  await no(found(d, "pat", "pat@example.com", "short"));
  await no(found(as("s", "stranger@example.com"), "s", "stranger@example.com"));
  await no(found(as("pat", "pat@example.com", false), "pat", "pat@example.com"));
  await yes(found(d, "pat", "pat@example.com"));
  await yes(found(d, "pat", "pat@example.com", PID2, { party: { game: "jotl" } }));
  await no(updateDoc(doc(d, "parties/" + PID), { by: "someone" })); await no(deleteDoc(doc(d, "parties/" + PID)));
  for (const c of DATA) { await yes(getDocs(collection(d, `parties/${PID}/${c}`))); await yes(setDoc(at(d, c + "/new"), { by: "someone", at: 1 })); } // whoever runs it can restore a save code
  await yes(getDocs(collection(d, `parties/${PID}/members`)));
  await yes(setDoc(at(d, "members/new@example.com"), { role: "player", at: 1 }));
  await no(setDoc(at(d, "members/new@example.com"), { role: "owner", at: 1 }));
  await no(deleteDoc(at(d, "members/pat@example.com")));
  await no(setDoc(at(d, "other/x"), { a: 1 }));
});
test("nobody gets from one party into another, not even the tracker's owner", async () => {
  await yes(found(as("pat", "pat@example.com"), "pat", "pat@example.com"));
  await yes(setDoc(at(as("pat", "pat@example.com"), "members/new@example.com"), { role: "player", at: 1 }));
  for (const d of [as("o", "owner@example.com"), as("s", "stranger@example.com")]) {
    await no(getDoc(doc(d, "parties/" + PID))); await no(getDocs(collection(d, "parties")));
    for (const c of [...DATA, "members", "people", "invites"]) { await no(getDocs(collection(d, `parties/${PID}/${c}`))); await no(setDoc(at(d, c + "/x"), { by: "o", at: 1 })); }
  }
  await no(setDoc(at(as("o", "owner@example.com"), "members/owner@example.com"), { role: "owner", at: 1 })); // it already has someone running it
  await no(found(as("o", "owner@example.com"), "o", "owner@example.com"));
  const d = as("n", "new@example.com"); // only in the second party
  for (const c of DATA) await no(getDocs(collection(d, c)));
  await no(setDoc(doc(d, "ledger/y"), { by: "n" })); await no(getDocs(collection(d, "people")));
});
test("players in a later party edit it like the first one, and sign only as themselves", async () => {
  const run = as("pat", "pat@example.com"); await yes(found(run, "pat", "pat@example.com"));
  await yes(setDoc(at(run, "members/new@example.com"), { role: "player", at: 1 })); await yes(setDoc(at(run, "ledger/x"), { delta: 1, by: "pat" }));
  const d = as("n", "New@example.com");
  for (const c of DATA) { await yes(getDocs(collection(d, `parties/${PID}/${c}`))); await yes(setDoc(at(d, c + "/new"), { by: "n", at: 1 })); }
  await no(setDoc(at(d, "ledger/y"), { by: "pat" }));
  for (const f of ["editedBy", "unlockedBy", "choiceBy"]) { await no(updateDoc(at(d, "ledger/x"), { [f]: "pat" })); await yes(updateDoc(at(d, "ledger/x"), { [f]: "n" })); }
  await yes(setDoc(at(d, "people/n"), { name: "New" })); await no(setDoc(at(d, "people/pat"), { name: "x" }));
  await no(getDocs(collection(d, `parties/${PID}/members`))); await no(updateDoc(at(d, "members/new@example.com"), { role: "owner" })); await no(getDocs(collection(d, `parties/${PID}/invites`)));
  await no(deleteDoc(at(d, "party/info")));
  await yes(deleteDoc(at(run, "members/new@example.com"))); await no(getDocs(collection(d, `parties/${PID}/ledger`)));
});
test("an invite link only opens its own party", async () => {
  const code = "TestInviteCode2345678901", run = as("pat", "pat@example.com"), d = as("n", "new@example.com"), join = { role: "player", at: 1, invite: code };
  await yes(found(run, "pat", "pat@example.com")); await yes(found(run, "pat", "pat@example.com", PID2));
  await yes(setDoc(at(run, "invites/" + code), { at: 1 }));
  await no(setDoc(doc(d, "members/new@example.com"), join)); await no(setDoc(at(d, "members/new@example.com", PID2), join));
  for (const bad of [{ role: "owner" }, { invite: "TestInviteCode2345678902" }, { extra: 1 }]) await no(setDoc(at(d, "members/new@example.com"), { ...join, ...bad }));
  await no(setDoc(at(d, "members/other@example.com"), join));
  await yes(setDoc(at(d, "members/new@example.com"), join)); await no(setDoc(at(d, "members/new@example.com"), { ...join, role: "owner" }));
  await no(getDocs(collection(d, "notes")));
});
test("people outside the first party can read the book data only while they're in a party", async () => {
  const run = as("pat", "pat@example.com"), d = as("n", "new@example.com"), mine = doc(d, "accounts/n");
  await yes(found(run, "pat", "pat@example.com")); await yes(setDoc(at(run, "members/new@example.com"), { role: "player", at: 1 }));
  await no(getDoc(doc(d, "book/lists")));
  await yes(setDoc(mine, { parties: [PID2], last: PID2 })); await no(getDoc(doc(d, "book/lists"))); // naming a party gives nothing by itself
  await yes(setDoc(mine, { parties: [PID], last: PID })); await yes(getDoc(doc(d, "book/lists"))); await no(setDoc(doc(d, "book/lists"), { json: "x" }));
  await no(setDoc(doc(run, "book/lists"), { json: "x" })); // running a party isn't running the tracker
  await yes(deleteDoc(at(run, "members/new@example.com"))); await no(getDoc(doc(d, "book/lists")));
  await no(getDoc(doc(run, "accounts/n"))); await no(setDoc(doc(run, "accounts/n"), { parties: [], last: "" })); await no(getDocs(collection(run, "accounts")));
  for (const bad of [{ last: "a/b" }, { last: 5 }, { parties: "x" }, { extra: 1 }]) await no(setDoc(mine, { parties: [], last: "", ...bad }));
});

test("whoever runs a party can delete it and bring it back; meanwhile it's closed to its players", async () => {
  const code = "TestInviteCode2345678901", run = as("pat", "pat@example.com"), d = as("n", "new@example.com"), rec = x => doc(x, "parties/" + PID), gone = { deletedAt: 5, deletedBy: "pat" }, back = { deletedAt: null, deletedBy: null };
  await yes(found(run, "pat", "pat@example.com")); await yes(setDoc(at(run, "invites/" + code), { at: 1 })); await yes(setDoc(at(run, "members/new@example.com"), { role: "player", at: 1 })); await yes(setDoc(at(d, "notes/a"), { title: "Kept", by: "n" }));
  await no(updateDoc(rec(d), { deletedAt: 5, deletedBy: "n" })); await no(updateDoc(rec(as("o", "owner@example.com")), { deletedAt: 5, deletedBy: "o" })); // players and other people can't
  for (const bad of [{ ...gone, deletedBy: "n" }, { ...gone, deletedAt: "x" }, { ...gone, game: "jotl" }, { ...gone, by: "n" }, { ...gone, extra: 1 }, { deletedAt: null, deletedBy: "pat" }]) await no(updateDoc(rec(run), bad));
  await yes(updateDoc(rec(run), gone)); await no(deleteDoc(rec(run)));
  for (const c of DATA) { await no(getDocs(collection(d, `parties/${PID}/${c}`))); await no(setDoc(at(d, c + "/late"), { by: "n" })); await yes(getDocs(collection(run, `parties/${PID}/${c}`))); }
  await no(getDocs(collection(d, `parties/${PID}/people`))); await no(deleteDoc(at(d, "notes/a"))); await yes(getDoc(rec(d))); await no(updateDoc(rec(d), back));
  const late = as("l", "late@example.com"), join = { role: "player", at: 1, invite: code }; await no(setDoc(at(late, "members/late@example.com"), join)); // the invite link is closed too
  await yes(updateDoc(rec(run), back)); assert.equal((await getDoc(at(d, "notes/a"))).data().title, "Kept"); await yes(setDoc(at(d, "notes/b"), { by: "n" })); await yes(setDoc(at(late, "members/late@example.com"), join));
});
