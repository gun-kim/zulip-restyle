// Builds styles/themes.css from Zulip's color variables (zulip/<version>/
// colors.json) and the theme definitions in themes/themes.json.
//
//   node tools/build-themes.mjs [zulip-version]
//
// A theme never invents colors for Zulip's ~600 variables one by one.
// Every color literal is converted to OKLCH and adjusted by its role:
//
//   neutral  (gray, chroma below NEUTRAL_C)    -> tinted with the theme's
//            neutral hue; the tint fades out toward pure white and black
//   brand    (Zulip's blue-violet, hue 250-305) -> rotated to the theme's
//            accent hue, chroma scaled
//   anything else (red, amber, green, cyan, DM beige ...) -> unchanged,
//            so danger, warning, success and mention colors keep meaning
//
// Lightness is not changed, except by a theme's optional "darkCurve"
// (dark mode, dark colors only; see curveL). Text/background contrast
// therefore stays where Zulip put it, in light and dark mode, on every
// screen, including popovers, modals and settings that a hand-written
// theme tends to miss; the visual check holds the curved themes to it.
// themes.json can still pin individual variables with "overrides".
//
// Each theme has a fixed "mode", light or dark, which the extension shows
// whatever Zulip's own setting is (src/scheme.js); only that side of the
// generated light-dark() values is ever used. The modes also go to
// src/theme-modes.js for the content script.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseColor, rgbToOklch, oklchToRgb, formatRgb, COLOR_LITERAL } from "./color.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NEUTRAL_C = 0.008;
const BRAND = { from: 250, to: 305, center: 285 };

const version =
  process.argv[2] ||
  fs
    .readdirSync(path.join(ROOT, "zulip"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1);
const { vars, zulip_version } = JSON.parse(fs.readFileSync(path.join(ROOT, "zulip", version, "colors.json"), "utf8"));
const themes = JSON.parse(fs.readFileSync(path.join(ROOT, "themes", "themes.json"), "utf8"));

// Index of the parenthesis that closes the one opened at `open`.
function closing(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i;
  }
  throw new Error(`unbalanced: ${text}`);
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim());
}

// Picks one side of every light-dark(), however deeply nested.
function resolveMode(value, mode) {
  const at = value.indexOf("light-dark(");
  if (at === -1) return value;
  const open = at + "light-dark".length;
  const close = closing(value, open);
  const [light, dark] = splitTopLevel(value.slice(open + 1, close));
  const picked = resolveMode(mode === "light" ? light : dark, mode);
  return resolveMode(value.slice(0, at) + picked + value.slice(close + 1), mode);
}

const inBrand = (h) => h >= BRAND.from && h <= BRAND.to;

// Optional dark-mode lightness curve ("darkCurve" in themes.json).
// Below 1 it lifts a dark theme (a dimmed dark): the whole range moves up
// together (L^g), so text and links rise with the backgrounds and keep
// their contrast against them. Above 1 it sinks only the dark half
// (backgrounds, borders) toward black; sinking muted text with it would
// cost contrast, so colors above the middle stay.
function curveL(L, theme, mode) {
  const g = mode === "dark" ? theme.darkCurve : undefined;
  if (!g || g === 1) return L;
  if (g < 1) return Math.pow(L, g);
  if (L >= 0.5) return L;
  return 0.5 * Math.pow(L / 0.5, g);
}

function transformColor(literal, theme, mode) {
  const rgb = parseColor(literal);
  if (!rgb || rgb[3] === 0) return literal;
  const [L0, C, H, a] = rgbToOklch(rgb);
  const L = curveL(L0, theme, mode);
  let out;
  if (C < NEUTRAL_C) {
    let fade = Math.min(1, 1.2 * Math.sqrt(4 * L * (1 - L)));
    // "floor" keeps some tint on near-white surfaces (paper-like themes);
    // near-black stays neutral so text and shadows don't go muddy.
    if (L > 0.5) fade = Math.max(fade, theme.neutral.floor ?? 0);
    out = [L, theme.neutral.chroma[mode] * fade, theme.neutral.hue, a];
  } else if (inBrand(H)) {
    const hue = theme.accent.hue + (H - BRAND.center) * 0.5;
    out = [L, C * theme.accent.chroma, (hue + 360) % 360, a];
  } else if (L !== L0) {
    // Semantic colors keep hue and chroma but follow the curve, so tinted
    // surfaces (mentions, DMs, banners) sit right on the moved backgrounds.
    out = [L, C, H, a];
  } else {
    return literal;
  }
  return formatRgb(oklchToRgb(out));
}

