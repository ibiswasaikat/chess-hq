#!/bin/bash
# Collects one player's games from the Lichess broadcast database (CC0), month by month.
# Usage: bash fetch_lichess.sh <from YYYY-MM> <to YYYY-MM> <name pattern> <FIDE ID> <output .pgn>
# Example (Vidit): bash fetch_lichess.sh 2021-01 2026-11 'Gujr?a?thi' 5029465 pgn/Vidit.pgn
set -euo pipefail
cd "$(dirname "$0")"
from=$1 to=$2 pattern=$3 fide=$4 out=$5 PY=${PY:-python3}
: > "$out"
m=$from
while [[ ! "$m" > "$to" ]]; do
  curl -s -f -m 900 "https://database.lichess.org/broadcast/lichess_db_broadcast_$m.pgn.zst" | "$PY" lichess_filter.py "$pattern" "$fide" >> "$out" || echo "$m: not available"
  echo "$m: $(grep -c '^\[Event ' "$out") games so far"
  y=${m%-*} mo=${m#*-}; mo=$((10#$mo + 1)); [ $mo -gt 12 ] && { mo=1; y=$((y + 1)); }; m=$(printf '%04d-%02d' "$y" "$mo")
done
