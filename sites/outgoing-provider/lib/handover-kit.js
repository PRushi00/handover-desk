// Open Evidence Exchange Kit (Handover Desk): a proposed interoperability extension, not a
// standard. One ES module, no imports, no DOM, no process: it runs the same in a browser, a
// Vercel function and Node 22+. All three sites import a byte-identical copy (lib/handover-kit.js,
// copied by tools/sync-contract.mjs; tools/check-site.mjs fails on drift).
//
//   canonicalJson, sha256Hex, hashVersion   version hashing (integrity, not authenticity)
//   normaliseText, compileDrillPlan,        drill plans read from a runbook's own numbered steps
//   checkDrillPlan
//   signPayload, verifyPayload,             Ed25519 (else ES256) signatures over canonical JSON,
//   jwkThumbprint                           checked against PINNED keys only
//   receiptHash, checkEvidenceClaims,       the Handover Receipt's three signed claims
//   verifyReceipt
//
// Example (offline): const out = await verifyReceipt(JSON.parse(text), { outgoing, incoming, bank });
// out.ok, and out.checks = [{check, ok, reason}]. CLI: node tools/verify-receipt.mjs receipt.json
// Demo trust anchors only (synthetic data, organiser rule C23).

/** The receipt's limits line, verbatim (Approved direction, round 5 SMALL ADD 3). */
export const LIMITS_LINE = "Evidence check, not an audit; not a compliance statement; quotes checked verbatim; test runs are simulated demo data.";
/** What a receipt means (critic round 3, final). */
export const RECEIPT_MEANING = "Version-specific handover acceptance record with three signed claims: the outgoing provider submitted these versions; the incoming provider's recovery drill passed on the accepted R-07 version in its test environment; the bank accepted them (organisational key plus the approver's browser key). Not a production-safety or compliance certificate.";
export const APPROVER_KEY_LABEL = "this browser's approver key (demo)";

// ---------------------------------------------------------------------------------------
// Hash rule (Data model): lowercase hex SHA-256 of canonicalJson(versionObject), UTF-8.
// versionObject = the served EvidenceVersion minus {label, reference, hash}.
// A hash shows integrity (the text was not changed), not authenticity (who published it).
// ---------------------------------------------------------------------------------------

/**
 * Canonical JSON: object keys sorted recursively, no whitespace.
 *
 * :param value: A JSON-compatible value.
 * :return: The canonical string.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256Bytes(text) {
  return new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/**
 * SHA-256 of a string as lowercase hex (Web Crypto: browsers and Node 22).
 *
 * :param text: The text.
 * :return: The hex digest.
 */
