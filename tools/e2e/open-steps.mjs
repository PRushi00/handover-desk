// Every step of the check is open: jump ahead, decline halfway, press twice, leave halfway.
// Runs on the production origins; HD_LOCAL=1 serves the local pages there (see local.mjs).
// It never writes to a provider: a request that is not mocked here is stopped and fails the suite.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serveLocal } from "./local.mjs";

const CLIENT = "https://handover-client-desk.vercel.app/";
const results = [];
const check = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`); };
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"] });
const errors = [];
const live = [];
/** Requests and publishing never reach the live store: a test that needs an answer adds its own route after this one. */
const guard = (context) => context.route(/\/api\/(requests|publish)\b/, (route) => {
  if (route.request().method() !== "POST") return route.fallback();
  live.push(route.request().url());
  return route.abort();
});

/** A new visitor on one step, with the assistant ready. saved: a browser that already holds a case. */
async function visit(step, { width = 1440, height = 900, saved: storageState, key = "run-to" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, storageState });
  await serveLocal(context);
  await guard(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${CLIENT}#check/${step}`);
  await page.locator(`[data-key="${key}"]:not(:disabled)`).waitFor({ timeout: 60000 });
  return page;
}
/** Where a box is, and whether all of it can be seen. */
const inView = async (locator) => { const box = await locator.boundingBox(); const { height } = locator.page().viewportSize(); return { ok: Boolean(box) && box.y >= 0 && box.y + box.height <= height, at: box ? `${Math.round(box.y)}..${Math.round(box.y + box.height)} of ${height}` : "not shown" }; };
/** The small line above the step's title is whole and clear of the top bar, or fully out of sight (BUG-056). */
const lineCut = (page) => page.evaluate(() => {
  const { top, bottom } = document.querySelector(".stage .who").getBoundingClientRect();
  const bar = Math.max(0, document.querySelector(".bar").getBoundingClientRect().bottom);
  return top < bar && bottom > bar ? `${Math.round(top)}..${Math.round(bottom)} under a bar that ends at ${Math.round(bar)}` : "";
});
/** What is wrong with a step's rows of buttons: the main one is not first, or "Back" stands alone (BUG-057). */
const oddRows = (page) => page.locator(".stage .go").evaluate((go) => {
  const rows = [];
  for (const node of go.querySelectorAll("a, button, summary")) {
    if (node.closest(".proof-body")) continue;
    const box = node.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    let row = rows.find((other) => Math.abs(other.middle - middle) < 18);
    if (!row) rows.push(row = { middle, nodes: [] });
    row.nodes.push({ left: box.left, main: node.matches(".btn"), text: node.textContent });
  }
  rows.sort((a, b) => a.middle - b.middle);
  for (const row of rows) row.nodes.sort((a, b) => a.left - b.left);
  const odd = !rows[0].nodes[0].main || rows.some(({ nodes }) => nodes.length === 1 && nodes[0].text === "Back");
  return odd ? rows.map(({ nodes }) => nodes.map(({ text }) => text).join(", ")).join(" / ") : "";
});
/**
 * Where the page puts a step (BUG-062, BUG-064): the page top when the main button has 12 px under it there, else
 * the stage right under the top bar. at: "" when it is one of the two. seen: the whole main button is in the window.
 */
const placed = (page) => page.evaluate(() => {
  const [bar, stage, button] = [".bar", "#step-list", ".stage .go .btn"].map((name) => document.querySelector(name));
  const edge = getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0;
  const { top, bottom } = button.getBoundingClientRect();
  const start = stage.getBoundingClientRect().top;
  const ok = scrollY === 0 ? bottom + 12 <= innerHeight : Math.abs(start - edge) <= 1;
  return { at: ok ? "" : `stage at ${Math.round(start)}, bar ends at ${Math.round(edge)}`, seen: top >= edge && bottom <= innerHeight, button: `${Math.round(top)}..${Math.round(bottom)} of ${innerHeight}` };
});
const answer = async (page, name) => { const button = page.locator(".ns-consent-actions").getByRole("button", { name, exact: true }).first(); await button.waitFor({ timeout: 60000 }); await button.click(); };
const saved = (page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("handover-desk:v1")); return { read: Object.keys(s.fetched).length, drills: Object.keys(s.drills ?? {}), exceptions: s.exceptions.length, receipt: Boolean(s.receipt), sent: s.providerResponses.filter((e) => e.reference).length }; });
const hash = (page) => page.evaluate(() => location.hash);

