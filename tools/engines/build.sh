#!/bin/sh
# Builds Patricia and Rodent IV for the browser and copies them into HumanChess/web/patricia and HumanChess/web/rodent.
# Each becomes a single-threaded WebAssembly worker that speaks UCI over postMessage, like the other engines there.
#
# Needs git, python3 (3.8 or newer) and Emscripten, set up in this shell first:
#   source <your emsdk folder>/emsdk_env.sh
# Usage: tools/engines/build.sh [work folder]   (default: a new temporary folder; the sources and outputs stay there)
set -eu

PATRICIA_URL=https://github.com/Adam-Kulju/Patricia.git
PATRICIA_AT=2c4930bfea1eae8db4bb685747e9051803f29cb1   # Patricia 5.1
RODENT_URL=https://github.com/nescitus/rodent-iv.git
RODENT_AT=5760f4752a84172ffc20fa28f542bdf86f77dcec     # Rodent IV 0.33

HERE=$(cd "$(dirname "$0")" && pwd)
WEB=$(cd "$HERE/../../HumanChess/web" && pwd)
WORK=${1:-$(mktemp -d)}
mkdir -p "$WORK"
WORK=$(cd "$WORK" && pwd)
command -v em++ >/dev/null || { echo "em++ not found: run 'source <emsdk>/emsdk_env.sh' first" >&2; exit 1; }
echo "Working in $WORK"

# Both engines get the same worker glue and memory settings.
FLAGS="-sENVIRONMENT=worker -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=8MB \
 -sEXPORTED_FUNCTIONS=_command,_main -sEXPORTED_RUNTIME_METHODS=ccall --pre-js $HERE/worker-pre.js"

fetch() { # url commit folder
  [ -d "$WORK/src/$3" ] || git clone --quiet "$1" "$WORK/src/$3"
  git -C "$WORK/src/$3" fetch --quiet origin "$2" 2>/dev/null || true
  git -C "$WORK/src/$3" cat-file -e "$2^{commit}"
}

# ---------- Patricia ----------
# Its networks are built in with #embed, its NNUE gets a WebAssembly SIMD path, and the search runs on the worker's
# own thread (port.py patricia). patricia_web.cpp is the entry point the page calls, one UCI line at a time.
fetch "$PATRICIA_URL" "$PATRICIA_AT" patricia
rm -rf "$WORK/build/patricia" && mkdir -p "$WORK/build/patricia/out"
git -C "$WORK/src/patricia" archive "$PATRICIA_AT" engine | tar -x -C "$WORK/build/patricia"
python3 -I "$HERE/port.py" patricia "$WORK/build/patricia/engine/src"
cp "$HERE/patricia_web.cpp" "$WORK/build/patricia/engine/src/"
(cd "$WORK/build/patricia/engine/src" && em++ -O3 -std=c++20 -msimd128 -DNDEBUG -Wno-c23-extensions -Wno-deprecated \
  patricia_web.cpp fathom/src/tbprobe.c -o ../../out/patricia.js $FLAGS)

# ---------- Rodent IV ----------
# No threads, no waiting on input, and its personality files built in at /rodent/personalities (port.py rodent).
# Its opening books are left out (about 30 MB); the app turns UseBook off.
fetch "$RODENT_URL" "$RODENT_AT" rodent
rm -rf "$WORK/build/rodent" && mkdir -p "$WORK/build/rodent/out"
git -C "$WORK/src/rodent" archive "$RODENT_AT" sources personalities LICENSE | tar -x -C "$WORK/build/rodent"
python3 -I "$HERE/port.py" rodent "$WORK/build/rodent/sources/src"
(cd "$WORK/build/rodent" && em++ -O3 -std=c++14 -DNDEBUG -DNO_THREADS -fno-rtti -w sources/src/*.cpp -o out/rodent.js \
  --embed-file personalities@/rodent/personalities $FLAGS)

# ---------- into the app ----------
mkdir -p "$WEB/patricia" "$WEB/rodent"
cp "$WORK/build/patricia/out/patricia.js" "$WORK/build/patricia/out/patricia.wasm" "$WEB/patricia/"
git -C "$WORK/src/patricia" show "$PATRICIA_AT:LICENSE" > "$WEB/patricia/LICENSE"
cp "$WORK/build/rodent/out/rodent.js" "$WORK/build/rodent/out/rodent.wasm" "$WORK/build/rodent/LICENSE" "$WEB/rodent/"
ls -l "$WEB/patricia" "$WEB/rodent"
echo "Done. If the files changed, bump VERSION in HumanChess/web/sw.js."
