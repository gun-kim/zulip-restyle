// Reads Zulip's color variables from a running server and saves them as
// zulip/<version>/colors.json, the input of tools/build-themes.mjs.
//
//   node tools/extract-zulip-vars.mjs            (uses the test server)
//   ZULIP_URL=https://chat.example.com ZULIP_EMAIL=... ZULIP_PASSWORD=... \
//     node tools/extract-zulip-vars.mjs
//
// It reads the stylesheets through the browser's CSSOM, so it sees exactly
// what the browser applies: `:root` holds the base values (most of them
// light-dark() pairs) and `.dark-theme:root` the few dark-only overrides.
import fs from "node:fs";
import path from "node:path";
import { launch, login, setSite, ROOT, BASE } from "../test/lib.mjs";

const env = await launch();
await setSite(env, null);
const page = await login(env);

const data = await page.evaluate(async () => {
  const base = {};
  const dark = {};
  const walk = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules && !(rule instanceof CSSStyleRule)) {
        // @media screen, @layer, @supports. Skip the prefers-color-scheme
        // copy of the dark overrides; it repeats .dark-theme:root.
        if (rule.media && /prefers-color-scheme/.test(rule.media.mediaText)) continue;
        walk(rule.cssRules);
        continue;
      }
      if (!(rule instanceof CSSStyleRule)) continue;
      const target = rule.selectorText === ":root" ? base : rule.selectorText === ".dark-theme:root" ? dark : null;
      if (!target) continue;
      for (const name of rule.style) {
        if (!/^--(color-|grey-)/.test(name)) continue;
        target[name] = rule.style
          .getPropertyValue(name)
          .replace(/\/\*[\s\S]*?\*\//g, "") // comments may hold commas
          .trim()
          .replace(/\s+/g, " ")
          .replace(/\( /g, "(")
          .replace(/ \)/g, ")");
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch {
      // Cross-origin sheet; Zulip serves its own CSS same-origin.
    }
  }
  const settings = await (await fetch("/api/v1/server_settings")).json();
  return { version: settings.zulip_version, base, dark };
});
await env.context.close();

const version = data.version.split("-")[0];
// base: the :root value. dark: the .dark-theme:root override, if any.
// A variable with only "dark" is undefined in light mode on purpose (the
// rules that use it fall back to something else there).
const vars = {};
for (const [name, value] of Object.entries(data.base)) vars[name] = { base: value };
for (const [name, value] of Object.entries(data.dark)) (vars[name] ||= {}).dark = value;

const dir = path.join(ROOT, "zulip", version);
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, "colors.json");
fs.writeFileSync(
  file,
  JSON.stringify({ zulip_version: data.version, source: BASE, vars: Object.fromEntries(Object.entries(vars).sort()) }, null, 1) + "\n",
);
console.log(`${Object.keys(vars).length} variables from Zulip ${data.version} -> ${path.relative(ROOT, file)}`);
