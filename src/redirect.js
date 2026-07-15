/* Shortkiller — redirect.js
 * Runs at document_start, before hide.js. Highest priority; must be
 * synchronous and tiny for the initial-URL case.
 *
 * Rewrites any navigation landing on /shorts/<id> to /watch?v=<id>,
 * killing the infinite swipe feed at its only source.
 */
(function () {
  "use strict";

  var SHORTS_RE = /^\/shorts\/([A-Za-z0-9_-]+)/; // capture video id, ignores query/hash

  function shortsIdFromPath(pathname) {
    var match = pathname.match(SHORTS_RE);
    return match ? match[1] : null;
  }

  function watchUrlFor(id) {
    // absolute www host so redirect also normalizes m.youtube.com Shorts
    return "https://www.youtube.com/watch?v=" + id;
  }

  function maybeRedirect() {
    // Gate on toggle. storage.sync.get is async; acceptable — redirect fires
    // a few ms later, still before the swipe feed becomes usable.
    chrome.storage.sync.get({ enabled: true }, function (cfg) {
      if (!cfg.enabled) return;
      var id = shortsIdFromPath(location.pathname);
      if (id) location.replace(watchUrlFor(id)); // replace = no Shorts entry in history
    });
  }

  // 1. Initial hard/soft load already on a /shorts/ URL:
  maybeRedirect();

  // 2. SPA navigations. YouTube fires yt-navigate-finish AFTER the URL changes.
  window.addEventListener("yt-navigate-finish", maybeRedirect, true);

  // 3. Defense in depth: wrap history.pushState/replaceState so any
  //    programmatic nav to /shorts/ is caught.
  ["pushState", "replaceState"].forEach(function (method) {
    var original = history[method];
    history[method] = function () {
      var result = original.apply(this, arguments);
      maybeRedirect();
      return result;
    };
  });

  // 4. Back/forward:
  window.addEventListener("popstate", maybeRedirect);
})();
