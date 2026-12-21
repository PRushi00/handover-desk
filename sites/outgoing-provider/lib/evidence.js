// The outgoing provider's evidence set: 3 runbooks and 3 records, each versioned.
// Browser-safe: no Node-only imports. The write window and the client desk can load it.
//
// The bank and both providers are fictional (organiser rule C23). The R-07 restore steps are
// adapted from GitLab's real public runbook "PostgreSQL Backups: WAL-G"
// (https://gitlab.com/gitlab-com/runbooks, docs/patroni/postgresql-backups-wale-walg.md, MIT licence).
//
// Hash rule (the receipt and the client's integrity check depend on it):
//   hash = lowercase hex SHA-256 of canonicalJson(versionObject), UTF-8 encoded.
//   versionObject = the served payload minus {label, reference, hash}, i.e. {code, version,
//   publishedOn, document, items}. canonicalJson sorts object keys recursively, no whitespace.
//   A hash shows integrity (the text was not changed), not authenticity (who published it).

import { canonicalJson, hashVersion, sha256Hex } from "./handover-contract.js";

// Shared with the client desk, which recomputes every hash it reads.
export { canonicalJson, hashVersion, sha256Hex };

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
        document: "Backup restore runbook (R-07), version 1, published 2025-10-02. Owner: Outgoing service lead (demo). Last tested: 2025-10-14. Restore tested on the staging copy; a full restore takes about 4 hours. The steps are adapted from GitLab's public runbook 'PostgreSQL Backups: WAL-G' (gitlab.com/gitlab-com/runbooks, MIT licence, Copyright GitLab, Inc.). Steps: 1. Stop the nightly batch jobs and put the target node into standby with the postgresql-standby Chef recipe. 2. List the full backups with wal-g backup-list and select the base backup BK-2026-11-30-NIGHTLY. 3. Verify the integrity of that base backup in the wal-g backup-push log before any restore. 4. Restore the base backup snapshot into the PostgreSQL data directory with wal-g backup-fetch. 5. Recovery completion: start PostgreSQL, confirm all 3 account records are present, then restart the batch jobs.",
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
        document: "Backup restore runbook (R-07), version 2, published 2026-12-10. Owner: Outgoing service lead (demo). Last tested: 2026-11-20. Restore re-tested on 20 Nov 2026 against the current backup set; completed in 3 hours 40 minutes. The steps are adapted from GitLab's public runbook 'PostgreSQL Backups: WAL-G' (gitlab.com/gitlab-com/runbooks, MIT licence, Copyright GitLab, Inc.). Steps: 1. Stop the nightly batch jobs and put the target node into standby with the postgresql-standby Chef recipe. 2. List the full backups with wal-g backup-list and select the base backup BK-2026-11-30-NIGHTLY. 3. Verify the integrity of that base backup in the wal-g backup-push log before any restore. 4. Restore the base backup snapshot into the PostgreSQL data directory with wal-g backup-fetch. 5. Set restore_command to wal-g wal-fetch so that PostgreSQL will replay the transaction log (WAL) from the archive up to the failure point, as found in incident INC-2026-041. 6. Recovery completion: start PostgreSQL, confirm all 3 account records are present within 4 hours of the start of step 4, then restart the batch jobs.",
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
        document: "Payment-run failover runbook (R-03), version 1, published 2026-03-18. Owner: Outgoing payments platform lead (demo). Last tested: 2026-09-30. Failover to the secondary payment gateway tested on 30 Sep 2026; the payment run resumed within 25 minutes. Steps: 1. Pause the payment run. 2. Switch the route to the secondary gateway. 3. Resume the payment run and reconcile the batch totals.",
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
        document: "Identity recovery runbook (R-11), version 1, published 2026-05-04. Owner: Outgoing identity lead (demo). Last tested: 2026-10-07. Directory rebuild from the offline copy tested on 7 Oct 2026; the directory was restored in 2 hours 10 minutes. Steps: 1. Isolate the damaged directory servers. 2. Rebuild from the offline copy. 3. Reset the service account trust and confirm sign-in.",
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
        document: "Access removal record (REC-01), published 2026-12-01. Owner: Outgoing service desk (demo). Recorded: 2026-12-01. All 14 service accounts for the outgoing service were disabled on 1 Dec 2026, per the leaver list held by the outgoing provider. The leaver list was sent to the client on the same day.",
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
        document: "Credential rotation record (REC-02), published 2026-11-28. Owner: Outgoing security team (demo). Recorded: 2026-11-28. Rotation record only: 9 shared service credentials were rotated on 28 Nov 2026. No credential values are held or shown.",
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
        document: "Incident register extract (REC-03), published 2026-12-05. Owner: To be confirmed. Recorded: 2026-12-05. 3 incidents recorded in the last 90 days; 0 open at extract date; 1 major (Sev 2) incident closed on 14 Nov 2026. The full register is held by the outgoing provider and is not attached.",
        items: [{
          id: "incident-register",
          title: "Incident register extract",
          owner: "To be confirmed",
          recordedOn: "2026-12-05",
          quote: "3 incidents recorded in the last 90 days; 0 open at extract date; 1 major (Sev 2) incident closed on 14 Nov 2026.",
        }],
      },
    ],
  },
];

// Separate incident records the provider's evidence search also covers. INC-2026-041 holds the
// WAL-replay hotfix that was never merged into runbook R-07 v1 (call-graph step 5).
export const INCIDENTS = [
  {
    docId: "INC-2026-041",
    title: "Post-mortem: account record missing after a restore (WAL-replay hotfix)",
    recordedOn: "2026-06-12",
    document: "Incident post-mortem INC-2026-041, recorded 2026-06-12. Owner: Outgoing database operations (demo). Summary: during a restore on 11 Jun 2026, account record 103 was missing after the snapshot restore, because nightly snapshots are taken before the last transactions of the day. Root cause: transactions after the snapshot are held only in the transaction log (WAL). Hotfix: after the snapshot restore, replay the transaction log (WAL) from the archive up to the failure point, then confirm the account record count. Follow-up: this hotfix was not merged into runbook R-07.",
  },
];

/**
 * One version of one evidence item, as the provider serves it, with its hash.
 *
 * :param id: The item id, such as backup-restore.
 * :param version: The version number.
 * :return: {code, version, publishedOn, document, items} plus hash, or undefined when there is no such version.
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
