// Ridgeline's operator page: shows the runbook evidence and the open requests, and lets the
// operator publish a corrected runbook. Page data comes from the site's own API. App.page is
// imported by site-actions.js, so its method names stay as they are.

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

function setPublishStatus(text, kind = "") {
  const node = document.querySelector("#publish-status");
  node.hidden = !text;
  node.textContent = text;
  node.className = `message ${kind}`.trim();
}

function renderRunbook(runbook) {
  const signed = runbook.signedManifest;
  const items = runbook.items.map((item) => el("article", { class: "item" },
    el("h3", { text: item.title }),
    el("dl", { class: "facts" },
      el("dt", { text: "Owner" }), el("dd", { text: item.owner }),
      el("dt", { text: "Last tested" }), el("dd", { text: longDate(item.lastTestedOn) })),
    el("blockquote", { class: "quote" }, el("p", { text: item.quote }))));
  document.querySelector("#runbook").replaceChildren(
    el("div", { class: "version-head" },
      el("p", { class: "version", text: `Version ${runbook.version}, published ${longDate(runbook.publishedOn)}` }),
      el("p", { class: "hash" }, "Fingerprint ", el("code", { text: short(runbook.hash) }))),
    signed
      ? el("p", { class: "signed", text: `Signed by Ridgeline with its ${signed.signature?.keyId ? keyName(signed.signature.keyId).replace(/^./, (c) => c.toLowerCase()) : "published key"}. Public keys are on this site.` })
      : el("p", { class: "muted", text: "This version is not signed: this site has no signing key configured." }),
    el("h3", { text: "The runbook text" }),
    el("pre", { class: "document", text: runbook.document }),
    el("h3", { text: "Items in this runbook" }),
    ...items,
  );
}

function renderRequests(requests) {
  const list = document.querySelector("#requests");
  if (requests.length === 0) {
    list.replaceChildren(el("p", { class: "muted", text: "No corrective requests from clients yet." }));
    return;
  }
  list.replaceChildren(...requests.map((request) => el("div", { class: "request" },
    el("p", null,
      el("strong", { text: shownRef(request.reference) }),
      // The status word and "published as version N" said the same thing twice.
      ` for ${request.itemId}: ${request.publishedVersion ? `published as version ${request.publishedVersion}` : request.status}`),
    el("p", { class: "muted", text: `Note: ${request.note}` }),
    request.status === "open"
      ? el("button", { class: "button primary", type: "button", onclick: () => publishRequest(request.reference), text: `Publish runbook version 2 for ${shownRef(request.reference)}` })
      : null)));
}

async function publishRequest(reference) {
  // The operator's own decision: a human confirm on this site before anything is published.
  if (!globalThis.confirm(`Publish runbook R07 version 2 for ${shownRef(reference)}? It is signed by Ridgeline and the client can read it. This cannot be undone.`)) {
    setPublishStatus(`Not published: ${shownRef(reference)} is still open.`);
    return;
  }
  const result = await App.page.publish(reference);
  setPublishStatus(result.ok ? `Published version 2 for ${shownRef(reference)}.` : `Publish refused: ${result.reason}`, result.ok ? "ok" : "error");
  await render();
}

async function render() {
  const [runbook, requests] = await Promise.all([App.page.getRunbook(), App.page.listRequests()]);
  renderRunbook(runbook);
  renderRequests(requests);
}

if (typeof document !== "undefined") {
  render().catch((error) => {
    document.querySelector("#runbook").replaceChildren(el("p", { class: "error", text: `Could not load the runbook: ${error.message}` }));
  });
}
