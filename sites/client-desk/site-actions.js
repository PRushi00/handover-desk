// Registers the client desk's operations with its agent runtime. Only names in
// agent-manifest.json "actions.agentTools" become tools (website_<name>).
// Every action calls the same desk methods as the page's own buttons (lib/desk.js).
// "AI interprets. Code validates. Humans approve.": the model reads provider text and
// passes its reading to check_evidence; code decides the status; the visitor confirms
// exceptions and the approval in a dialog. Results never carry the client's private terms.
import { desk } from "./lib/desk.js";
import { EXCEPTION_STATUSES, ITEMS } from "./lib/handover-contract.js";

const IDS = ITEMS.map((item) => item.id);
const CODES = ITEMS.map((item) => item.code);

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_checklist",
      description: "Read this handover: its id, the organisations, the six required items with their status (Claim, Evidence, Verified or not checked), version, hash, whether each passes, exceptions and what still blocks approval. Labelled simulated demo data. The client's private terms are not included. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => desk.summary(),
    });
    actions.register({
      name: "fetch_evidence",
      description: "Read the outgoing provider's published evidence documents from its own site, after the visitor agrees on a card. Returns, per item: id, code, version, hash and the document text. Pass a reference such as REQ-XXXXXX to read what the provider published for that request. Sends no client data. Next: read each document and call check_evidence.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "string", enum: IDS }, minItems: 1, maxItems: 6, description: "Item ids to read; leave out for all six." },
          reference: { type: "string", minLength: 10, maxLength: 10, description: "A request reference REQ-XXXXXX from the outgoing provider, if any." },
        },
        additionalProperties: false,
      },
      execute: (args) => desk.fetchEvidence(args),
    });
    actions.register({
      name: "run_drill",
      description: "Ask the incoming provider to run its recovery drill on one version of runbook R-07 that fetch_evidence read, after the visitor agrees on a card. Code builds the drill plan from the outgoing provider's signed text; the incoming provider runs it on a disposable test database and signs the result. Returns pass or fail, the failed step and, on a fail, a structured evidenceRequest to route to the outgoing provider. Sends no client data.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          code: { type: "string", enum: ["R-07"], description: "The runbook the drill covers." },
          version: { type: "integer", minimum: 1, maximum: 99, description: "The version fetch_evidence read, such as 1 or 2." },
        },
        required: ["code", "version"],
        additionalProperties: false,
      },
      execute: (args) => desk.runDrill(args),
    });
    actions.register({
      name: "check_incoming_request",
      description: "Cross-check the evidence request the incoming provider's assistant returned ({kind, code, runbookVersion, need}) against the signed one in the drill result. Code compares them; a mismatch is refused and nothing is routed. On a match, route the need to outgoing_handover_network.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["evidence-request"], description: "Always evidence-request." },
          code: { type: "string", enum: ["R-07"], description: "The runbook code." },
          runbookVersion: { type: "integer", minimum: 1, maximum: 99, description: "The version drilled." },
          need: { type: "string", minLength: 1, maxLength: 200, description: "The need, as the incoming assistant returned it." },
        },
        required: ["kind", "code", "runbookVersion", "need"],
        additionalProperties: false,
      },
      execute: (args) => desk.checkIncomingRequest(args),
    });
    actions.register({
      name: "check_evidence",
      description: "Check your reading of each document from fetch_evidence. Code (not you) decides each item's status: it checks the quote word for word against the document, the date against the document and the client's private rules, the owner, and for runbooks the incoming provider's own test of that exact version (read after the visitor agrees on a card). Copy source_quote exactly from the document; never paraphrase. Returns each item's status, whether it passes, the failed checks and what blocks approval.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {
          extractions: {
            type: "array",
            minItems: 1,
            maxItems: 6,
            items: {
              type: "object",
              properties: {
                id: { type: "string", enum: IDS, description: "The item id from fetch_evidence." },
                version: { type: "integer", minimum: 1, maximum: 99, description: "The version from fetch_evidence." },
                last_tested: { type: "string", format: "date", description: "The test date (runbook) or record date (record) the document states, as YYYY-MM-DD." },
                owner: { type: "string", maxLength: 120, description: "The owner exactly as the document names it." },
                status: { type: "string", enum: ["tested", "recorded", "stated"], description: "What the document says happened." },
                source_quote: { type: "string", maxLength: 400, description: "One sentence copied exactly from the document that supports the date." },
              },
              required: ["id", "version", "last_tested", "owner", "status", "source_quote"],
              additionalProperties: false,
            },
            description: "One reading per document.",
          },
        },
        required: ["extractions"],
        additionalProperties: false,
      },
      execute: (args) => desk.checkEvidence(args, "model"),
    });
    actions.register({
      name: "accept_exception",
      description: "Accept one non-critical item that is still a Claim as a named exception, with the visitor's reason and the exception status (Missing, Refused, Disputed or Unverified; default Unverified). The visitor confirms in a dialog first. Refused for critical items and for items that already pass. It is listed on the receipt.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", enum: IDS.filter((id) => !ITEMS.find((item) => item.id === id).critical), description: "The non-critical item id." },
          reason: { type: "string", minLength: 1, maxLength: 200, description: "The visitor's reason, in their words." },
          status: { type: "string", enum: [...EXCEPTION_STATUSES], description: "Why it is an exception: Missing (not supplied), Refused (the provider declined), Disputed, or Unverified (only a Claim). Default Unverified." },
        },
        required: ["id", "reason"],
        additionalProperties: false,
      },
      execute: (args) => desk.addException(args),
    });
    actions.register({
      name: "approve_handover",
      description: "Approve the final versioned handover. Irreversible: the visitor confirms in a dialog that shows every version and hash. Refused unless every item passes and each version and hash equals the checked one (take them from get_checklist; a hash may be its first 12 characters). Code then has the bank's key and this browser's approver key sign it and verifies the receipt; if signing fails nothing is approved. Call only when the visitor asks to approve. Returns the handover id and decision time; the signed receipt is on the page.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {
          acceptedVersions: {
            type: "array",
            minItems: 6,
            maxItems: 6,
            items: {
              type: "object",
              properties: {
                code: { type: "string", enum: CODES, description: "The item code." },
                version: { type: "integer", minimum: 1, maximum: 99, description: "The checked version." },
                hash: { type: "string", minLength: 12, maxLength: 64, description: "The checked hash, or its first 12 characters." },
              },
              required: ["code", "version", "hash"],
              additionalProperties: false,
            },
            description: "All six items with the version and hash being approved.",
          },
        },
        required: ["acceptedVersions"],
        additionalProperties: false,
      },
      execute: (args) => desk.approve(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