export async function sha256Hex(text) {
  return [...(await sha256Bytes(text))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The hash of a served version: drops label, reference and hash, then hashes the rest.
 *
 * :param served: An EvidenceVersion, or a bare versionObject.
 * :return: The hex digest.
 */
export function hashVersion(served) {
  // signedManifest signs this hash, so it is never part of it.
  const { label, reference, hash, signedManifest, ...versionObject } = served;
  return sha256Hex(canonicalJson(versionObject));
}

// ---------------------------------------------------------------------------------------
// Drill plans
// ---------------------------------------------------------------------------------------

/** The only drill operations. No raw SQL is ever accepted. */
export const DRILL_OPS = Object.freeze(["SELECT_BACKUP", "VERIFY_INTEGRITY", "RESTORE_SNAPSHOT", "APPLY_TX_LOG", "ASSERT_ROW_COUNT"]);
/** @typedef {"SELECT_BACKUP"|"VERIFY_INTEGRITY"|"RESTORE_SNAPSHOT"|"APPLY_TX_LOG"|"ASSERT_ROW_COUNT"} DrillOp */

/** Limits the drill enforces before it runs anything. */
export const DRILL_LIMITS = Object.freeze({ maxBodyBytes: 16384, maxSteps: 12, timeoutMs: 10000, perInstancePerMinute: 20 });

/**
 * Text for span matching: lower case, punctuation as spaces, whitespace collapsed. Used to
 * compare a cited quote with document.slice(start, end); the stored quote is never replaced.
 *
 * :param text: Any text.
 * :return: The normalised text.
 */
export function normaliseText(text) {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Runbook step phrases -> allow-listed drill operations. First match wins, so the replay
// rule comes before the restore rule ("replay the log after the snapshot restore").
const DRILL_RULES = [
  { op: "APPLY_TX_LOG", test: /\breplay\b.*\btransaction log\b/ },
  { op: "SELECT_BACKUP", test: /\bselect\b.*\bbackup\b/ },
  { op: "VERIFY_INTEGRITY", test: /\bverify\b.*\b(checksum|integrity)\b/ },
  { op: "RESTORE_SNAPSHOT", test: /\brestore\b.*\bsnapshot\b/ },
  { op: "ASSERT_ROW_COUNT", test: /\bconfirm\b.*?\b(\d{1,4})\b.*\brecords?\b/ },
];

/**
 * The drill plan a runbook's own numbered steps give, with the exact span each step cites.
 * Deterministic and shared: the client sends this plan, and the incoming drill recompiles it
 * from the signed document and refuses any plan that differs (so a caller cannot attach an
 * operation to a step that does not say it, or drop the record-count check).
 * Steps are read after the first "Steps:" marker as "1. ... 2. ...". A step that names no
 * drill operation (for example "Stop the nightly batch jobs") is not a drill step.
 *
 * :param document: The signed version's document text.
 * :return: DrillStep[] (op, args, source {start, end, quote}).
 */
export function compileDrillPlan(document) {
  const text = String(document ?? "");
  const from = text.indexOf("Steps:");
  if (from < 0) {
    return [];
  }
  const steps = [];
  const pattern = /(?:^|\s)(\d{1,2})\. ([^]*?\.)(?=\s+\d{1,2}\. |\s*$)/g;
  pattern.lastIndex = from + "Steps:".length;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const quote = match[2];
    const start = match.index + match[0].length - quote.length;
    const plain = normaliseText(quote);
    const rule = DRILL_RULES.find((entry) => entry.test.test(plain));
    if (!rule) {
      continue;
    }
    let args = {};
    if (rule.op === "SELECT_BACKUP") {
      const id = /\bBK-[0-9A-Z-]{1,32}\b/.exec(quote);
      args = id ? { backupId: id[0] } : { backupId: "" };
    } else if (rule.op === "ASSERT_ROW_COUNT") {
      args = { expected: Number(rule.test.exec(plain)[1]) };
    }
    steps.push({ op: rule.op, args, source: { start, end: start + quote.length, quote } });
  }
  return steps;
}

function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => key in value);
}

const ARG_RULES = {
  SELECT_BACKUP: (args) => exactKeys(args, ["backupId"]) && typeof args.backupId === "string" && /^BK-[0-9A-Z-]{1,32}$/.test(args.backupId),
  VERIFY_INTEGRITY: (args) => exactKeys(args, []),
  RESTORE_SNAPSHOT: (args) => exactKeys(args, []),
  APPLY_TX_LOG: (args) => exactKeys(args, []),
  ASSERT_ROW_COUNT: (args) => exactKeys(args, ["expected"]) && Number.isInteger(args.expected) && args.expected >= 0 && args.expected <= 1000,
};

function refusal(reason, field) {
  return { ok: false, reason, ...(field ? { field } : {}) };
}

/**
 * The shape check of a DrillPlan (the incoming drill answers 400 with it). No SQL, no unknown
 * keys. Authorisation (pinned signature, hashes, spans) is a separate, later check.
 *
 * :param plan: The parsed request body.
 * :return: null when the shape is valid, else a Refusal naming the field.
 */
