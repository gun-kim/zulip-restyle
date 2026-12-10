// Compares two Zulip color snapshots, to see what an upgrade changed.
//
//   node tools/diff-zulip-vars.mjs 12.5 12.6
//
// Upgrade routine: run test/zulip/start.sh <new version>, then
// tools/extract-zulip-vars.mjs, this diff, tools/build-themes.mjs <new>,
// and the tests. Added variables are themed automatically; removed ones
// only matter if themes.json pins them in "overrides".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error("usage: node tools/diff-zulip-vars.mjs <old-version> <new-version>");
  process.exit(2);
}
const load = (v) => JSON.parse(fs.readFileSync(path.join(ROOT, "zulip", v, "colors.json"), "utf8")).vars;
const a = load(from);
const b = load(to);

const added = Object.keys(b).filter((k) => !(k in a));
const removed = Object.keys(a).filter((k) => !(k in b));
const changed = Object.keys(b).filter((k) => k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k]));

console.log(`Zulip ${from} -> ${to}: ${added.length} added, ${removed.length} removed, ${changed.length} changed`);
for (const k of added) console.log(`+ ${k}`);
for (const k of removed) console.log(`- ${k}`);
for (const k of changed) console.log(`~ ${k}\n    ${JSON.stringify(a[k])}\n    ${JSON.stringify(b[k])}`);

const themes = JSON.parse(fs.readFileSync(path.join(ROOT, "themes", "themes.json"), "utf8"));
const pinnedGone = Object.entries(themes).flatMap(([id, t]) =>
  Object.keys(t.overrides || {}).filter((k) => !(k in b)).map((k) => `${id}: ${k}`),
);
if (pinnedGone.length) {
  console.log("\nOverrides in themes.json that no longer exist:");
  for (const line of pinnedGone) console.log(`  ${line}`);
  process.exit(1);
}
