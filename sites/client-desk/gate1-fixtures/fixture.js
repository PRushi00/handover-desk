// TEST FIXTURE page. Boots the site's own runtime on one deliberately broken network,
// chosen by ?case=, for the Gate 1 test. Only the listed cases load.
import { RunErrors } from "../lib/run-errors.js";

const CASES = ["invalid", "cycle-a", "denied"];
const name = new URLSearchParams(location.search).get("case");
const status = document.querySelector("#assistant-status");
document.querySelector("#fixture-case").textContent = CASES.includes(name) ? name : "unknown";
if (!CASES.includes(name)) {
  status.textContent = `Unknown test case. Known: ${CASES.join(", ")}.`;
} else {
  const { boot } = await import("../runtime/index.js");
  const booted = await boot("#agent-app", {
    originUrl: new URL(`./${name}/`, import.meta.url).href,
    sandboxWorkerUrl: new URL("../runtime/sandbox-worker.js", import.meta.url).href,
  });
  RunErrors.mount(booted.trace, document.querySelector("#agent-app"));
  status.textContent = "Test case loaded.";
}
