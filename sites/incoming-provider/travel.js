// Record 103 travels: it sits on the .stop of the section you are looking at, falls off the page
// when you go to another of the three websites and drops in there. The same file is on all three.
// Decoration only: without it every page still reads and works. Styles: #sky and #lost.
//
// A .stop is an empty box inside a <section>. data-say is its caption, data-look its colour class,
// data-tilt its angle; where a section has several, the one with class "on" wins.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const sky = document.createElement("div");
const lost = document.createElement("div");
const say = document.createElement("span");
const number = document.createElement("b");
sky.id = "sky";
sky.setAttribute("aria-hidden", "true");
lost.id = "lost";
number.textContent = "103";
lost.append(say, number);
sky.append(lost);
document.body.append(sky);

let last = null;
let leaving = false;

/** The stop of the section in view. Hidden views have no boxes, so their stops never count. */
function target() {
  const stops = [...document.querySelectorAll("main section .stop")].filter((stop) => stop.getClientRects().length);
  if (!stops.length) return null;
  const sections = [...new Set(stops.map((stop) => stop.closest("section")))];
  const here = sections.filter((section) => section.getBoundingClientRect().top < innerHeight * 0.6).pop() ?? sections[0];
  const mine = stops.filter((stop) => stop.closest("section") === here);
  return mine.find((stop) => stop.classList.contains("on")) ?? mine[0];
}

/** Put 103 on its stop. snap: at once, for a resize or a layout change. */
export function place(snap = false) {
  if (leaving) return;
  const stop = target();
  last = stop;
  if (!stop) {
    lost.className = "ghost";
    return;
  }
  const box = stop.getBoundingClientRect();
  const from = sky.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = stop;
  if (snap) lost.style.transition = "none";
  lost.style.width = `${width}px`;
  lost.style.height = `${height}px`;
  lost.style.transform = `translate(${box.left + box.width / 2 - from.left - width / 2}px, ${box.top + box.height / 2 - from.top - height / 2}px) rotate(${Number(stop.dataset.tilt) || 0}deg)`;
  say.textContent = stop.dataset.say ?? "";
  lost.className = `${stop.dataset.look ?? ""} ${say.textContent ? "say" : ""}`.trim();
  if (snap) {
    void lost.offsetWidth;
    lost.style.transition = "";
  }
}

/** Where 103 is now, in page pixels. */
const now = () => new DOMMatrix(getComputedStyle(lost).transform);

/** Arrive: fall in from above the screen. */
export function enter() {
  leaving = false;
  place(true);
  if (!last || calm.matches) return;
  lost.style.transition = "none";
  lost.style.transform = `translate(${now().e}px, ${scrollY - 260}px) rotate(-30deg)`;
  void lost.offsetWidth;
  lost.style.transition = "";
  setTimeout(() => place(), 120);
}

let tick = 0;
addEventListener("scroll", () => { tick ||= requestAnimationFrame(() => { tick = 0; place(); }); }, { passive: true });
// The page's height or width changed: a window resize, an opened drawer, late data.
new ResizeObserver(() => place(true)).observe(document.body);
addEventListener("pageshow", (event) => { if (event.persisted) enter(); });
document.fonts.ready.then(enter);

// Leaving for another of the three websites in this tab: 103 falls out first. A page that is
// working (html.working) is left at once, and so is every other kind of link.
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[data-site]");
  if (!link || link.target || !last || calm.matches || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || document.documentElement.classList.contains("working")) return;
  event.preventDefault();
  leaving = true;
  const { e: x } = now();
  lost.classList.add("off");
  lost.style.transform = `translate(${x}px, ${scrollY + innerHeight + 80}px) rotate(35deg)`;
  setTimeout(() => { location.href = link.href; }, 360);
});
