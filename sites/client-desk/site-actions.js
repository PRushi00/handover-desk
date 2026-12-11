// Registers the client desk's operations with its agent runtime.
// Only names in agent-manifest.json "actions.agentTools" become tools.
// get_checklist is a read of this desk's own private checklist. It changes nothing, and
// its data never goes to a partner: the desk's instructions and the partner rules say so,
// and the request text is the only thing a partner receives.
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getChecklistAction());
  }

  static getChecklistAction() {
    return {
      name: "get_checklist",
      description: "Read this desk's exit checklist: the exit items and their status, labelled as simulated demo data. The client's private terms are not included. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getChecklist(),
    };
  }
}

export const registerActions = SiteActions.registerActions;
