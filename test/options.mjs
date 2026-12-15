// Checks that every option actually does what it says (visual.mjs only
// checks that nothing breaks), and that the popup controls work.
//   node test/options.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launch, login, setSite, waitForTheme, setColorScheme, ROOT, HOST } from "./lib.mjs";

const THEME_DEFS = JSON.parse(fs.readFileSync(path.join(ROOT, "themes", "themes.json"), "utf8"));
const THEMES = Object.keys(THEME_DEFS);
const THEME_MODES = Object.fromEntries(THEMES.map((t) => [t, THEME_DEFS[t].mode]));
const BASE_SITE = { enabled: true, theme: "calm", layout: "zulip", icons: "zulip", font: "off", avatars: "square", width: "full" };

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split("\n")[0]}`);
  }
};

const env = await launch({ width: 1900 });
await setSite(env, null);
const page = await login(env);
const ids = await page.evaluate(async () =>
  Object.fromEntries((await (await fetch("/json/streams")).json()).streams.map((s) => [s.name, s.stream_id])),
);
await page.evaluate((id) => (location.hash = `#narrow/channel/${id}-x`), ids["작전과"]);
await page.waitForSelector(".message-list .message_row", { state: "visible" });
await page.waitForTimeout(800);

// Everything the options are supposed to change, in one read.
const measure = () =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const cs = (s, pseudo) => (q(s) ? getComputedStyle(q(s), pseudo) : null);
    return {
      background: cs("#main_div")?.backgroundColor,
      mention: cs(".rendered_markdown .user-mention")?.backgroundColor,
      // Zulip's code colors recipient bars for its own light/dark setting.
      bar: cs(".message_header_stream .message-header-contents")?.backgroundColor,
      scheme: getComputedStyle(document.documentElement).colorScheme,
      zulipClass: [...document.documentElement.classList].filter((c) => c === "dark-theme" || c === "color-scheme-automatic").join(" "),
      sidebar: cs("#left-sidebar-navigation-area")?.color,
      headerHeight: q("#message_view_header")?.getBoundingClientRect().height,
      // Where Zulip starts the feed: --navbar-fixed-height, as it resolves.
      feedOffset: parseFloat(getComputedStyle(q("#message_feed_container") || document.body).paddingTop) || 0,
      pageTitle: q("zr-notion-page")?.shadowRoot?.querySelector(".page-title")?.textContent.trim() || null,
      viewsTitle: cs("#views-label-container .left-sidebar-title > span")?.textTransform,
      folderHue: cs("#stream-list-1-container")?.getPropertyValue("--zr-folder-hue").trim(),
      dmAvatar: cs('.dm-box[data-is-group="false"] .conversation-partners-icon')?.backgroundImage,
      descBorder: cs("#message_view_header .narrow_description")?.borderLeftWidth,
      messageAvatar: cs(".message-list .inline_profile_picture")?.borderRadius,
      iconMask: cs(".zulip-icon-inbox", "::before")?.webkitMaskImage,
      bodyFont: cs("body")?.fontFamily,
      middleWidth: q(".app-main .column-middle")?.getBoundingClientRect().width,
    };
  });

const apply = async (patch) => {
  const site = { ...BASE_SITE, ...patch };
  await setSite(env, site);
  await page.waitForFunction(
    (s) => {
      const d = document.documentElement.dataset;
      return d.zrTheme === s.theme && d.zrLayout === s.layout && d.zrIcons === s.icons && d.zrFont === s.font && d.zrAvatars === s.avatars && d.zrWidth === s.width;
    },
    site,
    { timeout: 10000 },
  );
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  return measure();
};

