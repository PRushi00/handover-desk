// The client desk's one page object: the page's buttons, the keyless driver and the
// assistant's site actions all call these methods, so both paths follow one set of rules.
// State is the contract's ClientHandover, kept in this browser's localStorage only.
//
// Privacy (C30): methods that return to the model (summary, fetchEvidence, checkEvidence,
// addException, approve) never include the private block. Provider reads go to the
// provider's plain endpoints only after a consent answer, and carry no client data: the
// only query values are item ids, version numbers, runbook codes and a request reference.
import { APPROVER_KEY_LABEL, ITEMS, ORIGINS, STORAGE_KEY, checkEvidenceClaims, compileDrillPlan, hashVersion, normaliseText, receiptHash, verifyPayload, verifyReceipt } from "./handover-contract.js";
import { INCOMING_PINS, RECEIPT_PINS } from "./pinned-keys.js";
import { checkItem, parseIsoDate, readiness } from "./validate.js";
import { buildReceipt, reviewApproval, reviewException } from "./receipt.js";
import { browserApprover } from "./approver-key.js";
import { watchConsent } from "./keep-warm.js";
import { CLIENT_DEMO } from "./demo-handover.js";

const REFERENCE = /^REQ-[0-9A-F]{6}$/;
export const STALE_CASE = "This case changed in another tab. This tab now shows the latest case; nothing from this tab was saved. Run the step again if it still applies.";

function refuse(reason, field) {
  return { ok: false, reason, field };
}

function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
}

/**
 * Default consent: the browser's own confirm, naming the host and the request. Fails
 * closed (decline) where there is no confirm. The page replaces it with the runtime's
 * consent card (engine.requestConsent) or its own card.
 */
async function confirmConsent(info) {
  if (typeof globalThis.confirm !== "function") {
    return "decline";
  }
  return globalThis.confirm(`Contact ${info.peerLabel} at ${info.peerOrigin}?\n${info.requestText}`) ? "allow" : "decline";
}

export class Desk {
  /**
   * :param options.storage: localStorage or a stand-in.
   * :param options.fetch: fetch or a stand-in.
   * :param options.now: Clock in ms (tests pass a fixed one).
   * :param options.consent: async (info) => "allow" | "always" | "decline".
   * :param options.pins: Incoming drill pins (tests pass their own).
   * :param options.receiptPins: {outgoing, incoming, bank} pins for receipts (tests pass their own).
   * :param options.approver: {key(), sign(event, signedAt)}: the approver's own key (default: this browser's).
   * :param options.signApproval: async (SignApprovalRequest) => {ok, signature} | Refusal (default: POST /api/sign-approval).
   */
  constructor({ storage, fetch, now, consent, pins, receiptPins, approver, signApproval } = {}) {
    this.pins = pins ?? INCOMING_PINS;
    this.receiptPins = receiptPins ?? RECEIPT_PINS;
    this.approver = approver ?? browserApprover;
    this.signApproval = signApproval ?? ((body) => this.bankSignature(body));
    this.storage = storage ?? globalThis.localStorage ?? memoryStorage();
    this.fetch = fetch ?? ((...args) => globalThis.fetch(...args));
    this.now = now ?? (() => Date.now());
    this.consent = consent ?? confirmConsent;
    this.state = this.load();
  }

  /**
   * site.js sets this to the runtime's consent card after boot. Setting it also hooks the
   * keep-warm (lib/keep-warm.js) on the runtime's consent answers, so an origin the visitor
   * allowed stays reachable after a long pause.
   */
  set consent(fn) {
    this.askConsent = fn;
    watchConsent(globalThis.__nsweb?.engine);
  }

  get consent() {
    return this.askConsent;
  }

  // ----- state -----

