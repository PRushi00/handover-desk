// The client desk's page: four views in one document (Home, The check, Receipt, How it works).
// All case state and rules live in lib/desk.js (the one page object the buttons, the keyless
// driver and the assistant's actions share). This file only renders desk.state and calls desk
// methods. One document, so "Always allow", the chat and the runtime survive moving around.
// The private terms stay in this browser: held in localStorage, checked in code, never sent.
import { CLIENT_DEMO } from "./lib/demo-handover.js";
import { STALE_CASE, desk } from "./lib/desk.js";
import { ITEMS, LIMITS_LINE, LOCAL_ORIGINS, ORIGINS, RECORDED_EXTRACTION_LABEL, STORAGE_KEY } from "./lib/handover-contract.js";
import { RECORDED_INCOMING_REPLY, keyless } from "./lib/keyless.js";
import { recordedExtraction } from "./lib/recorded-extraction.js";
import { readiness } from "./lib/validate.js";
import { canonRef, shownRef } from "./lib/reference.js";
import { panel } from "./panel.js";

/** travel.js (the travelling record 103) is decoration: it loads by itself, so its failure never stops the desk. */
let place = () => {};
import("./travel.js").then((travel) => { place = travel.place; place(); }, () => {});

/** Demo: the incident register is stored with the exception status "Refused" (our check refused it). */
const EXCEPTION_STATUS_FOR = { "incident-register": "Refused" };

/** The six documents by one plain name each, everywhere. */
const PLAIN = {
  "backup-restore": "Recovery plan for backups",
  "payment-failover": "Recovery plan for payments",
  "identity-recovery": "Recovery plan for logins",
  "access-removal": "Old access switched off",
  "credential-rotation": "Passwords changed",
  "incident-register": "List of past problems",
};
// Nouns, so a tab is never taken for a button.
const STEP_NAMES = ["The documents", "The test", "The reason", "The fix", "The second test", "Your signature"];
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
/** True once the running work has gone on for over 4 seconds by itself: the calm second line shows. */
let slow = false;
let slowTimer = 0;
const SLOW_WORDS = "Still working. The first contact can take up to half a minute.";
/** Time with a question card open is the visitor's own: the four seconds start again after it. */
function watchSlow() {
  stopSlow();
  let since = performance.now();
  slowTimer = setInterval(() => {
    if ($("#agent-app .ns-consent-actions, #agent-app .ns-linker-form input")) since = performance.now();
    else if (performance.now() - since > 4000) {
      clearInterval(slowTimer);
      slow = true;
      renderMessage();
    }
  }, 250);
}
function stopSlow() {
  clearInterval(slowTimer);
  slow = false;
}
/** False while the work waits for the visitor in the provider's window: no "Still working" then. */
let ownWork = true;
/** The last result: errors are shown on the screen, the rest is only read out. */
const message = { text: "", kind: "", at: "", link: null };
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

/**
 * What the runtime says about the provider's window, in plain words. An unknown outcome is looked
 * for first: lib/keyless.js adds "Nothing was sent." to every error, also to that one.
 */
const WINDOW_WORDS = [
  [/outcome unknown/, "We can’t tell whether your request arrived. Look at the old provider’s website before you ask again."],
  [/window cancelled|Action was cancelled|cancelled in the provider's window/, "The window was closed. Nothing was sent."],
  [/Action bridge/, "The old provider’s window did not answer. Nothing was sent."],
];

/** Display only: refusals from the desk carry codes and contract words; the screen uses the recording's. */
function plain(text) {
  const [, words] = WINDOW_WORDS.find(([said]) => said.test(text)) ?? [];
  return words ?? String(text ?? "")
    .replace(/R-?07/g, "the backup plan")
    .replace(/outgoing provider/g, "old provider").replace(/incoming provider/g, "new provider")
    .replace(/outgoing/g, "old provider").replace(/incoming/g, "new provider")
    .replace(/\bdrill\b/g, "test")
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
    if (result) parts.push(`Test: ${keyName(result.signature?.keyId) || "signed"}, checked against our copy of that key`);
  }
  return parts.length ? parts.join("; ") : "Not read yet";
}

/** Who ran the test and how it is labelled. The real drill and the stored runs are kept apart. */
function testBasis(item, served) {
  if (item.kind === "record") {
    return item.id === "access-removal" ? "Your own access log (checked in code)" : "No second source (only the provider’s own words)";
  }
  if (item.code === "R-07") {
    return served && drill(served.version)
      ? "Real test on a practice database, run by the new provider"
      : "Not run yet: the new provider has not tested this version";
  }
  return "Stored demo result from the new provider (made up, not a live test)";
}

// ---------- messages ----------

const liveRegion = $("#message");
const messageNode = el("p", { class: "message", hidden: true });

function setMessage(text, kind = "", where = "", link = null) {
  message.text = text;
  message.kind = kind;
  message.at = where;
  message.link = link;
  renderMessage();
  if (!busy) showMessage();
}

/** What was just said is on the screen (BUG-052). Nothing moves when it is there already, or hidden. */
function showMessage() {
  const y = scrollY;
  const reach = () => messageNode.scrollIntoView({ block: "nearest", behavior: "instant" });
  reach();
  if (scrollY === y || at.view !== "check") return;
  // Not in view: the step is placed first, and the page goes on from there only as far as the message needs.
  showStep();
  reach();
  // The bar never cuts the title or the line above it: they go fully under it (BUG-056). The tails of the letters
  // reach 6 px out of their box.
  for (const line of document.querySelectorAll(".stage :is(.who, h2)")) {
    const cut = line.getBoundingClientRect().bottom + 6 - barEdge();
    if (cut > 0 && cut < line.offsetHeight + 6) scrollBy({ top: cut, behavior: "instant" });
  }
}

function renderMessage() {
  const text = busy ? `Working: ${busy}` : message.text;
  // The second line holds its place from the start, so nothing below moves when it appears.
  const second = busy && ownWork ? el("span", { class: slow ? "slow" : "slow not-yet", text: SLOW_WORDS }) : "";
  messageNode.replaceChildren(text, second, ...(!busy && message.link ? [" ", el("a", { class: "link", "data-key": "message-link", href: message.link.href, target: "_blank", rel: "noopener", text: message.link.text })] : []));
  // renderAll runs on every save: an unchanged text is not set again, so it is not announced again.
  // Nothing is announced from a page closed off behind the panel: the text waits until it is open again (BUG-059).
  const said = busy && slow ? SLOW_WORDS : text;
  if (!$("#main").inert && liveRegion.textContent !== said) liveRegion.textContent = said;
  messageNode.className = `message ${busy ? "busy" : message.kind}`.trim();
  const here = at.view === "check" ? `step-${at.step}` : at.view;
  messageNode.hidden = !text || (!busy && message.at !== here) || (!busy && message.kind === "ok");
  const home = at.view === "check" ? $(`#step-${at.step} .go`) : at.view === "receipt" ? $("#receipt-body") : null;
  // In the check it sits under the button, so the button does not move while it works. Step 4 after sending has a
  // second row of links: there it goes between the two rows, next to the buttons it speaks about.
  const lower = at.view === "check" && at.step === 4 && home?.querySelector('[data-key="published"]') && home.querySelector(".pair");
  if (lower) lower.before(messageNode);
  else if (home) at.view === "check" ? home.after(messageNode) : home.before(messageNode);
  else $(`#v-${at.view}`)?.prepend(messageNode);
}

// The pause lets a screen reader find the open page before the text in it changes.
new MutationObserver(() => setTimeout(renderMessage, 300)).observe($("#main"), { attributeFilter: ["inert"] });

// ---------- dialogs: you confirm every irreversible step ----------

const dialog = $("#confirm-dialog");

/**
 * Ask the visitor to confirm. Shows the exact arguments first (C38).
 *
 * :return: {ok, reason} where ok is true on confirm.
 */
