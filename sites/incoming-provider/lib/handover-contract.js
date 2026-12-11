// Handover Desk API contract: the shapes every site sends and receives, plus the few
// constants and functions both sides must share. Plain JS with JSDoc types (no TS build).
//
// SOURCE OF TRUTH: contract/handover-contract.js. Each site deploys from its own folder, so
// `node tools/sync-contract.mjs` copies this file to sites/<site>/lib/handover-contract.js,
// and `node tools/check-site.mjs` fails when a copy differs. Edit this file only.
// The prose version is the "API contract" section of requirements-and-notes.md; change both
// in the same commit.
//
// Browser-safe and Node-safe: no imports, no process, no DOM.
// Synthetic demo data only (organiser rule C23).

// ---------------------------------------------------------------------------------------
// Origins and callers
// ---------------------------------------------------------------------------------------

/** Public origins, one site each. */
export const ORIGINS = Object.freeze({
  client: "https://handover-client-desk.vercel.app",
  outgoing: "https://handover-outgoing-provider.vercel.app",
  incoming: "https://handover-incoming-provider.vercel.app",
});

/** Local dev origins (Dev loop): client on 127.0.0.1, providers on localhost. */
export const LOCAL_ORIGINS = Object.freeze({
  client: "http://127.0.0.1:8080",
  outgoing: "http://localhost:8081",
  incoming: "http://localhost:8082",
});

/** The only origins a provider's plain read endpoints answer with CORS. Writes stay same-origin. */
export const CLIENT_ORIGINS = Object.freeze([ORIGINS.client, LOCAL_ORIGINS.client]);

/**
 * The CORS origin to echo for a provider read, or null when the caller is not the client desk.
 *
 * :param origin: The request's Origin header, or undefined.
 * :return: The same origin when allowed, else null.
 */
export function allowedCaller(origin) {
  return CLIENT_ORIGINS.includes(origin) ? origin : null;
}

// ---------------------------------------------------------------------------------------
// Evidence set (ids, codes, criticality). The data itself is in outgoing lib/evidence.js.
// ---------------------------------------------------------------------------------------

/** @typedef {"backup-restore"|"payment-failover"|"identity-recovery"|"access-removal"|"credential-rotation"|"incident-register"} ItemId */
/** @typedef {"R-07"|"R-03"|"R-11"|"REC-01"|"REC-02"|"REC-03"} ItemCode */
/** @typedef {"runbook"|"record"} ItemKind */

/** The six required items, in display order. critical: must reach Verified. */
export const ITEMS = Object.freeze([
  { id: "backup-restore", code: "R-07", kind: "runbook", critical: true },
  { id: "payment-failover", code: "R-03", kind: "runbook", critical: true },
  { id: "identity-recovery", code: "R-11", kind: "runbook", critical: true },
  { id: "access-removal", code: "REC-01", kind: "record", critical: true },
  { id: "credential-rotation", code: "REC-02", kind: "record", critical: false },
  { id: "incident-register", code: "REC-03", kind: "record", critical: false },
].map(Object.freeze));

export const ITEM_IDS = Object.freeze(ITEMS.map((item) => item.id));
export const RUNBOOK_CODES = Object.freeze(ITEMS.filter((item) => item.kind === "runbook").map((item) => item.code));

/** Trust labels, weakest first. */
export const STATUS = Object.freeze({ CLAIM: "Claim", EVIDENCE: "Evidence", VERIFIED: "Verified" });
/** @typedef {"Claim"|"Evidence"|"Verified"} TrustStatus */

// ---------------------------------------------------------------------------------------
// Fixed wording
// ---------------------------------------------------------------------------------------

export const LIMITS_LINE = "Evidence check, not an audit; not a compliance statement; quotes checked verbatim; test runs are simulated demo data.";
export const RECORDED_EXTRACTION_LABEL = "Recorded extraction (no key used)";
/** Client fields that never enter a prompt, URL, peer request, trace or model-facing result (C30). */
export const PRIVATE_FIELDS = Object.freeze(["cutoverDate", "acceptanceRules", "exitTerms", "accessLog"]);
/** localStorage key of the client's handover (never sent anywhere). */
export const STORAGE_KEY = "handover-desk:v1";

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