export function checkDrillPlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return refusal("The body is a DrillPlan JSON object.", "body");
  const allowed = ["kind", "schemaVersion", "code", "runbookVersion", "versionHash", "document", "signedManifest", "steps"];
  const extra = Object.keys(plan).find((key) => !allowed.includes(key));
  if (extra) return refusal(`Unknown field "${extra}".`, extra);
  if (plan.kind !== "drill-plan" || plan.schemaVersion !== 1) return refusal('kind is "drill-plan" and schemaVersion is 1.', "kind");
  if (plan.code !== "R-07") return refusal("The drill covers runbook R-07 only.", "code");
  if (!Number.isInteger(plan.runbookVersion) || plan.runbookVersion < 1 || plan.runbookVersion > 99) return refusal("runbookVersion is a whole number from 1.", "runbookVersion");
  if (typeof plan.versionHash !== "string" || !/^[0-9a-f]{64}$/.test(plan.versionHash)) return refusal("versionHash is 64 lowercase hex characters.", "versionHash");
  if (typeof plan.document !== "string" || plan.document.length < 1 || plan.document.length > 8000) return refusal("document is the signed version's text (1 to 8000 characters).", "document");
  const signed = plan.signedManifest;
  if (!signed || typeof signed !== "object" || !signed.manifest || !signed.signature) return refusal("signedManifest {manifest, signature} is required.", "signedManifest");
  if (!Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > DRILL_LIMITS.maxSteps) return refusal(`steps is a list of 1 to ${DRILL_LIMITS.maxSteps}.`, "steps");
  for (const [index, step] of plan.steps.entries()) {
    const at = `steps[${index}]`;
    if (!exactKeys(step, ["op", "args", "source"])) return refusal(`${at} has exactly op, args and source.`, at);
    if (!DRILL_OPS.includes(step.op)) return refusal(`${at}.op "${String(step.op).slice(0, 40)}" is not an allow-listed operation (${DRILL_OPS.join(", ")}). No raw SQL is accepted.`, `${at}.op`);
    if (!ARG_RULES[step.op](step.args)) return refusal(`${at}.args do not fit ${step.op}.`, `${at}.args`);
    const source = step.source;
    if (!exactKeys(source, ["start", "end", "quote"]) || !Number.isInteger(source.start) || !Number.isInteger(source.end) || typeof source.quote !== "string") {
      return refusal(`${at}.source is {start, end, quote}.`, `${at}.source`);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Signatures (Web Crypto; browsers and Node). Ed25519, else ES256 (ECDSA P-256).
// The signed bytes are UTF-8 canonicalJson(payload). A private JWK is only ever read on a
// server (Vercel env) or in a test; never in a site's browser JS.
// ---------------------------------------------------------------------------------------

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text) {
  const binary = atob(String(text).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function webCryptoAlg(jwk) {
  return jwk?.crv === "Ed25519"
    ? { alg: "Ed25519", importAlg: { name: "Ed25519" }, signAlg: { name: "Ed25519" } }
    : { alg: "ES256", importAlg: { name: "ECDSA", namedCurve: "P-256" }, signAlg: { name: "ECDSA", hash: "SHA-256" } };
}

/**
 * Sign a payload with a private JWK (server side or tests only).
 *
 * :param privateJwk: The private key as a JWK (Ed25519 OKP or P-256 EC).
 * :param keyId: The key id published in the signer's handover-keys.json.
 * :param payload: A JSON-compatible object.
 * :param signedAt: ISO time.
 * :return: Signature.
 */
export async function signPayload(privateJwk, keyId, payload, signedAt) {
  const { importAlg } = webCryptoAlg(privateJwk);
  const { kty, crv, x, y, d } = privateJwk;
  const key = await globalThis.crypto.subtle.importKey("jwk", { kty, crv, x, ...(y ? { y } : {}), d }, importAlg, false, ["sign"]);
  return signWithKey(key, privateJwk, keyId, payload, signedAt);
}

/**
 * Sign a payload with a CryptoKey (for example a non-extractable browser key).
 *
 * :param key: The private CryptoKey.
 * :param publicJwk: Its public JWK (picks Ed25519 or ES256).
 * :param keyId: The key id.
 * :param payload: A JSON-compatible object.
 * :param signedAt: ISO time.
 * :return: Signature.
 */
export async function signWithKey(key, publicJwk, keyId, payload, signedAt) {
  const { alg, signAlg } = webCryptoAlg(publicJwk);
  const text = canonicalJson(payload);
  const value = await globalThis.crypto.subtle.sign(signAlg, key, new TextEncoder().encode(text));
  return { alg, keyId, signedAt, payloadHash: await sha256Hex(text), value: base64url(new Uint8Array(value)) };
}

/**
 * Verify a signature against PINNED keys only. A key the verifier did not pin fails, even
 * when the signer's origin lists it.
 *
 * :param pins: [{keyId, alg, publicKeyJwk}] the verifier trusts.
 * :param payload: The signed object (without its signature).
 * :param signature: Signature.
 * :return: {ok: true} or {ok: false, reason}.
 */
export async function verifyPayload(pins, payload, signature) {
  const pin = (pins ?? []).find((entry) => entry.keyId === signature?.keyId);
  if (!pin) {
    return { ok: false, reason: `Signing key "${signature?.keyId}" is not pinned by this verifier.` };
  }
  if (signature.alg !== pin.alg) {
    return { ok: false, reason: "Signature algorithm differs from the pinned key." };
  }
  const text = canonicalJson(payload);
  if (signature.payloadHash !== (await sha256Hex(text))) {
    return { ok: false, reason: "Signed content differs from what was received (payloadHash)." };
  }
  try {
    const { importAlg, signAlg } = webCryptoAlg(pin.publicKeyJwk);
    const { kty, crv, x, y } = pin.publicKeyJwk;
    const key = await globalThis.crypto.subtle.importKey("jwk", { kty, crv, x, ...(y ? { y } : {}) }, importAlg, false, ["verify"]);
    const bytes = fromBase64url(signature.value);
    if (base64url(bytes) !== signature.value) {
      // A changed padding bit would decode to the same bytes; any change must fail.
      return { ok: false, reason: "Signature value is not canonical base64url." };
    }
    const ok = await globalThis.crypto.subtle.verify(signAlg, key, bytes, new TextEncoder().encode(text));
    return ok ? { ok: true } : { ok: false, reason: "Signature does not verify with the pinned key." };
  } catch {
    return { ok: false, reason: "Signature is malformed." };
  }
}

/**
 * RFC 7638 JWK thumbprint (SHA-256, base64url) of a public key.
 *
 * :param jwk: An OKP (Ed25519) or EC (P-256) public JWK.
 * :return: The thumbprint.
 */
export async function jwkThumbprint(jwk) {
  const { kty, crv, x, y } = jwk ?? {};
  const members = kty === "EC" ? { crv, kty, x, y } : { crv, kty, x };
  return base64url(await sha256Bytes(canonicalJson(members)));
}

// ---------------------------------------------------------------------------------------
// Handover Receipt: three signed claims (contract: Receipt, ReceiptSignatures, ApprovalEvent)
// ---------------------------------------------------------------------------------------

const short = (hash) => `${String(hash).slice(0, 12)}...`;
// The approval blocks sit outside receiptHash, so their signature objects may hold nothing extra.
const SIGNATURE_KEYS = ["alg", "keyId", "signedAt", "payloadHash", "value"];
const versionsOf = (list) => (Array.isArray(list) ? list : []).map(({ code, version, hash }) => ({ code, version, hash }));

/**
 * The hash the approval event signs: the whole receipt except the two approval blocks, so
 * every other byte (items, quotes, diff, exceptions, limits, the provider claims) is bound.
 *
 * :param receipt: A Receipt (signed or not yet).
 * :return: 64 hex.
 */
export function receiptHash(receipt) {
  const { bankOrganisation, approver, ...claims } = receipt?.signatures ?? {};
  return sha256Hex(canonicalJson({ ...receipt, signatures: claims }));
}

/**
 * The providers' two claims behind an approval: every accepted version carries the outgoing
 * provider's pinned signature over that exact hash, and the incoming drill passed, signed, on
 * the accepted R-07 version. The bank's server runs this before it signs; verifyReceipt again.
 *
 * :param acceptedVersions: [{code, version, hash}].
 * :param evidence: {outgoing: SignedManifest[], incoming: {result: DrillResult}}.
 * :param pins: {outgoing: Pin[], incoming: Pin[]}.
 * :return: [{check, ok, reason}].
 */
export async function checkEvidenceClaims(acceptedVersions, evidence, pins) {
  const checks = [];
  const add = (check, ok, reason) => checks.push({ check, ok, reason });
  const manifests = Array.isArray(evidence?.outgoing) ? evidence.outgoing : [];
  for (const accepted of versionsOf(acceptedVersions)) {
    const name = `outgoing ${accepted.code} v${accepted.version}`;
    const signed = manifests.find((entry) => entry?.manifest?.code === accepted.code && entry.manifest.version === accepted.version);
    if (!signed) {
      add(name, false, `${accepted.code} v${accepted.version}: no outgoing signed manifest for this version.`);
      continue;
    }
    const verified = await verifyPayload(pins?.outgoing, signed.manifest, signed.signature);
    if (!verified.ok) {
      add(name, false, `${accepted.code} v${accepted.version}: ${verified.reason}`);
    } else if (signed.manifest.kind !== "evidence-manifest" || signed.manifest.hash !== accepted.hash) {
      add(name, false, `${accepted.code} v${accepted.version}: the accepted hash ${short(accepted.hash)} is not the hash the outgoing provider signed (${short(signed.manifest.hash)}).`);
    } else {
      add(name, true, `${accepted.code} v${accepted.version} ${short(accepted.hash)} signed by ${signed.signature.keyId}.`);
    }
  }
  const result = evidence?.incoming?.result;
  if (!result || typeof result !== "object") {
    add("incoming drill", false, "No incoming drill result on the receipt.");
    return checks;
  }
  const { signature, ...unsigned } = result;
  const verified = await verifyPayload(pins?.incoming, unsigned, signature);
  const accepted = versionsOf(acceptedVersions).find((entry) => entry.code === result.code);
  if (!verified.ok) {
    add("incoming drill", false, `${result.code} drill result: ${verified.reason}`);
  } else if (result.kind !== "drill-result" || result.result !== "pass") {
    add("incoming drill", false, `${result.code} v${result.runbookVersion}: the drill result is "${result.result}", not a pass.`);
  } else if (!accepted || result.runbookVersion !== accepted.version || result.versionHash !== accepted.hash) {
    add("incoming drill", false, `${result.code}: the drill passed on v${result.runbookVersion} ${short(result.versionHash)}, not on the accepted ${accepted ? `v${accepted.version} ${short(accepted.hash)}` : "version (not accepted)"}.`);
  } else {
    add("incoming drill", true, `${result.code} v${result.runbookVersion} drill passed, bound to ${short(result.versionHash)}, signed by ${signature.keyId}.`);
  }
  return checks;
}

/**
 * Verify a Handover Receipt offline against pinned keys. Every check runs; any changed value,
 * swapped key or substituted hash fails with a reason. Whitespace in the file does not count
 * (canonical JSON).
 *
 * :param receipt: The parsed receipt.
 * :param pins: {outgoing: Pin[], incoming: Pin[], bank: Pin[]} (the verifier's own pins).
 * :return: ReceiptVerification {ok, checks: [{check, ok, reason}]}.
 */
export async function verifyReceipt(receipt, pins) {
  const checks = [];
  const add = (check, ok, reason) => checks.push({ check, ok, reason });
  const done = () => ({ ok: checks.length > 0 && checks.every((entry) => entry.ok), checks });
  const signatures = receipt?.signatures;
  if (receipt?.kind !== "handover-receipt" || receipt.schemaVersion !== 2 || !Array.isArray(receipt.acceptedVersions) || receipt.acceptedVersions.length === 0
    || !exactKeys(signatures, ["outgoing", "incoming", "bankOrganisation", "approver"])) {
    add("shape", false, "Not a signed Handover Receipt (kind handover-receipt, schemaVersion 2, acceptedVersions and the four signature blocks).");
    return done();
  }
  add("shape", true, "Signed Handover Receipt, schemaVersion 2.");
  try {
    add("limits", receipt.limits === LIMITS_LINE, receipt.limits === LIMITS_LINE ? "Limits line is the published wording." : "The limits line differs from the published wording.");
    add("meaning", receipt.meaning === RECEIPT_MEANING, receipt.meaning === RECEIPT_MEANING ? "Meaning is the published wording." : "The meaning line differs from the published wording.");
    const accepted = versionsOf(receipt.acceptedVersions);
    checks.push(...(await checkEvidenceClaims(accepted, signatures, pins)));

    const bank = signatures.bankOrganisation;
    const event = bank?.event;
    if (!exactKeys(bank, ["event", "signature"]) || !exactKeys(bank.signature, SIGNATURE_KEYS) || !exactKeys(event, ["kind", "handoverId", "acceptedVersions", "decision", "decidedAt", "receiptHash", "approverKeyId"])) {
      add("bank signature", false, "The bank's approval block is not {event, signature} with an ApprovalEvent and a plain signature.");
      return done();
    }
    const bankSig = await verifyPayload(pins?.bank, event, bank.signature);
    add("bank signature", bankSig.ok && bank.signature.signedAt === event.decidedAt,
      !bankSig.ok ? `Bank organisational signature: ${bankSig.reason}` : bank.signature.signedAt !== event.decidedAt ? "Bank signature time differs from the decision time." : `Signed by the bank's key ${bank.signature.keyId}.`);
    const differs = accepted.find((entry, index) => canonicalJson(entry) !== canonicalJson(versionsOf(event.acceptedVersions)[index]));
    const eventOk = event.kind === "approval-event" && event.decision === "accepted" && event.handoverId === receipt.handoverId
      && event.decidedAt === receipt.decision?.decidedAt && !differs && accepted.length === versionsOf(event.acceptedVersions).length;
    const signedTwin = differs && versionsOf(event.acceptedVersions).find((entry) => entry.code === differs.code);
    add("bank event", eventOk, eventOk ? `${receipt.handoverId} accepted at ${event.decidedAt}.`
      : differs ? `${differs.code}: the receipt accepts v${differs.version} ${short(differs.hash)}, but the bank signed ${signedTwin ? `v${signedTwin.version} ${short(signedTwin.hash)}` : "no such item"}.`
        : "The bank's signed event names another handover, decision or time than the receipt.");
    const bodyHash = await receiptHash(receipt);
    add("receipt body", bodyHash === event.receiptHash, bodyHash === event.receiptHash ? `Content hash ${short(bodyHash)} is the one the bank signed.`
      : `The receipt was changed after signing: its content hash is ${short(bodyHash)}, the signed receiptHash is ${short(event.receiptHash)}.`);

    const approver = signatures.approver;
    const jwk = approver?.publicKeyJwk;
    const jwkKeys = jwk?.kty === "EC" ? ["kty", "crv", "x", "y"] : ["kty", "crv", "x"];
    if (!exactKeys(approver, ["event", "signature", "publicKeyJwk", "label"]) || !exactKeys(approver.signature, SIGNATURE_KEYS) || !exactKeys(jwk, jwkKeys)) {
      add("approver key", false, "The approver block is not {event, signature, publicKeyJwk, label} with a plain signature and a public key only.");
      return done();
    }
    const keyId = `approver-${await jwkThumbprint(jwk)}`;
    const keyOk = keyId === event.approverKeyId && approver.label === APPROVER_KEY_LABEL;
    add("approver key", keyOk, keyOk ? `${APPROVER_KEY_LABEL}: ${keyId}.`
      : keyId !== event.approverKeyId ? "The approver key on the receipt is not the one named in the bank's signed event (approverKeyId)." : "The approver key label differs from the published wording.");
    const alg = jwk.crv === "Ed25519" ? "Ed25519" : "ES256";
    const approverSig = await verifyPayload([{ keyId: event.approverKeyId, alg, publicKeyJwk: jwk }], approver.event, approver.signature);
    const sameEvent = canonicalJson(approver.event) === canonicalJson(event);
    add("approver signature", approverSig.ok && sameEvent && approver.signature.signedAt === event.decidedAt,
      !sameEvent ? "The approver signed a different event than the bank." : !approverSig.ok ? `Approver signature: ${approverSig.reason}` : approver.signature.signedAt !== event.decidedAt ? "Approver signature time differs from the decision time." : "Signed by this browser's approver key.");
  } catch (error) {
    add("shape", false, `The receipt is malformed: ${String(error?.message ?? error).slice(0, 120)}`);
  }
  return done();
}
