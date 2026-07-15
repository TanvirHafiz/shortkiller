(function () {
  "use strict";

  var toggle = document.getElementById("toggle");
  var status = document.getElementById("status");

  function updateStatusText(isEnabled) {
    status.textContent = isEnabled ? "Shorts are blocked" : "Shorts are visible";
  }

  chrome.storage.sync.get({ enabled: true }, function (cfg) {
    toggle.checked = cfg.enabled;
    updateStatusText(cfg.enabled);
  });

  toggle.addEventListener("change", function () {
    chrome.storage.sync.set({ enabled: toggle.checked });
    updateStatusText(toggle.checked);
  });
})();