/**
 * SHA-256 of a string as lowercase hex (Web Crypto: browsers and Node 22).
 *
 * :param text: The text.
 * :return: The hex digest.
 */
export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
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
// OUTGOING PROVIDER (https://handover-outgoing-provider.vercel.app)
// ---------------------------------------------------------------------------------------

/**
 * One entry inside a version. A runbook has lastTestedOn; a record has recordedOn.
 * @typedef {object} EvidenceEntry
 * @property {ItemId} id
 * @property {string} title
 * @property {string} owner          The provider's stated owner ("To be confirmed" counts as not named).
 * @property {string} [lastTestedOn] YYYY-MM-DD, runbooks
 * @property {string} [recordedOn]   YYYY-MM-DD, records
 * @property {string} quote          Must appear verbatim in `document`.
 */

/**
 * One published version of one item, as served.
 * GET /api/evidence?id=<ItemId>&version=<n>[&reference=REQ-XXXXXX]
 * @typedef {object} EvidenceVersion
 * @property {string} label           Demo label (C23).
 * @property {string|null} reference  The published request this version was read under, else null.
 * @property {ItemCode} code
 * @property {number} version         1..n
 * @property {string} publishedOn     YYYY-MM-DD
 * @property {string} document        The provider's evidence text: the ONLY text a model may read.
 * @property {EvidenceEntry[]} items  Exactly one entry in the demo.
 * @property {string} hash            hashVersion(this), 64 lowercase hex.
 * @property {SignedManifest|null} [signedManifest]  The outgoing provider's signature over this
 *   version's EvidenceManifest (server-side; null when the site has no key configured). Not hashed.
 */

/**
 * GET /api/evidence[?reference=REQ-XXXXXX]: the current version of every item for this caller.
 * R-07 is v2 only under a reference the provider has published; otherwise v1.
 * @typedef {object} EvidenceSet
 * @property {string} label
 * @property {string|null} reference
 * @property {EvidenceVersion[]} items  Six, in ITEMS order.
 */

/**
 * GET /api/runbook[?reference=REQ-XXXXXX] (day-1 endpoint, kept): R-07 only, as an
 * EvidenceVersion. v2 when the reference is published, else v1.
 * @typedef {EvidenceVersion} RunbookRead
 */

/**
 * POST /api/requests {itemId, note} -> 201 {ok:true, reference} | 400 {ok:false, reason}
 *   | 403 cross-origin. Same-origin only: the provider's write window posts it after the
 *   visitor confirms there. itemId: "backup-restore" only. note: up to 200 characters.
 * GET /api/requests -> {requests: CorrectionRequest[]} (newest first; synthetic).
 * @typedef {object} CorrectionRequest
 * @property {string} reference       REQ-[0-9A-F]{6}
 * @property {ItemId} itemId
 * @property {string} note
 * @property {"open"|"published"} status
 * @property {string} createdOn       YYYY-MM-DD
 * @property {number} [publishedVersion]
 * @property {string} [publishedHash]
 */

/**
 * POST /api/publish {reference} -> 200 PublishResult | 400 {ok:false, reason} | 403.
 * Same-origin only: the provider's operator presses the page's own button. In the demo the
 * visitor plays the operator on the provider's page. Not an agent tool on any site.
 * @typedef {object} PublishResult
 * @property {true} ok
 * @property {number} version
 * @property {string} hash
 * @property {string} reference
 */

// ---------------------------------------------------------------------------------------
// INCOMING PROVIDER (https://handover-incoming-provider.vercel.app)
// ---------------------------------------------------------------------------------------

/**
 * The incoming provider's own test of one runbook version, bound to that version's hash.
 * GET /api/test-run?code=<R-07|R-03|R-11>&version=<n>[&versionHash=<hex>]
 *   200 TestRun | 400 bad input | 404 no run for that code and version
 *   | 409 versionHash given and not the hash this run tested (the run does not count).
 * CORS: only CLIENT_ORIGINS. Bridge action get_test_run returns the same shape.
 * Gate 2: R-07 has NO stored run any more (404 naming the drill); it is checked by the real
 * recovery drill (POST /api/drill). R-03 and R-11 keep their labelled simulated runs, so the
 * critical runbooks the drill does not cover can still reach Verified.
 * @typedef {object} TestRun
 * @property {string} label
 * @property {ItemCode} code
 * @property {number} runbookVersion
 * @property {string} versionHash     Hash of the exact EvidenceVersion tested.
 * @property {string} testedOn        YYYY-MM-DD
 * @property {"pass"|"fail"} result
 * @property {string|null} failedStep  e.g. "Recovery completion"; null on pass.
 * @property {string} detail
 */

