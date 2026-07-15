# Shortkiller — Technical Design Document (v1.0)

**Target:** Chrome (Chromium) desktop, Manifest V3. Primary host `www.youtube.com`; secondary best-effort `m.youtube.com`.
**Goal:** Make YouTube Shorts effectively unreachable for a child user: hide every Shorts surface (shelves, items, nav entries, search hits, channel tab) and redirect the Shorts swipe-player to the normal watch player.
**Design principle:** Layered defense. CSS does the hiding (zero-flash, survives SPA re-renders for free); JS handles only what CSS cannot express (text-matched tab/nav entries, the URL redirect, and a fallback rescan). Never remove DOM nodes — only `display:none`. Bias hard against false positives (never hide long-form content).

---

## 1. Architecture Overview

Three cooperating layers, in order of importance:

1. **Redirect layer (JS, strongest protection).** Any navigation that lands on a `/shorts/<id>` URL — direct paste, bookmark, external link, or in-app SPA click — is rewritten to `/watch?v=<id>`. This kills the infinite swipe feed at its only source (the `/shorts/` route). This is the single most important feature.
2. **CSS hiding layer (primary, declarative).** A stylesheet injected at `document_start` via the manifest. Uses attribute selectors for known containers and `:has()` (Chrome 105+, guaranteed available) for href-based matching. Re-applies automatically on every SPA re-render because CSS is not stateful — no JS needed to "re-hide."
3. **JS hiding layer (fallback only).** Covers the few cases CSS cannot target: text-labeled Shorts entries (sidebar guide, channel tab) and a defensive rescan for any `/shorts/` link container missed by the static selector list. Runs debounced via a MutationObserver plus `yt-navigate-finish`.

**Why `:has()` instead of a big JS matcher:** Chrome fully supports `:has()` since v105. It lets CSS express "a video card whose thumbnail links to `/shorts/`," which is exactly the search/related/notification case that historically forced JS. CSS rules also survive YouTube's virtual-scroll re-renders with no observer churn. JS is therefore reduced to redirect + text-matching + a thin safety net.

**Toggle:** A minimal popup with one on/off switch, persisted in `chrome.storage.sync` (key `enabled`, default `true`). A parent legitimately needs a temporary, deliberate override. All three layers respect the toggle. Default-on means the protective state needs no action.

---

## 2. File Layout

```
Shortkiller/
├── manifest.json
├── src/
│   ├── redirect.js        # runs at document_start, MAIN concern: /shorts/ → /watch
│   ├── hide.js            # toggle wiring, MutationObserver, text-match fallback, nav events
│   └── shortkiller.css    # all hiding rules (injected via manifest)
├── popup/
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

Two separate JS files by design: `redirect.js` must run first and do the least possible work synchronously (so the Shorts player never initializes); `hide.js` carries the heavier, debounced logic. Both are listed in the same content-script entry and share `document_start`.

---

## 3. manifest.json (near-complete)

```json
{
  "manifest_version": 3,
  "name": "Shortkiller",
  "version": "1.0.0",
  "description": "Removes all YouTube Shorts and redirects the Shorts player to the normal video player.",
  "icons": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" },
  "permissions": ["storage"],
  "host_permissions": [],
  "content_scripts": [
    {
      "matches": [
        "https://www.youtube.com/*",
        "https://m.youtube.com/*"
      ],
      "js": ["src/redirect.js", "src/hide.js"],
      "css": ["src/shortkiller.css"],
      "run_at": "document_start",
      "all_frames": false
    }
  ],
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" }
  }
}
```

**Decisions:**
- **Permissions:** only `"storage"` (for the toggle). No `tabs`, no `scripting`, no `webNavigation`, no broad host permissions.
- **`run_at: document_start`** is mandatory: CSS must apply before first paint (zero flash of Shorts), and the redirect must fire before the Shorts SPA player boots.
- **`all_frames: false`:** Shorts never live in cross-origin iframes on these hosts.
- **Order `redirect.js` then `hide.js`:** redirect logic is highest priority.

---

## 4. shortkiller.css (full rule set)

All rules are gated behind `html:not(.sk-disabled)` so the popup toggle can disable hiding by adding the `sk-disabled` class to `<html>` (see §6). Because the class is absent by default at `document_start`, hiding is active immediately with no flash in the default (protected) state.

Every `:has()` rule is **scoped to a specific renderer element** so the match set stays small and bounded (performance) and cannot bleed into unrelated content (false-positive safety).

```css
/* =========================================================================
   Shortkiller — all rules disabled when <html> has class "sk-disabled"
   Hiding only; never structural. Scoped :has() to bound cost & avoid FPs.
   ========================================================================= */

