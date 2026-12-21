// The client desk's page. All state and rules live in lib/desk.js (the one page object the
// buttons, the keyless driver and the assistant's actions share). This file only renders
// desk.state and calls desk methods. Every render is driven by the "desk:change" event, which
// fires on every save, so the checklist updates after an approval or an assistant action too.
// The private terms stay in this browser: they are held in localStorage, checked in code,
// and never sent.
import { STALE_CASE, desk } from "./lib/desk.js";
import { ITEMS, LIMITS_LINE, RECORDED_EXTRACTION_LABEL, STORAGE_KEY } from "./lib/handover-contract.js";
import { RECORDED_INCOMING_REPLY, keyless } from "./lib/keyless.js";
import { recordedExtraction } from "./lib/recorded-extraction.js";
import { readiness } from "./lib/validate.js";
import { canonRef, shownRef } from "./lib/reference.js";

/** Demo: the incident register is refused by the provider, so its exception carries "Refused". */
const EXCEPTION_STATUS_FOR = { "incident-register": "Refused" };
/** The receipt check result shown under the "Verify this receipt" button (null until run). */
let verification = null;

const TITLES = {
  "backup-restore": "Backup restore runbook",
  "payment-failover": "Payment failover runbook",
  "identity-recovery": "Identity recovery runbook",
  "access-removal": "Service account removal record",
  "credential-rotation": "Credential rotation record (no values)",
  "incident-register": "Incident register",
};
const INCIDENT_NOTE = "Incident 2026/041 is a separate incident record (a review written after a log replay fix). It is not part of the runbook.";

/**
 * Show the runtime-independent status of a pending action, and keep the last refusal readable.
 * at: where it shows, next to what the visitor clicked: a step's li id ("step-3"), "checklist",
 * or "" (below the intro). The visible copy is moved there; the live region (#message) never moves
 * and only has its text changed, so screen readers announce it (BUG-024).
 */
const message = { text: "", kind: "", at: "" };
/**
 * The assistant runtime: "loading" until site.js has booted it, then "ready" or "failed". Steps
 * that open a consent card or the provider's window wait for it, so a click on a slow first load
 * never falls back to a browser confirm or the runtime's generic window dialog (BUG-017).
 */
let assistant = "loading";

/** site.js reports the runtime's boot: "ready" (cards and window prompt wired) or "failed". */
export function assistantBooted(state) {
  assistant = state;
  renderAll();
}
const liveRegion = document.querySelector("#message");
const messageNode = el("p", { class: "message", hidden: true });
let busy = "";

// ---------- small DOM helpers (text is always set with textContent) ----------

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const short = (hash) => (hash ? `${hash.slice(0, 12)}…` : "not read");
const originHost = (origin) => { try { return new URL(origin).host; } catch { return origin || "unknown"; } };

function badge(status) {
  const kind = String(status || "not checked").toLowerCase().replace(/\s+/g, "-");
  return el("span", { class: `badge badge-${kind}`, text: status || "Not checked" });
}

/** The newest fetched version of one runbook or record code, or null. */
function latestFetched(code) {
  const versions = Object.values(desk.state.fetched).filter((entry) => entry.code === code);
  return versions.length ? versions.sort((a, b) => b.version - a.version)[0] : null;
}

function fetchedVersion(code, version) {
  return desk.state.fetched[`${code}@v${version}`] ?? null;
}

function drill(version) {
  return desk.state.drills?.[`R-07@v${version}`] ?? null;
}

/** The "Signed by" text for one item: who signed the evidence and who tested it. */
function signedBy(item, served) {
  const parts = [];
  if (served?.signedManifest) {
    parts.push(`Provider: ${keyName(served.signedManifest.signature?.keyId) || "signed"}`);
  } else if (served) {
    parts.push("Provider: not signed");
  }
  if (item.code === "R-07") {
    const run = drill(served?.version ?? 0);
    if (run) parts.push(`Drill: ${keyName(run.signature?.keyId) || "signed"}, checked against the pinned key`);
  }
  return parts.length ? parts.join("; ") : "Not read yet";
}

/** Who ran the test and how it is labelled. The real drill and the stored runs are kept apart. */
function testBasis(item, served) {
  if (item.kind === "record") {
    return item.id === "access-removal" ? "Client's own access log (checked in code)" : "No second source (provider text only)";
  }
  if (item.code === "R-07") {
    return served && drill(served.version)
      ? "Real controlled drill on a disposable test database, run by the incoming provider"
      : "Not run yet: the incoming drill has not run on this version";
  }
  return "Stored demo run from the incoming provider (simulated, not a live drill)";
}

function setMessage(text, kind = "", at = "") {
  message.text = text;
  message.kind = kind;
  message.at = at;
  renderMessage();
}

function renderMessage() {
  const node = messageNode;
  const text = busy ? `Working: ${busy}` : message.text;
  node.hidden = !text;
  node.textContent = text;
  // renderAll runs on every save: an unchanged text is not set again, so it is not announced again.
  if (liveRegion.textContent !== text) liveRegion.textContent = text;
  node.className = `message ${busy ? "busy" : message.kind}`.trim();
  // Steps re-render on every save, so the node is placed again after each render.
  const step = message.at.startsWith("step-") ? document.querySelector(`#${message.at} .step-body`) : null;
  if (step) step.append(node);
  else if (message.at === "checklist") document.querySelector("#readiness").after(node);
  else document.querySelector(".intro").after(node);
}

// ---------- dialogs: the bank confirms every irreversible step ----------

const dialog = document.querySelector("#confirm-dialog");

/**
 * Ask the visitor to confirm. Shows the exact arguments first (C38).
 *
 * :return: {ok, reason} where ok is true on confirm.
 */
function confirmDialog({ title, body, args = "", confirmLabel, reason = false }) {
  document.querySelector("#dialog-title").textContent = title;
  document.querySelector("#dialog-body").textContent = body;
  document.querySelector("#dialog-args").textContent = args;
  document.querySelector("#dialog-args").hidden = !args;
  const reasonLabel = document.querySelector("#dialog-reason-label");
  const reasonInput = document.querySelector("#dialog-reason");
  reasonLabel.hidden = !reason;
  reasonInput.value = "";
  dialog.dataset.reason = reason ? "1" : "";
  showReasonError(false);
  document.querySelector("#dialog-confirm").textContent = confirmLabel;
  // Escape closes without a new returnValue; an earlier "confirm" must never carry over.
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      resolve({ ok: dialog.returnValue === "confirm", reason: reasonInput.value.trim() });
    }, { once: true });
  });
}

