// Registers the content script for the sites in storage, so the extension
// runs only on Zulip servers the person added, and only where Chrome has
// granted host access.
importScripts("sites.js");

const SCRIPT_ID = "zr-main";
const CONTENT = {
  js: [
    "src/sites.js",
    "src/theme-modes.js",
    "src/scheme.js",
    "src/dynamic.js",
    "src/shell-common.js",
    "src/shell-discord.js",
    "src/shell-notion.js",
    "src/content.js",
  ],
  css: [
    "styles/themes.css",
    "styles/polish.css",
    "styles/icons.css",
    "styles/settings.css",
    "styles/layout.css",
    "styles/layout-notion.css",
    "styles/layout-discord.css",
  ],
};

async function grantedPatterns(sites) {
  const patterns = [];
  for (const site of sites || []) {
    for (const origin of zrOriginPatterns(site.host)) {
      if (await chrome.permissions.contains({ origins: [origin] })) patterns.push(origin);
    }
  }
  return [...new Set(patterns)];
}

// Registration persists across browser restarts, but we rebuild it whenever
// the site list or permissions change and on every worker start, which keeps
// it in step after an extension update too.
async function sync() {
  const { sites } = await chrome.storage.sync.get("sites");
  const matches = await grantedPatterns(sites);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (!matches.length) return;
  await chrome.scripting.registerContentScripts([
    { id: SCRIPT_ID, matches, ...CONTENT, runAt: "document_start", persistAcrossSessions: true },
  ]);
  await injectIntoOpenTabs(matches);
}

// Tabs that were already open when a site was added get the script now.
// Tabs that already run it are skipped: insertCSS would stack a second copy.
async function injectIntoOpenTabs(matches) {
  const tabs = await chrome.tabs.query({ url: matches });
  for (const tab of tabs) {
    const target = { tabId: tab.id };
    try {
      const [probe] = await chrome.scripting.executeScript({
        target,
        func: () => Boolean(globalThis.__zrLoaded),
      });
      if (probe?.result) continue;
      await chrome.scripting.insertCSS({ target, files: CONTENT.css });
      await chrome.scripting.executeScript({ target, files: CONTENT.js });
    } catch {
      // The tab may be a discarded or error page; it will load the
      // registered script on its next navigation.
    }
  }
}

let syncing = Promise.resolve();
function queueSync() {
  syncing = syncing.then(sync, sync);
  return syncing;
}

chrome.runtime.onInstalled.addListener(queueSync);
chrome.runtime.onStartup.addListener(queueSync);
chrome.permissions.onAdded.addListener(queueSync);
chrome.permissions.onRemoved.addListener(queueSync);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.sites) {
    const before = (changes.sites.oldValue || []).map((s) => s.host).sort().join();
    const after = (changes.sites.newValue || []).map((s) => s.host).sort().join();
    // Theme and option changes reach open tabs through storage events;
    // only a change in the host list needs a new registration.
    if (before !== after) queueSync();
  }
});
