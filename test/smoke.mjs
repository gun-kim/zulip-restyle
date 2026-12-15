// Stage 0 check: the extension plumbing works against a real Zulip.
//   node test/smoke.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launch, login, setSite, waitForTheme, outDir, BASE, ROOT } from "./lib.mjs";

const out = outDir("smoke");
const env = await launch();
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message}`);
  }
};

const site = { enabled: true, theme: "calm", layout: "zulip", icons: "regular", font: "hangul", avatars: "square", width: "full" };
let page;

await check("Zulip loads with no site registered", async () => {
  page = await login(env);
  assert.equal(await page.getAttribute("html", "data-zr-theme"), null);
});

await check("adding the site reaches the already-open tab", async () => {
  await setSite(env, site);
  await waitForTheme(page, "calm");
  const attrs = await page.evaluate(() =>
    Object.fromEntries(
      document.documentElement.getAttributeNames()
        .filter((n) => n.startsWith("data-zr-"))
        .map((n) => [n, document.documentElement.getAttribute(n)]),
    ),
  );
  assert.deepEqual(attrs, {
    "data-zr-theme": "calm",
    "data-zr-layout": "zulip",
    "data-zr-icons": "regular",
    "data-zr-font": "hangul",
    "data-zr-avatars": "square",
    "data-zr-width": "full",
  });
});

await check("option changes apply live", async () => {
  await setSite(env, { ...site, width: "narrow", font: "off" });
  await page.waitForFunction(() => document.documentElement.dataset.zrWidth === "narrow");
  assert.equal(await page.getAttribute("html", "data-zr-font"), "off");
});

await check("disabling clears every attribute", async () => {
  await setSite(env, { ...site, enabled: false });
  await waitForTheme(page, null);
  const left = await page.evaluate(() =>
    document.documentElement.getAttributeNames().filter((n) => n.startsWith("data-zr-")),
  );
  assert.deepEqual(left, []);
});

await check("registered script applies on reload, before Zulip renders", async () => {
  await setSite(env, site);
  await waitForTheme(page, "calm");
  await page.reload();
  // The attribute must already be there when the app's DOM appears.
  const early = await page.evaluate(() => document.documentElement.getAttribute("data-zr-theme"));
  assert.equal(early, "calm");
  await page.waitForSelector("#navbar-fixed-container", { timeout: 60000 });
});

await check("bundled Pretendard loads from the extension", async () => {
  const loaded = await page.evaluate(async () => {
    await document.fonts.load('16px "ZR Pretendard Hangul"', "한글");
    return document.fonts.check('16px "ZR Pretendard Hangul"', "한글");
  });
  assert.equal(loaded, true);
});

await check("Zulip DOM is untouched (no extension elements)", async () => {
  // Only our own <style> in <head> (channel colors for the theme's mode).
  await page.waitForSelector("#zr-dynamic", { state: "attached" });
  const extra = await page.evaluate(() => [
    document.body.querySelectorAll("[class*='zr-'], [id^='zr-']").length,
    [...document.head.querySelectorAll("[class*='zr-'], [id^='zr-']")].map((n) => `${n.tagName.toLowerCase()}#${n.id}`),
  ]);
  assert.deepEqual(extra, [0, ["style#zr-dynamic"]]);
});

await check("discord layout generates DM avatar rules without touching Zulip's DOM", async () => {
  await setSite(env, { ...site, layout: "discord" });
  await page.waitForFunction(() => document.documentElement.dataset.zrLayout === "discord");
  await page.waitForFunction(() => /\/avatar\/\d+/.test(document.getElementById("zr-dynamic")?.textContent || ""));
  const extra = await page.evaluate(() => document.body.querySelectorAll("[class*='zr-'], [id^='zr-']").length);
  assert.equal(extra, 0);
  await setSite(env, { ...site, layout: "zulip" });
  await page.waitForFunction(() => !/\/avatar\//.test(document.getElementById("zr-dynamic")?.textContent || "/avatar/"));
});

await check("removing the site turns it off", async () => {
  await setSite(env, null);
  await waitForTheme(page, null);
});

await check("popup renders the site list", async () => {
  await setSite(env, site);
  const popup = await env.context.newPage();
  await popup.setViewportSize({ width: 360, height: 420 });
  await popup.goto(`chrome-extension://${env.extensionId}/popup/popup.html`);
  await popup.waitForSelector(".site .host");
  assert.equal(await popup.textContent(".site .host"), new URL(BASE).hostname);
  assert.equal(await popup.inputValue('[data-field="theme"]'), "calm");
  await popup.screenshot({ path: path.join(out, "popup.png") });
  await popup.close();
});

await check("every generated theme value is a valid color", async () => {
  const css = fs.readFileSync(path.join(ROOT, "styles", "themes.css"), "utf8");
  const decls = [...css.matchAll(/^\s*(--[\w-]+):\s*(.+);$/gm)].map((m) => [m[1], m[2]]);
  const bad = await page.evaluate(
    (list) => list.filter(([, value]) => !CSS.supports("color", value)),
    decls,
  );
  assert.ok(decls.length > 1000, `only ${decls.length} declarations found`);
  assert.deepEqual(bad.slice(0, 5), []);
});

await check("no page errors", async () => {
  const errors = env.errors.filter((e) => !/favicon|Failed to load resource/.test(e));
  assert.deepEqual(errors, []);
});

await env.context.close();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
