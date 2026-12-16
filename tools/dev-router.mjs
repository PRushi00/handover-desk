// Local dev server for a provider site: the static files come from the skill's own
// serve_site.mjs (unchanged, so its CORS and CSP headers are the toolkit's), and /api/<name>
// goes to <site>/api/<name>.js, the same handler file a Vercel deploy runs.
//
// Usage:
//   node tools/dev-router.mjs <site folder> --port 8081 [--open-as localhost]
//
// serve_site.mjs runs on port+1000 on 127.0.0.1. This router listens on --port, also on
// 127.0.0.1. Use --open-as localhost so the site's origin differs from the client desk's
// (127.0.0.1), and the key cookie of one never reaches the other (agentify-website linking.md).
import { spawn } from "node:child_process";
import http from "node:http";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, "..", "..", "_vendor", "agentic-web", "skills", "agentify-website");
const SERVE_SITE = path.join(SKILL, "scripts", "serve_site.mjs");

const args = process.argv.slice(2);
const siteArg = args[0];
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const site = path.resolve(siteArg);
const port = Number(opt("--port", "8081"));
const openAs = opt("--open-as", "127.0.0.1");
const host = opt("--host", "127.0.0.1");
const internal = port + 1000;

if (!siteArg || !existsSync(path.join(site, "agent-manifest.json"))) {
  console.error("Usage: node tools/dev-router.mjs <site folder with agent-manifest.json> --port N [--open-as host]");
  process.exit(2);
}

const child = spawn(process.execPath, [SERVE_SITE, site, "--host", host, "--port", String(internal)], {
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (chunk) => process.stdout.write(`[static] ${chunk}`));
child.stderr.on("data", (chunk) => process.stderr.write(`[static] ${chunk}`));
child.on("exit", (code) => {
  console.error(`[static] serve_site exited with ${code}`);
  process.exit(1);
});

/**
 * Make the API response object the Vercel-style handlers use: status(), json(), setHeader().
 */
function responder(res) {
  const shim = {
    statusCode: 200,
    status(code) {
      shim.statusCode = code;
      return shim;
    },
    setHeader(name, value) {
      res.setHeader(name, value);
      return shim;
    },
    json(body) {
      res.statusCode = shim.statusCode;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(body));
    },
  };
  return shim;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handleApi(req, res, url) {
  const name = url.pathname.split("/")[2];
  const file = path.join(site, "api", `${name}.js`);
  if (!name || !existsSync(file)) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, reason: `No API route ${url.pathname}.` }));
    return;
  }
  const raw = await readBody(req);
  const type = req.headers["content-type"] || "";
  const body = raw && type.includes("application/json") ? JSON.parse(raw) : raw;
  const request = Object.assign(req, {
    query: Object.fromEntries(url.searchParams),
    body: body,
  });
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  await mod.default(request, responder(res));
}

function proxy(req, res) {
  const upstream = http.request(
    {
      host: host,
      port: internal,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${internal}` },
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    res.statusCode = 502;
    res.end(`The static server is not answering: ${error.message}`);
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://placeholder");
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url).catch((error) => {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, reason: error.message }));
    });
    return;
  }
  proxy(req, res);
});

server.listen(port, host, () => {
  console.log(`Serving ${site}`);
  console.log(`Open http://${openAs}:${port}/`);
});

process.on("exit", () => child.kill());
process.on("SIGINT", () => process.exit(0));
void here;
