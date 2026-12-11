// Local consistency check for each site's actions.json, manifest and action modules.
// It fails when the hand-written actions.json drifts from the manifest's actions.agentTools,
// when an agentTools name is registered nowhere, or when a key-like secret appears in a
// published file. Run it with: node tools/check-site.mjs
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitesDir = path.join(root, "sites");
const problems = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === "node_modules" || name === "runtime") continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const SECRET_PATTERNS = [
  /sk-or-[A-Za-z0-9_-]{10,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{20,}/,
  /otk_[A-Za-z0-9_]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/, // a private JWK
];

const shared = ["handover-contract.js", "handover-kit.js"].map((file) => [file, readFileSync(path.join(root, "contract", file), "utf8")]);

for (const site of readdirSync(sitesDir)) {
  const dir = path.join(sitesDir, site);
  if (!existsSync(path.join(dir, "agent-manifest.json"))) continue;
  for (const [file, text] of shared) {
    const copy = path.join(dir, "lib", file);
    if (!existsSync(copy) || readFileSync(copy, "utf8") !== text) {
      problems.push(`${site}: lib/${file} differs from contract/${file}. Run node tools/sync-contract.mjs.`);
    }
  }
  const manifest = JSON.parse(readFileSync(path.join(dir, "agent-manifest.json"), "utf8"));
  const agentTools = manifest.actions?.agentTools || [];
  const actionsFile = path.join(dir, "actions.json");
  if (!existsSync(actionsFile)) {
    problems.push(`${site}: actions.json is missing (organiser rule C8).`);
  } else {
    const declared = JSON.parse(readFileSync(actionsFile, "utf8")).actions.map((a) => a.name).sort();
    const want = [...agentTools].sort();
    if (JSON.stringify(declared) !== JSON.stringify(want)) {
      problems.push(`${site}: actions.json lists [${declared}] but manifest agentTools are [${want}].`);
    }
  }
  const sources = [path.join(dir, "site-actions.js"), path.join(dir, "bridge", "bridge-actions.js"), path.join(dir, "bridge", "write-window.js")]
    .filter((f) => existsSync(f))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  for (const name of agentTools) {
    if (!sources.includes(`"${name}"`)) {
      problems.push(`${site}: agentTools name "${name}" is not registered in any action module.`);
    }
  }
  for (const file of walk(dir)) {
    if (/\.(json|js|mjs|html|hocon|md)$/.test(file)) {
      const text = readFileSync(file, "utf8");
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.test(text)) problems.push(`${path.relative(root, file)}: looks like a secret (${pattern}).`);
      }
    }
  }
}

if (problems.length) {
  console.error(problems.map((p) => `PROBLEM ${p}`).join("\n"));
  process.exit(1);
}
console.log("check-site: actions.json, agentTools and action modules agree; no key-like strings found.");
