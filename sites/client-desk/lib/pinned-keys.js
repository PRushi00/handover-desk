// The client desk's own pins of both providers' signing keys (its peer config).
// Public keys only (demo trust anchors, generated 2026-12-11). A key not listed here fails
// verification, even if the signer's origin publishes it. Never put a private key here.
export const OUTGOING_PINS = Object.freeze([{"keyId":"outgoing-evidence-2026-12","alg":"Ed25519","use":"evidence-manifest","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"1xM4Jw_nOCM0qGDLLjyQx2g7RXEsIvH9WHfOk-r_oWU"},"createdOn":"2026-12-11"}]);
export const INCOMING_PINS = Object.freeze([{"keyId":"incoming-drill-2026-12","alg":"Ed25519","use":"drill-result","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"Gm34aGr2kxzC0VWGiXSorzsfC4ohNpRrdvAlW1frL7M"},"createdOn":"2026-12-11"}]);
