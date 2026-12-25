// Ridgeline's page. With ?request=REQ-XXXXXX (the link from the client desk) that request and one
// button to publish version two come first; without it, what this company is. Page data comes from
// the site's own API. App.page is imported by site-actions.js, so its method names stay as they are.

const API = new URL("./api/", import.meta.url);

export class App {
  static page = {
    /**
     * Read the runbook a request refers to, or version 1 with no reference.
     *
     * :param reference: A request reference, or undefined.
     * :return: The runbook data as JSON.
     */
    async getRunbook(reference) {
      const url = new URL("runbook", API);
      if (reference) {
        url.searchParams.set("reference", reference);
      }
      const response = await fetch(url);
      return response.json();
    },

    async listRequests() {
      const response = await fetch(new URL("requests", API));
      return (await response.json()).requests;
    },

    /**
     * The operator publishes runbook version 2 for one request. Same-origin only.
     *
     * :param reference: The request's reference.
     * :return: The API's answer.
     */
    async publish(reference) {
      const response = await fetch(new URL("publish", API), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      return response.json();
    },
  };
}

/** Display only: "REQ-A1B2C3" reads "REQA1B2C3". The provider's own value keeps its hyphen. */
const shownRef = (ref) => String(ref ?? "").replace(/-/g, "");

/** Display only: "2026-12-09" reads as "9 December 2026". */
const longDate = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : (iso || "");

/** Display only: "incoming-drill-2026-12" reads "Incoming drill key, December 2026"; the exact id stays in the title. */
const keyName = (id) => { const m = /^([a-z]+(?:-[a-z]+)*)-(\d{4})-(\d{2})$/.exec(id || ""); if (!m) return id || ""; const w = m[1].replace("outgoing", "old-provider").replace("incoming", "new-provider").replace("drill", "test").split("-").join(" "); return `${w[0].toUpperCase()}${w.slice(1)} key, ${longDate(`${m[2]}-${m[3]}-01`).replace(/^1 /, "")}`; };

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

const short = (hash) => (hash ? `${hash.slice(0, 12)}…` : "none");

/** The request the client desk's link names (display form accepted), or "" when there is none or it is malformed. */
function linkedReference() {
  const match = /^REQ-?([0-9A-F]{6})$/i.exec(new URLSearchParams(location.search).get("request")?.trim() ?? "");
  return match ? `REQ-${match[1].toUpperCase()}` : "";
}

/** Display only: the stored note's contract wording in plain words. */
const plainNote = (note) => String(note ?? "").replace(/^Evidence request from the incoming drill:/, "Missing from the new provider’s test:");

function setPublishStatus(text, kind = "") {
  const node = document.querySelector("#publish-status");
  node.hidden = !text;
  node.textContent = text;
  node.className = `message ${kind}`.trim();
}

function renderRunbook(runbook) {
  const signed = runbook.signedManifest;
  const items = runbook.items.map((item) => el("article", null,
    el("h3", { text: item.title }),
    el("dl", { class: "facts" },
      el("dt", { text: "Owner" }), el("dd", { text: item.owner }),
      el("dt", { text: "Last tested" }), el("dd", { text: longDate(item.lastTestedOn) })),
    el("blockquote", null, el("p", { text: item.quote }))));
  document.querySelector("#runbook").replaceChildren(
    el("p", null, `Version ${runbook.version}, ${runbook.version === 2 ? `dated ${longDate(runbook.publishedOn)} in its signed text` : `published ${longDate(runbook.publishedOn)}`}. Fingerprint `, el("code", { text: short(runbook.hash) })),
    signed
      ? el("p", { text: `Signed by Ridgeline with its ${signed.signature?.keyId ? keyName(signed.signature.keyId).replace(/^./, (c) => c.toLowerCase()) : "published key"}.` })
      : el("p", { text: "This version is not signed: this site has no signing key configured." }),
    el("pre", { text: runbook.document }),
    ...items,
  );
}

/** The plan's steps in plain words, matched on the signed text (numbers move between versions). The key names the step in code. */
const STEP_WORDS = [
  [/replay the transaction log/i, "Replay the changes", "Add back later changes", "Add back the changes made since the backup was made."],
  [/^stop/i, "Stop the batch jobs", "Pause the night work", "Pause the overnight work and put the spare database in a safe state."],
  [/^list/i, "Pick the backup", "Pick the backup", "Find the latest full copy of the database."],
  [/^verify/i, "Check the backup", "Check the backup", "Make sure the copy is not damaged before using it."],
  [/^restore/i, "Restore the copy", "Put the backup back", "Put the backup copy back."],
  [/^recovery completion/i, "Check and restart", "Count and restart", "Start the database, confirm all three customer accounts are there, then restart the night work."],
];

/** The numbered steps of a plan document, each with its own words. */
export function planSteps(doc) {
  const lines = String(doc).split("Steps:")[1]?.trim().split(/\s(?=\d{1,2}\. )/) ?? [];
  return lines.map((line) => {
    const [, number, words] = /^(\d{1,2})\.\s*(.*)$/s.exec(line) ?? [, "", line];
    const [, key, title, plain] = STEP_WORDS.find(([match]) => match.test(words)) ?? [null, `Step ${number}`, `Step ${number}`, ""];
    return { number, words, key, title, plain };
  });
}

/** travel.js (the travelling record 103) is decoration and needs a document, so it is loaded late. */
let place = () => {};

/** Which step's text is open: "" for none. */
let openStep = "";
/** What the line under the plan says when no step is open. */
let resting = [];

function openText(key) {
  openStep = key;
  for (const button of document.querySelectorAll("#steps button")) {
    const mine = button.dataset.key === key;
    button.setAttribute("aria-expanded", String(mine));
    if (!mine) continue;
    const { words, plain } = button.step;
    document.querySelector("#say").replaceChildren(...(plain ? [el("p", { text: plain }), el("p", { class: "signed", text: words })] : [el("p", { text: words })]));
  }
}

function closeText() {
  openStep = "";
  document.querySelector("#say").replaceChildren(...resting);
  for (const button of document.querySelectorAll("#steps button")) button.setAttribute("aria-expanded", "false");
}

/** 103's place in the plan: on the step where the count is made, once it has come back. */
function settle() {
  const stop = document.querySelector("#steps .stop");
  if (stop?.dataset.won === undefined) return;
  stop.classList.add("on");
  stop.dataset.look = "won";
  place();
}

/** The plan as blocks. Between restoring and restarting, version 1 has a gap. */
function renderSteps(runbook, request, dropped) {
  const steps = planSteps(runbook.document);
  if (!steps.length) return;
  const replayed = steps.some((step) => step.key === "Replay the changes");
  const asked = !replayed && request && !request.publishedVersion;
  if (!replayed) {
    const at = steps.findIndex((step) => step.key === "Restore the copy") + 1;
    steps.splice(at, 0, {
      gap: true,
      number: "?",
      title: asked ? "Your customer asks for this step" : "Nothing here in version one",
      words: asked
        ? `${plainNote(request.note)}.`
        : `Version ${runbook.version} goes from putting the backup back straight to restarting. No step adds back the changes made after the backup.`,
      plain: asked && /transaction-log replay after snapshot restore/i.test(request.note) ? "Add back the changes made since the backup." : "",
    });
  }
  const version = runbook.version === 2 ? "two" : "one";
  document.querySelector("#steps").replaceChildren(...steps.map((step) => {
    const added = replayed && step.key === "Replay the changes";
    const key = step.gap ? "gap" : step.key;
    const button = el("button", { type: "button", "data-key": key, "aria-expanded": "false" },
      el("b", { "aria-hidden": step.gap ? "true" : undefined, text: step.number }),
      el("strong", { text: step.title }),
      added ? el("span", { text: `New in version ${version}` }) : null);
    button.step = step;
    button.addEventListener("focus", () => openText(key));
    button.addEventListener("click", () => openText(key));
    // 103 sits in the gap; in version two it sits where the records are counted.
    const stop = step.gap ? el("span", { class: "stop on", "data-tilt": "-6" })
      : replayed && step.key === "Check and restart" ? el("span", { class: "stop", "data-won": true }) : null;
    return el("li", { class: ["step", step.gap && "gap", asked && step.gap && "asked", added && "added", added && dropped && "drop"].filter(Boolean).join(" ") }, button, stop);
  }));
  const signed = runbook.signedManifest ? ", signed" : "";
  // Version two comes out when the visitor presses the button; the date in its signed text is fixed.
  resting = [el("p", { text: `Press a step to read it. ${version === "two" ? `Version two is out now${signed}. The date in its text is ${longDate(runbook.publishedOn)}.` : `Version one${signed}, published ${longDate(runbook.publishedOn)}.`}` })];
  if (openStep) openText(openStep);
  else closeText();
  if (!dropped) settle();
}

/** The first thing on the page: the linked request, or what this company is. */
function renderTask(reference, request) {
  const set = (title, say, ...actions) => {
    document.querySelector("#task-heading").textContent = title;
    document.querySelector("#task-say").textContent = say;
    document.querySelector("#task-action").replaceChildren(...actions.filter(Boolean));
  };
  if (!reference) return;
  if (!request) {
    set(`We have no request ${shownRef(reference)}.`, "Go back to your Handover Desk tab, or use the button, and send a new request.",
      // The address tells the desk which request is not here, so it can say so (BUG-051).
      el("a", { class: "btn w", "data-site": "client", href: new URL(`#check/4/${reference}`, document.querySelector('.sitebar a[data-site="client"]').href).href, text: "Back to Handover Desk" }));
  } else if (request.publishedVersion) {
    set(`Version ${request.publishedVersion === 2 ? "two" : request.publishedVersion} is published.`, "Go back to your Handover Desk tab, or use the button.",
      el("a", { class: "btn w", "data-site": "client", href: document.querySelector('.sitebar a[data-site="client"]').href, text: "Back to Handover Desk" }),
      el("a", { class: "link", href: "#plan", text: "See the new step" }));
  } else {
    set("A customer wants a fix.", "You are now answering as Ridgeline’s staff.",
      el("p", { class: "plain", text: `Request ${shownRef(reference)}. ${plainNote(request.note)}.` }),
      // The same sentence the client desk shows, only for the request it is true of.
      /transaction-log replay after snapshot restore/i.test(request.note) && el("p", { class: "plain", text: "In plain words: add back the changes made since the backup." }),
      el("button", { class: "btn w", type: "button", onclick: (event) => { if (event.detail < 2) publishRequest(reference, event.currentTarget); }, text: "Publish version two" }));
  }
}

/** Without a link, the real open requests, or that none is waiting. */
function renderRequests(requests) {
  const open = requests.filter((request) => request.status === "open");
  document.querySelector("#requests-heading").textContent = open.length ? "A customer asks for a fix" : "Requests from customers";
  document.querySelector("#requests-say").textContent = open.length
    ? "Open a request to read it. Nothing is published until you confirm."
    : "No request is waiting. A customer sends one from Handover Desk.";
  document.querySelector("#waiting").replaceChildren(...open.map((request) => el("li", null,
    el("a", { href: `?request=${request.reference}`, text: `Request ${shownRef(request.reference)}` }),
    ` ${plainNote(request.note)}`)));
}

/** Ask on the page itself: a browser confirm can be switched off, and then answers "no" unseen. */
function askToPublish(reference) {
  const dialog = document.querySelector("#publish-dialog");
  document.querySelector("#publish-ref").textContent = shownRef(reference);
  dialog.returnValue = ""; // Escape keeps the last value: an earlier "publish" must never carry over.
  dialog.showModal();
  document.querySelector("#publish-yes").focus();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "publish"), { once: true }));
}