/**
 * Every refusal, on every site and action: returned, never thrown (a throw reads as
 * outcome "unknown, do not retry" in the runtime).
 * @typedef {object} Refusal
 * @property {false} ok
 * @property {string} reason
 * @property {string} [field]
 */

// ---------------------------------------------------------------------------------------
// CLIENT DESK (https://handover-client-desk.vercel.app): browser only, no server
// ---------------------------------------------------------------------------------------

/**
 * The model's structured reading of ONE EvidenceVersion.document (or the recorded one).
 * Code then checks it against the fetched document; the model never decides the status.
 * @typedef {object} Extraction
 * @property {ItemId} id
 * @property {number} version
 * @property {string} last_tested    YYYY-MM-DD: the test date (runbook) or record date (record).
 * @property {string} owner          The owner as the document names it.
 * @property {"tested"|"recorded"|"stated"} status  What the document says happened (informational).
 * @property {string} source_quote   One sentence copied exactly from the document.
 */

/**
 * One deterministic check. `reason` never contains a private value (no cutover date, no
 * day limit, no access-log text).
 * @typedef {object} Check
 * @property {"integrity"|"matchesVersion"|"quoteVerbatim"|"dateValid"|"dateInSource"|"recent"|"beforeCutover"|"ownerNamed"|"independentTest"|"clientRecord"} name
 * @property {boolean} pass
 * @property {string} reason
 */

/**
 * Where an item's evidence came from.
 * @typedef {object} Provenance
 * @property {string} sourceOrigin   The origin the document was fetched from.
 * @property {string} fetchedAt      ISO time.
 * @property {number} version
 * @property {string} hash           Recomputed by the client from the payload.
 */

/**
 * The client's result for one item (model-facing and UI). Code decides `status`.
 * Claim: no checkable, dated, owned quote. Evidence: quote verbatim + valid, grounded,
 * recent date + owner named. Verified: Evidence + an independent second source (the
 * incoming provider's passing test bound to this exact hash, or for access-removal a
 * client access-log entry dated on or after the record that confirms it).
 * passes: critical -> Verified; non-critical -> Evidence or Verified, or a named exception.
 * @typedef {object} ItemResult
 * @property {ItemId} id
 * @property {ItemCode} code
 * @property {boolean} critical
 * @property {number} version
 * @property {string} hash
 * @property {TrustStatus} status
 * @property {boolean} passes
 * @property {boolean} needsException  true when non-critical and at Claim with no exception yet
 * @property {Check[]} checks
 * @property {Pick<TestRun,"result"|"failedStep"|"versionHash"|"testedOn"|"runbookVersion">|null} testRun
 * @property {Provenance} provenance
 * @property {string} quote           The checked source_quote.
 * @property {"model"|"recorded"} extractionMode
 */

/**
 * A non-critical item accepted at Claim by the client, with a confirm. On the receipt.
 * @typedef {object} HandoverException
 * @property {ItemId} id
 * @property {ItemCode} code
 * @property {ExceptionStatus} status  Why it is an exception (EXCEPTION_STATUSES); default "Unverified".
 * @property {string} reason        The client's words, 1..200 characters.
 * @property {string} confirmedAt   ISO time.
 */

/**
 * Exception statuses (critic round 2, point 3): what the outgoing provider did about an item.
 * Missing: not supplied. Refused: the provider declined. Disputed: the provider disputes the
 * requirement. Unverified: supplied but only as a Claim. The page shows "Refused" in the demo.
 */
export const EXCEPTION_STATUSES = Object.freeze(["Missing", "Refused", "Disputed", "Unverified"]);
/** @typedef {"Missing"|"Refused"|"Disputed"|"Unverified"} ExceptionStatus */

