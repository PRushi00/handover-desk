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
    actions.register(BridgeActions.searchEvidenceAction());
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

  static searchEvidenceAction() {
    return {
      name: "search_evidence",
      description: "Search this provider's own evidence (runbook R-07 version 1 and the separate incident record INC-2026-041) for what a client or another provider needs. Ranked results, best first, each with the document id, the document's SHA-256 and the exact passage with its start and end offsets. Quote passages exactly as returned. Synthetic demo data. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string", minLength: 3, maxLength: 200, description: "What is needed, in plain words, such as the need from an evidence request." },
          limit: { type: "integer", minimum: 1, maximum: 5, description: "How many passages, 1 to 5 (default 3)." },
        },
        required: ["q"],
        additionalProperties: false,
      },
      execute: BridgeActions.searchEvidence,
    };
  }

  static async searchEvidence(args) {
    const url = new URL("../api/evidence/search", import.meta.url);
    url.searchParams.set("q", String(args?.q ?? ""));
    if (args?.limit) {
      url.searchParams.set("limit", String(args.limit));
    }
    const response = await fetch(url);
    // Refusals (400) come back as {ok: false, reason}: returned, not thrown.
    return response.json();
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
