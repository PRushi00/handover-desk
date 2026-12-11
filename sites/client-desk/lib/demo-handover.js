// Synthetic demo case for the client desk's "Create handover" panel (step 0 of the scenario).
// Fictional bank and providers (organiser rule C23). The page pre-fills it and it stays
// editable. Shape: the contract's ClientHandover (the working fields start empty).
//
// Private fields (cutoverDate, acceptanceRules, exitTerms, accessLog) stay in the client's own
// browser (localStorage key handover-desk:v1). They never enter a prompt, URL, peer request or
// trace (spec C30). validate.js compares them in code; only provider-sourced text may go to a model.
import { ITEMS, ORIGINS } from "./handover-contract.js";

export const CLIENT_DEMO = Object.freeze({
  label: "Simulated demo data for the Handover Desk scenario. Fictional bank and providers.",
  bank: "Northgate Savings Bank (fictional)",
  service: "Core backup and recovery service",
  outgoing: { name: "Ridgeline IT Services (fictional)", origin: ORIGINS.outgoing },
  incoming: { name: "Keystone Managed Ops (fictional)", origin: ORIGINS.incoming },
  requiredItems: ITEMS.map(({ id, code, critical }) => ({ id, code, critical })),
  private: {
    cutoverDate: "2027-01-31",
    acceptanceRules: {
      maxTestAgeDays: 180,
      ageMeasuredFrom: "the acceptance check date",
      criticalNeedsVerified: true,
      nonCriticalException: "a named exception, confirmed by the client and listed on the receipt",
    },
    exitTerms: "Demo term: the outgoing provider keeps read-only access for 30 days after cutover.",
    accessLog: [
      { date: "2026-12-01", entry: "Leaver list received from the outgoing provider (demo)" },
      { date: "2026-12-02", entry: "Client sign-in review: no sign-ins by the outgoing service accounts since the leaver date (demo)", confirms: "access-removal" },
    ],
  },
});
