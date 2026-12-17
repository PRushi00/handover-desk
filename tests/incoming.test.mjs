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

test("R-07 has no stored run any more: it is checked by the signed drill", () => {
  for (const version of [1, 2]) {
    const { status, body } = findTestRun("R-07", version, (version === 1 ? v1 : v2).hash);
    assert.equal(status, 404);
    assert.match(body.reason, /recovery drill/);
  }
});

test("R-03 v1 passes, bound to its hash; another hash is 409", async () => {
  const r03 = await getVersion("payment-failover", 1);
  const { status, body } = findTestRun("R-03", 1, r03.hash);
  assert.equal(status, 200);
  assert.equal(body.result, "pass");
  assert.equal(body.versionHash, r03.hash);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(EXAMPLES.testRun).sort());
  const other = findTestRun("R-03", 1, v2.hash);
  assert.equal(other.status, 409);
  assert.equal(other.body.field, "versionHash");
});

test("refusals: record code, unknown version, missing version, bad hash", () => {
  assert.equal(findTestRun("REC-01", 1).status, 400);
  assert.equal(findTestRun("R-03", 2).status, 404);
  assert.equal(findTestRun("R-07", undefined).status, 400, "never defaults to latest");
  assert.equal(findTestRun("R-07", "0").status, 400);
  assert.equal(findTestRun("R-07", 1, "XYZ").status, 400);
  assert.equal(getTestRun({ code: "R-03" }).ok, false, "the action refuses by returning");
});

test("GET /api/test-run: CORS only for the client desk", async () => {
  const ok = await call(handler, { query: { code: "R-03", version: "1" }, origin: ORIGINS.client });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers["access-control-allow-origin"], ORIGINS.client);
  assert.equal(ok.headers.vary, "Origin");
  const other = await call(handler, { query: { code: "R-03", version: "1" }, origin: "https://evil.example" });
  assert.equal(other.headers["access-control-allow-origin"], undefined);
  const post = await call(handler, { method: "POST", origin: ORIGINS.client });
  assert.equal(post.statusCode, 405);
  const missing = await call(handler, { query: { code: "R-07", version: "9" } });
  assert.equal(missing.statusCode, 404);
});

test("explain_drill_result: plain words and the structured request from short fields only", async () => {
  const { explainDrillResult } = await import("../sites/incoming-provider/lib/explain.js");
  const args = { code: "R-07", runbookVersion: 1, versionHashPrefix: v1.hash.slice(0, 12), failedStep: 4, failedOp: "ASSERT_ROW_COUNT", reason: "missing_record", need: "Procedure for transaction-log replay after snapshot restore" };
  const out = explainDrillResult(args);
  assert.match(out.explanation, /failed at step 4 \(ASSERT_ROW_COUNT\)/);
  assert.deepEqual(out.evidenceRequest, { kind: "evidence-request", code: "R-07", runbookVersion: 1, need: args.need });
  assert.equal(explainDrillResult({ ...args, versionHashPrefix: v1.hash }).field, "versionHashPrefix", "no full hash or document");
  const over = explainDrillResult({ ...args, versionHashPrefix: v1.hash.slice(0, 13) });
  assert.ok(over.explanation.includes(`(hash ${v1.hash.slice(0, 12)}…)`), "a model's 13-character copy is accepted and cut to 12");
  assert.equal(explainDrillResult({ ...args, failedOp: "RAW_SQL" }).field, "failedOp");
  assert.equal(explainDrillResult({ ...args, need: "" }).field, "need");
});