/* ---- 1. Home / Subscriptions: dedicated Shorts shelves -------------------
   Attribute-scoped ONLY. Do NOT hide bare ytd-rich-shelf-renderer — that is
   also community posts / "Breaking news" etc. (false-positive guard). */
html:not(.sk-disabled) ytd-rich-shelf-renderer[is-shorts],
html:not(.sk-disabled) ytd-rich-shelf-renderer[shelf-style="shorts"],
html:not(.sk-disabled) ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
/* New view-model shelf variants */
html:not(.sk-disabled) grid-shelf-view-model:has(a[href^="/shorts/"]),
html:not(.sk-disabled) ytd-rich-section-renderer:has(grid-shelf-view-model a[href^="/shorts/"]) {
  display: none !important;
}

/* ---- 2. Search results / related / any reel shelf ------------------------ */
html:not(.sk-disabled) ytd-reel-shelf-renderer,
html:not(.sk-disabled) ytm-reel-shelf-renderer {
  display: none !important;
}

/* ---- 3. Individual Shorts items (reel items + view-model lockups) -------- */
html:not(.sk-disabled) ytd-reel-item-renderer,
html:not(.sk-disabled) ytm-reel-item-renderer,
html:not(.sk-disabled) shorts-lockup-view-model,
html:not(.sk-disabled) ytm-shorts-lockup-view-model-v2 {
  display: none !important;
}

/* ---- 4. Shorts inside standard video renderers (search / related) --------
   The card's OWN thumbnail link points to /shorts/. Scoped so a /shorts URL
   merely mentioned elsewhere cannot trigger a hide. */
