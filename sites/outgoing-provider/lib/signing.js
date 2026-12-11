// Server side only (API handlers): the outgoing provider signs the EvidenceManifest of each
// version it serves. The private key is the JWK in the Vercel env var OUTGOING_SIGNING_KEY
// (sensitive; never printed or logged). Without it the version is served unsigned
// (signedManifest null) and the drill refuses it. Demo trust anchor, not a production PKI.
import { KEY_IDS, ORIGINS, sha256Hex, signPayload } from "./handover-contract.js";

/**
 * The EvidenceManifest for one served version.
 *
 * :param served: An EvidenceVersion (with hash and document).
 * :return: EvidenceManifest.
 */
export async function manifestFor(served) {
  return {
    kind: "evidence-manifest",
    origin: ORIGINS.outgoing,
    code: served.code,
    version: served.version,
    hash: served.hash,
    docHash: await sha256Hex(served.document),
    publishedOn: served.publishedOn,
  };
}

/**
 * Attach signedManifest to a served version (in place).
 *
 * :param served: An EvidenceVersion.
 * :param keyJson: The private JWK as JSON text; defaults to the env var.
 * :return: The same object.
 */
export async function attachSignature(served, keyJson = process.env.OUTGOING_SIGNING_KEY) {
  if (!served?.hash || typeof served.document !== "string") {
    return served;
  }
  if (!keyJson) {
    served.signedManifest = null;
    return served;
  }
  const manifest = await manifestFor(served);
  served.signedManifest = { manifest, signature: await signPayload(JSON.parse(keyJson), KEY_IDS.outgoing, manifest, new Date().toISOString()) };
  return served;
}
