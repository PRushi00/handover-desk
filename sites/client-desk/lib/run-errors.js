// Shows why the runtime stopped a network, a partner call or a request (failed validation,
// a denied origin, a composition cycle, a budget limit) in a visible alert list. It only reads
// the runtime's own trace, so every message is the runtime's own text.

export class RunErrors {
  /**
   * The stop reason one trace event carries, or null.
   *
   * :param ev: A TraceBus event.
   * :return: The text to show, or null when the event is not a stop.
   */
  static reasonOf(ev) {
    if (ev.phase === "note" && ev.kind === "composition_limit") {
      return `Stopped: ${ev.reason}.`;
    }
    // A partner already in this request's call chain is not offered again: a cycle.
    if (ev.phase === "note" && ev.kind === "composition_skip") {
      return `Stopped: composition cycle, ${ev.target} is ${ev.reason}.`;
    }
    if (ev.phase !== "end") {
      return null;
    }
    if (ev.status === "error" && ev.error) {
      return `Stopped: ${ev.error}`;
    }
    // The runtime returns a skipped partner call (cycle, depth, budget) as a tool result.
    if (ev.kind === "tool" && /^Skipped /.test(ev.resultPreview || "")) {
      return `Stopped: ${ev.resultPreview}`;
    }
    return null;
  }

  /**
   * Add the alert list to root and fill it from the trace.
   *
   * :param trace: The runtime's TraceBus.
   * :param root: The element to put the list in.
   * :return: The list element.
   */
  static mount(trace, root) {
    const box = document.createElement("div");
    box.className = "run-errors";
    box.setAttribute("role", "alert");
    box.hidden = true;
    const title = document.createElement("strong");
    title.textContent = "Stopped by the runtime";
    const list = document.createElement("ul");
    box.append(title, list);
    root.prepend(box);
    const seen = new Set();
    trace.addEventListener("event", (event) => {
      const reason = RunErrors.reasonOf(event.detail);
      if (!reason || seen.has(reason)) {
        return;
      }
      seen.add(reason);
      const item = document.createElement("li");
      item.textContent = reason;
      list.append(item);
      box.hidden = false;
    });
    return box;
  }
}
