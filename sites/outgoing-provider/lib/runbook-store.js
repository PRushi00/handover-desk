// The outgoing provider's handover evidence and its requests.
//
// Synthetic demo data, labelled as such (organiser rule C23). Every value here is invented
// for the Handover Desk scenario. Nothing is a real provider record.
//
// Storage (step 4 of the scenario: the provider changes its evidence after another origin's
// request, and the state must outlive one serverless invocation):
//   - On Vercel: ONE private Vercel Blob object, state.json, in the store connected to this
//     project. The connection injects BLOB_STORE_ID; the SDK signs in with the function OIDC token. No secret is read here.
//   - Local dev and the proof: no token, so the state lives in process memory. It is lost on
//     restart, which is fine for a local run.
// The choice (Blob, not Neon) and why are recorded in the Dev loop section of the notes.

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

const BLOB_PATH = "handover-outgoing/state.json";
const LOCAL = (globalThis.__handoverOutgoing ??= { doc: null });

function useBlob() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

/**
 * Load the provider's state: {requests: {REF: {...}}}.
 *
 * :return: The state object. An empty one when nothing is stored yet.
 */
async function loadState() {
  if (!useBlob()) {
    return LOCAL.doc ?? { requests: {} };
  }
  const { get } = await import("@vercel/blob");
  // useCache false: read the latest write, not a cached copy from before a publish.
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200) {
    return { requests: {} };
  }
  return JSON.parse(await new Response(result.stream).text());
}

/**
 * Save the provider's state.
 *
 * :param doc: The whole state object.
 */
async function saveState(doc) {
  if (!useBlob()) {
    LOCAL.doc = doc;
    return;
  }
  const { put } = await import("@vercel/blob");
  await put(BLOB_PATH, JSON.stringify(doc), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

/**
 * The runbook a caller gets. Without a reference, or with one that has not been published,
 * the caller gets version 1. Each request has its own published version, so one visitor's
 * publish does not change what another visitor reads.
 *
 * :param reference: The request reference from the write, such as REQ-A1B2C3, or undefined.
 * :return: The runbook data, with the reference it was read under.
 */
export async function getRunbook(reference) {
  const state = await loadState();
  const request = reference ? state.requests[reference] : undefined;
  const published = Boolean(request && request.status === "published");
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
export async function createRequest(request) {
  if (!Object.hasOwn(ITEMS, request.itemId)) {
    return { ok: false, reason: `Unknown item "${request.itemId}". Known items: ${Object.keys(ITEMS).join(", ")}.` };
  }
  const state = await loadState();
  const note = String(request.note ?? "").slice(0, 200);
  let reference = `REQ-${randomHex(6)}`;
  while (state.requests[reference]) {
    reference = `REQ-${randomHex(6)}`;
  }
  state.requests[reference] = {
    reference,
    itemId: request.itemId,
    note,
    status: "open",
    createdOn: new Date().toISOString().slice(0, 10),
  };
  await saveState(state);
  return { ok: true, reference };
}

/**
 * The open and published requests, for the provider's own page.
 *
 * :return: The requests, newest first.
 */
export async function listRequests() {
  const state = await loadState();
  return Object.values(state.requests)
    .reverse()
    .map((request) => ({ ...request }));
}

/**
 * The provider publishes runbook version 2 for one request.
 *
 * :param reference: The request's reference.
 * :return: {ok: true, version} or {ok: false, reason}.
 */
export async function publish(reference) {
  const state = await loadState();
  const request = state.requests[reference];
  if (!request) {
    return { ok: false, reason: `No request ${reference}.` };
  }
  if (request.status === "published") {
    return { ok: false, reason: `${reference} is already published.` };
  }
  request.status = "published";
  await saveState(state);
  return { ok: true, version: RUNBOOK_V2.version, reference };
}

function randomHex(length) {
  const bytes = new Uint8Array(length / 2);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}