function showReasonError(show) {
  document.querySelector("#dialog-reason-error").hidden = !show;
  document.querySelector("#dialog-reason").setAttribute("aria-invalid", String(show));
}

// A reason is required: an empty or blank one keeps the dialog open with the error under the field.
document.querySelector("#dialog-confirm").addEventListener("click", (event) => {
  const input = document.querySelector("#dialog-reason");
  if (dialog.dataset.reason !== "1" || input.value.trim()) return;
  event.preventDefault();
  showReasonError(true);
  input.focus();
});

// ---------- actions (each calls one desk method, then the page re-renders) ----------

// ---------- runtime cards: a page step can open a consent card or a provider-window prompt in the
// assistant panel far below the step. Bring the card into view, then bring the visitor back. ----------

/** The step (li id) the running page action started from, and whether a card took the visitor away. */
const origin = { step: "", away: false };

function bringCardIntoView(card) {
  const title = card.querySelector(".ns-consent-title");
  card.setAttribute("role", "group");
  if (title) {
    card.setAttribute("aria-label", title.textContent);
    // tabIndex -1: the title takes focus, and a stray Enter cannot answer the card.
    title.tabIndex = -1;
  }
  card.scrollIntoView({ block: "center" });
  title?.focus({ preventScroll: true });
  origin.away = true;
}

function returnToStep() {
  if (!origin.away) return;
  origin.away = false;
  const heading = document.querySelector(`#${origin.step} h3`);
  heading?.closest("li").scrollIntoView({ block: "center" });
  heading?.focus({ preventScroll: true });
}

async function run(label, work, step = "") {
  busy = label;
  // A stale save flagged during an assistant action belongs to that action, not to this step.
  desk.staleWrite = false;
  message.at = step;
  origin.step = step;
  origin.away = false;
  renderAll();
  try {
    const result = await work();
    if (desk.staleWrite) {
      // Another tab saved the case while this step ran: its write was refused and the latest case loaded.
      desk.staleWrite = false;
      setMessage(STALE_CASE, "error", step);
      return null;
    }
    if (result && result.ok === false) {
      // Refusals are written for the assistant too ("The visitor declined..."); here the visitor reads them.
      setMessage(result.reason.replace(/^The visitor declined/, "You declined"), "error", step);
    } else if (result && result.result) {
      // A drill that fails is a finished drill: say what it found, not that it "succeeded".
      setMessage(`${label}: the drill ${result.result === "pass" ? "passed" : "failed"}.`, result.result === "pass" ? "ok" : "error", step);
    } else {
      setMessage(`${label}: done.`, "ok", step);
    }
    return result;
  } catch (error) {
    setMessage(`${label} failed: ${error.message}`, "error", step);
    return null;
  } finally {
    busy = "";
    renderAll();
    returnToStep();
    // A dialog that closed onto a re-rendered opener leaves focus on <body>: bring it back here (BUG-023).
    if (step && (!document.activeElement || document.activeElement === document.body)) document.querySelector(step === "checklist" ? "#readiness" : `#${step} h3`)?.focus();
  }
}

function readEvidence() {
  return run("Reading the outgoing provider's evidence", () => desk.fetchEvidence({}), "step-1");
}

function runDrill(version) {
  return run(`Incoming drill on R07 version ${version}`, () => desk.runDrill({ code: "R-07", version }), version === 1 ? "step-2" : "step-6");
}

/** Route the need of a checked drill failure to the outgoing provider, read the cited passage. */
async function findPassage() {
  const drillV1 = drill(1);
  const request = drillV1?.evidenceRequest;
  if (keyless.active) {
    return run("Asking the outgoing provider for the passage (keyless)", async () => {
      const found = await keyless.searchOutgoing(1);
      if (!Array.isArray(found?.results)) return found;
      passages = found.results;
      return { ok: true };
    }, "step-4");
  }
  return run("Asking the outgoing provider for the passage", async () => {
    const consent = await desk.ask(desk.state.outgoing.origin, desk.state.outgoing.name, `Search this provider's evidence for: ${request.need}. Sends that text only, no client data.`);
    if (!consent) return { ok: false, reason: "The visitor declined contact with the outgoing provider. Nothing was searched." };
    const url = new URL("/api/evidence/search", desk.state.outgoing.origin);
    url.searchParams.set("q", request.need);
    url.searchParams.set("limit", "3");
    const { status, body } = await desk.getJson(url);
    if (status !== 200 || !Array.isArray(body?.results)) return { ok: false, reason: `The outgoing provider answered ${status}.` };
    passages = body.results;
    return { ok: true };
  }, "step-4");
}

/** Search results of the last step-4 call, kept in memory for the page. */
let passages = [];

async function checkReadings() {
  const extractions = ITEMS.map((item) => {
    const served = latestFetched(item.code);
    return served ? recordedExtraction(item.code, served.version) : null;
  }).filter(Boolean);
  if (keyless.active) return run("Checking the readings (keyless)", () => keyless.checkAll(), "step-7");
  return run("Checking the readings (recorded, no key used)", () => desk.checkEvidence({ extractions }, "recorded"), "step-7");
}

/** Keyless step 3: the recorded incoming reply, cross-checked in code against the signed request. */
function explainFailure() {
  return run("Explaining the failure (keyless, recorded)", () => keyless.explainDrill(1), "step-3");
}

/** Keyless step 4: the correction request, sent through the outgoing provider's own window. */
function requestCorrection() {
  return run("Sending the correction request (keyless)", () => keyless.requestCorrection(1), "step-4");
}