  load() {
    // What this tab last read or wrote: a different stored value means another tab saved since.
    this.storedText = this.storage.getItem(STORAGE_KEY);
    try {
      const saved = JSON.parse(this.storedText ?? "null");
      if (saved?.handoverId) {
        saved.drills ??= {};
        return saved;
      }
    } catch {
      // A damaged entry is replaced by the demo case below.
    }
    return this.fresh(CLIENT_DEMO);
  }

  /**
   * Write the case, unless another tab saved it since this tab read it: then keep the other
   * tab's case, take it, write nothing and set staleWrite for the page (two tabs, BUG-011).
   *
   * :return: True when written.
   */
  save() {
    if (this.storage.getItem(STORAGE_KEY) !== this.storedText) {
      this.state = this.load();
      this.staleWrite = true;
      return false;
    }
    this.storedText = JSON.stringify(this.state);
    this.storage.setItem(STORAGE_KEY, this.storedText);
    return true;
  }

  /** At the start of an action: when another tab saved since, take its case and refuse this action. */
  staleRefusal() {
    if (this.storage.getItem(STORAGE_KEY) === this.storedText) return null;
    this.state = this.load();
    return refuse(STALE_CASE, "stale");
  }

  fresh(input) {
    const today = new Date(this.now()).toISOString().slice(0, 10).replaceAll("-", "");
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(2));
    return {
      handoverId: `HD-${today}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`,
      bank: input.bank,
      service: input.service,
      outgoing: { name: input.outgoing.name, origin: ORIGINS.outgoing },
      incoming: { name: input.incoming.name, origin: ORIGINS.incoming },
      requiredItems: ITEMS.map(({ id, code, critical }) => ({ id, code, critical })),
      private: structuredClone(input.private),
      fetched: {},
      results: {},
      history: {},
      drills: {},
      exceptions: [],
      providerResponses: [],
      receipt: null,
    };
  }

  /**
   * Step 0, "Create handover": start a new case from the (edited) pre-fill. Provider
   * origins are fixed: an unlisted origin cannot be entered.
   *
   * :param input: {bank, service, outgoingName, incomingName, cutoverDate, maxTestAgeDays, exitTerms, accessLog?}
   * :return: {ok: true, handoverId} or a Refusal.
   */
  create(input = {}) {
    const text = (value, field, max = 120) => (typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null);
    const fields = { bank: text(input.bank), service: text(input.service), outgoingName: text(input.outgoingName), incomingName: text(input.incomingName) };
    for (const [field, value] of Object.entries(fields)) {
      if (!value) {
        return refuse(`Enter ${field} (1 to 120 characters).`, field);
      }
    }
    if (parseIsoDate(input.cutoverDate) === null) {
      return refuse("Enter a real cutover date, such as 31 January 2027.", "cutoverDate");
    }
    const maxAge = Number(input.maxTestAgeDays);
    if (!Number.isInteger(maxAge) || maxAge < 1 || maxAge > 730) {
      return refuse("The test age limit is a whole number of days from 1 to 730.", "maxTestAgeDays");
    }
    const accessLog = input.accessLog ?? CLIENT_DEMO.private.accessLog;
    if (!Array.isArray(accessLog) || accessLog.some((entry) => parseIsoDate(entry?.date) === null || typeof entry.entry !== "string")) {
      return refuse("Each access-log entry needs a YYYY-MM-DD date and a text.", "accessLog");
    }
    this.state = this.fresh({
      bank: fields.bank,
      service: fields.service,
      outgoing: { name: fields.outgoingName },
      incoming: { name: fields.incomingName },
      private: {
        cutoverDate: input.cutoverDate,
        acceptanceRules: { ...CLIENT_DEMO.private.acceptanceRules, maxTestAgeDays: maxAge },
        exitTerms: String(input.exitTerms ?? "").slice(0, 500),
        accessLog: structuredClone(accessLog),
      },
    });
    // Creating a case replaces whatever is stored, deliberately, as in a single tab.
    this.storedText = this.storage.getItem(STORAGE_KEY);
    this.save();
    return { ok: true, handoverId: this.state.handoverId };
  }

  /** "Start over": forget this browser's case and load the demo pre-fill again. */
  reset() {
    this.storage.removeItem(STORAGE_KEY);
    this.storedText = null;
    this.state = this.fresh(CLIENT_DEMO);
    this.save();
    return { ok: true, handoverId: this.state.handoverId };
  }

  /**
   * The model-safe summary (get_checklist): no private block.
   */
  summary() {
    const { handoverId, bank, service, outgoing, incoming, results, exceptions, receipt } = this.state;
    return {
      label: CLIENT_DEMO.label,
      handoverId,
      service,
      organisations: { client: bank, outgoing: outgoing.name, incoming: incoming.name },
      links: { outgoing: outgoing.origin, incoming: incoming.origin },
      items: ITEMS.map((item) => {
        const result = results[item.id];
        return {
          id: item.id,
          code: item.code,
          critical: item.critical,
          status: result?.status ?? "not checked",
          version: result?.version ?? null,
          hash: result?.hash ?? null,
          passes: result?.passes ?? false,
          needsException: result?.needsException ?? false,
          exception: exceptions.find((entry) => entry.id === item.id)?.reason ?? null,
        };
      }),
      readiness: readiness(results),
      approved: receipt ? { decidedAt: receipt.decision.decidedAt } : null,
      privateTerms: "Held in this browser and checked in code. Never shown to the assistant or sent to a provider.",
    };
  }

  // ----- provider reads (consent first) -----

  async ask(origin, peerLabel, requestText) {
    const decision = await this.consent({ peerLabel, peerOrigin: new URL(origin).host, requestText, est: { totalTokens: 0, costText: "no model tokens" } });
    return decision === "allow" || decision === "always";
  }

  async getJson(url, init = {}) {
    const response = await this.fetch(url, { ...init, headers: { Accept: "application/json", ...(init.headers ?? {}) } });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }

  /**
   * Read the outgoing provider's evidence (all six, or some ids), check each hash, store
   * it with its provenance, and return the provider text only.
   *
   * :param args: {ids?: ItemId[], reference?: "REQ-XXXXXX"}.
   * :return: {items: [{id, code, version, hash, document}]} or a Refusal.
   */
  async fetchEvidence(args = {}) {
    const ids = args.ids?.length ? args.ids : ITEMS.map((item) => item.id);
    if (ids.some((id) => !ITEMS.some((item) => item.id === id))) {
      return refuse(`Unknown item id. Known: ${ITEMS.map((item) => item.id).join(", ")}.`, "ids");
    }
    if (args.reference !== undefined && !REFERENCE.test(args.reference)) {
      return refuse("The reference is REQ followed by six letters or digits.", "reference");
    }
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    const origin = this.state.outgoing.origin;
    const what = args.reference ? `the evidence published for ${args.reference.replace(/-/g, "")}` : "the current handover evidence";
    if (!(await this.ask(origin, this.state.outgoing.name, `Read ${what}: ${ids.length === ITEMS.length ? "all six items" : ids.join(", ")}. No client data is sent.`))) {
      return refuse("The visitor declined contact with the outgoing provider. Nothing was read.", "consent");
    }
    const url = new URL("/api/evidence", origin);
    if (args.reference) {
      url.searchParams.set("reference", args.reference);
    }
    const { status, body } = await this.getJson(url);
    if (status !== 200 || !Array.isArray(body?.items)) {
      return refuse(body?.reason ?? `The outgoing provider answered ${status}.`, "provider");
    }
    const fetchedAt = new Date(this.now()).toISOString();
    const out = [];
    for (const served of body.items.filter((entry) => ids.includes(entry.items?.[0]?.id))) {
      const hash = await hashVersion(served);
      this.state.fetched[`${served.code}@v${served.version}`] = { ...served, fetchedAt, sourceOrigin: origin };
      out.push({ id: served.items[0].id, code: served.code, version: served.version, hash, document: served.document });
      if (args.reference && served.reference === args.reference) {
        this.noteResponse({ origin, kind: "published-version", reference: served.reference, itemId: served.items[0].id, version: served.version, hash });
      }
    }
    this.save();
    return { items: out };
  }

  /**
   * The correction request already recorded for one item's version, or null (a second is refused, BUG-027).
   * An entry without a version was recorded from the provider's published reply: it answered the item's request.
   */
  correctionRequest(itemId, version) {
    return this.state.providerResponses.find((entry) => entry.kind === "correction-request" && entry.itemId === itemId && (entry.version ?? version) === version) ?? null;
  }

  /**
   * Record what a provider did for the client (receipt: providerResponses). Deduplicated.
   */
  noteResponse(response) {
    const known = this.state.providerResponses.some((entry) => entry.kind === response.kind && entry.reference === response.reference && entry.version === response.version);
    if (!known) {
      if (response.kind === "published-version" && !this.state.providerResponses.some((entry) => entry.kind === "correction-request" && entry.reference === response.reference)) {
        this.state.providerResponses.push({ origin: response.origin, kind: "correction-request", reference: response.reference, itemId: response.itemId, at: new Date(this.now()).toISOString() });
      }
      this.state.providerResponses.push({ ...response, at: new Date(this.now()).toISOString() });
      this.save();
    }
  }

  /**
   * Call-graph steps 2-3 and 7: the incoming provider's recovery drill on one fetched,
   * signed version of R-07. The plan is compiled in code from the signed document (the
   * incoming drill recompiles it and refuses any other); no model writes it. Consent first;
   * only the outgoing provider's public signed runbook is sent, never client data. The
   * signed result is verified against the incoming key this desk pinned, then stored.
   *
   * :param args: {code: "R-07", version}.
   * :return: {result, failure, evidenceRequest, versionHash, signature} or a Refusal.
   */
  async runDrill(args = {}) {
    if (args.code !== "R-07") {
      return refuse("The recovery drill covers R-07 only.", "code");
    }
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    const served = this.state.fetched[`R-07@v${args.version}`];
    if (!served) {
      return refuse(`R-07 version ${args.version} has not been read. Call fetch_evidence first.`, "version");
    }
    if (!served.signedManifest) {
      return refuse("This version carries no signed manifest from the outgoing provider, so the incoming drill cannot accept it.", "version");
    }
    const { fetchedAt, sourceOrigin, label, reference, hash, signedManifest, ...versionObject } = served;
    const plan = {
      kind: "drill-plan",
      schemaVersion: 1,
      code: "R-07",
      runbookVersion: served.version,
      versionHash: await hashVersion(versionObject),
      document: served.document,
      signedManifest,
      steps: compileDrillPlan(served.document),
    };
    const origin = this.state.incoming.origin;
    if (!(await this.ask(origin, this.state.incoming.name, `Run the incoming provider's recovery drill on R-07 v${served.version}, then let its assistant explain the result. Sends only the outgoing provider's signed runbook text, no client data.`))) {
      return refuse("The visitor declined contact with the incoming provider. No drill ran.", "consent");
    }
    let answer;
    try {
      answer = await this.getJson(new URL("/api/drill", origin), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) });
    } catch {
      return refuse("The incoming provider could not be reached. No drill result.", "provider");
    }
    const { status, body } = answer;
    if (status !== 200 || body?.kind !== "drill-result") {
      return refuse(`The incoming provider refused the drill (${status}): ${body?.reason ?? "no reason given"}`, body?.field ?? "provider");
    }
    const { signature, ...unsigned } = body;
    const verified = await verifyPayload(this.pins, unsigned, signature);
    if (!verified.ok) {
      return refuse(`The drill result's signature failed: ${verified.reason} It was not stored.`, "signature");
    }
    if (body.versionHash !== plan.versionHash || body.runbookVersion !== served.version) {
      return refuse("The drill result names another version than the one sent. It was not stored.", "versionHash");
    }
    this.state.drills[`R-07@v${served.version}`] = { ...body, sourceOrigin: origin };
    this.save();
    // Short, model-safe fields for the incoming assistant to explain (no document, no signature).
    const forIncomingAssistant = body.failure && body.evidenceRequest
      ? { code: body.code, runbookVersion: body.runbookVersion, versionHashPrefix: body.versionHash.slice(0, 12), failedStep: body.failure.step, failedOp: body.failure.op, reason: body.failure.reason, need: body.evidenceRequest.need }
      : null;
    return { code: body.code, runbookVersion: body.runbookVersion, versionHash: body.versionHash, result: body.result, failure: body.failure, assertions: body.assertions, evidenceRequest: body.evidenceRequest, forIncomingAssistant, signature: { alg: signature.alg, keyId: signature.keyId, verified: true }, label: body.label };
  }

  /**
   * Cross-check the incoming assistant's structured request against the SIGNED EvidenceRequest
   * in the stored drill result (the authoritative copy). A mismatch is a visible refusal and
   * nothing is routed.
   *
   * :param args: {kind, code, runbookVersion, need} as the incoming assistant returned them.
   * :param mode: "model" (the assistant's reply) or "recorded" (keyless), kept for the page's label.
   * :return: {ok: true, matches: true, evidenceRequest, routeTo} or a Refusal naming the field.
   */
  checkIncomingRequest(args = {}, mode = "model") {
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    const drill = this.state.drills?.[`R-07@v${args.runbookVersion}`];
    const signed = drill?.evidenceRequest;
    if (!signed) {
      return refuse(`No signed drill failure is held for R-07 version ${args.runbookVersion}. Run the drill first.`, "runbookVersion");
    }
    for (const field of ["kind", "code", "runbookVersion"]) {
      if (args[field] !== signed[field]) {
        return refuse(`Mismatch: the incoming assistant's ${field} "${args[field]}" differs from the signed drill result ("${signed[field]}"). Nothing was routed; the signed request stands.`, field);
      }
    }
    if (typeof args.need !== "string" || normaliseText(args.need) !== normaliseText(signed.need)) {
      return refuse(`Mismatch: the incoming assistant's need differs from the signed drill result ("${signed.need}"). Nothing was routed; the signed request stands.`, "need");
    }
    drill.incomingRequestCheckedAt = new Date(this.now()).toISOString();
    drill.incomingRequestMode = mode;
    this.save();
    return { ok: true, matches: true, evidenceRequest: signed, routeTo: "outgoing_handover_network", next: `Ask outgoing_handover_network for: ${signed.need}` };
  }

  /**
   * Check readings of fetched documents. For runbooks the incoming provider's own test of
   * that version is read first (consent), and code compares its hash.
   *
   * :param args: {extractions: Extraction[]}.
   * :param mode: "model" (assistant) or "recorded" (keyless path).
   * :return: {results: ItemResult[], readiness} or a Refusal.
   */
  async checkEvidence(args = {}, mode = "model") {
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    if (this.state.receipt) {
      return refuse("This handover is already approved. Start over for a new check.", "extractions");
    }
    const extractions = Array.isArray(args.extractions) ? args.extractions : [];
    if (extractions.length === 0) {
      return refuse("Give one reading per document read with fetch_evidence.", "extractions");
    }
    const pairs = [];
    for (const extraction of extractions) {
      const item = ITEMS.find((entry) => entry.id === extraction?.id);
      const served = item && this.state.fetched[`${item.code}@v${extraction.version}`];
      if (!served) {
        return refuse(`No fetched document for ${extraction?.id} version ${extraction?.version}. Call fetch_evidence first.`, "extractions");
      }
      pairs.push({ item, served, extraction });
    }
    // R-07 is checked by the signed recovery drill held here; R-03 and R-11 by stored runs.
    const runbooks = pairs.filter((pair) => pair.item.kind === "runbook" && pair.item.code !== "R-07");
    let runs = {};
    for (const { item, served } of pairs.filter((pair) => pair.item.code === "R-07")) {
      const drill = this.state.drills?.[`R-07@v${served.version}`];
      runs[item.code] = drill ? { code: drill.code, runbookVersion: drill.runbookVersion, versionHash: drill.versionHash, result: drill.result, failedStep: drill.failure ? `step ${drill.failure.step} ${drill.failure.op}: ${drill.failure.reason}` : null, testedOn: drill.ranAt.slice(0, 10) } : null;
    }
    if (runbooks.length) {
      const list = runbooks.map((pair) => `${pair.item.code} v${pair.served.version}`).join(", ");
      if (!(await this.ask(this.state.incoming.origin, this.state.incoming.name, `Read the incoming provider's own test runs of ${list}. No client data is sent.`))) {
        return refuse("The visitor declined contact with the incoming provider. Nothing was checked.", "consent");
      }
      Object.assign(runs, Object.fromEntries(await Promise.all(runbooks.map(async ({ item, served }) => {
        const url = new URL("/api/test-run", this.state.incoming.origin);
        url.searchParams.set("code", item.code);
        url.searchParams.set("version", String(served.version));
        const { status, body } = await this.getJson(url);
        return [item.code, status === 200 ? body : null];
      }))));
    }
    const now = this.now();
    const results = [];
    for (const { item, served, extraction } of pairs) {
      const result = await checkItem({
        served,
        extraction,
        testRun: runs[item.code] ?? null,
        privateRules: this.state.private,
        now,
        exception: this.state.exceptions.find((entry) => entry.id === item.id) ?? null,
        extractionMode: mode,
      });
      const previous = this.state.results[item.id];
      if (previous) {
        (this.state.history[item.id] ??= []).push(previous);
      }
      this.state.results[item.id] = result;
      results.push(result);
    }
    this.save();
    return { results, readiness: readiness(this.state.results) };
  }

  // ----- human decisions -----

  reviewException(args) {
    return reviewException(this.state, args);
  }

  /**
   * Accept a non-critical item at Claim as a named exception. The page confirms first.
   *
   * :param args: {id, reason, status?} (status in EXCEPTION_STATUSES, default "Unverified").
   * :return: {ok: true, exception} or a Refusal.
   */
  addException(args) {
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    const review = reviewException(this.state, args);
    if (!review.ok) {
      return review;
    }
    const exception = { id: review.item.id, code: review.item.code, status: review.item.exceptionStatus, reason: review.item.reason, confirmedAt: new Date(this.now()).toISOString() };
    this.state.exceptions.push(exception);
    Object.assign(this.state.results[exception.id], { passes: true, needsException: false });
    this.save();
    return { ok: true, exception, readiness: readiness(this.state.results) };
  }

  reviewApproval(args) {
    return reviewApproval(this.state, args);
  }

  /**
   * The arguments for approving what was checked: what the page's approve button sends.
   */
  approvalArgs() {
    return { acceptedVersions: ITEMS.map((item) => ({ code: item.code, version: this.state.results[item.id]?.version ?? 0, hash: this.state.results[item.id]?.hash ?? "" })) };
  }

  /**
   * Approve the versioned handover (irreversible; the page or the runtime confirms first).
   * Builds the receipt, gets the bank's organisational signature (server) and the approver's
   * browser-key signature, verifies the whole receipt against this desk's pins, and only then
   * stores it. Any failure stores nothing and returns a Refusal (field "signature").
   *
   * :param args: ApproveArgs.
   * :return: {ok: true, handoverId, decidedAt, verified: true} or a Refusal.
   */
  async approve(args) {
    const stale = this.staleRefusal();
    if (stale) {
      return stale;
    }
    const review = reviewApproval(this.state, args);
    if (!review.ok) {
      return review;
    }
    if (this.approving) {
      return refuse("This approval is already being signed.", "acceptedVersions");
    }
    this.approving = true;
    const handover = this.state;
    try {
      const decidedAt = new Date(this.now()).toISOString();
      const unsigned = buildReceipt(this.state, review.acceptedVersions, decidedAt);
      const acceptedVersions = unsigned.acceptedVersions.map(({ code, version, hash }) => ({ code, version, hash }));
      const missing = (await checkEvidenceClaims(acceptedVersions, unsigned.signatures, this.receiptPins)).find((entry) => !entry.ok);
      if (missing) {
        return refuse(`Not approved: ${missing.reason}`, "signature");
      }
      const approver = await this.approver.key();
      const event = { kind: "approval-event", handoverId: this.state.handoverId, acceptedVersions, decision: "accepted", decidedAt, receiptHash: await receiptHash(unsigned), approverKeyId: approver.keyId };
      const bank = await this.signApproval({ event, evidence: unsigned.signatures });
      if (!bank?.ok) {
        return refuse(`The bank's signing service refused: ${bank?.reason ?? "no answer"} Nothing was approved.`, "signature");
      }
      const signature = await this.approver.sign(event, decidedAt);
      const receipt = {
        ...unsigned,
        signatures: {
          ...unsigned.signatures,
          bankOrganisation: { event, signature: bank.signature },
          approver: { event, signature, publicKeyJwk: approver.publicKeyJwk, label: APPROVER_KEY_LABEL },
        },
      };
      const verified = await verifyReceipt(receipt, this.receiptPins);
      if (!verified.ok) {
        return refuse(`The signed receipt did not verify: ${verified.checks.filter((entry) => !entry.ok).map((entry) => entry.reason).join(" ")} Nothing was approved.`, "signature");
      }
      // Another tab's case may have been loaded while this was signing: never attach the receipt to it.
      if (this.state !== handover) {
        return refuse(STALE_CASE, "stale");
      }
      this.state.receipt = receipt;
      if (!this.save()) {
        return refuse(STALE_CASE, "stale");
      }
      return { ok: true, handoverId: this.state.handoverId, decidedAt, verified: true, receipt: "The signed receipt is on the page, with a JSON download." };
    } catch {
      return refuse("Signing the approval failed in this browser. Nothing was approved.", "signature");
    } finally {
      this.approving = false;
    }
  }

  /** POST /api/sign-approval on this desk's own origin (the bank's organisational key). */
  async bankSignature(body) {
    try {
      const origin = globalThis.location?.origin ?? ORIGINS.client;
      const { status, body: out } = await this.getJson(new URL("/api/sign-approval", origin), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return status === 200 && out?.ok ? out : { ok: false, reason: out?.reason ?? `HTTP ${status}.` };
    } catch {
      return { ok: false, reason: "The bank's signing service could not be reached." };
    }
  }

  /**
   * Verify a receipt (object or JSON text) against this desk's pins, offline.
   *
   * :param input: A Receipt or its JSON text.
   * :return: ReceiptVerification {ok, checks}. Never throws.
   */
  async verifyReceipt(input) {
    let receipt = input;
    if (typeof input === "string") {
      try {
        receipt = JSON.parse(input);
      } catch {
        return { ok: false, checks: [{ check: "shape", ok: false, reason: "The file is not valid JSON." }] };
      }
    }
    return verifyReceipt(receipt, this.receiptPins);
  }

  /** The receipt as pretty JSON for the download, or null before approval. */
  receiptJson() {
    return this.state.receipt ? JSON.stringify(this.state.receipt, null, 2) : null;
  }
}

/** The page's single desk. Page script, site actions and driver import it by this URL. */
export const desk = new Desk();