function confirmDialog({ title, body, args = "", confirmLabel, reason = false, summary = "" }) {
  // One question at a time: a second one while this is open is answered "no", never by the same press.
  if (dialog.open) return Promise.resolve({ ok: false, reason: "" });
  $("#dialog-title").textContent = title;
  $("#dialog-body").textContent = body;
  $("#dialog-args").textContent = args;
  // With a summary (signing) the exact list starts closed behind it; anything else shows its list at once.
  $("#dialog-fold").hidden = !args;
  $("#dialog-fold").open = !summary;
  $("#dialog-fold summary").hidden = !summary;
  $("#dialog-summary").textContent = summary;
  $("#dialog-summary").hidden = !summary;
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
  // The list scrolls, so it takes keyboard focus too: the first focus stays where the visitor acts (BUG-063).
  (reason ? reasonInput : $("#dialog-confirm")).focus();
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

// ---------- "use your own documents": this is a demo (nothing is picked, read or sent) ----------

const demoDialog = $("#demo-dialog");
let demoOpener = "";
function openDemoDialog(key) {
  demoOpener = key;
  demoDialog.returnValue = ""; // Escape keeps the last value: an earlier "details" must not carry over.
  demoDialog.showModal();
}
demoDialog.addEventListener("close", () => {
  // Looked up again: a re-render behind the window replaces the step's link.
  if (demoDialog.returnValue !== "details") return $(`[data-key="${demoOpener}"]`)?.focus({ preventScroll: true });
  // route() runs here and not on "hashchange", which would come later and take the focus to the heading.
  if (at.view !== "how") {
    history.pushState(null, "", "#how");
    route();
  }
  const own = $(".own-case");
  own.open = true;
  own.scrollIntoView({ block: "start", behavior: "instant" });
  $("#create-form").elements.bank.focus({ preventScroll: true });
});
$('[data-key="own-docs-faq"]').addEventListener("click", () => openDemoDialog("own-docs-faq"));

// ---------- actions (each calls one desk method, then the page re-renders) ----------

/** The heading of the screen the visitor is on: where focus goes when its control is gone. */
function heading() {
  return $(at.view === "check" ? `#step-${at.step} h2` : `#v-${at.view} h1`);
}
panel.returnFocus = () => heading()?.focus({ preventScroll: true });

/** Where the page starts under the top bar: 0 where the bar scrolls away. */
const barEdge = () => (getComputedStyle($(".bar")).position === "sticky" ? $(".bar").getBoundingClientRect().height : 0);

/**
 * Place the step. There are two positions, so a tab is never half visible (BUG-062, BUG-064): the page top when
 * the main button (and a message under it) fits there, else the coloured stage right under the top bar.
 */
function showStep() {
  const last = messageNode.hidden ? $(`#step-${at.step} .go .btn`) : messageNode;
  const fits = last.getBoundingClientRect().bottom + scrollY + 12 <= innerHeight;
  scrollTo({ top: fits ? 0 : Math.ceil($("#step-list").getBoundingClientRect().top + scrollY - barEdge()), behavior: "instant" });
}

/** Where the visitor was when they pressed a step's button: a question card closes back to it. */
let pressed = null;

/** Run one desk call. quiet: keep a "not yet" answer to ourselves. */
async function run(label, work, { quiet = false, asksYou = false } = {}) {
  const where = at.view === "check" ? `step-${at.step}` : at.view;
  busy = label;
  ownWork = !asksYou;
  if (ownWork) watchSlow();
  // A stale save flagged during an assistant action belongs to that action, not to this step.
  desk.staleWrite = false;
  message.at = where;
  renderAll();
  if (!quiet) showMessage();
  pressed = { where, y: scrollY };
  try {
    const result = await work();
    if (desk.staleWrite) {
      // Another tab saved the case while this step ran: its write was refused and the latest case loaded.
      desk.staleWrite = false;
      setMessage(STALE_CASE, "error", where);
      return null;
    }
    if (result && result.ok === false) {
      // The provider's page lists the requests it holds, so the visitor can see for themselves.
      const look = /outcome unknown/.test(result.reason) && { href: new URL("#requests", desk.state.outgoing.origin).href, text: "Open the old provider’s website" };
      setMessage(plain(result.reason), "error", where, look || null);
    } else if (result && result.result) {
      // A drill that fails is a finished drill: say what it found, not that it "succeeded".
      setMessage(`${label}: the test ${result.result === "pass" ? "passed" : "failed"}.`, "ok", where);
    } else {
      setMessage(`${label}: done.`, "ok", where);
    }
    // A new result is placed like a new step. A refusal shows its message instead, and a quiet "not yet" moves nothing.
    if (!quiet && result?.ok !== false && at.view === "check" && where === `step-${at.step}`) queueMicrotask(() => showStep());
    return result;
  } catch (error) {
    if (!quiet) setMessage(`${label} failed: ${plain(error.message)}`, "error", where);
    return null;
  } finally {
    stopSlow();
    busy = "";
    renderAll();
    showMessage();
    // A dialog that closed onto a re-rendered opener leaves focus on <body>: bring it back here (BUG-023).
    if (!document.activeElement || document.activeElement === document.body) heading()?.focus({ preventScroll: true });
  }
}

const readEvidence = () => run("Asking for the documents", () => desk.fetchEvidence({}));
const runDrill = (version) => run("Running the test", () => desk.runDrill({ code: "R-07", version }));
/** Step 3: the recorded reply of the new provider's agent, cross-checked in code against the signed request. */
const explainFailure = () => run("Asking why", () => keyless.explainDrill(1));
/** Step 4: the correction request, sent through the leaving provider's own window. */
const requestCorrection = () => run(`Your request goes out when you confirm it in ${firstName(desk.state.outgoing.name)}’s window`, () => keyless.requestCorrection(1), { asksYou: true });

/**
 * Step 4 once more (BUG-051). First look whether the old request was answered after all: a published
 * version two is taken, never left behind. Only then does the provider's own window open, as the
 * first time. A decline, a cancel or an error sends nothing and keeps the old reference.
 */
function askAgain() {
  const old = canonRef($("#reference")?.value ?? shownRef(savedReference()));
  return run("Sending a new request", async () => {
    if (old) {
      const read = await desk.fetchEvidence({ ids: ["backup-restore"], reference: old });
      if (!read.items) return { ...read, reason: read.field === "consent" ? "You declined contact with the old provider. Nothing was sent." : read.reason };
      if (fetchedVersion("R-07", 2)) return { ok: true };
    }
    // lib/keyless.js refuses a second request while the desk holds one (BUG-027). It looks before its
    // first await, so the old request is out of sight for that look only and stays in every save.
    const { state } = desk;
    const held = state.providerResponses;
    state.providerResponses = [];
    const sending = keyless.requestCorrection(1);
    state.providerResponses = held;
    const sent = await sending;
    if (sent.ok) keep({ opened: false, gone: "" });
    return sent;
  }, { asksYou: true });
}

/** Route the need of a checked drill failure to the leaving provider, keep the cited passage. */
function findPassage() {
  const request = drill(1)?.evidenceRequest;
  return run("Looking for the step", async () => {
    let found;
    if (keyless.active) {
      found = await keyless.searchOutgoing(1);
    } else {
      const origin = desk.state.outgoing.origin;
      if (!(await desk.ask(origin, desk.state.outgoing.name, `Search this provider's files for: ${request.need}. Sends that text only, no client data.`))) {
        return { ok: false, reason: "You declined contact with the old provider. Nothing was searched." };
      }
      const url = new URL("/api/evidence/search", origin);
      url.searchParams.set("q", request.need);
      url.searchParams.set("limit", "3");
      const { status, body } = await desk.getJson(url);
      found = status === 200 ? body : { ok: false, reason: `The old provider answered ${status}.` };
    }
    if (!Array.isArray(found?.results)) return found;
    if (!found.results.length) return { ok: false, reason: "The old provider’s files had no matching text." };
    keep({ passages: found.results });
    return { ok: true };
  });
}

/** Step 3 in one go: the reply, then the search it asks for. Each part keeps its own check. */
async function solveWhy() {
  if (!drill(1)?.incomingRequestCheckedAt) await explainFailure();
  if (drill(1)?.incomingRequestCheckedAt) await findPassage();
}

/** With recorded replies off, the asking in step 3 and the request in step 4 are for the live assistant. */
const needsLive = (step) => !keyless.active && (step === 4 || (step === 3 && !drill(1)?.incomingRequestCheckedAt));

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
      if (needsLive(step)) return setMessage("This step is for the live assistant, because recorded replies are off.", "", `step-${step}`);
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
    setMessage("Enter the request reference, for example REQA1B2C3, from the old provider.", "error", `step-${at.step}`);
    return;
  }
  const result = await run("Reading version two", () => (keyless.active ? keyless.readPublished(reference) : desk.fetchEvidence({ ids: ["backup-restore"], reference })), { quiet });
  if (quiet && fetchedVersion("R-07", 2) && at.view === "check") showStep();
  // The provider answers with its current version when the reference is not published yet.
  if (result?.items && !result.items.some((entry) => entry.version === 2) && !quiet) {
    setMessage(`${shownRef(reference)} has no version two yet. Open ${firstName(desk.state.outgoing.name)}’s website and press Publish version two, then come back. If it has no such request, send a new request.`, "error", `step-${at.step}`);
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
  return run("Checking the six documents", () => (keyless.active ? keyless.checkAll() : desk.checkEvidence({ extractions }, "recorded")));
}