function runExceptionDialog(id) {
  const item = ITEMS.find((entry) => entry.id === id);
  const status = EXCEPTION_STATUS_FOR[id] ?? "Unverified";
  return confirmDialog({
    title: `Accept ${dc(item.code)} as a named exception?`,
    body: status === "Refused"
      ? `The outgoing provider refused to supply this non-critical item, so it stays at Claim. Accepting it records a named exception on the receipt, with your reason and the status "Refused" (the provider's refusal). This cannot be undone once the handover is approved.`
      : `This non-critical item stays at Claim. Accepting it records a named exception on the receipt, with your reason and the status "${status}". This cannot be undone once the handover is approved.`,
    confirmLabel: "Accept exception",
    reason: true,
  }).then(async ({ ok, reason }) => {
    if (!ok) return null;
    const result = await run(`Exception for ${item.code}`, () => desk.addException({ id, reason, status }), "checklist");
    // When the exception opens approval, the next action is Approve, far above the checklist: focus it (BUG-031).
    if (desk.summary().readiness.ready) document.querySelector('[data-key="approve"]:not(:disabled)')?.focus();
    return result;
  });
}

function approve() {
  const args = desk.approvalArgs();
  const lines = args.acceptedVersions.map((entry) => `${entry.code} v${entry.version}  ${entry.hash}`).join("\n");
  return confirmDialog({
    title: "Approve the versioned handover?",
    body: "The bank accepts exactly these versions and hashes. Responsibility for the service moves on approval. This cannot be undone.",
    args: lines,
    confirmLabel: "Approve handover",
  }).then(({ ok }) => {
    if (!ok) return null;
    return run("Approving the handover", () => (keyless.active ? keyless.approve() : desk.approve(args)), "step-7");
  });
}

/**
 * The assistant's irreversible actions on this page get the desk's own confirm dialog (written for
 * the visitor, with the exact arguments, C38), after the desk's own read-only check. site.js sets
 * this as the runtime's onActionConfirm; anything else (a partner's action) keeps the runtime's dialog.
 */
const ASSISTANT_REVIEWS = {
  accept_exception(args) {
    const review = desk.reviewException(args);
    if (!review.ok) return { refusal: review.reason };
    const { code, exceptionStatus, reason } = review.item;
    return {
      title: `Accept ${dc(code)} as a named exception?`,
      body: `The assistant asks to accept this non-critical item, still at Claim, with the reason below. It is marked "${exceptionStatus}" and listed on the receipt. This cannot be undone once the handover is approved.`,
      lines: [`Item: ${dc(code)} ${TITLES[review.item.id]}`, `Exception status: ${exceptionStatus}`, `Reason: ${reason}`],
      confirmLabel: "Accept exception",
    };
  },
  approve_handover(args) {
    const review = desk.reviewApproval(args);
    if (!review.ok) return { refusal: review.reason };
    return {
      title: "Approve the versioned handover?",
      body: "The assistant asks to approve. The bank accepts exactly these versions and hashes. Responsibility for the service moves on approval. This cannot be undone.",
      lines: review.acceptedVersions.map((entry) => `${entry.code} v${entry.version}  ${entry.hash}`),
      confirmLabel: "Approve handover",
    };
  },
};

export async function reviewAssistantActions(items, runtimeReview) {
  const own = items.filter((item) => item.origin === location.origin && Object.hasOwn(ASSISTANT_REVIEWS, item.action));
  if (own.length === 0) return runtimeReview(items);
  if (items.length > 1) {
    // One dialog shows one action with its check; a bundle would skip both, so nothing runs.
    throw new Error(`Nothing ran. ${own[0].action} needs its own confirmation, so ask for it on its own.`);
  }
  const [item] = items;
  const content = ASSISTANT_REVIEWS[item.action](item.arguments);
  if (content.refusal) throw new Error(content.refusal);
  const { ok } = await confirmDialog({ ...content, args: [...content.lines, "", `Requested by the assistant: ${item.action} on ${originHost(item.origin)} (${item.effect})`].join("\n") });
  return ok;
}

/** "Verify this receipt": the offline checks (pinned keys) on the stored receipt, one line per check. */
async function verifyStoredReceipt() {
  verification = await desk.verifyReceipt(desk.state.receipt);
  renderAll();
}

/** Turn keyless mode on or off from the switch or a step's "No key?" button. */
function setKeyless(on, at = "") {
  if (on) keyless.on();
  else keyless.off();
  setMessage(on ? keyless.label : "Keyless mode is off: the AI assistant runs the steps when a key is set.", "ok", at);
  // The banner and the keyless step buttons depend on the mode: re-render at once.
  renderAll();
}

// ---------- rendering ----------

/** Display only: "HD-20261217-54E0" reads as "Case 54E0 · opened 17 December 2026"; the stored id is unchanged. */
function caseLabel(id) {
  const m = /^HD-(\d{4})(\d{2})(\d{2})-([0-9A-Z]+)$/.exec(id || "");
  return m ? `Case ${m[4]} · opened ${longDate(`${m[1]}-${m[2]}-${m[3]}`)}` : (id || "Handover case");
}

/** Display only: "R-07" reads "R07", "REC-03" reads "REC03". Stored codes, the receipt JSON and signed data are unchanged. */
function dc(code) { return String(code ?? "").replace(/-/g, ""); }

/** Display only: drill operations and failure reasons in plain words. */
const OP_WORDS = { SELECT_BACKUP: "backup selection", VERIFY_INTEGRITY: "integrity check", RESTORE_SNAPSHOT: "snapshot restore", APPLY_TX_LOG: "transaction log replay", ASSERT_ROW_COUNT: "row count check" };
const REASON_WORDS = { missing_record: "a record is missing", integrity_failed: "the restored data does not match the backup", no_backup_selected: "no known backup was selected", step_order: "the steps are in an order that cannot work" };
const opWords = (op) => OP_WORDS[op] ?? String(op ?? "").toLowerCase().replace(/_/g, " ");
const reasonWords = (reason) => REASON_WORDS[reason] ?? String(reason ?? "").replace(/_/g, " ");

/** Display only: "incoming-drill-2026-12" reads "Incoming drill key, December 2026". */
function keyName(id) {
  const m = /^([a-z]+(?:-[a-z]+)*)-(\d{4})-(\d{2})$/.exec(id || "");
  if (!m) return id || "";
  const words = m[1].split("-").join(" ");
  return `${words[0].toUpperCase()}${words.slice(1)} key, ${longDate(`${m[2]}-${m[3]}-01`).replace(/^1 /, "")}`;
}

