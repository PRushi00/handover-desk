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
