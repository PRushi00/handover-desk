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
      description: "Read this incoming provider's own test run of the backup restore runbook: the runbook version, the test date, the result and the failed step if any, labelled as simulated demo data. Pass runbookVersion 1 or 2. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {
          runbookVersion: {
            type: "integer",
            enum: [1, 2],
            description: "The runbook version to read the test of.",
          },
        },
        additionalProperties: false,
      },
      execute: (args) => getTestRun(args?.runbookVersion),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
