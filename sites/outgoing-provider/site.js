// Mounts the provider's assistant in the page. Loaded by index.html as a module.
// The runtime's own consent card asks before any contact with another site, and its
// write window asks the visitor before any change, so this file adds no dialogs.

export class AssistantMount {
  static GREETING = "I can read our recovery plan for backups and send a request to fix it when you ask. Everything here is made-up demo data.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      // The runtime's chat field has only a placeholder; give it a programmatic name.
      document.querySelector("#ns-input")?.setAttribute("aria-label", "Message to the assistant");
      const needsKey = !booted.engine.mockLLM
        && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "To chat, add your key under AI model settings below."
        : "Assistant connected to this page.";
      document.querySelector("#assistant").classList.toggle("keyless", needsKey);
      // The connected actions are developer material. The runtime holds on to its nodes, so they still update.
      document.querySelector("#agent-app .dev").append(document.querySelector("#agent-app .ns-action-status"));
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) {
          first.textContent = AssistantMount.GREETING;
        }
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. The page still works.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