// 0. The layout of all six steps on an empty case. No request leaves the page here.
{
  const low = [];
  for (const [width, height] of [[1440, 900], [1366, 768]]) {
    const page = await visit(1, { width, height, key: "read" });
    for (let step = 1; step <= 6; step += 1) {
      await page.evaluate((n) => { location.hash = `#check/${n}`; }, step);
      const bottom = await page.locator(`#step-${step} .go .btn`).evaluate((node) => Math.round(node.getBoundingClientRect().bottom + scrollY));
      if (bottom > height) low.push(`step ${step} at ${width}x${height}: ${bottom}`);
    }
    await page.context().close();
  }
  check("the main button of every step is in the first view on a laptop", low.length === 0, low.join(" | "));
  const cut = [];
  const odd = [];
  for (const [width, height] of [[1366, 768], [1440, 900], [1536, 864], [1600, 900], [1920, 1080], [1024, 768], [768, 1024], [390, 844]]) {
    const page = await visit(1, { width, height, key: "read" });
    for (let step = 1; step <= 6; step += 1) {
      // The visitor scrolled the line half under the bar, then goes to the next step.
      await page.evaluate((n) => {
        const { top } = document.querySelector(".stage .who").getBoundingClientRect();
        const bar = document.querySelector(".bar");
        scrollBy({ top: top - (getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0) + 10, behavior: "instant" });
        location.hash = `#check/${n}`;
      }, step % 6 + 1);
      await page.locator(`#step-${step % 6 + 1}`).waitFor();
      const found = await lineCut(page);
      if (found) cut.push(`step ${step % 6 + 1} at ${width}x${height}: ${found}`);
      const rows = await oddRows(page);
      if (rows) odd.push(`step ${step % 6 + 1} at ${width}: ${rows}`);
    }
    await page.context().close();
  }
  check("after a step change the top bar cuts no line above the title (BUG-056)", cut.length === 0, cut.join(" | "));
  check("the main button is first and Back never stands alone, at every size (BUG-057)", odd.length === 0, odd.join(" | "));
}
// The whole story to the signing window on answers recorded from the real providers (story-answers.json): nothing is sent.
{
  const answers = JSON.parse(readFileSync(new URL("./story-answers.json", import.meta.url)));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  const [hidden, between, windows] = [[], [], []];
  let afterSending = null;
  // Long results that cannot fit under the title in a window this low: there the title comes first.
  const tooLong = { "1366x650": ["3 done"], "1280x632": ["3 done"], "390x664": ["3 done", "4 done"], "390x844": ["3 done"] };
  await Promise.all([[1366, 650], [1280, 632], [1440, 900], [1600, 900], [768, 1024], [390, 844], [390, 664]].map(async ([width, height]) => {
    const size = `${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height } });
    await serveLocal(context);
    await guard(context);
    const turn = {};
    await context.route((url) => url.pathname.startsWith("/api/"), (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const key = `${route.request().method()} ${url.pathname}${url.search}`;
      const list = answers[key];
      if (!list) return route.fallback();
      turn[key] = (turn[key] ?? -1) + 1;
      return route.fulfill({ headers, json: list[Math.min(turn[key], list.length - 1)] });
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const act = (key) => page.locator(`[data-key="${key}"]:enabled, a[data-key="${key}"]`).first();
    const title = (text) => page.locator(".stage h2").filter({ hasText: text }).waitFor({ timeout: 60000 });
    const look = async (name) => {
      await page.waitForTimeout(400);
      const { at, seen, button } = await placed(page);
      if (at) between.push(`${name} at ${size}: ${at}`);
      if (!seen && !tooLong[size]?.includes(name)) hidden.push(`${name} at ${size}: ${button}`);
    };
    const work = async (key, name, text) => {
      await act(key).click();
      await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 });
      if (width > 1100) await look(`${name} with the question`);
      await answer(page, "Allow");
      await title(text);
      await look(`${name} done`);
    };
    const next = async (name, text) => { await act("next").click(); await title(text); await look(name); };
    const dialog = async (key, name) => {
      await act(key).focus();
      await page.keyboard.press("Enter");
      await page.locator("#confirm-dialog[open]").waitFor();
      // Signing: the list starts closed behind its summary, with all six fingerprints in it; the keyboard opens it.
      if (name === "approve") {
        const fold = await page.evaluate(() => [document.querySelector("#dialog-fold").open, document.activeElement.id, (document.querySelector("#dialog-args").textContent.match(/[0-9a-f]{64}/g) ?? []).length, document.querySelector("#dialog-summary").checkVisibility()]);
        if (String(fold) !== "false,dialog-confirm,6,true") windows.push(`signing window at ${size}: fold open, focus, fingerprints, summary = ${fold}`);
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Enter");
        if (!(await page.locator("#dialog-fold").evaluate((node) => node.open))) windows.push(`the keyboard does not open the versions at ${size}`);
        await page.locator("#dialog-confirm").focus();
      }
      const wrong = await page.evaluate(() => {
        const box = document.querySelector("#confirm-dialog").getBoundingClientRect();
        const inside = (selector) => { const part = document.querySelector(selector).getBoundingClientRect(); return part.top >= box.top + 4 && part.bottom <= box.bottom - 4; };
        const list = document.querySelector("#dialog-args");
        return [box.top < 0 || box.bottom > innerHeight ? "taller than the page" : "", inside("#dialog-title") ? "" : "title cut", inside("#dialog-confirm") && inside("#confirm-dialog .link") ? "" : "button cut",
          document.activeElement.matches("#dialog-reason, #dialog-confirm") ? "" : "focus moved", list.scrollWidth > list.clientWidth ? "hashes cut" : ""].filter(Boolean).join(", ");
      });
      if (wrong) windows.push(`${name} at ${size}: ${wrong}`);
    };
    try {
      await page.goto(CLIENT);
      await page.locator("#start").click();
      await act("read").waitFor({ timeout: 60000 });
      await look("1 from Start the check");
      await work("read", "1", "Six documents");
      await next("2", "Does the plan");
      await work("drill-1", "2", "It failed");
      const tab = await page.locator('[data-key="rail-2"] em').innerText();
      if (tab !== "1 missing") hidden.push(`tab 2 after a failed test at ${size} says ${tab}`);
      await next("3", "Why is 103");
      await work("explain", "3", "Found the");
      await next("4", "Ask for a fix");
      await act("correction").click();
      const [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: /^Open Ridgeline/ }).last().click()]);
      await popup.getByLabel("Your name").fill("Demo client service manager");
      await popup.getByRole("button", { name: "Send the request to the provider" }).click();
      await title("Now answer as");
      await look("4 sent");
      // Ridgeline's "Back to Handover Desk" is a link to "#back".
      await page.goto("about:blank");
      await page.goto(`${CLIENT}#back`);
      await act("published").waitFor({ timeout: 60000 });
      await look("4 on the way back");
      if (size === "1366x650") afterSending = await context.storageState();
      await work("published", "4", "Version two is out");
      await next("5", "Same test");
      await work("drill-2", "5", "All three");
      await next("6", "Check before");
      await work("check", "6", "One is refused");
      await dialog("exception-incident-register", "exception");
      await page.locator("#dialog-reason").fill("Owner named by email, accepted for this demo.");
      await page.locator("#dialog-confirm").click();
      await title("Ready to sign");
      await look("6 ready to sign");
      await dialog("approve", "approve");
      // Every hash can be read to its end by keyboard.
      await page.locator("#dialog-args").focus();
      await page.keyboard.press("End");
      await page.waitForTimeout(300);
      if (await page.locator("#dialog-args").evaluate((list) => list !== document.activeElement || list.scrollHeight - list.clientHeight - list.scrollTop > 1)) windows.push(`the list does not scroll by keyboard at ${size}`);
    } catch (error) {
      hidden.push(`${size} stopped: ${error.message.slice(0, 200)}`);
    }
    await context.close();
  }));
  // "Always allow": each return to the tab looks for version two by itself. The page moves only when it is there.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 650 }, storageState: afterSending });
    await serveLocal(context);
    await guard(context);
    const [before] = answers["GET /api/evidence"];
    const [after] = Object.entries(answers).find(([key]) => key.startsWith("GET /api/evidence?reference="))[1];
    let published = false;
    let reads = 0;
    await context.route("**/api/evidence?reference=*", (route) => { reads += 1; return route.fulfill({ headers, json: published ? after : before }); });
    const page = await context.newPage();
    await page.goto(`${CLIENT}#check/4`);
    const [provider] = await Promise.all([context.waitForEvent("page"), page.locator('[data-key="provider-link"]').click()]);
    await provider.close();
    await page.locator('[data-key="published"]:enabled').click({ timeout: 60000 });
    await answer(page, "Always allow");
    await page.locator("#step-4 .message.error").waitFor({ timeout: 30000 });
    const back = async () => { const had = reads; await page.evaluate(() => dispatchEvent(new Event("focus"))); while (reads === had) await page.waitForTimeout(50); await page.waitForTimeout(500); };
    await back();
    await page.evaluate(() => { document.querySelector("#step-list").scrollIntoView({ behavior: "instant" }); scrollBy({ top: -30, behavior: "instant" }); });
    const y = await page.evaluate(() => scrollY);
    await back();
    const still = await page.evaluate(() => scrollY);
    if (still !== y) between.push(`looking for version two moved a visitor who scrolled: ${y} to ${still}`);
    published = true;
    await back();
    await page.locator(".stage h2").filter({ hasText: "Version two is out" }).waitFor({ timeout: 10000 });
    const { at, seen, button } = await placed(page);
    if (at) between.push(`version two read by itself: ${at}`);
    if (!seen) hidden.push(`version two read by itself: ${button}`);
    await context.close();
  }
  check("each step opens with its main button in view: from Start, after a result, on the way back (BUG-062)", hidden.length === 0, hidden.join(" | "));
  check("a step stands at the page top or right under the bar, so a tab is never half visible (BUG-064)", between.length === 0, between.join(" | "));
  check("the approve and exception windows open whole, and their list scrolls inside (BUG-063)", windows.length === 0, windows.join(" | "));
}
// BUG-058 and BUG-061: the top bar's button is the home button again. On the check the step has its own, so there it
// takes no place: the menu ends on the right margin and stays still. The bar is as tall with every label, also beside
// a real scrollbar, which takes 15 px that a headless browser hides.
{
  const wrong = [];
  for (const [width, panel] of [[390], [768], [901], [1024], [1101], [1366], [1440], [1920], [1101, true], [1366, true], [1440, true], [1611, true], [1920, true]]) {
    const page = await visit(1, { width, key: "read" });
    await page.addStyleTag({ content: "html { padding-right: 15px; }" });
    if (panel) await page.locator("#ask").click();
    const bar = (view, label) => page.evaluate(async ([to, text]) => {
      location.hash = to;
      await new Promise((done) => setTimeout(done, 100));
      const [bar, button, home] = [document.querySelector(".bar"), document.querySelector(".bar .btn"), document.querySelector("#start")];
      const same = button.textContent === home.textContent && button.href === home.href;
      const own = button.textContent;
      if (text) button.textContent = text;
      const margin = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
      const last = [...bar.querySelectorAll(".ask, .btn")].filter((node) => node.checkVisibility()).at(-1);
      const at = { shown: button.checkVisibility({ visibilityProperty: true }), same, menu: Math.round(document.querySelector(".bar nav").getBoundingClientRect().left), left: Math.round(margin - last.getBoundingClientRect().right), high: bar.offsetHeight };
      button.textContent = own;
      return at;
    }, [view, label]);
    const steps = [];
    for (let step = 1; step <= 6; step += 1) steps.push(await bar(`#check/${step}`));
    const others = [await bar("#home"), await bar("#receipt"), await bar("#how"), await bar("#how", "Continue the check"), await bar("#how", "See the check")];
    const all = [...steps, ...others];
    if (steps.some((at) => at.shown || at.menu !== steps[0].menu) || others.some((at) => at.shown !== width > 900) || all.some((at) => !at.same || at.left !== 0 || at.high !== steps[0].high)) wrong.push(`${width}${panel ? " with the panel" : ""}: ${JSON.stringify([steps[0], ...others])}`);
    await page.context().close();
  }
  check("no Start button in the top bar on the check, the bar ends on the right margin on every page and keeps its height (BUG-058, BUG-061)", wrong.length === 0, wrong.join(" | "));
}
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
  const sent = page.locator("#step-4 .message.error");
  check("closing that prompt says nothing was sent, in plain words", (await sent.innerText()) === "The window was closed. Nothing was sent.", await sent.innerText());
  // The provider takes the request, but the window is closed before its answer arrives. Mocked, so nothing is stored.
  let took = 0;
  await page.context().route("**/api/requests", async (route) => { if (route.request().method() !== "POST") return route.fallback(); took += 1; });
  await page.locator('[data-key="correction"]').click();
  const [popup] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: /^Open Ridgeline/ }).last().click()]);
  await popup.getByLabel("Your name").fill("Demo client service manager");
  await popup.getByRole("button", { name: "Send the request to the provider" }).click();
  while (!took) await page.waitForTimeout(100);
  await popup.close();
  await sent.filter({ hasText: "can’t tell" }).waitFor({ timeout: 10000 }).catch(() => {});
  check("a window closed after Send: the desk can't tell, and links to the provider's page (BUG-034)", /can’t tell whether your request arrived/.test(await sent.innerText()) && !/Nothing was sent/.test(await sent.innerText()) && /\/#requests$/.test(await sent.locator("a").getAttribute("href")), await sent.innerText());
  // Ask again: this time the (mocked) answer arrives. Then by keyboard to the provider's page and back.
  await page.context().route("**/api/requests", (route) => (route.request().method() === "POST" ? route.fulfill({ json: { ok: true, reference: "REQ-ABCDEF" } }) : route.fallback()));
  await page.locator('[data-key="correction"]').click();
  const [again] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: /^Open Ridgeline/ }).last().click()]);
  await again.getByLabel("Your name").fill("Demo client service manager");
  await again.getByRole("button", { name: "Send the request to the provider" }).click();
  await page.locator('[data-key="provider-link"]').focus();
  const [provider] = await Promise.all([page.context().waitForEvent("page"), page.keyboard.press("Enter")]);
  await provider.close();
  await page.bringToFront();
  await page.locator('[data-key="published"].btn').waitFor({ timeout: 5000 });
  await page.keyboard.press("Tab");
  const reached = await page.evaluate(() => document.activeElement.dataset.key);
  check("back from the provider's page, one Tab reaches \"Read version two\" (BUG-048)", reached === "published", reached);
  const odd = [];
  for (const width of [390, 768, 1024, 1366, 1536, 1600, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await oddRows(page);
    if (rows) odd.push(`${width}: ${rows}`);
  }
  check("with four controls in step 4 the main button is first and Back never stands alone (BUG-057)", odd.length === 0, odd.join(" | "));

  // BUG-051: Ridgeline does not hold REQ-ABCDEF (the send above was mocked). Every step to ask again, and what must not be lost.
  const shownReference = () => page.locator("#step-4 .ref b").innerText();
  const askAgain = page.locator('[data-key="again"]');
  await page.locator('[data-key="published"]').click();
  await answer(page, "Allow");
  await sent.waitFor({ timeout: 30000 });
  const offered = await askAgain.count() === 1 && await askAgain.evaluate((node) => node.className === "link");
  check("with a request recorded and no version two, step 4 quietly offers a new request (BUG-051)", offered && /send a new request/i.test(await sent.innerText()), await sent.innerText());
  if (offered) {
    let posts = 0;
    await page.context().route("**/api/requests", (route) => { if (route.request().method() !== "POST") return route.fallback(); posts += 1; return route.fulfill({ json: { ok: true, reference: "REQ-FEDCBA" } }); });
    await askAgain.click();
    await answer(page, "Decline");
    await askAgain.and(page.locator(":enabled")).waitFor({ timeout: 10000 });
    const declined = await sent.innerText();
    await askAgain.click();
    await answer(page, "Allow"); // was the first request answered? This read says no.
    await page.locator(".ns-consent-actions").getByRole("button", { name: "Cancel" }).click({ timeout: 60000 });
    await askAgain.and(page.locator(":enabled")).waitFor({ timeout: 10000 });
    check("asking again: a decline or a cancel sends nothing and keeps the reference (BUG-051)", /Nothing was sent/.test(declined) && /Nothing was sent/.test(await sent.innerText()) && await shownReference() === "REQABCDEF" && posts === 0, declined);
    await askAgain.click();
    await answer(page, "Allow");
    const [third] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: /^Open Ridgeline/ }).last().click()]);
    await third.getByLabel("Your name").fill("Demo client service manager");
    await third.getByRole("button", { name: "Send the request to the provider" }).click();
    await page.locator("#step-4 .ref b").filter({ hasText: "REQFEDCBA" }).waitFor({ timeout: 10000 }).catch(() => {});
    const link = page.locator('[data-key="provider-link"].btn');
    check("asking again: the fresh reference takes over and goes to the provider's page (BUG-051)", await shownReference() === "REQFEDCBA" && posts === 1 && /request=REQ-FEDCBA$/.test(await link.getAttribute("href", { timeout: 5000 }).catch(() => "")), await shownReference());
    // Ridgeline's own page says it has no such request: its button brings the visitor back to a desk that says so.
    const ridge = await page.context().newPage();
    await ridge.goto("https://handover-outgoing-provider.vercel.app/?request=REQ-FEDCBA");
    await ridge.locator("#task-action a").click({ timeout: 30000 });
    await ridge.locator('[data-key="again"]:enabled').waitFor({ timeout: 60000 });
    check("sent back by Ridgeline's page: the desk says the request is gone, and Send a new request is the main button (BUG-051)", await ridge.locator('#step-4 .go .btn[data-key="again"]').count() === 1 && /no request REQFEDCBA/.test(await ridge.locator("#step-4").innerText()) && await hash(ridge) === "#check/4", await ridge.locator("#step-4 h2").innerText());
    await ridge.close();
    // Version two was published for the reference after all: asking again takes it, and sends nothing.
    await page.context().route("**/api/evidence?reference=REQ-FEDCBA", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const plan = body.items.find((item) => item.code === "R-07");
      Object.assign(plan, { version: 2, reference: "REQ-FEDCBA" });
      return route.fulfill({ response, json: { ...body, reference: "REQ-FEDCBA" } });
    });
    await askAgain.click();
    await answer(page, "Allow");
    await page.locator("#step-4 h2").filter({ hasText: "Version two is out." }).waitFor({ timeout: 30000 }).catch(() => {});
    check("asking again when it was published after all: version two is read, nothing is sent (BUG-051)", /Version two is out/.test(await page.locator("#step-4 h2").innerText()) && posts === 1, `${posts} sent`);
  }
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
  // BUG-059: on a tablet the visitor opens the full-screen panel while the test runs, and closes it after the result.
  await page.setViewportSize({ width: 1024, height: 768 });
  let answered = null;
  await page.context().route("**/api/drill", (route) => { answered = () => route.fallback(); });
  await page.locator('[data-key="drill-1"]').click();
  await answer(page, "Allow");
  while (!answered) await page.waitForTimeout(50);
  await page.evaluate(() => {
    const node = document.querySelector("#message");
    window.__said = [];
    new MutationObserver(() => window.__said.push(`${node.closest("[inert]") ? "closed off" : "open"}: ${node.textContent}`)).observe(node, { childList: true, characterData: true, subtree: true });
  });
  await page.locator("#ask").click();
  await answered();
  await page.locator('#step-2 [data-key="next"]').waitFor({ state: "attached", timeout: 60000 });
  await page.locator("#assistant-close").click();
  await page.waitForTimeout(600);
  const heard = await page.evaluate(() => window.__said);
  check("a result that arrives behind the full-screen panel is announced when it closes (BUG-059)", heard.join() === "open: Running the test: the test failed.", heard.join(" | "));
  await page.context().unroute("**/api/drill");
  await page.setViewportSize({ width: 1440, height: 900 });
  const tested = await page.context().storageState();
  await page.context().close();
  // BUG-052: on the way through the story, what the desk says after a press can be seen without a scroll.
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
    const story = await visit(2, { width, height, saved: tested, key: "next" });
    await story.locator('[data-key="next"]').click();
    await story.locator('[data-key="explain"]').click();
    await answer(story, "Decline");
    const said = story.locator("#step-3 .message.error");
    await said.waitFor({ timeout: 10000 });
    const declined = await inView(said);
    // The same again: the line is in view already, so nothing moves.
    const y = await story.evaluate(() => scrollY);
    await story.locator('[data-key="passage"]').click();
    await answer(story, "Decline");
    await said.waitFor({ timeout: 10000 });
    const still = await story.evaluate(() => scrollY) === y;
    const cut = [await lineCut(story)];
    // The work itself, held open for a moment, then failing.
    let fail = null;
    await story.context().route("**/api/evidence/search*", (route) => { fail = () => route.abort(); });
    await story.locator('[data-key="passage"]').click();
    await answer(story, "Allow");
    while (!fail) await story.waitForTimeout(50);
    const working = await inView(story.locator("#step-3 .message.busy"));
    cut.push(await lineCut(story));
    await fail();
    await said.filter({ hasText: "failed" }).waitFor({ timeout: 10000 });
    const failed = await inView(said);
    cut.push(await lineCut(story));
    check(`at ${width} a decline, the work and an error are said in view, and the page keeps still when they are (BUG-052)`, declined.ok && working.ok && failed.ok && still, `declined ${declined.at}, working ${working.at}, failed ${failed.at}, still ${still}`);
    check(`at ${width} the top bar cuts no line above the title on the way (BUG-056)`, !cut.some(Boolean), cut.filter(Boolean).join(" | "));
    await story.context().close();
  }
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
// BUG-053: while the panel fills the screen, Tab never lands on the page hidden behind it.
{
  const behind = (page) => page.evaluate(() => Boolean(document.activeElement.closest(".skip-link, body > nav, header, main, footer")));
  const lost = [];
  for (const width of [390, 768, 1024]) {
    const page = await visit(1, { width, key: "read" });
    await page.locator('[data-key="read"]').focus();
    await page.keyboard.press("Enter");
    await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 });
    for (let press = 0; press < 8; press += 1) { await page.keyboard.press("Tab"); if (await behind(page)) { lost.push(`card at ${width}`); break; } }
    if (width === 768) {
      // Beside the page (from 1101 px) nothing is closed off, and small again it is.
      const closedOff = () => page.locator("main").evaluate((main) => main.inert);
      const seen = [];
      for (const to of [1101, 768]) { await page.setViewportSize({ width: to, height: 900 }); await page.waitForTimeout(200); seen.push(await closedOff()); }
      check("the page behind is closed off only while the panel covers it (BUG-053)", seen.join() === "false,true", seen.join());
    }
    await answer(page, "Decline");
    await page.locator("#step-1 .message.error").waitFor({ timeout: 10000 });
    const back = await page.evaluate(() => document.activeElement.dataset.key ?? document.activeElement.tagName);
    if (back !== "heading-1" && back !== "read") lost.push(`focus after the answer at ${width}: ${back}`);
    if (await page.locator("main").evaluate((main) => main.inert)) lost.push(`page still closed off at ${width}`);
    await page.context().close();
  }
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  await serveLocal(context);
  await guard(context);
  for (const site of ["client-desk", "outgoing-provider", "incoming-provider"]) {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`https://handover-${site}.vercel.app/`);
    await page.locator("#ns-input").waitFor({ state: "attached", timeout: 60000 });
    await page.locator("#ask").click();
    for (let press = 0; press < 30; press += 1) { await page.keyboard.press("Tab"); if (await behind(page)) { lost.push(`the open panel on ${site}`); break; } }
    await page.keyboard.press("Escape");
    if (await page.evaluate(() => document.activeElement.id) !== "ask") lost.push(`focus after closing on ${site}`);
    await page.close();
  }
  await context.close();
  check("Tab stays out of the page behind a full-screen panel, on all three sites, and focus comes back (BUG-053)", lost.length === 0, lost.join(" | "));
}
// "Use your own documents": a window that says this is a demo. It picks, reads and sends nothing.
{
  // Where the main button stood before the link came (top..bottom).
  const BUTTON = { "1366x650": "481..537", "1440x900": "753..809", "390x844": "694..750" };
  const AXE = process.env.AXE_JS && readFileSync(process.env.AXE_JS, "utf8"); // axe-core is not a dependency here
  const [moved, cut, wrong, sent, violations] = [[], [], [], [], []];
  for (const [width, height] of [[390, 664], [390, 844], [1280, 632], [1366, 650], [1440, 900]]) {
    const size = `${width}x${height}`;
    const page = await visit(1, { width, height, key: "read" });
    await page.waitForLoadState("networkidle");
    page.on("request", (request) => { if (!/\.woff2$/.test(request.url())) sent.push(`${request.method()} ${request.url()}`); });
    const main = await page.locator('[data-key="read"]').boundingBox();
    const at = `${Math.round(main.y)}..${Math.round(main.y + main.height)}`;
    if (BUTTON[size] && at !== BUTTON[size]) moved.push(`${size}: ${at}, was ${BUTTON[size]}`);
    const link = page.locator('[data-key="own-docs"]');
    const covered = () => link.evaluate((node) => { const box = node.getBoundingClientRect(); const x = box.left + box.width / 2; return [box.top + 4, box.bottom - 4].some((y) => y < innerHeight && document.elementFromPoint(x, y) !== node); });
    if (await covered()) cut.push(`something covers the link at ${size}`);
    const open = page.locator("#demo-dialog[open]");
    const shut = async (how, from) => {
      await open.waitFor({ state: "detached" });
      // "close" comes a moment after the window is gone.
      await page.waitForFunction((key) => document.activeElement.dataset.key === key, from, { timeout: 3000 }).catch(() => wrong.push(`${how} at ${size}: focus not on ${from}`));
    };
    if (!(await inView(link)).ok) cut.push(`the link at ${size}: ${(await inView(link)).at}`);
    // Mouse.
    await link.click();
    await open.waitFor();
    for (const part of ["#demo-title", "#demo-dialog .btn", "#demo-dialog .link"]) {
      const whole = await page.locator(part).evaluate((node) => { const box = node.getBoundingClientRect(); const frame = node.closest("dialog").getBoundingClientRect(); return box.top >= frame.top && box.bottom <= frame.bottom && frame.top >= 0 && frame.bottom <= innerHeight; });
      if (!whole) cut.push(`${part} at ${size}`);
    }
    if (AXE) {
      await page.addScriptTag({ content: AXE });
      violations.push(...await page.evaluate(async () => (await globalThis.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes[0].target}`)));
    }
    await page.locator("#demo-dialog .btn").click();
    await shut("the main button", "own-docs");
    // Keyboard: Enter opens and closes, Escape closes, also after the page was drawn again behind the window.
    await page.keyboard.press("Enter");
    await open.waitFor();
    await page.keyboard.press("Enter");
    await shut("Enter", "own-docs");
    await page.keyboard.press("Enter");
    await open.waitFor();
    await page.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "handover-desk:keyless" })));
    await page.keyboard.press("Escape");
    await shut("Escape", "own-docs");
    // The other link goes to the form; a later Escape must not go there again.
    const toForm = async (from) => {
      await page.locator("#demo-dialog .link").click();
      const bank = page.locator('#create-form [name="bank"]');
      await bank.and(page.locator(":focus")).waitFor({ timeout: 5000 }).catch(() => wrong.push(`${from} at ${size}: the company field has no focus`));
      const box = await bank.boundingBox();
      const edge = await page.evaluate(() => Math.max(0, document.querySelector(".bar").getBoundingClientRect().bottom));
      if (!box || box.y < edge || box.y + box.height > height) wrong.push(`${from} at ${size}: the company field is not in view`);
      if (await hash(page) !== "#how") wrong.push(`${from} at ${size}: on ${await hash(page)}`);
    };
    await link.click();
    await toForm("from step 1");
    await page.goBack();
    await link.waitFor();
    await link.click();
    await page.keyboard.press("Escape");
    await shut("Escape after the form", "own-docs");
    if (await hash(page) !== "#check/1") wrong.push(`Escape at ${size} went to ${await hash(page)}`);
    // The answer on How it works.
    await page.evaluate(() => { location.hash = "#how"; });
    await page.getByText("Can I use it with my own providers today?").click();
    const faq = page.locator('[data-key="own-docs-faq"]');
    await faq.focus();
    await page.keyboard.press("Enter");
    await open.waitFor();
    await page.keyboard.press("Escape");
    await shut("Escape on How it works", "own-docs-faq");
    await faq.click();
    await toForm("from How it works");
    // What the window says about the form is true: the company's name and dates are taken.
    await page.locator('#create-form [name="bank"]').fill("Example Clinic");
    await page.locator("#create-form [data-date=month]").selectOption("12");
    await page.locator("#create-form [data-date=day]").selectOption("31");
    await page.locator('#create-form button[type="submit"]').click();
    await page.locator("#case-summary dd").filter({ hasText: "Example Clinic" }).waitFor({ state: "attached", timeout: 5000 }).catch(() => wrong.push(`${size}: the typed company is not on the case`));
    if (!/31 December/.test(await page.locator("#case-summary").textContent())) wrong.push(`${size}: the typed date is not on the case`);
    // A line said under the row never covers the link, and the link never covers it.
    await page.locator('[data-key="read"]:enabled').click();
    await answer(page, "Decline");
    if (width < 1101 && await page.locator("#assistant").isVisible()) await page.locator("#assistant-close").click();
    const said = page.locator("#step-1 .message.error");
    await said.waitFor({ timeout: 10000 });
    const [line, under] = [await said.boundingBox(), await link.boundingBox()];
    if (under.y < line.y + line.height && line.y < under.y + under.height && under.x < line.x + line.width && line.x < under.x + under.width) cut.push(`the line under the row covers the link at ${size}`);
    await page.context().close();
  }
  check("\"Use your own documents\" moves no main button", moved.length === 0, moved.join(" | "));
  check("the link is in view and the demo window opens whole", cut.length === 0, cut.join(" | "));
  check("the demo window closes by mouse, Enter and Escape, focus returns, and the company form works from both links", wrong.length === 0, wrong.join(" | "));
  check("the demo window and the form send no request", sent.length === 0, sent.slice(0, 3).join(" | "));
  if (AXE) check("axe finds nothing with the demo window open", violations.length === 0, violations.slice(0, 3).join(" | "));
  else console.log("SKIP axe with the demo window open: set AXE_JS to an axe.min.js");
}
// 4. travel.js (the travelling 103) is decoration: without it the desk still works (BUG-037).
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await serveLocal(context);
  await guard(context);
  await context.route("**/travel.js", (route) => route.abort());
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(CLIENT);
  await page.locator(".door").first().hover();
  await page.locator("#start").click();
  check("without travel.js the desk still opens the check (BUG-037)", await page.locator("#step-1 h2").waitFor({ timeout: 5000 }).then(() => true, () => false) && await page.locator("#lost").count() === 0);
  await context.close();
}
// The focus ring is the keyboard's: never after a click or a tap, always on the way of the Tab key, and round a whole fold-out.
{
  const wrong = [];
  // The outline of the focused element and, for a fold-out's title, of the fold-out.
  const rings = (page) => page.evaluate(() => [document.activeElement, document.activeElement.closest("details")].map((node) => node && getComputedStyle(node).outlineStyle !== "none"));
  for (const [width, hasTouch] of [[1440, false], [390, true]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch });
    await serveLocal(context);
    await guard(context);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    for (const [site, at] of [["client-desk", "#how"], ["outgoing-provider", ""], ["incoming-provider", ""]]) {
      await page.goto("about:blank");
      await page.goto(`https://handover-${site}.vercel.app/${at}`);
      await page.locator("#ns-input").waitFor({ state: "attached", timeout: 60000 });
      const title = page.locator("main details > summary:visible").first();
      await (hasTouch ? title.tap() : title.click());
      for (const key of ["Shift", "PrintScreen", "Meta+Shift+S", "Control+c"]) await page.keyboard.press(key);
      if ((await rings(page)).some(Boolean)) wrong.push(`${site} at ${width}: a ring after a press and a shortcut`);
      // A script moves the focus after a click.
      await page.evaluate(() => document.querySelector("#ask").focus());
      await page.keyboard.press("Shift");
      if ((await rings(page))[0]) wrong.push(`${site} at ${width}: a ring when a script moves focus after a click`);
      await page.keyboard.press("Tab");
      if (!(await rings(page))[0]) wrong.push(`${site} at ${width}: no ring after Tab`);
      // Back onto the fold-out's title by keyboard: the ring is the card's, and nothing of it is cut off.
      await title.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const [own, card] = await rings(page);
      if (own || !card) wrong.push(`${site} at ${width}: the ring is not round the fold-out (title ${own}, fold-out ${card})`);
      const out = await title.evaluate((node) => { const box = node.parentElement.getBoundingClientRect(); const room = Math.max(0, parseFloat(getComputedStyle(node.parentElement).outlineOffset) + 4); const words = node.getBoundingClientRect(); return box.left - room < 0 || box.right + room > document.documentElement.clientWidth || words.left < box.left || words.right > box.right; });
      if (out) wrong.push(`${site} at ${width}: the ring goes past the page`);
      // A click takes it away again.
      await (hasTouch ? title.tap() : title.click());
      if ((await rings(page)).some(Boolean)) wrong.push(`${site} at ${width}: the ring stays after a press`);
    }
    await context.close();
  }
  check("no ring after a press or a tap, also with a shortcut or a moved focus; a ring after Tab, round the whole fold-out", wrong.length === 0, wrong.join(" | "));
}
// "Ask our AI": three ready answers that need no key and send nothing, developer material folded away, a card alone.
{
  const [wrong, sent, violations] = [[], [], []];
  const AXE = process.env.AXE_JS && readFileSync(process.env.AXE_JS, "utf8");
  const scan = async (page, where) => {
    if (!AXE) return;
    await page.addScriptTag({ content: AXE });
    violations.push(...await page.evaluate(async (at) => (await globalThis.axe.run(document)).violations.map((v) => `${at} ${v.id}: ${v.nodes[0].target}`), where));
  };
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const site of ["client-desk", "outgoing-provider", "incoming-provider"]) {
      const at = `${site} at ${width}`;
      const context = await browser.newContext({ viewport: { width, height } });
      await serveLocal(context);
      await guard(context);
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`https://handover-${site}.vercel.app/`);
      await page.locator("#ns-input").waitFor({ state: "attached", timeout: 60000 });
      await page.waitForLoadState("networkidle");
      await page.locator("#ask").click();
      page.on("request", (request) => { if (!/\.woff2$/.test(request.url())) sent.push(`${at}: ${request.method()} ${request.url()}`); });
      const questions = page.locator(".ready summary");
      if (await questions.count() !== 3) wrong.push(`${at}: ${await questions.count()} ready questions`);
      for (let index = 0; index < 3; index += 1) {
        await questions.nth(index).click();
        const answer = page.locator(".ready details[open] .answer");
        if (await answer.count() !== 1 || !(await answer.innerText()).startsWith("Ready answer, no AI used") || !(await answer.locator("a").count())) wrong.push(`${at}: answer ${index + 1}`);
      }
      if (!(await page.locator("#ns-input").isVisible()) || !(await page.locator("#ns-key").isVisible())) wrong.push(`${at}: the message box or the key field is hidden`);
      const folded = await page.evaluate(() => ["#ns-devtoggle", ".ns-agents", "#ns-nodes", "#ns-rows", ".ns-action-status"].filter((name) => !document.querySelector(`#agent-app details.dev:not([open]) ${name}`)));
      if (folded.length) wrong.push(`${at}: not folded away: ${folded.join(" ")}`);
      await scan(page, at);
      await page.locator(".dev > summary").click();
      if (!(await page.locator("#ns-devtoggle").isVisible()) || !(await page.locator(".ns-agents").isVisible())) wrong.push(`${at}: the developer material does not open`);
      await scan(page, `${at} developers`);
      if (await page.locator(".chat").evaluate((chat) => chat.scrollWidth > chat.clientWidth)) wrong.push(`${at}: the panel scrolls sideways`);
      if (site === "client-desk") {
        page.removeAllListeners("request");
        await page.locator("#assistant-close").click();
        await page.goto(`${CLIENT}#check/1`);
        // A card that arrives in the open panel after "New chat" is the only thing in the chat: it still shows.
        if (width > 1100) {
          await page.locator("#ask").click();
          await page.locator("#ns-newchat").click();
        }
        await page.locator('[data-key="read"]:enabled').click({ timeout: 60000 });
        await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 });
        if (!(await page.locator(".ns-consent-actions").first().isVisible())) wrong.push(`${at}: the card after "New chat" is not seen`);
        if (width > 1100) { await answer(page, "Decline"); await page.locator("#assistant-close").click(); await page.locator('[data-key="read"]:enabled').click(); await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 }); }
        if (await page.locator(".ready, .ask-own, #assistant-status, .dev").evaluateAll((nodes) => nodes.some((node) => node.checkVisibility()))) wrong.push(`${at}: the card is not alone`);
        if ((await page.locator("#assistant-heading").innerText()) !== "One question first") wrong.push(`${at}: the card's title`);
        await page.waitForTimeout(1500); // record 103 is on its way to the step
        await scan(page, `${at} card`);
        await answer(page, "Decline");
      }
      await context.close();
    }
  }
  check("three ready answers on each site without a key, each marked as no AI, and they send no request", wrong.length === 0 && sent.length === 0, [...wrong, ...sent].slice(0, 4).join(" | "));
  if (AXE) check("axe finds nothing with the panel open: answers, developers, the card", violations.length === 0, violations.slice(0, 3).join(" | "));
  else console.log("SKIP axe with the panel open: set AXE_JS to an axe.min.js");
}
// Ridgeline asks on its own page before publishing, with no dialog handler here; only "Publish it" sends, once.
{
  const wrong = [];
  const asked = { reference: "REQ-ABCDEF", itemId: "backup-restore", note: "Evidence request from the incoming drill: Procedure for transaction-log replay after snapshot restore", createdOn: "2026-12-24", status: "open" };
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    await serveLocal(context);
    await guard(context);
    let posts = 0;
    await context.route("**/api/requests", (route) => route.fulfill({ json: { requests: [posts ? { ...asked, status: "published", publishedVersion: 2 } : asked] } }));
    await context.route("**/api/publish", (route) => { posts += 1; return route.fulfill({ json: { ok: true } }); });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("https://handover-outgoing-provider.vercel.app/?request=REQ-ABCDEF");
    const button = page.getByRole("button", { name: "Publish version two", exact: true });
    const dialog = page.locator("#publish-dialog[open]");
    const expect = async (ok, what) => { if (!ok) wrong.push(`${what} at ${width}`); };
    const notYet = async (how) => {
      await dialog.waitFor({ state: "detached" });
      await page.locator("#publish-status").filter({ hasText: "Not published yet. Press Publish version two when you are ready." }).waitFor({ timeout: 5000 }).catch(() => wrong.push(`${how}: no "Not published yet" at ${width}`));
      await expect(posts === 0, `${how} sent ${posts}`);
    };
    await button.click();
    await dialog.waitFor();
    await expect(/Publish version two\?.*can’t be undone.*REQABCDEF/s.test(await dialog.innerText()) && await page.evaluate(() => document.activeElement.id === "publish-yes"), "the question or its focus");
    await dialog.getByRole("button", { name: "Not now", exact: true }).click();
    await notYet("Not now");
    await expect(await button.evaluate((node) => node === document.activeElement), "focus not back on the button");
    await button.click();
    await page.keyboard.press("Escape");
    await notYet("Escape");
    await button.dblclick();
    await page.waitForTimeout(400);
    await expect(await dialog.count() === 1 && posts === 0, `a double click on the button answered the question (${posts} sent)`);
    await dialog.getByRole("button", { name: "Publish it", exact: true }).dblclick();
    await page.getByRole("heading", { name: "Version two is published." }).waitFor({ timeout: 30000 }).catch(() => wrong.push(`not published at ${width}`));
    await expect(posts === 1 && await dialog.count() === 0, `${posts} sent for one decision`);
    await context.close();
  }
  check("Ridgeline asks on its own page: Not now and Escape send nothing, Publish it sends exactly one", wrong.length === 0, wrong.join(" | "));
}
// "Start over" asks in the desk's own window: Cancel keeps the case, "Start over" clears it.
{
  const page = await visit(1, { key: "read" });
  await page.locator('[data-key="read"]').click();
  await answer(page, "Allow");
  await page.locator("#step-1 h2").filter({ hasText: "Six documents" }).waitFor({ timeout: 60000 });
  const dialog = page.locator("#confirm-dialog[open]");
  await page.locator("#reset").click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const kept = (await saved(page)).read;
  await page.locator("#reset").click();
  await dialog.getByRole("button", { name: "Start over", exact: true }).click();
  await page.locator("#step-1 h2").filter({ hasText: "Get the paperwork" }).waitFor({ timeout: 10000 }).catch(() => {});
  const left = (await saved(page)).read;
  check("Start over asks on the page: Cancel keeps the case, Start over clears it", kept === 6 && left === 0, `${kept} then ${left}`);
  await page.context().close();
}
// "Still working": only after four seconds of the desk's own work, never while the question is open.
{
  const page = await visit(1, { key: "read" });
  let answered = null;
  await page.context().route("**/api/evidence*", (route) => { answered ??= () => route.fallback(); });
  const line = page.locator(".message .slow");
  const top = () => page.locator(".stage .go .btn").evaluate((node) => Math.round(node.getBoundingClientRect().top + scrollY));
  await page.locator('[data-key="read"]').click();
  await page.locator(".ns-consent-actions").first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(4800);
  const asked = await line.isVisible();
  await answer(page, "Allow");
  while (!answered) await page.waitForTimeout(50);
  const [early, before] = [await line.isVisible(), await top()];
  await line.waitFor({ state: "visible", timeout: 8000 });
  const [after, said] = [await top(), await page.locator("#message").textContent()];
  await answered();
  await page.locator('#step-1 [data-key="next"]').waitFor({ timeout: 60000 });
  check("a slow answer brings a calm second line: not during the question, not at once, gone with the result, no button moves", !asked && !early && before === after && said === "Still working. The first contact can take up to half a minute." && await line.count() === 0, `${asked} ${early} ${before}/${after} ${said}`);
  await page.context().close();
}
check("nothing was sent to the live providers", live.length === 0, live.join(" | "));
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
await browser.close();
console.log(`Open steps: ${results.filter(Boolean).length}/${results.length} PASS`);
process.exitCode = results.every(Boolean) ? 0 : 1;
