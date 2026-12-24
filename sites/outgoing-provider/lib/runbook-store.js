// The outgoing provider's correction requests and the evidence version each one reads.
//
// Synthetic demo data, labelled as such (organiser rule C23). The evidence itself (3 runbooks,
// 3 records, their versions and hashes) is in lib/evidence.js. This file only holds requests.
//
// Storage (step 4 of the scenario: the provider changes its evidence after another origin's
// request, and the state must outlive one serverless invocation):
//   - On Vercel: ONE private Vercel Blob object, state.json, in the store connected to this
//     project. The connection injects BLOB_STORE_ID; the SDK signs in with the function OIDC token. No secret is read here.
//   - Local dev and the proof: no token, so the state lives in process memory. It is lost on
//     restart, which is fine for a local run.
// The choice (Blob, not Neon) and why are recorded in the Dev loop section of the notes.
//
// This module is loaded by the write window in the browser too, so nothing here may touch
// process, Node built-ins or Blob at import time. Blob is imported inside the functions.

import { DEMO_LABEL, EVIDENCE, getVersion } from "./evidence.js";

export { DEMO_LABEL };

import { ITEMS } from "./items.js";

export { ITEMS };

const BLOB_PATH = "handover-outgoing/state.json";
const LOCAL = (globalThis.__handoverOutgoing ??= { doc: null });
const CLEAN_STATE = () => ({ requests: {} });
const WRITE_TRIES = 8;

function useBlob() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

/**
 * Load the provider's state: {requests: {REF: {...}}}. Only "not found" counts as empty; any
 * other failed read throws, so a write can never replace stored requests it did not see.
 *
 * :return: {state, onlyIf}: the state, and the put option that saves over this version only.
 */
async function loadState() {
  if (!useBlob()) {
    return { state: (LOCAL.doc ??= CLEAN_STATE()) };
  }
  const { get } = await import("@vercel/blob");
  // useCache false: read the latest write, not a cached copy from before a publish.
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result) {
    return { state: CLEAN_STATE(), onlyIf: { allowOverwrite: false } };
  }
  if (result.statusCode !== 200) {
    throw new Error(`The stored requests could not be read (${result.statusCode}).`);
  }
  // A compressed answer (from about 1 KB) has a weak ETag, W/"...", which ifMatch never accepts.
  return { state: JSON.parse(await new Response(result.stream).text()), onlyIf: { ifMatch: result.blob.etag.replace(/^W\//, "") } };
}

/**
 * Save the provider's state.
 *
 * :param doc: The whole state object.
 * :param onlyIf: The put option from loadState, or an unconditional overwrite.
 */
async function saveState(doc, onlyIf = { allowOverwrite: true }) {
  if (!useBlob()) {
    LOCAL.doc = doc;
    return;
  }
  const { put } = await import("@vercel/blob");
  await put(BLOB_PATH, JSON.stringify(doc), {
    access: "private",
    contentType: "application/json",
    cacheControlMaxAge: 0,
    ...onlyIf,
  });
}

/**
 * Change the stored state without losing another visitor's change made at the same moment: when
 * the file changed since it was read, read it again and decide again.
 *
 * :param change: Changes the state it is given and returns the answer. Runs once per try.
 * :return: The answer of the change that was saved (or changed nothing), or {ok: false, reason}.
 */
async function updateState(change) {
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    if (tries) {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 * tries));
    }
    const { state, onlyIf } = await loadState();
    const before = JSON.stringify(state);
    const answer = await change(state);
    if (JSON.stringify(state) === before) {
      return answer;
    }
    try {
      await saveState(state, onlyIf);
      return answer;
    } catch (error) {
      if (!(await isConflict(error))) {
        throw error;
      }
    }
  }
  return { ok: false, reason: "Too many people are writing at this moment, so nothing was saved. Please try again." };
}

/** Another writer got there first: file changed, created or (by a reset) deleted. The SDK has no class for the last two. */
async function isConflict(error) {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  return error instanceof BlobPreconditionFailedError || /This blob already exists|The specified key does not exist/.test(error.message);
}

/**
 * The runbook a caller gets. Without a reference, or with one that has not been published,
 * the caller gets version 1. Each request has its own published version, so one visitor's
 * publish does not change what another visitor reads.
 *
 * :param reference: The request reference from the write, such as REQ-A1B2C3, or undefined.
 * :return: The runbook version (code, version, publishedOn, items, hash), with the reference it was read under.
 */
