// Minimal color math for the theme builder: parse the color literals Zulip
// uses (hsl, rgb, hex, a few keywords), convert to and from OKLCH, and map
// out-of-gamut results back into sRGB by lowering chroma.

const NAMED = {
  white: [255, 255, 255, 1],
  black: [0, 0, 0, 1],
  transparent: [0, 0, 0, 0],
};

const num = (s) => parseFloat(s);
const pct = (s) => (s.endsWith("%") ? num(s) / 100 : num(s));
const alpha = (s) => (s === undefined ? 1 : pct(s));

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

// Returns [r, g, b, a] with r,g,b in 0..255, or null if not a literal we know.
export function parseColor(text) {
  const t = text.trim().toLowerCase();
  if (NAMED[t]) return [...NAMED[t]];
  let m = t.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const v = (i) => parseInt(h.slice(i, i + 2), 16);
    return [v(0), v(2), v(4), h.length === 8 ? v(6) / 255 : 1];
  }
  m = t.match(/^(hsla?|rgba?)\((.*)\)$/);
  if (!m) return null;
  const parts = m[2].replace(/,/g, " ").replace("/", " / ").split(/\s+/).filter(Boolean);
  const slash = parts.indexOf("/");
  const comps = slash === -1 ? parts.slice(0, 3) : parts.slice(0, slash);
  const a = slash === -1 ? parts[3] : parts[slash + 1];
  if (comps.length !== 3) return null;
  if (m[1].startsWith("hsl")) {
    const [r, g, b] = hslToRgb(num(comps[0]), pct(comps[1]), pct(comps[2]));
    return [r, g, b, alpha(a)];
  }
  const ch = (s) => (s.endsWith("%") ? (num(s) / 100) * 255 : num(s));
  return [ch(comps[0]), ch(comps[1]), ch(comps[2]), alpha(a)];
}

const toLinear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function rgbToOklch([r, g, b, a = 1]) {
  const [lr, lg, lb] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return [L, C, H, a];
}

function oklchToLinear([L, C, H]) {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (lin) => lin.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

// Lowers chroma until the color fits in sRGB, keeping lightness and hue.
export function oklchToRgb([L, C, H, a = 1]) {
  L = Math.min(1, Math.max(0, L));
  let lin = oklchToLinear([L, C, H]);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear([L, mid, H]))) lo = mid;
      else hi = mid;
    }
    lin = oklchToLinear([L, lo, H]);
  }
  return [...lin.map((v) => Math.min(255, Math.max(0, fromLinear(Math.min(1, Math.max(0, v)))))), a];
}

export function formatRgb([r, g, b, a = 1]) {
  const c = [r, g, b].map((v) => Math.round(v));
  if (a >= 0.999) return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  return `rgb(${c.join(" ")} / ${Math.round(a * 1000) / 10}%)`;
}

// Finds color literals in a CSS value, so they can be replaced in place.
export const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|(?<![\w-])(?:hsla?|rgba?)\([^()]*\)|(?<![\w-])(?:white|black|transparent)(?![\w-])/g;
