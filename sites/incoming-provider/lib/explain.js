// The incoming assistant's restatement of one drill result, from short, model-safe fields the
// client passes (never the document or a signature). Pure code: it explains the failure in plain
// words and returns the structured request. The SIGNED EvidenceRequest inside the DrillResult
// stays the authoritative copy; the client cross-checks this one against it.
import { DRILL_OPS } from "./handover-contract.js";

const REASONS = {
  missing_record: "after the restore, a record that should be there was missing, so the runbook does not bring all data back",
  integrity_failed: "the restored data did not match what the backup should hold",
  no_backup_selected: "the runbook never selects a backup the test catalog knows",
  step_order: "the runbook does its steps in an order that cannot work",
};

/**
 * :param args: {code, runbookVersion, versionHashPrefix (12 hex; up to 16 accepted, first 12 used), failedStep, failedOp, reason, need}.
 * :return: {label, explanation, evidenceRequest {kind, code, runbookVersion, need}, authoritative} or a Refusal.
 */
export function explainDrillResult(args = {}) {
  const { code, runbookVersion, versionHashPrefix, failedStep, failedOp, reason, need } = args;
  const bad = (field, why) => ({ ok: false, reason: why, field });
  if (code !== "R-07") return bad("code", "The drill covers R-07 only.");
  if (!Number.isInteger(runbookVersion) || runbookVersion < 1) return bad("runbookVersion", "runbookVersion is a whole number from 1.");
  if (typeof versionHashPrefix !== "string" || !/^[0-9a-f]{12,16}$/.test(versionHashPrefix)) return bad("versionHashPrefix", "versionHashPrefix is the first 12 hex characters of the version hash.");
  // Models often copy one or two extra characters; never the full hash.
  const prefix = versionHashPrefix.slice(0, 12);
  if (!Number.isInteger(failedStep) || failedStep < 1 || failedStep > 12) return bad("failedStep", "failedStep is the drill step number, 1 to 12.");
  if (!DRILL_OPS.includes(failedOp)) return bad("failedOp", `failedOp is one of ${DRILL_OPS.join(", ")}.`);
  if (!Object.hasOwn(REASONS, reason)) return bad("reason", `reason is one of ${Object.keys(REASONS).join(", ")}.`);
  if (typeof need !== "string" || need.trim().length < 1 || need.length > 200) return bad("need", "need is the signed request's need, 1 to 200 characters.");
  return {
    label: "Simulated demo data. The incoming provider's restatement; the signed EvidenceRequest in the drill result is authoritative.",
    explanation: `Our recovery drill of ${code} version ${runbookVersion} (hash ${prefix}…) failed at step ${failedStep} (${failedOp}): ${REASONS[reason]}. To pass, the outgoing provider's runbook needs: ${need.trim()}.`,
    evidenceRequest: { kind: "evidence-request", code, runbookVersion, need: need.trim() },
    authoritative: "signed EvidenceRequest in the DrillResult",
  };
}
