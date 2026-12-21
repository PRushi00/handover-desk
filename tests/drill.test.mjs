// Gate 2: the incoming provider's recovery drill (contract: DrillPlan -> DrillResult).
// Real node:sqlite in memory, real Ed25519 signatures with throwaway test keys.
import test from "node:test";
import assert from "node:assert/strict";
import { runDrill, execute } from "../sites/incoming-provider/lib/drill.js";
import handler, { rateLimited } from "../sites/incoming-provider/api/drill.js";
import { getVersion } from "../sites/outgoing-provider/lib/evidence.js";
import { attachSignature } from "../sites/outgoing-provider/lib/signing.js";
import { DRILL_LIMITS, EXAMPLES, ORIGINS, compileDrillPlan, verifyPayload } from "../contract/handover-contract.js";
import { call, testKeys } from "./helpers.mjs";

const keys = await testKeys();
const other = await testKeys(); // a key nobody pinned
const opts = { keyJson: keys.incoming.keyJson, pins: keys.outgoing.pins };

async function plan(version, signWith = keys.outgoing.keyJson) {
  const served = await attachSignature({ label: "demo", reference: null, ...(await getVersion("backup-restore", version)) }, signWith);
  return { kind: "drill-plan", schemaVersion: 1, code: "R-07", runbookVersion: version, versionHash: served.hash, document: served.document, signedManifest: served.signedManifest, steps: compileDrillPlan(served.document) };
}

test("v1 fails: the snapshot restore leaves record 103 missing; signed; evidence request", async () => {
  const { status, body } = await runDrill(await plan(1), opts);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(EXAMPLES.drillResult).sort());
  assert.equal(body.result, "fail");
  assert.equal(body.failure.reason, "missing_record");
  assert.equal(body.failure.op, "ASSERT_ROW_COUNT");
  assert.match(body.failure.detail, /record 103 is missing/);
  assert.deepEqual(body.assertions, [{ step: 4, expected: 3, actual: 2, pass: false }]);
  assert.deepEqual(body.log.map((e) => [e.op, e.ok, e.rows]), [["SELECT_BACKUP", true, 0], ["VERIFY_INTEGRITY", true, 0], ["RESTORE_SNAPSHOT", true, 2], ["ASSERT_ROW_COUNT", false, 2]]);
  assert.deepEqual(body.evidenceRequest, { kind: "evidence-request", code: "R-07", runbookVersion: 1, versionHash: body.versionHash, need: "Procedure for transaction-log replay after snapshot restore", failedOp: "ASSERT_ROW_COUNT" });
  const { signature, ...unsigned } = body;
  assert.deepEqual(await verifyPayload(keys.incoming.pins, unsigned, signature), { ok: true });
  assert.equal((await verifyPayload(other.incoming.pins, unsigned, signature)).ok, false, "only the pinned key verifies");
});

test("v2 passes: the transaction-log replay brings record 103 back", async () => {
  const { status, body } = await runDrill(await plan(2), opts);
  assert.equal(status, 200);
  assert.equal(body.result, "pass");
  assert.equal(body.failure, null);
  assert.equal(body.evidenceRequest, null);
  assert.deepEqual(body.assertions, [{ step: 5, expected: 3, actual: 3, pass: true }]);
  assert.equal(body.versionHash, (await getVersion("backup-restore", 2)).hash);
});

test("authorisation: unsigned, tampered or unpinned manifests are 403", async () => {
  const unsigned = await plan(1, undefined);
  unsigned.signedManifest = { manifest: {}, signature: {} };
  assert.equal((await runDrill(unsigned, opts)).status, 403);
  const tampered = await plan(1);
  tampered.signedManifest.manifest.docHash = "0".repeat(64);
  const t = await runDrill(tampered, opts);
  assert.equal(t.status, 403);
  assert.match(t.body.reason, /payloadHash/);
  const foreign = await plan(1, other.outgoing.keyJson); // same keyId, another key
  assert.match((await runDrill(foreign, opts)).body.reason, /does not verify/);
  const renamed = await plan(1);
  renamed.signedManifest.signature.keyId = "someone-else";
  assert.match((await runDrill(renamed, opts)).body.reason, /not pinned/);
});

test("409: a document or hash that differs from the signed manifest", async () => {
  const doc = await plan(1);
  doc.document = doc.document.replace("Restore the base backup snapshot", "Restore the base backup snapshot and replay the transaction log");
  const d = await runDrill(doc, opts);
  assert.deepEqual([d.status, d.body.field], [409, "document"]);
  const hash = await plan(1);
  hash.versionHash = "a".repeat(64);
  assert.deepEqual([(await runDrill(hash, opts)).status, (await runDrill(hash, opts)).body.field], [409, "versionHash"]);
  const swapped = await plan(2);
  swapped.runbookVersion = 1;
  assert.equal((await runDrill(swapped, opts)).status, 409, "a v2 manifest cannot pass as v1");
});

