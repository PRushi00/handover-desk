// Classic script in <head>: picks the view before first paint, so a reload on #check/3 never
// flashes Home. script.js owns the routing from then on.
(function () {
  var name = location.hash.slice(1).split("/")[0];
  document.documentElement.dataset.view = ["check", "receipt", "how"].indexOf(name) >= 0 ? name : "home";
})();
