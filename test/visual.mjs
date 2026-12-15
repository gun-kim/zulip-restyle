// Visual regression check against a running Zulip. For every screen it
// captures stock Zulip, switches the theme on in the same page, captures
// again and compares: element geometry, horizontal overflow, text contrast.
// Screenshots of both states go to test/out/visual/.
//
//   node test/visual.mjs [--themes calm,ink] [--modes light,dark]
//                        [--widths 1400,1000,700] [--screens all|core|id,id]
//                        [--font off|hangul|full] [--avatars square|round]
//                        [--width full|narrow] [--layout zulip|notion|discord]
//                        [--icons zulip|thin|regular|bold]
//                        [--zulip-lang ko] [--zulip-font-size 14] [--zulip-line-height 140]
//                        [--geometry on|off] [--shots on|off] [--warnings on|off]
//
// Geometry must not move at all unless an option that changes layout is on
// (font, width); pass --geometry off for those runs.
import fs from "node:fs";
import path from "node:path";
import { launch, login, setSite, waitForTheme, setColorScheme, setZulipSettings, outDir, ROOT } from "./lib.mjs";
import { capture, compare, pathsFor } from "./measure.mjs";
import { screens as allScreens } from "./screens.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, list) => {
    if (a.startsWith("--")) acc.push([a.slice(2), list[i + 1]]);
    return acc;
  }, []),
);
const themes = (args.themes || "calm").split(",");
const modes = (args.modes || "light,dark").split(",");
// A theme has its own brightness whatever Zulip's setting is (src/scheme.js),
// so it is compared with stock Zulip in that brightness, under each of the
// modes given that reach it ("light"/"zulip-light", "dark"/"zulip-dark").
const THEME_MODES = Object.fromEntries(
  Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, "themes", "themes.json"), "utf8"))).map(([id, t]) => [id, t.mode]),
);
const brightness = (mode) => (mode.endsWith("dark") ? "dark" : "light");
const widths = (args.widths || "1400,1000,700").split(",").map(Number);
const font = args.font || "off";
const layoutPreset = args.layout || "zulip";
const layoutChanging = font !== "off" || (args.width && args.width !== "full") || layoutPreset !== "zulip";
const geometry = (args.geometry || (layoutChanging ? "off" : "on")) === "on";
const shots = (args.shots || "on") === "on";
// The reading-width option moves every column on purpose; the alignment
// rules still apply.
// The Discord and Notion layouts give the left column to their own
// shells, which moves every column on purpose too.
const skeletonIgnore = args.width === "narrow" || ["discord", "notion"].includes(args.layout) ? ["*"] : [];
const site = {
  enabled: true,
  layout: layoutPreset,
  icons: args.icons || "zulip",
  font,
  avatars: args.avatars || "square",
  width: args.width || "full",
};

const pick = (all, width) => {
  const list = all.filter((s) => !s.widths || s.widths(width));
  const which = args.screens || "all";
  if (which === "all") return width >= 1400 ? list : list.filter((s) => s.core || s.widths);
  if (which === "core") return list.filter((s) => s.core);
  const ids = which.split(",");
  return list.filter((s) => ids.includes(s.id));
};

// Zulip's own personal settings to test under, restored at the end.
const zulipSettings = {};
if (args["zulip-lang"]) zulipSettings.default_language = args["zulip-lang"];
if (args["zulip-font-size"]) zulipSettings.web_font_size_px = args["zulip-font-size"];
if (args["zulip-line-height"]) zulipSettings.web_line_height_percent = args["zulip-line-height"];

const out = outDir("visual");
const report = [];
let failures = 0;

for (const width of widths) {
  const env = await launch({ width, height: 900 });
  await setSite(env, null);
  const page = await login(env);
  if (Object.keys(zulipSettings).length) await setZulipSettings(page, zulipSettings);
  for (const mode of modes) {
    const modeThemes = themes.filter((t) => THEME_MODES[t] === brightness(mode));
    if (!modeThemes.length) continue;
    await setColorScheme(page, mode);
    for (const screen of pick(allScreens(), width)) {
      const tag = `${width}/${mode}/${screen.id}`;
      env.errors.length = 0;
      try {
        await setSite(env, null);
        await waitForTheme(page, null);
        await screen.reset(page);
        await screen.open(page);
        const stock = await page.evaluate(capture);
        if (shots) await page.screenshot({ path: path.join(out, `${width}-${mode}-${screen.id}--stock.png`) });
        for (const theme of modeThemes) {
          await setSite(env, { ...site, theme });
          await waitForTheme(page, theme);
          const themed = await page.evaluate(capture);
          if (shots) await page.screenshot({ path: path.join(out, `${width}-${mode}-${screen.id}--${theme}.png`) });
          const result = compare(stock, themed, { geometry: geometry && screen.geometry !== false, skeletonIgnore });
          const all = [...result.issues, ...result.warnings];
          const ids = all.flatMap((i) => i.examples.map((e) => e.id)).filter((id) => id !== undefined);
          const where = ids.length ? await page.evaluate(pathsFor, ids) : {};
          for (const issue of all) for (const e of issue.examples) if (e.id !== undefined) e.where ||= where[e.id];
          const errors = env.errors.filter((e) => !/favicon|Failed to load resource/.test(e));
          if (errors.length) result.issues.push({ kind: "page-error", count: errors.length, examples: errors.slice(0, 3) });
          if (result.issues.length) failures++;
          report.push({ tag, theme, ...result });
          const status = result.issues.length ? "FAIL" : "ok  ";
          const detail = [
            ...result.issues.map((i) => `${i.kind}×${i.count}`),
            ...result.warnings.map((w) => `(warn ${w.kind}×${w.count})`),
          ].join(" ");
          console.log(`${status} ${tag} [${theme}] text=${result.textCount} min=${result.minContrast.toFixed(2)} ${detail}`);
        }
      } catch (e) {
        failures++;
        report.push({ tag, error: e.message.split("\n")[0] });
        console.log(`ERR  ${tag}: ${e.message.split("\n")[0]}`);
      } finally {
        // Screens that change Zulip state (collapsed sidebars) undo it.
        await screen.close?.(page).catch((e) => console.log(`ERR  ${tag} close: ${e.message.split("\n")[0]}`));
      }
    }
  }
  await env.context.close();
}

if (Object.keys(zulipSettings).length) {
  const env = await launch();
  const page = await login(env);
  await setZulipSettings(page, { default_language: "en", web_font_size_px: 16, web_line_height_percent: 140 });
  await env.context.close();
}

fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
for (const r of report) {
  for (const issue of [...(r.issues || []), ...(args.warnings === "on" ? r.warnings || [] : [])]) {
    console.log(`\n${r.tag} [${r.theme}] ${issue.kind} ×${issue.count}`);
    for (const e of issue.examples) console.log("   ", JSON.stringify(e));
  }
}
console.log(`\n${report.length} checks, ${failures} with problems. Screenshots: ${out}`);
process.exit(failures ? 1 : 0);
