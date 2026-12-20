// Step 2: the app's own trait code (style.js, unchanged) on every legal move of every sampled position,
// so learning and playing always agree. Also records each position's part of the game (style.js phase()), and passes
// on its year, whether the game was fast chess, and Maia-3's expected score for the player (v).
// Usage: node features.mjs <key> [data folder], or the same under jsc (see jsrt.mjs).
import { args, read, write, log, dataDir } from './jsrt.mjs';
import { describe, phase, TRAITS } from '../../HumanChess/web/style.js';
const [id, given] = args, dir = dataDir(given), K = TRAITS.length;
const lines = read(`${dir}${id}.pos.jsonl`).split('\n').filter(Boolean);
// Two passes: count every legal move first, so the traits go straight into one buffer of the right size.
const n = lines.map(l => JSON.parse(l).legal.length), X = new Float32Array(n.reduce((a, b) => a + b, 0) * K);
const y = [], ply = [], ph = [], yr = [], fast = [], v = [];
let at = 0;
for (const line of lines) {
  const p = JSON.parse(line), x = describe(p.fen, p.last || null, p.legal, p.logp);
  X.set(x, at); at += x.length;
  y.push(p.y); ply.push(p.ply); ph.push(phase(p.fen)); yr.push(p.yr ?? 0); fast.push(p.fast ?? 0); v.push(p.v ?? .5);
}
write(`${dir}${id}.X.bin`, X);
write(`${dir}${id}.idx.json`, JSON.stringify({ K, n, y, ply, phase: ph, yr, fast, v }));
log(`${id}: ${n.length} positions, ${n.reduce((a, b) => a + b, 0)} moves described`);
