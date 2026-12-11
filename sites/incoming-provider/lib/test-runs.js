// The incoming provider's own test runs of the outgoing provider's runbooks.
// Synthetic demo data, labelled as such (organiser rule C23).
// Each run is bound to the exact version it tested, by that version's SHA-256 (versionHash).
// The hashes are literal here because this site is static. They must equal the outgoing
// provider's hashes (sites/outgoing-provider/lib/evidence.js); tools/demo-check.mjs fails if they drift.
// Gate 2: R-07 has no stored run. It is checked by the real recovery drill (lib/drill.js,
// POST /api/drill). R-03 and R-11 keep these labelled simulated runs.

import { RUNBOOK_CODES } from "./handover-contract.js";

export const DEMO_LABEL = "Simulated demo data for the Handover Desk scenario. Not a real test record.";

export const RUNS = [
  {
    code: "R-03",
    runbookVersion: 1,
    versionHash: "2e53b32385d8fef895ce495175334d09b8402968bb92bca52cd4c99c35ba6f7b",
    testedOn: "2026-12-09",
    result: "pass",
    failedStep: null,
    detail: "Failover to the secondary gateway completed within the runbook's stated time.",
  },
  {
    code: "R-11",
    runbookVersion: 1,
    versionHash: "3610c57244331a97a9d708bfc42d261d2e4878e3bf578866ec59ed213d1d40b2",
    testedOn: "2026-12-09",
    result: "pass",
    failedStep: null,
    detail: "Directory rebuild from the offline copy completed within the runbook's stated time.",
  },
];

/**
 * The incoming provider's test run of one runbook version (contract: TestRun).
 * Refusals are returned, not thrown. The version is required: never "latest".
 *
 * :param code: R-07, R-03 or R-11.
 * :param version: The runbook version tested (integer).
 * :param versionHash: Optional. When given, the run counts only if it tested exactly this hash.
 * :return: {status, body}: 200 TestRun, or 400/404/409 {ok: false, reason, field}.
 */
export function findTestRun(code, version, versionHash) {
  if (!RUNBOOK_CODES.includes(code)) {
    return refuse(400, `Unknown runbook code "${code}". Known: ${RUNBOOK_CODES.join(", ")}. Records have no test runs.`, "code");
  }
  const runbookVersion = Number(version);
  if (!Number.isInteger(runbookVersion) || runbookVersion < 1) {
    return refuse(400, "The version is a whole number from 1.", "version");
  }
  if (versionHash !== undefined && !/^[0-9a-f]{64}$/.test(versionHash)) {
    return refuse(400, "The versionHash is 64 lowercase hex characters.", "versionHash");
  }
  if (code === "R-07") {
    return refuse(404, "R-07 has no stored test run: it is checked by the incoming provider's recovery drill (POST /api/drill), signed and bound to the version hash.", "code");
  }
  const run = RUNS.find((entry) => entry.code === code && entry.runbookVersion === runbookVersion);
  if (!run) {
    return refuse(404, `No test run for ${code} version ${runbookVersion}.`, "version");
  }
  if (versionHash !== undefined && versionHash !== run.versionHash) {
    return refuse(409, `The test of ${code} version ${runbookVersion} was run on different text (hash ${run.versionHash.slice(0, 12)}…), so it does not count for this one.`, "versionHash");
  }
  return { status: 200, body: { label: DEMO_LABEL, ...structuredClone(run) } };
}

/**
 * The same, for agent actions: the TestRun or the refusal.
 */
export function getTestRun(args = {}) {
  return findTestRun(args.code, args.runbookVersion, args.versionHash).body;
}

function refuse(status, reason, field) {
  return { status, body: { ok: false, reason, field } };
}