html:not(.sk-disabled) ytd-video-renderer:has(a#thumbnail[href^="/shorts/"]),
html:not(.sk-disabled) ytd-video-renderer:has(ytd-thumbnail a[href^="/shorts/"]),
html:not(.sk-disabled) ytd-grid-video-renderer:has(a#thumbnail[href^="/shorts/"]),
html:not(.sk-disabled) ytd-rich-item-renderer:has(a#thumbnail[href^="/shorts/"]),
html:not(.sk-disabled) ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model-v2),
html:not(.sk-disabled) ytd-rich-item-renderer:has(shorts-lockup-view-model),
html:not(.sk-disabled) ytd-compact-video-renderer:has(a[href^="/shorts/"]) {
  display: none !important;
}

/* ---- 5. Notifications menu entries linking to a Short -------------------- */
html:not(.sk-disabled) ytd-notification-renderer:has(a[href^="/shorts/"]) {
  display: none !important;
}

/* ---- 6. Sidebar / mini-guide "Shorts" nav entry -------------------------
   Guide entry href is exactly "/shorts". Text fallback handled in JS (§6). */
html:not(.sk-disabled) ytd-guide-entry-renderer:has(a[href="/shorts"]),
html:not(.sk-disabled) ytd-guide-entry-renderer:has(a[title="Shorts"]),
html:not(.sk-disabled) ytd-mini-guide-entry-renderer:has(a[href="/shorts"]),
html:not(.sk-disabled) ytd-mini-guide-entry-renderer[aria-label="Shorts"] {
  display: none !important;
}

/* ---- 7. Channel "Shorts" tab -------------------------------------------
   Tab link ends with /shorts. Text-based fallback also in JS (§6). */
html:not(.sk-disabled) tp-yt-paper-tab:has(a[href$="/shorts"]),
html:not(.sk-disabled) yt-tab-shape:has(a[href$="/shorts"]) {
  display: none !important;
}

/* ---- 8. Pivot bar (mobile web) Shorts button ---------------------------- */
html:not(.sk-disabled) ytm-pivot-bar-item-renderer:has(a[href^="/shorts"]) {
  display: none !important;
}

/* ---- 9. Safety net: last-resort hide of any lockup that is purely a Short
   Kept narrow: only the lockup component itself, never its ancestors. */
html:not(.sk-disabled) a[href^="/shorts/"] > ytm-shorts-lockup-view-model-v2 {
  display: none !important;
}
```

**False-positive guards (must preserve):**
- Never add a bare `ytd-rich-shelf-renderer` or `ytd-rich-section-renderer` rule — those also render community posts, news, and long-form shelves.
- All item-level hrefs use the prefix `"/shorts/"` (with trailing slash) so they match a Shorts *video* path, not the `/shorts` feed root that appears in nav.
- Every `:has()` is anchored to a concrete renderer tag; no unscoped `*:has(...)`.

---

## 5. redirect.js — spec

Runs at `document_start`, before `hide.js`. Highest priority; must be synchronous and tiny for the initial-URL case.

```
CONST SHORTS_RE = /^\/shorts\/([A-Za-z0-9_-]+)/     // capture video id, ignores query/hash

FUNCTION shortsIdFromPath(pathname):
    match = pathname.match(SHORTS_RE)
    return match ? match[1] : null

FUNCTION watchUrlFor(id):
    return "https://www.youtube.com/watch?v=" + id
    // absolute www host so redirect also normalizes m.youtube.com Shorts

FUNCTION maybeRedirect():
    // Gate on toggle. storage.sync.get is async; acceptable — redirect fires
    // a few ms later, still before the swipe feed becomes usable.
    chrome.storage.sync.get({ enabled: true }, (cfg) => {
        if (!cfg.enabled) return
        id = shortsIdFromPath(location.pathname)
        if (id) location.replace(watchUrlFor(id))   // replace = no Shorts entry in history
    })

// 1. Initial hard/soft load already on a /shorts/ URL:
maybeRedirect()

// 2. SPA navigations. YouTube fires yt-navigate-finish AFTER the URL changes.
window.addEventListener("yt-navigate-finish", maybeRedirect, true)

// 3. Defense in depth: wrap history.pushState/replaceState so any
//    programmatic nav to /shorts/ is caught.
FOR method IN ["pushState", "replaceState"]:
    original = history[method]
    history[method] = function(...args):
        result = original.apply(this, args)
        maybeRedirect()
        return result

// 4. Back/forward:
window.addEventListener("popstate", maybeRedirect)
```

**Edge cases handled:**
- Direct paste / bookmark / external `youtube.com/shorts/ID` → initial `maybeRedirect()`.
- Clicking a Short thumbnail that slipped through hiding → `yt-navigate-finish` / patched `pushState` catches it.
- `m.youtube.com/shorts/ID` → normalized to `www` watch URL.
- Query params on the Shorts URL (e.g. `?feature=share`) → regex ignores them.
- `location.replace` (not `assign`) so the child cannot press Back into the Shorts feed.
- Redirect respects the toggle; when disabled, Shorts play normally.

**Known accepted limitation:** because the toggle read is async, there is a sub-frame-time window where the Shorts route begins loading before `location.replace`. Imperceptible in practice. Do not attempt to make it synchronous.

---

## 6. hide.js — spec

Handles: toggle application, the text-based fallback hides CSS can't express, and a debounced rescan. It does **not** re-apply the CSS hides (CSS does that itself).

```
CONST DISABLED_CLASS = "sk-disabled"
LET enabled = true            // mirrors storage; updated on load + on change

// ---- A. Toggle application ------------------------------------------------
FUNCTION applyEnabledState():
    document.documentElement.classList.toggle(DISABLED_CLASS, !enabled)
    if (enabled) scanAndHide()   // JS-fallback hides need re-running when re-enabled

chrome.storage.sync.get({ enabled: true }, (cfg) => {
    enabled = cfg.enabled
    applyEnabledState()
})

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.enabled) {
        enabled = changes.enabled.newValue
        applyEnabledState()
    }
})