test("422: spans that do not match, and plans that differ from the runbook's own steps", async () => {
  const span = await plan(1);
  span.steps[2].source.start += 7;
  assert.equal((await runDrill(span, opts)).status, 422);
  const quote = await plan(1);
  quote.steps[2].source.quote = "Replay the transaction log.";
  assert.equal((await runDrill(quote, opts)).status, 422);
  // Attach a replay to the real restore span: the cheat that would make v1 pass.
  const added = await plan(1);
  added.steps.splice(3, 0, { ...added.steps[2], op: "APPLY_TX_LOG" });
  const a = await runDrill(added, opts);
  assert.equal(a.status, 422);
  assert.match(a.body.reason, /differs from the runbook's own steps/);
  const dropped = await plan(1);
  dropped.steps.pop();
  assert.equal((await runDrill(dropped, opts)).status, 422, "the record-count check cannot be dropped");
  const reordered = await plan(1);
  [reordered.steps[1], reordered.steps[2]] = [reordered.steps[2], reordered.steps[1]];
  assert.equal((await runDrill(reordered, opts)).status, 422);
  // Matching normalises case, whitespace and punctuation; the stored quote is not replaced.
  const loose = await plan(1);
  loose.steps[0].source.quote = loose.steps[0].source.quote.toUpperCase().replace(".", " ");
  assert.equal((await runDrill(loose, opts)).status, 200);
});

test("400: only allow-listed operations and exact arguments; never raw SQL", async () => {
  const sql = await plan(1);
  sql.steps[0] = { op: "RAW_SQL", args: { sql: "DROP TABLE accounts" }, source: sql.steps[0].source };
  const r = await runDrill(sql, opts);
  assert.deepEqual([r.status, r.body.field], [400, "steps[0].op"]);
  const arg = await plan(1);
  arg.steps[3].args = { expected: 3, sql: "x" };
  assert.equal((await runDrill(arg, opts)).status, 400);
  const extra = { ...(await plan(1)), sql: "SELECT 1" };
  assert.deepEqual([(await runDrill(extra, opts)).status, (await runDrill(extra, opts)).body.field], [400, "sql"]);
  const many = await plan(1);
  many.steps = Array(DRILL_LIMITS.maxSteps + 1).fill(many.steps[0]);
  assert.equal((await runDrill(many, opts)).status, 400);
});

test("execute: order and backup rules are enforced by the drill itself", () => {
  const src = { start: 0, end: 1, quote: "x" };
  assert.equal(execute([{ op: "RESTORE_SNAPSHOT", args: {}, source: src }]).failure.reason, "no_backup_selected");
  assert.equal(execute([{ op: "SELECT_BACKUP", args: { backupId: "BK-1" }, source: src }]).failure.reason, "no_backup_selected");
  const order = execute([{ op: "SELECT_BACKUP", args: { backupId: "BK-2026-11-30-NIGHTLY" }, source: src }, { op: "RESTORE_SNAPSHOT", args: {}, source: src }]);
  assert.equal(order.failure.reason, "step_order");
  assert.equal(execute([{ op: "APPLY_TX_LOG", args: {}, source: src }]).failure.reason, "step_order");
  assert.equal(execute([], Date.now() - DRILL_LIMITS.timeoutMs - 1).result, "pass");
});

test("handler: preflight for the client only, 405, 413, bad JSON, rate limit", async () => {
  const pre = await call(handler, { method: "OPTIONS", origin: ORIGINS.client });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers["access-control-allow-origin"], ORIGINS.client);
  assert.match(pre.headers["access-control-allow-methods"], /POST/);
  assert.equal((await call(handler, { method: "OPTIONS", origin: "https://evil.example" })).statusCode, 403);
  assert.equal((await call(handler, { method: "GET", origin: ORIGINS.client })).statusCode, 405);
  const big = await call(handler, { method: "POST", origin: ORIGINS.client, body: { kind: "drill-plan", pad: "x".repeat(DRILL_LIMITS.maxBodyBytes) } });
  assert.equal(big.statusCode, 413);
  assert.equal((await call(handler, { method: "POST", origin: ORIGINS.client, body: "{not json" })).statusCode, 400);
  const now = Date.now();
  for (let i = 0; i < DRILL_LIMITS.perInstancePerMinute; i += 1) assert.equal(rateLimited("203.0.113.9", now), false);
  assert.equal(rateLimited("203.0.113.9", now), true, "the 21st in a minute is limited");
  assert.equal(rateLimited("203.0.113.9", now + 61000), false, "the window slides");
});
