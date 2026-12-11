// B2: the client's deterministic checks (Claim / Evidence / Verified), against the real seed.
import test from "node:test";
import assert from "node:assert/strict";
import { checkItem, parseIsoDate, readiness } from "../sites/client-desk/lib/validate.js";
import { recordedExtraction } from "../sites/client-desk/lib/recorded-extraction.js";
import { CLIENT_DEMO } from "../sites/client-desk/lib/demo-handover.js";
import { EVIDENCE, getVersion } from "../sites/outgoing-provider/lib/evidence.js";
import { RUNS } from "../sites/incoming-provider/lib/test-runs.js";
import { EXAMPLES, ORIGINS } from "../contract/handover-contract.js";
import { privateValues } from "./helpers.mjs";

const NOW = Date.UTC(2026, 11, 11, 10);
const RULES = CLIENT_DEMO.private;

async function served(id, version) {
  return { ...(await getVersion(id, version)), label: "demo", reference: null, fetchedAt: "2026-12-11T10:00:00.000Z", sourceOrigin: ORIGINS.outgoing };
}
// R-07 is checked by the signed recovery drill (Gate 2); the desk passes its result in the
// TestRun shape. These stand-ins carry the real v1/v2 hashes; the drill itself is tested in drill.test.mjs.
const DRILLS = [
  { code: "R-07", runbookVersion: 1, versionHash: (await getVersion("backup-restore", 1)).hash, testedOn: "2026-12-11", result: "fail", failedStep: "step 4 ASSERT_ROW_COUNT: missing_record" },
  { code: "R-07", runbookVersion: 2, versionHash: (await getVersion("backup-restore", 2)).hash, testedOn: "2026-12-11", result: "pass", failedStep: null },
];
const run = (code, version) => [...RUNS, ...DRILLS].find((entry) => entry.code === code && entry.runbookVersion === version) ?? null;

async function checkSeed(id, version, overrides = {}) {
  const doc = await served(id, version);
  return checkItem({
    served: doc,
    extraction: recordedExtraction(doc.code, version),
    testRun: run(doc.code, version),
    privateRules: RULES,
    now: NOW,
    extractionMode: "recorded",
    ...overrides,
  });
}

const failed = (result) => result.checks.filter((entry) => !entry.pass).map((entry) => entry.name);

test("R-07 v1: stale and the incoming drill fails (missing record), so it blocks", async () => {
  const result = await checkSeed("backup-restore", 1);
  assert.equal(result.status, "Claim");
  assert.equal(result.passes, false);
  assert.deepEqual(failed(result), ["recent", "independentTest"]);
  assert.match(result.checks.find((entry) => entry.name === "independentTest").reason, /ASSERT_ROW_COUNT: missing_record/);
  assert.equal(result.testRun.result, "fail");
});

test("R-07 v2: Verified by the incoming pass bound to this exact hash", async () => {
  const result = await checkSeed("backup-restore", 2);
  assert.equal(result.status, "Verified");
  assert.equal(result.passes, true);
  assert.equal(result.testRun.versionHash, result.hash);
  assert.deepEqual(Object.keys(result).sort(), Object.keys(EXAMPLES.itemResult).sort());
});

test("a test run of another version, or of other text, never verifies", async () => {
  const wrongVersion = await checkSeed("backup-restore", 2, { testRun: run("R-07", 1) });
  assert.equal(wrongVersion.status, "Evidence");
  assert.equal(wrongVersion.passes, false, "critical needs Verified");
  const otherText = await checkSeed("backup-restore", 2, { testRun: { ...run("R-07", 2), versionHash: "f".repeat(64) } });
  assert.match(otherText.checks.at(-1).reason, /different text/);
  assert.equal(otherText.status, "Evidence");
  const none = await checkSeed("backup-restore", 2, { testRun: null });
  assert.match(none.checks.at(-1).reason, /No incoming test run/);
});

test("quote must be verbatim in the fetched document, not just plausible", async () => {
  const extraction = { ...recordedExtraction("R-07", 2), source_quote: "Restore re-tested on 20 November 2026 against the current backup set." };
  const result = await checkSeed("backup-restore", 2, { extraction });
  assert.deepEqual(failed(result), ["quoteVerbatim"]);
  assert.equal(result.status, "Claim");
  const tooShort = await checkSeed("backup-restore", 2, { extraction: { ...extraction, source_quote: "Owner:" } });
  assert.ok(failed(tooShort).includes("quoteVerbatim"));
});

