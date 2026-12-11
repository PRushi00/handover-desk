// Keep-warm for the idle-connection stall. Some networks drop idle HTTPS connections after about
// 45 s; the next contact then takes 5-20 s to connect, which overruns the runtime's fixed 10 s
// action-bridge handshake ("Action bridge unavailable"). After the visitor ALLOWS a provider
// origin (never before), this keeps one hidden, script-less iframe of that origin's public key
// file reloading every 20 s while the desk is open. It is a frame of the provider's origin
// because browsers keep a separate connection pool per (page site, frame site): a fetch from
// this page would warm the wrong pool. It sends nothing but the GET. Allow-listed origins only.
import { LOCAL_ORIGINS, ORIGINS } from "./handover-contract.js";

const PROVIDERS = [ORIGINS.outgoing, ORIGINS.incoming, LOCAL_ORIGINS.outgoing, LOCAL_ORIGINS.incoming];
const EVERY_MS = 20000;
const warm = new Map(); // origin -> interval id

/**
 * Start warming one provider origin (by its host, as the consent card names it).
 *
 * :param host: The allowed peer host, e.g. handover-outgoing-provider.vercel.app.
 * :return: true when warming (or already warming), false when not an allow-listed provider.
 */
export function keepWarm(host) {
  const origin = PROVIDERS.find((entry) => new URL(entry).host === host);
  if (!origin || typeof document === "undefined") {
    return false;
  }
  if (warm.has(origin)) {
    return true;
  }
  let frame = null;
  let n = 0;
  const reload = () => {
    const next = document.createElement("iframe");
    next.hidden = true;
    next.setAttribute("aria-hidden", "true");
    next.tabIndex = -1;
    next.title = "Connection keep-warm";
    next.sandbox = "allow-same-origin"; // no scripts
    next.src = `${origin}/.well-known/handover-keys.json?keep-warm=${++n}`; // new URL each time: never a cache hit
    document.body.append(next);
    frame?.remove(); // replacing the element adds no history entry
    frame = next;
  };
  reload();
  warm.set(origin, setInterval(reload, EVERY_MS));
  globalThis.addEventListener?.("pagehide", () => { clearInterval(warm.get(origin)); warm.delete(origin); }, { once: true });
  return true;
}

/**
 * Watch the runtime's consent answers (both its own peer cards and the desk's reads go through
 * engine.requestConsent) and warm each provider origin once the visitor allows it.
 *
 * :param engine: The runtime engine (window.__nsweb.engine), or undefined.
 */
export function watchConsent(engine) {
  if (!engine || engine.keepWarmWatched || typeof engine.requestConsent !== "function") {
    return;
  }
  const ask = engine.requestConsent.bind(engine);
  engine.requestConsent = async (info, composition) => {
    const decision = await ask(info, composition);
    if (decision === "allow" || decision === "always") {
      keepWarm(info?.peerOrigin);
    }
    return decision;
  };
  engine.keepWarmWatched = true;
}