/** Display only: "2027-01-31" reads as "31 January 2027". */
function longDate(iso) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? new Date(`${iso}T00:00:00Z`) : null;
  return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : (iso || "");
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const cutoverPart = (name) => document.querySelector(`#create-form [data-date=${name}]`);

/** The cutover date is three selects (day, month as words, year). Years run from this year for three more. */
function fillCutoverParts() {
  if (cutoverPart("month").options.length) return;
  cutoverPart("month").append(...MONTH_NAMES.map((name, i) => new Option(name, i + 1)));
  const year = new Date().getUTCFullYear();
  cutoverPart("year").append(...Array.from({ length: 4 }, (_, i) => new Option(year + i, year + i)));
  fillCutoverDays();
}

/** Day options follow the chosen month and year (28 or 29 in February, 30 in short months). Keeps the day if it still fits. */
function fillCutoverDays() {
  const day = cutoverPart("day");
  const count = new Date(Date.UTC(Number(cutoverPart("year").value), Number(cutoverPart("month").value), 0)).getUTCDate();
  const keep = Math.min(Number(day.value) || 1, count);
  day.replaceChildren(...Array.from({ length: count }, (_, i) => new Option(i + 1, i + 1)));
  day.value = String(keep);
}

/** Month or year changed: the day list follows, then the hidden ISO value. */
function onCutoverChange() {
  fillCutoverDays();
  syncCutover();
}

/** Sets the selects from a stored ISO date. An impossible day (31 February) is kept and refused on create. */
function setCutoverParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (m) {
    const [y, mo, d] = m.slice(1).map(Number);
    if (![...cutoverPart("year").options].some((o) => Number(o.value) === y)) cutoverPart("year").append(new Option(y, y));
    cutoverPart("year").value = String(y);
    cutoverPart("month").value = String(mo);
    fillCutoverDays();
    cutoverPart("day").value = String(d);
  }
  syncCutover();
}

/** The hidden cutoverDate field (the ISO value that is saved and checked) follows the three selects. */
function syncCutover() {
  const year = cutoverPart("year").value;
  const month = String(cutoverPart("month").value).padStart(2, "0");
  const day = String(cutoverPart("day").value).padStart(2, "0");
  document.querySelector("#create-form [name=cutoverDate]").value = `${year}-${month}-${day}`;
}

function renderCase() {
  const summary = desk.summary();
  const { private: privateTerms } = desk.state;
  const rows = [
    ["Handover", caseLabel(summary.handoverId)],
    ["Service", summary.service],
    ["Bank", summary.organisations.client],
    ["Outgoing provider", summary.organisations.outgoing],
    ["Incoming provider", summary.organisations.incoming],
    ["Cutover date (private)", longDate(privateTerms.cutoverDate)],
    ["Oldest acceptable test (private)", `${privateTerms.acceptanceRules.maxTestAgeDays} days`],
    ["Readiness", desk.state.receipt ? `Approved on ${desk.state.receipt.decision.decidedAt.slice(0, 10)}. The receipt names each version.` : summary.readiness.ready ? "All six items pass. Approval is open." : `${summary.readiness.blocking.length} item(s) still block approval.`],
  ];
  document.querySelector("#case-summary").replaceChildren(...rows.flatMap(([term, value]) => [el("dt", { text: term }), el("dd", { text: value })]));
}

// The first screen: the case in one line and the six items with their status, from the same state as the checklist.
function renderRegister() {
  const summary = desk.summary();
  const plain = (name) => String(name || "").replace(/\s*\(fictional\)\s*$/i, "");
  const cutover = desk.state.private?.cutoverDate;
  document.querySelector("#case-ref").textContent = caseLabel(summary.handoverId);
  document.querySelector("#intro-heading").textContent = `${summary.service} handover`;
  document.querySelector("#case-lede").textContent = `${plain(summary.organisations.outgoing)} hands the service to ${plain(summary.organisations.incoming)}${cutover ? ` on ${longDate(cutover)}` : ""}. Six items must pass before ${plain(summary.organisations.client)} signs.`;
  document.querySelector("#register-list").replaceChildren(...ITEMS.map((item) => {
    const result = desk.state.results[item.id];
    const served = result ? fetchedVersion(item.code, result.version) : latestFetched(item.code);
    return el("li", null,
      el("span", { class: "reg-code", text: dc(item.code) }),
      el("span", { class: "reg-title", text: TITLES[item.id] }),
      badge(result?.status ?? "Not checked"),
      served ? el("code", { class: "reg-hash", text: `v${served.version} ${short(served.hash)}` }) : null);
  }));
  document.querySelector("#register-state").textContent = desk.state.receipt
    ? "Approved. The receipt fixes each version."
    : summary.readiness.ready ? "Every item passes. The bank can approve." : `${summary.readiness.blocking.length} of 6 items still block approval.`;
}

function renderForm() {
  // Filled once on load (and after a reset): typing is never overwritten by a re-render.
  const form = document.querySelector("#create-form");
  if (form.dataset.filled) return;
  const { state } = desk;
  const values = { bank: state.bank, service: state.service, outgoingName: state.outgoing.name, incomingName: state.incoming.name, cutoverDate: state.private.cutoverDate, maxTestAgeDays: state.private.acceptanceRules.maxTestAgeDays, exitTerms: state.private.exitTerms };
  for (const [name, value] of Object.entries(values)) {
    const input = form.elements[name];
    if (input) input.value = value ?? "";
  }
  fillCutoverParts();
  setCutoverParts(state.private.cutoverDate);
  form.dataset.filled = "1";
}

