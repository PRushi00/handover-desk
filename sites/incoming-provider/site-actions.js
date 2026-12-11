// Registers the incoming provider's page operations. Only names in agent-manifest.json
// "actions.agentTools" become tools. get_test_run reads this site's own test runs.
import { getTestRun } from "./lib/test-runs.js";
import { BridgeActions } from "./bridge/bridge-actions.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_test_run",
      description: "Read this incoming provider's own test run of one runbook version: R-07 backup restore, R-03 payment-run failover or R-11 identity recovery. Returns the version tested, the hash of the exact text tested, the test date, pass or fail and the failed step, labelled as simulated demo data. Pass versionHash to check the run was on exactly that text. Records have no test runs. Changes nothing.",
      effect: "read",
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
    });
    const { availability, callerOrigins, ...explain } = BridgeActions.explainAction();
    actions.register(explain);
  }
}

export const registerActions = SiteActions.registerActions;