function transformValue(value, theme, mode) {
  return value.replace(COLOR_LITERAL, (lit) => transformColor(lit, theme, mode));
}

function themeBlock(id, theme) {
  const both = [];
  const darkOnly = [];
  for (const [name, v] of Object.entries(vars)) {
    const pinned = theme.overrides?.[name];
    const stockDark = resolveMode(v.dark ?? v.base, "dark");
    const dark = pinned?.dark ?? transformValue(stockDark, theme, "dark");
    if (v.base === undefined) {
      // Zulip leaves it undefined in light mode, so must we.
      if (dark !== stockDark) darkOnly.push(`    ${name}: ${dark};`);
      continue;
    }
    const stockLight = resolveMode(v.base, "light");
    const light = pinned?.light ?? transformValue(stockLight, theme, "light");
    if (light === stockLight && dark === stockDark) continue;
    if (/^(inherit|initial|unset|currentcolor)$/i.test(light.trim()) && light === stockLight) {
      // light-dark() only takes colors, so a keyword light side such as
      // Zulip's light-dark(inherit, ...) can't be rebuilt. Keep Zulip's own
      // value in light mode and change only the dark one.
      if (dark !== stockDark) darkOnly.push(`    ${name}: ${dark};`);
      continue;
    }
    both.push(`    ${name}: ${light === dark ? light : `light-dark(${light}, ${dark})`};`);
  }
  for (const name of Object.keys(theme.overrides || {})) {
    if (!vars[name]) throw new Error(`theme ${id}: override ${name} is not a Zulip ${version} variable`);
  }
  const sel = `html[data-zr-theme="${id}"]`;
  let css = `${sel}:root {\n${both.join("\n")}\n}\n`;
  if (darkOnly.length) {
    // Same two triggers Zulip uses for its own dark-only values.
    const body = darkOnly.join("\n");
    css += `\n${sel}.dark-theme:root {\n${body}\n}\n`;
    css += `\n@media screen and (prefers-color-scheme: dark) {\n    ${sel}.color-scheme-automatic:root {\n${body.replace(/^/gm, "    ")}\n    }\n}\n`;
  }
  return { css, changed: both.length + darkOnly.length };
}

const header = `/* Generated by tools/build-themes.mjs from zulip/${version}/colors.json
   (Zulip ${zulip_version}) and themes/themes.json. Do not edit by hand. */\n`;
const blocks = [];
for (const [id, theme] of Object.entries(themes)) {
  if (theme.mode !== "light" && theme.mode !== "dark") throw new Error(`theme ${id}: "mode" must be "light" or "dark"`);
  const { css, changed } = themeBlock(id, theme);
  blocks.push(`/* ${theme.name}: ${changed} of ${Object.keys(vars).length} variables */\n${css}`);
  console.log(`${id}: ${changed} variables, ${theme.mode}`);
}
fs.writeFileSync(path.join(ROOT, "styles", "themes.css"), header + "\n" + blocks.join("\n"));

// Each theme's brightness, for the content script (src/scheme.js), which
// must know it at document_start, before any file could be fetched.
const modes = Object.fromEntries(Object.entries(themes).map(([id, t]) => [id, t.mode]));
fs.writeFileSync(
  path.join(ROOT, "src", "theme-modes.js"),
  `// Generated by tools/build-themes.mjs from themes/themes.json. Do not edit by hand.\n` +
    `const ZR_THEME_MODES = Object.freeze(${JSON.stringify(modes, null, 2)});\n`,
);
