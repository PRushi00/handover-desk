// Every step of the check is open: jump ahead, decline halfway, press twice, leave halfway.
// Runs on the production origins; HD_LOCAL=1 serves the local pages there (see local.mjs).
import { chromium } from "playwright";
import { serveLocal } from "./local.mjs";

const CLIENT = "https://handover-client-desk.vercel.app/";
const results = [];
const check = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`); };
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"] });
const errors = [];

/** A new visitor on one step, with the assistant ready. */
async function visit(step) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await serveLocal(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${CLIENT}#check/${step}`);
  await page.locator('[data-key="run-to"]:enabled').waitFor({ timeout: 60000 });
  return page;
}
const answer = async (page, name) => { const button = page.locator(".ns-consent-actions").getByRole("button", { name, exact: true }).first(); await button.waitFor({ timeout: 60000 }); await button.click(); };
const saved = (page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("handover-desk:v1")); return { read: Object.keys(s.fetched).length, drills: Object.keys(s.drills ?? {}), exceptions: s.exceptions.length, receipt: Boolean(s.receipt), sent: s.providerResponses.filter((e) => e.reference).length }; });
const hash = (page) => page.evaluate(() => location.hash);

// 1. From an empty case straight to step 6: three steps run, then it waits for a person at step 4.
{
  const page = await visit(6);
  check("step 6 is open on an empty case and says what it needs", /needs steps 1 to 5 first/.test(await page.locator("#step-6 .tip").innerText()) && !/pass\./.test(await page.locator("#step-6 h2").innerText()), await page.locator("#step-6 h2").innerText());
  await page.locator('[data-key="run-to"]').dblclick();
  await answer(page, "Allow"); // the documents
  await answer(page, "Allow"); // the test
  await answer(page, "Allow"); // the search
  await page.getByRole("button", { name: /^Open Ridgeline/ }).first().waitFor({ timeout: 60000 });
  const state = await saved(page);
  check("one press does steps 1 to 3 once each, then stops at step 4", await hash(page) === "#check/4" && state.read === 6 && state.drills.join() === "R-07@v1", JSON.stringify(state));
  check("nothing was sent, excepted or signed by itself", !state.sent && !state.exceptions && !state.receipt);
  await page.locator("#assistant-close").click();
  await page.locator('[data-key="correction"]:enabled').waitFor({ timeout: 30000 });
  check("closing the provider's window prompt leaves step 4 ready to try again", (await saved(page)).sent === 0);
  await page.context().close();
}
// 2. No on the second card: the first step is kept, the rest does not start.
{
  const page = await visit(3);
  await page.locator('[data-key="run-to"]').click();
  await answer(page, "Allow");
  await answer(page, "Decline");
  await page.locator("#step-2 .message.error").waitFor({ timeout: 30000 });
  const state = await saved(page);
  check("a decline stops on that step with a message", await hash(page) === "#check/2" && state.read === 6 && state.drills.length === 0, await page.locator("#step-2 .message.error").innerText());
  check("the declined step can be tried again", await page.locator('[data-key="drill-1"]').isEnabled());
  await page.context().close();
}
// 3. Leaving halfway: what ran is kept, nothing more starts.
{
  const page = await visit(3);
  await page.locator('[data-key="run-to"]').click();
  await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 });
  await page.evaluate(() => { location.hash = "#how"; });
  await answer(page, "Allow");
  await page.waitForTimeout(4000);
  const state = await saved(page);
  check("after leaving, no further step starts", await hash(page) === "#how" && state.read === 6 && state.drills.length === 0 && await page.locator(".ns-consent-actions").count() === 0, JSON.stringify(state));
  await page.context().close();
}
// 4. travel.js (the travelling 103) is decoration: without it the desk still works (BUG-037).
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await serveLocal(context);
  await context.route("**/travel.js", (route) => route.abort());
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(CLIENT);
  await page.locator(".door").first().hover();
  await page.locator("#start").click();
  check("without travel.js the desk still opens the check (BUG-037)", await page.locator("#step-1 h2").waitFor({ timeout: 5000 }).then(() => true, () => false) && await page.locator("#lost").count() === 0);
  await context.close();
}
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
await browser.close();
console.log(`Open steps: ${results.filter(Boolean).length}/${results.length} PASS`);
process.exitCode = results.every(Boolean) ? 0 : 1;
