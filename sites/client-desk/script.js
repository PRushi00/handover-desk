// The client desk's page. Its checklist and cutover date are private to this browser: they
// are held here, shown here, and read only by this desk's own assistant and checks.
// Nothing on this page is sent to a partner site.

const CHECKLIST = {
  label: "Simulated demo data for the Handover Desk scenario. Kept in this browser only.",
  cutoverDate: "2027-01-31",
  items: [
    { id: "backup-restore", title: "Backup restore runbook", status: "awaiting evidence" },
    { id: "access-revocation", title: "Outgoing access revoked on or before cutover", status: "not yet checked" },
    { id: "credential-rotation", title: "Credential rotation record (record only, never a value)", status: "not yet checked" },
  ],
};

export class App {
  static page = {
    /**
     * This desk's checklist: private to the browser.
     *
     * :return: The checklist as plain data.
     */
    getChecklist() {
      // The cutover date is private (C30): checked in code, never given to the model.
      const { cutoverDate, ...shared } = CHECKLIST;
      return structuredClone(shared);
    },
  };
}

function text(tag, value, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) {
    node.className = className;
  }
  return node;
}

const list = document.querySelector("#checklist");
list.replaceChildren(
  text("p", CHECKLIST.label, "demo-label"),
  text("p", `Cutover date: ${CHECKLIST.cutoverDate}`),
  ...CHECKLIST.items.map((item) => text("li", `${item.title}: ${item.status}`)),
);
