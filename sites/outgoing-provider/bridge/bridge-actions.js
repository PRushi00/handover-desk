// The actions this provider shares with other agent sites, through its action bridge.
// The bridge loads this file in a hidden frame on this origin when a partner's assistant
// asks. Only names in agent-manifest.json "actions.agentTools" reach a partner's agents.
// Nothing here may read the page or depend on one visitor's state.
import { WriteWindow } from "./write-window.js";

class BridgeActions {
  // Exact origins, with the port, of the sites allowed to call these actions. Never "*"
  // for the write. The client desk runs on 127.0.0.1:8080 in the local proof.
  static CALLERS = [
    "http://127.0.0.1:8080",
    "https://handover-client-desk.vercel.app",
    
  ];

  static registerActions(actions) {
    actions.register(BridgeActions.getRunbookAction());
    actions.register(WriteWindow.definition());
  }

  static getRunbookAction() {
    return {
      name: "get_runbook",
      description: "Read the backup restore runbook's current version, its owner, its last test date and its quote, labelled as simulated demo data. Pass a reference such as REQ-XXXXXX to read the version published for that request. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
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
      execute: BridgeActions.getRunbook,
    };
  }

  static async getRunbook(args) {
    const url = new URL("../api/runbook", import.meta.url);
    if (args && args.reference) {
      url.searchParams.set("reference", args.reference);
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The provider's runbook answered ${response.status}.`);
    }
    return response.json();
  }
}

export const registerActions = BridgeActions.registerActions;
