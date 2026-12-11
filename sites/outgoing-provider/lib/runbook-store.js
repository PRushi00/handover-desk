// The outgoing provider's handover evidence and its requests.
//
// Synthetic demo data, labelled as such (organiser rule C23). Every value here is invented
// for the Handover Desk scenario. Nothing is a real provider record.
//
// State is kept in memory. That is enough for the local proof, and it is lost when the
// process restarts. A public deploy on Vercel needs durable storage (Vercel Blob, Edge
// Config or a Marketplace store), recorded in the Dev loop section of the notes.

export const DEMO_LABEL = "Simulated demo data for the Handover Desk scenario. Not a real provider record.";

export const ITEMS = {
  "backup-restore": {
    title: "Backup restore runbook",
    owner: "Outgoing service lead (demo)",
  },
};

// Version 1: the stale runbook step 1 of the scenario submits. Last test is 14 months old.
const RUNBOOK_V1 = {
  version: 1,
  publishedOn: "2025-10-02",
  items: [
    {
      id: "backup-restore",
      title: ITEMS["backup-restore"].title,
      owner: ITEMS["backup-restore"].owner,
      lastTestedOn: "2025-10-14",
      quote: "Restore tested on the staging copy; a full restore takes about 4 hours.",
    },
  ],
};

// Version 2: the corrected runbook the provider publishes after the client's request (step 4).
const RUNBOOK_V2 = {
  version: 2,
  publishedOn: "2026-12-10",
  items: [
    {
      id: "backup-restore",
      title: ITEMS["backup-restore"].title,
      owner: ITEMS["backup-restore"].owner,
      lastTestedOn: "2026-11-20",
      quote: "Restore re-tested on 20 Nov 2026 against the current backup set; completed in 3 hours 40 minutes.",
    },
  ],
};

const state = globalThis.__handoverOutgoing ??= {
  requests: new Map(),
};

/**
 * The runbook a caller gets. Without a reference, or with one that has not been published,
 * the caller gets version 1. Each request has its own published version, so one visitor's
 * publish does not change what another visitor reads.
 *
 * :param reference: The request reference from the write, such as REQ-A1B2C3, or undefined.
 * :return: The runbook data, with the reference it was read under.
 */
export function getRunbook(reference) {
  const request = reference ? state.requests.get(reference) : undefined;
  const published = request && request.status === "published";
  return {
    label: DEMO_LABEL,
    reference: published ? reference : null,
    ...structuredClone(published ? RUNBOOK_V2 : RUNBOOK_V1),
  };
}

/**
 * Record a corrective request from a visitor. It changes no runbook until the provider
 * publishes it.
 *
 * :param request: {itemId, note}, already validated by the caller.
 * :return: {ok: true, reference} or {ok: false, reason}.
 */
export function createRequest(request) {
  if (!Object.hasOwn(ITEMS, request.itemId)) {
    return { ok: false, reason: `Unknown item "${request.itemId}". Known items: ${Object.keys(ITEMS).join(", ")}.` };
  }
  const note = String(request.note ?? "").slice(0, 200);
  const reference = `REQ-${randomHex(6)}`;
  state.requests.set(reference, {
    reference,
    itemId: request.itemId,
    note,
    status: "open",
    createdOn: new Date().toISOString().slice(0, 10),
  });
  return { ok: true, reference };
}

/**
 * The open and published requests, for the provider's own page.
 *
 * :return: The requests, newest first.
 */
export function listRequests() {
  return [...state.requests.values()].reverse().map((request) => ({ ...request }));
}

/**
 * The provider publishes runbook version 2 for one request.
 *
 * :param reference: The request's reference.
 * :return: {ok: true, version} or {ok: false, reason}.
 */
export function publish(reference) {
  const request = state.requests.get(reference);
  if (!request) {
    return { ok: false, reason: `No request ${reference}.` };
  }
  if (request.status === "published") {
    return { ok: false, reason: `${reference} is already published.` };
  }
  request.status = "published";
  return { ok: true, version: RUNBOOK_V2.version, reference };
}

function randomHex(length) {
  const bytes = new Uint8Array(length / 2);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}
