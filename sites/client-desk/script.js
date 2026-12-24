// The client desk's page: four views in one document (Home, The check, Receipt, How it works).
// All case state and rules live in lib/desk.js (the one page object the buttons, the keyless
// driver and the assistant's actions share). This file only renders desk.state and calls desk
// methods. One document, so "Always allow", the chat and the runtime survive moving around.
// The private terms stay in this browser: held in localStorage, checked in code, never sent.
import { STALE_CASE, desk } from "./lib/desk.js";
import { ITEMS, LIMITS_LINE, LOCAL_ORIGINS, ORIGINS, RECORDED_EXTRACTION_LABEL, STORAGE_KEY } from "./lib/handover-contract.js";
import { RECORDED_INCOMING_REPLY, keyless } from "./lib/keyless.js";
import { recordedExtraction } from "./lib/recorded-extraction.js";
import { readiness } from "./lib/validate.js";
import { canonRef, shownRef } from "./lib/reference.js";
import { panel } from "./panel.js";

/** Demo: the incident register is stored with the exception status "Refused" (our check refused it). */
const EXCEPTION_STATUS_FOR = { "incident-register": "Refused" };

const TITLES = {
  "backup-restore": "Backup restore runbook",
  "payment-failover": "Payment failover runbook",
  "identity-recovery": "Identity recovery runbook",
  "access-removal": "Service account removal record",
  "credential-rotation": "Credential rotation record (no values)",
  "incident-register": "Incident register",
};
/** The same six items in plain words, for the check. */
const PLAIN = {
  "backup-restore": "Recovery plan for backups",
  "payment-failover": "Recovery plan for payments",
  "identity-recovery": "Recovery plan for logins",
  "access-removal": "Old accounts switched off",
  "credential-rotation": "Passwords changed",
  "incident-register": "List of past problems",
};
const STEP_NAMES = ["Collect the evidence", "Test the plan", "Find out why", "Get it fixed", "Test it again", "Sign"];
const VIEW_TITLES = { home: "Handover Desk: test the handover before you sign it", check: "The check: Handover Desk", receipt: "The receipt: Handover Desk", how: "How it works: Handover Desk" };

/** The receipt check result shown under "Verify this receipt" (null until run). */
let verification = null;
/** What the address bar shows: the view and, in the check, the step. */
let at = { view: "home", step: 1 };
/**
 * The assistant runtime: "loading" until site.js has booted it, then "ready" or "failed". Buttons
 * that open a consent card or the provider's window wait for it, so a click on a slow first load
 * never falls back to a browser confirm or the runtime's generic window dialog (BUG-017).
 */
let assistant = "loading";
let busy = "";
/** True while one click works through several steps: no other control may start in between. */
let queued = false;
/** The last result: errors are shown on the screen, the rest is only read out. */
const message = { text: "", kind: "", at: "" };
/** Proof drawers the visitor opened: a re-render keeps them open. */
const openProofs = new Set();

/** site.js reports the runtime's boot: "ready" (cards and window prompt wired) or "failed". */
export function assistantBooted(state) {
  assistant = state;
  renderAll();
}

// ---------- view state: what the page needs across a reload and the desk does not keep ----------

const VIEW_KEY = "handover-desk:view";
function viewState() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(VIEW_KEY)); } catch { /* a damaged entry is dropped */ }
  return saved?.handoverId === desk.state.handoverId ? saved : { handoverId: desk.state.handoverId, passages: [], opened: false };
}
function keep(change) {
  localStorage.setItem(VIEW_KEY, JSON.stringify({ ...viewState(), ...change }));
}
/**
 * site.js reports an "Always allow": only then is version two read without a click. Kept in memory,
 * like the runtime's own grant: after a reload it asks again, so nothing is read by itself.
 */
const always = new Set();
export function rememberAlways(host) {
  always.add(host);
}

/**
 * site.js passes on the reference from the provider's own tool result when the live assistant sent
 * the correction. Kept in view state only: the desk records it itself when version two is read.
 */
export function noteReference(reference) {
  if (desk.correctionRequest("backup-restore", 1) || viewState().reference === reference) return;
  keep({ reference });
  renderAll();
}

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

const $ = (selector) => document.querySelector(selector);
const short = (hash) => (hash ? `${hash.slice(0, 12)}…` : "not read");
const originHost = (origin) => { try { return new URL(origin).host; } catch { return origin || "unknown"; } };
const plainName = (name) => String(name || "").replace(/\s*\(fictional\)\s*$/i, "");

/** Display only: refusals from the desk carry codes and contract words; the screen uses the recording's. */
function plain(text) {
  return String(text ?? "")
    .replace(/R-?07/g, "the recovery plan")
    .replace(/outgoing provider/g, "leaving provider").replace(/incoming provider/g, "new provider")
    .replace(/outgoing/g, "leaving provider").replace(/incoming/g, "new provider")
    .replace(/^The visitor declined/, "You declined")
    .replace(/[Kk]eyless/g, "recorded");
}

function badge(status) {
  const kind = String(status || "not checked").toLowerCase().replace(/\s+/g, "-");
  return el("span", { class: `badge badge-${kind}`, text: status || "Not checked" });
}

/** The newest fetched version of one runbook or record code, or null. */
function latestFetched(code) {
  const versions = Object.values(desk.state.fetched).filter((entry) => entry.code === code);
  return versions.length ? versions.sort((a, b) => b.version - a.version)[0] : null;
}
const fetchedVersion = (code, version) => desk.state.fetched[`${code}@v${version}`] ?? null;
const drill = (version) => desk.state.drills?.[`R-07@v${version}`] ?? null;

/** The reference of the correction request, when the desk holds one. */
function savedReference() {
  return desk.state.providerResponses.filter((entry) => entry.reference).pop()?.reference ?? viewState().reference ?? "";
}

/** Which of the six steps are finished, from saved state only, so a reload never undoes one. */
function doneSteps() {
  const d1 = drill(1);
  const v2 = fetchedVersion("R-07", 2);
  return [
    ITEMS.every((item) => latestFetched(item.code)),
    Boolean(d1),
    Boolean(d1?.incomingRequestCheckedAt) && Boolean(viewState().passages.length || desk.correctionRequest("backup-restore", 1) || v2),
    Boolean(v2),
    drill(2)?.result === "pass",
    Boolean(desk.state.receipt),
  ];
}
function firstOpen() {
  const index = doneSteps().indexOf(false);
  return index < 0 ? 6 : index + 1;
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
    const result = drill(served?.version ?? 0);
    if (result) parts.push(`Drill: ${keyName(result.signature?.keyId) || "signed"}, checked against the pinned key`);
  }
  return parts.length ? parts.join("; ") : "Not read yet";
}

