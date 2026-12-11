// The incoming provider's own pin of the outgoing provider's evidence-manifest key (drill authorisation).
// Public keys only (demo trust anchors, generated 2026-12-11). A key not listed here fails
// verification, even if the signer's origin publishes it. Never put a private key here.
export const OUTGOING_PINS = Object.freeze([{"keyId":"outgoing-evidence-2026-12","alg":"Ed25519","use":"evidence-manifest","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"1xM4Jw_nOCM0qGDLLjyQx2g7RXEsIvH9WHfOk-r_oWU"},"createdOn":"2026-12-11"}]);
