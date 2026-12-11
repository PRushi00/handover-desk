// The incoming provider's recovery drill (contract: DrillPlan -> DrillResult). Server side.
//
// Authorisation is the outgoing provider's signature, not CORS: a plan runs only for a version
// whose EvidenceManifest verifies against the outgoing key PINNED in this site's own config
// (lib/pinned-keys.js; nothing is fetched at drill time), whose document hashes to
// manifest.docHash, and whose steps equal compileDrillPlan(document) with exact spans.
//
// The drill runs on a fresh `new DatabaseSync(":memory:")` per request, closed after: no disk,
// no shared state. Only the allow-listed operations below exist; every SQL string is a fixed
// literal with bound parameters. No SQL ever comes from the request.
// Label: DRILL_ENVIRONMENT (a controlled drill on a disposable test database, not production).
import { DatabaseSync } from "node:sqlite";
import { DRILL_ENVIRONMENT, DRILL_LIMITS, DRILL_OPS, KEY_IDS, canonicalJson, compileDrillPlan, normaliseText, sha256Hex, signPayload, verifyPayload } from "./handover-contract.js";
import { OUTGOING_PINS } from "./pinned-keys.js";

// The synthetic test database: backup BK-2026-11-30-NIGHTLY holds a snapshot of accounts 101
// and 102; account 103 was written after the snapshot and exists only in the transaction log.
const BACKUP_ID = "BK-2026-11-30-NIGHTLY";
const SNAPSHOT = [[101, 2500], [102, 1800]];
const TX_LOG = [[1, 103, 950]];
const CHECKSUM = SNAPSHOT.map(([id, balance]) => `${id}:${balance}`).join(",");

const ARG_RULES = {
  SELECT_BACKUP: (args) => keysOnly(args, ["backupId"]) && typeof args.backupId === "string" && /^BK-[0-9A-Z-]{1,32}$/.test(args.backupId),
  VERIFY_INTEGRITY: (args) => keysOnly(args, []),
  RESTORE_SNAPSHOT: (args) => keysOnly(args, []),
  APPLY_TX_LOG: (args) => keysOnly(args, []),
  ASSERT_ROW_COUNT: (args) => keysOnly(args, ["expected"]) && Number.isInteger(args.expected) && args.expected >= 0 && args.expected <= 1000,
};

function keysOnly(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => key in value);
}

function refuse(status, reason, field) {
  return { status, body: { ok: false, reason, ...(field ? { field } : {}) } };
}

/**
 * Check the plan's shape (400 names the field). No SQL, no unknown keys.
 */
export function checkShape(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return refuse(400, "The body is a DrillPlan JSON object.", "body");
  const allowed = ["kind", "schemaVersion", "code", "runbookVersion", "versionHash", "document", "signedManifest", "steps"];
  const extra = Object.keys(plan).find((key) => !allowed.includes(key));
  if (extra) return refuse(400, `Unknown field "${extra}".`, extra);
  if (plan.kind !== "drill-plan" || plan.schemaVersion !== 1) return refuse(400, 'kind is "drill-plan" and schemaVersion is 1.', "kind");
  if (plan.code !== "R-07") return refuse(400, "The drill covers runbook R-07 only.", "code");
  if (!Number.isInteger(plan.runbookVersion) || plan.runbookVersion < 1 || plan.runbookVersion > 99) return refuse(400, "runbookVersion is a whole number from 1.", "runbookVersion");
  if (typeof plan.versionHash !== "string" || !/^[0-9a-f]{64}$/.test(plan.versionHash)) return refuse(400, "versionHash is 64 lowercase hex characters.", "versionHash");
  if (typeof plan.document !== "string" || plan.document.length < 1 || plan.document.length > 8000) return refuse(400, "document is the signed version's text (1 to 8000 characters).", "document");
  const signed = plan.signedManifest;
  if (!signed || typeof signed !== "object" || !signed.manifest || !signed.signature) return refuse(400, "signedManifest {manifest, signature} is required.", "signedManifest");
  if (!Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > DRILL_LIMITS.maxSteps) return refuse(400, `steps is a list of 1 to ${DRILL_LIMITS.maxSteps}.`, "steps");
  for (const [index, step] of plan.steps.entries()) {
    const at = `steps[${index}]`;
    if (!keysOnly(step, ["op", "args", "source"])) return refuse(400, `${at} has exactly op, args and source.`, at);
    if (!DRILL_OPS.includes(step.op)) return refuse(400, `${at}.op "${String(step.op).slice(0, 40)}" is not an allow-listed operation (${DRILL_OPS.join(", ")}). No raw SQL is accepted.`, `${at}.op`);
    if (!ARG_RULES[step.op](step.args)) return refuse(400, `${at}.args do not fit ${step.op}.`, `${at}.args`);
    const source = step.source;
    if (!keysOnly(source, ["start", "end", "quote"]) || !Number.isInteger(source.start) || !Number.isInteger(source.end) || typeof source.quote !== "string") {
      return refuse(400, `${at}.source is {start, end, quote}.`, `${at}.source`);
    }
  }
  return null;
}

