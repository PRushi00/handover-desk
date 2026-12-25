// "Run a plan yourself": the drill in lib/drill.js played on three records. It is an
// explanation drawn from that code, not a live run; tests/walkthrough.test.mjs keeps them equal.
// Nothing here calls the API, and it never loops by itself.

/** One frame per drill operation: the version, the operation, and how many records are back after it. */
export const FRAMES = [
  [1, "SELECT_BACKUP", 0, "Pick the backup", "The latest full copy of the database. It holds accounts 101 and 102. Account 103 was added after it was made."],
  [1, "VERIFY_INTEGRITY", 0, "Check the backup", "The copy is not damaged, so it can be used."],
  [1, "RESTORE_SNAPSHOT", 2, "Put the backup back", "101 and 102 come back from the copy."],
  [1, "ASSERT_ROW_COUNT", 2, "Count the accounts", "Version 1 has no step that adds back later changes. 2 of 3 accounts: the test fails."],
  [2, "SELECT_BACKUP", 0, "Pick the backup", "The same test again, on version two of the plan, from an empty database."],
  [2, "VERIFY_INTEGRITY", 0, "Check the backup", "The copy is not damaged."],
  [2, "RESTORE_SNAPSHOT", 2, "Put the backup back", "101 and 102 come back from the copy."],
  [2, "APPLY_TX_LOG", 3, "Add back later changes", "The changes made since the backup are added back from their list, and 103 comes back."],
  [2, "ASSERT_ROW_COUNT", 3, "Count the accounts", "3 of 3 accounts: the test passes."],
].map(([version, op, back, title, text]) => ({ version, op, back, title, text, result: op !== "ASSERT_ROW_COUNT" ? "" : back === 3 ? "passed" : "failed" }));

if (typeof document !== "undefined") {
  const $ = (selector) => document.querySelector(selector);
  const slots = [...document.querySelectorAll(".slot")];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const wait = (ms) => new Promise((done) => setTimeout(done, still.matches ? 0 : ms));
  const why = $("#why").textContent;
  let version = 1;
  // Changing the plan or running again takes a new turn, which ends the run before it.
  let turn = 0;

  // travel.js (the travelling record 103) is decoration and needs a document, so it is loaded late.
  let place = () => {};
  import("./travel.js").then((travel) => { place = travel.place; place(); }, () => {});

  /** 103 sits in its slot, or waits beside the words. It says "Came back" only when it has. */
  function inSlot(yes, cameBack = false) {
    Object.assign($("#s3").dataset, { look: cameBack ? "won" : "", say: cameBack ? "Came back" : "" });
    $("#s3").classList.toggle("on", yes);
    $("#wait").classList.toggle("on", !yes);
    place();
  }

  function clear() {
    for (const slot of slots) slot.classList.remove("in", "miss");
    inSlot(false);
  }

  async function run() {
    const mine = ++turn;
    clear();
    for (const frame of FRAMES.filter((entry) => entry.version === version)) {
      $("#why").textContent = frame.text;
      if (!frame.result) $("#v").textContent = `${frame.title}…`;
      if (frame.back === slots.length && !slots[2].classList.contains("in")) {
        inSlot(true, true);
        await wait(500);
        if (mine !== turn) return;
      }
      slots.slice(0, frame.back).forEach((slot) => slot.classList.add("in"));
      if (frame.result === "failed") {
        // 103 tries its place and does not stay.
        inSlot(true);
        await wait(620);
        if (mine !== turn) return;
        inSlot(false);
        slots[2].classList.add("miss");
        $("#v").textContent = "Two of three. 103 is gone. Try the fixed plan.";
      } else if (frame.result) {
        $("#v").textContent = "Three of three. It works.";
      } else {
        await wait(600);
        if (mine !== turn) return;
      }
    }
  }

  for (const button of document.querySelectorAll(".pick button")) {
    button.addEventListener("click", () => {
      version = Number(button.dataset.v);
      turn += 1;
      for (const other of document.querySelectorAll(".pick button")) other.setAttribute("aria-pressed", String(other === button));
      clear();
      $("#why").textContent = why;
      $("#v").textContent = version === 1 ? "Which accounts will come back?" : "The missing step is in. Try again.";
    });
  }
  $("#run").addEventListener("click", run);

  // Cards rise in as their section comes into view. Without this script nothing is hidden.
  document.documentElement.classList.add("js");
  const seen = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("seen")), { rootMargin: "0px 0px -15% 0px" });
  document.querySelectorAll("main section").forEach((section) => seen.observe(section));
}
