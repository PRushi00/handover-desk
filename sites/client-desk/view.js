// Classic script in <head>: picks the view before first paint, so a reload on #check/3 never
// flashes Home. script.js owns the routing from then on.
(function () {
  // A provider's switcher links to "#back": the screen the visitor was last on.
  if (location.hash === "#back") {
    var saved = "";
    try { saved = JSON.parse(localStorage.getItem("handover-desk:view")).at; } catch (error) { /* never been here */ }
    history.replaceState(null, "", saved || "#home");
  }
  var name = location.hash.slice(1).split("/")[0];
  var view = ["check", "receipt", "how"].indexOf(name) >= 0 ? name : "home";
  document.documentElement.dataset.view = view;
  // Home's blocks arrive once per load, never again when the visitor comes back to Home.
  if (view === "home") {
    document.documentElement.classList.add("intro");
    setTimeout(function () { document.documentElement.classList.remove("intro"); }, 1400);
  }
})();
