// The items a client may request a correction for. Only these can be requested through the
// write window (createRequest checks this list). Titles are shown in the window.
// Its own module with no imports, so the write window loads it in one small request.
export const ITEMS = {
  "backup-restore": {
    title: "Backup restore runbook",
    owner: "Outgoing service lead (demo)",
  },
};
