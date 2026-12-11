// Registers the incoming provider's page operations. Only names in agent-manifest.json
// "actions.agentTools" become tools. get_test_run reads this site's own test runs.
import { getTestRun } from "./lib/test-runs.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_test_run",
      description: "Read this incoming provider's own test run of the backup restore runbook: the runbook version, the test date, the result and the failed step if any, labelled as simulated demo data. Pass runbookVersion 1 or 2. Changes nothing.",
      effect: "read",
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
    });
  }
}

export const registerActions = SiteActions.registerActions;
