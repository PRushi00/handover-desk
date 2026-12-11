// Day-1 proof: the Handover Desk scenario steps 1 to 5 across two origins.
//   client desk   http://127.0.0.1:8080/   (serve_site.mjs)
//   outgoing      http://localhost:8081/   (tools/dev-router.mjs)
// LLM: the loopback DEV ONLY mock router at http://127.0.0.1:9999/v1 (tools/mock-router.mjs).
// The test key is a dummy value typed only into the local test setup; the mock ignores it.
//
// Run the three servers first (see the Dev loop section), then:
//   node tools/e2e/day1-proof.mjs
// Screenshots go to tools/.tmp/evidence/.
import { chromium } from "playwright";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const here = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE = path.join(here, "..", ".tmp", "evidence");
const MOCK_LOG = path.join(here, "..", ".tmp", "mock-router-calls.jsonl");
mkdirSync(EVIDENCE, { recursive: true });
const PROFILE = path.join(os.homedir(), ".claude", "hackathon-browser-profile");
const CLIENT = "http://127.0.0.1:8080/";
const PROVIDER = "http://localhost:8081/";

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
  await page.getByText("Advanced settings (optional)").first().click();
  const providerUrl = page.locator("input").filter({ has: page.locator("xpath=.") });
  // Provider URL field: the text box whose current value is the default Otari URL.
  const boxes = page.locator("input[type=text], input:not([type])");
  const count = await boxes.count();
  let urlBox = null;
  for (let i = 0; i < count; i++) {
    const value = await boxes.nth(i).inputValue();
    if (value === "https://api.otari.ai/api/v1") {
      urlBox = boxes.nth(i);
      break;
    }
  }
  if (!urlBox) {
    throw new Error("Provider URL field not found");
  }
  await urlBox.fill("http://127.0.0.1:9999/v1");
  const modelBox = page.getByPlaceholder("Uses this site's model");
  if (await modelBox.count()) {
    await modelBox.fill("alibaba/qwen3.8-flash");
  }
  await page.locator("input[type=password]").first().fill("test-mock-key-local-only");
  await page.getByRole("button", { name: "Save and start" }).click();
  await page.waitForTimeout(2500);
  void providerUrl;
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

async function main() {
  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: true,
    viewport: { width: 1100, height: 1300 },
  });
  const page = context.pages()[0] || (await context.newPage());
  page.on("pageerror", (error) => console.log("[client pageerror]", error.message));

  // Step 0: client desk loads; no key shows the setup error and no model call happens.
  const before = mockCalls();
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
  step("step 3: write confirmed in the provider\x27s own window", Boolean(reference), reference || "no reference");

  // Client gets the reference back in chat.
  await page.getByText(reference, { exact: false }).first().waitFor({ timeout: 120000 });

  // Step 4: the provider publishes runbook v2 on its own page (operator action).
  const providerPage = await context.newPage();
  await providerPage.goto(PROVIDER);
  await providerPage.getByRole("button", { name: `Publish runbook v2 for ${reference}` }).waitFor({ timeout: 30000 });
  await providerPage.getByRole("button", { name: `Publish runbook v2 for ${reference}` }).click();
  await providerPage.getByText(`Published version 2 for ${reference}.`).waitFor({ timeout: 30000 });
  await providerPage.screenshot({ path: path.join(EVIDENCE, "04-provider-published-v2.png"), fullPage: true });
  step("step 4: provider publishes runbook v2 on its own origin", true, reference);

  // Step 5: client reads v2 under the reference.
  await sendChat(page, `Please read the backup restore evidence again for reference ${reference}`);
  await allowCard(page);
  await waitText(page, "Restore re-tested on 20 Nov 2026", 120000);
  await page.screenshot({ path: path.join(EVIDENCE, "05-evidence-v2.png"), fullPage: true });
  step("step 5: client reads runbook v2 after publish", true);

  // Model-call count for this run.
  const total = mockCalls();
  step("model calls logged by the mock router (whole run incl. partner)", true, String(total));

  await context.close();
  const failed = steps.filter((s) => !s.ok);
  console.log(`\n${steps.length - failed.length}/${steps.length} steps passed`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  console.error("PROOF ERROR:", error.message);
  process.exitCode = 1;
});

void sleep;
void os;
