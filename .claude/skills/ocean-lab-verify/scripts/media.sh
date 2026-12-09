#!/usr/bin/env bash
# Deterministic clip of the lab: open it paused, run <setup js>, then render <frames> frames,
# each after exactly one fixed step (control.step(1/30)), and encode them with the host's ffmpeg
# as H.264 (yuv420p, 30 fps, CRF 18) to frontend/lab-captures/media/<name>.mp4. The same commit,
# query and setup give the same simulation state per frame. Not deterministic: anything driven by
# rendered frames rather than the simulation clock (camera smoothing is snapped by step(); particle
# animation is not). Raw output stays in lab-captures/; nothing from it is committed (SKILL.md,
# Evidence). SwiftShader frame times are never performance evidence.
#
# Usage: media.sh <name> <frames> '<query with paused=1>' ['<setup js>']
#        media.sh <name> --encode     encode the frames already in lab-captures/media/<name>/
#   VIEWPORT=1280x720 media.sh helm-turn 90 'paused=1&quality=high&zoom=0.2&sails=full' 'c.setHelm({rudder: 0.6});'
# Cut off: the frames written so far stay. On SIGTERM, SIGINT or SIGHUP this script removes its
# own Docker runner (named <project>-media-<name>-<pid>; without that the runner keeps rendering
# after the caller is gone and nothing encodes), encodes the frames it has to <name>-partial.mp4
# and exits 143; a failed run does the same with its own exit status. Finish with the same command
# and RESUME=1 (renders only the missing frames; the frames are byte-identical between runs), or
# keep what is there with --encode. After SIGKILL, `down.sh --runs` first.
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
usage() { sed -n '2,18p' "$SCRIPTS/media.sh" >&2; exit 2; }
name=${1:-}
case "$name" in *[!a-zA-Z0-9_-]* | '') echo "name: letters, digits, - and _ only" >&2; usage ;; esac
command -v ffmpeg >/dev/null || { echo "ffmpeg not found (see the media-tooling skill for a no-sudo install)" >&2; exit 1; }
dir="$ROOT/frontend/lab-captures/media/$name"

# Frames 0001.png… without a gap, so ffmpeg's image sequence reads all of them.
contiguous() {
  local n=0
  while [ -f "$dir/$(printf '%04d' $((n + 1))).png" ]; do n=$((n + 1)); done
  echo "$n"
}
encode() {
  ffmpeg -hide_banner -loglevel error -y -framerate 30 -i "$dir/%04d.png" -frames:v "$2" \
    -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart "$1"
}

if [ "${2:-}" = --encode ]; then
  n=$(contiguous)
  [ "$n" -gt 0 ] || { echo "no frames in frontend/lab-captures/media/$name/" >&2; exit 1; }
  encode "$dir.mp4" "$n"
  echo "clip frontend/lab-captures/media/$name.mp4 ($n frames at 30 fps, encoded from existing frames)"
  exit 0
fi

[ $# -ge 3 ] || usage
frames=$2 query=$3 setup=${4:-}
case "&$query&" in *'&paused=1&'*) ;; *) echo "query needs paused=1" >&2; exit 2 ;; esac
if [ "${RESUME:-}" = 1 ]; then
  echo "resuming: keeping $(contiguous) frames in frontend/lab-captures/media/$name/" >&2
else
  rm -rf "$dir"
fi
partial() {
  local n
  n=$(contiguous)
  [ "$n" -gt 0 ] || return 0
  encode "$dir-partial.mp4" "$n"
  echo "PARTIAL frontend/lab-captures/media/$name-partial.mp4 ($n of $frames frames). Rerun with RESUME=1 to finish." >&2
}
runner="$COMPOSE_PROJECT_NAME-media-$name-$$"
child=""
on_signal() {
  trap - TERM INT HUP
  echo "media.sh: interrupted; removing runner $runner" >&2
  docker rm -f "$runner" >/dev/null 2>&1 || true
  [ -z "$child" ] || wait "$child" 2>/dev/null || true
  partial
  exit 143
}
trap on_signal TERM INT HUP
status=0
# In the background so that a signal interrupts `wait` at once instead of waiting for the run.
EVAL_NAME=$runner RESUME=${RESUME:-} SHOT=$name FRAMES=$frames \
  "$SCRIPTS/lab-eval.sh" "$query" "${setup:-return null;}" &
child=$!
wait "$child" || status=$?
trap - TERM INT HUP
n=$(contiguous)
if [ "$status" -ne 0 ] || [ "$n" -lt "$frames" ]; then
  partial
  exit $((status ? status : 1))
fi
encode "$dir.mp4" "$n"
rm -f "$dir-partial.mp4"
echo "clip frontend/lab-captures/media/$name.mp4 ($frames frames at 30 fps)"
