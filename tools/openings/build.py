"""Builds HumanChess/web/openings.json: opening names by position, so a game that transposes still gets its name.

Source: the Lichess opening list, https://github.com/lichess-org/chess-openings (CC0, public domain): the five
files a.tsv to e.tsv, each line an ECO code, a name and the moves that reach it. Needs python-chess (pip install chess).

    python build.py a.tsv b.tsv c.tsv d.tsv e.tsv ../../HumanChess/web/openings.json

Each position is keyed like the opening books, by key() in HumanChess/web/style.js: a 53-bit hash of the board, the
side to move and castling rights. The value is the ECO code, a space, then the name.
"""
import csv, json, sys
import chess

M = 0xFFFFFFFF
DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'


def imul(a, b):
    return (a * b) & M


def key(fen):
    """The same as key() in style.js (cyrb53), on the first three fields of a FEN."""
    s = ' '.join(fen.split(' ')[:3])
    a, b = 0xDEADBEEF, 0x41C6CE57
    for ch in s:
        c = ord(ch)
        a = imul(a ^ c, 2654435761)
        b = imul(b ^ c, 1597334677)
    a = imul(a ^ (a >> 16), 2246822507) ^ imul(b ^ (b >> 13), 3266489909)
    b = imul(b ^ (b >> 16), 2246822507) ^ imul(a ^ (a >> 13), 3266489909)
    n = 4294967296 * (2097151 & b) + (a & M)
    out = ''
    while True:
        n, r = divmod(n, 36)
        out = DIGITS[r] + out
        if not n:
            return out


def main(paths, dest):
    table, clash = {}, 0
    for path in paths:
        with open(path, newline='', encoding='utf-8') as f:
            for row in csv.DictReader(f, delimiter='\t'):
                board = chess.Board()
                for tok in row['pgn'].split():
                    if not tok[0].isdigit():
                        board.push_san(tok)
                k = key(board.fen())
                if k in table:
                    clash += 1
                    continue
                table[k] = f"{row['eco']} {row['name']}"
    with open(dest, 'w', encoding='utf-8') as f:
        json.dump(dict(sorted(table.items())), f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(table)} named positions, {clash} lines reaching a position already named', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1:-1], sys.argv[-1])