/**
 * localStorage[STORAGE_KEY]. Never sent. `private` never enters a prompt, URL, peer
 * request, trace or model-facing result (C30).
 * @typedef {object} ClientHandover
 * @property {string} handoverId     HD-YYYYMMDD-XXXX
 * @property {string} bank
 * @property {string} service
 * @property {{name:string, origin:string}} outgoing
 * @property {{name:string, origin:string}} incoming
 * @property {{id:ItemId, code:ItemCode, critical:boolean}[]} requiredItems
 * @property {{cutoverDate:string, acceptanceRules:{maxTestAgeDays:number, criticalNeedsVerified:boolean}, exitTerms:string, accessLog:{date:string, entry:string, confirms?:ItemId}[]}} private
 * @property {Record<string, EvidenceVersion & {fetchedAt:string, sourceOrigin:string}>} fetched  keyed "<code>@v<version>"
 * @property {Record<string, ItemResult>} results  keyed by ItemId (latest check)
 * @property {Record<string, ItemResult[]>} history keyed by ItemId (earlier checks, for the diff)
 * @property {HandoverException[]} exceptions
 * @property {ProviderResponse[]} providerResponses
 * @property {Receipt|null} receipt  set once by approve; approve is refused after that
 */

/**
 * What a provider did in answer to the client.
 * @typedef {object} ProviderResponse
 * @property {string} origin
 * @property {"correction-request"|"published-version"} kind
 * @property {string} reference
 * @property {ItemId} itemId
 * @property {number} [version]
 * @property {string} [hash]
 * @property {string} at            ISO time
 */

/**
 * The Handover Receipt (JSON export; the page prints the same data).
 * @typedef {object} Receipt
 * @property {"handover-receipt"} kind
 * @property {2} schemaVersion        2 from Gate 3 (adds meaning and signatures)
 * @property {string} meaning         RECEIPT_MEANING
 * @property {ReceiptSignatures} signatures  three signed claims; see verifyReceipt in handover-kit.js
 * @property {string} label           Demo label.
 * @property {string} handoverId
 * @property {string} service
 * @property {{client:string, outgoing:{name:string, origin:string}, incoming:{name:string, origin:string}}} organisations
 * @property {{outcome:"accepted", decidedAt:string, by:"client, confirmed in the browser"}} decision
 * @property {{id:ItemId, code:ItemCode, version:number, hash:string}[]} acceptedVersions
 * @property {{id:ItemId, code:ItemCode, critical:boolean, status:TrustStatus, version:number, hash:string, quote:string, sourceOrigin:string, fetchedAt:string, testRun:(Pick<TestRun,"result"|"failedStep"|"versionHash"|"testedOn"|"runbookVersion"> & {sourceOrigin:string})|null, exception:string|null}[]} items
 * @property {{code:ItemCode, from:{version:number, hash:string, quote:string, testResult:string|null, failedStep:string|null}, to:{version:number, hash:string, quote:string, testResult:string|null, failedStep:string|null}}[]} diff
 * @property {HandoverException[]} exceptions
 * @property {ProviderResponse[]} providerResponses
 * @property {{mode:"model"|"recorded"|"mixed", label:string|null}} extraction
 * @property {string[]} privateFieldsNotSent  PRIVATE_FIELDS (names only, never values)
 * @property {string} limits          LIMITS_LINE
 */

/**
 * approve_handover arguments (irreversible, confirm first, C38). The dialog shows them.
 * Refused unless every required item passes, and every hash equals the checked one.
 * @typedef {object} ApproveArgs
 * @property {{code:ItemCode, version:number, hash:string}[]} acceptedVersions  all six; hash in full or its first 12+ characters (the receipt records the full hash)
 */

// ---------------------------------------------------------------------------------------
// Gate 0 additions (CONTRACT ONLY until Gate 2): recovery drill, evidence search,
// signatures and published keys. Decisions: notes "CRITIC ROUND 3, FINAL".
// ---------------------------------------------------------------------------------------

/** The only drill operations. No raw SQL is ever accepted. */
export const DRILL_OPS = Object.freeze(["SELECT_BACKUP", "VERIFY_INTEGRITY", "RESTORE_SNAPSHOT", "APPLY_TX_LOG", "ASSERT_ROW_COUNT"]);
/** @typedef {"SELECT_BACKUP"|"VERIFY_INTEGRITY"|"RESTORE_SNAPSHOT"|"APPLY_TX_LOG"|"ASSERT_ROW_COUNT"} DrillOp */

