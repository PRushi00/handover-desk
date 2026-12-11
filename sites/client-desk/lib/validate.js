// The client's deterministic checks: "AI interprets. Code validates. Humans approve."
// Pure functions: no fetch, no DOM, no clock (the caller passes `now`). The private client
// fields are compared here and never copied into a result: reasons name the rule, never
// the private value (contract: ItemResult, Check; spec C30).
import { ITEMS, STATUS, hashVersion } from "./handover-contract.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PLACEHOLDER_OWNER = /^(to be confirmed|tbc|tbd|unknown|not stated|n\/a|none)\b/i;
const DAY_MS = 86400000;
const MIN_QUOTE = 20;

/**
 * Parse a YYYY-MM-DD date as UTC midnight, or null when it is not a real calendar date.
 *
 * :param text: The date text.
 * :return: Milliseconds since the epoch, or null.
 */
export function parseIsoDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ""));
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const back = new Date(time);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day ? time : null;
}

/**
 * The ways a document may write one date: 2026-11-20, 20 Nov 2026, 20 November 2026.
 */
function dateForms(iso) {
  const date = new Date(parseIsoDate(iso));
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  return [iso, `${day} ${month.slice(0, 3)} ${year}`, `${day} ${month} ${year}`];
}

function check(name, pass, passReason, failReason) {
  return { name, pass: Boolean(pass), reason: pass ? passReason : failReason };
}

/**
 * Check one item's evidence and decide its status. Never throws on bad input: a bad
 * extraction or a missing test simply fails its checks.
 *
 * :param input.served: The EvidenceVersion as fetched, with fetchedAt and sourceOrigin.
 * :param input.extraction: The model's (or recorded) Extraction for that version.
 * :param input.testRun: The incoming TestRun for this code and version, or null.
 * :param input.privateRules: The client's private block: cutoverDate, acceptanceRules, accessLog.
 * :param input.now: The check time (Date or ms).
 * :param input.exception: A HandoverException for this item, or null.
 * :param input.extractionMode: "model" or "recorded".
 * :return: An ItemResult.
 */
export async function checkItem({ served, extraction, testRun = null, privateRules, now, exception = null, extractionMode = "model" }) {
  const item = ITEMS.find((entry) => entry.code === served?.code);
  if (!item) {
    throw new Error(`Unknown evidence code ${served?.code}.`); // a programming error, not visitor input
  }
  const document = String(served.document ?? "");
  const x = extraction ?? {};
  const today = Math.floor(new Date(now).getTime() / DAY_MS) * DAY_MS;
  const { fetchedAt, sourceOrigin, ...payload } = served; // provenance is stored beside the payload, not hashed
  const hash = await hashVersion(payload);
  const quote = typeof x.source_quote === "string" ? x.source_quote.trim() : "";
  const owner = typeof x.owner === "string" ? x.owner.trim() : "";
  const date = parseIsoDate(x.last_tested);
  const cutover = parseIsoDate(privateRules?.cutoverDate);
  const maxAge = Number(privateRules?.acceptanceRules?.maxTestAgeDays);

  const checks = [
    check("integrity", hash === served.hash, "The text matches its published hash.", "The text does not match its published hash."),
    check("matchesVersion", x.id === item.id && x.version === served.version, "The reading is for this item and version.", "The reading names another item or version."),
    check("quoteVerbatim", quote.length >= MIN_QUOTE && document.includes(quote), "The quote appears word for word in the provider's text.", "The quote is not found word for word in the provider's text."),
    check("dateValid", date !== null && date <= today, "The date is a real date, not in the future.", "The date is missing, not a real date, or in the future."),
    check("dateInSource", date !== null && dateForms(x.last_tested).some((form) => document.includes(form)), "The date appears in the provider's text.", "The date does not appear in the provider's text."),
    check("recent", date !== null && Number.isFinite(maxAge) && (today - date) / DAY_MS <= maxAge, "The date is within the client's limit.", "The date is older than the client's limit."),
    check("beforeCutover", date !== null && cutover !== null && date <= cutover, "The date is before the cutover.", "The date is not before the cutover."),
    check("ownerNamed", owner !== "" && !PLACEHOLDER_OWNER.test(owner) && document.includes(owner), "The provider's text names an owner.", "The provider's text names no owner."),
  ];
  const evidence = checks.every((entry) => entry.pass);

  let second = null;
  let run = null;
  if (item.kind === "runbook") {
    run = testRun && testRun.code === item.code && testRun.runbookVersion === served.version
      ? { result: testRun.result, failedStep: testRun.failedStep ?? null, versionHash: testRun.versionHash, testedOn: testRun.testedOn, runbookVersion: testRun.runbookVersion }
      : null;
    const bound = run !== null && run.versionHash === hash;
    second = check(
      "independentTest",
      bound && run.result === "pass",
      "The incoming provider's test passed on this exact version.",
      !run ? "No incoming test run for this version yet."
        : !bound ? "The incoming test was run on different text, so it does not count."
          : `The incoming provider's test failed at "${run.failedStep}".`,
    );
  } else if (item.id === "access-removal") {
    const confirmed = date !== null && (privateRules?.accessLog ?? []).some((entry) => entry.confirms === item.id && (parseIsoDate(entry.date) ?? -1) >= date);
    second = check("clientRecord", confirmed, "The client's own records confirm it.", "No client record confirms it yet.");
  }
  if (second) {
    checks.push(second);
  }

  const status = evidence && second?.pass ? STATUS.VERIFIED : evidence ? STATUS.EVIDENCE : STATUS.CLAIM;
  const passes = item.critical ? status === STATUS.VERIFIED : status !== STATUS.CLAIM || Boolean(exception);
  return {
    id: item.id,
    code: item.code,
    critical: item.critical,
    version: served.version,
    hash,
    status,
    passes,
    needsException: !item.critical && status === STATUS.CLAIM && !exception,
    checks,
    testRun: run,
    provenance: { sourceOrigin, fetchedAt, version: served.version, hash },
    quote,
    extractionMode,
  };
}

/**
 * Whether the handover can be approved: every required item has a passing result.
 *
 * :param results: ItemResults keyed by item id.
 * :return: {ready, blocking: [{id, code, reason}]}.
 */
export function readiness(results) {
  const blocking = [];
  for (const item of ITEMS) {
    const result = results?.[item.id];
    if (!result) {
      blocking.push({ id: item.id, code: item.code, reason: "Not checked yet." });
    } else if (!result.passes) {
      // The independent test (the drill) is the real blocker when it failed, so name it first.
      const failed = result.checks.find((entry) => !entry.pass && entry.name === "independentTest") ?? result.checks.find((entry) => !entry.pass);
      blocking.push({
        id: item.id,
        code: item.code,
        reason: result.needsException
          ? `${result.status}: accept it as a named exception or ask for better evidence.`
          : `${result.status}, needs ${item.critical ? STATUS.VERIFIED : STATUS.EVIDENCE}. ${failed ? failed.reason : ""}`.trim(),
      });
    }
  }
  return { ready: blocking.length === 0, blocking };
}
