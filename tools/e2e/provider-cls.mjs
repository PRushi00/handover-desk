// BUG-026 regression: summed layout shifts (CLS) on each provider home at phone, tablet and desktop
// sizes, with the page's API and well-known fetches delayed 1.5 s so late content lands after first paint.
// Usage: node tools/e2e/provider-cls.mjs [url ...] (default: the two deployed provider homes, and the
// leaving provider with an open, a published and an unknown request; open and published are mocked). Pass: every CLS < 0.02.
import { chromium } from "playwright";
import { serveLocal } from "./local.mjs";
const OUTGOING = "https://handover-outgoing-provider.vercel.app/";
const MOCKS = { "REQ-0FE000": { status: "open" }, "REQ-D0E000": { status: "published", publishedVersion: 2 } };
const urls = process.argv.length > 2 ? process.argv.slice(2) : [OUTGOING, ...Object.keys(MOCKS).map((r) => `${OUTGOING}?request=${r}`), `${OUTGOING}?request=REQ-000000`, "https://handover-incoming-provider.vercel.app/"];
const b = await chromium.launch();
let worst = 0;
for (const url of urls) for (const [w, h, mobile] of [[412, 823, true], [390, 844, true], [768, 1024, false], [1350, 940, false], [1440, 900, false]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
  await serveLocal(c);
  const p = await c.newPage();
  await p.addInitScript(() => { window.__cls = 0; window.__shifts = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push([+e.value.toFixed(3), e.sources.map((s) => s.node?.id || s.node?.className || s.node?.nodeName).join("|")]); } }).observe({ type: "layout-shift", buffered: true }); });
  await p.route(/\/(api|\.well-known)\//, async (r) => { await new Promise((s) => setTimeout(s, 1500)); r.continue().catch(() => {}); });
  const reference = new URL(url).searchParams.get("request");
  if (MOCKS[reference]) await p.route("**/api/requests", async (r) => { await new Promise((s) => setTimeout(s, 1500)); r.fulfill({ json: { requests: [{ reference, itemId: "backup-restore", note: "Evidence request from the incoming drill: Procedure for transaction-log replay after snapshot restore", createdOn: "2026-12-24", ...MOCKS[reference] }] } }).catch(() => {}); });
  await p.goto(url); await p.waitForTimeout(5000);
  const r = await p.evaluate(() => ({ cls: +window.__cls.toFixed(3), shifts: window.__shifts.slice(0, 4) }));
  worst = Math.max(worst, r.cls);
  console.log(`${r.cls < 0.02 ? "PASS" : "FAIL"} ${new URL(url).host}${new URL(url).search} ${w}x${h} CLS ${r.cls} ${JSON.stringify(r.shifts)}`);
  await c.close();
}
await b.close();
console.log("worst", worst);
process.exitCode = worst < 0.02 ? 0 : 1;
