// Mounts the provider's assistant in the page. Loaded by index.html as a module.
// The runtime's own consent card asks before any contact with another site, and its
// write window asks the visitor before any change, so this file adds no dialogs.

export class AssistantMount {
  static GREETING = "I can check this IT service transition. I ask each provider for its evidence after you agree on a card, and I keep your checklist in this browser. Everything here is simulated demo data.";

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
      RunErrors.mount(booted.trace, document.querySelector("#agent-app"));
      desk.consent = (info) => booted.engine.requestConsent(info);
      const needsKey = !booted.engine.mockLLM
        && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) {
          first.textContent = AssistantMount.GREETING;
        }
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
