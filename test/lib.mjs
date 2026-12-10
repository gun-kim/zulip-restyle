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
  for (const entry of ["manifest.json", "src", "styles", "popup", "themes", "fonts", "icons"]) {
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
export async function setSite(env, site) {
  await env.worker.evaluate(
    async ({ host, site }) => {
      await chrome.storage.sync.set({ sites: site ? [{ host, ...site }] : [] });
    },
    { host: HOST, site },
  );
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

export async function setColorScheme(page, scheme) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.waitForTimeout(250);
}

export function outDir(name) {
  const dir = path.join(ROOT, "test", "out", name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
