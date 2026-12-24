// "See how the test works": the drill in lib/drill.js shown one step at a time. It is an
// explanation drawn from that code, not a live run; tests/walkthrough.test.mjs keeps them equal.
// Nothing here calls the API, and it never loops by itself.

/** One frame per drill operation: the version, the operation, and how many records are back after it. */
export const FRAMES = [
  [1, "SELECT_BACKUP", 0, "Pick the backup", "BK-LATEST, the full copy of the database. It holds records 101 and 102. Record 103 was written after it."],
  [1, "VERIFY_INTEGRITY", 0, "Check the backup", "The copy matches its checksum, so it can be used."],
  [1, "RESTORE_SNAPSHOT", 2, "Restore the copy", "101 and 102 come back from the copy."],
  [1, "ASSERT_ROW_COUNT", 2, "Count the records", "Version 1 has no step that replays later changes. 2 of 3 records: the test fails."],
  [2, "SELECT_BACKUP", 0, "Pick the backup", "The same test again, on version two of the plan, from an empty database."],
  [2, "VERIFY_INTEGRITY", 0, "Check the backup", "The copy matches its checksum."],
  [2, "RESTORE_SNAPSHOT", 2, "Restore the copy", "101 and 102 come back from the copy."],
  [2, "APPLY_TX_LOG", 3, "Replay the changes", "The changes made since the copy are replayed from the log, and 103 comes back."],
  [2, "ASSERT_ROW_COUNT", 3, "Count the records", "3 of 3 records: the test passes."],
].map(([version, op, back, title, text]) => ({ version, op, back, title, text, result: op !== "ASSERT_ROW_COUNT" ? "" : back === 3 ? "passed" : "failed" }));

if (typeof document !== "undefined") {
  const $ = (selector) => document.querySelector(selector);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let at = -1;
  let timer = 0;

  function stop() {
    clearTimeout(timer);
    timer = 0;
    $("#walk-play").textContent = "Play";
  }

  function show(index) {
    at = Math.max(0, Math.min(index, FRAMES.length - 1));
    const frame = FRAMES[at];
    const failed = frame.result === "failed";
    document.querySelectorAll("#walk-records li").forEach((block, i) => {
      const state = i < frame.back ? "back" : failed ? "gone" : "empty";
      const changed = block.dataset.state !== state;
      block.dataset.state = state;
      block.querySelector("span").textContent = { back: "Came back", gone: "Missing", empty: "Not restored" }[state];
      block.classList.remove("land");
      if (changed && state !== "empty") {
        void block.offsetWidth;
        block.classList.add("land");
      }
    });
    $("#walk-now").textContent = `Version ${frame.version}, ${at + 1} of ${FRAMES.length}: ${frame.title}${frame.result ? `. ${frame.result === "passed" ? "Passed" : "Failed"}` : ""}`;
    $("#walk-text").textContent = frame.text;
    // Kept focusable at the ends, so a keyboard visitor never loses their place.
    $("#walk-back").setAttribute("aria-disabled", String(at === 0));
    $("#walk-next").setAttribute("aria-disabled", String(at === FRAMES.length - 1));
    $("#walk-play").hidden = at === FRAMES.length - 1;
  }

  function play() {
    $("#walk-play").textContent = "Pause";
    const wait = FRAMES[at].result ? 4000 : 2400;
    timer = setTimeout(() => {
      show(at + 1);
      if (at < FRAMES.length - 1) play();
      else stop();
    }, wait);
  }

  /** From the first step; it plays by itself only when the visitor has not asked for less motion. */
  function start() {
    stop();
    $("#walk-start").hidden = true;
    $("#walk-controls").hidden = false;
    show(0);
    if (!still.matches) play();
    $("#walk-next").focus({ preventScroll: true });
  }

  $("#walk-start").addEventListener("click", start);
  $("#walk-replay").addEventListener("click", start);
  $("#walk-back").addEventListener("click", () => { stop(); show(at - 1); });
  $("#walk-next").addEventListener("click", () => { stop(); show(at + 1); });
  $("#walk-play").addEventListener("click", () => (timer ? stop() : play()));
}
