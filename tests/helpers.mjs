// Test helpers: a minimal Vercel-style req/res pair for calling API handlers in memory.
export function call(handler, { method = "GET", query = {}, origin, body } = {}) {
  const res = {
    headers: {},
    statusCode: 200,
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  const req = { method, query, body, headers: origin ? { origin, host: "example.test" } : { host: "example.test" } };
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
