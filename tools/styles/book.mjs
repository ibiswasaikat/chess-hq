// Step 3: the opening books, keyed the way the app looks positions up. Usage: node book.mjs <key> [data folder]
// Two books, one from their classical games and one from their fast games (blitz, rapid, bullet), when they have
// enough of each: the positions they reached at least twice in their first 40 plies, with the moves they chose there,
// each at least 4% of the time, at most 4. For players still active, recent games count more (extract.py weighs them),
// so the book follows the openings they play now. Written as { v: 2, slow: {...}, fast: {...} }; the app uses the book
// that matches the game's clock, or the other one if a player has only one.
import { args, read, write, log, dataDir } from './jsrt.mjs';
import { key } from '../../HumanChess/web/style.js';
const [id, given] = args, dir = dataDir(given), MAX = { slow: 8000, fast: 5000 }, MIN = 50;
const raw = JSON.parse(read(`${dir}${id}.book.json`)), out = { v: 2 }, said = [];
for (const [kind, k] of [['slow', 0], ['fast', 1]]) {
  // [position, [[move, weighted count]] most chosen first, games that reached it, weighted]
  const rows = Object.entries(raw.moves).map(([fen, mv]) => {
    const ms = Object.entries(mv).map(([u, c]) => [u, c[2 + k], c[k]]).filter(m => m[2] > 0).sort((a, b) => b[1] - a[1]);
    return [fen, ms, ms.reduce((a, m) => a + m[2], 0), ms.reduce((a, m) => a + m[1], 0)];
  }).filter(r => r[2] >= 2).sort((a, b) => b[3] - a[3]);
  if (rows.length < MIN) continue;
  const book = {};
  for (const [fen, ms, , t] of rows.slice(0, MAX[kind])) {
    const keep = ms.filter(m => m[1] / t >= 0.04).slice(0, 4);
    if (keep.length) book[key(fen)] = keep.map(([u, c]) => u + Math.max(.1, Math.round(c * 10) / 10)).join(' ');
  }
  out[kind] = book; said.push(`${kind} ${Object.keys(book).length}`);
}
write(`${dir}book-${id}.json`, JSON.stringify(out));
log(`${id}: book ${said.join(', ') || 'none'} positions${raw.active ? `, recent games first (newest ${raw.latest})` : ''}`);
