import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stamped } from "../tools/stamp.mjs";

test("the version in index.html matches the scripts and the stylesheet", async () => {
  const html = (await readFile(new URL("../index.html", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.ok(html === await stamped(), "A script or the stylesheet has changed. Run: npm run stamp");
});
