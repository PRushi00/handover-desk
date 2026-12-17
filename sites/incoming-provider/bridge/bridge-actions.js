// The actions this incoming provider shares with other agent sites: its own test run, and an
// explanation of its own drill result. The bridge loads this file in a hidden frame on this origin. Read only.
import { getTestRun } from "../lib/test-runs.js";
import { explainDrillResult } from "../lib/explain.js";

export class BridgeActions {
  // Exact origins, with the port, of the sites allowed to call this read.
  static CALLERS = [
    "http://127.0.0.1:8080",
    "https://handover-client-desk.vercel.app",
  ];

  static registerActions(actions) {
    actions.register(BridgeActions.getTestRunAction());
    actions.register(BridgeActions.explainAction());
  }

  static getTestRunAction() {
    return {
      name: "get_test_run",
      description: "Read this incoming provider's own test run of one runbook version: R-07 backup restore, R-03 payment-run failover or R-11 identity recovery. Returns the version tested, the hash of the exact text tested, the test date, pass or fail and the failed step, labelled as simulated demo data. Pass versionHash to check the run was on exactly that text. Records have no test runs. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {
          code: {
            type: "string",
            enum: ["R-07", "R-03", "R-11"],
            description: "The runbook code.",
          },
          runbookVersion: {
            type: "integer",
            minimum: 1,
            maximum: 99,
            description: "The runbook version to read the test of, such as 1 or 2.",
          },
          versionHash: {
            type: "string",
            minLength: 64,
            maxLength: 64,
            description: "Optional: the 64-character hash of the version the client read.",
          },
        },
        required: ["code", "runbookVersion"],
        additionalProperties: false,
      },
      execute: (args) => getTestRun(args),
    };
  }
}

// The same definition is registered on the page (site-actions.js imports it).
BridgeActions.explainAction = () => ({
  name: "explain_drill_result",
  description: "Explain one of this provider's recovery-drill failures in plain words and return the structured evidence request {kind, code, runbookVersion, need}, from the short fields the client passes (code, version, hash prefix, failed step and operation, reason, need). The signed request inside the drill result stays authoritative. Changes nothing.",
  effect: "read",
  availability: "bridge",
  callerOrigins: BridgeActions.CALLERS,
  inputSchema: {
    type: "object",
    properties: {
      code: { type: "string", enum: ["R-07"], description: "The runbook drilled." },
      runbookVersion: { type: "integer", minimum: 1, maximum: 99, description: "The version drilled." },
      versionHashPrefix: { type: "string", minLength: 12, maxLength: 16, description: "First 12 hex characters of the version hash (up to 16 accepted; the first 12 are used)." },
      failedStep: { type: "integer", minimum: 1, maximum: 12, description: "The drill step that failed." },
      failedOp: { type: "string", enum: ["SELECT_BACKUP", "VERIFY_INTEGRITY", "RESTORE_SNAPSHOT", "APPLY_TX_LOG", "ASSERT_ROW_COUNT"], description: "The operation that failed." },
      reason: { type: "string", enum: ["missing_record", "integrity_failed", "no_backup_selected", "step_order"], description: "Why it failed." },
      need: { type: "string", minLength: 1, maxLength: 200, description: "The need from the signed evidence request, word for word." },
    },
    required: ["code", "runbookVersion", "versionHashPrefix", "failedStep", "failedOp", "reason", "need"],
    additionalProperties: false,
  },
  execute: (args) => explainDrillResult(args),
});

export const registerActions = BridgeActions.registerActions;
