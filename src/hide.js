/* Shortkiller — hide.js
 * Handles: toggle application, the text-based fallback hides CSS can't
 * express, and a debounced rescan. Does NOT re-apply the CSS hides (CSS
 * does that itself).
 */
(function () {
  "use strict";

  var DISABLED_CLASS = "sk-disabled";
  var enabled = true; // mirrors storage; updated on load + on change

  // ---- A. Toggle application ------------------------------------------------
  function applyEnabledState() {
    document.documentElement.classList.toggle(DISABLED_CLASS, !enabled);
    if (enabled) scanAndHide(); // JS-fallback hides need re-running when re-enabled
  }

  chrome.storage.sync.get({ enabled: true }, function (cfg) {
    enabled = cfg.enabled;
    applyEnabledState();
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === "sync" && changes.enabled) {
      enabled = changes.enabled.newValue;
      applyEnabledState();
    }
  });

  // ---- B. JS-only fallback hides (text-matched) -----------------------------
  var SHORTS_LABELS = new Set(["Shorts"]); // extend if localized builds needed

  function hideEl(el) {
    if (el && el.style.display !== "none") el.style.setProperty("display", "none", "important");
  }

  function scanAndHide() {
    if (!enabled) return;

    // B1. Sidebar / mini-guide entries whose visible title is "Shorts"
    var guideEntries = document.querySelectorAll(
      "ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer"
    );
    for (var i = 0; i < guideEntries.length; i++) {
      var entry = guideEntries[i];
      var title = entry.querySelector("#endpoint .title, .title, yt-formatted-string");
      if (title && SHORTS_LABELS.has(title.textContent.trim())) hideEl(entry);
    }

    // B2. Channel "Shorts" tab matched by visible text.
    var tabs = document.querySelectorAll("tp-yt-paper-tab, yt-tab-shape");
    for (var j = 0; j < tabs.length; j++) {
      var tab = tabs[j];
      var label = tab.textContent.trim();
      if (SHORTS_LABELS.has(label)) hideEl(tab);
    }

    // B3. Safety-net sweep: any recognized item container whose own thumbnail
    //     links to /shorts/ but that the static CSS list missed.
    // NOTE: closest() must stop at item-level renderers only — never hide a
    // whole grid/section/shelf container.
    var links = document.querySelectorAll(
      'a#thumbnail[href^="/shorts/"], a.reel-item-endpoint[href^="/shorts/"]'
    );
    for (var k = 0; k < links.length; k++) {
      var container = links[k].closest(
        "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, " +
          "ytd-compact-video-renderer"
      );
      if (container) hideEl(container);
    }
  }

  // ---- C. Debounced MutationObserver ---------------------------------------
  var debounceTimer = null;
  function scheduleScan() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      scanAndHide();
    }, 250);
  }

  var observer = new MutationObserver(scheduleScan);

  function startObserver() {
    var target = document.body || document.documentElement;
    observer.observe(target, { childList: true, subtree: true });
    // attributes NOT observed — reduces callback volume dramatically.
  }

  if (document.body) startObserver();
  else document.addEventListener("DOMContentLoaded", startObserver, { once: true });

  // ---- D. SPA navigation hook ----------------------------------------------
  window.addEventListener("yt-navigate-finish", scheduleScan, true);
  document.addEventListener("DOMContentLoaded", scanAndHide, { once: true });
})();
