// POST /api/sign-approval: the bank's organisational signature over one ApprovalEvent
// (contract: SignApprovalRequest). Same origin only. The server signs only when the evidence
// verifies against the desk's OWN pins (every accepted version signed by the outgoing provider
// with that hash; the R-07 drill passed, signed, on the accepted hash), so the organisational
// key never signs an approval of unsigned or failing evidence. No private client fields exist
// in the event (C30). Key: Vercel env CLIENT_SIGNING_KEY (sensitive; never printed or logged).
import { CLIENT_ORIGINS, ITEMS, KEY_IDS, SIGN_APPROVAL_LIMITS, checkEvidenceClaims, signPayload } from "../lib/handover-contract.js";
import { RECEIPT_PINS } from "../lib/pinned-keys.js";

const hits = new Map(); // caller -> request times in the last minute (this instance only)

// shortcut: per-instance memory, so the limit resets on a cold start; upgrade to a shared store if abuse appears.
function rateLimited(key, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < 60000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > SIGN_APPROVAL_LIMITS.perInstancePerMinute;
}

function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => key in value);
}

/**
 * Check the request body. Returns a refusal {status, reason, field} or null.
 *
 * :param body: The parsed SignApprovalRequest.
 * :param now: Server clock in ms.
 */
export function checkRequest(body, now = Date.now()) {
  const bad = (reason, field, status = 400) => ({ status, reason, field });
  if (!exactKeys(body, ["event", "evidence"])) return bad("The body is {event, evidence}.", "body");
  const { event, evidence } = body;
  if (!exactKeys(event, ["kind", "handoverId", "acceptedVersions", "decision", "decidedAt", "receiptHash", "approverKeyId"])) {
    return bad("event has exactly kind, handoverId, acceptedVersions, decision, decidedAt, receiptHash and approverKeyId (no private fields).", "event");
  }
  if (event.kind !== "approval-event" || event.decision !== "accepted") return bad('kind is "approval-event" and decision is "accepted".', "event.kind");
  if (typeof event.handoverId !== "string" || !/^HD-\d{8}-[0-9A-F]{4}$/.test(event.handoverId)) return bad("handoverId looks like HD-YYYYMMDD-XXXX.", "event.handoverId");
  const versions = event.acceptedVersions;
  if (!Array.isArray(versions) || versions.length !== ITEMS.length) return bad(`acceptedVersions names all ${ITEMS.length} items.`, "event.acceptedVersions");
  for (const [index, item] of ITEMS.entries()) {
    const entry = versions[index];
    if (!exactKeys(entry, ["code", "version", "hash"]) || entry.code !== item.code || !Number.isInteger(entry.version) || entry.version < 1 || entry.version > 99
      || typeof entry.hash !== "string" || !/^[0-9a-f]{64}$/.test(entry.hash)) {
      return bad(`acceptedVersions[${index}] is {code: "${item.code}", version, hash (64 hex)}.`, `event.acceptedVersions[${index}]`);
    }
  }
  const decided = Date.parse(event.decidedAt);
  if (typeof event.decidedAt !== "string" || Number.isNaN(decided) || new Date(decided).toISOString() !== event.decidedAt) return bad("decidedAt is an ISO time.", "event.decidedAt");
  if (Math.abs(now - decided) > SIGN_APPROVAL_LIMITS.maxClockSkewMs) return bad("decidedAt is not within 10 minutes of now.", "event.decidedAt");
  if (typeof event.receiptHash !== "string" || !/^[0-9a-f]{64}$/.test(event.receiptHash)) return bad("receiptHash is 64 lowercase hex characters.", "event.receiptHash");
  if (typeof event.approverKeyId !== "string" || !/^approver-[A-Za-z0-9_-]{43}$/.test(event.approverKeyId)) return bad("approverKeyId is approver- plus a JWK thumbprint.", "event.approverKeyId");
  if (!exactKeys(evidence, ["outgoing", "incoming"]) || !Array.isArray(evidence.outgoing) || evidence.outgoing.length > ITEMS.length * 2 || !exactKeys(evidence.incoming, ["result"])) {
    return bad("evidence is {outgoing: SignedManifest[], incoming: {result}}.", "evidence");
  }
  return null;
}

/**
 * The whole signing step, without HTTP.
 *
 * :param body: The parsed SignApprovalRequest.
 * :param options.keyJson: The bank's private JWK as JSON text.
 * :param options.pins: {outgoing, incoming} pins (tests pass their own).
 * :param options.now: Clock in ms.
 * :return: {status, body}.
 */
export async function signApproval(body, { keyJson = process.env.CLIENT_SIGNING_KEY, pins = RECEIPT_PINS, now = Date.now() } = {}) {
  const bad = checkRequest(body, now);
  if (bad) return { status: bad.status, body: { ok: false, reason: bad.reason, field: bad.field } };
  const claims = await checkEvidenceClaims(body.event.acceptedVersions, body.evidence, pins);
  const failed = claims.find((entry) => !entry.ok);
  if (failed) return { status: 409, body: { ok: false, reason: `Not signed: ${failed.reason}`, field: "evidence" } };
  if (!keyJson) return { status: 503, body: { ok: false, reason: "The bank's signing key is not configured, so nothing was signed." } };
  const signature = await signPayload(JSON.parse(keyJson), KEY_IDS.bank, body.event, body.event.decidedAt);
  return { status: 200, body: { ok: true, signature } };
}

async function readBody(req) {
  if (req.body !== undefined) {
    // Vercel parsed it already; measure the same bytes again.
    const text = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    return { text, parsed: typeof req.body === "string" ? null : req.body };
  }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > SIGN_APPROVAL_LIMITS.maxBodyBytes) break;
  }
  return { text, parsed: null };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, reason: "Use POST with {event, evidence}." });
    return;
  }
  // Same origin only: the bank's own page. CORS is not authentication; the evidence check is.
  if (!CLIENT_ORIGINS.includes(req.headers.origin)) {
    res.status(403).json({ ok: false, reason: "Only the client desk's own page can ask the bank to sign." });
    return;
  }
  const who = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "unknown").split(",")[0].trim();
  if (rateLimited(who)) {
    res.status(429).json({ ok: false, reason: `Rate limited: ${SIGN_APPROVAL_LIMITS.perInstancePerMinute} signatures a minute. Try again shortly.` });
    return;
  }
  if (Number(req.headers["content-length"] ?? 0) > SIGN_APPROVAL_LIMITS.maxBodyBytes) {
    res.status(413).json({ ok: false, reason: `The body is over ${SIGN_APPROVAL_LIMITS.maxBodyBytes} bytes.` });
    return;
  }
  let body;
  try {
    const { text, parsed } = await readBody(req);
    if (new TextEncoder().encode(text).length > SIGN_APPROVAL_LIMITS.maxBodyBytes) {
      res.status(413).json({ ok: false, reason: `The body is over ${SIGN_APPROVAL_LIMITS.maxBodyBytes} bytes.` });
      return;
    }
    body = parsed ?? JSON.parse(text);
  } catch {
    res.status(400).json({ ok: false, reason: "The body is not valid JSON.", field: "body" });
    return;
  }
  try {
    const { status, body: out } = await signApproval(body);
    res.status(status).json(out);
  } catch {
    // No stack trace to the caller.
    res.status(500).json({ ok: false, reason: "Signing failed unexpectedly; nothing was signed." });
  }
}