function runExceptionDialog(id) {
  const status = EXCEPTION_STATUS_FOR[id] ?? "Unverified";
  return confirmDialog({
    title: `Accept "${PLAIN[id]}" as a named exception?`,
    body: status === "Refused"
      ? `Our check refused it: no person is named as in charge of it. A named exception is a problem you accept: it is written on the receipt with your reason and the status "Refused". This cannot be undone once you sign.`
      : `This document is not critical, and only the provider’s word supports it. A named exception is a problem you accept: it is written on the receipt with your reason and the status "${status}". This cannot be undone once you sign.`,
    confirmLabel: "Accept exception",
    reason: true,
  }).then(async ({ ok, reason }) => {
    if (!ok) return;
    await run("Writing down your reason", () => desk.addException({ id, reason, status }));
    // When the exception opens approval, that is the next action: focus it (BUG-031).
    $('[data-key="approve"]:not(:disabled)')?.focus({ preventScroll: true });
  });
}

/** One line on what is signed, from the exact versions that go into the signature. */
function signSummary(versions) {
  const name = (code) => PLAIN[ITEMS.find((item) => item.code === code).id];
  const newer = versions.filter((entry) => entry.version > 1);
  const rest = versions.length - newer.length;
  const which = newer.length
    ? `${newer.map((entry) => `${name(entry.code)} in version ${entry.version}`).join(", ")}, the other ${NUMBER[rest]?.toLowerCase() ?? rest} in version 1`
    : "all in version 1";
  const accepted = desk.state.exceptions.map((entry) => PLAIN[entry.id].toLowerCase());
  return `${NUMBER[versions.length] ?? versions.length} documents: ${which}. ${accepted.length ? `Accepted problem: ${accepted.join(", ")}.` : "No accepted problem."}`.replace(/^All six/, "Six");
}

