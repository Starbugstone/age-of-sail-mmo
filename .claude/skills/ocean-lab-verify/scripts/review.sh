#!/usr/bin/env bash
# Before/after visual review of THIS checkout against a base commit: the same fixed shots
# (frontend/e2e/review/shots.json) rendered on both, paired, and laid out for the maintainer to
# approve before anything is pushed. Recipe: journeys/visual-review.md.
#
# Usage: review.sh <base-ref>            e.g. review.sh origin/develop      (make review BASE=origin/develop)
#        review.sh HEAD                  renders this commit twice: every pair must come out identical
#   REVIEW_SUBJECT=ship,sea              only shots tagged with one of these (sea ship shore town land ui)
#   REVIEW_SHOTS=venice-approach,quarter only these shots
#   REVIEW_SCENE=lab|game                only the island fixture or the Mediterranean game
#   REVIEW_PRESETS=high                  presets, default high,medium (the shot list's own)
#   REVIEW_FRESH=1                       render again what an earlier run already rendered
#   REVIEW_BEFORE_LABEL=<label>          take BEFORE from lab-captures/review/<label>/ as it is (a baseline
#                                        copied from another checkout, or rendered at a commit whose SHA has
#                                        since changed): nothing is rendered for <base-ref>. The sheets show
#                                        the commit recorded with those captures.
#   REVIEW_KEEP_BASE=1                   leave the base worktree and its lab up afterwards
#   REVIEW_BASE_SUBNET=10.246.62.0/26    the base lab's network subnet when Docker's address pools are
#                                        full (LAB_SUBNET in lab-up.sh; must differ from this lab's)
#
# What it does:
#   1. BEFORE: a detached worktree of <base-ref> beside this checkout, with its own lab (own Compose
#      project and port). It is rendered by THIS checkout's shot list and runner, mounted over the
#      base's runner, so both sides are framed by the same harness. Captures of a commit are kept
#      and reused: a base that was rendered before is not set up again.
#   2. AFTER: this checkout's lab, as it is now (uncommitted work is labelled <sha>-dirty and is
#      always rendered again).
#   3. Pairs: refuses any pair whose shot or read-back framing differs, then writes the sheets,
#      index.html and report.md.
#   4. Stops the base lab and removes the base worktree.
# Output (git-ignored): frontend/lab-captures/review/<label>/<preset>/<id>.{png,json} and
# frontend/lab-captures/review/pairs/<before>__<after>/. One software-GL job at a time; a full run
# is 33 shots at two presets on each side.
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

