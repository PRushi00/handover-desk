// Keystone's page: shows its stored test runs of the other runbooks, how its signed drill
// works, and its public key identifiers. Page data comes from this site's own API and
// well-known file. Nothing here is a write.

const ROOT = new URL("./", import.meta.url);
const RUNS = [
  { code: "R-03", version: 1, title: "Payment failover runbook" },
  { code: "R-11", version: 1, title: "Identity recovery runbook" },
];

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
    return el("article", { class: "run" }, el("h3", { text: `${code.replace(/-/g, "")} ${title}` }), el("p", { class: "error", text: body.reason ?? `No test run (${response.status}).` }));
  }
  const passed = body.result === "pass";
  return el("article", { class: "run" },
    el("div", { class: "run-head" },
      el("h3", { text: `${code.replace(/-/g, "")} ${title}, version ${body.runbookVersion}` }),
      el("span", { class: passed ? "result pass" : "result fail", text: passed ? "Passed" : "Failed" })),
    el("dl", { class: "facts" },
      el("dt", { text: "Tested on" }), el("dd", { text: longDate(body.testedOn) }),
      el("dt", { text: "Tested text" }), el("dd", null, el("code", { text: `${body.versionHash.slice(0, 12)}…` })),
      el("dt", { text: "Failed step" }), el("dd", { text: body.failedStep ?? "None" })),
    el("p", { class: "muted", text: body.detail }),
    el("p", { class: "demo-label", text: body.label }));
}

async function renderRuns() {
  const runs = await Promise.all(RUNS.map(loadRun));
  // Each stored run carries the same demo label: show it once, on the first run that has it.
  const seen = new Set();
  for (const run of runs) for (const label of run.querySelectorAll(".demo-label")) {
    if (seen.has(label.textContent)) label.remove(); else seen.add(label.textContent);
  }
  document.querySelector("#runs").replaceChildren(...runs);
}

async function renderKeys() {
  const response = await fetch(new URL(".well-known/handover-keys.json", ROOT));
  const body = await response.json();
  document.querySelector("#keys").replaceChildren(
    el("p", { class: "demo-label", text: body.label }),
    el("ul", { class: "keys" }, ...body.keys.map((key) => el("li", null,
      el("strong", { text: keyName(key.keyId), title: key.keyId }), `: ${key.alg}, signs ${String(key.use).replace(/-/g, " ")}s, created ${longDate(key.createdOn)}`))),
  );
}

if (typeof document !== "undefined") {
  renderRuns().catch((error) => {
    document.querySelector("#runs").replaceChildren(el("p", { class: "error", text: `Could not load the test runs: ${error.message}` }));
  });
  renderKeys().catch((error) => {
    document.querySelector("#keys").replaceChildren(el("p", { class: "error", text: `Could not load the keys: ${error.message}` }));
  });
}
