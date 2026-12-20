// Step 2: the app's own trait code (style.js, unchanged) on every legal move of every sampled position,
// so learning and playing always agree. Also records each position's part of the game (style.js phase()), and passes
// on its year, whether the game was fast chess, and Maia-3's expected score for the player (v).
// Positions the player network scored (net.py adds "logpn") also get <key>.Xn.bin: the three traits that come from the
// network (logp, top, logpEnd) with its numbers in place of plain Maia-3's, for fit.py's network view.
// Usage: node features.mjs <key> [data folder], or the same under jsc (see jsrt.mjs).
import { args, read, write, log, dataDir } from './jsrt.mjs';
import { describe, phase, TRAITS } from '../../AI0/web/style.js';
const [id, given] = args, dir = dataDir(given), K = TRAITS.length;
const lines = read(`${dir}${id}.pos.jsonl`).split('\n').filter(Boolean);
// Two passes: count every legal move first, so the traits go straight into one buffer of the right size.
const n = lines.map(l => JSON.parse(l).legal.length), X = new Float32Array(n.reduce((a, b) => a + b, 0) * K);
const y = [], ply = [], ph = [], yr = [], fast = [], v = [], NET = 3;
let at = 0, Xn = null;
for (const line of lines) {
  const p = JSON.parse(line), x = describe(p.fen, p.last || null, p.legal, p.logp);
  if (p.logpn && !Xn && at === 0) Xn = new Float32Array(X.length / K * NET);
  if (Xn) {
    if (!p.logpn) throw new Error(`${id}: some positions have no logpn: run net.py score again`);
    const xn = describe(p.fen, p.last || null, p.legal, p.logpn);
    for (let i = 0; i < p.legal.length; i++) for (let j = 0; j < NET; j++) Xn[(at / K + i) * NET + j] = xn[i * K + j];
  }
  X.set(x, at); at += x.length;
  y.push(p.y); ply.push(p.ply); ph.push(phase(p.fen)); yr.push(p.yr ?? 0); fast.push(p.fast ?? 0); v.push(p.v ?? .5);
}
write(`${dir}${id}.X.bin`, X);
if (Xn) write(`${dir}${id}.Xn.bin`, Xn);
write(`${dir}${id}.idx.json`, JSON.stringify({ K, n, y, ply, phase: ph, yr, fast, v }));
log(`${id}: ${n.length} positions, ${n.reduce((a, b) => a + b, 0)} moves described${Xn ? ', with the player network' : ''}`);