async function publishRequest(reference, button) {
  setPublishStatus("");
  // The operator's own decision: nothing is published without the press on "Publish it".
  if (!(await askToPublish(reference))) {
    setPublishStatus("Not published yet. Press Publish version two when you are ready.");
    return;
  }
  button.disabled = true;
  let result;
  try {
    result = await App.page.publish(reference);
  } catch (error) {
    button.disabled = false;
    setPublishStatus(`Could not publish: ${error.message}`, "error");
    return;
  }
  setPublishStatus(result.ok ? "" : `Publish refused: ${result.reason}`, "error");
  try {
    // The drop happens only for a publish made here and now, never on a later visit.
    await render({ dropped: result.ok });
  } catch {
    if (result.ok) setPublishStatus("Version two is published, but this page could not refresh. Reload it.");
    else button.disabled = false;
    return;
  }
  button.disabled = false;
  if (!result.ok) return;
  document.querySelector("#task-heading").focus({ preventScroll: true });
  document.querySelector("#plan-back").hidden = false;
  document.querySelector("#steps").scrollIntoView({ block: "center" });
  setTimeout(settle, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900);
}

/** The public key from the file the client desk reads it from, in words. */
async function renderKey() {
  const body = await (await fetch(new URL(".well-known/handover-keys.json", import.meta.url))).json();
  document.querySelector("#keys").replaceChildren(
    el("ul", { class: "keys" }, ...body.keys.map((key) => el("li", null,
      el("strong", { text: keyName(key.keyId) }), `: ${key.alg}, signs ${String(key.use).replace(/-/g, " ")}s, created ${longDate(key.createdOn)}. Key id `, el("code", { text: key.keyId })))),
  );
}