function renderSteps() {
  const list = document.querySelector("#step-list");
  const fetchedAll = ITEMS.every((item) => latestFetched(item.code));
  const d1 = drill(1);
  const d2 = drill(2);
  const checked = Boolean(d1?.incomingRequestCheckedAt);
  const v2 = fetchedVersion("R-07", 2);
  const approved = Boolean(desk.state.receipt);
  const reference = desk.state.providerResponses.findLast?.((entry) => entry.reference)?.reference
    ?? desk.state.providerResponses.filter((entry) => entry.reference).pop()?.reference ?? "";
  const correction = desk.correctionRequest("backup-restore", 1);

  const steps = [
    {
      title: "The outgoing provider's evidence arrives, signed",
      done: fetchedAll,
      body: [
        el("p", { text: "Ridgeline's own site serves six evidence documents. Each is hashed, and the runbook carries the provider's signature. The bank reads them after a consent card." }),
        fetchedAll ? null : el("p", { class: "consent-hint", text: "When asked, allow the desk to contact the outgoing provider." }),
        el("button", { class: "button", type: "button", "data-key": "read", disabled: busy !== "" || assistant === "loading", onclick: readEvidence, text: fetchedAll ? "Read the evidence again" : "Read the outgoing provider's evidence" }),
      ],
    },
    {
      title: "The incoming provider's drill runs on R07 version 1",
      done: Boolean(d1),
      status: d1 ? (d1.result === "pass" ? "Passed" : "Failed") : null,
      body: [
        d1 ? null : el("p", { class: "consent-hint", text: "When asked, allow the incoming provider. The drill is code: it replays each allowed step on a fresh test database." }),
        d1 && d1.result === "fail"
          ? el("div", { class: "callout fail" },
              el("p", { text: `Drill failed at step ${d1.failure.step}, the ${opWords(d1.failure.op)}: ${reasonWords(d1.failure.reason)}.` }),
              el("p", { class: "muted", text: d1.failure.detail }))
          : d1 ? el("p", { text: "The drill passed on this version." }) : null,
        el("button", { class: "button", type: "button", "data-key": "drill-1", disabled: busy !== "" || assistant === "loading" || !fetchedVersion("R-07", 1), onclick: () => runDrill(1), text: d1 ? "Run the drill on version 1 again" : "Run the drill on R07 version 1" }),
        el("p", { class: "muted", text: fetchedVersion("R-07", 1) ? "" : "Read the evidence first (step 1)." }),
      ],
    },
    {
      title: "The incoming assistant explains the failure",
      done: checked,
      status: checked ? "Cross-checked" : null,
      body: [
        el("p", { text: keyless.active
          ? "Keyless mode: a recorded reply stands in for the incoming provider's assistant and names the evidence it needs. The bank cross-checks it against the signed copy. A mismatch is refused and nothing is routed."
          : "The incoming provider's assistant explains the failure and names the evidence it needs. The bank checks that request against the signed copy; a mismatch is refused and nothing is routed." }),
        checked && d1?.failure ? el("p", { text: `Diagnosis, from the signed drill result: ${d1.failure.detail}` }) : null,
        d1?.evidenceRequest ? el("p", { text: `So it asks the outgoing provider for: ${d1.evidenceRequest.need}. That is the missing step that brings record 103 back.` }) : null,
        // The recorded output is labelled where it is shown (BUG-005).
        checked && d1.incomingRequestMode === "recorded"
          ? el("p", { class: "recorded-output" }, el("strong", { text: "Recorded reply from the incoming assistant (keyless, no model call): " }), RECORDED_INCOMING_REPLY.need)
          : null,
        el("p", { class: "muted", text: checked ? "The request matches the signed copy." : !d1 ? "Run the drill first." : keyless.active ? "Keyless mode: a recorded reply stands in for the assistant." : "With an AI key, ask the assistant in the chat below to explain the failure." }),
        keyless.active && d1 && !checked ? el("button", { class: "button", type: "button", "data-key": "explain", disabled: busy !== "", onclick: explainFailure, text: "Explain the failure (keyless, recorded)" }) : null,
        // No key: the chat cannot answer, so offer the keyless path right here (BUG-003).
        !keyless.active && d1 && !checked ? el("button", { class: "button quiet", type: "button", "data-key": "explain", disabled: busy !== "", onclick: () => setKeyless(true, "step-3"), text: "No AI key? Turn on Keyless mode" }) : null,
      ],
    },
    {
      title: "The outgoing provider finds the incident 2026/041 passage",
      done: passages.length > 0 && (Boolean(correction) || Boolean(v2)),
      body: [
        el("p", { text: INCIDENT_NOTE }),
        el("button", { class: "button", type: "button", "data-key": "passage", disabled: busy !== "" || assistant === "loading" || !checked, onclick: findPassage, text: "Route the need to the outgoing provider" }),
        keyless.active ? el("p", { class: "muted", text: `Then send the correction request in the outgoing provider's own window and confirm it there.` }) : null,
        keyless.active ? el("button", { class: "button", type: "button", "data-key": "correction", disabled: busy !== "" || assistant === "loading" || !checked || Boolean(correction), onclick: requestCorrection, text: correction ? `Correction request sent: ${correction.reference}` : "Send the correction request (keyless)" }) : null,
        passages.length ? renderPassages() : null,
      ],
    },
    {
      title: "The outgoing provider publishes version 2",
      done: Boolean(v2),
      status: v2 ? `Version 2 read (${short(v2.hash)})` : null,
      body: [
        el("p", { text: "Only the outgoing provider can publish its own runbook, on its own site. In this demo you play its operator:" }),
        el("ol", { class: "how-to" },
          el("li", null, "Open ", el("a", { class: "touch-link", href: desk.state.outgoing.origin, target: "_blank", rel: "noopener", text: `${String(desk.state.outgoing.name).replace(/\s*\(fictional\)\s*$/i, "")}'s page (new tab)` }), "."),
          el("li", { text: `Under "Corrective requests from clients", find ${reference ? shownRef(reference) : "your request"}, press "Publish version 2" and confirm.` }),
          el("li", { text: "Come back here and press \"Read the published version 2\". The reference below is already filled in." })),
        el("label", { class: "inline-field" }, "Request reference",
          el("input", { id: "reference", name: "reference", value: shownRef(reference), placeholder: "Copy it from the outgoing provider", autocomplete: "off", maxlength: 10 })),
        el("button", { class: "button", type: "button", "data-key": "published", disabled: busy !== "" || assistant === "loading", onclick: () => readPublished(), text: "Read the published version 2" }),
      ],
    },
    {
      title: "The drill runs again on version 2 and passes",
      done: d2?.result === "pass",
      status: d2 ? (d2.result === "pass" ? "Passed" : "Failed") : null,
      body: [
        el("p", { text: "The same drill runs on the corrected text. The result is bound to version 2's hash." }),
        el("button", { class: "button", type: "button", "data-key": "drill-2", disabled: busy !== "" || assistant === "loading" || !v2, onclick: () => runDrill(2), text: d2 ? "Run the drill on version 2 again" : "Run the drill on R07 version 2" }),
      ],
    },
    {
      title: "The bank checks the readings and approves",
      done: approved,
      status: approved ? "Approved" : null,
      body: [
        el("p", { text: "Code checks every reading: the quote word for word, the date, the owner, the client's own limit and the incoming test bound to the same hash. The bank approves only when all six items pass." }),
        el("button", { class: "button", type: "button", "data-key": "check", disabled: busy !== "" || assistant === "loading" || approved, onclick: checkReadings, text: "Check the readings (recorded, no key used)" }),
        el("button", { class: "button primary", type: "button", "data-key": "approve", disabled: busy !== "" || approved || !desk.summary().readiness.ready, onclick: approve, text: "Approve the versioned handover" }),
        approveHint(approved),
      ],
    },
  ];

  list.replaceChildren(...steps.map((step, index) => {
    const current = !step.done && steps.slice(0, index).every((prior) => prior.done);
    return el("li", { id: `step-${index + 1}`, class: `step ${step.done ? "done" : current ? "current" : "todo"}` },
      el("div", { class: "step-head" },
        el("span", { class: "step-number", "aria-hidden": "true", text: String(index + 1) }),
        el("h3", { tabindex: "-1", "data-key": `heading-${index + 1}`, text: step.title }),
        el("span", { class: "step-state", text: step.status ?? (step.done ? "Done" : current ? "Next" : "Waiting") })),
      el("div", { class: "step-body" }, step.body));
  }));
}

