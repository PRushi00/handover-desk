// Keyless mode: the whole scenario without an AI key and without any model request. Each AI
// turn is replaced by a RECORDED output, labelled on screen (KEYLESS_LABEL); everything else is
// the real code: the provider reads, the incoming drill, the ranked search, the provider's own
// write window, the signatures and every check. Consent cards still apply.
// The page's buttons call these steps in order (frontend). The operator's publish of v2 stays a
// human click on the outgoing provider's own site.
import { ITEMS, KEYLESS_LABEL, RECORDED_EXTRACTION_LABEL } from "./handover-contract.js";
import { desk } from "./desk.js";
import { recordedExtraction } from "./recorded-extraction.js";

const MODE_KEY = "handover-desk:keyless";
const OUTGOING_BRIDGE = "bridge/action-bridge.html";

/** What the incoming provider's assistant replied in a recorded run (its explain_drill_result turn). */
export const RECORDED_INCOMING_REPLY = Object.freeze({ kind: "evidence-request", code: "R-07", need: "Procedure for transaction-log replay after snapshot restore" });

function refuse(reason, field) {
  return { ok: false, reason, field };
}

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// The runtime's BYOK storage keys (runtime/byok.js), read only to choose the default.
function hasSavedKey() {
  try {
    const profiles = JSON.parse(globalThis.localStorage?.getItem("nsweb-byok-profiles-v1") || "null")?.profiles ?? [];
    return profiles.some((p) => p?.key) || Boolean(globalThis.sessionStorage?.getItem("nsweb-byok-tab-key")) || Boolean(globalThis.localStorage?.getItem("nsweb-byok-key"));
  } catch {
    return false;
  }
}

export const keyless = {
  label: KEYLESS_LABEL,

  /**
   * True while the page runs in keyless mode (kept across reloads in this browser). Default:
   * on for a visitor with no saved AI key, so the steps work without setup; off once they set it off.
   */
  get active() {
    const mode = storage()?.getItem(MODE_KEY);
    return mode ? mode === "on" : !hasSavedKey();
  },
  on() {
    storage()?.setItem(MODE_KEY, "on");
    return { ok: true, active: true, label: KEYLESS_LABEL };
  },
  off() {
    storage()?.setItem(MODE_KEY, "off");
    return { ok: true, active: false };
  },

  /** Step 1: read all six items from the outgoing provider (consent card). */
  readEvidence() {
    return desk.fetchEvidence();
  },

  /** Steps 2 and 7: the incoming drill on R-07 vN (consent card; real drill, signed). */
  runDrill(version) {
    return desk.runDrill({ code: "R-07", version });
  },

  /**
   * Step 3: the incoming assistant's turn is the RECORDED reply; code then cross-checks it with
   * the signed EvidenceRequest in the drill result (a mismatch is refused, as with a model).
   */
  explainDrill(version) {
    const reply = { ...RECORDED_INCOMING_REPLY, runbookVersion: version };
    const checked = desk.checkIncomingRequest(reply, "recorded");
    return checked.ok ? { ...checked, recordedReply: reply, label: KEYLESS_LABEL } : checked;
  },

  /** Step 5: the outgoing provider's real ranked search for the signed need (no new card). */
  async searchOutgoing(version) {
    const need = desk.state.drills?.[`R-07@v${version}`]?.evidenceRequest?.need;
    if (!need) {
      return refuse("Run the drill first: there is no signed evidence request to search for.", "version");
    }
    const origin = desk.state.outgoing.origin;
    if (!(await desk.ask(origin, desk.state.outgoing.name, `Search the outgoing provider's evidence for: ${need}. No client data is sent.`))) {
      return refuse("The visitor declined contact with the outgoing provider. Nothing was searched.", "consent");
    }
    const url = new URL("/api/evidence/search", origin);
    url.searchParams.set("q", need);
    const { status, body } = await desk.getJson(url);
    return status === 200 ? { ...body, need } : refuse(body?.reason ?? `The outgoing provider answered ${status}.`, "provider");
  },

  /**
   * Step 4: the correction request, through the outgoing provider's own write window (a popup on
   * its origin where the visitor checks the request and confirms). Returns its reference.
   */
  async requestCorrection(version) {
    const need = desk.state.drills?.[`R-07@v${version}`]?.evidenceRequest?.need;
    if (!need) {
      return refuse("Run the drill first: there is no signed evidence request to send.", "version");
    }
    const sent = desk.correctionRequest("backup-restore", version);
    if (sent) {
      return refuse(`The correction request for R-07 version ${version} was already sent (${sent.reference.replace(/-/g, "")}). Nothing was sent again.`, "duplicate");
    }
    const { ActionBridgeClient } = await import("../runtime/action-transport.js");
    const client = new ActionBridgeClient(new URL(OUTGOING_BRIDGE, `${desk.state.outgoing.origin}/`).href, desk.state.outgoing.name);
    try {
      await client.connect(true);
      const answer = await client.request("execute", {
        name: "request_runbook_update",
        args: { itemId: "backup-restore", note: `Evidence request from the incoming drill: ${need}`.slice(0, 200) },
        requestId: `keyless-${globalThis.crypto.randomUUID()}`,
      });
      if (!answer?.ok || !answer.reference) {
        return refuse(answer?.reason ?? "The provider's window returned no reference.", "provider");
      }
      desk.noteResponse({ origin: desk.state.outgoing.origin, kind: "correction-request", reference: answer.reference, itemId: "backup-restore", version });
      return { ok: true, reference: answer.reference, summary: answer.summary ?? null };
    } catch (error) {
      return refuse(`${String(error?.message ?? error)} Nothing was sent.`, "provider");
    } finally {
      client.dispose();
    }
  },

  /** Step 6 (after the operator publishes): read what the provider published for the reference. */
  readPublished(reference) {
    return desk.fetchEvidence({ ids: ["backup-restore"], reference });
  },

  /** Check the latest fetched version of every item with the RECORDED extractions (code checks them live). */
  async checkAll() {
    const extractions = [];
    for (const item of ITEMS) {
      const versions = Object.values(desk.state.fetched).filter((served) => served.code === item.code).map((served) => served.version);
      const latest = Math.max(0, ...versions);
      const recorded = latest ? recordedExtraction(item.code, latest) : null;
      if (!recorded) {
        return refuse(`${item.code} has no fetched document with a recorded reading. Read the evidence first.`, "extractions");
      }
      extractions.push(recorded);
    }
    const checked = await desk.checkEvidence({ extractions }, "recorded");
    return checked.results ? { ...checked, label: RECORDED_EXTRACTION_LABEL } : checked;
  },

  /** A named exception (the page confirms first). */
  acceptException(args) {
    return desk.addException(args);
  },

  /** Approve what was checked (the page confirms first); signed by the bank and this browser. */
  approve() {
    return desk.approve(desk.approvalArgs());
  },
};