/** Who ran the test and how it is labelled. The real drill and the stored runs are kept apart. */
function testBasis(item, served) {
  if (item.kind === "record") {
    return item.id === "access-removal" ? "The bank's own access log (checked in code)" : "No second source (provider text only)";
  }
  if (item.code === "R-07") {
    return served && drill(served.version)
      ? "Real controlled drill on a disposable test database, run by the new provider"
      : "Not run yet: the new provider's drill has not run on this version";
  }
  return "Stored demo run from the new provider (simulated, not a live drill)";
}

// ---------- messages ----------

const liveRegion = $("#message");
const messageNode = el("p", { class: "message", hidden: true });

function setMessage(text, kind = "", where = "") {
  message.text = text;
  message.kind = kind;
  message.at = where;
  renderMessage();
}

function renderMessage() {
  const text = busy ? `Working: ${busy}` : message.text;
  messageNode.textContent = text;
  // renderAll runs on every save: an unchanged text is not set again, so it is not announced again.
  if (liveRegion.textContent !== text) liveRegion.textContent = text;
  messageNode.className = `message ${busy ? "busy" : message.kind}`.trim();
  const here = at.view === "check" ? `step-${at.step}` : at.view;
  messageNode.hidden = !text || (!busy && message.at !== here) || (!busy && message.kind === "ok");
  const home = at.view === "check" ? $(`#step-${at.step} .go`) : at.view === "receipt" ? $("#receipt-body") : null;
  // In the check it sits under the button, so the button does not move while it works.
  if (home) at.view === "check" ? home.after(messageNode) : home.before(messageNode);
  else $(`#v-${at.view}`)?.prepend(messageNode);
}

// ---------- dialogs: the bank confirms every irreversible step ----------

const dialog = $("#confirm-dialog");

/**
 * Ask the visitor to confirm. Shows the exact arguments first (C38).
 *
 * :return: {ok, reason} where ok is true on confirm.
 */
function confirmDialog({ title, body, args = "", confirmLabel, reason = false }) {
  $("#dialog-title").textContent = title;
  $("#dialog-body").textContent = body;
  $("#dialog-args").textContent = args;
  $("#dialog-args").hidden = !args;
  const reasonLabel = $("#dialog-reason-label");
  const reasonInput = $("#dialog-reason");
  reasonLabel.hidden = !reason;
  reasonInput.value = "";
  dialog.dataset.reason = reason ? "1" : "";
  showReasonError(false);
  $("#dialog-confirm").textContent = confirmLabel;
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
  $("#dialog-reason-error").hidden = !show;
  $("#dialog-reason").setAttribute("aria-invalid", String(show));
}

// A reason is required: an empty or blank one keeps the dialog open with the error under the field.
$("#dialog-confirm").addEventListener("click", (event) => {
  const input = $("#dialog-reason");
  if (dialog.dataset.reason !== "1" || input.value.trim()) return;
  event.preventDefault();
  showReasonError(true);
  input.focus();
});

// ---------- actions (each calls one desk method, then the page re-renders) ----------

/** The heading of the screen the visitor is on: where focus goes when its control is gone. */
function heading() {
  return $(at.view === "check" ? `#step-${at.step} h2` : `#v-${at.view} h1`);
}
panel.returnFocus = () => heading()?.focus({ preventScroll: true });

/** Run one desk call. quiet: keep a "not yet" answer to ourselves. */
async function run(label, work, { quiet = false } = {}) {
  const where = at.view === "check" ? `step-${at.step}` : at.view;
  busy = label;
  // A stale save flagged during an assistant action belongs to that action, not to this step.
  desk.staleWrite = false;
  message.at = where;
  renderAll();
  try {
    const result = await work();
    if (desk.staleWrite) {
      // Another tab saved the case while this step ran: its write was refused and the latest case loaded.
      desk.staleWrite = false;
      setMessage(STALE_CASE, "error", where);
      return null;
    }
    if (result && result.ok === false) {
      setMessage(plain(result.reason), "error", where);
    } else if (result && result.result) {
      // A drill that fails is a finished drill: say what it found, not that it "succeeded".
      setMessage(`${label}: the drill ${result.result === "pass" ? "passed" : "failed"}.`, "ok", where);
    } else {
      setMessage(`${label}: done.`, "ok", where);
    }
    return result;
  } catch (error) {
    if (!quiet) setMessage(`${label} failed: ${plain(error.message)}`, "error", where);
    return null;
  } finally {
    busy = "";
    renderAll();
    // A dialog that closed onto a re-rendered opener leaves focus on <body>: bring it back here (BUG-023).
    if (!document.activeElement || document.activeElement === document.body) heading()?.focus({ preventScroll: true });
  }
}

const readEvidence = () => run("Collecting the evidence", () => desk.fetchEvidence({}));
const runDrill = (version) => run("Running the drill", () => desk.runDrill({ code: "R-07", version }));
/** Step 3: the recorded reply of the new provider's agent, cross-checked in code against the signed request. */
const explainFailure = () => run("Asking why", () => keyless.explainDrill(1));
/** Step 4: the correction request, sent through the leaving provider's own window. */
const requestCorrection = () => run("Sending your request", () => keyless.requestCorrection(1));

/** Route the need of a checked drill failure to the leaving provider, keep the cited passage. */
function findPassage() {
  const request = drill(1)?.evidenceRequest;
  return run("Finding the passage", async () => {
    let found;
    if (keyless.active) {
      found = await keyless.searchOutgoing(1);
    } else {
      const origin = desk.state.outgoing.origin;
      if (!(await desk.ask(origin, desk.state.outgoing.name, `Search this provider's evidence for: ${request.need}. Sends that text only, no client data.`))) {
        return { ok: false, reason: "You declined contact with the leaving provider. Nothing was searched." };
      }
      const url = new URL("/api/evidence/search", origin);
      url.searchParams.set("q", request.need);
      url.searchParams.set("limit", "3");
      const { status, body } = await desk.getJson(url);
      found = status === 200 ? body : { ok: false, reason: `The leaving provider answered ${status}.` };
    }
    if (!Array.isArray(found?.results)) return found;
    if (!found.results.length) return { ok: false, reason: "The leaving provider's evidence had no matching passage." };
    keep({ passages: found.results });
    return { ok: true };
  });
}

/** Step 3 in one go: the reply, then the search it asks for. Each part keeps its own check. */
async function solveWhy() {
  if (!drill(1)?.incomingRequestCheckedAt) await explainFailure();
  if (drill(1)?.incomingRequestCheckedAt) await findPassage();
}

/** What the page can do by itself for each step. Publishing (step 4) and signing (step 6) stay human. */
const STEP_WORK = [readEvidence, () => runDrill(1), solveWhy, requestCorrection, () => runDrill(2), () => checkReadings()];

/**
 * Do every step that is still missing up to this one, on its own screen, with its own consent
 * card. A step counts only when its saved result is there, so a refusal, an error or a decline
 * stops the walk on that step with its message.
 */
