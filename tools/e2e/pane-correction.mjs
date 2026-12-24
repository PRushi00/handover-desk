// Creates the correction request for the Claude-pane browser pass. The pane blocks popups opened
// from its own automated clicks, so the provider write window (step 4) is driven here, with
// Playwright's popup blocking ON (a real gesture: the chat's "Open" button is clicked). Prints only
// the reference. The request stays in the store for the pane to publish; demo:reset removes it.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openAssistant, serveLocal } from "./local.mjs";

const CLIENT = "https://handover-client-desk.vercel.app/";
const context = await chromium.launchPersistentContext(mkdtempSync(path.join(os.tmpdir(), "pane-corr-")), {
  headless: true,
  viewport: { width: 1280, height: 1000 },
  ignoreDefaultArgs: ["--disable-popup-blocking"],
  args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"],
});
await serveLocal(context);
const page = context.pages()[0] || (await context.newPage());
await page.addInitScript(() => localStorage.setItem("handover-desk:keyless", "on"));
await page.goto(CLIENT);
// Dev mock router with a test key (as day1-proof): the assistant must be "connected" for the consent cards.
await openAssistant(page);
await page.getByText("AI model settings", { exact: false }).first().click();
await page.getByText("Advanced settings", { exact: false }).first().click();
await page.locator("#ns-router").fill("http://127.0.0.1:9999/v1");
await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
await page.locator("#ns-key").fill("test-mock-key-local-only");
await page.getByRole("button", { name: "Save and start" }).click();
await page.waitForTimeout(2500);
await page.goto(`${CLIENT}#check/1`);
const act = (key) => page.locator(`[data-key="${key}"]`);
const allowCard = async () => {
  const allow = page.getByRole("button", { name: "Always allow", exact: true }).first();
  await allow.waitFor({ timeout: 90000 });
  await allow.click();
};
await act("read").click();
await allowCard();
await act("next").click({ timeout: 120000 });
await act("drill-1").click();
await allowCard();
await act("next").click({ timeout: 120000 });
await act("explain").click();
// The desk looks the passage up by itself once the new provider has explained the failure.
await page.locator("#step-3 .passage").first().waitFor({ timeout: 60000 });
await act("next").click({ timeout: 60000 });
await act("correction").click();
const openButton = page.getByRole("button", { name: /^Open Ridgeline/ });
await openButton.first().waitFor({ timeout: 120000 });
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openButton.first().click()]);
await popup.waitForLoadState("domcontentloaded");
await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
await popup.getByLabel("Your name").fill("Demo client service manager");
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(3000);
const reference = await page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem("handover-desk:v1") || "{}");
  return (state.providerResponses || []).filter((entry) => entry.reference).pop()?.reference ?? null;
});
console.log(JSON.stringify({ reference }));
await context.close();
