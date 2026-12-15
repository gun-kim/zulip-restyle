// Runs at document_start on registered sites. Mostly it sets data-zr-*
// attributes on <html>; every rule in styles/ is scoped to them. It never
// adds, moves or removes Zulip's own elements, so Zulip's code sees the DOM
// it expects, and clearing the attributes restores the stock look at once.
// The one class of Zulip's it sets is its dark-mode class, so the theme's
// own brightness shows (src/scheme.js); that, too, is undone when off.
(() => {
  if (globalThis.__zrLoaded) return;
  globalThis.__zrLoaded = true;

  const CACHE_KEY = "zulip-restyle:site";
  const root = document.documentElement;

  function attrsFor(site) {
    if (!site || !site.enabled) return {};
    return {
      "data-zr-theme": site.theme,
      "data-zr-scheme": ZR_THEME_MODES[site.theme] || "light", // src/theme-modes.js
      "data-zr-layout": site.layout,
      "data-zr-icons": site.icons,
      "data-zr-font": site.font,
      "data-zr-avatars": site.avatars,
      "data-zr-width": site.width,
    };
  }

  function apply(site) {
    zrScheme.update(site && site.enabled ? site : null); // src/scheme.js
    zrDynamic.update(site && site.enabled ? site : null); // src/dynamic.js
    zrDiscordShell.update(site && site.enabled ? site : null); // src/shell-discord.js
    zrNotionShell.update(site && site.enabled ? site : null); // src/shell-notion.js
    const wanted = attrsFor(site);
    for (const name of root.getAttributeNames()) {
      if (name.startsWith("data-zr-") && !(name in wanted)) root.removeAttribute(name);
    }
    for (const [name, value] of Object.entries(wanted)) {
      if (root.getAttribute(name) !== value) root.setAttribute(name, value);
    }
  }

  function cache(site) {
    try {
      if (site) localStorage.setItem(CACHE_KEY, JSON.stringify(site));
      else localStorage.removeItem(CACHE_KEY);
    } catch {
      // Storage blocked: we only lose the flash-free first paint.
    }
  }

  // chrome.storage is async, so first paint uses the settings this page saw
  // last time; otherwise the stock colors would flash on every reload.
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) apply(JSON.parse(cached));
  } catch {
    // Corrupt cache; storage below corrects it.
  }

  function load(sites) {
    const site = zrFindSite(sites, location.hostname);
    apply(site);
    cache(site);
  }

  chrome.storage.sync.get("sites").then(({ sites }) => load(sites));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.sites) load(changes.sites.newValue);
  });
})();