/** Why Approve is still grey, and what unlocks it (shown beside the button). */
function approveHint(approved) {
  if (approved || desk.summary().readiness.ready) return null;
  const { blocking } = readiness(desk.state.results);
  if (!Object.keys(desk.state.results).length) return el("p", { class: "muted approve-hint", text: "Approve unlocks after \"Check the readings\" shows every item passing." });
  const canExcept = ITEMS.filter((item) => desk.state.results[item.id]?.needsException && !item.critical);
  return el("p", { class: "muted approve-hint" },
    `Approve is locked. Still blocking: ${blockingText(blocking)}.`,
    canExcept.length ? el("span", null, ` ${canExcept.map((item) => dc(item.code)).join(", ")} can be accepted as a named exception in `, el("a", { href: "#checklist", text: "the checklist below" }), ".") : null);
}

function renderPassages() {
  return el("div", { class: "passages" },
    ...passages.map((result) => el("figure", { class: "passage" },
      el("figcaption", { text: `${result.docId}${result.version ? ` version ${result.version}` : ""}, characters ${result.passage.start} to ${result.passage.end}, document hash ${short(result.docHash)}` }),
      el("blockquote", null, el("mark", { text: result.passage.text })))));
}

async function readPublished() {
  const reference = canonRef(document.querySelector("#reference")?.value);
  if (!reference) {
    setMessage("Enter the request reference, for example REQA1B2C3, from the outgoing provider.", "error", "step-5");
    return;
  }
  const result = await run("Reading the published version 2", () => (keyless.active ? keyless.readPublished(reference) : desk.fetchEvidence({ ids: ["backup-restore"], reference })), "step-5");
  // The provider answers with its current version when the reference is not published yet.
  if (result?.items && !result.items.some((entry) => entry.version === 2)) {
    setMessage(`${shownRef(reference)} has no published version 2 yet. The outgoing provider has to publish it first.`, "error", "step-5");
  }
  return result;
}

// Group blocking items by reason, so six "not checked" items read as one line.
function blockingText(blocking) {
  const groups = new Map();
  for (const entry of blocking) groups.set(entry.reason, [...(groups.get(entry.reason) ?? []), dc(entry.code)]);
  return [...groups].map(([reason, codes]) => `${codes.join(", ")} (${reason})`).join("; ");
}

function renderChecklist() {
  const body = document.querySelector("#items-body");
  const summary = desk.summary();
  body.replaceChildren(...ITEMS.map((item) => {
    const result = desk.state.results[item.id];
    const served = result ? fetchedVersion(item.code, result.version) : latestFetched(item.code);
    const checks = result?.checks ?? [];
    const canExcept = result?.needsException && !item.critical;
    // data-label: below 66rem each row is a card and each cell shows its column name (BUG-021).
    return el("tr", { role: "row" },
      el("th", { scope: "row", role: "rowheader" },
        el("span", { class: "item-title", text: `${dc(item.code)} ${TITLES[item.id]}` }),
        el("span", { class: "item-critical", text: item.critical ? "Critical: must be Verified" : "Not critical" })),
      el("td", { role: "cell", "data-label": "Status" }, badge(result?.status ?? "Not checked"), result?.passes ? el("span", { class: "passes", text: " Passes" }) : null, canExcept
        ? el("button", { class: "button quiet small", type: "button", "data-key": `exception-${item.id}`, disabled: busy !== "", onclick: () => runExceptionDialog(item.id), text: "Accept as exception" })
        : null),
      el("td", { role: "cell", "data-label": "Version and hash" }, served ? el("code", { text: `v${served.version} ${short(served.hash)}` }) : el("span", { class: "not-read", text: "Not read yet" })),
      el("td", { role: "cell", "data-label": "Test basis" }, testBasis(item, served)),
      el("td", { role: "cell", "data-label": "Signed by" }, signedBy(item, served)),
      el("td", { role: "cell", "data-label": "Checks" }, checks.length
        ? el("details", null, el("summary", { text: `${checks.filter((c) => c.pass).length} of ${checks.length} checks pass` }),
            el("ul", { class: "checks" }, ...checks.map((c) => el("li", { class: c.pass ? "pass" : "fail", text: `${c.pass ? "Pass" : "Fail"}: ${c.reason}` }))))
        : el("span", { class: "not-read", text: "Not checked" })),
      el("td", { role: "cell", "data-label": "Quote checked in code" }, result?.quote ? el("blockquote", { class: "quote", text: result.quote }) : null));
  }));
  const mode = [...new Set(Object.values(desk.state.results).map((r) => r.extractionMode))];
  document.querySelector("#reading-mode").textContent = mode.length === 0
    ? "Readings: none checked yet."
    : `Readings: ${mode.includes("recorded") ? RECORDED_EXTRACTION_LABEL : "model reading (live)"}${mode.includes("model") && mode.includes("recorded") ? " and model reading" : ""}. Code decides every status.`;
  const ready = readiness(desk.state.results);
  document.querySelector("#readiness").textContent = desk.state.receipt
    ? "Approved. The versions below are fixed on the receipt."
    : summary.readiness.ready
    ? "Every required item passes. The bank can approve."
    : `Blocking approval: ${blockingText(ready.blocking)}`;
}