// ---- B. JS-only fallback hides (text-matched) -----------------------------
CONST SHORTS_LABELS = new Set(["Shorts"])   // extend if localized builds needed

FUNCTION hideEl(el):
    if (el && el.style.display !== "none") el.style.setProperty("display","none","important")

FUNCTION scanAndHide():
    if (!enabled) return

    // B1. Sidebar / mini-guide entries whose visible title is "Shorts"
    for (entry of document.querySelectorAll(
            "ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer")):
        title = entry.querySelector("#endpoint .title, .title, yt-formatted-string")
        if (title && SHORTS_LABELS.has(title.textContent.trim()))
            hideEl(entry)

    // B2. Channel "Shorts" tab matched by visible text.
    for (tab of document.querySelectorAll("tp-yt-paper-tab, yt-tab-shape")):
        label = tab.textContent.trim()
        if (SHORTS_LABELS.has(label)) hideEl(tab)

    // B3. Safety-net sweep: any recognized item container whose own thumbnail
    //     links to /shorts/ but that the static CSS list missed.
    for (link of document.querySelectorAll('a#thumbnail[href^="/shorts/"], a.reel-item-endpoint[href^="/shorts/"]')):
        container = link.closest(
            "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, " +
            "ytd-compact-video-renderer")
        if (container) hideEl(container)
    // NOTE: closest() must stop at item-level renderers only — never hide a
    // whole grid/section/shelf container.

// ---- C. Debounced MutationObserver ---------------------------------------
LET debounceTimer = null
FUNCTION scheduleScan():
    if (debounceTimer) return
    debounceTimer = setTimeout(() => { debounceTimer = null; scanAndHide() }, 250)

CONST observer = new MutationObserver(scheduleScan)

FUNCTION startObserver():
    target = document.body || document.documentElement
    observer.observe(target, { childList: true, subtree: true })
    // attributes NOT observed — reduces callback volume dramatically.

if (document.body) startObserver()
else document.addEventListener("DOMContentLoaded", startObserver, { once: true })

// ---- D. SPA navigation hook ----------------------------------------------
window.addEventListener("yt-navigate-finish", scheduleScan, true)
document.addEventListener("DOMContentLoaded", scanAndHide, { once: true })
```

**Performance decisions:**
- Observer watches `childList` + `subtree` only; every callback debounced to one trailing `scanAndHide()` per 250 ms burst.
- `scanAndHide()` early-exits when disabled; sets `display:none` idempotently.
- The bulk of hiding is CSS; the observer is a thin safety net.

**False-positive guards:** the `closest()` allow-list in B3 must contain only item-level renderers.

---

## 7. Popup (toggle)

**popup.html** — a heading, one labeled checkbox/switch (`id="toggle"`), and a short status line ("Shorts are blocked" / "Shorts are visible").

**popup.js:**
```
onLoad:
    chrome.storage.sync.get({ enabled: true }, (cfg) => {
        toggle.checked = cfg.enabled
        updateStatusText(cfg.enabled)
    })
toggle.onchange:
    chrome.storage.sync.set({ enabled: toggle.checked })
    updateStatusText(toggle.checked)
