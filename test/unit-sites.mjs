// Unit tests for src/sites.js and src/theme-modes.js (no browser, no server).
//   node test/unit-sites.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = vm.createContext({ URL });
vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "sites.js"), "utf8"), ctx);
const run = (code) => vm.runInContext(code, ctx);
const normalize = (s) => run(`zrNormalizeHost(${JSON.stringify(s)})`);
const find = (sites, host) => run(`zrFindSite(${JSON.stringify(sites)}, ${JSON.stringify(host)})`);
const patterns = (p) => run(`zrOriginPatterns(${JSON.stringify(p)})`);

let failed = 0;
const t = (name, fn) => {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
};

t("bare host", () => assert.equal(normalize("zulip.example.com"), "zulip.example.com"));
t("URL with path and hash", () => assert.equal(normalize("https://Zulip.Example.com/#narrow/stream/1"), "zulip.example.com"));
t("host with port", () => assert.equal(normalize("10.0.0.5:9991"), "10.0.0.5"));
t("http URL", () => assert.equal(normalize("http://chat.local/login/"), "chat.local"));
t("wildcard", () => assert.equal(normalize("*.example.com"), "*.example.com"));
t("whitespace", () => assert.equal(normalize("  zulip.example.com  "), "zulip.example.com"));
t("empty", () => assert.equal(normalize(""), ""));
t("garbage", () => assert.equal(normalize("http://"), ""));
t("wildcard in the middle is refused", () => assert.equal(normalize("a.*.example.com"), ""));

const sites = [
  { host: "*.example.com", theme: "paper" },
  { host: "chat.example.com", theme: "midnight" },
  { host: "*.team.example.com", theme: "forest" },
];
t("exact host beats wildcard", () => assert.equal(find(sites, "chat.example.com").theme, "midnight"));
t("wildcard matches subdomain", () => assert.equal(find(sites, "a.example.com").theme, "paper"));
t("wildcard matches the bare domain", () => assert.equal(find(sites, "example.com").theme, "paper"));
t("longer wildcard wins", () => assert.equal(find(sites, "x.team.example.com").theme, "forest"));
t("no match", () => assert.equal(find(sites, "example.org"), null));
t("suffix is not a subdomain", () => assert.equal(find(sites, "badexample.com"), null));
t("defaults fill missing fields", () => {
  const site = find([{ host: "z.example.com" }], "z.example.com");
  assert.equal(site.theme, "calm");
  assert.equal(site.layout, "zulip");
  assert.equal(site.icons, "regular");
  assert.equal(site.font, "hangul");
  assert.equal(site.enabled, true);
});
t("origin patterns, exact", () =>
  assert.deepEqual([...patterns("chat.example.com")], ["http://chat.example.com/*", "https://chat.example.com/*"]));
t("origin patterns, wildcard", () =>
  assert.deepEqual([...patterns("*.example.com")], ["http://*.example.com/*", "https://*.example.com/*"]));

t("src/theme-modes.js is in step with themes/themes.json", () => {
  const themes = JSON.parse(fs.readFileSync(path.join(ROOT, "themes", "themes.json"), "utf8"));
  const box = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "theme-modes.js"), "utf8") + "\nthis.modes = ZR_THEME_MODES;", box);
  const want = Object.fromEntries(Object.entries(themes).map(([id, theme]) => [id, theme.mode]));
  assert.equal(JSON.stringify(box.modes), JSON.stringify(want), "run node tools/build-themes.mjs");
  for (const [id, mode] of Object.entries(want)) assert.ok(mode === "light" || mode === "dark", `${id}: ${mode}`);
});

process.exit(failed ? 1 : 0);