/**
 * Authorise the plan: pinned outgoing signature (403), hashes (409), spans and the runbook's
 * own steps (422).
 */
export async function authorise(plan, pins = OUTGOING_PINS) {
  const { manifest, signature } = plan.signedManifest;
  const verified = await verifyPayload(pins, manifest, signature);
  if (!verified.ok) return refuse(403, `Not authorised: ${verified.reason}`, "signedManifest");
  if (manifest.kind !== "evidence-manifest" || manifest.code !== plan.code || manifest.version !== plan.runbookVersion) {
    return refuse(409, "The signed manifest is for another runbook or version.", "signedManifest");
  }
  if (plan.versionHash !== manifest.hash) return refuse(409, "versionHash differs from the signed manifest's hash.", "versionHash");
  if ((await sha256Hex(plan.document)) !== manifest.docHash) return refuse(409, "The document differs from the signed text (docHash).", "document");
  for (const [index, step] of plan.steps.entries()) {
    const { start, end, quote } = step.source;
    if (start < 0 || end <= start || end > plan.document.length || normaliseText(plan.document.slice(start, end)) !== normaliseText(quote)) {
      return refuse(422, `steps[${index}].source does not match the signed document at ${start}..${end}.`, `steps[${index}].source`);
    }
  }
  const own = compileDrillPlan(plan.document).map(({ op, args, source }) => ({ op, args, start: source.start, end: source.end }));
  const sent = plan.steps.map(({ op, args, source }) => ({ op, args, start: source.start, end: source.end }));
  if (canonicalJson(own) !== canonicalJson(sent)) {
    return refuse(422, "The plan differs from the runbook's own steps: each operation must be the one its cited step states, none added, dropped or reordered.", "steps");
  }
  if (!own.some((step) => step.op === "ASSERT_ROW_COUNT")) {
    return refuse(422, "The runbook states no record-count check, so a drill cannot show recovery.", "steps");
  }
  return null;
}

/**
 * Run the plan on a fresh in-memory database. Fixed SQL only.
 *
 * :return: {result, failure, log, assertions}
 */
