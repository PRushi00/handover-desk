// B1: the incoming provider's test run, bound to the exact outgoing version hash.
import test from "node:test";
import assert from "node:assert/strict";
import { findTestRun, getTestRun } from "../sites/incoming-provider/lib/test-runs.js";
import handler from "../sites/incoming-provider/api/test-run.js";
import { getVersion } from "../sites/outgoing-provider/lib/evidence.js";
import { EXAMPLES, ORIGINS } from "../contract/handover-contract.js";
import { call } from "./helpers.mjs";

const v1 = await getVersion("backup-restore", 1);
const v2 = await getVersion("backup-restore", 2);

test("R-07 v1 fails at Recovery completion, bound to the v1 hash", () => {
  const { status, body } = findTestRun("R-07", "1", v1.hash);
  assert.equal(status, 200);
  assert.equal(body.result, "fail");
  assert.equal(body.failedStep, "Recovery completion");
  assert.equal(body.versionHash, v1.hash);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(EXAMPLES.testRun).sort());
});

test("R-07 v2 passes, bound to the v2 hash", () => {
  const { status, body } = findTestRun("R-07", 2, v2.hash);
  assert.equal(status, 200);
  assert.equal(body.result, "pass");
  assert.equal(body.failedStep, null);
  assert.equal(body.versionHash, v2.hash);
});

test("a run never counts for other text: v1 run asked with the v2 hash is 409", () => {
  const { status, body } = findTestRun("R-07", 1, v2.hash);
  assert.equal(status, 409);
  assert.equal(body.ok, false);
  assert.equal(body.field, "versionHash");
});

test("refusals: record code, unknown version, missing version, bad hash", () => {
  assert.equal(findTestRun("REC-01", 1).status, 400);
  assert.equal(findTestRun("R-03", 2).status, 404);
  assert.equal(findTestRun("R-07", undefined).status, 400, "never defaults to latest");
  assert.equal(findTestRun("R-07", "0").status, 400);
  assert.equal(findTestRun("R-07", 1, "XYZ").status, 400);
  assert.equal(getTestRun({ code: "R-07" }).ok, false, "the action refuses by returning");
});

test("GET /api/test-run: CORS only for the client desk", async () => {
  const ok = await call(handler, { query: { code: "R-07", version: "1" }, origin: ORIGINS.client });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers["access-control-allow-origin"], ORIGINS.client);
  assert.equal(ok.headers.vary, "Origin");
  const other = await call(handler, { query: { code: "R-07", version: "1" }, origin: "https://evil.example" });
  assert.equal(other.headers["access-control-allow-origin"], undefined);
  const post = await call(handler, { method: "POST", origin: ORIGINS.client });
  assert.equal(post.statusCode, 405);
  const missing = await call(handler, { query: { code: "R-07", version: "9" } });
  assert.equal(missing.statusCode, 404);
});
