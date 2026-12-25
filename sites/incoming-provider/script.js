// Keystone's page: shows its stored test runs of the other runbooks, how its signed drill
// works, and its public key identifiers. Page data comes from this site's own API and
// well-known file. Nothing here is a write.

const ROOT = new URL("./", import.meta.url);
const RUNS = [
  { code: "R-03", version: 1, title: "Recovery plan for payments" },
  { code: "R-11", version: 1, title: "Recovery plan for logins" },
];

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
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function loadRun({ code, version, title }) {
  const url = new URL("api/test-run", ROOT);
  url.searchParams.set("code", code);
  url.searchParams.set("version", String(version));
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) {
    return el("article", { class: "doc2" }, el("h3", { text: title }), el("p", { class: "error", text: body.reason ?? `No test run (${response.status}).` }));
  }
  const passed = body.result === "pass";
  return el("article", { class: "doc2" },
    el("h3", { text: title }),
    el("p", null, el("b", { text: passed ? "Passed." : "Failed." }), ` ${code.replace(/-/g, "")}, version ${body.runbookVersion}, tested ${longDate(body.testedOn)}. Failed step: ${body.failedStep ?? "none"}.`),
    el("p", { text: body.detail }),
    el("p", null, "Tested text ", el("code", { text: `${body.versionHash.slice(0, 12)}…` })),
    el("span", { text: body.label }));
}

async function renderRuns() {
  const runs = await Promise.all(RUNS.map(loadRun));
  document.querySelector("#runs").replaceChildren(...runs);
}

async function renderKeys() {
  const response = await fetch(new URL(".well-known/handover-keys.json", ROOT));
  const body = await response.json();
  document.querySelector("#keys").replaceChildren(
    el("ul", { class: "keys" }, ...body.keys.map((key) => el("li", null,
      el("strong", { text: keyName(key.keyId) }), `: ${key.alg}, signs ${String(key.use).replace(/-/g, " ")}s, created ${longDate(key.createdOn)}. Key id `, el("code", { text: key.keyId })))),
  );
}

if (typeof document !== "undefined") {
  // The footer's "public key" link opens the fold-out it points to; the browser then brings it under the bar.
  const fold = document.querySelector("#our-keys");
  document.addEventListener("click", (event) => { if (event.target.closest('a[href="#our-keys"]')) fold.open = true; });
  if (location.hash === "#our-keys") fold.open = true;
  renderRuns().catch((error) => {
    document.querySelector("#runs").replaceChildren(el("p", { class: "error", text: `Could not load the test runs: ${error.message}` }));
  });
  renderKeys().catch((error) => {
    document.querySelector("#keys").replaceChildren(el("p", { class: "error", text: `Could not load the keys: ${error.message}` }));
  });
}