function approve() {
  const args = desk.approvalArgs();
  const lines = args.acceptedVersions.map((entry) => `${entry.code} v${entry.version}  ${entry.hash}`).join("\n");
  return confirmDialog({
    title: "Sign the handover?",
    body: "Signing means you accept the move to the new company, with exactly these document versions. This cannot be undone.",
    args: `The letters and numbers after each one are its fingerprint.\n${lines}`,
    summary: signSummary(args.acceptedVersions),
    confirmLabel: "Sign it",
  }).then(async ({ ok }) => {
    if (!ok) return;
    const result = await run("Signing the handover", () => (keyless.active ? keyless.approve() : desk.approve(args)));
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
      title: `Accept "${PLAIN[review.item.id]}" as a named exception?`,
      body: `The assistant asks to accept this problem in a document that is not critical, with the reason below. It is marked "${exceptionStatus}" and written on the receipt. This cannot be undone once you sign.`,
      lines: [`Item: ${dc(code)} ${PLAIN[review.item.id]}`, `Exception status: ${exceptionStatus}`, `Reason: ${reason}`],
      confirmLabel: "Accept exception",
    };
  },
  approve_handover(args) {
    const review = desk.reviewApproval(args);
    if (!review.ok) return { refusal: review.reason };
    return {
      title: "Sign the handover?",
      body: "The assistant asks you to sign. Signing means you accept the move to the new company, with exactly these document versions. This cannot be undone.",
      lines: review.acceptedVersions.map((entry) => `${entry.code} v${entry.version}  ${entry.hash}`),
      confirmLabel: "Sign it",
      summary: signSummary(review.acceptedVersions),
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
  const by = `Requested by the assistant: ${item.action} on ${originHost(item.origin)} (${item.effect})`;
  // Who asked is never behind the fold.
  const { ok } = await confirmDialog(content.summary
    ? { ...content, summary: `${content.summary} ${by}`, args: content.lines.join("\n") }
    : { ...content, args: [...content.lines, "", by].join("\n") });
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

async function startOver() {
  const { ok } = await confirmDialog({ title: "Start over?", body: "This clears the case in this browser, including the private terms and any signature.", confirmLabel: "Start over" });
  if (!ok) return;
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

/** Display only: "HD-20261217-54E0" reads as "Case 54E0, opened 17 December 2026 (UTC)": the stored id holds the UTC day and no time. */
function caseLabel(id) {
  const m = /^HD-(\d{4})(\d{2})(\d{2})-([0-9A-Z]+)$/.exec(id || "");
  return m ? `Case ${m[4]}, opened ${longDate(`${m[1]}-${m[2]}-${m[3]}`)} (UTC)` : (id || "Handover case");
}

/** Display only: "R-07" reads "R07". Stored codes, the receipt JSON and signed data are unchanged. */
function dc(code) { return String(code ?? "").replace(/-/g, ""); }

/** Display only: test operations and failure reasons in plain words. */
const OP_WORDS = { SELECT_BACKUP: "picking the backup", VERIFY_INTEGRITY: "backup check", RESTORE_SNAPSHOT: "putting the backup back", APPLY_TX_LOG: "adding back later changes", ASSERT_ROW_COUNT: "account count" };
const REASON_WORDS = { missing_record: "an account is missing", integrity_failed: "the restored data does not match the backup", no_backup_selected: "no known backup was selected", step_order: "the steps are in an order that cannot work" };
const opWords = (op) => OP_WORDS[op] ?? String(op ?? "").toLowerCase().replace(/_/g, " ");
const reasonWords = (reason) => REASON_WORDS[reason] ?? String(reason ?? "").replace(/_/g, " ");

/** Display only: "incoming-drill-2026-12" reads "Incoming drill key, December 2026". */
function keyName(id) {
  const m = /^([a-z]+(?:-[a-z]+)*)-(\d{4})-(\d{2})$/.exec(id || "");
  if (!m) return id || "";
  const words = m[1].replace("outgoing", "old-provider").replace("incoming", "new-provider").replace("drill", "test").split("-").join(" ");
  return `${words[0].toUpperCase()}${words.slice(1)} key, ${longDate(`${m[2]}-${m[3]}-01`).replace(/^1 /, "")}`;
}

/** Display only: "2027-01-31" reads as "31 January 2027". */
function longDate(iso) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? new Date(`${iso}T00:00:00Z`) : null;
  return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : (iso || "");
}

/** Display only: the visitor's own date for a full signed time (BUG-060). */
const ownDate = (time) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// ---------- pictures: record tiles, document tiles and the pictogram figure ----------

/** One record or plan step. kind "o" is an outline: not tested or not here yet. */
const tile = (mark, label, kind = "") => el("li", { class: `tile rec ${kind}`.trim() }, el("span", { text: label }), el("b", { text: String(mark) }));
/** The empty place of a record: travel.js puts the card "103" on it. */
const hole = (say, { look = "", tilt = 0, kind = "" } = {}) => el("li", { class: `tile hole ${kind}`.trim() },
  el("span", { class: "sr-only", text: `103: ${say}` }),
  el("span", { class: "stop fill", "data-say": say, "data-look": look, "data-tilt": tilt }));
const tiles = (label, items, extra = {}, name = "") => el("ul", { class: `tiles ${name} ${extra.class ?? ""}`.trim(), style: extra.style, "aria-label": label }, ...items);
/** A place for 103 on the figure itself, in percent of its box. */
const spot = (x, y, w, tilt = 0, look = "") => el("span", { class: "stop", style: `left:${x}%;top:${y}%;width:${w}%`, "data-look": look, "data-tilt": tilt });

/** The figure drawn from its template in index.html. */
const drawing = (name) => $(`#fig-${name}`).content.firstElementChild.cloneNode(true);
const figure = (name, ...extra) => el("div", { class: "hold", "data-fig": name }, drawing(name), ...extra);

/** Records 101, 102 and 103 after a test: back is how many came back. */
const records = (back, extra = {}) => tiles(back === 3 ? "All three accounts came back" : "Two of three accounts came back, 103 is missing", [
  tile(101, "Came back"), tile(102, "Came back"),
  back === 3 ? hole("Came back", { look: "done", kind: "rec" }) : hole("Missing", { tilt: 3, kind: "rec gone" }),
], extra, "records");

/** Step 1: the six documents by their plain names, outlined until they are here. */
function docs(here, extra = {}) {
  return tiles(`Six documents: ${here ? "signed" : "not here yet"}`, ITEMS.map((item) => el("li", { class: here ? "tile doc" : "tile doc o" },
    el("span", { text: PLAIN[item.id] }), el("span", { text: here ? "Signed" : "Not here yet" }))), extra);
}

/** Steps 3 and 4: the middle of the plan, with the place where the missing step belongs. */
const planTiles = (label, middle, extra = {}) => tiles(label, [tile(4, "Plan step 4: Put the backup back"), middle, tile(5, "Plan step 5: Count and restart")], extra);
const REPLAY = "Add back the later changes";
const WHY_103 = "Account 103 was added after the backup was made. It is only in the list of later changes, and the plan never uses that list.";

const firstName = (name) => plainName(name).split(" ")[0];
const leaving = () => el("strong", { class: "co", text: firstName(desk.state.outgoing.name) });
const newOne = () => el("strong", { class: "co", text: firstName(desk.state.incoming.name) });

function button(key, label, onclick, { disabled = false, needsRuntime = true, secondary = false } = {}) {
  return el("button", { type: "button", class: secondary ? "link" : "btn", "data-key": key, disabled: disabled || queued || busy !== "" || (needsRuntime && assistant === "loading"), onclick, text: label });
}
const next = (step, label) => el("a", { class: "btn", "data-key": "next", href: `#check/${step}`, text: label });
const h2 = (step, ...children) => el("h2", { tabindex: "-1", "data-key": `heading-${step}` }, ...children);
const say = (...children) => el("p", { class: "lead" }, ...children);

function proof(id, ...children) {
  const node = el("details", { class: "proof" }, el("summary", { "data-key": `proof-${id}`, text: "Show the proof" }), el("div", { class: "proof-body" }, ...children));
  node.open = openProofs.has(id);
  node.addEventListener("toggle", () => openProofs[node.open ? "add" : "delete"](id));
  return node;
}

// ---------- the six steps: each returns its screen {body, main, extra} ----------

/** With the visitor's own provider names on the case, every step says who really answers (BUG-036). */
const standIns = () => ["outgoing", "incoming"].some((side) => plainName(desk.state[side].name) !== plainName(CLIENT_DEMO[side].name))
  && el("p", { class: "tip stand-ins", text: "The two demo providers, Ridgeline and Keystone, answer in place of the names you typed. Those companies are not contacted." });

/** A section's cards and signature arrive the first time it is seen. "js" hides them only then. */
const seen = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("seen")), { threshold: 0.15 });
const reveal = (section) => seen.observe(section);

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
        ? [h2(1, "Six documents, all signed."), say("Each one carries ", leaving(), "’s digital signature, so nobody can change it unnoticed.")]
        : [h2(1, "Get the paperwork."), say(leaving(), " looks after your data today. Ask it for its six documents. You say yes first, and your private terms stay in this browser.")],
      picture: docs(done, done ? fresh("r1") : {}),
      side: figure("reach"),
      main: done ? next(2, "Next: test the plan") : button("read", "Ask for the documents", readEvidence),
      own: el("button", { type: "button", class: "link own", "data-key": "own-docs", onclick: () => openDemoDialog("own-docs"), text: "Use your own documents" }),
      extra: done && proof(1, el("ul", null, ...served.map((entry) => el("li", null, `${dc(entry.code)} version ${entry.version} `, el("code", { text: short(entry.hash) }), entry.signedManifest ? " signed" : "")))),
    };
  },

  function test() {
    const d1 = drill(1);
    if (!d1) {
      return {
        ready: Boolean(fetchedVersion("R-07", 1)),
        body: [h2(2, "Does the plan really work?"), say(newOne(), " takes over next. It tries the plan on a practice copy with three customer accounts. Nothing real is touched.")],
        picture: tiles("Accounts 101, 102 and 103. Not tested yet", [tile(101, "Not tested", "o"), tile(102, "Not tested", "o"), hole("Not tested", { kind: "rec todo" })], {}, "records"),
        side: figure("empty"),
        main: button("drill-1", "Run the test", () => runDrill(1)),
      };
    }
    const failed = d1.result === "fail";
    return {
      body: [
        h2(2, failed ? "It failed. One account is missing." : "The plan passed."),
        say(failed ? "Two of three accounts came back. If you signed now, account 103 could be lost. Let’s find out why first." : "All three accounts came back."),
      ],
      picture: records(failed ? 2 : 3, fresh("r2")),
      side: figure("empty"),
      main: next(3, "Next: see what went wrong"),
      extra: proof(2,
        d1.failure ? el("p", { text: `The test failed at step ${d1.failure.step}, the ${opWords(d1.failure.op)}: ${reasonWords(d1.failure.reason)}. ${d1.failure.detail}` }) : null,
        el("p", null, "Backup plan version ", String(d1.runbookVersion), ", fingerprint ", el("code", { text: short(d1.versionHash) })),
        el("p", { text: `Signed with the ${keyName(d1.signature?.keyId)}. Checked against the copy of that key this desk keeps.` })),
    };
  },

  function why() {
    const d1 = drill(1);
    const passages = viewState().passages;
    const need = d1?.evidenceRequest?.need;
    // Before the answer 103 lies beside the figure; after it, it is in the magnifying glass.
    const lens = (found) => figure("look", found ? spot(68.5, 30.6, 19) : spot(60, 86, 24, -14));
    if (!d1?.incomingRequestCheckedAt) {
      return {
        ready: Boolean(d1),
        body: [h2(3, d1?.result === "fail" ? "Why is 103 missing?" : "Find out what went wrong."), say(newOne(), "’s AI agent says what it needs. Then we look for it in ", leaving(), "’s own files.")],
        picture: planTiles("The end of the backup plan", tile("?", "Missing step", "o")),
        side: lens(false),
        main: keyless.active
          ? button("explain", "Find out why", solveWhy)
          : button("ask-live", "Ask the live assistant", () => askAssistant("Ask the new provider why the test of R-07 version 1 failed, check what it says it needs against its signed result, and tell me.")),
        extra: !keyless.active && button("explain", "Use the recorded reply", solveWhy, { secondary: true }),
      };
    }
    const came = fresh(passages.length ? "r3" : "reply");
    const reply = d1.incomingRequestMode === "recorded"
      ? el("figure", { class: `bubble new recorded-output ${came.class ?? ""}`, style: came.style },
          el("figcaption", { text: "Recorded reply from the new provider’s assistant, in its original words (no AI key, no live AI call)" }),
          el("blockquote", { text: `I need: ${RECORDED_INCOMING_REPLY.need}.` }))
      : el("figure", { class: `bubble new ${came.class ?? ""}`, style: came.style },
          el("figcaption", { text: "From the new provider’s assistant, in its original words" }),
          el("blockquote", { text: `I need: ${need}.` }));
    if (!passages.length) {
      return {
        body: [h2(3, "The plan skips a step."),
          say(/transaction-log replay/i.test(need) ? WHY_103 : "The new provider says what it needs."),
          reply],
        picture: planTiles("The end of the backup plan", tile("?", "Missing step", "o")),
        side: lens(false),
        main: button("passage", "Find that step", findPassage),
        extra: proof(3, el("p", { text: d1.failure?.detail ?? "" }), el("p", { text: `What the signed test result asks for (signed evidence): ${need}` }), el("p", { text: "Our code checked the reply against this." })),
      };
    }
    const [first, ...rest] = passages;
    const quoted = (result) => el("figure", { class: "passage" },
      el("blockquote", null, el("mark", { text: result.passage.text })));
    return {
      body: [h2(3, "Found the missing step."),
        say(/transaction-log replay/i.test(need) ? WHY_103 : "The missing step was found."), reply,
        el("div", { class: `passages ${came.class ?? ""}`, style: came.style },
          el("p", { class: "from" }, leaving(), "’s own files already had it, in these original words:"),
          quoted(first))],
      picture: planTiles("The end of the backup plan, with the step found", tile("+", `Missing step: ${(first.docId.startsWith("INC") ? "Add back later changes" : REPLAY).toLowerCase()}`), came),
      side: lens(true),
      main: next(4, "Next: get the plan corrected"),
      extra: proof(3,
        ...passages.map((result) => el("p", { text: `${result.docId}${result.version ? ` version ${result.version}` : ""}, characters ${result.passage.start} to ${result.passage.end}, document fingerprint ${short(result.docHash)}` })),
        ...rest.map(quoted),
        el("p", { text: "Incident 2026/041 is a separate report, written after an earlier fix of the same kind. It is not part of the backup plan." })),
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
        body: [h2(4, "Version two is out."), say(leaving(), "’s new plan has the missing step, and carries its digital signature.")],
        picture: el("div", null,
          tiles("Version one skips a step. Version two has it.", [tile("v1", "Skips a step"), tile("v2", "Has the step, signed"), hole("Fixed", { look: "won" })], fresh("r4")),
          // The new plan's own words for the added step.
          replay.length && el("div", { class: "added" },
            el("p", null, el("b", { text: "Added in version two: " }), "add back the changes made since the backup."),
            ...replay.map((line) => el("p", { class: "original" }, "Original words: ", el("ins", { text: line }))))),
        side: figure("letter"),
        main: next(5, "Next: try the new plan"),
        extra: v1 && proof(4, el("p", null, "Fingerprints: version 1 ", el("code", { text: short(v1.hash) }), ", version 2 ", el("code", { text: short(v2.hash) })), others.length ? lineList("Also changed in version 2:", "ins", others) : null, changed.removed.length ? lineList("Replaced from version 1:", "del", changed.removed) : null),
      };
    }
    const versions = () => tiles("Version one skips a step. Version two is not published yet.", [tile("v1", "Skips a step"), tile("v2", "Waiting for the old provider", "o")]);
    const waiting = () => figure("letter", spot(60, 86, 24, -14));
    // The newest one: asking again adds a fresh reference after the old.
    const reference = savedReference();
    if (!reference && !viewState().manual) {
      const need = drill(1)?.evidenceRequest?.need;
      return {
        ready: Boolean(need),
        body: [h2(4, "Ask for a fix."), say("Only ", leaving(), " can change its own plan, so you send it a request. A small window opens, and nothing is sent until you confirm there."),
          el("p", { class: "both" }, "In this demo you play both sides: first you ask, then you answer as ", leaving(), ".")],
        picture: versions(),
        side: waiting(),
        main: keyless.active
          ? button("correction", "Ask for the fix", requestCorrection)
          : button("ask-live", "Ask the live assistant", () => askAssistant(`Send the old provider a correction request for the backup recovery plan: ${need}`)),
        extra: !keyless.active && [
          button("correction", "Send the recorded request", requestCorrection, { secondary: true }),
          button("have-reference", "I have a reference", () => { keep({ manual: true }); renderAll(); }, { secondary: true, needsRuntime: false })],
      };
    }
    if (reference && viewState().gone === reference) {
      return {
        body: [h2(4, "Your request is gone."), say(leaving(), `, has no request ${shownRef(reference)} any more. The demo is cleared once a day. Send a new request to take its place.`)],
        picture: versions(),
        side: waiting(),
        main: button("again", "Send a new request", askAgain),
      };
    }
    const link = new URL(desk.state.outgoing.origin);
    if (reference) link.searchParams.set("request", reference);
    const opened = viewState().opened;
    const open = el("a", { class: opened ? "link touch-link" : "btn touch-link", "data-key": "provider-link", href: link.href, target: "_blank", rel: "noopener", text: `Open ${firstName(desk.state.outgoing.name)}’s website`, onclick: () => { keep({ opened: true }); setTimeout(() => { renderAll(); if (!opened) showStep(); }, 0); } });
    const read = button("published", "Read version two", () => readPublished(), { secondary: !opened });
    return {
      body: [
        h2(4, reference ? `Request sent. Now answer as ${firstName(desk.state.outgoing.name)}.` : `Now answer as ${firstName(desk.state.outgoing.name)}.`),
        say("1. Open ", leaving(), "’s website and publish the plan. 2. Come back and press Read version two."),
        reference
          ? el("p", { class: "ref" }, "Your request: ", el("b", { text: shownRef(reference) }))
          : el("label", { class: "ref" }, "Request reference", el("input", { id: "reference", "data-key": "reference", autocomplete: "off", maxlength: 10, placeholder: "REQA1B2C3" })),
        !reference && el("p", { class: "fine", text: "The assistant’s reply under Ask shows the reference. It starts with REQ." }),
      ],
      picture: versions(),
      side: waiting(),
      // Always in this order, so the next button is one Tab after the link when the visitor comes back.
      main: open,
      extra: [read, button("again", "Send a new request", askAgain, { secondary: true })],
    };
  },

  function again() {
    const d2 = drill(2);
    const back = d2?.result === "pass" && !busy;
    if (!back) {
      const failed = d2 && d2.result !== "pass";
      return {
        ready: Boolean(fetchedVersion("R-07", 2)),
        body: [h2(5, failed ? "It failed again." : "Same test. New plan."), say(newOne(), " tries version two on a practice copy again. It is exactly the same test.")],
        picture: failed ? records(2) : tiles("Accounts 101, 102 and 103. Version two, not tested yet", [tile(101, "Not tested", "o"), tile(102, "Not tested", "o"), tile(103, "Not tested", "o")], {}, "records"),
        side: figure("cheer", failed ? null : spot(66, 86, 24, -14)),
        main: button("drill-2", "Test again", () => runDrill(2)),
      };
    }
    return {
      body: [h2(5, "All three came back."), say("Exactly the same test. The result carries a digital signature and counts only for version two, not for any other plan.")],
      picture: records(3, fresh("r5")),
      side: figure("cheer"),
      main: next(6, "Next: check before you sign"),
      extra: proof(5,
        el("p", null, "Version 2, fingerprint ", el("code", { text: short(d2.versionHash) })),
        el("p", { text: `Signed with the ${keyName(d2.signature?.keyId)}. Checked against the copy of that key this desk keeps.` })),
    };
  },

  function sign() {
    const who = figure("sign", spot(55, 50, 17, 0, "done"));
    if (desk.state.receipt) {
      const excepted = desk.state.receipt.items.filter((entry) => entry.exception).map((entry) => PLAIN[entry.id]);
      const came = fresh("r6");
      // The signature draws once, when the approval first shows.
      if (came.class) {
        who.classList.add("arrive-sig");
        who.setAttribute("style", came.style);
      }
      return {
        body: [h2(6, "Signed."), say(`The receipt names every version${excepted.length ? `, and the named exception: ${excepted.join(", ").toLowerCase()}` : ""}. Anyone can check it without asking us.`)],
        side: who,
        main: el("a", { class: "btn", "data-key": "next", href: "#receipt", text: "See the receipt" }),
      };
    }
    const results = desk.state.results;
    const ahead = doneSteps().slice(0, 5).includes(false);
    if (ahead || !Object.keys(results).length) {
      return {
        ready: !ahead,
        body: [h2(6, "Check before you sign."), say("Fixed rules, not AI, check every document. Then you decide.")],
        side: who,
        main: button("check", "Check the documents", checkReadings),
      };
    }
    const ready = desk.summary().readiness.ready;
    const came = fresh("checked");
    const list = el("ul", { class: `items ${came.class ?? ""}`, style: came.style }, ...ITEMS.map((item) => {
      const result = results[item.id];
      const excepted = desk.state.exceptions.some((entry) => entry.id === item.id);
      const word = excepted ? "Named exception" : result?.passes ? "Passes" : item.id === "incident-register" ? "Refused" : "Blocked";
      return el("li", { class: result?.passes && !excepted ? "pass" : "no" }, el("span", { text: PLAIN[item.id] }), el("b", { text: word }));
    }));
    const more = proof(6, el("p", null, el("a", { href: "#how", onclick: () => { $("#all-items").open = true; }, text: "All six documents in full, with versions, signatures and quotes" })));
    if (ready) {
      return {
        body: [h2(6, "Ready to sign."), say("Signing means you accept the move to the new company. It cannot be undone."), list],
        side: who,
        main: button("approve", "Sign the handover", approve, { needsRuntime: false }),
        extra: more,
      };
    }
    const blocked = ITEMS.filter((item) => !results[item.id]?.passes);
    const canExcept = blocked.find((item) => results[item.id]?.needsException);
    // An exception is enough only when every blocked item can have one.
    const stuck = blocked.filter((item) => !results[item.id]?.needsException);
    const refused = blocked.length === 1 && canExcept?.id === "incident-register";
    const exception = canExcept && button(`exception-${canExcept.id}`, "Say why you accept it", () => runExceptionDialog(canExcept.id), { needsRuntime: false, secondary: stuck.length > 0 });
    const passing = ITEMS.length - blocked.length;
    return {
      body: [
        h2(6, `${NUMBER[passing]} ${passing === 1 ? "passes" : "pass"}. ${refused ? "One is refused." : `${NUMBER[blocked.length]} ${blocked.length === 1 ? "is" : "are"} blocked.`}`),
        refused
          ? say("The list of past problems has nobody in charge. You can accept that as a named exception: your reason goes on the receipt.")
          : say(whyBlocked(blocked), " ", stuck.length === 0
              ? `To sign anyway, ${blocked.length === 1 ? "record a named exception" : "each needs a named exception"} (a problem you accept, written on the receipt with your reason).`
              : stuck.length === blocked.length
                ? `Signing is not possible until ${stuck.length === 1 ? "this is" : "these are"} fixed.`
                : `An exception can cover only the ${names(blocked.filter((item) => !stuck.includes(item))).toLowerCase()}, so signing is not possible until the rest is fixed.`),
        list,
      ],
      side: who,
      main: exception && !stuck.length ? exception : button("check", "Check again", checkReadings),
      extra: stuck.length && exception ? [exception, more] : more,
    };
  },
];

