// The one action this incoming provider shares with other agent sites: its own test run.
// The bridge loads this file in a hidden frame on this origin. Read only.
import { getTestRun } from "../lib/test-runs.js";

class BridgeActions {
  // Exact origins, with the port, of the sites allowed to call this read.
  static CALLERS = [
    "http://127.0.0.1:8080",
    "https://handover-client-desk.vercel.app",
  ];

  static registerActions(actions) {
    actions.register(BridgeActions.getTestRunAction());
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

export const registerActions = BridgeActions.registerActions;