/** Limits the drill enforces before it runs anything. */
export const DRILL_LIMITS = Object.freeze({ maxBodyBytes: 16384, maxSteps: 12, timeoutMs: 10000, perInstancePerMinute: 20 });

/** Ed25519 first; ES256 (ECDSA P-256) only if the built-in browser lacks Ed25519. */
export const SIGNATURE_ALGS = Object.freeze(["Ed25519", "ES256"]);
export const KEYS_PATH = "/.well-known/handover-keys.json";
export const DEMO_TRUST_LABEL = "Demo trust anchors for the Handover Desk scenario. Not a production PKI.";
export const DRILL_ENVIRONMENT = "Controlled recovery drill on a disposable test database (in-memory SQLite, fresh per request), not a production recovery.";

/** Key ids each site pins (the public keys sit in each site's own lib/pinned-keys.js). */
export const KEY_IDS = Object.freeze({ outgoing: "outgoing-evidence-2026-12", incoming: "incoming-drill-2026-12", bank: "bank-approval-2026-12" });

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
 * Sign a payload (server side or tests only).
 *
 * :param privateJwk: The private key as a JWK (Ed25519 OKP or P-256 EC).
 * :param keyId: The key id published in the signer's handover-keys.json.
 * :param payload: A JSON-compatible object.
 * :param signedAt: ISO time.
 * :return: Signature.
 */
export async function signPayload(privateJwk, keyId, payload, signedAt) {
  const { alg, importAlg, signAlg } = webCryptoAlg(privateJwk);
  const { kty, crv, x, y, d } = privateJwk;
  const key = await globalThis.crypto.subtle.importKey("jwk", { kty, crv, x, ...(y ? { y } : {}), d }, importAlg, false, ["sign"]);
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
    return { ok: false, reason: `Signing key "${signature?.keyId}" is not pinned by this site.` };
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
    const ok = await globalThis.crypto.subtle.verify(signAlg, key, fromBase64url(signature.value), new TextEncoder().encode(text));
    return ok ? { ok: true } : { ok: false, reason: "Signature does not verify with the pinned key." };
  } catch {
    return { ok: false, reason: "Signature is malformed." };
  }
}

/**
 * A signature over canonicalJson(payload). Verifiers recompute payloadHash and check value
 * with the public key whose keyId the CLIENT pinned in its own peer config (a swapped key
 * fails). It shows which key signed, not that the content is true.
 * @typedef {object} Signature
 * @property {"Ed25519"|"ES256"} alg
 * @property {string} keyId          listed in the signer origin's /.well-known/handover-keys.json
 * @property {string} signedAt       ISO time
 * @property {string} payloadHash    sha256Hex(canonicalJson(payload)), 64 hex
 * @property {string} value          base64url signature bytes
 */

/**
 * What the outgoing provider signs (server-side) for one published version.
 * @typedef {object} EvidenceManifest
 * @property {"evidence-manifest"} kind
 * @property {string} origin          the outgoing origin
 * @property {ItemCode} code
 * @property {number} version
 * @property {string} hash            hashVersion() of the served version
 * @property {string} docHash         sha256Hex(document), the text every span offset refers to
 * @property {string} publishedOn     YYYY-MM-DD
 */

/** @typedef {{manifest: EvidenceManifest, signature: Signature}} SignedManifest */

/**
 * One drill step. source is an exact span of the SIGNED document: document.slice(start, end)
 * === quote. Matching may normalise whitespace, case and punctuation, but the stored quote is
 * never replaced. args by op: SELECT_BACKUP {backupId: /^BK-[0-9A-Z-]{1,32}$/};
 * VERIFY_INTEGRITY {}; RESTORE_SNAPSHOT {} (restores rows 101, 102); APPLY_TX_LOG {} (row 103);
 * ASSERT_ROW_COUNT {expected: int 0..1000}. Any other key is refused.
 * @typedef {object} DrillStep
 * @property {DrillOp} op
 * @property {object} args
 * @property {{start:number, end:number, quote:string}} source
 */

