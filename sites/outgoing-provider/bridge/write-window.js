// The one write this provider shares with other agent sites: a corrective request for its
// evidence. It runs in a window on this provider's origin, which the visitor sees and
// confirms. The window shows the exact destination and arguments (spec 3.1, C38).
// The calling assistant gets a reference and what was done, never what the visitor typed.
//
// The request is stored on this origin's own API, so a later read on this origin can see
// it. A static host with no API would keep the change only in this window.
// items.js, not runbook-store.js: the store pulls about 75 KB of modules this window never uses.
import { ITEMS } from "../lib/items.js";
const ITEMS_FOR_WINDOW = Object.fromEntries(Object.entries(ITEMS).map(([id, item]) => [id, item.title]));

export class WriteWindow {
  // Exact origins allowed to make this request. Never "*".
  static CALLERS = [
    "http://127.0.0.1:8080",
    "https://handover-client-desk.vercel.app",
  ];

  static SITE_NAME = "Ridgeline IT Services";

  static CONFIRM_LABEL = "Send the request to the provider";

  static API = new URL("../api/requests", import.meta.url);

  // In the confirmation window (not the hidden bridge frame), the stylesheet starts loading
  // as soon as this module runs, not after the request arrives.
  static head = window.opener && window.top === window ? WriteWindow.addHead() : null;

  // The visitor's own details. The assistant never sees them.
  static FIELDS = [
    {
      name: "requester",
      label: "Your name",
      type: "text",
      autocomplete: "name",
      maxLength: 80,
    },
  ];

  /**
   * Describe the shared write.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "request_runbook_update",
      description: "Ask the outgoing provider to correct its runbook evidence for one item. A window opens on the provider's own site, where the visitor checks the exact request and types their own name. Call it only when the client asks. Never ask the visitor for names or contact details. It returns a reference such as REQ-XXXXXX once the visitor confirms, or ok false with the reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: WriteWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["itemId"],
        properties: {
          itemId: {
            type: "string",
            enum: ["backup-restore"],
            description: "The item id from the runbook evidence: backup-restore.",
          },
          note: {
            type: "string",
            maxLength: 200,
            description: "A short note on what needs correcting.",
          },
        },
      },
      execute: WriteWindow.start,
    };
  }

  /**
   * Check the request, then ask the visitor in this window.
   *
   * :param args: The validated request.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result.
   */
  static start(args, context) {
    if (!Object.hasOwn(ITEMS_FOR_WINDOW, args.itemId)) {
      return { ok: false, reason: `Unknown item "${args.itemId}".` };
    }
    const state = {
      request: { itemId: args.itemId, note: String(args.note ?? "") },
      caller: WriteWindow.hostOf(context?.callerOrigin),
      done: false,
    };
    return new Promise(WriteWindow.showForm.bind(null, state));
  }

  static showForm(state, resolve) {
    state.resolve = resolve;
    document.title = `Confirm the request: ${WriteWindow.SITE_NAME} (fictional)`;
    // The form shows once the site's stylesheet has loaded (or failed), never unstyled.
    (WriteWindow.head ??= WriteWindow.addHead()).then(() => WriteWindow.renderForm(state));
  }

  static renderForm(state) {
    const main = WriteWindow.element("main", "", "write-window");
    main.append(
      WriteWindow.element("h1", "Request corrected runbook evidence"),
      WriteWindow.element("p", `The assistant on ${state.caller} asks on behalf of a client. Check the request below. Type your name here, not in the chat. When you confirm, the chat gets only a reference.`),
      WriteWindow.summary(state),
      WriteWindow.form(state, main),
    );
    document.body.replaceChildren(WriteWindow.header(), main);
    state.form.elements.requester.focus();
  }

  // The vendored bridge page has no viewport meta or stylesheet, so this window adds its own.
  static addHead() {
    const viewport = document.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    const loaded = new Promise((done) => { sheet.onload = done; sheet.onerror = done; });
    document.head.append(viewport, sheet);
    return loaded;
  }

