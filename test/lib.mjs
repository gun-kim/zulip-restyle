// Shared Playwright helpers: launch Chromium with the extension loaded,
// log in to the test Zulip, switch the extension's settings, and open the
// screens we check.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BASE = process.env.ZULIP_URL || "https://zulip.localhost";
export const EMAIL = process.env.ZULIP_EMAIL || "admin@example.com";
export const PASSWORD = process.env.ZULIP_PASSWORD || "testpass123";
export const HOST = new URL(BASE).hostname;

// A copy of the extension with host access to the test server granted up
// front, since a permission prompt can't be clicked in an automated run.
function testExtensionDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zr-ext-"));
  for (const entry of ["manifest.json", "src", "styles", "popup", "themes", "fonts", "icons", "third_party"]) {
    fs.cpSync(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  manifest.host_permissions = [`https://${HOST}/*`, `http://${HOST}/*`];
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return dir;
}

export async function launch({ width = 1400, height = 900, colorScheme = "light" } = {}) {
  const ext = testExtensionDir();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "zr-profile-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    viewport: { width, height },
    deviceScaleFactor: 1,
    colorScheme,
    timezoneId: "UTC",
    locale: "ko-KR",
    ignoreHTTPSErrors: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server"],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  const errors = [];
  return { context, worker, extensionId, errors };
}

// Sets the site entry for the test host. null removes it (stock Zulip).
// chrome.storage.sync allows 120 writes a minute; a long visual run can
// reach that, so on the quota error wait for the minute to pass and retry.
export async function setSite(env, site) {
  for (let attempt = 0; ; attempt++) {
    try {
      await env.worker.evaluate(
        async ({ host, site }) => {
          await chrome.storage.sync.set({ sites: site ? [{ host, ...site }] : [] });
        },
        { host: HOST, site },
      );
      return;
    } catch (e) {
      if (attempt >= 2 || !/MAX_WRITE_OPERATIONS_PER_MINUTE/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 61000));
    }
  }
}

export async function login(env) {
  const page = env.context.pages()[0] || (await env.context.newPage());
  page.on("pageerror", (e) => env.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") env.errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${BASE}/login/`);
  await page.fill("#id_username", EMAIL);
  await page.fill("#id_password", PASSWORD);
  await page.click("#login_form button[type=submit]");
  await page.waitForSelector("#navbar-fixed-container", { timeout: 60000 });
  await dismissOnboarding(page);
  return page;
}

// First-login extras that would cover the screens.
export async function dismissOnboarding(page) {
  await page.waitForTimeout(1500);
  for (const name of [/Skip video/i, /No, don't ask again/i]) {
    const button = page.getByRole("button", { name });
    if (await button.count()) await button.first().click().catch(() => {});
  }
  await page.keyboard.press("Escape");
}

// Waits until the content script has applied (or cleared) the theme.
export async function waitForTheme(page, theme) {
  await page.waitForFunction(
    (t) => (document.documentElement.getAttribute("data-zr-theme") || null) === t,
    theme,
    { timeout: 10000 },
  );
  await page.waitForTimeout(250); // let transitions settle
  await page.evaluate(() => document.fonts.ready);
}

// "light" / "dark": Zulip on "automatic", the OS preference emulated.
// "zulip-light" / "zulip-dark": the theme picked in Zulip's own settings,
// with the OS set to the opposite, which takes Zulip's other CSS path.
const ZULIP_SCHEME = { automatic: 1, dark: 2, light: 3 };
export async function setColorScheme(page, mode) {
  const pinned = mode.startsWith("zulip-") ? mode.slice(6) : null;
  const os = pinned ? (pinned === "dark" ? "light" : "dark") : mode;
  await page.emulateMedia({ colorScheme: os });
  const value = ZULIP_SCHEME[pinned || "automatic"];
  await page.evaluate(async (v) => {
    const body = new URLSearchParams({ color_scheme: String(v) });
    const res = await fetch("/json/settings", { method: "PATCH", body, headers: { "X-CSRFToken": document.querySelector("input[name=csrfmiddlewaretoken]")?.value || "" } });
    if (!res.ok) throw new Error(`color_scheme: ${res.status} ${await res.text()}`);
  }, value);
  const cls = pinned === "dark" ? "dark-theme" : pinned === "light" ? null : "color-scheme-automatic";
  await page.waitForFunction(
    ([c, p]) => {
      const list = document.documentElement.classList;
      if (c) return list.contains(c);
      return !list.contains("dark-theme") && !list.contains("color-scheme-automatic");
    },
    [cls, pinned],
    { timeout: 10000 },
  );
  await page.waitForTimeout(400);
}

// Changes the logged-in user's Zulip settings, then reloads so the app
// picks them up (language needs a reload).
export async function setZulipSettings(page, settings) {
  await page.evaluate(async (s) => {
    const body = new URLSearchParams(Object.entries(s).map(([k, v]) => [k, String(v)]));
    const csrf = document.querySelector("input[name=csrfmiddlewaretoken]")?.value || "";
    const res = await fetch("/json/settings", { method: "PATCH", body, headers: { "X-CSRFToken": csrf } });
    if (!res.ok) throw new Error(`settings: ${res.status} ${await res.text()}`);
  }, settings);
  await page.reload();
  await page.waitForSelector("#navbar-fixed-container", { timeout: 60000 });
  await dismissOnboarding(page);
}

export function outDir(name) {
  const dir = path.join(ROOT, "test", "out", name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Zulip's full-window screens (settings, channel settings, drafts, a user's
// profile). Returns the spots on them that something else is drawn over,
// e.g. a layout shell, as "screen: element".
export async function overlaysCovered(page) {
  const screens = [
    ["#settings/preferences", "#settings_overlay_container .sidebar li, #settings_overlay_container .tab-container, #settings_page .settings-section.show"],
    ["#channels/subscribed", "#subscription_overlay .stream-row, #subscription_overlay .right"],
    ["#drafts", "#draft_overlay .draft-row, #draft_overlay .overlay-content"],
    ["#user/8", "#user-profile-modal .modal__container"],
  ];
  const covered = [];
  for (const [hash, sel] of screens) {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForTimeout(1500);
    const hits = await page.evaluate((sel) => {
      const out = [];
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width > 0);
      if (!els.length) return ["(nothing found to probe)"];
      for (const e of els.slice(0, 20)) {
        const b = e.getBoundingClientRect();
        for (const x of [b.left + 8, b.left + b.width / 2, b.right - 8]) {
          const y = b.top + Math.min(8, b.height / 2);
          if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit && !e.contains(hit) && !hit.contains(e) && !hit.closest(".overlay, .micromodal")) {
            out.push(hit.tagName.toLowerCase() + (hit.id ? "#" + hit.id : ""));
          }
        }
      }
      return [...new Set(out)];
    }, sel);
    for (const h of hits) covered.push(`${hash}: ${h}`);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
    await page.evaluate(() => (location.hash = "#inbox"));
    await page.waitForTimeout(600);
  }
  return covered;
}
