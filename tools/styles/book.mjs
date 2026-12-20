// Step 3: the opening book, keyed the way the app looks positions up. Usage: node book.mjs <key> [data folder]
// Keeps the positions this player reached at least twice in their first 30 plies, most-reached first (up to 5,000),
// with the moves they chose there: each at least 4% of the time, at most 4.
import { args, read, write, log, dataDir } from './jsrt.mjs';
import { key } from '../../HumanChess/web/style.js';
const [id, given] = args, dir = dataDir(given), MAX = 5000;
const raw = JSON.parse(read(`${dir}${id}.book.json`));
const rows = Object.entries(raw).map(([fen, mv]) => [fen, Object.entries(mv).sort((a, b) => b[1] - a[1]), Object.values(mv).reduce((a, b) => a + b, 0)])
  .filter(([, , t]) => t >= 2).sort((a, b) => b[2] - a[2]);
const book = {};
for (const [fen, mv, t] of rows.slice(0, MAX)) {
  const keep = mv.filter(([, c]) => c / t >= 0.04).slice(0, 4);
  if (keep.length) book[key(fen)] = keep.map(([u, c]) => u + c).join(' ');
}
write(`${dir}book-${id}.json`, JSON.stringify(book));
log(`${id}: book ${Object.keys(book).length} positions (${rows.length} reached twice or more)`);