  // The same masthead as the provider's home page.
  static header() {
    const header = WriteWindow.element("header", "", "masthead");
    const inner = WriteWindow.element("div", "", "masthead-inner");
    const brand = WriteWindow.element("p", WriteWindow.SITE_NAME, "brand");
    const mark = WriteWindow.element("span", "", "brand-mark");
    mark.setAttribute("aria-hidden", "true");
    brand.prepend(mark);
    inner.append(brand, WriteWindow.element("p", "Fictional provider, demo only", "fictional"));
    header.append(inner);
    return header;
  }

  /**
   * The exact request: destination and arguments, as the bridge sends them.
   */
  static summary(state) {
    const card = WriteWindow.element("section", "", "panel");
    card.setAttribute("aria-label", "What you are confirming");
    card.append(
      WriteWindow.element("p", `Destination: ${new URL(WriteWindow.API).origin}/api/requests (POST)`),
      WriteWindow.element("p", `Item: ${ITEMS_FOR_WINDOW[state.request.itemId]}`),
      WriteWindow.element("p", `Note from the client: ${state.request.note || "(none)"}`),
      WriteWindow.element("p", "Effect: the provider receives a request. Its runbook changes only after the provider publishes a new version."),
    );
    const details = document.createElement("details");
    const label = WriteWindow.element("summary", "Technical details");
    const pre = WriteWindow.element("pre", JSON.stringify({ itemId: state.request.itemId, note: state.request.note }, null, 2));
    details.append(label, pre);
    card.append(details);
    return card;
  }

  static form(state, main) {
    const form = WriteWindow.element("form", "", "panel");
    form.noValidate = true;
    state.form = form;
    const fieldset = WriteWindow.element("fieldset", "", "fields");
    fieldset.append(WriteWindow.element("legend", "Your details"));
    for (const field of WriteWindow.FIELDS) {
      const wrap = WriteWindow.element("div", "", "field");
      const label = WriteWindow.element("label", field.label);
      label.htmlFor = `write-${field.name}`;
      const input = document.createElement("input");
      input.id = `write-${field.name}`;
      input.name = field.name;
      input.type = field.type;
      input.autocomplete = field.autocomplete;
      input.maxLength = field.maxLength;
      input.required = true;
      wrap.append(label, input);
      fieldset.append(wrap);
    }
    const confirm = WriteWindow.element("button", WriteWindow.CONFIRM_LABEL, "button primary");
    confirm.type = "submit";
    const cancel = WriteWindow.element("button", "Cancel", "button");
    cancel.type = "button";
    const actions = WriteWindow.element("div", "", "actions");
    actions.append(confirm, cancel);
    form.append(fieldset, actions);
    form.addEventListener("submit", WriteWindow.submit.bind(null, state, main));
    cancel.addEventListener("click", WriteWindow.cancel.bind(null, state, main));
    return form;
  }

  static async submit(state, main, event) {
    event.preventDefault();
    if (state.done) {
      return;
    }
    const requester = state.form.elements.requester.value.trim();
    if (!requester) {
      state.form.elements.requester.focus();
      return;
    }
    state.done = true;
    try {
      const response = await fetch(WriteWindow.API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.request),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.reason || `The provider answered ${response.status}.`);
      }
      main.replaceChildren(WriteWindow.element("section", `Request ${result.reference} was sent. This window can close.`, "panel"));
      state.resolve({
        ok: true,
        reference: result.reference,
        summary: `Corrective request ${result.reference} for ${ITEMS_FOR_WINDOW[state.request.itemId]} was sent. The provider must publish a new version before it can be read.`,
        note: "The visitor confirmed the request in the provider's window and typed their own details there.",
      });
    } catch (error) {
      main.replaceChildren(WriteWindow.element("section", `The request was not sent: ${error.message}`, "panel"));
      state.resolve({ ok: false, reason: `The provider refused the request: ${error.message}` });
    }
  }

  static cancel(state, main) {
    if (state.done) {
      return;
    }
    state.done = true;
    main.replaceChildren(WriteWindow.element("section", "Cancelled. Nothing was sent.", "panel"));
    state.resolve({
      ok: false,
      reason: "The visitor cancelled in the provider's window. Nothing was sent.",
    });
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }
}
