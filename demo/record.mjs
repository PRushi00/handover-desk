// Records the screen footage for the video: one clip per spoken line (demo/shot-list.md), keyless,
// 1440x810 so the text stays readable on a phone, popup blocking ON.
//
//   node demo/record.mjs            DRY RUN: offline (demo/local-api.mjs), nothing reaches the live API,
//                                   output in tools/.tmp/video/raw/. Checks every selector.
//   node demo/record.mjs --live     the real recording, after the deploy. Resets the public demo state,
//                                   sends one request and publishes version two; output in demo/out/raw/.
//
// Base URLs: HD_CLIENT, HD_OUTGOING, HD_INCOMING (default: the public sites). HD_RAW: output folder.
// Writes video/<page>.webm, beats.json (where each line starts, and the moment that must land on the
// words: demo/fit-voice.mjs cuts on these), receipt.json and verify-output.txt.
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
const RAW = path.resolve(ROOT, process.env.HD_RAW ?? (LIVE ? "demo/out/raw" : "tools/.tmp/video/raw"));
const VID = path.join(RAW, "video");
const SIZE = { width: 1440, height: 810 };
rmSync(RAW, { recursive: true, force: true });
mkdirSync(VID, { recursive: true });

const T0 = Date.now();
const now = () => +((Date.now() - T0) / 1000).toFixed(2);
const hold = (s) => new Promise((r) => setTimeout(r, s * 1000));
const lines = {};
const pageStarts = {};
const videos = {};
const pageErrors = [];
const line = (n, page = "client") => { lines[n] = { page, from: now() }; console.log(`[${now()}s] line ${n}`); };
const hit = (n) => { lines[n].hit = now(); };
const lineEnd = async (n, s) => { await hold(s); lines[n].to = now(); };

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

const watch = (name, page) => {
  videos[name] = page;
  pageStarts[name] = now();
  page.on("pageerror", (e) => pageErrors.push(`${name}: ${e.message}`));
  page.on("dialog", (d) => d.accept()); // the provider's publish confirm; it is not on camera
  return page;
};
const client = watch("client", await context.newPage());
const act = (key) => client.locator(`[data-key="${key}"]`);
const heading = (name) => client.getByRole("heading", { name }).first().waitFor({ timeout: 120000 });
const smooth = (locator, gap = 90) => locator.first().evaluate((node, gap) => scrollTo({ top: node.getBoundingClientRect().top + scrollY - gap, behavior: "smooth" }), gap);
const card = () => client.getByRole("button", { name: "Allow", exact: true }).first();
// "Allow", never "Always allow": every contact then asks again, as line 13 says.
const allow = async (read = 1.2) => { await card().waitFor({ timeout: 60000 }); await hold(read); await card().click(); };
const allowIfAsked = async () => { if (await card().waitFor({ timeout: 3000 }).then(() => true, () => false)) await allow(); };
const goStep = async (n) => { await act(`rail-${n}`).click(); await client.locator(`#step-${n} h2`).waitFor(); };

await client.goto(`${CLIENT}#check/1`, { waitUntil: "load" });
await client.locator('[data-key="read"]:not([disabled])').waitFor({ timeout: 60000 });

// Line 2: the three websites, on a page of its own so the desk keeps its state.
const tour = watch("tour", await context.newPage());
await tour.goto(CLIENT, { waitUntil: "load" });
await tour.locator("#home-heading").waitFor();
await hold(2);
line(2, "tour");
await hold(3);
hit(2);
await tour.locator('nav.sites [data-site="outgoing"]').click();
await tour.waitForURL(`${PROVIDER}**`);
await hold(2.6);
await tour.locator('a[data-site="incoming"]').first().click();
await tour.waitForURL(`${INCOMING}**`);
await lineEnd(2, 3.5);
await tour.close();

// Line 3: step 1. The card stays up through "Private terms stay in this browser".
await client.bringToFront();
line(3);
await hold(0.8);
await act("read").click();
await card().waitFor({ timeout: 60000 });
await hold(8.4);
hit(3);
await card().click();
await heading(/Six documents, all signed/);
await lineEnd(3, 4);

// Line 4: the new provider's drill fails.
await goStep(2);
line(4);
await hold(2.4);
await act("drill-1").click();
await allow(2);
await heading(/It failed/);
hit(4);
await smooth(client.locator("#step-2 h2"), 130);
await lineEnd(4, 6);

// Lines 5 and 6: one button shows the new provider's recorded reply, then asks to search the old one.
await goStep(3);
await smooth(client.locator("#step-3 h2"), 130);
line(5);
await hold(1.4);
await act("explain").click();
await client.locator("#step-3 .recorded-output").waitFor({ timeout: 60000 });
hit(5);
await card().waitFor({ timeout: 60000 }); // the card for searching the leaving provider
await lineEnd(5, 8);
line(6);
await hold(0.8);
await card().click();
await client.locator("#step-3 .passage").first().waitFor({ timeout: 60000 });
hit(6);
await hold(0.6);
await smooth(client.locator("#step-3 .passages"), 260);
await lineEnd(6, 7);

