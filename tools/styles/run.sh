#!/bin/bash
# Rebuilds the famous players' styles (styles.json) and opening books (book-<key>.json) in HumanChess/web
# from their games in pgn/. See README.md. Set PY to a Python with the packages and JOBS to how many to run at once.
# The JavaScript steps run under Node if NODE is set, else under jsc, the JavaScript engine built into macOS.
# (The player training backend in backend/ runs these same steps on its own game base.)
set -euo pipefail
cd "$(dirname "$0")"
PY=${PY:-python3} JOBS=${JOBS:-4}
export NODE="${NODE:-}" JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
js() { local f=$1; shift; if [ -n "$NODE" ]; then "$NODE" "$f" "$@"; else "$JSC" -m "$f" -- "$@"; fi; }
export -f js
mkdir -p data
grep -v '^#' players.tsv | while IFS=$'\t' read -r key file pattern label; do
  [ -n "$key" ] && printf '%s\0%s\0%s\0' "$key" "pgn/$file" "$pattern"
done | xargs -0 -n 3 -P "$JOBS" "$PY" extract.py
keys=$(grep -v '^#' players.tsv | cut -f1 | grep .)
printf '%s\n' $keys | xargs -P "$JOBS" -I{} bash -c 'js features.mjs {} "$PWD/data/"'
printf '%s\n' $keys | xargs -P "$JOBS" -I{} bash -c 'js book.mjs {} "$PWD/data/"'
printf '%s\n' $keys | xargs -P "$JOBS" -I{} "$PY" fit.py one {}
"$PY" fit.py base
printf '%s\n' $keys | xargs -P "$JOBS" -I{} "$PY" fit.py two {}
printf '%s\n' $keys | xargs -P "$JOBS" -I{} "$PY" fit.py three {}
printf '%s\n' $keys | xargs -P "$JOBS" -I{} "$PY" fit.py adjust {}
"$PY" fit.py basep
printf '%s\n' $keys | xargs -P "$JOBS" -I{} "$PY" fit.py held {}
js config.mjs "$PWD/data/"
"$PY" fit.py combine data/build.json
echo "Done. Now change VERSION in HumanChess/web/sw.js, and add any new book files to its FILES list."