export function execute(steps, started = Date.now()) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE backup_catalog (backup_id TEXT PRIMARY KEY, checksum TEXT NOT NULL);
      CREATE TABLE snapshot (account_id INTEGER PRIMARY KEY, balance INTEGER NOT NULL);
      CREATE TABLE tx_log (seq INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, balance INTEGER NOT NULL);
      CREATE TABLE accounts (account_id INTEGER PRIMARY KEY, balance INTEGER NOT NULL);`);
    db.prepare("INSERT INTO backup_catalog VALUES (?, ?)").run(BACKUP_ID, CHECKSUM);
    const snap = db.prepare("INSERT INTO snapshot VALUES (?, ?)");
    SNAPSHOT.forEach((row) => snap.run(...row));
    const log = db.prepare("INSERT INTO tx_log VALUES (?, ?, ?)");
    TX_LOG.forEach((row) => log.run(...row));

    const count = () => db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
    const state = { selected: null, verified: false, restored: false };
    const entries = [];
    const assertions = [];
    let failure = null;
    for (const [index, step] of steps.entries()) {
      if (Date.now() - started > DRILL_LIMITS.timeoutMs) {
        throw Object.assign(new Error("timeout"), { code: "DRILL_TIMEOUT" });
      }
      const number = index + 1;
      const fail = (reason, detail) => { failure = { step: number, op: step.op, reason, detail }; };
      if (step.op === "SELECT_BACKUP") {
        const row = db.prepare("SELECT backup_id FROM backup_catalog WHERE backup_id = ?").get(step.args.backupId);
        if (row) state.selected = row.backup_id; else fail("no_backup_selected", `Backup ${step.args.backupId} is not in the test catalog.`);
      } else if (step.op === "VERIFY_INTEGRITY") {
        if (!state.selected) fail("no_backup_selected", "Integrity cannot be checked before a backup is selected.");
        else {
          const sum = db.prepare("SELECT group_concat(account_id || ':' || balance, ',') AS s FROM (SELECT * FROM snapshot ORDER BY account_id)").get().s;
          const want = db.prepare("SELECT checksum FROM backup_catalog WHERE backup_id = ?").get(state.selected).checksum;
          if (sum === want) state.verified = true; else fail("integrity_failed", "The snapshot does not match the backup checksum.");
        }
      } else if (step.op === "RESTORE_SNAPSHOT") {
        if (!state.selected) fail("no_backup_selected", "Nothing to restore: no backup selected.");
        else if (!state.verified) fail("step_order", "The snapshot is restored before its integrity was verified.");
        else { db.exec("INSERT INTO accounts SELECT account_id, balance FROM snapshot"); state.restored = true; }
      } else if (step.op === "APPLY_TX_LOG") {
        if (!state.restored) fail("step_order", "The transaction log is replayed before the snapshot was restored.");
        else db.exec("INSERT OR REPLACE INTO accounts SELECT account_id, balance FROM tx_log ORDER BY seq");
      } else if (step.op === "ASSERT_ROW_COUNT") {
        const actual = count();
        const pass = actual === step.args.expected;
        assertions.push({ step: number, expected: step.args.expected, actual, pass });
        if (!pass) {
          const missing = db.prepare("SELECT account_id AS id FROM snapshot UNION SELECT account_id FROM tx_log EXCEPT SELECT account_id FROM accounts ORDER BY 1").all().map((row) => row.id);
          fail(actual < step.args.expected ? "missing_record" : "integrity_failed", actual < step.args.expected
            ? `Expected ${step.args.expected} account records, found ${actual}: record ${missing.join(", ")} is missing. The plan restores the snapshot but never replays the transaction log.`
            : `Expected ${step.args.expected} account records, found ${actual}.`);
        }
      }
      entries.push({ step: number, op: step.op, source: { start: step.source.start, end: step.source.end }, ok: !failure, rows: count() });
      if (failure) break;
    }
    return { result: failure ? "fail" : "pass", failure, log: entries, assertions };
  } finally {
    db.close();
  }
}

/** What the incoming provider asks for when a drill fails (call-graph step 3). */
export function evidenceRequestFor(plan, failure, steps) {
  if (!failure) return null;
  const replayed = steps.some((step) => step.op === "APPLY_TX_LOG");
  const need = failure.reason === "missing_record" && !replayed
    ? "Procedure for transaction-log replay after snapshot restore"
    : `Procedure that makes step ${failure.step} (${failure.op}) of ${plan.code} succeed`;
  return { kind: "evidence-request", code: plan.code, runbookVersion: plan.runbookVersion, versionHash: plan.versionHash, need, failedOp: failure.op };
}

/**
 * The whole drill: shape, authorisation, run, signed result.
 *
 * :param plan: The parsed DrillPlan.
 * :param options.keyJson: The incoming private JWK as JSON text (Vercel env INCOMING_SIGNING_KEY).
 * :param options.pins: Pinned outgoing keys (tests pass their own).
 * :param options.now: Clock in ms.
 * :return: {status, body}: 200 DrillResult, or a refusal.
 */
export async function runDrill(plan, { keyJson = process.env.INCOMING_SIGNING_KEY, pins = OUTGOING_PINS, now = Date.now } = {}) {
  const started = Date.now(); // the real clock bounds the run; now() only stamps ranAt
  const shape = checkShape(plan);
  if (shape) return shape;
  const denied = await authorise(plan, pins);
  if (denied) return denied;
  if (!keyJson) return refuse(503, "The drill's signing key is not configured, so no result can be signed.");
  let ran;
  try {
    ran = execute(plan.steps, started);
  } catch (error) {
    if (error.code === "DRILL_TIMEOUT") return refuse(504, `The drill ran over ${DRILL_LIMITS.timeoutMs / 1000} s and was stopped.`);
    throw error;
  }
  const ranAt = new Date(now()).toISOString();
  const result = {
    kind: "drill-result",
    schemaVersion: 1,
    label: DRILL_ENVIRONMENT,
    code: plan.code,
    runbookVersion: plan.runbookVersion,
    versionHash: plan.versionHash,
    ranAt,
    result: ran.result,
    failure: ran.failure,
    log: ran.log,
    assertions: ran.assertions,
    evidenceRequest: evidenceRequestFor(plan, ran.failure, plan.steps),
  };
  result.signature = await signPayload(JSON.parse(keyJson), KEY_IDS.incoming, result, ranAt);
  return { status: 200, body: result };
}
