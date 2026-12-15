// Popup: add sites, request host access, and edit per-site options.
// Settings live in chrome.storage.sync under "sites" (see src/sites.js).

const $ = (sel) => document.querySelector(sel);
let themes = {};

async function getSites() {
  const { sites } = await chrome.storage.sync.get("sites");
  return sites || [];
}

async function saveSites(sites) {
  await chrome.storage.sync.set({ sites });
}

async function hasAccess(host) {
  return chrome.permissions.contains({ origins: zrOriginPatterns(host) });
}

// Must run straight from a click: Chrome only shows the permission prompt
// during a user gesture, so nothing async may come before it.
function requestAccess(host) {
  return chrome.permissions.request({ origins: zrOriginPatterns(host) });
}

async function addSite(input) {
  const host = zrNormalizeHost(input);
  const error = $("#add-error");
  if (!host) {
    error.textContent = "주소를 이해하지 못했습니다.";
    error.hidden = false;
    return;
  }
  error.hidden = true;
  const granted = await requestAccess(host);
  const sites = await getSites();
  if (!sites.some((s) => s.host === host)) {
    sites.push({ host, ...ZR_DEFAULT_SITE });
    await saveSites(sites);
  }
  if (!granted) {
    error.textContent = "접근 권한을 허용해야 테마가 적용됩니다.";
    error.hidden = false;
  }
  await render();
}

async function updateSite(host, patch) {
  const sites = await getSites();
  const site = sites.find((s) => s.host === host);
  if (!site) return;
  Object.assign(site, patch);
  await saveSites(sites);
}

async function removeSite(host) {
  const sites = (await getSites()).filter((s) => s.host !== host);
  await saveSites(sites);
  await chrome.permissions.remove({ origins: zrOriginPatterns(host) }).catch(() => {});
  await render();
}

// Each theme is light or dark of its own, whatever Zulip's setting is, so
// the list says which.
function fillThemes(select) {
  for (const [id, theme] of Object.entries(themes)) {
    select.append(new Option(`${theme.name} · ${theme.mode === "dark" ? "다크" : "라이트"}`, id));
  }
}

async function render() {
  const list = $("#sites");
  list.replaceChildren();
  const sites = await getSites();
  $("#empty").hidden = sites.length > 0;
  for (const stored of sites) {
    const site = { ...ZR_DEFAULT_SITE, ...stored };
    const item = $("#site-template").content.firstElementChild.cloneNode(true);
    item.querySelector(".host").textContent = site.host;
    fillThemes(item.querySelector('[data-field="theme"]'));
    for (const field of item.querySelectorAll("[data-field]")) {
      const key = field.dataset.field;
      if (field.type === "checkbox") field.checked = Boolean(site[key]);
      else field.value = site[key];
      field.addEventListener("change", async () => {
        const value = field.type === "checkbox" ? field.checked : field.value;
        await updateSite(site.host, { [key]: value });
        if (key === "theme") describe(item, value);
      });
    }
    describe(item, site.theme);
    item.querySelector(".remove").addEventListener("click", () => removeSite(site.host));
    const warn = item.querySelector(".needs-permission");
    warn.hidden = await hasAccess(site.host);
    item.querySelector(".grant").addEventListener("click", async () => {
      if (await requestAccess(site.host)) warn.hidden = true;
    });
    list.append(item);
  }
}

function describe(item, themeId) {
  item.querySelector(".theme-desc").textContent = themes[themeId]?.description || "";
}

async function showCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url;
  try {
    url = new URL(tab?.url || "");
  } catch {
    return;
  }
  if (!/^https?:$/.test(url.protocol)) return;
  const sites = await getSites();
  if (zrFindSite(sites, url.hostname)) return;
  $("#current-host").textContent = url.hostname;
  $("#current").hidden = false;
  $("#add-current").addEventListener("click", () => addSite(url.hostname));
}

$("#add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  addSite($("#add-input").value).then(() => ($("#add-input").value = ""));
});

(async () => {
  themes = await (await fetch(chrome.runtime.getURL("themes/themes.json"))).json();
  await showCurrentTab();
  await render();
})();
