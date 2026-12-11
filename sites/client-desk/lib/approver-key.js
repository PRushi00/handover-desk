// The individual approver's key: generated in this browser by WebCrypto, NON-extractable, and
// kept in this browser's IndexedDB. It proves "this browser approved", nothing more (labelled
// APPROVER_KEY_LABEL on the receipt). Ed25519, else ECDSA P-256. No private key ever leaves.
import { jwkThumbprint, signWithKey } from "./handover-contract.js";

const DB = "handover-desk-approver";
const STORE = "keys";
const ID = "approver";

function request(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function store(mode) {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await request(open);
  return db.transaction(STORE, mode).objectStore(STORE);
}

async function generate() {
  try {
    return await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
  } catch {
    return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  }
}

let cached = null;

/** This browser's approver key: {keyId, publicKeyJwk, privateKey}, made once and kept. */
async function load() {
  if (!cached) {
    cached = (async () => {
      let pair = await request((await store("readonly")).get(ID));
      if (!pair) {
        pair = await generate();
        await request((await store("readwrite")).put(pair, ID));
      }
      const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
      const publicKeyJwk = kty === "EC" ? { kty, crv, x, y } : { kty, crv, x };
      return { keyId: `approver-${await jwkThumbprint(publicKeyJwk)}`, publicKeyJwk, privateKey: pair.privateKey };
    })();
    cached.catch(() => { cached = null; });
  }
  return cached;
}

export const browserApprover = {
  /** :return: {keyId, publicKeyJwk} (public parts only). */
  async key() {
    const { keyId, publicKeyJwk } = await load();
    return { keyId, publicKeyJwk };
  },
  /** Sign an ApprovalEvent. :return: Signature. */
  async sign(event, signedAt) {
    const { keyId, publicKeyJwk, privateKey } = await load();
    return signWithKey(privateKey, publicKeyJwk, keyId, event, signedAt);
  },
};