// Step 4: ask for the fix. The provider's own window asks; line 7 is filmed in that window.
await goStep(4);
await act("correction").click();
await allowIfAsked();
const openButton = client.getByRole("button", { name: /^Open Ridgeline/ }).first();
await openButton.waitFor({ timeout: 120000 });
await hold(1);
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openButton.click()]);
watch("popup", popup);
await popup.getByLabel("Your name").waitFor({ timeout: 30000 });
const popupSize = await popup.evaluate(() => [innerWidth, innerHeight]);
await popup.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
line(7, "popup");
await hold(3);
await popup.getByLabel("Your name").evaluate((n) => n.scrollIntoView({ behavior: "smooth", block: "center" }));
await hold(1);
await popup.getByLabel("Your name").pressSequentially("Demo client service manager", { delay: 45 });
await lineEnd(7, 4);
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});

// Line 8: the leaving provider's own page, opened from the desk; its operator publishes.
await act("provider-link").waitFor({ timeout: 60000 });
const [operator] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), act("provider-link").click()]);
watch("operator", operator);
const publish = operator.getByRole("button", { name: "Publish version two", exact: true });
await publish.waitFor({ timeout: 60000 });
line(8, "operator");
await hold(2.4);
await publish.click();
await operator.getByRole("heading", { name: "Version two is published." }).waitFor({ timeout: 60000 });
hit(8);
await lineEnd(8, 5);
await operator.close();

// Line 9: version two is read, and the same drill passes.
await client.bringToFront();
if (await act("published").count()) await act("published").click().catch(() => {}); // the desk may read it by itself
await allowIfAsked();
await heading(/Version two is out/);
await goStep(5);
await smooth(client.locator("#step-5 h2"), 130);
line(9);
await hold(1.6);
await act("drill-2").click();
await allow(0.3);
await heading(/All three came back/);
hit(9);
await lineEnd(9, 6);

// Line 10: one item is refused; a named exception is recorded.
await goStep(6);
await act("check").click();
await allowIfAsked();
await allowIfAsked();
const except = act("exception-incident-register");
await except.waitFor({ timeout: 60000 });
await smooth(client.locator("#step-6 h2"), 130);
await hold(1);
line(10);
await hold(2.2);
await except.click();
await client.locator("#dialog-title").filter({ hasText: "REC03" }).waitFor({ timeout: 10000 });
hit(10);
await hold(0.5);
await client.locator("#dialog-reason").pressSequentially("The list has no named owner. We accept it for now.", { delay: 30 });
await hold(0.5);
await client.locator("#dialog-confirm").click();
await heading(/Ready to sign/);
await lineEnd(10, 2.5);

// Line 11: approval asks once more, then the receipt.
line(11);
await hold(0.5);
await act("approve").click();
await client.locator("#dialog-title").filter({ hasText: "Approve the handover" }).waitFor({ timeout: 10000 });
await hold(3.6);
await client.locator("#dialog-confirm").click();
await client.locator("#receipt-body .receipt-line").first().waitFor({ timeout: 120000 });
await client.locator("#receipt-body .receipt-line").first().evaluate((n) => scrollTo(0, n.getBoundingClientRect().top + scrollY - 110));
hit(11);
await hold(1.8);
await smooth(client.getByRole("heading", { name: "Accepted versions" }));
await lineEnd(11, 3.5);

await act("verify").click();
await client.locator(".verify").waitFor({ timeout: 30000 });
const [download] = await Promise.all([client.waitForEvent("download"), act("download").click()]);
await download.saveAs(path.join(RAW, "receipt.json"));

// Line 13: How it works, "You say yes first", then the key.
await client.locator('.bar nav a[href="#how"]').click();
await client.locator("#how-heading").waitFor();
await smooth(client.locator("#card-heading"), 140);
await hold(1.5);
line(13);
await hold(0.8);
await client.locator("#v-how .gate-button").click();
await hold(1.7);
hit(13);
await smooth(client.getByRole("heading", { name: "Your AI key never touches our servers" }), 240);
await lineEnd(13, 6);

await context.close();
await browser.close();

// The CLI trusts only the deployed public keys, so it can only check a live receipt.
let verifyText = "DRY RUN: throwaway keys, so the offline check was not run.";
if (LIVE) {
  const verify = spawnSync(process.execPath, ["tools/verify-receipt.mjs", path.join(RAW, "receipt.json")], { cwd: ROOT, encoding: "utf8" });
  verifyText = verify.stdout + verify.stderr;
  if (verify.status !== 0) throw new Error(`Offline verify did not pass:\n${verifyText}`);
}
writeFileSync(path.join(RAW, "verify-output.txt"), verifyText);

const videoFiles = {};
for (const [name, page] of Object.entries(videos)) {
  const dst = path.join(VID, `${name}.webm`);
  copyFileSync(await page.video().path(), dst);
  videoFiles[name] = path.relative(ROOT, dst);
}
writeFileSync(path.join(RAW, "beats.json"), JSON.stringify({ live: LIVE, pageStarts, lines, popupSize, videos: videoFiles, pageErrors, recordedAt: new Date().toISOString() }, null, 2));
console.log(`done (${LIVE ? "LIVE" : "dry run"}): ${Object.keys(lines).length} line clips, page errors: ${pageErrors.length} ${pageErrors.join(" | ")}`);
if (LIVE) console.log("Now run: npm run demo:daily");