test("dates: invented, impossible and future dates fail", async () => {
  const base = recordedExtraction("R-07", 2);
  const invented = await checkSeed("backup-restore", 2, { extraction: { ...base, last_tested: "2026-11-21" } });
  assert.deepEqual(failed(invented), ["dateInSource"]);
  const impossible = await checkSeed("backup-restore", 2, { extraction: { ...base, last_tested: "2026-02-30" } });
  assert.ok(failed(impossible).includes("dateValid"));
  const future = await checkSeed("backup-restore", 2, { now: Date.UTC(2026, 10, 1) });
  assert.ok(failed(future).includes("dateValid"));
  assert.equal(parseIsoDate("2026-11-20"), Date.UTC(2026, 10, 20));
  assert.equal(parseIsoDate("20 Nov 2026"), null);
});

test("dates are measured against the client's private rules", async () => {
  const strict = { ...RULES, acceptanceRules: { ...RULES.acceptanceRules, maxTestAgeDays: 10 } };
  assert.ok(failed(await checkSeed("backup-restore", 2, { privateRules: strict })).includes("recent"));
  const earlyCutover = { ...RULES, cutoverDate: "2026-11-01" };
  assert.ok(failed(await checkSeed("backup-restore", 2, { privateRules: earlyCutover })).includes("beforeCutover"));
});

test("a changed document no longer matches its hash", async () => {
  const doc = await served("backup-restore", 2);
  const result = await checkItem({ served: { ...doc, document: `${doc.document} Extra line.` }, extraction: recordedExtraction("R-07", 2), testRun: run("R-07", 2), privateRules: RULES, now: NOW });
  assert.ok(failed(result).includes("integrity"));
  assert.notEqual(result.status, "Verified");
});

test("the reading must name this item and version", async () => {
  const result = await checkSeed("backup-restore", 2, { extraction: recordedExtraction("R-07", 1) });
  assert.ok(failed(result).includes("matchesVersion"));
  const empty = await checkSeed("backup-restore", 2, { extraction: undefined });
  assert.equal(empty.status, "Claim", "a missing reading never passes");
});

test("REC-01 access removal is Verified only by the client's own record", async () => {
  const verified = await checkSeed("access-removal", 1);
  assert.equal(verified.status, "Verified");
  assert.equal(verified.passes, true);
  const noLog = await checkSeed("access-removal", 1, { privateRules: { ...RULES, accessLog: RULES.accessLog.filter((entry) => !entry.confirms) } });
  assert.equal(noLog.status, "Evidence");
  assert.equal(noLog.passes, false);
  const tooEarly = await checkSeed("access-removal", 1, { privateRules: { ...RULES, accessLog: [{ date: "2026-11-30", entry: "x", confirms: "access-removal" }] } });
  assert.equal(tooEarly.passes, false, "a confirmation dated before the record does not count");
});

test("non-critical: Evidence passes; a Claim passes only as a named exception", async () => {
  const rotation = await checkSeed("credential-rotation", 1);
  assert.equal(rotation.status, "Evidence");
  assert.equal(rotation.passes, true);
  const register = await checkSeed("incident-register", 1);
  assert.equal(register.status, "Claim");
  assert.deepEqual(failed(register), ["ownerNamed"]);
  assert.equal(register.passes, false);
  assert.equal(register.needsException, true);
  const excepted = await checkSeed("incident-register", 1, { exception: { id: "incident-register", code: "REC-03", reason: "Owner named at cutover", confirmedAt: "2026-12-11T10:00:00Z" } });
  assert.equal(excepted.passes, true);
  assert.equal(excepted.needsException, false);
  assert.equal(excepted.status, "Claim", "an exception never upgrades the label");
});

test("readiness: v1 blocks; v2 plus the named exception is ready", async () => {
  const results = {};
  for (const item of EVIDENCE) {
    results[item.id] = await checkSeed(item.id, 1);
  }
  const before = readiness(results);
  assert.equal(before.ready, false);
  assert.deepEqual(before.blocking.map((entry) => entry.code), ["R-07", "REC-03"]);
  results["backup-restore"] = await checkSeed("backup-restore", 2);
  results["incident-register"] = await checkSeed("incident-register", 1, { exception: { id: "incident-register", code: "REC-03", reason: "x", confirmedAt: "t" } });
  assert.deepEqual(readiness(results), { ready: true, blocking: [] });
  assert.equal(readiness({}).blocking.length, 6);
});

test("C30: no result or reason carries a private value", async () => {
  const results = [];
  for (const item of EVIDENCE) {
    for (const entry of item.versions) {
      results.push(await checkSeed(item.id, entry.version));
    }
  }
  const text = JSON.stringify([results, readiness(Object.fromEntries(results.map((r) => [r.id, r])))]);
  for (const value of privateValues(RULES)) {
    assert.equal(text.includes(value), false, `private value leaked: ${value}`);
  }
  assert.doesNotMatch(text, /\b180\b/);
});