/** Why an item is blocked: the checks it failed, in plain words. */
const CHECK_WORDS = {
  independentTest: "the new provider’s test has not passed on this version", clientRecord: "your own log does not confirm it",
  recent: "the test is older than your limit", ownerNamed: "no person is named as in charge", beforeCutover: "its date is after your move date",
  dateValid: "it has no usable date", dateInSource: "its date is not in its own text", quoteVerbatim: "the quoted words are not in its text",
  integrity: "the text does not match its fingerprint", matchesVersion: "it was read from another version",
};
/** "Recovery plan for payments and recovery plan for logins". */
const names = (items) => items.map(({ id }, index) => (index ? PLAIN[id].replace(/^./, (c) => c.toLowerCase()) : PLAIN[id])).join(", ").replace(/, ([^,]*)$/, " and $1");
/** Every blocked item by name with its reason; items with the same reason share a sentence. */
function whyBlocked(blocked) {
  const byReason = new Map();
  for (const item of blocked) {
    const failed = desk.state.results[item.id]?.checks.filter((check) => !check.pass) ?? [];
    const words = failed.map((check) => (check.name === "recent" && item.kind === "record" ? "it is older than your limit" : CHECK_WORDS[check.name] ?? check.reason));
    const reason = words.join(", and ") || "not checked yet";
    byReason.set(reason, [...(byReason.get(reason) ?? []), item]);
  }
  return [...byReason].map(([reason, items]) => `${names(items)}: ${reason}.`).join(" ");
}

