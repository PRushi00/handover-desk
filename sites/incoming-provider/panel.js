// The assistant panel: opened by the "Ask" button, and by itself when the runtime shows a
// consent card, a provider-window prompt or a link form, so consent is never hidden. It gives
// focus back once that card is answered. The same file is on all three sites.
// The focus ring is for the keyboard. :focus-visible alone also shows it after a click, on the next key (a screenshot
// shortcut) or when a script moves focus. Only a press marks "pointer", so Tab from the address bar still has its ring.
addEventListener("pointerdown", () => { document.documentElement.dataset.input = "pointer"; }, true);
addEventListener("keydown", ({ key, ctrlKey, altKey, metaKey, target }) => {
  if (ctrlKey || altKey || metaKey) return;
  // In a text field only Tab leaves it; arrows and Space are typing or, on the page itself, scrolling.
  const on = (selector) => target.matches?.(selector);
  if (key === "Tab" || ((key === "Enter" || key === " ") && on("a, button, summary, select, [type=checkbox], [type=radio]")) || (key.startsWith("Arrow") && on("select, [type=radio], [role=separator]"))) delete document.documentElement.dataset.input;
}, true);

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
export const panel = { returnFocus: () => ask.focus({ preventScroll: true }), open };
/** Up to 1100 px the open panel fills the screen, so the page cannot be seen. */
const narrow = matchMedia("screen and (max-width: 1100px)");
const covers = () => !box.hidden && narrow.matches;
/** Then the page behind it is closed off, so Tab stays in the panel (BUG-053). Dialogs and the runtime's frames are not in this list. */
function closeOff() {
  for (const part of document.querySelectorAll("body > :is(.skip-link, nav, header, main, footer)")) part.inert = covers();
}
narrow.addEventListener("change", () => {
  closeOff();
  if (covers() && !box.contains(document.activeElement)) title.focus({ preventScroll: true });
});
/** The control and the scroll position the visitor came from: closing goes back to both. */
let opener = null;
let from = null;

/**
 * On a wide screen the page makes room for the panel (html.asking), so its text moves: what the
 * visitor was reading stays where it was, and closing puts the page back as it was.
 */
function show(on) {
  if (box.hidden !== on) return;
  const y = scrollY;
  const reading = [...document.querySelectorAll("main :is(h1, h2, h3, p, li, summary, button)")].find((node) => node.getClientRects().length && node.getBoundingClientRect().top >= 0);
  const top = reading?.getBoundingClientRect().top;
  if (on) opener = document.activeElement === document.body ? ask : document.activeElement;
  box.hidden = !on;
  closeOff();
  document.documentElement.classList.toggle("asking", on);
  ask.setAttribute("aria-expanded", String(on));
  if (!on && from?.now === y && from.href === location.href) scrollTo({ top: from.y, behavior: "instant" });
  // At the very top the page stays at the top, so the header is whole.
  else if (y > 0 && reading?.getClientRects().length) scrollBy({ top: reading.getBoundingClientRect().top - top, behavior: "instant" });
  from = on ? { y, now: scrollY, href: location.href } : null;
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
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  else panel.returnFocus();
}

ask.addEventListener("click", () => (box.hidden ? open() : close()));
document.querySelector("#assistant-close").addEventListener("click", close);
// A link in the panel to a page of this site: get out of its way.
box.addEventListener("click", (event) => { if (event.target.closest('a[href^="#"]') && covers()) close(); });
// Escape works from anywhere on the page. An open dialog closes itself first.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || box.hidden || document.querySelector("dialog[open]")) return;
  event.preventDefault();
  close();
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
  // A panel that the visitor opened and that fills the screen hides the page: focus stays in it.
  if (covers()) title.focus();
  else panel.returnFocus();
}).observe(app, { childList: true, subtree: true });
