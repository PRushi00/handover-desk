// The outgoing provider's evidence search (contract: EvidenceSearchResult): a ranked BM25
// search over sentence passages of runbook R-07 v1 and the separate incident record
// INC-2026-041. Every result cites the exact passage: document.slice(start, end) === text,
// with the document's SHA-256. Matching is on normalised words; the passage text is never
// rewritten. Synthetic demo data (C23).
import { EVIDENCE, INCIDENTS, DEMO_LABEL } from "./evidence.js";
import { normaliseText, sha256Hex } from "./handover-contract.js";

const STOP = new Set("a an and are as at be by for from in into is it of on or the then this that to up with".split(" "));
const K1 = 1.2;
const B = 0.75;

/** Words for ranking: normalised, stop words dropped, a light plural/-ing/-ed stem. */
export function terms(text) {
  return normaliseText(text).split(" ").filter((word) => word && !STOP.has(word))
    .map((word) => (word.length > 4 ? word.replace(/(ing|ed|es|s)$/, "") : word));
}

/** Sentence passages with exact offsets. */
function passages(document) {
  const out = [];
  const pattern = /[^.;]+[.;]?/g;
  for (const match of document.matchAll(pattern)) {
    const lead = match[0].length - match[0].trimStart().length;
    const text = match[0].trim();
    if (terms(text).length >= 3) {
      out.push({ start: match.index + lead, end: match.index + lead + text.length, text });
    }
  }
  return out;
}

async function corpus() {
  const r07 = EVIDENCE.find((item) => item.code === "R-07").versions.find((entry) => entry.version === 1);
  const docs = [{ docId: "R-07", version: 1, document: r07.document }, ...INCIDENTS.map((entry) => ({ docId: entry.docId, version: null, document: entry.document }))];
  const out = [];
  for (const doc of docs) {
    const docHash = await sha256Hex(doc.document);
    for (const passage of passages(doc.document)) {
      out.push({ ...doc, docHash, passage, words: terms(passage.text) });
    }
  }
  return out;
}

/**
 * Ranked search. Refusals are returned.
 *
 * :param q: The query, 3..200 characters.
 * :param limit: 1..5, default 3.
 * :return: {status, body}: 200 EvidenceSearchResult, or 400 {ok: false, reason, field}.
 */
export async function searchEvidence(q, limit = 3) {
  const query = typeof q === "string" ? q.trim() : "";
  if (query.length < 3 || query.length > 200) {
    return { status: 400, body: { ok: false, reason: "The query is 3 to 200 characters.", field: "q" } };
  }
  const max = limit === undefined || limit === "" ? 3 : Number(limit);
  if (!Number.isInteger(max) || max < 1 || max > 5) {
    return { status: 400, body: { ok: false, reason: "The limit is a whole number from 1 to 5.", field: "limit" } };
  }
  const rows = await corpus();
  const wanted = [...new Set(terms(query))];
  const avg = rows.reduce((sum, row) => sum + row.words.length, 0) / rows.length;
  const scored = rows.map((row) => {
    let score = 0;
    for (const word of wanted) {
      const tf = row.words.filter((entry) => entry === word).length;
      if (!tf) continue;
      const df = rows.filter((entry) => entry.words.includes(word)).length;
      const idf = Math.log(1 + (rows.length - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (row.words.length / avg))));
    }
    return { row, score };
  }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score).slice(0, max);
  return {
    status: 200,
    body: {
      label: DEMO_LABEL,
      query,
      results: scored.map(({ row, score }) => ({ docId: row.docId, version: row.version, docHash: row.docHash, score: Math.round(score * 1000) / 1000, passage: { ...row.passage } })),
    },
  };
}
