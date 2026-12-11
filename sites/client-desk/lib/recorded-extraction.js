// Recorded extraction: what a model returned for each provider document, saved so the
// keyless path can run all six steps without a key. Shown as "Recorded extraction (no key
// used)". It gets no free pass: validate.js checks every quote and date against the
// document fetched live from the provider, exactly as it checks a live model reading.
// Synthetic demo data (C23). Keyed "<code>@v<version>"; fields as the contract's Extraction.
import { RECORDED_EXTRACTION_LABEL } from "./handover-contract.js";

export { RECORDED_EXTRACTION_LABEL };

export const RECORDED_EXTRACTIONS = Object.freeze({
  "R-07@v1": {"id":"backup-restore","version":1,"last_tested":"2025-10-14","owner":"Outgoing service lead (demo)","status":"tested","source_quote":"Restore tested on the staging copy; a full restore takes about 4 hours."},
  "R-07@v2": {"id":"backup-restore","version":2,"last_tested":"2026-11-20","owner":"Outgoing service lead (demo)","status":"tested","source_quote":"Restore re-tested on 20 Nov 2026 against the current backup set; completed in 3 hours 40 minutes."},
  "R-03@v1": {"id":"payment-failover","version":1,"last_tested":"2026-09-30","owner":"Outgoing payments platform lead (demo)","status":"tested","source_quote":"Failover to the secondary payment gateway tested on 30 Sep 2026; the payment run resumed within 25 minutes."},
  "R-11@v1": {"id":"identity-recovery","version":1,"last_tested":"2026-10-07","owner":"Outgoing identity lead (demo)","status":"tested","source_quote":"Directory rebuild from the offline copy tested on 7 Oct 2026; the directory was restored in 2 hours 10 minutes."},
  "REC-01@v1": {"id":"access-removal","version":1,"last_tested":"2026-12-01","owner":"Outgoing service desk (demo)","status":"recorded","source_quote":"All 14 service accounts for the outgoing service were disabled on 1 Dec 2026, per the leaver list held by the outgoing provider."},
  "REC-02@v1": {"id":"credential-rotation","version":1,"last_tested":"2026-11-28","owner":"Outgoing security team (demo)","status":"recorded","source_quote":"Rotation record only: 9 shared service credentials were rotated on 28 Nov 2026. No credential values are held or shown."},
  "REC-03@v1": {"id":"incident-register","version":1,"last_tested":"2026-12-05","owner":"To be confirmed","status":"recorded","source_quote":"3 incidents recorded in the last 90 days; 0 open at extract date; 1 major (Sev 2) incident closed on 14 Nov 2026."},
});

/**
 * The recorded extraction for one served version, or null when none was recorded.
 *
 * :param code: The item code, such as R-07.
 * :param version: The version number.
 * :return: A copy of the Extraction, or null.
 */
export function recordedExtraction(code, version) {
  const found = RECORDED_EXTRACTIONS[`${code}@v${version}`];
  return found ? structuredClone(found) : null;
}
