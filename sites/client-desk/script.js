// The client desk's page. All state and rules live in lib/desk.js (the one page object the
// buttons, the keyless driver and the assistant's actions share). The private terms stay in
// this browser: they are held in localStorage, checked in code, and never sent.
// frontend-agent owns the rendering below; keep App.page = desk.
import { desk } from "./lib/desk.js";

export class App {
  static page = desk;
}

function text(tag, value, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) {
    node.className = className;
  }
  return node;
}

export function render() {
  const summary = desk.summary();
  const list = document.querySelector("#checklist");
  list.replaceChildren(
    text("p", summary.label, "demo-label"),
    text("p", `Handover ${summary.handoverId}: ${summary.service}. ${summary.organisations.client}; outgoing ${summary.organisations.outgoing}; incoming ${summary.organisations.incoming}.`),
    ...summary.items.map((item) => text("li", `${item.code} ${item.id}: ${item.status}${item.version ? ` (v${item.version})` : ""}${item.passes ? ", passes" : ""}`)),
  );
}

if (typeof document !== "undefined") {
  render();
}