async function runTo(target) {
  if (queued || busy) return;
  const { handoverId } = desk.state;
  queued = true;
  try {
    for (let step = 1; step <= target; step += 1) {
      if (doneSteps()[step - 1]) continue;
      history.replaceState(null, "", `#check/${step}`);
      route();
      const live = !keyless.active && (step === 4 || (step === 3 && !drill(1)?.incomingRequestCheckedAt));
      if (live) return setMessage("This step is for the live assistant, because recorded replies are off.", "", `step-${step}`);
      if (step === 4 && savedReference()) return;
      await STEP_WORK[step - 1]();
      if (!doneSteps()[step - 1] || desk.state.handoverId !== handoverId) return;
      // The visitor went to another screen meanwhile: what ran is kept, nothing more starts.
      if (at.view !== "check" || at.step !== step) return;
    }
  } finally {
    queued = false;
    renderAll();
  }
}

/** With an AI key saved: put the question in the chat and send it. The visitor sees the whole turn. */
function askAssistant(text) {
  panel.open();
  const input = $("#ns-input");
  if (!input) return setMessage("The assistant could not load. Use the recorded reply.", "error", `step-${at.step}`);
  input.value = text;
  $("#ns-send").click();
}

async function readPublished({ quiet = false } = {}) {
  const reference = canonRef($("#reference")?.value ?? shownRef(savedReference()));
  if (!reference) {
    setMessage("Enter the request reference, for example REQA1B2C3, from the leaving provider.", "error", `step-${at.step}`);
    return;
  }
  const result = await run("Reading version two", () => (keyless.active ? keyless.readPublished(reference) : desk.fetchEvidence({ ids: ["backup-restore"], reference })), { quiet });
  // The provider answers with its current version when the reference is not published yet.
  if (result?.items && !result.items.some((entry) => entry.version === 2) && !quiet) {
    setMessage(`${shownRef(reference)} has no version two yet. Publish it on the leaving provider's page first.`, "error", `step-${at.step}`);
  }
}

/** Back from the leaving provider's tab: read version two, only for a visitor who chose "Always allow". */
function autoRead() {
  if (document.visibilityState !== "visible" || busy || queued || assistant === "loading" || at.view !== "check" || at.step !== 4) return;
  const view = viewState();
  if (!view.opened || !always.has(originHost(desk.state.outgoing.origin)) || !savedReference() || fetchedVersion("R-07", 2)) return;
  readPublished({ quiet: true });
}

function checkReadings() {
  const extractions = ITEMS.map((item) => {
    const served = latestFetched(item.code);
    return served ? recordedExtraction(item.code, served.version) : null;
  }).filter(Boolean);
  return run("Checking the six items", () => (keyless.active ? keyless.checkAll() : desk.checkEvidence({ extractions }, "recorded")));
}

function runExceptionDialog(id) {
  const item = ITEMS.find((entry) => entry.id === id);
  const status = EXCEPTION_STATUS_FOR[id] ?? "Unverified";
  return confirmDialog({
    title: `Accept "${PLAIN[id]}" (${dc(item.code)}) as a named exception?`,
    body: status === "Refused"
      ? `Our check refused it: no named owner. It goes on the receipt as a named exception, with your reason and the status "Refused". This cannot be undone once the handover is approved.`
      : `This item is not critical and is only a claim. It goes on the receipt as a named exception, with your reason and the status "${status}". This cannot be undone once the handover is approved.`,
    confirmLabel: "Accept exception",
    reason: true,
  }).then(async ({ ok, reason }) => {
    if (!ok) return;
    await run("Recording the exception", () => desk.addException({ id, reason, status }));
    // When the exception opens approval, that is the next action: focus it (BUG-031).
    $('[data-key="approve"]:not(:disabled)')?.focus();
  });
}