/**
 * POST /api/drill body (incoming origin). Authorisation is the signature, not CORS: the plan
 * runs only for a version whose manifest carries a valid signature from the outgoing
 * provider's pinned key, and only when document hashes to manifest.docHash. The incoming
 * provider pins the outgoing keyId and public key in its own config; nothing is fetched at drill
 * time, so a key swapped on the outgoing origin fails with 403.
 * @typedef {object} DrillPlan
 * @property {"drill-plan"} kind
 * @property {1} schemaVersion
 * @property {"R-07"} code            the drill covers R-07 only; other runbooks stay at Evidence
 * @property {number} runbookVersion
 * @property {string} versionHash     must equal signedManifest.manifest.hash
 * @property {string} document        the signed version's document text
 * @property {SignedManifest} signedManifest
 * @property {DrillStep[]} steps      1..DRILL_LIMITS.maxSteps; must equal compileDrillPlan(document)
 *   (ops, args and spans), else 422: the incoming side owns the reading of the runbook.
 */

/**
 * What the incoming provider asks for when a drill fails (call graph step 3). The client routes
 * it to the outgoing network; it never goes B -> A directly.
 * @typedef {object} EvidenceRequest
 * @property {"evidence-request"} kind
 * @property {ItemCode} code
 * @property {number} runbookVersion
 * @property {string} versionHash
 * @property {string} need            plain words, 1..200 chars, e.g. "procedure for transaction-log replay after snapshot restore"
 * @property {DrillOp} failedOp
 */

/**
 * POST /api/drill 200 response. Signed server-side by the incoming provider over
 * canonicalJson(result without signature).
 * @typedef {object} DrillResult
 * @property {"drill-result"} kind
 * @property {1} schemaVersion
 * @property {string} label           DRILL_ENVIRONMENT
 * @property {"R-07"} code
 * @property {number} runbookVersion
 * @property {string} versionHash     bound to the exact version drilled
 * @property {string} ranAt           ISO time
 * @property {"pass"|"fail"} result
 * @property {{step:number, op:DrillOp, reason:"missing_record"|"integrity_failed"|"no_backup_selected"|"step_order", detail:string}|null} failure  v1: missing_record, row 103
 * @property {{step:number, op:DrillOp, source:{start:number,end:number}, ok:boolean, rows:number}[]} log
 * @property {{step:number, expected:number, actual:number, pass:boolean}[]} assertions
 * @property {EvidenceRequest|null} evidenceRequest   set when result is "fail"
 * @property {Signature} signature
 */

/**
 * Hybrid steps 2-3. The only fields the client agent passes to the incoming peer network
 * (run_drill returns them as forIncomingAssistant): no document, no signature, no full hash.
 * @typedef {object} DrillBrief
 * @property {"R-07"} code
 * @property {number} runbookVersion
 * @property {string} versionHashPrefix   first 12 hex characters of versionHash
 * @property {number} failedStep
 * @property {DrillOp} failedOp
 * @property {"missing_record"|"integrity_failed"|"no_backup_selected"|"step_order"} reason
 * @property {string} need                the signed EvidenceRequest.need
 */

/**
 * Incoming action explain_drill_result(DrillBrief) (bridge + page, read). Its evidenceRequest is a
 * restatement; the client action check_incoming_request compares it with the SIGNED
 * EvidenceRequest (kind, code, runbookVersion exact; need after normaliseText) and refuses
 * "Mismatch: ..." naming the field. The signed copy is what gets routed.
 * @typedef {object} DrillExplanation
 * @property {string} label
 * @property {string} explanation       plain words
 * @property {{kind:"evidence-request", code:"R-07", runbookVersion:number, need:string}} evidenceRequest
 * @property {string} authoritative     "signed EvidenceRequest in the DrillResult"
 */

/**
 * GET /api/evidence/search?q=&limit= (outgoing origin), also the outgoing network's read
 * action search_evidence. A ranked search over the provider's own documents, including the
 * separate incident record INC-2026-041 (not merged into the runbook). q 3..200 chars;
 * limit 1..5, default 3.
 * @typedef {object} EvidenceSearchResult
 * @property {string} label
 * @property {string} query
 * @property {{docId:string, version:number|null, docHash:string, score:number, passage:{start:number, end:number, text:string}}[]} results  best first; text === document.slice(start, end)
 */

