// Fresh-install check for the evidence and request store. No network, no Blob credentials:
// it runs in memory. Covers the canonical hash, the seed, the incoming test binding and the
// request flow (create, read v1, publish, read v2, reset).
// Run: node tools/demo-check.mjs   (exit 0 = pass)

import assert from "node:assert/strict";
import { EVIDENCE, canonicalJson, getVersion } from "../sites/outgoing-provider/lib/evidence.js";
import { RUNS } from "../sites/incoming-provider/lib/test-runs.js";
import { compileDrillPlan } from "../contract/handover-contract.js";
import { createRequest, deleteRequests, getRunbook, listRequests, publish, resetStore } from "../sites/outgoing-provider/lib/runbook-store.js";

delete process.env.BLOB_STORE_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;

// 1. Canonical JSON: keys sorted recursively, no whitespace.
assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: "x" }] }), '{"a":[{"c":"x","d":2}],"b":1}');

// 2. Seed shape: 6 items (3 runbooks, 3 records), every version hashed, 64 hex characters.
assert.equal(EVIDENCE.length, 6);
assert.equal(EVIDENCE.filter((item) => item.kind === "runbook").length, 3);
assert.equal(EVIDENCE.filter((item) => item.kind === "record").length, 3);
for (const item of EVIDENCE) {
  for (const entry of item.versions) {
    const row = await getVersion(item.id, entry.version);
    assert.match(row.hash, /^[0-9a-f]{64}$/, `${item.code} v${entry.version} hash`);
  }
}

// 3. Every stored incoming test run is bound to the exact outgoing version it tested. R-07 has
// none: the drill checks it, and its plan compiles from both R-07 versions.
for (const run of RUNS) {
  const item = EVIDENCE.find((entry) => entry.code === run.code);
  const served = await getVersion(item.id, run.runbookVersion);
  assert.equal(run.versionHash, served.hash, `${run.code} v${run.runbookVersion} test binding`);
}

// 4. Request flow, in memory.
const v1 = await getVersion("backup-restore", 1);
const v2 = await getVersion("backup-restore", 2);
await resetStore();
assert.equal((await getRunbook(undefined)).hash, v1.hash, "no reference reads v1");
const bad = await createRequest({ itemId: "not-an-item", note: "x" });
assert.equal(bad.ok, false, "unknown item refused");
const created = await createRequest({ itemId: "backup-restore", note: "check" });
assert.equal(created.ok, true);
const open = await getRunbook(created.reference);
assert.equal(open.version, 1, "an open request still reads v1");
assert.equal(open.reference, null);
const published = await publish(created.reference);
assert.equal(published.ok, true);
assert.equal(published.hash, v2.hash, "publish serves v2");
const read = await getRunbook(created.reference);
assert.equal(read.version, 2, "a published request reads v2");
assert.equal(read.hash, v2.hash, "a published request reads exactly v2");
assert.deepEqual(compileDrillPlan(v1.document).map((step) => step.op), ["SELECT_BACKUP", "VERIFY_INTEGRITY", "RESTORE_SNAPSHOT", "ASSERT_ROW_COUNT"], "v1 has no log replay");
assert.deepEqual(compileDrillPlan(v2.document).map((step) => step.op), ["SELECT_BACKUP", "VERIFY_INTEGRITY", "RESTORE_SNAPSHOT", "APPLY_TX_LOG", "ASSERT_ROW_COUNT"], "v2 adds the replay");
assert.equal((await getRunbook(undefined)).version, 1, "another visitor still reads v1");
assert.equal((await publish(created.reference)).ok, false, "publishing twice is refused");
const keep = await createRequest({ itemId: "backup-restore", note: "keep" });
assert.deepEqual(await deleteRequests([created.reference, "REQ-000000"]), { removed: [created.reference], missing: ["REQ-000000"] }, "only named requests are removed");
assert.deepEqual((await listRequests()).map((request) => request.reference), [keep.reference], "other requests stay");
const cleared = await resetStore();
assert.equal(cleared.mode, "memory");
assert.equal((await listRequests()).length, 0, "reset leaves no requests");


console.log(`demo check OK: ${EVIDENCE.length} items, ${RUNS.length} test runs bound, request flow passes (in memory).`);