function renderDiff() {
  const body = document.querySelector("#diff-body");
  const v1 = fetchedVersion("R-07", 1);
  const v2 = fetchedVersion("R-07", 2);
  if (!v1 || !v2) {
    body.replaceChildren(el("p", { class: "muted", text: "Both versions appear here once version 2 is read. Version 1 fails the drill; version 2 is tested again." }));
    return;
  }
  const d1 = drill(1);
  const d2 = drill(2);
  const cell = (run) => (run ? `${run.result === "pass" ? "Pass" : "Fail"}${run.failure ? ` at step ${run.failure.step}, the ${opWords(run.failure.op)}: ${reasonWords(run.failure.reason)}` : ""}` : "Not run");
  const rows = [
    ["Version", `v${v1.version}`, `v${v2.version}`],
    ["Hash (SHA-256)", short(v1.hash), short(v2.hash)],
    ["Incoming drill", cell(d1), cell(d2)],
  ];
  body.replaceChildren(
    el("div", { class: "table-wrap" }, el("table", { class: "diff" },
      el("caption", { class: "sr-only", text: "Runbook R07 version 1 against version 2" }),
      el("thead", null, el("tr", null, el("th", { scope: "col", text: "" }), el("th", { scope: "col", text: "Version 1" }), el("th", { scope: "col", text: "Version 2" }))),
      el("tbody", null, ...rows.map(([label, a, b]) => el("tr", null, el("th", { scope: "row", text: label }), el("td", { text: a }), el("td", { text: b })))))),
    changedLines(v1.document, v2.document),
    el("p", { class: "muted", text: INCIDENT_NOTE }),
  );
}

/** The runbook steps that differ between two signed versions (step numbers ignored). */
function changedLines(oldDoc, newDoc) {
  const steps = (doc) => String(doc).split("Steps:")[1]?.trim().split(/\s(?=\d{1,2}\. )/) ?? [];
  const bare = (line) => line.replace(/^\d{1,2}\.\s*/, "");
  const before = new Set(steps(oldDoc).map(bare));
  const after = new Set(steps(newDoc).map(bare));
  const added = steps(newDoc).filter((line) => !before.has(bare(line)));
  const removed = steps(oldDoc).filter((line) => !after.has(bare(line)));
  return el("div", { class: "changed-lines" },
    el("h3", { text: "What changed in the runbook" }),
    el("p", { class: "muted", text: "Steps in version 2 that are not in version 1:" }),
    el("ul", { class: "added" }, ...added.map((line) => el("li", null, el("ins", { text: line })))),
    removed.length ? el("p", { class: "muted", text: "Replaced from version 1:" }) : null,
    removed.length ? el("ul", { class: "removed" }, ...removed.map((line) => el("li", null, el("del", { text: line })))) : null);
}