/**
 * What the client signs when the bank approves (no private fields, C30). Signed twice and kept
 * apart on the receipt: by the bank's organisational key (POST /api/sign-approval on the client
 * origin, same-origin only, any extra key refused) and by the approver's own browser key
 * (WebCrypto, non-extractable, proves "this browser" only).
 * @typedef {object} ApprovalEvent
 * @property {"approval-event"} kind
 * @property {string} handoverId      HD-YYYYMMDD-XXXX
 * @property {{code:ItemCode, version:number, hash:string}[]} acceptedVersions  all six, ITEMS order
 * @property {"accepted"} decision
 * @property {string} decidedAt       ISO time; both approval signatures carry signedAt === decidedAt
 * @property {string} receiptHash     receiptHash(receipt): binds every other byte of the receipt
 * @property {string} approverKeyId   "approver-" + jwkThumbprint(approver public key): binds the
 *   browser key to the bank's signature, so a swapped approver key fails
 */

/**
 * Receipt signatures: three separate signed claims.
 * @typedef {object} ReceiptSignatures
 * @property {SignedManifest[]} outgoing                   A submitted these versions (one per accepted version)
 * @property {{result: DrillResult}} incoming              B's drill passed on the accepted R-07 version in its test environment
 * @property {{event: ApprovalEvent, signature: Signature}} bankOrganisation  the bank's organisational key (server)
 * @property {{event: ApprovalEvent, signature: Signature, publicKeyJwk: object, label: string}} approver
 *   the approver's non-extractable browser key; label APPROVER_KEY_LABEL; proves "this browser" only
 */

// ---------------------------------------------------------------------------------------
// Gate 3: receipt meaning, approval signing, keyless mode. Kit functions: handover-kit.js.
// ---------------------------------------------------------------------------------------

export const RECEIPT_MEANING = "Version-specific handover acceptance record with three signed claims: the outgoing provider submitted these versions; the incoming provider's recovery drill passed on the accepted R-07 version in its test environment; the bank accepted them (organisational key plus the approver's browser key). Not a production-safety or compliance certificate.";
export const APPROVER_KEY_LABEL = "this browser's approver key (demo)";
export const KEYLESS_LABEL = "Recorded demo, no AI key used: each AI turn is a recorded output. The drill, search, signatures and checks run live.";
/** POST /api/sign-approval limits (client origin). */
export const SIGN_APPROVAL_LIMITS = Object.freeze({ maxBodyBytes: 16384, perInstancePerMinute: 20, maxClockSkewMs: 600000 });

/**
 * POST /api/sign-approval body (client origin, same origin only). The bank's server signs the
 * event only when the evidence verifies against ITS OWN pins: every accepted version has an
 * outgoing manifest with that hash, and the R-07 drill result passed on the accepted hash. So the
 * organisational key never signs an approval of unsigned or failing evidence. No private fields.
 * 200 {ok:true, signature} | 400 bad event (field named) | 403 cross-origin | 409 evidence does
 * not support the event (reason names the item) | 413 | 429 | 503 key not configured.
 * @typedef {object} SignApprovalRequest
 * @property {ApprovalEvent} event
 * @property {{outgoing: SignedManifest[], incoming: {result: DrillResult}}} evidence  = receipt.signatures before approval
 */

/**
 * verifyReceipt(receipt, pins) result. Every check runs; ok only when all pass. Checks are over
 * canonical JSON, so whitespace and key order in the file do not count; any value change does.
 * @typedef {object} ReceiptVerification
 * @property {boolean} ok
 * @property {{check:string, ok:boolean, reason:string}[]} checks
 */

/**
 * GET /.well-known/handover-keys.json on each origin. Public, CORS *. The client trusts only
 * the keyIds it pinned; a key listed here but not pinned fails verification.
 * @typedef {object} HandoverKeys
 * @property {"handover-keys"} kind
 * @property {1} schemaVersion
 * @property {string} label           DEMO_TRUST_LABEL
 * @property {string} origin
 * @property {{keyId:string, alg:"Ed25519"|"ES256", use:"evidence-manifest"|"drill-result"|"approval-event", publicKeyJwk:object, createdOn:string}[]} keys
 */

// ---------------------------------------------------------------------------------------
// Examples (stubs for the frontend; tests compare real responses' keys with these)
// ---------------------------------------------------------------------------------------

