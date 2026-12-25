// Offline stand-in for the three sites, for dry runs of record.mjs and screenshots.mjs: pages from
// sites/, the API handlers run in this process (memory store, throwaway signing keys), and every
// other request is aborted. Nothing reaches the live API. Never film the final video this way.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serveLocal } from "../tools/e2e/local.mjs";
import { testKeys } from "../tests/helpers.mjs";

const SITES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sites");
const HOSTS = { "handover-client-desk": "client-desk", "handover-outgoing-provider": "outgoing-provider", "handover-incoming-provider": "incoming-provider" };
const load = (site, file) => import(pathToFileURL(path.join(SITES, site, file)).href);

export async function offline(context) {
  delete process.env.BLOB_STORE_ID;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const keys = await testKeys();
  process.env.OUTGOING_SIGNING_KEY = keys.outgoing.keyJson;
  const pins = { outgoing: keys.outgoing.pins, incoming: keys.incoming.pins, bank: keys.bank.pins };
  const pinned = (site) => readFileSync(path.join(SITES, site, "lib/pinned-keys.js"), "utf8")
    .replace(/export const (OUTGOING|INCOMING|BANK)_PINS = Object\.freeze\(.*\);/g, (_, n) => `export const ${n}_PINS = Object.freeze(${JSON.stringify(pins[n.toLowerCase()])});`);

  await context.route("**/*", (route) => route.abort()); // registered first, so it is the last resort
  process.env.HD_LOCAL = "1";
  await serveLocal(context);
  for (const [host, site] of Object.entries(HOSTS)) {
    await context.route(`https://${host}.vercel.app/lib/pinned-keys.js`, (route) => route.fulfill({ contentType: "text/javascript", body: pinned(site) }));
    await context.route(`https://${host}.vercel.app/api/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { ...(await request.allHeaders()), host: url.host };
      const out = { status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" }, body: "" };
      const res = {
        status(code) { out.status = code; return this; },
        setHeader(name, value) { out.headers[name.toLowerCase()] = String(value); return this; },
        json(value) { out.headers["content-type"] = "application/json"; out.body = JSON.stringify(value); return this; },
        end() { return this; },
      };
      const body = request.postData() ? JSON.parse(request.postData()) : undefined;
      const req = { method: request.method(), url: url.pathname + url.search, query: Object.fromEntries(url.searchParams), body, headers, socket: { remoteAddress: "dry-run" } };
      const name = url.pathname.slice("/api/".length);
      // The drill and the approval pin the deployed keys by default: hand them the throwaway ones.
      if (name === "drill" && req.method === "POST") {
        const { runDrill } = await load(site, "lib/drill.js");
        const { status, body: answer } = await runDrill(body, { keyJson: keys.incoming.keyJson, pins: pins.outgoing });
        res.status(status).json(answer);
      } else if (name === "sign-approval" && req.method === "POST") {
        const { signApproval } = await load(site, "api/sign-approval.js");
        const { status, body: answer } = await signApproval(body, { keyJson: keys.bank.keyJson, pins });
        res.status(status).json(answer);
      } else {
        await (await load(site, `api/${name}.js`)).default(req, res);
      }
      await route.fulfill(out);
    });
  }
}
