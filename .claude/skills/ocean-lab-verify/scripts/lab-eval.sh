#!/usr/bin/env bash
# One-off live check against THIS checkout's lab, without writing a spec: opens
# http://ocean-lab:5174/?<query> in the e2e container's headless Chromium, waits for
# __aosLab.ready, runs <js> as an async function body with `s` = window.__aosLab and
# `c` = s.control, and prints the JSON it returns. Fails on an exception, console error or page
# error (console warnings go to stderr). Uses no Playwright test runner, so it never touches
# frontend/test-results/ and may run while a suite runs (SwiftShader will be slower).
#
# Usage: lab-eval.sh '<query>' '<js>'
#   lab-eval.sh 'paused=1&quality=low' 'c.setPose({x:0,z:-1470,headingDeg:45,speedKn:6}); c.step(1); return s.ship;'
# GAME=1 keeps the Mediterranean entry. s = window.__maestrale, no c or FRAMES.
#   GAME=1 lab-eval.sh 'quality=low' 'return s.inspect()'
# Env: VIEWPORT=1280x720 (default 1600x900), SHOT=<name> (frontend/lab-captures/eval/<name>.png),
#      REDUCED_MOTION=1 (emulate the OS preference), DPR=2 (device pixel ratio),
#      FRAMES=<n> (after <js>: n × (step(1/30) + one render + screenshot) into
#      frontend/lab-captures/media/<SHOT>/0001.png...; needs paused=1; media.sh encodes them),
#      TABS=<1..4> (open that many tabs, all ready before <js> runs in each; prints {tab1, tab2...}),
#      RELOAD=1 (then reload every tab and run <js> again: {tab1Reloaded...}),
#      RESUME=1 (with FRAMES: keep frame files that already exist; media.sh sets it).
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ $# -ge 1 ] || { sed -n '1d; /^#/!q; p' "$SCRIPTS/lab-eval.sh" >&2; exit 2; }
load_note
if [ ! -f .docker/.env ] || [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$SCRIPTS/lab-up.sh" >&2
fi
# EVAL_NAME names the runner container so a caller can remove it (media.sh does on a signal).
exec "${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T ${EVAL_NAME:+--name "$EVAL_NAME"} \
  -e GAME -e VIEWPORT -e SHOT -e REDUCED_MOTION -e FRAMES -e DPR -e TABS -e RELOAD -e RESUME e2e \
  node /app/.claude/skills/ocean-lab-verify/scripts/lab-eval.mjs "$@" 2> >(grep -vE '^ Container ' >&2)