export async function getRunbook(reference) {
  const { state } = await loadState();
  const request = reference ? state.requests[reference] : undefined;
  const published = Boolean(request && request.status === "published");
  // Requests published before versions were stored have no publishedVersion: they read v2.
  const version = published ? (request.publishedVersion ?? 2) : 1;
  return {
    label: DEMO_LABEL,
    reference: published ? reference : null,
    ...(await getVersion("backup-restore", version)),
  };
}

/**
 * The evidence a caller may read (contract: EvidenceSet / EvidenceVersion). Version 1 of
 * every item is public. A later version is served only under the reference the provider
 * published it for, so one visitor's publish never changes what another visitor reads.
 *
 * :param query: {id?, version?, reference?}, already format-checked by the handler.
 * :return: {status, body}: 200 EvidenceSet or EvidenceVersion, or 404 {ok: false, reason}.
 */
export async function getEvidence({ id, version, reference } = {}) {
  const request = reference ? (await loadState()).state.requests[reference] : undefined;
  const published = request && request.status === "published" ? request : undefined;
  const current = (itemId) => (published?.itemId === itemId ? (published.publishedVersion ?? 2) : 1);
  const serve = async (itemId, number) => ({ label: DEMO_LABEL, reference: number > 1 ? reference : null, ...(await getVersion(itemId, number)) });
  if (id === undefined) {
    const items = [];
    for (const item of EVIDENCE) {
      items.push(await serve(item.id, current(item.id)));
    }
    return { status: 200, body: { label: DEMO_LABEL, reference: published ? reference : null, items } };
  }
  if (!(await getVersion(id, version)) || version > current(id)) {
    return { status: 404, body: { ok: false, reason: version > 1 ? `Version ${version} of ${id} is not published for this reference.` : `No version ${version} of ${id}.`, field: "version" } };
  }
  return { status: 200, body: await serve(id, version) };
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
  const note = String(request.note ?? "").slice(0, 200);
  return updateState((state) => {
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
    return { ok: true, reference };
  });
}

/**
 * The open and published requests, for the provider's own page.
 *
 * :return: The requests, newest first.
 */
export async function listRequests() {
  const { state } = await loadState();
  return Object.values(state.requests)
    .reverse()
    .map((request) => ({ ...request }));
}

/**
 * The provider publishes the next evidence version for one request.
 *
 * :param reference: The request's reference.
 * :return: {ok: true, version, hash, reference} or {ok: false, reason}.
 */
export async function publish(reference) {
  return updateState(async (state) => {
    const request = state.requests[reference];
    if (!request) {
      return { ok: false, reason: `No request ${reference}.` };
    }
    if (request.status === "published") {
      return { ok: false, reason: `${reference} is already published.` };
    }
    const version = 2;
    const served = await getVersion(request.itemId, version);
    request.status = "published";
    request.publishedVersion = version;
    request.publishedHash = served.hash;
    return { ok: true, version, hash: served.hash, reference };
  });
}

/**
 * Remove named requests only (test clean-up of its own synthetic requests). Others stay.
 *
 * :param references: REQ-XXXXXX references the caller created.
 * :return: {removed: [...], missing: [...]}.
 */
export async function deleteRequests(references) {
  const answer = await updateState((state) => {
    const removed = [];
    const missing = [];
    for (const reference of references) {
      if (/^REQ-[0-9A-F]{6}$/.test(reference) && state.requests[reference]) {
        delete state.requests[reference];
        removed.push(reference);
      } else {
        missing.push(reference);
      }
    }
    return { removed, missing };
  });
  if (answer.reason) {
    throw new Error(answer.reason);
  }
  return answer;
}

/**
 * Demo reset: delete every blob in the provider's store, then write the clean state
 * (no requests). Locally it resets the in-memory state only.
 *
 * :return: {mode: "blob" | "memory", deleted} with the number of blobs removed.
 */
export async function resetStore() {
  if (!useBlob()) {
    LOCAL.doc = CLEAN_STATE();
    return { mode: "memory", deleted: 0 };
  }
  const { list, del } = await import("@vercel/blob");
  let deleted = 0;
  let cursor;
  do {
    const page = await list({ cursor, limit: 100 });
    if (page.blobs.length > 0) {
      await del(page.blobs.map((blob) => blob.url));
      deleted += page.blobs.length;
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  await saveState(CLEAN_STATE());
  return { mode: "blob", deleted };
}

function randomHex(length) {
  const bytes = new Uint8Array(length / 2);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}