function renderReceipt() {
  const body = document.querySelector("#receipt-body");
  const { receipt } = desk.state;
  if (!receipt) {
    // Before approval: the receipt as an unsigned draft sheet, so its shape is visible from the start.
    body.replaceChildren(el("div", { class: "receipt-draft" },
      el("p", { class: "receipt-draft-head" }, el("span", { text: caseLabel(desk.summary().handoverId) }), el("span", { class: "badge badge-not-checked", text: "Not signed" })),
      el("ol", { class: "register-list" }, ...ITEMS.map((item) => el("li", null,
        el("span", { class: "reg-code", text: dc(item.code) }),
        el("span", { class: "reg-title", text: TITLES[item.id] }),
        el("span", { class: "reg-await", text: "awaiting approval" })))),
      el("p", { class: "muted", text: "After approval this sheet names each version, its hash, the test that bound it, and what was not sent, signed by the bank." })));
    return;
  }
  const json = desk.receiptJson();
  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = el("a", { href: url, download: `${receipt.handoverId}-receipt.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  body.replaceChildren(
    el("p", { class: "receipt-line", text: `Handover ${receipt.handoverId} for ${receipt.service} was approved at ${receipt.decision.decidedAt}.` }),
    el("h3", { text: "Accepted versions" }),
    el("div", { class: "table-wrap" }, el("table", { class: "receipt-table" },
      el("thead", null, el("tr", null, el("th", { scope: "col", text: "Item" }), el("th", { scope: "col", text: "Version" }), el("th", { scope: "col", text: "Hash" }), el("th", { scope: "col", text: "Status" }))),
      el("tbody", null, ...receipt.items.map((entry) => el("tr", null,
        el("th", { scope: "row", text: `${dc(entry.code)} ${TITLES[entry.id]}` }),
        el("td", { text: `v${entry.version}` }),
        el("td", null, el("code", { text: short(entry.hash) })),
        el("td", { text: entry.exception ? `${entry.status}, exception: ${entry.exception}` : entry.status })))))),
    el("p", { class: "muted", text: receipt.meaning }),
    // How the readings were made, so a printed keyless receipt is never mistaken for a model run (BUG-015).
    el("p", { class: "receipt-mode", text: `Readings: ${{ model: "read by the visitor's chosen model (code checked every reading)", recorded: `${receipt.extraction?.label}: no model request was used for the readings`, mixed: `partly ${receipt.extraction?.label}, partly read by the visitor's chosen model` }[receipt.extraction?.mode] ?? "not stated"}.` }),
    el("h3", { text: "Signatures" }),
    el("ul", null, ...signatureLines(receipt)),
    el("p", { class: "limits", text: receipt.limits }),
    el("div", { class: "form-actions" },
      el("button", { class: "button", type: "button", "data-key": "download", onclick: download, text: "Download the receipt (JSON)" }),
      el("button", { class: "button quiet", type: "button", "data-key": "print", onclick: () => window.print(), text: "Print or save as PDF" }),
      el("button", { class: "button", type: "button", "data-key": "verify", onclick: verifyStoredReceipt, text: "Verify this receipt" })),
    // replaceChildren() prints null as text, so the check result is spread in only when it exists.
    ...(verification ? [renderVerification(verification)] : []),
  );
}

/** The three signed claims, each with its key id (the keys are demo trust anchors). */
function signatureLines(receipt) {
  const sig = receipt.signatures ?? {};
  const lines = (sig.outgoing ?? []).map((entry) => `Outgoing provider: ${dc(entry.manifest.code)} version ${entry.manifest.version} signed by ${keyName(entry.signature.keyId)} (demo trust anchor).`);
  lines.push(sig.incoming?.result
    ? `Incoming provider: drill on ${dc(sig.incoming.result.code)} version ${sig.incoming.result.runbookVersion} ${sig.incoming.result.result}, signed by ${keyName(sig.incoming.result.signature.keyId)} (demo trust anchor).`
    : "Incoming provider: no signed drill result.");
  lines.push(sig.bankOrganisation
    ? `Bank organisation: approval signed by ${keyName(sig.bankOrganisation.signature.keyId)} on ${longDate(String(sig.bankOrganisation.signature.signedAt).slice(0, 10))}.`
    : "Bank organisation: not signed.");
  lines.push(sig.approver
    ? `Approver: ${sig.approver.label}, key ${sig.approver.event.approverKeyId} (proves this browser only).`
    : "Approver: not signed.");
  return lines.map((text) => el("li", { text }));
}

/** One line per check from desk.verifyReceipt. */
function renderVerification(result) {
  return el("div", { class: "verify" },
    el("h3", { text: result.ok ? "Receipt check: valid" : "Receipt check: not valid" }),
    el("ul", { class: "checks" }, ...result.checks.map((check) => el("li", { class: check.ok ? "pass" : "fail", text: `${check.ok ? "Pass" : "Fail"}, ${check.check}: ${check.reason}` }))));
}

/** The keyless switch and its persistent label (the banner stays on screen while keyless is on). */
function renderKeyless() {
  const banner = document.querySelector("#keyless-banner");
  const toggle = document.querySelector("#keyless-switch");
  toggle.checked = keyless.active;
  banner.hidden = !keyless.active;
  banner.textContent = keyless.active ? keyless.label : "";
}

function renderAll() {
  // Keep keyboard focus on the control the visitor just used: a re-render replaces the buttons.
  // When that control is gone or disabled (a busy or finished step), focus goes to its step's
  // heading, or the checklist's result line, never to <body> (BUG-023).
  const focusKey = document.activeElement?.dataset?.key;
  const focusHome = document.activeElement?.closest?.("li.step, #checklist")?.id;
  renderKeyless();
  document.querySelector("#steps-wait").hidden = assistant !== "loading";
  renderForm();
  renderCase();
  renderRegister();
  renderSteps();
  renderChecklist();
  renderDiff();
  renderReceipt();
  renderMessage();
  if (focusKey) {
    const same = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]:not(:disabled)`);
    if (same) same.focus({ preventScroll: true });
    // The checklist's result line sits under the row the visitor used; it is scrolled into view if needed.
    else document.querySelector(focusHome === "checklist" ? "#readiness" : `#${focusHome} h3`)?.focus();
  }
}

// ---------- wiring ----------

document.querySelector("#create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  syncCutover();
  const input = Object.fromEntries(new FormData(form));
  const result = desk.create({ ...input });
  const error = document.querySelector("#create-error");
  error.hidden = result.ok;
  error.textContent = result.ok ? "" : result.reason;
  if (result.ok) {
    delete form.dataset.filled;
    setMessage("Handover created in this browser. Start the steps below.", "ok");
  } else {
    // Move focus to the field the desk refused (WCAG 3.3.1): the error is announced and the field is reached.
    const target = result.field === "cutoverDate" ? cutoverPart("day") : form.elements[result.field];
    target?.focus();
  }
});

document.querySelector("#reset").addEventListener("click", () => {
  if (!globalThis.confirm("Start over? This clears the case in this browser, including the private terms and any approval.")) return;
  desk.reset();
  delete document.querySelector("#create-form").dataset.filled;
  passages = [];
  verification = null;
  setMessage("The demo case is loaded again. Nothing was sent to a provider.", "ok");
});

for (const name of ["month", "year"]) cutoverPart(name).addEventListener("change", onCutoverChange);
cutoverPart("day").addEventListener("change", syncCutover);
document.querySelector("#keyless-switch").addEventListener("change", (event) => setKeyless(event.currentTarget.checked));

// Two tabs share this browser's case: show another tab's save at once (a running step's own save
// is refused instead, by desk.save, and says so).
window.addEventListener("storage", (event) => {
  if (event.key === "handover-desk:keyless") return renderAll();
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  if (busy) return;
  const before = desk.state.handoverId;
  desk.state = desk.load();
  if (desk.state.handoverId !== before) {
    passages = [];
    verification = null;
    delete document.querySelector("#create-form").dataset.filled;
  }
  setMessage("This case changed in another tab. This tab now shows the latest version.", "ok");
  renderAll();
});

// A card a page step opened (consent or provider window) is brought into view while the step waits.
new MutationObserver((records) => {
  if (!busy) return;
  for (const node of records.flatMap((record) => [...record.addedNodes])) {
    if (node.nodeType === 1 && node.matches(".ns-consent") && node.querySelector(".ns-consent-actions")) bringCardIntoView(node);
  }
}).observe(document.querySelector("#agent-app"), { childList: true, subtree: true });

// Every save (page button, assistant action, approval) re-renders the whole page.
const save = desk.save.bind(desk);
desk.save = () => {
  const written = save();
  renderAll();
  return written;
};

if (typeof document !== "undefined") {
  document.querySelector("#limits-line").textContent = LIMITS_LINE;
  renderAll();
}