// How each theme looks under each of Zulip's light/dark settings.
const looks = {};
for (const mode of ["light", "dark", "zulip-dark", "zulip-light"]) {
  await setSite(env, null);
  await waitForTheme(page, null);
  await setColorScheme(page, mode);
  const stock = await measure();
  // A theme may keep Zulip's background (mono is plain gray), but it must
  // change something, and no two themes may look the same.
  await check(`[${mode}] every color theme changes the colors, and each differently`, async () => {
    const seen = new Map();
    const print = (m) => `${m.background} / ${m.mention}`;
    for (const theme of THEMES) {
      const m = await apply({ theme });
      (looks[theme] ||= {})[mode] = m;
      assert.notEqual(print(m), print(stock), `${theme} looks like stock`);
      assert.ok(!seen.has(print(m)), `${theme} looks like ${seen.get(print(m))}`);
      seen.set(print(m), theme);
    }
  });
  await check(`[${mode}] turning the theme off gives Zulip its own light/dark back`, async () => {
    await setSite(env, null);
    await waitForTheme(page, null);
    const m = await measure();
    assert.equal(m.zulipClass, stock.zulipClass);
    assert.equal(m.scheme, stock.scheme);
    assert.equal(m.bar, stock.bar);
  });
}
await check("each color theme has its own brightness, whatever Zulip's setting", async () => {
  for (const theme of THEMES) {
    const want = THEME_MODES[theme] === "dark" ? "dark" : "light";
    const [first, ...rest] = Object.entries(looks[theme] || {});
    assert.ok(first, `${theme} was not measured`);
    for (const [mode, m] of [first, ...rest]) {
      assert.equal(m.scheme, want, `${theme} under ${mode}: color-scheme ${m.scheme}`);
      assert.equal(m.zulipClass, want === "dark" ? "dark-theme" : "", `${theme} under ${mode}: classes "${m.zulipClass}"`);
    }
    for (const [mode, m] of rest) {
      for (const key of ["background", "mention", "bar"]) {
        assert.equal(m[key], first[1][key], `${theme}: ${key} under ${mode} differs from ${first[0]}`);
      }
    }
  }
});
await setColorScheme(page, "light");
await setSite(env, null);
await waitForTheme(page, null);
const stock = await measure();

await check("layout notion: page title, sentence case, folder colors", async () => {
  await apply({ layout: "notion" });
  // On wide screens the Notion shell draws the title above the feed, and
  // Zulip moves the feed down to make room for it.
  await page.waitForFunction(() => document.querySelector("zr-notion-page")?.shadowRoot?.querySelector(".page-title")?.textContent.trim() === "작전과");
  const m = await measure();
  assert.equal(m.pageTitle, "작전과");
  assert.ok(m.feedOffset > stock.feedOffset + 50, `feed offset ${m.feedOffset} vs ${stock.feedOffset}`);
  assert.equal(m.viewsTitle, "lowercase");
  assert.match(m.folderHue, /^\d+$/);
});

await check("layout discord: DM avatars, header divider, round avatars", async () => {
  await apply({ layout: "discord" });
  await page.waitForFunction(() =>
    /\/avatar\/\d+/.test(getComputedStyle(document.querySelector('.dm-box[data-is-group="false"] .conversation-partners-icon')).backgroundImage),
  );
  const m = await measure();
  assert.equal(m.descBorder, "1px");
  assert.equal(m.messageAvatar, "50%");
});

await check("layout zulip leaves Zulip's shapes alone", async () => {
  const m = await apply({ layout: "zulip" });
  assert.equal(m.headerHeight, stock.headerHeight);
  assert.equal(m.feedOffset, stock.feedOffset);
  assert.equal(m.pageTitle, null);
  assert.equal(m.viewsTitle, stock.viewsTitle);
  assert.equal(m.dmAvatar, stock.dmAvatar);
  assert.equal(m.messageAvatar, stock.messageAvatar);
});

