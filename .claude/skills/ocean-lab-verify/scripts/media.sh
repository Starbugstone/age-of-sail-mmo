#!/usr/bin/env bash
# Deterministic clip of the lab: open it paused, run <setup js>, then render <frames> frames,
# each after exactly one fixed step (control.step(1/30)), and encode them with the host's ffmpeg
# as H.264 (yuv420p, 30 fps, CRF 18) to frontend/lab-captures/media/<name>.mp4. The same commit,
# query and setup give the same simulation state per frame. Not deterministic: anything driven by
# rendered frames rather than the simulation clock (camera smoothing is snapped by step(); particle
# animation is not). Raw output stays in lab-captures/; commit only a small derivative (see
# SKILL.md, Evidence). SwiftShader frame times are never performance evidence.
#
# Usage: media.sh <name> <frames> '<query with paused=1>' ['<setup js>']
#   VIEWPORT=1280x720 media.sh helm-turn 90 'paused=1&quality=high&zoom=0.2&sails=full' 'c.setHelm({rudder: 0.6});'
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ $# -ge 3 ] || { sed -n '2,13p' "${BASH_SOURCE[0]}" >&2; exit 2; }
name=$1 frames=$2 query=$3 setup=${4:-}
case "$name" in *[!a-zA-Z0-9_-]* | '') echo "name: letters, digits, - and _ only" >&2; exit 2 ;; esac
case "&$query&" in *'&paused=1&'*) ;; *) echo "query needs paused=1" >&2; exit 2 ;; esac
command -v ffmpeg >/dev/null || { echo "ffmpeg not found (see the media-tooling skill for a no-sudo install)" >&2; exit 1; }
dir="$ROOT/frontend/lab-captures/media/$name"
rm -rf "$dir"
SHOT=$name FRAMES=$frames "$(dirname "${BASH_SOURCE[0]}")/lab-eval.sh" "$query" "${setup:-return null;}"
ffmpeg -hide_banner -loglevel error -y -framerate 30 -i "$dir/%04d.png" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart "$dir.mp4"
echo "clip frontend/lab-captures/media/$name.mp4 ($frames frames at 30 fps)"
