// The incoming provider's own test runs of the outgoing provider's runbooks.
// Synthetic demo data, labelled as such (organiser rule C23).
// Each run is bound to the exact version it tested, by that version's SHA-256 (versionHash).
// The hashes are literal here because this site is static. They must equal the outgoing
// provider's hashes (sites/outgoing-provider/lib/evidence.js); tools/demo-check.mjs fails if they drift.
// Scenario step 2: the test of R-07 v1 fails at a named step. Step 5: the test of R-07 v2 passes.

export const DEMO_LABEL = "Simulated demo data for the Handover Desk scenario. Not a real test record.";

export const RUNS = [
  {
    code: "R-07",
    runbookVersion: 1,
    versionHash: "2f2a02e5caf0c9419e679163973c846219d5961899ab225cee6b5837f44addec",
    testedOn: "2026-12-08",
    result: "fail",
    failedStep: "Recovery completion",
    detail: "The runbook's last restore test is dated 14 months earlier and does not state the time by which recovery must finish. The step could not be confirmed as written.",
  },
  {
    code: "R-07",
    runbookVersion: 2,
    versionHash: "a12acc093d4423cb3a5c03aec12ca35d7f668d3751ccbfe155a069bcf42a0327",
    testedOn: "2026-12-10",
    result: "pass",
    failedStep: null,
    detail: "All steps passed against the current backup set. Restore completed in the time the corrected runbook states.",
  },
  {
    code: "R-03",
    runbookVersion: 1,
    versionHash: "0fc4a2082f75d5ab73efe6eedb5df9cb271ee42a0169760e51ae4c9172660377",
    testedOn: "2026-12-09",
    result: "pass",
    failedStep: null,
    detail: "Failover to the secondary gateway completed within the runbook's stated time.",
  },
  {
    code: "R-11",
    runbookVersion: 1,
    versionHash: "3c13aff8a99d85011dcadc468cd4d625911df48a93bdc0d0a3be953287d2fe7c",
    testedOn: "2026-12-09",
    result: "pass",
    failedStep: null,
    detail: "Directory rebuild from the offline copy completed within the runbook's stated time.",
  },
];

/**
 * The test run for one runbook version of the backup restore runbook (R-07).
 *
 * :param version: 1 or 2, or undefined for the latest run.
 * :return: The test run, labelled as demo data, with the hash of the version it tested.
 */
export function getTestRun(version) {
  const runbookVersion = version === undefined ? 2 : Number(version);
  const run = RUNS.find((entry) => entry.code === "R-07" && entry.runbookVersion === runbookVersion);
  if (!run) {
    return { ok: false, reason: `No test run for runbook version ${version}. Known versions: 1, 2.` };
  }
  return { label: DEMO_LABEL, ...structuredClone(run) };
}
