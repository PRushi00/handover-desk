// Records the screen footage for the video, keyless, popup blocking ON. It does not try to match the
// voice: it walks the check once and notes the time of every press and result (marks.json).
// demo/fit-voice.mjs cuts from mark to mark on the spoken words (demo/shot-list.md).
//
//   node demo/record.mjs            DRY RUN: offline (demo/local-api.mjs), nothing reaches the live API,
//                                   output in tools/.tmp/video2/raw/. Checks every selector.
//   node demo/record.mjs --live     the real recording, after the deploy. Resets the public demo state,
//                                   sends one request and publishes version two; output in demo/out/raw2/.
//
// Base URLs: HD_CLIENT, HD_OUTGOING, HD_INCOMING (default: the public sites). HD_RAW: output folder.
// Selectors are data-key, ids and structure, so changed wording does not break them.
// Never types credentials. No AI key is used.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";

const LIVE = process.argv.includes("--live");
const ROOT = process.cwd();
const slash = (u) => u.replace(/\/?$/, "/");
const CLIENT = slash(process.env.HD_CLIENT ?? "https://handover-client-desk.vercel.app/");
const PROVIDER = slash(process.env.HD_OUTGOING ?? "https://handover-outgoing-provider.vercel.app/");
const INCOMING = slash(process.env.HD_INCOMING ?? "https://handover-incoming-provider.vercel.app/");
const RAW = path.resolve(ROOT, process.env.HD_RAW ?? (LIVE ? "demo/out/raw2" : "tools/.tmp/video2/raw"));
const VID = path.join(RAW, "video");
// 1536x749 is the picture above the caption band (1920x936) divided by 1.25.
const SIZE = { width: 1536, height: 749 };
rmSync(RAW, { recursive: true, force: true });
mkdirSync(VID, { recursive: true });

const T0 = Date.now();
const now = () => +((Date.now() - T0) / 1000).toFixed(2);
const hold = (s) => new Promise((r) => setTimeout(r, s * 1000));
const marks = {};
const pageStarts = {};
const pageColours = {};
const sizes = {};
const videos = {};
const pageErrors = [];

if (LIVE) {
  // A clean start (no requests, version one only). The reset script checks the public state itself.
  const reset = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/demo-reset.mjs"], { cwd: ROOT, encoding: "utf8" });
  console.log(reset.stdout.split("\n").filter((l) => /PASS|FAIL|Reset done|Requests/.test(l)).join("\n"));
  if (reset.status !== 0) throw new Error("Demo reset failed; not recording.");
}

const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--disable-popup-blocking"] });
const context = await browser.newContext({ viewport: SIZE, acceptDownloads: true, recordVideo: { dir: VID, size: SIZE } });
if (!LIVE) await (await import("./local-api.mjs")).offline(context);
// Keyless mode on the client desk only (the flag the page reads); no key, no router.
await context.addInitScript((host) => { if (location.host === host) localStorage.setItem("handover-desk:keyless", "on"); }, new URL(CLIENT).host);
// A drawn pointer with a ring on press: recordings have no cursor of their own.
await context.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.style.cssText = "position:fixed;left:-99px;top:-99px;width:26px;height:26px;margin:-13px;border-radius:50%;background:#14130f99;border:3px solid #fff;pointer-events:none;z-index:2147483647;transition:transform .12s,box-shadow .2s";
    const show = () => dot.isConnected || document.documentElement.append(dot);
    addEventListener("mousemove", (e) => { show(); dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; }, true);
    // A modal dialog sits above everything else, so the pointer moves into it.
    addEventListener("mouseover", (e) => (e.target.closest?.("dialog[open]") ?? document.documentElement).append(dot), true);
    addEventListener("mousedown", () => { dot.style.transform = "scale(.7)"; dot.style.boxShadow = "0 0 0 16px #d3230f66"; }, true);
    addEventListener("mouseup", () => setTimeout(() => { dot.style.transform = ""; dot.style.boxShadow = ""; }, 350), true);
  });
});

const watch = (name, page) => {
  videos[name] = page;
  pageStarts[name] = now();
  page.on("pageerror", (e) => pageErrors.push(`${name}: ${e.message}`));
  return page;
};
const mark = (name, page = "client") => { marks[name] = { page, t: +(now() - pageStarts[page]).toFixed(2) }; console.log(`[${now()}s] ${name}`); };
const smooth = async (locator, gap = 90) => {
  await locator.first().evaluate((node, gap) => scrollTo({ top: node.getBoundingClientRect().top + scrollY - gap, behavior: "smooth" }), gap);
  await hold(0.9);
};
/** Scroll the target into view if needed, move the pointer there, then press: mark `name` is the press. */
/** Step screens sit with their first line just under the menu, so no heading is cut. */
const frame = (n) => smooth(client.locator(`#step-${n} .who`), 92);
const press = async (locator, name, pageName = "client") => {
  const target = locator.first();
  await target.waitFor({ timeout: 120000 });
  const page = target.page();
  let box = await target.boundingBox();
  if (box.y < 70 || box.y + box.height > (page.viewportSize()?.height ?? SIZE.height) - 40) {
    await target.evaluate((n) => n.scrollIntoView({ behavior: "smooth", block: "center" }));
    await hold(1);
  }
  await target.click({ trial: true }); // waits until enabled and still
  box = await target.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await hold(0.9);
  mark(name, pageName);
  await page.mouse.down();
  await hold(0.3);
  await page.mouse.up();
};

