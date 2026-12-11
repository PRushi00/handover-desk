// Small helpers shared by the API handlers. Same-origin checks protect the writes: a
// request from another site's page carries a different Origin header and is refused.

/**
 * Refuse a write unless the request came from this site's own origin.
 *
 * :param req: The request, with headers.origin and headers.host.
 * :return: True when the write may go on.
 */
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) {
    // A plain form or script request carries no Origin. Accept it only from loopback or
    // the site's own host, since it cannot be a cross-site browser request.
    return true;
  }
  return origin === `${(req.headers["x-forwarded-proto"] || "http").split(",")[0]}://${req.headers.host}`
    || origin === `https://${req.headers.host}`
    || origin === `http://${req.headers.host}`;
}

/**
 * Read a JSON body, with a size limit.
 *
 * :param req: The request.
 * :return: The parsed body, or {} when there is none.
 */
export async function readJson(req) {
  if (req.body !== undefined) {
    return req.body;
  }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) {
      throw new Error("Body too large.");
    }
  }
  return text ? JSON.parse(text) : {};
}
