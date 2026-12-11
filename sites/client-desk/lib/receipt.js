// Approval checks and the Handover Receipt. Pure: no fetch, no DOM, no clock.
// Contract: ApproveArgs, HandoverException, Receipt. The receipt names private fields
// (privateFieldsNotSent) but never their values.
import { ITEMS, LIMITS_LINE, PRIVATE_FIELDS, RECORDED_EXTRACTION_LABEL } from "./handover-contract.js";
import { readiness } from "./validate.js";

const RECEIPT_LABEL = "Simulated demo data for the Handover Desk scenario. Fictional bank and providers.";

function refuse(reason, field) {
  return { ok: false, reason, field };
}

/**
 * The read-only check behind accept_exception and the page's exception button.
 *
 * :param handover: The ClientHandover.
 * :param args: {id, reason}.
 * :return: {ok: true, item} or a Refusal.
 */
export function reviewException(handover, args) {
  const item = ITEMS.find((entry) => entry.id === args?.id);
  const reason = typeof args?.reason === "string" ? args.reason.trim() : "";
  if (handover.receipt) {
    return refuse("This handover is already approved. Nothing can change.", "id");
  }
  if (!item) {
    return refuse(`Unknown item "${args?.id}".`, "id");
  }
  if (item.critical) {
    return refuse(`${item.code} is critical: it must be Verified, never accepted as an exception.`, "id");
  }
  const result = handover.results?.[item.id];
  if (!result) {
    return refuse(`${item.code} has not been checked yet.`, "id");
  }
  if (!result.needsException) {
    return refuse(`${item.code} does not need an exception (${result.status}${result.passes ? ", already passes" : ""}).`, "id");
  }
  if (reason.length < 1 || reason.length > 200) {
    return refuse("Give the exception a reason of 1 to 200 characters.", "reason");
  }
  return { ok: true, item: { id: item.id, code: item.code, status: result.status, reason } };
}

/**
 * The read-only check behind approve_handover and the page's approve button (C38: the
 * dialog shows exactly these arguments). Hashes may be given in full or by their first 12+
 * characters; the receipt always records the full hash.
 *
 * :param handover: The ClientHandover.
 * :param args: ApproveArgs {acceptedVersions: [{code, version, hash}]}.
 * :return: {ok: true, acceptedVersions (full hashes)} or a Refusal.
 */
export function reviewApproval(handover, args) {
  if (handover.receipt) {
    return refuse(`Handover ${handover.handoverId} is already approved.`, "acceptedVersions");
  }
  const state = readiness(handover.results);
  if (!state.ready) {
    return refuse(`Not ready: ${state.blocking.map((entry) => `${entry.code} ${entry.reason}`).join(" ")}`, "acceptedVersions");
  }
  const given = Array.isArray(args?.acceptedVersions) ? args.acceptedVersions : [];
  const accepted = [];
  for (const item of ITEMS) {
    const matches = given.filter((entry) => entry?.code === item.code);
    const result = handover.results[item.id];
    if (matches.length !== 1) {
      return refuse(`Name ${item.code} exactly once in acceptedVersions.`, "acceptedVersions");
    }
    const { version, hash } = matches[0];
    const prefix = typeof hash === "string" ? hash.toLowerCase() : "";
    if (version !== result.version || prefix.length < 12 || !result.hash.startsWith(prefix)) {
      return refuse(`${item.code}: the checked version is ${result.version} with hash ${result.hash.slice(0, 12)}…; the approval names another.`, "acceptedVersions");
    }
    accepted.push({ id: item.id, code: item.code, version: result.version, hash: result.hash });
  }
  if (given.length !== ITEMS.length) {
    return refuse("acceptedVersions names an item that is not in this handover.", "acceptedVersions");
  }
  return { ok: true, acceptedVersions: accepted };
}

/**
 * For each item checked at more than one version: the earliest and the final reading.
 *
 * :param handover: The ClientHandover.
 * :return: The receipt's diff rows.
 */
export function buildDiff(handover) {
  const side = (result) => ({
    version: result.version,
    hash: result.hash,
    quote: result.quote,
    testResult: result.testRun?.result ?? null,
    failedStep: result.testRun?.failedStep ?? null,
  });
  const rows = [];
  for (const item of ITEMS) {
    const final = handover.results?.[item.id];
    const first = (handover.history?.[item.id] ?? []).find((entry) => entry.version !== final?.version);
    if (final && first) {
      rows.push({ code: item.code, from: side(first), to: side(final) });
    }
  }
  return rows;
}

/**
 * The Handover Receipt. Call only after reviewApproval returned ok.
 *
 * :param handover: The ClientHandover.
 * :param acceptedVersions: From reviewApproval.
 * :param decidedAt: ISO time of the visitor's confirm.
 * :return: The Receipt.
 */
export function buildReceipt(handover, acceptedVersions, decidedAt) {
  const exceptionFor = (id) => handover.exceptions.find((entry) => entry.id === id)?.reason ?? null;
  const modes = new Set(ITEMS.map((item) => handover.results[item.id].extractionMode));
  const mode = modes.size > 1 ? "mixed" : [...modes][0];
  return {
    kind: "handover-receipt",
    schemaVersion: 1,
    label: RECEIPT_LABEL,
    handoverId: handover.handoverId,
    service: handover.service,
    organisations: { client: handover.bank, outgoing: { ...handover.outgoing }, incoming: { ...handover.incoming } },
    decision: { outcome: "accepted", decidedAt, by: "client, confirmed in the browser" },
    acceptedVersions: acceptedVersions.map((entry) => ({ ...entry })),
    items: ITEMS.map((item) => {
      const result = handover.results[item.id];
      return {
        id: item.id,
        code: item.code,
        critical: item.critical,
        status: result.status,
        version: result.version,
        hash: result.hash,
        quote: result.quote,
        sourceOrigin: result.provenance.sourceOrigin,
        fetchedAt: result.provenance.fetchedAt,
        testRun: result.testRun ? { ...result.testRun, sourceOrigin: handover.incoming.origin } : null,
        exception: exceptionFor(item.id),
      };
    }),
    diff: buildDiff(handover),
    exceptions: handover.exceptions.map((entry) => ({ ...entry })),
    providerResponses: handover.providerResponses.map((entry) => ({ ...entry })),
    extraction: { mode, label: mode === "model" ? null : RECORDED_EXTRACTION_LABEL },
    privateFieldsNotSent: [...PRIVATE_FIELDS],
    limits: LIMITS_LINE,
  };
}