const client = watch("client", await context.newPage());
const act = (key) => client.locator(`[data-key="${key}"]`);
const step = (n) => client.locator(`#step-${n}`);
const card = () => client.locator('button[data-d="allow"]:visible').first();
// "Allow", never "Always allow": every contact then asks again.
const allowIfAsked = async (name, settle) => {
  if (!(await card().waitFor({ timeout: 4000 }).then(() => true, () => false))) return;
  if (!name) return card().click();
  await settle?.(); // the step stays on screen beside the card
  mark(`${name}.card`);
  await hold(1.2);
  await press(card(), `${name}.allow`);
};

// ---- the home page: the problem, then the three websites ----
await client.goto(CLIENT, { waitUntil: "load" });
await client.locator("#home-heading").waitFor();
await smooth(client.locator("#home-heading"), 72);
await hold(0.5);
mark("home");
await hold(5);
await smooth(client.locator("#v-home .doors"), 56);
mark("doors");
await hold(7);

// "Three websites": one tab each, so no page loads on camera.
const site = async (name, url) => {
  const page = watch(name, await context.newPage());
  await page.goto(url, { waitUntil: "load" });
  await hold(1.5);
  mark(name, name);
  await hold(4);
  await page.close();
};
await site("outgoing", PROVIDER);
await site("incoming", INCOMING);

await client.bringToFront();
await client.locator('.bar nav a[href="#how"]').click();
await client.locator("#how-heading").waitFor();
await hold(1.5);
mark("how");
await hold(3);
await smooth(client.locator("#v-how .gate-button"), 420);
await hold(1);
await press(client.locator("#v-how .gate-button"), "how.allow");
await hold(3);
await client.locator('a[href="#home"]').first().click();
await client.locator("#start").waitFor();
await smooth(client.locator("#home-heading"), 72);
await hold(0.8);
mark("start.ready");
await press(client.locator("#start"), "start");

// ---- step 1 ----
await act("read").and(client.locator(":not([disabled])")).waitFor({ timeout: 60000 });
await hold(0.8);
await frame(1);
mark("s1");
await press(act("read"), "read");
await allowIfAsked("read");
await step(1).locator('[data-key="next"]').waitFor({ timeout: 120000 });
await frame(1);
mark("read.done");
await hold(4);

// ---- step 2: the test fails ----
await press(act("next"), "to2");
await act("drill-1").waitFor();
await hold(0.8);
await frame(2);
mark("s2");
await press(act("drill-1"), "drill1");
await allowIfAsked("drill1");
await step(2).locator('[data-key="next"]').waitFor({ timeout: 120000 });
await frame(2);
mark("drill1.done");
await hold(5);

// ---- step 3: why ----
await press(act("next"), "to3");
await act("explain").waitFor();
await hold(0.8);
await frame(3);
mark("s3");
await press(act("explain"), "explain");
await allowIfAsked("explain");
const reply = client.locator("#step-3 .recorded-output");
await reply.waitFor({ timeout: 60000 });
await frame(3);
mark("reply");
await hold(5);
// The search of the old provider's files follows by itself; a card or the step's button if it does not.
const found = client.locator("#step-3 .passage").first();
if (!(await found.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
  if (await act("passage").count()) await press(act("passage"), "passage");
  await allowIfAsked();
  await found.waitFor({ timeout: 60000 });
}
await frame(3); // the whole screen: heading, the labelled reply and the found step
mark("find");
await hold(4);
mark("reply.again");
await hold(4);

// ---- step 4: ask for the fix, then answer as the old provider ----
await press(act("next"), "to4");
await act("correction").waitFor();
await hold(0.8);
await frame(4);
mark("s4");
await press(act("correction"), "ask");
await allowIfAsked("ask");
// The runtime's card with the button that opens the provider's own window.
const openButton = client.locator('button:visible', { hasText: /^Open / }).filter({ hasNot: client.locator("[data-key]") }).last();
await openButton.waitFor({ timeout: 120000 });
await hold(1);
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openButton.click()]);
watch("popup", popup);
const submit = popup.locator('button[type="submit"], form button:not([type="button"])').first();
await submit.waitFor({ timeout: 30000 });
sizes.popup = await popup.evaluate(() => [innerWidth, innerHeight]);
pageColours.popup = await popup.evaluate(() => getComputedStyle(document.body).backgroundColor);
await popup.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
await hold(1.2);
mark("popup", "popup");
await popup.locator("input:visible").first().pressSequentially("Demo client service manager", { delay: 25 });
await press(submit, "send", "popup");
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await act("provider-link").waitFor({ timeout: 60000 });
await frame(4);
mark("sent");
await hold(2);