[ $# -eq 1 ] || { sed -n '2,/^source/p' "${BASH_SOURCE[0]}" | sed '$d' >&2; exit 2; }
base_sha=$(git rev-parse --short --verify "$1^{commit}") || { echo "review.sh: '$1' is not a commit" >&2; exit 2; }
head_sha=$(git rev-parse --short HEAD)
[ -f frontend/e2e/review/shots.json ] || { echo "review.sh: this checkout has no frontend/e2e/review/shots.json" >&2; exit 2; }

before=$base_sha
after_commit=$head_sha
after_reuse=1
# Captures never count: they are git-ignored. Anything else uncommitted changes what is served.
if [ -n "$(git status --porcelain)" ]; then
  after_commit="$head_sha-dirty"
  after_reuse=0
fi
after=$after_commit
out="$ROOT/frontend/lab-captures/review"
if [ -n "${REVIEW_BEFORE_LABEL:-}" ]; then
  before=$REVIEW_BEFORE_LABEL
  [ -d "$out/$before" ] || { echo "review.sh: REVIEW_BEFORE_LABEL=$before, but there is no $out/$before" >&2; exit 2; }
fi
if [ "$after" = "$before" ]; then
  # The repeatability check: the same commit, rendered a second time from this checkout.
  after="$head_sha-repeat"
  after_reuse=0
fi
[ "${REVIEW_FRESH:-}" != 1 ] || after_reuse=0

base_dir="$(dirname "$ROOT")/$(basename "$ROOT")-review-base"
base_project="$COMPOSE_PROJECT_NAME-base"
mkdir -p "$out"
export REVIEW_SHOTS REVIEW_SUBJECT REVIEW_SCENE REVIEW_PRESETS
filters=(-e REVIEW_SHOTS -e REVIEW_SUBJECT -e REVIEW_SCENE -e REVIEW_PRESETS)
# Playwright's own output stays in the container: a review can run beside a journeys suite.
playwright=(npx playwright test --output=/tmp/review-results)
base_dc=(docker compose -f .docker/compose.yaml --env-file .docker/.env)

if [ -n "${REVIEW_BEFORE_LABEL:-}" ]; then
  echo "review  BEFORE the captures in $out/$before  →  AFTER $after_commit (this checkout)"
else
  echo "review  BEFORE $before (${1})  →  AFTER $after_commit (this checkout)"
fi
load_note

remove_base() {
  [ -d "$base_dir" ] || return 0
  if [ -f "$base_dir/.docker/.env" ]; then
    (cd "$base_dir" && COMPOSE_PROJECT_NAME=$base_project "${base_dc[@]}" --profile lab --profile e2e down --remove-orphans >/dev/null 2>&1) || true
  fi
  # A network made for REVIEW_BASE_SUBNET outlives a base that failed before `down` could run.
  [ -z "${REVIEW_BASE_SUBNET:-}" ] || docker network rm "${base_project}_default" >/dev/null 2>&1 || true
  git worktree remove --force "$base_dir" >/dev/null 2>&1 || rm -rf "$base_dir"
  git worktree prune
}
cleanup() {
  if [ "${REVIEW_KEEP_BASE:-}" = 1 ]; then
    [ ! -d "$base_dir" ] || echo "kept    $base_dir (project $base_project): remove it with 'git worktree remove --force' after stopping its lab"
  else
    remove_base
  fi
}
trap cleanup EXIT

status=0
started=$SECONDS

# --- BEFORE -----------------------------------------------------------------------------------
before_env=(-e AOS_E2E_SUITES=review -e REVIEW_LABEL="$before" -e REVIEW_COMMIT="$base_sha" "${filters[@]}")
# Without the hook the base can frame the island fixture only; say so before an hour of rendering.
if [ -n "${REVIEW_BEFORE_LABEL:-}" ] || git cat-file -e "$base_sha:frontend/apps/ocean-lab/src/atlas/capture.ts" 2>/dev/null; then
  base_hook=1
else
  base_hook=0
  echo "note    $base_sha predates the game capture hook: its Mediterranean shots cannot be framed."
  echo "        They get no BEFORE; only island-fixture shots are paired. Branches cut from the"
  echo "        harness commit or later have a full BEFORE."
  before_env+=(-e REVIEW_HOOK=0)
fi
need_base=1
if [ -n "${REVIEW_BEFORE_LABEL:-}" ]; then
  need_base=0
elif [ "${REVIEW_FRESH:-}" != 1 ]; then
  # Ask the runner whether every BEFORE capture exists already (same commit, same shot definitions).
  if "${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T "${before_env[@]}" -e REVIEW_REUSE=only e2e \
    "${playwright[@]}" --reporter=dot >/dev/null 2>&1; then
    need_base=0
    echo "before  $before: every capture is already in $out/$before (REVIEW_FRESH=1 renders again)"
  fi
fi
if [ "$need_base" = 1 ]; then
  remove_base
  echo "before  worktree $base_dir, project $base_project"
  git worktree add --detach "$base_dir" "$base_sha" >/dev/null
  [ -x "$base_dir/.claude/skills/ocean-lab-verify/scripts/lab-up.sh" ] ||
    { echo "review.sh: $base_sha has no ocean-lab-verify scripts to start its lab with" >&2; exit 1; }
  # Same dependencies: share them instead of a second npm ci (hard links; Vite's cache stays apart).
  if [ -d frontend/node_modules ] && ! node_modules_stale &&
    cmp -s frontend/package-lock.json "$base_dir/frontend/package-lock.json" &&
    cp -al frontend/node_modules "$base_dir/frontend/node_modules" 2>/dev/null; then
    rm -rf "$base_dir/frontend/node_modules/.vite"
    cp --remove-destination frontend/node_modules/.package-lock.json "$base_dir/frontend/node_modules/.package-lock.json"
    touch "$base_dir/frontend/node_modules/.package-lock.json"
    # A real copy of the dev server's pre-bundled dependencies, so the base starts warm.
    [ ! -d frontend/apps/ocean-lab/node_modules ] ||
      cp -a frontend/apps/ocean-lab/node_modules "$base_dir/frontend/apps/ocean-lab/node_modules"
  fi
  # Mount points for this checkout's runner and for the captures, created as this user.
  mkdir -p "$base_dir/frontend/e2e/review" "$base_dir/frontend/lab-captures/review"
  # The base runs its own lab-up.sh, which may predate LAB_SUBNET: create its network here. Labelled
  # as the project's default network, Compose adopts it and remove_base's `down` deletes it.
  if [ -n "${REVIEW_BASE_SUBNET:-}" ] && ! docker network inspect "${base_project}_default" >/dev/null 2>&1; then
    docker network create --subnet "$REVIEW_BASE_SUBNET" \
      --label com.docker.compose.network=default \
      --label "com.docker.compose.project=$base_project" \
      --label "com.docker.compose.version=$(docker compose version --short)" "${base_project}_default" >/dev/null
  fi
  base_up() {
    (cd "$base_dir" && env -u LAB_PORT -u LAB_PORT_AUTO -u LAB_SUBNET COMPOSE_PROJECT_NAME=$base_project \
      .claude/skills/ocean-lab-verify/scripts/lab-up.sh)
  }
  # A cold dev server can pre-bundle a dependency again during its first page load, and the health
  # check then fails on "504 (Outdated Optimize Dep)" (seen 2026-12-15). The second load is clean.
  base_up || { echo "before  the base lab failed its first health check: checking once more"; base_up; }
  t=$SECONDS
  (cd "$base_dir" && COMPOSE_PROJECT_NAME=$base_project LAB_CHECKOUT=$base_dir LAB_GIT_SHA=$base_sha \
    "${base_dc[@]}" --profile lab --profile e2e run --rm --no-deps -T \
    -v "$ROOT/frontend/e2e/review:/app/frontend/e2e/review:ro" \
    -v "$ROOT/frontend/playwright.config.ts:/app/frontend/playwright.config.ts:ro" \
    -v "$out:/app/frontend/lab-captures/review" \
    "${before_env[@]}" -e REVIEW_REUSE=$([ "${REVIEW_FRESH:-}" = 1 ] && echo 0 || echo 1) e2e "${playwright[@]}" --reporter=list) || status=1
  echo "before  rendered in $(((SECONDS - t) / 60)) min $(((SECONDS - t) % 60)) s"
  [ "${REVIEW_KEEP_BASE:-}" = 1 ] || remove_base
fi

# --- AFTER ------------------------------------------------------------------------------------
if [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$SCRIPTS/lab-up.sh"
fi
t=$SECONDS
echo "after   $after from $ROOT"
LAB_CHECKOUT=$ROOT LAB_GIT_SHA=$head_sha "${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T \
  -e AOS_E2E_SUITES=review -e REVIEW_LABEL="$after" -e REVIEW_COMMIT="$after_commit" -e REVIEW_REUSE=$after_reuse \
  "${filters[@]}" e2e "${playwright[@]}" --reporter=list || status=1
echo "after   rendered in $(((SECONDS - t) / 60)) min $(((SECONDS - t) % 60)) s"

# --- Pairs ------------------------------------------------------------------------------------
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T \
  -e AOS_E2E_SUITES=review-pair -e REVIEW_BEFORE="$before" -e REVIEW_AFTER="$after" "${filters[@]}" e2e \
  "${playwright[@]}" --reporter=list || status=1

pair="$out/pairs/${before}__${after}"
echo
echo "review  $(((SECONDS - started) / 60)) min $(((SECONDS - started) % 60)) s in all"
if [ -f "$pair/index.html" ]; then
  echo "open    $pair/index.html   (Space flips BEFORE and AFTER, D shows the difference)"
  echo "sheets  $pair/sheets/<shot>-<preset>.png"
  echo "report  $pair/report.md"
  [ "$base_hook" = 1 ] || echo "note    $base_sha predates the game capture hook: Mediterranean shots have AFTER only."
fi
[ "$status" = 0 ] || echo "FAILED  a render failed or a pair was refused: see the output above and $pair/report.md" >&2
exit $status
