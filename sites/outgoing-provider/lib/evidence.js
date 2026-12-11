// The outgoing provider's evidence set: 3 runbooks and 3 records, each versioned.
// Browser-safe: no Node-only imports. The write window and the client desk can load it.
//
// Synthetic demo data (organiser rule C23). The bank and both providers are fictional.
//
// Hash rule (the receipt and the client's integrity check depend on it):
//   hash = lowercase hex SHA-256 of canonicalJson(versionObject), UTF-8 encoded.
//   versionObject = the served payload minus {label, reference, hash}, i.e. {code, version,
//   publishedOn, items}. canonicalJson sorts object keys recursively, no whitespace.
//   A hash shows integrity (the text was not changed), not authenticity (who published it).

export const DEMO_LABEL = "Simulated demo data for the Handover Desk scenario. Not a real provider record.";

// The evidence set. Each entry has its versions in order; the latest version is the last one.
// Only backup-restore (R-07) has a corrected version 2 in the demo.
export const EVIDENCE = [
  {
    id: "backup-restore",
    code: "R-07",
    kind: "runbook",
    critical: true,
    versions: [
      {
        version: 1,
        publishedOn: "2025-10-02",
        items: [{
          id: "backup-restore",
          title: "Backup restore runbook",
          owner: "Outgoing service lead (demo)",
          lastTestedOn: "2025-10-14",
          quote: "Restore tested on the staging copy; a full restore takes about 4 hours.",
        }],
      },
      {
        version: 2,
        publishedOn: "2026-12-10",
        items: [{
          id: "backup-restore",
          title: "Backup restore runbook",
          owner: "Outgoing service lead (demo)",
          lastTestedOn: "2026-11-20",
          quote: "Restore re-tested on 20 Nov 2026 against the current backup set; completed in 3 hours 40 minutes.",
        }],
      },
    ],
  },
  {
    id: "payment-failover",
    code: "R-03",
    kind: "runbook",
    critical: true,
    versions: [
      {
        version: 1,
        publishedOn: "2026-03-18",
        items: [{
          id: "payment-failover",
          title: "Payment-run failover runbook",
          owner: "Outgoing payments platform lead (demo)",
          lastTestedOn: "2026-09-30",
          quote: "Failover to the secondary payment gateway tested on 30 Sep 2026; the payment run resumed within 25 minutes.",
        }],
      },
    ],
  },
  {
    id: "identity-recovery",
    code: "R-11",
    kind: "runbook",
    critical: true,
    versions: [
      {
        version: 1,
        publishedOn: "2026-05-04",
        items: [{
          id: "identity-recovery",
          title: "Identity recovery runbook",
          owner: "Outgoing identity lead (demo)",
          lastTestedOn: "2026-10-07",
          quote: "Directory rebuild from the offline copy tested on 7 Oct 2026; the directory was restored in 2 hours 10 minutes.",
        }],
      },
    ],
  },
  {
    id: "access-removal",
    code: "REC-01",
    kind: "record",
    critical: true,
    versions: [
      {
        version: 1,
        publishedOn: "2026-12-01",
        items: [{
          id: "access-removal",
          title: "Access removal record",
          owner: "Outgoing service desk (demo)",
          recordedOn: "2026-12-01",
          quote: "All 14 service accounts for the outgoing service were disabled on 1 Dec 2026, per the leaver list held by the outgoing provider.",
        }],
      },
    ],
  },
  {
    id: "credential-rotation",
    code: "REC-02",
    kind: "record",
    critical: false,
    versions: [
      {
        version: 1,
        publishedOn: "2026-11-28",
        items: [{
          id: "credential-rotation",
          title: "Credential rotation record (no values)",
          owner: "Outgoing security team (demo)",
          recordedOn: "2026-11-28",
          quote: "Rotation record only: 9 shared service credentials were rotated on 28 Nov 2026. No credential values are held or shown.",
        }],
      },
    ],
  },
  {
    id: "incident-register",
    code: "REC-03",
    kind: "record",
    critical: false,
    versions: [
      {
        version: 1,
        publishedOn: "2026-12-05",
        items: [{
          id: "incident-register",
          title: "Incident register extract",
          owner: "Outgoing service desk (demo)",
          recordedOn: "2026-12-05",
          quote: "3 incidents recorded in the last 90 days; 0 open at extract date; 1 major (Sev 2) incident closed on 14 Nov 2026.",
        }],
      },
    ],
  },
];

/**
 * Canonical JSON: object keys sorted recursively, no whitespace. Same output in Node and browsers.
 *
 * :param value: A JSON-compatible value (no undefined, no functions).
 * :return: The canonical string.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/**
 * SHA-256 of a string, as lowercase hex. Uses Web Crypto, present in browsers and Node 22.
 *
 * :param text: The text to hash.
 * :return: The hex digest.
 */
export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The hash of one version object, by the rule in the header of this file.
 *
 * :param versionObject: {code, version, publishedOn, items}.
 * :return: The hex digest.
 */
export function hashVersion(versionObject) {
  return sha256Hex(canonicalJson(versionObject));
}

/**
 * One version of one evidence item, as the provider serves it, with its hash.
 *
 * :param id: The item id, such as backup-restore.
 * :param version: The version number.
 * :return: {code, version, publishedOn, items} plus hash, or undefined when there is no such version.
 */
export async function getVersion(id, version) {
  const item = EVIDENCE.find((entry) => entry.id === id);
  const found = item?.versions.find((entry) => entry.version === version);
  if (!found) {
    return undefined;
  }
  const versionObject = structuredClone({ code: item.code, ...found });
  return { ...versionObject, hash: await hashVersion(versionObject) };
}
