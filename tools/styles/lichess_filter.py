# Reads one zstd-compressed PGN stream on stdin and prints only one player's games: those where White or Black
# matches the name pattern, or carries their FIDE ID. Usage: ... | python lichess_filter.py <name pattern> <FIDE ID>
import io, re, sys, zstandard
rx, fide = re.compile(sys.argv[1]), f'"{sys.argv[2]}"'
text = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(sys.stdin.buffer), encoding="utf-8", errors="replace")
game, keep = [], False
def flush():
    if keep and game: sys.stdout.write("".join(game) + "\n")
for line in text:
    if line.startswith("[Event ") and game:
        flush(); game, keep = [], False
    game.append(line)
    if line.startswith(("[White ", "[Black ")) and rx.search(line): keep = True
    if line.startswith(("[WhiteFideId ", "[BlackFideId ")) and fide in line: keep = True
flush()