const NUMBER = ["None", "One", "Two", "Three", "Four", "Five", "All six"];
/** The button of a step whose earlier steps are missing, and what pressing it does. */
const JUMP = ["", "Run the test", "Find out why", "Ask for the fix", "Test again", "Check the documents"];
function jumpTip(missing) {
  const list = (steps) => (steps.length === 1 ? `step ${steps[0]}`
    : steps.length > 2 && steps.at(-1) - steps[0] === steps.length - 1 ? `steps ${steps[0]} to ${steps.at(-1)}`
      : `steps ${steps.slice(0, -1).join(", ")} and ${steps.at(-1)}`);
  const first = `You jumped ahead, and that is fine. This needs ${list(missing)} first.`;
  // Where runTo() stops for a person.
  const stop = [...missing, at.step].find((step) => step === 4 || needsLive(step));
  const mine = missing.filter((step) => !stop || step < stop);
  if (!stop || (stop === at.step && !needsLive(stop))) return `${first} One press does ${missing.length > 1 ? "them" : "it"} for you, and still asks before contacting anyone.`;
  const because = needsLive(stop) ? "recorded replies are off and this part is for the live assistant" : "only the old provider can publish the fix";
  return `${first} ${mine.length ? `One press does ${list(mine)} for you, and still asks before contacting anyone. Then it stops at step ${stop}` : `It takes you to step ${stop}`}, because ${because}.`;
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

/** The colour of each step's station and stage. */
const STEP_COLOURS = ["blue", "green", "red", "blue", "green", "white"];
/** Who each step deals with. */
function stepWho(step) {
  if (step === 6) return "You decide. No AI can sign.";
  if (step === 3) return `${firstName(desk.state.incoming.name)} explains, then we search ${firstName(desk.state.outgoing.name)}’s files`;
  return step === 1 || step === 4
    ? `Asks ${firstName(desk.state.outgoing.name)}, the old provider`
    : `Asks ${firstName(desk.state.incoming.name)}, the new provider`;
}

/** A tab's word. The two test tabs say what the signed result says, not only that the test ran. */
function railWord(step, done) {
  const result = step === 2 ? drill(1) : step === 5 ? drill(2) : null;
  if (result?.result === "fail") return result.failure?.reason === "missing_record" ? "1 missing" : "Failed";
  if (step === 5 && result?.result === "pass") return "\u2713 All back";
  return done ? "\u2713 Done" : "To do";
}

function renderRail(done) {
  $("#rail-now").textContent = `Step ${at.step} of 6: ${STEP_NAMES[at.step - 1]}`;
  $("#rail-list").replaceChildren(...STEP_NAMES.map((name, index) => {
    const step = index + 1;
    const tick = done[index] ? fresh(`t${step}`) : {};
    return el("li", { class: tick.class, style: tick.style },
      el("a", { class: STEP_COLOURS[index], href: `#check/${step}`, "data-key": `rail-${step}`, "aria-current": step === at.step ? "step" : null },
        el("span", { text: `${step}. ${name}` }), el("em", { text: railWord(step, done[index]) })));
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
  const [title, lead, ...rest] = screen.body.filter(Boolean);
  const signed = at.step === 6 && desk.state.receipt ? " signed" : "";
  const back = el("a", { class: "link back", "data-key": "back", href: at.step === 1 ? "#home" : `#check/${at.step - 1}`, text: "Back" });
  const controls = [screen.main, screen.extra || [], back].flat();
  const last = controls.slice(-2);
  if (screen.own) last.splice(1, 0, screen.own);
  $("#step-list").replaceChildren(el("section", { id: `step-${at.step}`, class: `step stage ${STEP_COLOURS[at.step - 1]} ${done[at.step - 1] ? "done" : "current"}${signed}` },
    el("div", { class: "two" },
      el("div", null,
        el("p", { class: "who", text: `Step ${at.step} of 6. ${stepWho(at.step)}` }),
        title,
        lead,
        standIns() || null,
        ...rest,
        screen.picture,
        // The last two wrap together, so "Back" never stands alone on a row (BUG-057).
        el("div", { class: "go" }, ...controls.slice(0, -2), el("div", { class: "pair" }, ...last)),
        screen.tip),
      el("div", { class: "side" }, screen.side))));
}

// ---------- receipt ----------

/** "What was accepted": one card per item, the named exception in red. */
const cards = (rows) => el("ul", { class: "doc-cards" }, ...rows.map(([title, note, excepted]) => el("li", { class: excepted ? "excepted" : null }, el("h3", { text: title }), el("span", { text: note }))));
const EXAMPLE = [
  ["Recovery plan for backups", "Version two. Tested, passed."], ["Recovery plan for payments", "Version one. Passed."], ["Recovery plan for logins", "Version one. Passed."],
  ["Old access switched off", "Matches the customer’s own log."], ["Passwords changed", "Signed record."], ["List of past problems", "Named exception: nobody in charge.", true],
];
/** The example shown before anything is signed, built once so its motion never replays. */
let example = null;

function renderReceipt() {
  const body = $("#receipt-body");
  const { receipt } = desk.state;
  $("#get-receipt").hidden = Boolean(receipt);
  if (!receipt) {
    example ??= el("section", { class: "blue" },
      el("p", { class: "example", text: "Example. Nothing is signed yet: your own receipt appears here after you sign." }),
      el("h2", { text: "All three came back" }),
      records(3),
      el("h2", { text: "What was accepted" }),
      cards(EXAMPLE));
    if (!example.isConnected) {
      body.replaceChildren(example);
      reveal(example);
    }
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
  const record = el("section", { class: "white dense" },
    el("h2", { text: "Accepted versions" }),
    el("div", { class: "table-wrap" }, el("table", { class: "receipt-table" },
      el("thead", null, el("tr", null, el("th", { scope: "col", text: "Document" }), el("th", { scope: "col", text: "Version" }), el("th", { scope: "col", text: "Fingerprint" }), el("th", { scope: "col", text: "Status" }))),
      el("tbody", null, ...receipt.items.map((entry) => el("tr", null,
        el("th", { scope: "row", text: `${dc(entry.code)} ${PLAIN[entry.id]}` }),
        el("td", { text: `v${entry.version}` }),
        el("td", null, el("code", { text: short(entry.hash) })),
        el("td", { text: entry.exception ? `${entry.status}, exception: ${entry.exception}` : entry.status })))))),
    el("p", { text: receipt.meaning }),
    // How the readings were made, so a printed keyless receipt is never mistaken for a model run (BUG-015).
    el("p", { class: "receipt-mode", text: `Readings: ${{ model: "read by the visitor’s chosen model (code checked every reading)", recorded: `${receipt.extraction?.label}: no model request was used for the readings`, mixed: `partly ${receipt.extraction?.label}, partly read by the visitor’s chosen model` }[receipt.extraction?.mode] ?? "not stated"}.` }),
    el("h2", { text: "Signatures" }),
    el("ul", { class: "signatures" }, ...signatureLines(receipt)),
    el("p", { class: "limits", text: receipt.limits }),
    el("p", { text: $("#limits-plain").textContent }),
    el("p", { class: "fine", text: `${caseLabel(receipt.handoverId)}. All companies and accounts are made up.` }));
  const accepted = el("section", { class: "blue seen" },
    el("h2", { text: "All three came back" }),
    records(3),
    el("h2", { text: "What was accepted" }),
    cards(receipt.items.map((entry) => [PLAIN[entry.id], entry.exception ? `Named exception: ${entry.exception}` : `Version ${entry.version}. ${entry.status}.`, Boolean(entry.exception)])));
  body.replaceChildren(
    el("section", { class: "white" },
      el("p", { class: "receipt-line", text: `${plainName(desk.state.bank)} approved the handover of “${receipt.service}” on ${ownDate(receipt.decision.decidedAt)}.` }),
      el("div", { class: "actions no-print" },
        button("download", "Download the receipt", download, { needsRuntime: false }),
        button("verify", "Check this receipt", verifyStoredReceipt, { needsRuntime: false, secondary: true }),
        button("print", "Print or save as PDF", () => window.print(), { needsRuntime: false, secondary: true })),
      // replaceChildren() prints null as text, so the check result is spread in only when it exists.
      ...(verification ? [renderVerification(verification)] : []),
      el("p", { class: "no-print" }, "For developers: check it offline with ", el("code", { text: "node tools/verify-receipt.mjs receipt.json" }), " from ", el("a", { href: "https://github.com/PRushi00/handover-desk", rel: "noopener", target: "_blank", text: "the public code" }), ".")),
    accepted,
    record);
}

/** The signed claims, each with its key id (the keys are demo trust anchors). */
function signatureLines(receipt) {
  const sig = receipt.signatures ?? {};
  const lines = (sig.outgoing ?? []).map((entry) => `Old provider: ${dc(entry.manifest.code)} version ${entry.manifest.version} signed by ${keyName(entry.signature.keyId)} (demo key).`);
  lines.push(sig.incoming?.result
    ? `New provider: test of ${dc(sig.incoming.result.code)} version ${sig.incoming.result.runbookVersion} ${sig.incoming.result.result}, signed by ${keyName(sig.incoming.result.signature.keyId)} (demo key).`
    : "New provider: no signed test result.");
  lines.push(sig.bankOrganisation
    ? `Bank organisation: approval signed by ${keyName(sig.bankOrganisation.signature.keyId)} on ${ownDate(sig.bankOrganisation.signature.signedAt)}.`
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
    el("ul", null, ...result.checks.map((check) => el("li", { class: check.ok ? "pass" : "fail", text: `${check.ok ? "Pass" : "Fail"}, ${check.check}: ${check.reason.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "$& (UTC)")}` }))));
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
        el("span", { class: "item-title", text: `${dc(item.code)} ${PLAIN[item.id]}` }),
        el("span", { class: "item-critical", text: item.critical ? "Critical: must be Verified" : "Not critical" })),
      el("td", { role: "cell", "data-label": "Status" }, badge(result?.status ?? "Not checked"), result?.passes ? el("span", { text: " Passes" }) : null),
      el("td", { role: "cell", "data-label": "Version and fingerprint" }, served ? el("code", { text: `v${served.version} ${short(served.hash)}` }) : "Not read yet"),
      el("td", { role: "cell", "data-label": "How it was tested" }, testBasis(item, served)),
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
    ? "Signed. The versions are fixed on the receipt."
    : ready.ready ? "Every required document passes. You can sign." : `${ready.blocking.length} of 6 documents still block signing.`;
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
    ["Company", summary.organisations.client],
    ["Old provider", summary.organisations.outgoing],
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
  // travel.js reads this: a working page is left at once, with no falling card.
  document.documentElement.classList.toggle("working", Boolean(busy) || queued);
  const toggle = $("#keyless-switch");
  toggle.checked = keyless.active;
  $("#keyless-banner").hidden = !keyless.active;
  $("#steps-wait").hidden = assistant !== "loading";
  const begun = doneSteps()[0];
  for (const link of document.querySelectorAll("[data-start]")) link.textContent = desk.state.receipt ? "See the check" : begun ? "Continue the check" : "Start the check";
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
  place();
}

// ---------- routing ----------

/**
 * Read the address. #home, #check, #check/3, #receipt, #how. The leaving provider's page adds the
 * reference it does not know: #check/4/REQ-A1B2C3. Anything else leaves the view as it is. Every step is open; "#check" alone goes to the first unfinished one.
 */
function route({ moved = true } = {}) {
  const [name, number, unknown] = location.hash.slice(1).split("/");
  const view = name || "home";
  if (!Object.hasOwn(VIEW_TITLES, view)) return;
  let step = at.step;
  if (view === "check") {
    const open = firstOpen();
    const asked = Number(number);
    step = Number.isInteger(asked) && asked >= 1 && asked <= 6 ? asked : open;
    if (canonRef(unknown)) keep({ gone: canonRef(unknown) });
    if (asked !== step || unknown) history.replaceState(null, "", `#check/${step}`);
  }
  const newStep = view === "check" && (at.view !== "check" || step !== at.step);
  const newView = view !== at.view;
  if (newView || step !== at.step) message.at = message.kind === "ok" ? "" : message.at;
  at = { view, step };
  document.documentElement.dataset.view = view;
  document.title = VIEW_TITLES[view];
  for (const link of document.querySelectorAll("[data-view-link]")) {
    if (link.dataset.viewLink === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  // The screen to come back to from a provider's site (view.js reads it for "#back").
  keep({ at: view === "check" ? `#check/${step}` : `#${view}` });
  renderAll();
  if (!moved) return;
  if (newStep) showStep();
  else if (newView) window.scrollTo({ top: 0, behavior: "instant" });
  heading()?.focus({ preventScroll: true });
}

function go(hash) {
  if (location.hash === hash) return route();
  location.hash = hash;
}

// ---------- wiring ----------

/** What to say for each field that the desk refuses, in the words of the form. */
const FIELD_WORDS = {
  bank: "Enter your company’s name, up to 120 characters.",
  service: "Enter the service that moves, up to 120 characters.",
  outgoingName: "Enter the old provider’s name, up to 120 characters.",
  incomingName: "Enter the new provider’s name, up to 120 characters.",
  cutoverDate: "Choose a real move date.",
  maxTestAgeDays: "For the oldest acceptable test, enter a whole number of days from 1 to 730.",
};
$("#create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  syncCutover();
  const result = desk.create({ ...Object.fromEntries(new FormData(form)) });
  const error = $("#create-error");
  error.hidden = result.ok;
  error.textContent = result.ok ? "" : FIELD_WORDS[result.field] ?? plain(result.reason);
  if (result.ok) {
    delete form.dataset.filled;
    localStorage.removeItem(VIEW_KEY);
    verification = null;
    shown.clear();
    setMessage("A new check is ready in this browser.", "ok");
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
// Pressing the tab of the step you are on changes no address: it shows that step's main button and goes to it.
document.addEventListener("click", (event) => {
  if (!event.target.closest?.('#rail-list a[aria-current="step"]') || location.hash !== `#check/${at.step}`) return;
  event.preventDefault();
  const main = $(`#step-${at.step} .go .btn:not(:disabled)`);
  showStep();
  (main ?? heading()).focus({ preventScroll: true });
  main?.scrollIntoView({ block: "nearest", behavior: "instant" });
});
// The address names the screen, so the skip link moves there without changing it (BUG-041).
$(".skip-link").addEventListener("click", (event) => {
  event.preventDefault();
  $("#main").focus({ preventScroll: true });
  $("#main").scrollIntoView();
});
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

// ---------- the static pages: figures, entrance motion, the yes barrier, the company picker ----------

const calm = matchMedia("(prefers-reduced-motion: reduce)");
for (const holder of document.querySelectorAll("[data-fig]:empty, [data-fig]:not(:has(.fig))")) holder.prepend(drawing(holder.dataset.fig));
for (const section of document.querySelectorAll("main section")) reveal(section);
document.documentElement.classList.add("js");

for (const demo of document.querySelectorAll(".barrier")) {
  const road = demo.querySelector(".road");
  demo.querySelector(".gate-button").addEventListener("click", (event) => {
    const open = road.classList.toggle("open");
    event.currentTarget.textContent = open ? "Close it again" : "Allow it";
    demo.querySelector(".gate-say").textContent = open
      ? "You said yes: the question goes over, and the missing account can come back. Your private terms stay with you."
      : "Every contact works like this. Try it.";
    setTimeout(() => {
      road.querySelector(".b1").classList.toggle("on", !road.classList.contains("open"));
      road.querySelector(".b2").classList.toggle("on", road.classList.contains("open"));
      place();
    }, open && !calm.matches ? 900 : 0);
  });
}

/** "Not just for banks": the same three records under the visitor's kind of company. */
const KINDS = [
  ["Account", "One lost account is a customer locked out of their money. Our live example uses this one."],
  ["Patient", "One lost file is a patient treated without their history."],
  ["Order", "One lost order is a customer who paid and got nothing."],
  ["Student", "One lost file is a student without their grades."],
  ["Record", "If one went missing, would you find out before you signed?"],
];
function nameRecords(name) {
  for (const record of document.querySelectorAll(".kind-tiles .tile")) record.firstElementChild.textContent = name;
  $("#kind-stop").dataset.say = name;
  place();
}
for (const choice of document.querySelectorAll("[data-k]")) {
  choice.addEventListener("click", () => {
    const [name, text] = KINDS[choice.dataset.k];
    for (const other of document.querySelectorAll("[data-k]")) other.setAttribute("aria-pressed", String(other === choice));
    document.querySelectorAll(".kind-tiles .tile").forEach((record, index) => {
      record.classList.remove("on");
      void record.offsetWidth;
      record.style.animationDelay = `${index * 70}ms`;
      record.classList.add("on");
    });
    $("#kind-say").textContent = text;
    nameRecords(name);
    // 103 hops as the records change, then settles again.
    const card = $("#lost");
    if (card && !calm.matches) {
      card.style.transform += " translateY(-46px) rotate(-9deg)";
      setTimeout(() => place(), 170);
    }
    const own = choice.dataset.k === "4";
    $(".kind-own").hidden = !own;
    if (own) {
      $("#kind-own").value = "";
      $("#kind-own").focus({ preventScroll: true });
    }
  });
}
$("#kind-own").addEventListener("input", (event) => nameRecords(event.currentTarget.value.trim() || "Record"));

// 103 follows a door while it widens, and is placed again when the assistant panel opens or closes.
for (const door of document.querySelectorAll(".door")) {
  for (const type of ["pointerenter", "pointerleave"]) {
    door.addEventListener(type, () => {
      const end = performance.now() + 520;
      // Snap only a settled card: one still travelling keeps its flight.
      const follow = () => {
        if (performance.now() < end) {
          if (!$("#lost")?.getAnimations().length) place(true);
          requestAnimationFrame(follow);
        } else place();
      };
      follow();
    });
  }
}
let asking = false;
let answering = false;
new MutationObserver(() => {
  const now = document.documentElement.classList.contains("asking");
  if (now === asking) return;
  asking = now;
  // A question card narrows the page beside it: the step is placed again, and after the answer it is back where it was.
  const card = $("#assistant").classList.contains("question");
  if (at.view === "check" && (card || answering)) {
    if (!card && pressed?.where === `step-${at.step}`) scrollTo({ top: pressed.y, behavior: "instant" });
    else showStep();
    if (!card) showMessage();
  }
  answering = card;
  place(true);
}).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

$("#limits-line").textContent = LIMITS_LINE;
// The demo case is made with a random id on each load until saved: save it, so view state keeps matching.
if (!localStorage.getItem(STORAGE_KEY)) save();
route({ moved: false });
// Opened by a link, for example back from Ridgeline: the step is placed. After a reload or the browser's Back,
// the browser puts the page where the visitor left it.
if (at.view === "check" && performance.getEntriesByType("navigation")[0]?.type === "navigate") {
  showStep();
  const y = scrollY;
  document.fonts.ready.then(() => { if (scrollY === y && at.view === "check") showStep(); });
}
