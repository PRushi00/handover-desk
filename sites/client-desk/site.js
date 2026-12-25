// Mounts the client desk's assistant in the page. Loaded by index.html as a module.
// The runtime's own consent card asks before any contact with another site, and its
// write window asks the visitor before any change, so this file adds no dialogs.
//
// Model label: the runtime's badge says "real LLM" once any reply arrives, including the
// dev mock router's canned reply. This file rewrites that one badge from what was actually
// used: the router host, the model the provider reported, or "recorded demo" when no key is set.

/** The desk's request texts in the screen's words, for the consent card (it cuts them at 140). */
export function plainRequest(text) {
  return String(text ?? "")
    .replace(/^Read the current handover evidence: all six items\./, "Read the backup plan and five other documents.")
    .replace(/^Read the evidence published for (\w+): backup-restore\./, "Read version two of the backup plan for request $1.")
    .replace(/^Run the recovery drill on R07 version (\d+), then explain the result\. Sends only the outgoing provider's signed runbook, no client data\./, "Test backup plan version $1. Sends only the old provider's signed plan, no client data.")
    .replace(/^Read the incoming provider's own test runs of .*?\. No/, "Read the new provider's own tests of two other plans. No")
    .replace(/^Search (?:the outgoing|this) provider's (?:evidence|files) for: /, "Search the old provider's files for: ")
    .replace(/R-?07/g, "the backup plan");
}

export class AssistantMount {
  static GREETING = "I can help you check the move to a new IT provider. I ask each provider for its documents after you say yes on a card, and I keep your private terms in this browser. Everything here is made-up demo data.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      // Provider reads made by the page or the assistant ask on the runtime's own consent card.
      const { desk } = await import("./lib/desk.js");
      const { RunErrors } = await import("./lib/run-errors.js");
      const { watchConsent } = await import("./lib/keep-warm.js");
      RunErrors.mount(booted.trace, document.querySelector("#agent-app"));
      // The page's own irreversible actions get the desk's dialog; others keep the runtime's.
      const { reviewAssistantActions, assistantBooted, rememberAlways, noteReference } = await import("./script.js");
      // A live assistant's correction request: the reference is in that tool's own result, never in chat text.
      booted.trace.addEventListener("event", ({ detail: ev }) => {
        if (ev.kind !== "tool" || ev.phase !== "end" || ev.status === "error" || !/request_runbook_update/.test(ev.tool || "")) return;
        const reference = /REQ-[0-9A-F]{6}/.exec(ev.resultPreview || "")?.[0];
        if (reference) noteReference(reference);
      });
      desk.consent = (info) => booted.engine.requestConsent({ ...info, requestText: plainRequest(info.requestText) });
      // The engine answers "always" as a plain allow, so the choice is noted from the card's button.
      document.querySelector("#agent-app").addEventListener("click", (event) => {
        const host = event.target.closest('[data-d="always"]')?.closest(".ns-consent")?.querySelector(".ns-consent-sub")?.textContent.split(" ")[0];
        if (host) rememberAlways(host);
      }, true);
      const runtimeReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = (items) => reviewAssistantActions(items, runtimeReview);
      // Keep-warm starts only when the visitor allows a provider (idempotent; set on this engine).
      watchConsent(booted.engine);
      // The runtime's chat field has only a placeholder; give it a programmatic name.
      document.querySelector("#ns-input")?.setAttribute("aria-label", "Message to the assistant");
      const needsKey = !booted.engine.mockLLM
        && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      document.querySelector("#assistant").classList.toggle("keyless", needsKey);
      // The connected actions are developer material. The runtime holds on to its nodes, so they still update.
      document.querySelector("#agent-app .dev").append(document.querySelector("#agent-app .ns-action-status"));
      if (needsKey) {
        status.textContent = "To chat, add your key under AI model settings below.";
      } else {
        status.textContent = "Assistant connected to this page.";
      }
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) {
          first.textContent = AssistantMount.GREETING;
        }
      }
      ModelLabel.mount(booted);
      // Consent cards and the provider-window prompt are wired: the page's steps can start.
      assistantBooted("ready");
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. The check still works.";
      console.error("Assistant startup failed", error);
      // The steps still run: consent falls back to the browser's own confirm.
      await import("./script.js").then(({ assistantBooted }) => assistantBooted("failed")).catch(() => {});
      return null;
    }
  }
}

/** Rewrites the runtime's LLM badge from what the engine and the last reply actually say. */
export class ModelLabel {
  static describe(engine, lastCall) {
    const router = engine.userRouter?.baseUrl || engine.top?.llm?.baseUrl || "";
    let host = "no router set";
    try {
      host = router ? new URL(router).host : host;
    } catch {
      host = "router set";
    }
    if (engine.mockLLM || lastCall?.mock) {
      return { kind: "mock", text: `Recorded demo: dev mock router at ${host} (canned answers, not a live model).` };
    }
    if (lastCall?.status === "error") {
      return { kind: "error", text: `Model call failed via ${host}. Nothing was verified.` };
    }
    const needsKey = !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
    if (needsKey && !lastCall) {
      return { kind: "pending", text: "No key set: recorded demo. The recorded check (no key used) runs the same rules." };
    }
    if (lastCall?.respModel) {
      // The router reports a model name; the page cannot prove it is a live model. A loopback
      // router may be a dev mock that answers with canned text, so it is labelled as such.
      const loopback = /^(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(host);
      return loopback
        ? { kind: "local", text: `Recorded demo or local router: ${host} reported ${lastCall.respModel}. Not verified as a live model.` }
        : { kind: "reported", text: `Router ${host} reported ${lastCall.respModel}. Reported by the router, not verified.` };
    }
    return { kind: "pending", text: `Router ${host}: the provider has not reported a model yet` };
  }

  static mount(booted) {
    const root = document.querySelector("#agent-app");
    let lastCall = null;
    let writing = false;
    const update = () => {
      const badge = root.querySelector(".ns-llmbadge");
      if (!badge || writing) return;
      const { kind, text } = ModelLabel.describe(booted.engine, lastCall);
      if (badge.textContent === text && badge.dataset.kind === kind) return;
      writing = true;
      badge.dataset.kind = kind;
      badge.className = `ns-llmbadge ${kind}`;
      badge.textContent = text;
      badge.title = text;
      writing = false;
    };
    booted.trace.addEventListener("event", (event) => {
      const ev = event.detail;
      if (ev.kind === "model_call" && ev.phase === "end") lastCall = ev;
      // The runtime rewrites its badge after its own handler runs: apply ours after it.
      queueMicrotask(update);
    });
    new MutationObserver(update).observe(root, { subtree: true, childList: true, characterData: true });
    update();
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
