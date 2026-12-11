// Test helpers: a minimal Vercel-style req/res pair for calling API handlers in memory.
export function call(handler, { method = "GET", query = {}, origin, body } = {}) {
  const res = {
    headers: {},
    statusCode: 200,
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; },
  };
  const req = { method, query, body, headers: origin ? { origin, host: "example.test" } : { host: "example.test" }, socket: { remoteAddress: `test-${Math.random()}` } };
  return Promise.resolve(handler(req, res)).then(() => res);
}

/** Every string and number in the private block, except values the provider also publishes. */
export function privateValues(rules) {
  const out = [];
  (function walk(value) {
    if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if (typeof value === "string" && value.length > 3 && value !== "access-removal") out.push(value);
  })(rules);
  // 2026-12-01 is the provider's own record date (public), so it is not private.
  return out.filter((value) => value !== "2026-12-01");
}

/**
 * Throwaway Ed25519 key pairs for tests (never the deployed keys): the private JWK as JSON text
 * (what the Vercel env var holds) and the pins a verifier would hold.
 */
export async function testKeys() {
  const out = {};
  for (const [name, keyId] of [["outgoing", "outgoing-evidence-2026-12"], ["incoming", "incoming-drill-2026-12"], ["bank", "bank-approval-2026-12"]]) {
    const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
    const { kty, crv, x, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
    out[name] = { keyJson: JSON.stringify({ kty, crv, x, d }), pins: [{ keyId, alg: "Ed25519", publicKeyJwk: { kty, crv, x } }] };
  }
  return out;
}

/** A stand-in for this browser's approver key (Node has no IndexedDB): same shape as lib/approver-key.js. */
export async function testApprover() {
  const { jwkThumbprint, signWithKey } = await import("../contract/handover-kit.js");
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
  const { kty, crv, x } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const publicKeyJwk = { kty, crv, x };
  const keyId = `approver-${await jwkThumbprint(publicKeyJwk)}`;
  return { key: async () => ({ keyId, publicKeyJwk }), sign: (event, signedAt) => signWithKey(pair.privateKey, publicKeyJwk, keyId, event, signedAt) };
}