export const EXAMPLES = Object.freeze({
  /** @type {TestRun} */
  testRun: {
    label: "Simulated demo data for the Handover Desk scenario. Not a real test record.",
    code: "R-07",
    runbookVersion: 1,
    versionHash: "0".repeat(64),
    testedOn: "2026-12-08",
    result: "fail",
    failedStep: "Recovery completion",
    detail: "The runbook does not state the time by which recovery must finish.",
  },
  /** @type {EvidenceVersion} */
  evidenceVersion: {
    label: "Simulated demo data for the Handover Desk scenario. Not a real provider record.",
    reference: null,
    code: "R-07",
    version: 1,
    publishedOn: "2025-10-02",
    document: "Backup restore runbook (R-07), version 1. ...",
    items: [{ id: "backup-restore", title: "Backup restore runbook", owner: "Outgoing service lead (demo)", lastTestedOn: "2025-10-14", quote: "Restore tested on the staging copy; a full restore takes about 4 hours." }],
    hash: "0".repeat(64),
  },
  /** @type {ItemResult} */
  itemResult: {
    id: "backup-restore",
    code: "R-07",
    critical: true,
    version: 2,
    hash: "0".repeat(64),
    status: "Verified",
    passes: true,
    needsException: false,
    checks: [{ name: "independentTest", pass: true, reason: "The incoming provider's test passed on this exact version." }],
    testRun: { result: "pass", failedStep: null, versionHash: "0".repeat(64), testedOn: "2026-12-10", runbookVersion: 2 },
    provenance: { sourceOrigin: ORIGINS.outgoing, fetchedAt: "2026-12-11T10:00:00.000Z", version: 2, hash: "0".repeat(64) },
    quote: "Restore re-tested on 20 Nov 2026 against the current backup set; completed in 3 hours 40 minutes.",
    extractionMode: "recorded",
  },
  /** @type {DrillResult} */
  drillResult: {
    kind: "drill-result",
    schemaVersion: 1,
    label: DRILL_ENVIRONMENT,
    code: "R-07",
    runbookVersion: 1,
    versionHash: "0".repeat(64),
    ranAt: "2026-12-12T10:00:00.000Z",
    result: "fail",
    failure: { step: 4, op: "ASSERT_ROW_COUNT", reason: "missing_record", detail: "Row 103 is missing: the plan restores the snapshot but never replays the transaction log." },
    log: [
      { step: 1, op: "SELECT_BACKUP", source: { start: 120, end: 168 }, ok: true, rows: 0 },
      { step: 2, op: "VERIFY_INTEGRITY", source: { start: 169, end: 210 }, ok: true, rows: 0 },
      { step: 3, op: "RESTORE_SNAPSHOT", source: { start: 211, end: 262 }, ok: true, rows: 2 },
      { step: 4, op: "ASSERT_ROW_COUNT", source: { start: 263, end: 300 }, ok: false, rows: 2 },
    ],
    assertions: [{ step: 4, expected: 3, actual: 2, pass: false }],
    evidenceRequest: { kind: "evidence-request", code: "R-07", runbookVersion: 1, versionHash: "0".repeat(64), need: "Procedure for transaction-log replay after snapshot restore", failedOp: "ASSERT_ROW_COUNT" },
    signature: { alg: "Ed25519", keyId: "incoming-drill-2026-12", signedAt: "2026-12-12T10:00:00.000Z", payloadHash: "0".repeat(64), value: "base64url..." },
  },
  /** @type {EvidenceSearchResult} */
  evidenceSearch: {
    label: "Simulated demo data for the Handover Desk scenario. Not a real provider record.",
    query: "transaction log replay after snapshot restore",
    results: [{ docId: "INC-2026-041", version: null, docHash: "0".repeat(64), score: 0.82, passage: { start: 410, end: 512, text: "After the snapshot restore, replay the WAL from the archive before reopening the database." } }],
  },
  /** @type {HandoverKeys} */
  handoverKeys: {
    kind: "handover-keys",
    schemaVersion: 1,
    label: DEMO_TRUST_LABEL,
    origin: ORIGINS.incoming,
    keys: [{ keyId: "incoming-drill-2026-12", alg: "Ed25519", use: "drill-result", publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: "base64url..." }, createdOn: "2026-12-12" }],
  },
});
