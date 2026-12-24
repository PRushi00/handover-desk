// The assistant panel: opened by the "Ask" button, and by itself when the runtime shows a
// consent card, a provider-window prompt or a link form, so consent is never hidden. It gives
// focus back once that card is answered. The same file is on all three sites.
const box = document.querySelector("#assistant");
const ask = document.querySelector("#ask");
const app = document.querySelector("#agent-app");
let openedByItself = false;
let seen = null;
const title = document.querySelector("#assistant-heading");
const TITLE = title.textContent;
/** A card the panel opened itself for is shown alone (a CSS state), until it is answered. */
function alone(on) {
  box.classList.toggle("question", on);
  title.textContent = on ? "One question first" : TITLE;
}
/** Set by the page: where focus goes after an answered card. */
export const panel = { returnFocus: () => ask.focus(), open };

function show(open) {
  box.hidden = !open;
  document.documentElement.classList.toggle("asking", open);
  ask.setAttribute("aria-expanded", String(open));
}

export function open() {
  show(true);
  document.querySelector("#assistant-heading").focus();
}

function close() {
  // Closing over an unanswered card says no, so the action behind it ends and is never left waiting.
  seen?.querySelector('[data-d="decline"], [data-d="cancel"], .ns-linker-form .ghost')?.click();
  openedByItself = false;
  alone(false);
  show(false);
  ask.focus();
}

ask.addEventListener("click", () => (box.hidden ? open() : close()));
document.querySelector("#assistant-close").addEventListener("click", close);
box.addEventListener("keydown", (event) => {
  if (event.key === "Escape") close();
});

new MutationObserver(() => {
  const pending = app.querySelector(".ns-consent-actions, .ns-linker-form input")?.closest(".ns-consent, .ns-linker") ?? null;
  if (pending === seen) return;
  seen = pending;
  if (pending) {
    if (box.hidden) openedByItself = true;
    show(true);
    alone(openedByItself);
    const heading = pending.querySelector(".ns-consent-title, .ns-linker-title");
    if (!heading) return;
    pending.setAttribute("role", "group");
    pending.setAttribute("aria-label", heading.textContent);
    // tabIndex -1: the heading takes focus, and a stray Enter cannot answer the card.
    heading.tabIndex = -1;
    pending.scrollIntoView({ block: "nearest" });
    heading.focus({ preventScroll: true });
    return;
  }
  alone(false);
  if (openedByItself) show(false);
  openedByItself = false;
  panel.returnFocus();
}).observe(app, { childList: true, subtree: true });
