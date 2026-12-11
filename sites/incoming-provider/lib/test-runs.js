// The incoming provider's own test runs of the backup restore runbook.
// Synthetic demo data, labelled as such (organiser rule C23).
// Scenario step 2: the test of runbook v1 fails at a named step. Step 5: the test of v2 passes.

export const DEMO_LABEL = "Simulated demo data for the Handover Desk scenario. Not a real test record.";

const RUNS = {
  1: {
    runbookVersion: 1,
    testedOn: "2026-12-08",
    result: "fail",
    failedStep: "Step 3: verify restore against the current backup set",
    detail: "The runbook's restore test is dated 14 months earlier, and it does not name the backup set to verify against. The restore could not be checked as written.",
  },
  2: {
    runbookVersion: 2,
    testedOn: "2026-12-10",
    result: "pass",
    failedStep: null,
    detail: "All steps passed against the current backup set. Restore completed in the time the corrected runbook states.",
  },
};

/**
 * The test run for one runbook version.
 *
 * :param version: 1 or 2, or undefined for the latest run.
 * :return: The test run, labelled as demo data.
 */
export function getTestRun(version) {
  const key = version === undefined ? 2 : Number(version);
  const run = RUNS[key];
  if (!run) {
    return { ok: false, reason: `No test run for runbook version ${version}. Known versions: 1, 2.` };
  }
  return { label: DEMO_LABEL, ...structuredClone(run) };
}