await check("icons: Zulip's glyphs, or a different Phosphor set per weight", async () => {
  const zulip = await apply({ icons: "zulip" });
  assert.equal(zulip.iconMask, "none");
  const masks = new Set();
  for (const icons of ["thin", "regular", "bold"]) {
    const m = await apply({ icons });
    assert.match(m.iconMask, /^url\("data:image\/svg\+xml/, `${icons}: ${m.iconMask?.slice(0, 40)}`);
    masks.add(m.iconMask);
  }
  assert.equal(masks.size, 3);
});

await check("font: off keeps Zulip's, hangul adds Pretendard for Hangul, full uses Pretendard", async () => {
  assert.equal((await apply({ font: "off" })).bodyFont, stock.bodyFont);
  assert.match((await apply({ font: "hangul" })).bodyFont, /^"ZR Pretendard Hangul", "Source Sans 3 VF"/);
  assert.match((await apply({ font: "full" })).bodyFont, /^"ZR Pretendard", "Source Sans 3 VF"/);
});

await check("avatars: round, or Zulip's", async () => {
  assert.equal((await apply({ avatars: "round" })).messageAvatar, "50%");
  assert.equal((await apply({ avatars: "square" })).messageAvatar, stock.messageAvatar);
});

await check("width: narrow makes the middle column narrower at 1900px", async () => {
  const m = await apply({ width: "narrow" });
  assert.ok(m.middleWidth < stock.middleWidth - 100, `${m.middleWidth} vs ${stock.middleWidth}`);
  assert.equal((await apply({ width: "full" })).middleWidth, stock.middleWidth);
});

await check("disabled site: everything back to stock", async () => {
  await apply({ theme: "midnight", layout: "discord", icons: "bold", font: "full", avatars: "round", width: "narrow" });
  await setSite(env, { ...BASE_SITE, theme: "midnight", layout: "discord", enabled: false });
  await waitForTheme(page, null);
  await page.waitForTimeout(300);
  assert.deepEqual(await measure(), stock);
});

await check("Zulip's theme and font size settings are hidden while on, back when off", async () => {
  const visible = () =>
    page.evaluate(() => {
      const shown = (el) => Boolean(el) && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0;
      return {
        theme: shown(document.querySelector("#user_color_scheme")?.closest(".input-group")),
        fontSize: shown(document.querySelector("#user-preferences .font-size-setting")),
        lineSpacing: shown(document.querySelector("#user-preferences .line-height-setting")),
      };
    });
  await page.evaluate(() => (location.hash = "#settings/preferences"));
  await page.waitForSelector("#user-preferences", { state: "visible" });
  await apply({});
  assert.deepEqual(await visible(), { theme: false, fontSize: false, lineSpacing: true });
  await setSite(env, null);
  await waitForTheme(page, null);
  assert.deepEqual(await visible(), { theme: true, fontSize: true, lineSpacing: true });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
});

// ---------- Popup ----------
const popup = await env.context.newPage();
const openPopup = async () => {
  await popup.goto(`chrome-extension://${env.extensionId}/popup/popup.html`);
  await popup.waitForSelector(".site .host");
};
const stored = () => env.worker.evaluate(async () => (await chrome.storage.sync.get("sites")).sites);

await check("popup: each select saves and reaches the open Zulip tab", async () => {
  await setSite(env, BASE_SITE);
  await openPopup();
  const choices = { theme: "forest", layout: "notion", icons: "thin", font: "full", avatars: "round", width: "narrow" };
  for (const [field, value] of Object.entries(choices)) {
    await popup.selectOption(`[data-field="${field}"]`, value);
  }
  await page.waitForFunction((c) => {
    const d = document.documentElement.dataset;
    return d.zrTheme === c.theme && d.zrLayout === c.layout && d.zrIcons === c.icons && d.zrFont === c.font && d.zrAvatars === c.avatars && d.zrWidth === c.width;
  }, choices);
  const [site] = await stored();
  for (const [field, value] of Object.entries(choices)) assert.equal(site[field], value, field);
});

await check("popup: the switch turns the site off and on", async () => {
  await popup.uncheck('[data-field="enabled"]');
  await waitForTheme(page, null);
  await popup.check('[data-field="enabled"]');
  await waitForTheme(page, "forest");
});

await check("popup: settings survive reopening the popup", async () => {
  await openPopup();
  assert.equal(await popup.inputValue('[data-field="layout"]'), "notion");
  assert.equal(await popup.inputValue('[data-field="icons"]'), "thin");
});

await check("popup: remove deletes the site and clears the tab", async () => {
  await popup.click(".site .remove");
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-zr-theme"));
  assert.deepEqual(await stored(), []);
  await popup.waitForSelector("#empty", { state: "visible" });
});

await check("popup: adding by address normalizes it and applies the defaults", async () => {
  await popup.fill("#add-input", `https://${HOST}/#narrow/channel/1`);
  await popup.click('#add-form button[type="submit"]');
  await popup.waitForSelector(".site .host");
  const [site] = await stored();
  assert.equal(site.host, HOST);
  await waitForTheme(page, "calm");
});

await check("popup: a bad address shows an error and saves nothing", async () => {
  await setSite(env, null);
  await openPopup().catch(() => {});
  await popup.fill("#add-input", "http://");
  await popup.click('#add-form button[type="submit"]');
  await popup.waitForSelector("#add-error", { state: "visible" });
  assert.deepEqual((await stored()) || [], []);
});

await env.context.close();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