async function render({ dropped = false } = {}) {
  const reference = linkedReference();
  // With a reference, the API serves the version published for it, or version 1 until there is one.
  const [runbook, requests] = await Promise.all([App.page.getRunbook(reference || undefined), App.page.listRequests()]);
  const request = requests.find((entry) => entry.reference === reference);
  renderRunbook(runbook);
  renderSteps(runbook, request, dropped);
  renderRequests(requests);
  renderTask(reference, request);
  const tested = new Date(`${runbook.items[0].lastTestedOn}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  document.querySelector("#backup-tested").textContent = `Last tested ${tested}`;
  place();
}

if (typeof document !== "undefined") {
  import("./travel.js").then((travel) => { place = travel.place; place(); }, () => {});
  // Cards rise in as their section comes into view. Without this script nothing is hidden.
  document.documentElement.classList.add("js");
  const seen = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("seen")), { rootMargin: "0px 0px -15% 0px" });
  document.querySelectorAll("main section").forEach((section) => seen.observe(section));
  document.addEventListener("keydown", (event) => {
    // panel.js took this press when it closed the assistant.
    if (event.key !== "Escape" || !openStep || event.defaultPrevented) return;
    closeText();
  });
  // Said at once, so the words do not change height under the plan when the request has loaded.
  const linked = linkedReference();
  if (linked) {
    document.querySelector("#task-heading").textContent = `Request ${shownRef(linked)}`;
    document.querySelector("#task-say").textContent = "Loading it.";
  }

  // The footer's "public key" link opens the fold-out it points to; the browser then brings it under the bar.
  const fold = document.querySelector("#our-keys");
  document.addEventListener("click", (event) => { if (event.target.closest('a[href="#our-keys"]')) fold.open = true; });
  if (location.hash === "#our-keys") fold.open = true;
  // The second press of a double click, or a held Enter, is not an answer to the question.
  const yes = document.querySelector("#publish-yes");
  yes.addEventListener("click", (event) => { if (event.detail > 1) event.preventDefault(); });
  yes.addEventListener("keydown", (event) => { if (event.repeat) event.preventDefault(); });

  renderKey().catch((error) => {
    document.querySelector("#keys").replaceChildren(el("p", { class: "error", text: `Could not load the key: ${error.message}` }));
  });

  render().catch((error) => {
    document.querySelector("#runbook").replaceChildren(el("p", { class: "error", text: `Could not load the plan: ${error.message}` }));
    document.querySelector("#requests-say").textContent = "Could not load the requests.";
    if (linked) {
      document.querySelector("#task-heading").textContent = `We could not load request ${shownRef(linked)}.`;
      document.querySelector("#task-say").textContent = "Reload this page to try again.";
    }
    setPublishStatus(`Could not reach this site’s data: ${error.message}`, "error");
  });
}
