// Shared by the e2e suites and the demo scripts: how they reach the current screens.
// HD_LOCAL=1: the three sites' pages come from sites/ on their production origins (so CORS, the
// bridge, drills and signatures behave as live); /api/* stays live. Without it, nothing is routed.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "sites");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".hocon": "text/plain" };

export async function serveLocal(context) {
  if (!process.env.HD_LOCAL) return;
  for (const [host, site] of [["handover-client-desk", "client-desk"], ["handover-outgoing-provider", "outgoing-provider"], ["handover-incoming-provider", "incoming-provider"]]) {
    await context.route(`https://${host}.vercel.app/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) return route.fallback();
      let file = path.join(SITES, site, url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname);
      const found = existsSync(file) && statSync(file).isFile();
      if (!found) file = path.join(SITES, site, "404.html");
      const headers = { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "access-control-allow-origin": "*" };
      if (url.pathname === "/runtime/sandbox-worker.js") headers["content-security-policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
      return route.fulfill({ status: found ? 200 : 404, headers, body: readFileSync(file) });
    });
  }
}

/** The client desk keeps the assistant behind "Ask": wait for its runtime, then open the panel. */
export async function openAssistant(page) {
  await page.waitForFunction(() => /^(To chat|Assistant connected)/.test(document.querySelector("#assistant-status")?.textContent ?? ""), null, { timeout: 60000 });
  if (await page.locator("#assistant").isHidden()) await page.locator("#ask").click();
}

/**
 * The leaving provider's operator publishes version two for one request, on its own site: the page
 * asks in its own window, and "Publish it" answers. Returns what that window said.
 */
export async function publishVersionTwo(page, provider, reference) {
  await page.goto(new URL(`?request=${reference}`, provider).href);
  await page.getByRole("button", { name: "Publish version two", exact: true }).click();
  const dialog = page.locator("#publish-dialog[open]");
  const asked = (await dialog.innerText()).replace(/\s+/g, " ").trim();
  await dialog.getByRole("button", { name: "Publish it", exact: true }).click();
  await page.getByRole("heading", { name: "Version two is published." }).waitFor({ timeout: 30000 });
  return asked;
}
