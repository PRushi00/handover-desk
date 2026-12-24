// Ridgeline's page: one task at a time. With ?request=REQ-XXXXXX (the link from the client desk)
// it shows only that request and one button to publish version two; without it, what this company
// is. Page data comes from the site's own API. App.page is imported by site-actions.js, so its
// method names stay as they are.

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
const keyName = (id) => { const m = /^([a-z]+(?:-[a-z]+)*)-(\d{4})-(\d{2})$/.exec(id || ""); if (!m) return id || ""; const w = m[1].split("-").join(" "); return `${w[0].toUpperCase()}${w.slice(1)} key, ${longDate(`${m[2]}-${m[3]}-01`).replace(/^1 /, "")}`; };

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
const plainNote = (note) => String(note ?? "").replace(/^Evidence request from the incoming drill:/, "Missing from the new provider's test:");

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
    el("p", null, `Version ${runbook.version}, published ${longDate(runbook.publishedOn)}. Fingerprint `, el("code", { text: short(runbook.hash) })),
    signed
      ? el("p", { text: `Signed by Ridgeline with its ${signed.signature?.keyId ? keyName(signed.signature.keyId).replace(/^./, (c) => c.toLowerCase()) : "published key"}.` })
      : el("p", { text: "This version is not signed: this site has no signing key configured." }),
    el("pre", { text: runbook.document }),
    ...items,
  );
}

/** The page's one screen: the linked request, or what this company is. */
function renderTask(reference, request) {
  const set = (title, say, ...actions) => {
    document.querySelector("#task-heading").textContent = title;
    document.querySelector("#task-say").textContent = say;
    document.querySelector("#task-action").replaceChildren(...actions.filter(Boolean));
  };
  if (!reference) return;
  if (!request) {
    set(`We have no request ${shownRef(reference)}.`, "Go back to your Handover Desk tab and send it again.");
  } else if (request.publishedVersion) {
    set(`Version ${request.publishedVersion === 2 ? "two" : request.publishedVersion} is published.`, "Go back to your Handover Desk tab.");
  } else {
    set("A client asks you to fix your recovery plan.", `Request ${shownRef(reference)}. ${plainNote(request.note)}`,
      // The same sentence the client desk shows, only for the request it is true of.
      /transaction-log replay after snapshot restore/i.test(request.note) && el("p", { class: "say", text: "In plain words: replay the changes made since the copy." }),
      el("button", { class: "btn", type: "button", onclick: () => publishRequest(reference), text: "Publish version two" }));
  }
}

/** Without a link, open requests stay reachable, folded away. */
function renderRequests(requests) {
  const open = linkedReference() ? [] : requests.filter((request) => request.status === "open");
  document.querySelector("#waiting").hidden = open.length === 0;
  document.querySelector("#requests").replaceChildren(...open.map((request) => el("p", null,
    el("a", { href: `?request=${request.reference}`, text: `Request ${shownRef(request.reference)}` }),
    ` ${plainNote(request.note)}`)));
}

async function publishRequest(reference) {
  // The operator's own decision: a human confirm on this site before anything is published.
  if (!globalThis.confirm(`Publish recovery plan version two for ${shownRef(reference)}? It is signed by Ridgeline and the client can read it. This cannot be undone.`)) {
    setPublishStatus(`Not published: ${shownRef(reference)} is still open.`);
    return;
  }
  const result = await App.page.publish(reference);
  setPublishStatus(result.ok ? "" : `Publish refused: ${result.reason}`, "error");
  await render();
  document.querySelector("#task-heading").focus();
}

async function render() {
  const reference = linkedReference();
  const [runbook, requests] = await Promise.all([App.page.getRunbook(), App.page.listRequests()]);
  renderRunbook(runbook);
  renderRequests(requests);
  renderTask(reference, requests.find((request) => request.reference === reference));
}

if (typeof document !== "undefined") {
  render().catch((error) => {
    document.querySelector("#runbook").replaceChildren(el("p", { class: "error", text: `Could not load the plan: ${error.message}` }));
    setPublishStatus(`Could not reach this site's data: ${error.message}`, "error");
  });
}