function approve() {
  const args = desk.approvalArgs();
  const lines = args.acceptedVersions.map((entry) => `${entry.code} v${entry.version}  ${entry.hash}`).join("\n");
  return confirmDialog({
    title: "Approve the handover?",
    body: "The bank accepts exactly these versions and hashes. Responsibility for the service moves on approval. This cannot be undone.",
    args: lines,
    confirmLabel: "Approve handover",
  }).then(async ({ ok }) => {
    if (!ok) return;
    const result = await run("Approving the handover", () => (keyless.active ? keyless.approve() : desk.approve(args)));
    if (result?.ok) go("#receipt");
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
      title: "Approve the handover?",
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

/** Recorded replies on or off. */
function setKeyless(on) {
  if (on) keyless.on();
  else keyless.off();
  setMessage(on ? keyless.label : "Recorded replies are off: the live assistant answers with your key.", "ok", at.view === "check" ? `step-${at.step}` : at.view);
  renderAll();
}

function startOver() {
  if (!globalThis.confirm("Start over? This clears the case in this browser, including the private terms and any approval.")) return;
  localStorage.removeItem(VIEW_KEY);
  desk.reset();
  delete $("#create-form").dataset.filled;
  verification = null;
  shown.clear();
  openProofs.clear();
  setMessage("The demo case is loaded again. Nothing was sent to a provider.", "ok");
  go("#check/1");
}

// ---------- rendering helpers ----------

/** Display only: "HD-20261217-54E0" reads as "Case 54E0 · opened 17 December 2026"; the stored id is unchanged. */
function caseLabel(id) {
  const m = /^HD-(\d{4})(\d{2})(\d{2})-([0-9A-Z]+)$/.exec(id || "");
  return m ? `Case ${m[4]}, opened ${longDate(`${m[1]}-${m[2]}-${m[3]}`)}` : (id || "Handover case");
}

/** Display only: "R-07" reads "R07". Stored codes, the receipt JSON and signed data are unchanged. */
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

/** The thread of the whole product: records 101, 102 and 103. */
function records(back, extra = {}, untested = "") {
  const label = untested ? `Records 101, 102 and 103. ${untested}` : back === 3 ? "All three records came back" : "Two of three records came back, 103 is missing";
  return el("ul", { class: `records ${extra.class ?? ""}`, style: extra.style, "aria-label": label },
    ...[101, 102, 103].map((id, index) => el("li", { class: untested ? "rec todo" : index < back ? "rec" : "rec gone" },
      el("b", { text: String(id) }), el("span", { text: untested || (index < back ? "Came back" : "Missing") }))));
}

/** Step 1 and 6: the six documents by their plain names, outlined until the given state is true of them. */
function docs(state, filled, excepted = new Set(), extra = {}) {
  return el("ul", { class: `docs ${extra.class ?? ""}`, style: extra.style, "aria-label": `Six documents: ${state.toLowerCase()}${excepted.size ? ", one as a named exception" : ""}` },
    ...ITEMS.map((item) => el("li", { class: excepted.has(item.id) ? "rec found" : filled ? "rec" : "rec todo" },
      el("strong", { text: PLAIN[item.id] }), el("span", { text: excepted.has(item.id) ? "Named exception" : state }))));
}

/** Step 3 and 4: the last two steps of the plan, with the gap where the missing one belongs. */
function planBlocks(gap, state = "") {
  return el("ol", { class: "plan", "aria-label": "The end of the recovery plan" },
    el("li", { class: "rec" }, el("span", { text: "Step 4" }), el("strong", { text: "Restore the copy" })),
    el("li", { class: state ? "rec found" : "rec gone" }, el("span", { text: state || "Missing step" }), el("strong", { text: gap })),
    el("li", { class: "rec" }, el("span", { text: "Step 5" }), el("strong", { text: "Check and restart" })));
}
const REPLAY = "Replay the changes made since the copy";
const inPlain = (text) => el("p", { class: "plain" }, el("b", { text: "In plain words: " }), text);

const leaving = () => el("strong", { class: "co leaving", text: `the leaving provider, ${plainName(desk.state.outgoing.name).split(" ")[0]}` });
const newOne = () => el("strong", { class: "co new", text: `the new provider, ${plainName(desk.state.incoming.name).split(" ")[0]}` });

function button(key, label, onclick, { disabled = false, needsRuntime = true, secondary = false } = {}) {
  return el("button", { type: "button", class: secondary ? "link" : "btn", "data-key": key, disabled: disabled || queued || busy !== "" || (needsRuntime && assistant === "loading"), onclick, text: label });
}
const next = (step, label) => el("a", { class: "btn", "data-key": "next", href: `#check/${step}`, text: label });
const h2 = (step, ...children) => el("h2", { tabindex: "-1", "data-key": `heading-${step}` }, ...children);
const say = (...children) => el("p", { class: "say" }, ...children);
const em = (text) => el("em", { text });

function proof(id, ...children) {
  const node = el("details", { class: "proof" }, el("summary", { "data-key": `proof-${id}`, text: "Show the proof" }), el("div", { class: "proof-body" }, ...children));
  node.open = openProofs.has(id);
  node.addEventListener("toggle", () => openProofs[node.open ? "add" : "delete"](id));
  return node;
}

// ---------- the six steps: each returns its screen {body, main, extra} ----------

/**
 * Entrance motion: a result arrives once, when it first shows. The page re-renders often, so a
 * re-render resumes the motion where it was (--gone) and never replays it. Nothing waits for it.
 */
const shown = new Map();
function fresh(key) {
  if (busy) return {};
  if (!shown.has(key)) shown.set(key, performance.now());
  const gone = Math.round(performance.now() - shown.get(key));
  return gone < 2000 ? { class: "arrive", style: `--gone: ${gone}ms` } : {};
}
/** What was already true when the page loaded does not arrive again. */
doneSteps().forEach((done, index) => { if (done) shown.set(`r${index + 1}`, -1e9).set(`t${index + 1}`, -1e9); });
if (Object.keys(desk.state.results).length) shown.set("checked", -1e9);

const SCREENS = [
  function collect() {
    const done = doneSteps()[0];
    const served = ITEMS.map((item) => latestFetched(item.code)).filter(Boolean);
    return {
      body: done
        ? [h2(1, "Six documents arrived, signed."), say("They came from ", leaving(), ". Your bank's private terms stayed in this browser.")]
        : [h2(1, "Collect the evidence."), say("Ask ", leaving(), ", for its documents. You say yes first. Your private terms stay in this browser.")],
      picture: docs(done ? "Signed" : "Not here yet", done, undefined, done ? fresh("r1") : {}),
      main: done ? next(2, "Test the plan") : button("read", "Ask for the documents", readEvidence),
      extra: done && proof(1, el("ul", null, ...served.map((entry) => el("li", null, `${dc(entry.code)} version ${entry.version} `, el("code", { text: short(entry.hash) }), entry.signedManifest ? " signed" : "")))),
    };
  },

  function test() {
    const d1 = drill(1);
    if (!d1) {
      return {
        ready: Boolean(fetchedVersion("R-07", 1)),
        body: [h2(2, "Does the plan really work?"), say("Let ", newOne(), ", run it on a test database with three records. A controlled drill: nothing real is touched.")],
        picture: records(0, "", "Not tested yet"),
        main: button("drill-1", "Test the plan", () => runDrill(1)),
      };
    }
    const failed = d1.result === "fail";
    return {
      body: [
        failed ? h2(2, "The plan failed. ", em("One record is missing.")) : h2(2, "The plan passed."),
        say(failed ? "Two of three records came back. Sign now, and a restore would lose this record." : "All three records came back."),
      ],
      picture: records(failed ? 2 : 3, fresh("r2")),
      main: next(3, "Find out why"),
      extra: proof(2,
        d1.failure ? el("p", { text: `Drill failed at step ${d1.failure.step}, the ${opWords(d1.failure.op)}: ${reasonWords(d1.failure.reason)}. ${d1.failure.detail}` }) : null,
        el("p", null, "Recovery plan version ", String(d1.runbookVersion), " ", el("code", { text: short(d1.versionHash) })),
        el("p", { text: `Signed with the ${keyName(d1.signature?.keyId)}. Checked against the key this desk pinned.` })),
    };
  },

  function why() {
    const d1 = drill(1);
    const passages = viewState().passages;
    const need = d1?.evidenceRequest?.need;
    if (!d1?.incomingRequestCheckedAt) {
      return {
        ready: Boolean(d1),
        body: [h2(3, "Why did it fail?"), say("Ask the agent of ", newOne(), ".")],
        picture: planBlocks("What goes here?"),
        main: keyless.active
          ? button("explain", "Find the missing step", solveWhy)
          : button("ask-live", "Ask the live assistant", () => askAssistant("Ask the new provider why the recovery drill on R-07 version 1 failed, check its evidence request against the signed one, and tell me what it needs.")),
        extra: !keyless.active && button("explain", "Use the recorded reply", solveWhy, { secondary: true }),
      };
    }
    const came = fresh(passages.length ? "r3" : "reply");
    const reply = d1.incomingRequestMode === "recorded"
      ? el("figure", { class: `bubble new recorded-output ${came.class ?? ""}`, style: came.style },
          el("figcaption", { text: "Recorded reply from the new provider's assistant (no key, no model call)" }),
          el("blockquote", { text: `I need: ${RECORDED_INCOMING_REPLY.need}.` }))
      : el("figure", { class: `bubble new ${came.class ?? ""}`, style: came.style },
          el("figcaption", { text: "From the new provider's assistant" }),
          el("blockquote", { text: `I need: ${need}.` }));
    if (!passages.length) {
      return {
        body: [h2(3, "The plan skips a step."), reply,
          /transaction-log replay/i.test(need) && inPlain("the backup is a copy taken earlier. Record 103 was added after that copy, so it only exists in the log of later changes. The plan never replays that log."),
          say("Our code matched this to the signed drill result.")],
        picture: planBlocks("A step belongs here"),
        main: button("passage", "Find that step", findPassage),
        extra: proof(3, el("p", { text: d1.failure?.detail ?? "" }), el("p", { text: `Signed evidence request: ${need}` })),
      };
    }
    const [first, ...rest] = passages;
    const figure = (result) => el("figure", { class: "passage" },
      el("blockquote", null, el("mark", { text: result.passage.text })));
    return {
      body: [h2(3, "Found the missing step."), reply, say("The evidence of ", leaving(), ", already had it."), el("div", { class: `passages ${came.class ?? ""}`, style: came.style }, figure(first)),
        /replay the transaction log/i.test(first.passage.text) && inPlain("after restoring the copy, replay the changes made since.")],
      picture: planBlocks("Replay the changes made since", first.docId.startsWith("INC") ? "Found in an old incident report" : "Found"),
      main: next(4, "Get it fixed"),
      extra: proof(3,
        ...passages.map((result) => el("p", { text: `${result.docId}${result.version ? ` version ${result.version}` : ""}, characters ${result.passage.start} to ${result.passage.end}, document hash ${short(result.docHash)}` })),
        ...rest.map(figure),
        el("p", { text: "Incident 2026/041 is a separate incident record (a review written after a log replay fix). It is not part of the runbook." })),
    };
  },

  function fix() {
    const v1 = fetchedVersion("R-07", 1);
    const v2 = fetchedVersion("R-07", 2);
    if (v2) {
      const changed = v1 ? changedSteps(v1.document, v2.document) : { added: [], removed: [] };
      const replay = changed.added.filter((line) => /replay the transaction log/i.test(line));
      const others = changed.added.filter((line) => !replay.includes(line));
      return {
        body: [h2(4, "Version two is here."), say("The new plan from ", leaving(), ", includes the missing step.")],
        // The new plan's own words for the added step, between the two it sits between.
        picture: el("div", { class: "added" },
          el("ol", { ...fresh("r4"), class: `plan tall ${fresh("r4").class ?? ""}`, "aria-label": "The end of the recovery plan, version two" },
            el("li", { class: "rec" }, el("span", { text: "Step 4" }), el("strong", { text: "Restore the copy" })),
            ...replay.map((line) => el("li", { class: "rec found" }, el("span", { text: "Added in version two" }), el("ins", { text: line }))),
            el("li", { class: "rec" }, el("span", { text: "Step 6" }), el("strong", { text: "Check and restart" }))),
          replay.length && inPlain("replay the changes made since the copy.")),
        main: next(5, "Test it again"),
        extra: v1 && proof(4, el("p", null, "Version 1 ", el("code", { text: short(v1.hash) }), ", version 2 ", el("code", { text: short(v2.hash) })), others.length ? lineList("Also changed in version 2:", "ins", others) : null, changed.removed.length ? lineList("Replaced from version 1:", "del", changed.removed) : null),
      };
    }
    const sent = desk.correctionRequest("backup-restore", 1);
    const live = !sent && viewState().reference;
    const manual = !sent && !live && viewState().manual;
    if (!sent && !live && !manual) {
      const need = drill(1)?.evidenceRequest?.need;
      return {
        ready: Boolean(need),
        body: [h2(4, "Ask for the fix."), say("Ask ", leaving(), ", to add the step. Its own window opens, and nothing is sent until you confirm there.")],
        picture: el("div", { class: "route", role: "img", "aria-label": `The missing step, on its way from your desk to the leaving provider: ${REPLAY.toLowerCase()}` },
          el("p", { class: "from desk", text: "Your desk" }),
          el("i", { "aria-hidden": "true", text: "\u2192" }),
          el("p", { class: "cargo", text: REPLAY }),
          el("i", { "aria-hidden": "true", text: "\u2192" }),
          el("p", { class: "to leaving", text: "The leaving provider" })),
        main: keyless.active
          ? button("correction", "Ask for the fix", requestCorrection)
          : button("ask-live", "Ask the live assistant", () => askAssistant(`Send the leaving provider a correction request for the backup restore runbook: ${need}`)),
        extra: !keyless.active && el("span", { class: "extras" },
          button("correction", "Send the recorded request", requestCorrection, { secondary: true }),
          button("have-reference", "I have a reference", () => { keep({ manual: true }); renderAll(); }, { secondary: true, needsRuntime: false })),
      };
    }
    const reference = sent?.reference ?? (live || "");
    const link = new URL(desk.state.outgoing.origin);
    if (reference) link.searchParams.set("request", reference);
    const opened = viewState().opened;
    const open = el("a", { class: opened ? "link touch-link" : "btn touch-link", "data-key": "provider-link", href: link.href, target: "_blank", rel: "noopener", text: "Open the leaving provider's page", onclick: () => { keep({ opened: true }); setTimeout(renderAll, 0); } });
    const read = button("published", "Read version two", () => readPublished(), { secondary: !opened });
    return {
      body: [
        h2(4, "Now you play the leaving provider."),
        say("Publish version two on the page of ", leaving(), ". Then come back to this tab."),
        reference
          ? el("p", { class: "ref" }, "Your request: ", el("b", { text: shownRef(reference) }))
          : el("label", { class: "ref" }, "Request reference", el("input", { id: "reference", "data-key": "reference", autocomplete: "off", maxlength: 10, placeholder: "REQA1B2C3" })),
        !reference && el("p", { class: "fine", text: "The assistant's reply under Ask shows the reference. It starts with REQ." }),
      ],
      picture: el("figure", { class: "peek" },
        el("div", { class: "peek-site leaving" }, el("span", { class: "peek-button", text: "Publish version two" })),
        el("figcaption", { text: "A picture of the button you'll press there" })),
      main: opened ? read : open,
      extra: opened ? open : read,
    };
  },

  function again() {
    const d2 = drill(2);
    const back = d2?.result === "pass" && !busy;
    if (!back) {
      const failed = d2 && d2.result !== "pass";
      return {
        ready: Boolean(fetchedVersion("R-07", 2)),
        body: [failed ? h2(5, "It failed again.") : h2(5, "Same test. New plan."), say("Now ", newOne(), " runs the same drill on version two.")],
        picture: failed ? records(2) : el("figure", { class: "untested" }, records(0, "", "Not tested yet"), el("figcaption", { text: "Version two, not tested yet" })),
        main: button("drill-2", "Run the same drill", () => runDrill(2)),
      };
    }
    return {
      body: [h2(5, "All three came back."), say("Same drill. Signed, and tied to version two.")],
      picture: records(3, { class: `allback ${fresh("r5").class ?? ""}`, style: fresh("r5").style }),
      main: next(6, "Go to signing"),
      extra: proof(5,
        el("p", null, "Version 2 ", el("code", { text: short(d2.versionHash) })),
        el("p", { text: `Signed with the ${keyName(d2.signature?.keyId)}. Checked against the key this desk pinned.` })),
    };
  },

  function sign() {
    if (desk.state.receipt) {
      return {
        body: [h2(6, "Signed."), say("The receipt names every version.")],
        picture: docs("Accepted", true, new Set(desk.state.receipt.items.filter((entry) => entry.exception).map((entry) => entry.id)), fresh("r6")),
        main: el("a", { class: "btn", "data-key": "next", href: "#receipt", text: "See the receipt" }),
      };
    }
    const results = desk.state.results;
    const ahead = doneSteps().slice(0, 5).includes(false);
    if (ahead || !Object.keys(results).length) {
      return {
        ready: !ahead,
        body: [h2(6, "Before the bank signs."), say("Code checks six items against the evidence, word for word.")],
        picture: docs("Not checked yet", false),
        main: button("check", "Check the six items", checkReadings),
      };
    }
    const ready = desk.summary().readiness.ready;
    const came = fresh("checked");
    const list = el("ul", { class: `items ${came.class ?? ""}`, style: came.style }, ...ITEMS.map((item) => {
      const result = results[item.id];
      const excepted = desk.state.exceptions.some((entry) => entry.id === item.id);
      const word = excepted ? "Named exception" : result?.passes ? "Passes" : item.id === "incident-register" ? "Refused" : "Blocked";
      return el("li", { class: result?.passes && !excepted ? "pass" : "stop" }, el("span", { text: PLAIN[item.id] }), el("b", { text: word }));
    }));
    const more = proof(6, el("p", null, el("a", { href: "#how", onclick: () => { $("#all-items").open = true; }, text: "All six items in full, with versions, keys and quotes" })));
    if (ready) {
      return {
        body: [h2(6, "Ready to sign."), say("This cannot be undone. The receipt names every version."), list],
        main: button("approve", "Approve the handover", approve, { needsRuntime: false }),
        extra: more,
      };
    }
    const blocking = readiness(results).blocking;
    const canExcept = ITEMS.find((item) => results[item.id]?.needsException && !item.critical);
    return {
      body: [
        h2(6, `${NUMBER[ITEMS.filter((item) => results[item.id]?.passes).length]} pass. `, em(canExcept && blocking.length === 1 ? "One is refused." : "Something is blocked.")),
        list,
        canExcept
          ? say("Our check refused the list of past problems: no named owner. To sign anyway, record a named exception.")
          : say(`Still blocking: ${blocking.map((entry) => `${PLAIN[ITEMS.find((item) => item.code === entry.code)?.id] ?? entry.code} (${plain(entry.reason)})`).join("; ")}.`),
      ],
      main: canExcept
        ? button(`exception-${canExcept.id}`, "Record a named exception", () => runExceptionDialog(canExcept.id), { needsRuntime: false })
        : button("check", "Check again", checkReadings),
      extra: more,
    };
  },
];

const NUMBER = ["None", "One", "Two", "Three", "Four", "Five", "All six"];
/** The button of a step whose earlier steps are missing, and what pressing it does. */
const JUMP = ["", "Test the plan", "Find the missing step", "Ask for the fix", "Run the same test", "Get ready to sign"];
function jumpTip(missing) {
  const mine = missing.filter((step) => step < 4);
  const list = (steps) => (steps.length === 1 ? `step ${steps[0]}` : steps.at(-1) - steps[0] === steps.length - 1 ? `steps ${steps[0]} to ${steps.at(-1)}` : `steps ${steps.join(", ")}`);
  const first = `You jumped ahead, and that is fine. This needs ${list(missing)} first.`;
  if (!missing.includes(4)) return `${first} One press does ${missing.length > 1 ? "them" : "it"} for you, and still asks before contacting anyone.`;
  return `${first} ${mine.length ? `One press does ${list(mine)} for you, and still asks before contacting anyone. Then it stops at step 4, because only` : "It takes you to step 4, because only"} the leaving provider can publish the fix.`;
}

/** The plan's steps that differ between two signed versions (step numbers ignored). */
function changedSteps(oldDoc, newDoc) {
  const steps = (doc) => String(doc).split("Steps:")[1]?.trim().split(/\s(?=\d{1,2}\. )/) ?? [];
  const bare = (line) => line.replace(/^\d{1,2}\.\s*/, "");
  const before = new Set(steps(oldDoc).map(bare));
  const after = new Set(steps(newDoc).map(bare));
  return { added: steps(newDoc).filter((line) => !before.has(bare(line))), removed: steps(oldDoc).filter((line) => !after.has(bare(line))) };
}
const lineList = (title, tag, lines) => el("div", null, el("p", { text: title }), el("ul", null, ...lines.map((line) => el("li", null, el(tag, { text: line })))));

function renderRail(done) {
  $("#rail-now").textContent = `Step ${at.step} of 6: ${STEP_NAMES[at.step - 1]}`;
  $("#rail-list").replaceChildren(...STEP_NAMES.map((name, index) => {
    const step = index + 1;
    const now = step === at.step;
    const label = [el("i", { "aria-hidden": "true", text: String(step) }), el("span", { text: name }), done[index] ? el("span", { class: "sr-only", text: " (done)" }) : null];
    const tick = done[index] ? fresh(`t${step}`) : {};
    return el("li", { class: `${done[index] ? "done" : ""} ${now ? "now" : ""} ${tick.class ?? ""}`.trim(), style: tick.style },
      el("a", { href: `#check/${step}`, "data-key": `rail-${step}`, "aria-current": now ? "step" : null }, ...label));
  }));
}

function renderSteps() {
  const done = doneSteps();
  renderRail(done);
  // Only the step on screen is built: one screen at a time, one main button.
  const screen = SCREENS[at.step - 1]();
  if (screen.ready === false) {
    const missing = done.slice(0, at.step - 1).flatMap((ok, index) => (ok ? [] : [index + 1]));
    screen.main = button("run-to", JUMP[at.step - 1], () => runTo(at.step));
    screen.extra = null;
    screen.tip = el("p", { class: "tip", text: jumpTip(missing) });
  }
  $("#step-list").replaceChildren(el("section", { id: `step-${at.step}`, class: `step ${done[at.step - 1] ? "done" : "current"}` },
    ...screen.body.filter(Boolean),
    ...(screen.picture ? [screen.picture] : []),
    el("div", { class: "go" },
      screen.main,
      screen.extra || null,
      el("a", { class: "back", "data-key": "back", href: at.step === 1 ? "#home" : `#check/${at.step - 1}`, text: "Back" })),
    ...(screen.tip ? [screen.tip] : [])));
}

// ---------- receipt ----------

function renderReceipt() {
  const body = $("#receipt-body");
  const { receipt } = desk.state;
  if (!receipt) {
    body.replaceChildren(
      say("Nothing is signed yet. A receipt appears here after the bank approves."),
      el("p", null, el("a", { class: "btn", href: "#check", text: "Go to the check" })));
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
    el("p", { class: "receipt-line", text: `${plainName(desk.state.bank)} approved the handover of the ${receipt.service.toLowerCase()} on ${longDate(receipt.decision.decidedAt.slice(0, 10))}.` }),
    records(3, "small"),
    el("div", { class: "actions no-print" },
      button("download", "Download the receipt", download, { needsRuntime: false }),
      button("verify", "Verify this receipt", verifyStoredReceipt, { needsRuntime: false, secondary: true }),
      button("print", "Print or save as PDF", () => window.print(), { needsRuntime: false, secondary: true })),
    // replaceChildren() prints null as text, so the check result is spread in only when it exists.
    ...(verification ? [renderVerification(verification)] : []),
    el("p", { class: "no-print" }, "Check it yourself offline: run ", el("code", { text: "node tools/verify-receipt.mjs receipt.json" }), " from ", el("a", { href: "https://github.com/PRushi00/handover-desk", rel: "noopener", target: "_blank", text: "the public code" }), "."),
    el("h2", { text: "Accepted versions" }),
    el("div", { class: "table-wrap" }, el("table", { class: "receipt-table" },
      el("thead", null, el("tr", null, el("th", { scope: "col", text: "Item" }), el("th", { scope: "col", text: "Version" }), el("th", { scope: "col", text: "Hash" }), el("th", { scope: "col", text: "Status" }))),
      el("tbody", null, ...receipt.items.map((entry) => el("tr", null,
        el("th", { scope: "row", text: `${dc(entry.code)} ${TITLES[entry.id]}` }),
        el("td", { text: `v${entry.version}` }),
        el("td", null, el("code", { text: short(entry.hash) })),
        el("td", { text: entry.exception ? `${entry.status}, exception: ${entry.exception}` : entry.status })))))),
    el("p", { text: receipt.meaning }),
    // How the readings were made, so a printed keyless receipt is never mistaken for a model run (BUG-015).
    el("p", { class: "receipt-mode", text: `Readings: ${{ model: "read by the visitor's chosen model (code checked every reading)", recorded: `${receipt.extraction?.label}: no model request was used for the readings`, mixed: `partly ${receipt.extraction?.label}, partly read by the visitor's chosen model` }[receipt.extraction?.mode] ?? "not stated"}.` }),
    el("h2", { text: "Signatures" }),
    el("ul", { class: "signatures" }, ...signatureLines(receipt)),
    el("p", { class: "limits", text: receipt.limits }),
    el("p", { class: "fine", text: `${caseLabel(receipt.handoverId)}. All companies and records are made up.` }),
  );
}

/** The signed claims, each with its key id (the keys are demo trust anchors). */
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
  const passed = result.checks.filter((check) => check.ok).length;
  return el("div", { class: "verify" },
    el("h2", { text: result.ok ? `Receipt is valid: ${passed} of ${result.checks.length} checks pass` : "Receipt check: not valid" }),
    el("ul", null, ...result.checks.map((check) => el("li", { class: check.ok ? "pass" : "fail", text: `${check.ok ? "Pass" : "Fail"}, ${check.check}: ${check.reason}` }))));
}

// ---------- How it works: the six items in full, and the visitor's own case ----------

function renderChecklist() {
  $("#items-body").replaceChildren(...ITEMS.map((item) => {
    const result = desk.state.results[item.id];
    const served = result ? fetchedVersion(item.code, result.version) : latestFetched(item.code);
    const checks = result?.checks ?? [];
    // data-label: below 66rem each row is a card and each cell shows its column name (BUG-021).
    return el("tr", { role: "row" },
      el("th", { scope: "row", role: "rowheader" },
        el("span", { class: "item-title", text: `${dc(item.code)} ${TITLES[item.id]}` }),
        el("span", { class: "item-critical", text: item.critical ? "Critical: must be Verified" : "Not critical" })),
      el("td", { role: "cell", "data-label": "Status" }, badge(result?.status ?? "Not checked"), result?.passes ? el("span", { text: " Passes" }) : null),
      el("td", { role: "cell", "data-label": "Version and hash" }, served ? el("code", { text: `v${served.version} ${short(served.hash)}` }) : "Not read yet"),
      el("td", { role: "cell", "data-label": "Test basis" }, testBasis(item, served)),
      el("td", { role: "cell", "data-label": "Signed by" }, signedBy(item, served)),
      el("td", { role: "cell", "data-label": "Checks" }, checks.length
        ? el("details", null, el("summary", { text: `${checks.filter((c) => c.pass).length} of ${checks.length} checks pass` }),
            el("ul", null, ...checks.map((c) => el("li", { class: c.pass ? "pass" : "fail", text: `${c.pass ? "Pass" : "Fail"}: ${c.reason}` }))))
        : "Not checked"),
      el("td", { role: "cell", "data-label": "Quote checked in code" }, result?.quote ? el("blockquote", { class: "quote", text: result.quote }) : null));
  }));
  const mode = [...new Set(Object.values(desk.state.results).map((r) => r.extractionMode))];
  $("#reading-mode").textContent = mode.length === 0
    ? "Readings: none checked yet."
    : `Readings: ${mode.includes("recorded") ? RECORDED_EXTRACTION_LABEL : "model reading (live)"}${mode.includes("model") && mode.includes("recorded") ? " and model reading" : ""}. Code decides every status.`;
  const ready = readiness(desk.state.results);
  $("#readiness").textContent = desk.state.receipt
    ? "Approved. The versions are fixed on the receipt."
    : ready.ready ? "Every required item passes. The bank can approve." : `${ready.blocking.length} of 6 items still block approval.`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const cutoverPart = (name) => $(`#create-form [data-date=${name}]`);

/** The move date is three selects (day, month as words, year). Years run from this year for three more. */
function fillCutoverParts() {
  if (cutoverPart("month").options.length) return;
  cutoverPart("month").append(...MONTH_NAMES.map((name, i) => new Option(name, i + 1)));
  const year = new Date().getUTCFullYear();
  cutoverPart("year").append(...Array.from({ length: 4 }, (_, i) => new Option(year + i, year + i)));
  fillCutoverDays();
}

/** Day options follow the chosen month and year. Keeps the day if it still fits. */
function fillCutoverDays() {
  const day = cutoverPart("day");
  const count = new Date(Date.UTC(Number(cutoverPart("year").value), Number(cutoverPart("month").value), 0)).getUTCDate();
  const keepDay = Math.min(Number(day.value) || 1, count);
  day.replaceChildren(...Array.from({ length: count }, (_, i) => new Option(i + 1, i + 1)));
  day.value = String(keepDay);
}

/** Sets the selects from a stored ISO date. */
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
  $("#create-form [name=cutoverDate]").value = `${year}-${month}-${day}`;
}

function renderOwnCase() {
  const summary = desk.summary();
  const { state } = desk;
  const rows = [
    ["Case", caseLabel(summary.handoverId)],
    ["Service", summary.service],
    ["Bank", summary.organisations.client],
    ["Leaving provider", summary.organisations.outgoing],
    ["New provider", summary.organisations.incoming],
    ["Move date (private)", longDate(state.private.cutoverDate)],
    ["Oldest acceptable test (private)", `${state.private.acceptanceRules.maxTestAgeDays} days`],
  ];
  $("#case-summary").replaceChildren(...rows.flatMap(([term, value]) => [el("dt", { text: term }), el("dd", { text: value })]));
  // Filled once on load (and after a reset): typing is never overwritten by a re-render.
  const form = $("#create-form");
  if (form.dataset.filled) return;
  const values = { bank: state.bank, service: state.service, outgoingName: state.outgoing.name, incomingName: state.incoming.name, cutoverDate: state.private.cutoverDate, maxTestAgeDays: state.private.acceptanceRules.maxTestAgeDays, exitTerms: state.private.exitTerms };
  for (const [name, value] of Object.entries(values)) {
    const input = form.elements[name];
    if (input) input.value = value ?? "";
  }
  fillCutoverParts();
  setCutoverParts(state.private.cutoverDate);
  form.dataset.filled = "1";
}

/** Run locally, the other two sites are the local copies. */
const SITES = ["localhost", "127.0.0.1"].includes(location.hostname) ? LOCAL_ORIGINS : ORIGINS;
/** The links to the two providers carry the request reference, once there is one. */
function linkSites() {
  const reference = savedReference();
  for (const link of document.querySelectorAll("a[data-site]")) {
    const url = new URL(SITES[link.dataset.site]);
    if (reference) url.searchParams.set("request", reference);
    link.href = url.href;
  }
}

function renderAll() {
  // Keep keyboard focus on the control the visitor just used: a re-render replaces the buttons.
  // When that control is gone or disabled, focus goes to the screen's heading, never to <body> (BUG-023).
  const active = document.activeElement;
  const focusKey = active?.dataset?.key;
  const typed = $("#reference")?.value;
  const toggle = $("#keyless-switch");
  toggle.checked = keyless.active;
  $("#keyless-banner").hidden = !keyless.active;
  $("#steps-wait").hidden = assistant !== "loading";
  const begun = doneSteps()[0];
  $("#start").textContent = desk.state.receipt ? "See the check" : begun ? "Continue the check" : "Start the check";
  renderOwnCase();
  if (at.view === "check") renderSteps();
  renderChecklist();
  renderReceipt();
  renderMessage();
  linkSites();
  if (typed && $("#reference")) $("#reference").value = typed;
  if (focusKey && !active.isConnected) {
    const same = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]:not(:disabled)`);
    (same ?? heading())?.focus({ preventScroll: true });
  }
}

// ---------- routing ----------

/**
 * Read the address. #home, #check, #check/3, #receipt, #how. Anything else (such as the skip
 * link's #main) leaves the view as it is. Every step is open; "#check" alone goes to the first unfinished one.
 */
function route({ moved = true } = {}) {
  const [name, number] = location.hash.slice(1).split("/");
  const view = name || "home";
  if (!Object.hasOwn(VIEW_TITLES, view)) return;
  let step = at.step;
  if (view === "check") {
    const open = firstOpen();
    const asked = Number(number);
    step = Number.isInteger(asked) && asked >= 1 && asked <= 6 ? asked : open;
    if (asked !== step) history.replaceState(null, "", `#check/${step}`);
  }
  const newStep = view === "check" && (at.view !== "check" || step !== at.step);
  if (view !== at.view || step !== at.step) message.at = message.kind === "ok" ? "" : message.at;
  at = { view, step };
  document.documentElement.dataset.view = view;
  document.title = VIEW_TITLES[view];
  // The screen to come back to from a provider's site (view.js reads it for "#back").
  keep({ at: view === "check" ? `#check/${step}` : `#${view}` });
  renderAll();
  if (!moved) return;
  if (newStep) {
    // One short transition, restarted on the list that stays: a re-render never replays it.
    const list = $("#step-list");
    list.classList.remove("enter");
    void list.offsetWidth;
    list.classList.add("enter");
  }
  window.scrollTo(0, 0);
  heading()?.focus({ preventScroll: true });
}

function go(hash) {
  if (location.hash === hash) return route();
  location.hash = hash;
}

// ---------- wiring ----------

$("#create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  syncCutover();
  const result = desk.create({ ...Object.fromEntries(new FormData(form)) });
  const error = $("#create-error");
  error.hidden = result.ok;
  error.textContent = result.ok ? "" : plain(result.reason);
  if (result.ok) {
    delete form.dataset.filled;
    localStorage.removeItem(VIEW_KEY);
    verification = null;
    shown.clear();
    setMessage("Handover created in this browser.", "ok");
    go("#check/1");
  } else {
    // Move focus to the field the desk refused (WCAG 3.3.1): the error is announced and the field is reached.
    const target = result.field === "cutoverDate" ? cutoverPart("day") : form.elements[result.field];
    target?.focus();
  }
});
for (const name of ["month", "year"]) cutoverPart(name).addEventListener("change", () => { fillCutoverDays(); syncCutover(); });
cutoverPart("day").addEventListener("change", syncCutover);
$("#reset").addEventListener("click", startOver);
for (const block of document.querySelectorAll(".records.big button")) {
  block.addEventListener("click", () => {
    $("#rec-says").textContent = block.dataset.say;
    $("#rec-link").hidden = firstOpen() < 2;
  });
}
// Going to the leaving provider by the switcher or Home counts like step 4's own button.
document.addEventListener("click", (event) => {
  if (event.target.closest?.('a[data-site="outgoing"]') && savedReference() && !fetchedVersion("R-07", 2)) keep({ opened: true });
});
$("#keyless-switch").addEventListener("change", (event) => setKeyless(event.currentTarget.checked));

window.addEventListener("hashchange", () => route());
window.addEventListener("focus", autoRead);
document.addEventListener("visibilitychange", autoRead);

// Two tabs share this browser's case: show another tab's save at once (a running step's own save
// is refused instead, by desk.save, and says so).
window.addEventListener("storage", (event) => {
  if (event.key === "handover-desk:keyless") return renderAll();
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  if (busy || queued) return;
  const before = desk.state.handoverId;
  desk.state = desk.load();
  if (desk.state.handoverId !== before) {
    verification = null;
    delete $("#create-form").dataset.filled;
  }
  setMessage("This case changed in another tab. This tab now shows the latest version.", "ok");
  renderAll();
  route({ moved: false });
});

// Every save (page button, assistant action, approval) re-renders the whole page.
const save = desk.save.bind(desk);
desk.save = () => {
  const written = save();
  renderAll();
  return written;
};

$("#limits-line").textContent = LIMITS_LINE;
// The demo case is made with a random id on each load until saved: save it, so view state keeps matching.
if (!localStorage.getItem(STORAGE_KEY)) save();
route({ moved: false });
