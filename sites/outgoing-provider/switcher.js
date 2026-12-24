// The three-website switcher on a provider page (classic script, the same file on both providers).
// It carries the request reference between the providers, points at the local copies when run
// locally, and marks a linked request before first paint so the space for it is already held.
(function () {
  var reference = /^REQ-?([0-9A-F]{6})$/i.exec((new URLSearchParams(location.search).get("request") || "").trim());
  reference = reference ? "REQ-" + reference[1].toUpperCase() : "";
  if (reference) document.documentElement.dataset.linked = "";
  // The same pairs as LOCAL_ORIGINS in lib/handover-contract.js.
  var local = { client: "http://127.0.0.1:8080", outgoing: "http://localhost:8081", incoming: "http://localhost:8082" };
  var here = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("a[data-site]").forEach(function (link) {
      var url = new URL(link.href);
      if (here) url = new URL(url.pathname + url.hash, local[link.dataset.site]);
      // "#back" lets the desk open the step the visitor was on; the desk keeps the reference itself.
      if (reference && link.dataset.site !== "client") url.searchParams.set("request", reference);
      link.href = url.href;
    });
  });
})();
