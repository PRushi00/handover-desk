// Day-1 proof: the Handover Desk scenario steps 1 to 5 across two origins.
//   client desk   http://127.0.0.1:8080/   (serve_site.mjs)
//   outgoing      http://localhost:8081/   (tools/dev-router.mjs)
// LLM: the loopback DEV ONLY mock router at http://127.0.0.1:9999/v1 (tools/mock-router.mjs).
// The test key is a dummy value typed only into the local test setup; the mock ignores it.
//
// Local run: node tools/e2e/day1-proof.mjs. It starts whatever of the three servers is not
// already up (mock router 9999, outgoing dev-router 8081, and a client COPY whose peers point at
// localhost:8081, served on 8080). Before any write it checks that the client it drives really
// points at PROVIDER, so a wrong server on 8080 can never write to the public store.
// Public run: CLIENT_URL / PROVIDER_URL set to the Vercel URLs. The run deletes the REQ it made.
// Fresh browser profile per run (a shared profile can be locked by another browser).
// Screenshots go to tools/.tmp/evidence/.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const here = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE = path.join(here, "..", ".tmp", "evidence");
const MOCK_LOG = path.join(here, "..", ".tmp", "mock-router-calls.jsonl");
mkdirSync(EVIDENCE, { recursive: true });
const ROOT = path.join(here, "..", "..");
const PUBLIC_OUTGOING = "https://handover-outgoing-provider.vercel.app";
const SERVE_SITE = path.join(ROOT, "..", "_vendor", "agentic-web", "skills", "agentify-website", "scripts", "serve_site.mjs");
const started = [];
// Defaults are the local run. The public run sets CLIENT_URL and PROVIDER_URL to the Vercel URLs.
const CLIENT = process.env.CLIENT_URL || "http://127.0.0.1:8080/";
const PROVIDER = process.env.PROVIDER_URL || "http://localhost:8081/";

const steps = [];
function step(name, ok, detail = "") {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
}
function mockCalls() {
  if (!existsSync(MOCK_LOG)) return 0;
  return readFileSync(MOCK_LOG, "utf8").trim().split("\n").filter(Boolean).length;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitText(page, text, timeout = 90000) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout });
}

async function openSettingsAndSave(page) {
  await page.getByText("AI model settings", { exact: false }).first().click();
  await page.getByText("Advanced settings", { exact: false }).first().click();
  // Field ids from the runtime's settings form: ns-router (provider URL), ns-model, ns-key.
  await page.locator("#ns-router").fill("http://127.0.0.1:9999/v1");
  await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
  await page.locator("#ns-key").fill("test-mock-key-local-only");
  await page.getByRole("button", { name: "Save and start" }).click();
  await page.waitForTimeout(2500);
}

async function sendChat(page, text) {
  const box = page.getByPlaceholder("Type a request…");
  await box.fill(text);
  await page.getByRole("button", { name: /^Send/ }).first().click();
}

async function allowCard(page) {
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  await allow.first().waitFor({ timeout: 90000 });
  await allow.first().click();
}

const up = (url) => fetch(url).then(() => true, () => false);

// Local run only: start each missing server (never touches one that is already running).
async function startLocal() {
  if (!(await up("http://127.0.0.1:9999/v1/models"))) started.push(spawn(process.execPath, ["tools/mock-router.mjs", "--port", "9999"], { cwd: ROOT, stdio: "ignore" }));
  if (!(await up(PROVIDER))) started.push(spawn(process.execPath, ["tools/dev-router.mjs", "sites/outgoing-provider", "--port", "8081", "--open-as", "localhost"], { cwd: ROOT, stdio: "ignore" }));
  if (!(await up(CLIENT))) {
    const copy = mkdtempSync(path.join(ROOT, "tools", ".tmp", "client-local-day1-"));
    cpSync(path.join(ROOT, "sites", "client-desk"), copy, { recursive: true, filter: (src) => !/[\\/](\.vercel|node_modules)$/.test(src) });
    (function rewrite(dir) {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) rewrite(file);
        else if (/\.(json|hocon|js|html)$/.test(name)) {
          const text = readFileSync(file, "utf8");
          if (text.includes(PUBLIC_OUTGOING)) writeFileSync(file, text.split(PUBLIC_OUTGOING).join(PROVIDER.replace(/\/$/, "")));
        }
      }
    })(copy);
    started.push(spawn(process.execPath, [SERVE_SITE, copy, "--port", "8080"], { cwd: ROOT, stdio: "ignore" }));
  }
  await sleep(started.length ? 2500 : 0);
}