const [operator] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), act("provider-link").click()]);
watch("operator", operator);
const publish = operator.locator("#task-action button.btn");
await publish.waitFor({ timeout: 60000 });
await hold(1.2);
mark("operator", "operator");
await hold(1.5);
await press(publish, "publish", "operator");
// The page asks in its own window, on camera.
await press(operator.locator("#publish-yes"), "publish.ok", "operator");
await publish.waitFor({ state: "detached", timeout: 60000 });
await hold(0.6);
mark("published", "operator");
await hold(4);
await operator.close();

await client.bringToFront();
if (await act("published").count()) await act("published").click().catch(() => {}); // the desk may read it by itself
await allowIfAsked();
await step(4).locator('[data-key="next"]').waitFor({ timeout: 120000 });
await frame(4);
await hold(2.5); // "Version two is out" gets read

// ---- step 5: all three come back ----
await press(act("next"), "to5");
await act("drill-2").waitFor();
await frame(5);
mark("s5");
await press(act("drill-2"), "drill2");
await allowIfAsked("drill2");
await step(5).locator('[data-key="next"]').waitFor({ timeout: 120000 });
await frame(5);
mark("drill2.done");
await hold(5);

// ---- step 6: rules check, one refused, a written reason, sign ----
await press(act("next"), "to6");
await act("check").waitFor();
await hold(0.8);
await frame(6);
mark("s6");
await press(act("check"), "check");
await allowIfAsked("check", () => frame(6));
await allowIfAsked();
const except = act("exception-incident-register");
await except.waitFor({ timeout: 60000 });
await frame(6);
mark("check.done");
await hold(3);
await press(except, "except");
await client.locator("#dialog-reason").waitFor({ state: "visible", timeout: 10000 });
await hold(0.4);
mark("reason");
await client.locator("#dialog-reason").pressSequentially("The list has no named owner. We accept it for now.", { delay: 35 });
await hold(0.8);
await press(client.locator("#dialog-confirm"), "except.ok");
await act("approve").waitFor({ timeout: 60000 });
await frame(6);
mark("ready");
await hold(2);
await press(act("approve"), "approve");
await client.locator("#dialog-confirm").waitFor({ state: "visible", timeout: 10000 });
await hold(0.3);
mark("approve.dialog");
await hold(1.5);
await press(client.locator("#dialog-confirm"), "sign");
const receiptLine = client.locator("#receipt-body .receipt-line").first();
// The desk may move to the receipt by itself, or stay on "Signed." with a "See the receipt" link.
const see = client.locator('#step-6 [data-key="next"]:visible');
await client.locator('#receipt-body .receipt-line:visible, #step-6 [data-key="next"]:visible').first().waitFor({ timeout: 120000 });
if (await see.count()) await see.click();
await receiptLine.waitFor({ timeout: 120000 });
await receiptLine.evaluate((n) => scrollTo(0, n.getBoundingClientRect().top + scrollY - 300));
await hold(0.3);
mark("receipt");
await hold(3);
await smooth(client.locator("#receipt-body section.blue h2"), 90);
mark("tiles");
await hold(3.5);
await smooth(client.locator("#receipt-body .doc-cards"), 250); // heading and all six cards
mark("accepted");
await hold(3);
await smooth(receiptLine, 300);
await press(act("verify"), "verify");
await client.locator(".verify").waitFor({ timeout: 30000 });
await smooth(client.locator(".verify"), 120);
mark("verified");
await hold(4);
const [download] = await Promise.all([client.waitForEvent("download"), act("download").click()]);
await download.saveAs(path.join(RAW, "receipt.json"));

// ---- what is real ----
await client.locator('.bar nav a[href="#how"]').click();
await client.locator("#real-heading").waitFor();
await smooth(client.locator("#real-heading"), 120);
mark("real");
await hold(12);

await context.close();
await browser.close();

// The CLI trusts only the deployed public keys, so it can only check a live receipt.
if (LIVE) {
  const verify = spawnSync(process.execPath, ["tools/verify-receipt.mjs", path.join(RAW, "receipt.json")], { cwd: ROOT, encoding: "utf8" });
  writeFileSync(path.join(RAW, "verify-output.txt"), verify.stdout + verify.stderr);
  if (verify.status !== 0) throw new Error(`Offline verify did not pass:\n${verify.stdout}${verify.stderr}`);
}

const videoFiles = {};
for (const [name, page] of Object.entries(videos)) {
  const dst = path.join(VID, `${name}.webm`);
  copyFileSync(await page.video().path(), dst);
  videoFiles[name] = path.relative(ROOT, dst);
}
writeFileSync(path.join(RAW, "marks.json"), JSON.stringify({ live: LIVE, marks, sizes, pageColours, videos: videoFiles, pageErrors, recordedAt: new Date().toISOString() }, null, 2));
console.log(`done (${LIVE ? "LIVE" : "dry run"}): ${Object.keys(marks).length} marks, page errors: ${pageErrors.length} ${pageErrors.join(" | ")}`);
if (LIVE) console.log("Now run: npm run demo:daily");
