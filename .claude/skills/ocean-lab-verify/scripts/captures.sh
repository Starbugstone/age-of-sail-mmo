#!/usr/bin/env bash
# Render the concept-art framings and the side-by-side comparison sheets, then list the files to
# open with an image reader. Usage: captures.sh [playwright args...]   e.g. captures.sh -g 'night|storm|sheets'
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
status=0
"$(dirname "${BASH_SOURCE[0]}")/run.sh" capture "$@" || status=$?
out="$ROOT/frontend/lab-captures"
if [ -d "$out/sheets" ]; then
  echo
  echo "Comparison sheets (lab left, concept right):"
  ls -1 "$out"/sheets/*.png | sed 's/^/  /'
  echo "Raw captures and metadata: $out/<scenario>.png|.json"
fi
exit $status
