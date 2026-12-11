// Registers this site's operations with the agent runtime, for the provider's own assistant
// on this page. Only the names in agent-manifest.json "actions.agentTools" become tools.
// get_runbook is a read. request_runbook_update is shared by the bridge only (see
// bridge/bridge-actions.js), so the page has no action of that name.
// Publishing is deliberately not an action: only the provider's operator publishes, from
// the page's own button.
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getRunbookAction());
  }

  static getRunbookAction() {
    return {
      name: "get_runbook",
      description: "Read the backup restore runbook's current version, its owner, its last test date and its quote, labelled as simulated demo data. Pass a reference such as REQ-XXXXXX to read the version published for that request. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          reference: {
            type: "string",
            description: "A request reference such as REQ-XXXXXX, if the client gave one.",
          },
        },
        additionalProperties: false,
      },
      execute: (args) => App.page.getRunbook(args.reference),
    };
  }
}

export const registerActions = SiteActions.registerActions;