```
No `tabs` permission needed: state flows purely through `chrome.storage`. Changes take effect live on all open YouTube tabs.

**popup.css:** minimal; ~240px wide.

---

## 8. Icons

Three placeholder PNGs (16/48/128) — a simple "no Shorts" glyph. May be generated programmatically.

---

## 9. Edge-Case Matrix

| # | Scenario | Handled by |
|---|----------|-----------|
| 1 | Home page Shorts shelf | CSS §4.1 |
| 2 | Subscriptions Shorts shelf | CSS §4.1 |
| 3 | Search results "Shorts" horizontal shelf | CSS §4.2 |
| 4 | Individual Short card mixed into search/related results | CSS §4.4 (scoped `:has`) |
| 5 | Related-videos Shorts (watch page sidebar) | CSS §4.2 / §4.4 |
| 6 | Direct URL `/shorts/ID` | redirect.js initial `maybeRedirect` |
| 7 | Clicking a Short that slipped through | redirect.js `yt-navigate-finish` + patched `pushState` |
| 8 | Back button after redirect | `location.replace` (no history entry) |
| 9 | Shorts in the notifications menu | CSS §4.5 |
| 10 | Sidebar/mini-guide "Shorts" nav entry | CSS §4.6 + JS B1 (text fallback) |
| 11 | Channel "Shorts" tab | CSS §4.7 + JS B2 (text fallback); tab URL → redirect if opened |
| 12 | New `*-view-model` lockup components | CSS §4.3/§4.4 + JS B3 |
| 13 | Community "posts" shelf (NOT shorts) | Deliberately not matched — no false positive |
| 14 | Hover/inline preview of a Short | Parent renderer hidden → preview never shows |
| 15 | Toggle off → Shorts reappear without reload | `storage.onChanged` → `applyEnabledState` |
| 16 | Toggle off → `/shorts/` plays normally | redirect gated on `enabled` |
| 17 | m.youtube.com Shorts | `ytm-*` CSS selectors + redirect normalizes to www watch |
| 18 | Query params on Shorts URL | redirect regex ignores them |
| 19 | Virtual-scroll mutation storms | 250 ms debounced observer, idempotent hides |

---

## 10. Acceptance Checklist

**Redirect**
- [ ] Loading `https://www.youtube.com/shorts/<id>` directly lands on `/watch?v=<id>` with the standard player.
- [ ] Clicking any Short thumbnail results in the normal watch player, never the swipe feed.
- [ ] Back button after a redirect does **not** return to a Shorts URL.
- [ ] With the toggle OFF, `/shorts/<id>` plays as a normal Short (no redirect).

**Hiding**
- [ ] No Shorts shelf visible on Home or Subscriptions.
- [ ] No Shorts shelf or Shorts cards in search results; long-form results still visible.
- [ ] No Shorts in the watch-page related column.
- [ ] Sidebar and mini-guide "Shorts" entry gone; Home/Subscriptions entries still present.
- [ ] Channel "Shorts" tab hidden; Videos/Playlists/etc. tabs intact.
- [ ] No Shorts entries in the notifications menu; other notifications intact.
- [ ] Community "posts" shelves and all long-form shelves remain visible.
- [ ] No flash of Shorts content on initial page load.

**Toggle**
- [ ] Popup switch reflects stored state on open.
- [ ] Toggling OFF reveals Shorts on an already-open tab within ~1 s, no reload.
- [ ] Toggling ON re-hides without reload.
- [ ] State persists across browser restart.

**Performance / robustness**
- [ ] Smooth scrolling on Home with no visible jank.
- [ ] No uncaught console errors on Home, Search, Watch, Channel, and a `/shorts/` URL.
- [ ] Only `"storage"` permission requested; no host permissions.
- [ ] `chrome://extensions` shows no manifest warnings.

---

## 11. Notes on YouTube UI churn

Each layer degrades gracefully: if YouTube renames a renderer, (a) the `:has(a[href^="/shorts/"])` rules still catch item-level Shorts by their link, (b) the JS B3 safety net still catches them, and (c) the redirect still neutralizes the actual player regardless of DOM. When updating for a YouTube change, prefer adding a new **scoped** selector over broadening an existing one. Keep the `/shorts/` (trailing slash) vs `/shorts` (feed root) distinction intact.