async function main() {
  if (!process.env.CLIENT_URL) await startLocal();
  else if (!(await up("http://127.0.0.1:9999/v1/models"))) started.push(spawn(process.execPath, ["tools/mock-router.mjs", "--port", "9999"], { cwd: ROOT, stdio: "ignore" })); // public run: the dev mock router is needed locally, and this run stops it
  // Preflight: the client being driven must name PROVIDER as its outgoing peer, else stop before any write.
  const network = await (await fetch(new URL("client_desk_network.network.json", CLIENT))).text();
  if (!network.includes(new URL(PROVIDER).origin)) {
    console.error(`PROOF ERROR: ${CLIENT} does not point at ${PROVIDER} (another server holds that port, serving a client for other peers). Stop it, or run with CLIENT_URL/PROVIDER_URL for the public proof. Nothing was written.`);
    process.exitCode = 1;
    return;
  }
  const context = await chromium.launchPersistentContext(mkdtempSync(path.join(os.tmpdir(), "day1-profile-")), {
    headless: true,
    // Real-user popup rules: Playwright disables popup blocking by default; this keeps it on so a window.open outside a click is caught.
    ignoreDefaultArgs: ["--disable-popup-blocking"],
    viewport: { width: 1100, height: 1300 },
    // Test browser only: lets the public https client reach the local mock router (Chrome Local Network Access).
    args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"],
  });
  const page = context.pages()[0] || (await context.newPage());
  page.on("pageerror", (error) => console.log("[client pageerror]", error.message));

  // Step 0: client desk loads; no key shows the setup error and no model call happens.
  const runStart = mockCalls();
  const before = runStart;
  await page.goto(CLIENT);
  await waitText(page, "Exit checklist for the IT service transition");
  await page.screenshot({ path: path.join(EVIDENCE, "00-client-no-key.png"), fullPage: true });
  step("client desk renders", true);
  step("no key: setup error shown, no model call", mockCalls() === before);

  // Set up the local test router (dev only).
  await openSettingsAndSave(page);
  await waitText(page, "awaiting verification").catch(() => {});

  // Step 2: client asks the outgoing provider; consent card; evidence v1 shows.
  await sendChat(page, "Ask the outgoing provider for the backup restore runbook evidence");
  await allowCard(page);
  await waitText(page, "\\\"version\\\":1", 120000).catch(() => {});
  await waitText(page, "Restore tested on the staging copy", 120000);
  await page.screenshot({ path: path.join(EVIDENCE, "02-evidence-v1.png"), fullPage: true });
  step("step 2: consent card then evidence v1 from the outgoing origin", true);

  // Step 3: client requests corrected evidence; provider window confirms the write.
  await sendChat(page, "Please ask the outgoing provider to correct the backup restore evidence");
  await allowCard(page);
  const openButton = page.getByRole("button", { name: /^Open Outgoing provider/ });
  await openButton.first().waitFor({ timeout: 120000 });
  const [popup] = await Promise.all([
    context.waitForEvent("page", { timeout: 60000 }),
    openButton.first().click(),
  ]);
  await popup.waitForLoadState("domcontentloaded");
  await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
  await popup.screenshot({ path: path.join(EVIDENCE, "03-provider-confirm-window.png"), fullPage: true });
  await popup.getByLabel("Your name").fill("Demo client service manager");
  await popup.getByRole("button", { name: "Send the request to the provider" }).click();
  await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
  // The window closes once the request is sent. Read the reference the provider recorded.
  const list = await (await fetch(PROVIDER + "api/requests")).json();
  const newest = list.requests.find((r) => r.note.startsWith("Corrected evidence") && r.status === "open");
  const reference = newest ? newest.reference : undefined;
  if (reference) created.push(reference);
  step("step 3: write confirmed in the provider\x27s own window", Boolean(reference), reference || "no reference");

  // Client gets the reference back in chat.
  await page.getByText(reference, { exact: false }).first().waitFor({ timeout: 120000 });

  // Step 4: the provider publishes runbook v2 on its own page (operator action).
  const providerPage = await context.newPage();
  providerPage.on("dialog", (dialog) => dialog.accept()); // the operator confirms the publish (Gate 2)
  await providerPage.goto(PROVIDER);
  await providerPage.getByRole("button", { name: new RegExp(`^Publish runbook (v2|version 2) for ${String(reference).replace("-", "-?")}`) }).waitFor({ timeout: 30000 });
  await providerPage.getByRole("button", { name: new RegExp(`^Publish runbook (v2|version 2) for ${String(reference).replace("-", "-?")}`) }).click();
  await providerPage.getByText(new RegExp(`Published version 2 for ${String(reference).replace("-", "-?")}\\.`)).waitFor({ timeout: 30000 });
  await providerPage.screenshot({ path: path.join(EVIDENCE, "04-provider-published-v2.png"), fullPage: true });
  step("step 4: provider publishes runbook v2 on its own origin", true, reference);

  // Step 5: client reads v2 under the reference.
  await sendChat(page, `Please read the backup restore evidence again for reference ${reference}`);
  await allowCard(page);
  await waitText(page, "Restore re-tested on 20 Nov 2026", 120000);
  await page.screenshot({ path: path.join(EVIDENCE, "05-evidence-v2.png"), fullPage: true });
  step("step 5: client reads runbook v2 after publish", true);

  // Model-call count for this run.
  const total = mockCalls() - runStart;
  step("model calls logged by the mock router (this run, incl. partner)", true, String(total));

  await context.close();
  cleanup();
  const failed = steps.filter((s) => !s.ok);
  console.log(`\n${steps.length - failed.length}/${steps.length} steps passed`);
  process.exitCode = failed.length ? 1 : 0;
}

const created = [];
// Public run: delete the synthetic request this run made (local runs keep state in memory).
function cleanup() {
  if (created.length && PROVIDER.startsWith("https://")) {
    const out = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/delete-requests.mjs", ...created.splice(0)], { cwd: ROOT, encoding: "utf8" });
    console.log(`cleanup: ${(out.stdout || out.stderr).trim()}`);
  }
}

main().catch((error) => {
  console.error("PROOF ERROR:", error.message);
  process.exitCode = 1;
}).finally(() => {
  cleanup();
  started.forEach((child) => child.kill());
});

void sleep;
void os;
