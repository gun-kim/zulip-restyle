#!/bin/bash
# Runs every test against the test server (start it with test/zulip/start.sh).
# The full visual matrix takes about an hour; pass --quick for the core
# screens at one width.
set -uo pipefail
cd "$(dirname "$0")/.."
QUICK=$([ "${1:-}" = "--quick" ] && echo 1 || echo 0)
fail=0
run() {
  echo "=== $*"
  "$@" | grep -vE '^(ok|PASS) ' | tail -15
  [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
}

run node test/unit-sites.mjs
run node test/smoke.mjs
run node test/options.mjs
run node test/shell.mjs
run node test/shell-notion.mjs

if [ "$QUICK" = 1 ]; then
  run node test/visual.mjs --themes calm,midnight --screens core --widths 1400 --shots off
  run node test/visual.mjs --themes paper --layout notion --icons thin --font hangul --screens core --widths 1400 --shots off
  run node test/visual.mjs --themes midnight --layout discord --icons bold --font hangul --screens core --widths 1400 --shots off
else
  THEMES=$(node -e 'console.log(Object.keys(require("./themes/themes.json")).join(","))')
  # Colors only: nothing may move, in both of Zulip's ways to pick dark.
  run node test/visual.mjs --themes "$THEMES" --modes light,dark,zulip-dark,zulip-light --shots off
  run node test/visual.mjs --themes calm --icons regular --shots off
  for layout in notion discord; do
    run node test/visual.mjs --themes paper,midnight --layout "$layout" --icons regular --font hangul \
      --avatars round --widths 1900,1400,1000,700 --modes light,zulip-dark --shots off
  done
  run node test/visual.mjs --themes midnight --layout discord --icons bold --font full \
    --zulip-lang ko --zulip-font-size 14 --zulip-line-height 120 --screens core --widths 1400 --shots off
fi

[ "$fail" = 0 ] && echo "ALL PASSED" || echo "SOME TESTS FAILED"
exit "$fail"
