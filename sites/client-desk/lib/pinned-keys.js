// The client desk's own pins: both providers' signing keys (its peer config) and the bank's
// organisational approval key (its own; private part only in the Vercel env CLIENT_SIGNING_KEY).
// Public keys only (demo trust anchors, generated 2026-12-11). A key not listed here fails
// verification, even if the signer's origin publishes it. Never put a private key here.
export const OUTGOING_PINS = Object.freeze([{"keyId":"outgoing-evidence-2026-12","alg":"Ed25519","use":"evidence-manifest","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"1xM4Jw_nOCM0qGDLLjyQx2g7RXEsIvH9WHfOk-r_oWU"},"createdOn":"2026-12-11"}]);
export const INCOMING_PINS = Object.freeze([{"keyId":"incoming-drill-2026-12","alg":"Ed25519","use":"drill-result","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"Gm34aGr2kxzC0VWGiXSorzsfC4ohNpRrdvAlW1frL7M"},"createdOn":"2026-12-11"}]);
export const BANK_PINS = Object.freeze([{"keyId":"bank-approval-2026-12","alg":"Ed25519","use":"approval-event","publicKeyJwk":{"kty":"OKP","crv":"Ed25519","x":"8I1Xd3svUQfeKC32zDERU75dsvYrLMc_zSxx4tyzbIQ"},"createdOn":"2026-12-11"}]);
/** Everything verifyReceipt needs (handover-kit.js). */
export const RECEIPT_PINS = Object.freeze({ outgoing: OUTGOING_PINS, incoming: INCOMING_PINS, bank: BANK_PINS });
