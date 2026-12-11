// Synthetic demo case for the client desk's "Create handover" panel (step 0 of the scenario).
// Fictional bank and providers (organiser rule C23). Not served by any site: the frontend copies
// the pre-fill into the client code.
//
// Private fields (cutoverDate, acceptanceRules, exitTerms, accessLog) stay in the client's own
// browser (localStorage key handover-desk:v1). They never enter a prompt, URL, peer request or
// trace (spec C30). Only provider-sourced evidence text may go to a model.

export const CLIENT_DEMO = {
  label: "Simulated demo data for the Handover Desk scenario. Fictional bank and providers.",
  bank: "Northgate Savings Bank (fictional)",
  service: "Core backup and recovery service",
  outgoingProvider: { name: "Ridgeline IT Services (fictional)", origin: "https://handover-outgoing-provider.vercel.app" },
  incomingProvider: { name: "Keystone Managed Ops (fictional)", origin: "https://handover-incoming-provider.vercel.app" },
  requiredItems: [
    { id: "backup-restore", code: "R-07", critical: true },
    { id: "payment-failover", code: "R-03", critical: true },
    { id: "identity-recovery", code: "R-11", critical: true },
    { id: "access-removal", code: "REC-01", critical: true },
    { id: "credential-rotation", code: "REC-02", critical: false },
    { id: "incident-register", code: "REC-03", critical: false },
  ],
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
    ],
  },
};
