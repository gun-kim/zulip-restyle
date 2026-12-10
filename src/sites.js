// Site list helpers shared by the background worker, the content script and
// the popup. Loaded as a classic script (importScripts / <script>), so it
// only defines globals prefixed with zr.
//
// A site is stored as:
//   { host: "zulip.example.com" | "*.example.com", enabled: true,
//     theme: "calm",          // id in themes/themes.json (colors)
//     layout: "zulip",        // "zulip" | "notion" | "discord" (shapes)
//     icons: "regular",       // "zulip" | "thin" | "regular" | "bold"
//     font: "hangul",         // "off" | "hangul" | "full"
//     avatars: "square",      // "square" (Zulip's) | "round"
//     width: "full" }         // "full" (Zulip's) | "narrow"

const ZR_DEFAULT_SITE = Object.freeze({
  enabled: true,
  theme: "calm",
  layout: "zulip",
  icons: "regular",
  font: "hangul",
  avatars: "square",
  width: "full",
});

// Accepts what people paste: a bare host, a URL, host:port, or *.domain.
// Returns a lowercase host pattern, or "" if the input is not usable.
function zrNormalizeHost(input) {
  let text = String(input || "").trim().toLowerCase();
  if (!text) return "";
  const wildcard = text.startsWith("*.");
  if (wildcard) text = text.slice(2);
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = `https://${text}`;
  let host;
  try {
    host = new URL(text).hostname;
  } catch {
    return "";
  }
  if (!host || host.includes("*")) return "";
  return wildcard ? `*.${host}` : host;
}

function zrHostMatches(pattern, hostname) {
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return hostname === base || hostname.endsWith(`.${base}`);
  }
  return pattern === hostname;
}

// An exact host wins over a wildcard; among wildcards the longest wins.
function zrFindSite(sites, hostname) {
  let best = null;
  for (const site of sites || []) {
    if (!zrHostMatches(site.host, hostname)) continue;
    if (!best || zrSpecificity(site.host) > zrSpecificity(best.host)) best = site;
  }
  return best ? { ...ZR_DEFAULT_SITE, ...best } : null;
}

function zrSpecificity(pattern) {
  return pattern.startsWith("*.") ? pattern.length : 10000;
}

// Match patterns for chrome.permissions and content script registration.
function zrOriginPatterns(pattern) {
  const host = pattern.startsWith("*.") ? `*.${pattern.slice(2)}` : pattern;
  return [`http://${host}/*`, `https://${host}/*`];
}
