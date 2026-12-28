import test from "node:test";
import assert from "node:assert/strict";
import * as Save from "../js/savecode.js";
import { save } from "./fixtures.js";

test("a code decodes back to the same campaign", async () => {
  const code = await Save.encode(save);
  assert.match(code, /^GHT1\./);
  assert.deepEqual(await Save.decode(code.replace(/(.{60})/g, "$1\n")), save);
  assert.deepEqual(await Save.decode(JSON.stringify(save)), save);
  assert.equal(Save.count(save), 8);
});
test("anything that can't be restored is refused", async () => {
  const bad = c => Save.decode(JSON.stringify({ ...save, collections: { ...save.collections, ...c } }));
  await assert.rejects(Save.decode("hello"));
  await assert.rejects(Save.decode((await Save.encode(save)).slice(0, -20)));
  await assert.rejects(Save.decode('{"app":"other","collections":{}}'));
  await assert.rejects(bad({ notes: { "a/b": {} } }));
  await assert.rejects(bad({ notes: { "..": {} } }));
  await assert.rejects(bad({ notes: { a: "text" } }));
  await assert.rejects(bad({ party: { other: {} } }));
});
test("differences finds changed, missing and extra records", () => {
  const stored = structuredClone(save.collections);
  assert.deepEqual(Save.differences(save, stored, true), []);
  stored.ledger.a1.delta = 2; delete stored.townrecords.e1; stored.notes.extra = {};
  assert.deepEqual(Save.differences(save, stored, false), ["ledger/a1", "townrecords/e1"]);
  assert.deepEqual(Save.differences(save, stored, true), ["ledger/a1", "notes/extra", "townrecords/e1"]);
});
test("a code from before characters existed says nothing about them", async () => {
  const old = await Save.decode(await Save.encode(save));
  assert.equal("characters" in old.collections, false);
  assert.deepEqual(Save.differences(old, { ...structuredClone(save.collections), characters: { c1: { name: "Robin" } } }, true), []);
});
test("characters are saved, checked and counted", async () => {
  const now = { ...save, collections: { ...save.collections, characters: { c1: { name: "Robin", by: "a", editedBy: "b" } } } };
  const back = await Save.decode(await Save.encode(now));
  assert.deepEqual(back, now); assert.equal(Save.count(back), 9); assert.equal(Save.authors(back).b, 1);
  assert.deepEqual(Save.differences(back, { ...save.collections, characters: {} }, false), ["characters/c1"]);
  await assert.rejects(Save.decode(JSON.stringify({ ...save, collections: { ...save.collections, characters: { c1: "text" } } })));
});
