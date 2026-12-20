// How the famous players choose moves, shared by Play and Analysis:
// Maia-3 (in a worker) suggests human moves, the player's style tilts them, their opening book answers known
// positions, and Stockfish checks the candidates so they stay sound at the rating they play at.
import { describe, phase, TRAITS, key } from './style.js';
import { Chess } from './chess.js';

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const K = TRAITS.length, T = Object.fromEntries(TRAITS.map((t, j) => [t, j]));
const soft = z => { const m = Math.max(...z), e = z.map(v => Math.exp(v - m)), s = e.reduce((a, v) => a + v, 0); return e.map(v => v / s); };

// ---------- Maia-3 ----------
export const maia = new EventTarget(); // events: progress (detail: 0..1), ready, fail (detail: message)
maia.ready = false; maia.failed = null;
let worker, jobs = new Map(), jid = 0;
export function bootMaia() {
  worker = new Worker('./engine.js', { type: 'module' });
  const fail = m => { maia.failed = m; maia.dispatchEvent(new CustomEvent('fail', { detail: m })); };
  worker.onmessage = ({ data: d }) => {
    if (d.progress !== undefined) maia.dispatchEvent(new CustomEvent('progress', { detail: d.progress }));
    if (d.ready) { maia.ready = true; maia.dispatchEvent(new Event('ready')); }
    if (d.id) { const j = jobs.get(d.id); jobs.delete(d.id); d.error ? j.no(new Error(d.error)) : j.ok(d); }
    else if (d.error) fail(d.error);
  };
  worker.onerror = e => fail(e.message || 'worker');
}
// fens: the last positions, oldest first (up to 8). Resolves to { probs per legal move, wdl: [loss, draw, win] } for the side to move.
export const ask = (fens, legal, elo) => new Promise((ok, no) => { const id = ++jid; jobs.set(id, { ok, no }); worker.postMessage({ id, fens, legal, elo }); });

// ---------- styles ----------
// styles.json: _.base is what all the players share, as weights on the traits in style.js; each player's d is
// how they differ from that. Played as base + amp x d: their own style, exaggerated so it shows in one game.
// After player training, a player can also have dp: their difference in each part of the game (opening, middlegame,
// endgame; style.js phase()), against _.bp, what all the players share in that part. Training keeps dp only when
// it predicts their real moves better than one style for the whole game.
export const STY = await fetch('./styles.json').then(r => r.json()).catch(() => ({}));
const BASE = STY._?.base || [], BP = STY._?.bp, AMP = STY._?.amp || 3, W = {};
// The shared weights (b), the player's own difference (d) and the weights they play with (w), for this part of the game.
function weights(id, ph) {
  const by = !!(BP && STY[id].dp), k = id + (by ? ph : '');
  if (!W[k]) { const b = by ? BP[ph] : BASE, d = by ? STY[id].dp[ph] : STY[id].d; W[k] = { b, d, w: b.map((v, j) => v + AMP * d[j]) }; }
  return W[k];
}
// How much risk they take, from their games: + more sacrifices and pawn storms than the others, - more trades and quiet moves.
export const sharpness = id => STY[id]?.sharp || 0;

// Maia's probabilities with a player's style on top (p), and with only what all the players share (pb), so the
// difference is theirs alone. x: the traits of every move, from style.js; d: the player's own difference used here.
export function styled(id, fen, last, legal, probs) {
  const x = describe(fen, last, legal, probs.map(p => Math.log(Math.max(p, 1e-9)))), { b: base, d, w } = weights(id, phase(fen));
  const zs = [], zb = [];
  for (let i = 0; i < legal.length; i++) {
    let s = 0, b = 0;
    for (let j = 0; j < K; j++) { const v = x[i * K + j]; s += w[j] * v; b += base[j] * v; }
    zs.push(s); zb.push(b);
  }
  return { p: soft(zs), pb: soft(zb), x, d };
}
// What a move does that this player likes more than the others do, in words, strongest first.
const SAY = {
  offerPiece: 'offers up a piece', exchangeSac: 'gives up a rook for a minor piece', offerPawn: 'offers a pawn', storm: 'throws a pawn at your king',
  attack: 'adds pressure around your king', check: 'gives check', threat: 'makes a threat', forward: 'moves a piece forward', passer: 'pushes a passed pawn',
  trade: 'trades pieces', queenTrade: 'offers a queen trade', tradeAhead: 'trades while ahead', restrict: 'takes squares from your pieces',
  quiet: 'is a quiet move', back: 'pulls a piece back', rescue: 'saves a piece', outpost: 'puts a knight on an outpost', openFile: 'puts a rook on an open file',
  centre: 'goes into the centre', spoil: 'damages your pawns', bxn: 'takes a knight with a bishop', nxb: 'takes a bishop with a knight',
  capture: 'captures', recapture: 'recaptures', pawnFar: 'pushes a pawn far up the board', rookPawn: 'pushes a rook pawn', loosen: 'pushes a pawn in front of its own king',
  short: 'castles short', long: 'castles long', kingLate: 'brings the king forward', active: 'opens lines for its pieces', rim: 'puts a knight on the rim',
};
// Common traits that say little about a player count for less, so the telling ones come first.
const BLAND = new Set(['forward', 'centre', 'pawnFar', 'capture', 'recapture', 'active', 'rookPawn', 'short', 'long', 'rim']);
export function traitsOf(id, st, i, max = 2) {
  const d = st.d || STY[id].d, x = st.x, out = [];
  for (const [t, s] of Object.entries(SAY)) { const v = x[i * K + T[t]]; if (v > 0 && d[T[t]] > 0) out.push([AMP * d[T[t]] * v * (BLAND.has(t) ? .4 : 1), s]); }
  return out.sort((a, b) => b[0] - a[0]).filter(o => o[0] > .06).slice(0, max).map(o => o[1]);
}
export const sharpMove = (x, i) => x[i * K + T.offerPiece] > 0 || x[i * K + T.offerPawn] > 0 || x[i * K + T.exchangeSac] > 0 || x[i * K + T.storm] > 0;

// ---------- opening books ----------
const books = {};
export const getBook = async id => books[id] ||= await fetch(`./book-${id}.json`).then(r => r.json()).catch(() => ({}));
// The moves this player chose in this exact position: { l: [[index in legal, games]], n: games in all }, or null.
export function bookAt(id, fen, legal) {
  const e = books[id]?.[key(fen)];
  if (!e) return null;
  const l = e.split(' ').map(s => [legal.indexOf(s.slice(0, 4)), +s.slice(4)]).filter(([i]) => i >= 0), n = l.reduce((a, [, c]) => a + c, 0);
  return n ? { l, n } : null;
}

// ---------- acting like a person ----------
// [rating, temperature, cutoff], tuned so its serious mistakes are as common as real players' at that rating.
const WARM = [[600, 1.15, 0], [1300, 1.1, 0], [1500, 1, .03], [1700, .95, .03], [1900, .65, .05], [2150, .5, .05], [2600, .5, .05]];
export function warmth(e, ply) {
  if (ply < 10) return [1, .03]; // openings stay varied
  let i = 1; while (i < WARM.length - 1 && e > WARM[i][0]) i++;
  const [a, t, c] = WARM[i - 1], [b, u, d] = WARM[i], k = clamp((e - a) / (b - a), 0, 1);
  return [t + (u - t) * k, c + (d - c) * k];
}
// A move's index, drawn from p sharpened (T < 1) or flattened (T > 1), skipping moves under cut x the likeliest.
export function choose(p, T = 1, cut = 0) {
  const floor = cut * Math.max(...p), w = p.map(x => x < floor ? 0 : Math.pow(x, 1 / T)), s = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * s;
  for (let i = 0; i < w.length; i++) if (w[i] && (r -= w[i]) <= 0) return i;
  return p.indexOf(Math.max(...p));
}
// The moves this player chose in this exact position, if someone of this rating would know it this deep (weaker
// players know less theory). Played more surely the more games there are.
export function fromBook(id, elo, ply, fen, legal) {
  if (ply >= clamp(4 + (elo - 600) / 80, 4, 30)) return null;
  const b = bookAt(id, fen, legal);
  return b && Math.random() < b.n / (b.n + 1.5) ? b : null;
}

// ---------- Stockfish's check ----------
// A Stockfish line's score for the side to move, in centipawns; mates count as huge.
export const score = l => !l ? 0 : l.mate !== undefined ? Math.sign(l.mate || -1) * (10000 - 10 * Math.abs(l.mate)) : l.cp;
// [rating, how hard a loss counts (per pawn), how much loss goes unnoticed (pawns)]. Below 1600 there is no check:
// players at that level make human mistakes, which Maia-3 already plays.
const STRICT = [[1600, 0, 1.2], [2000, 1.2, .6], [2400, 2.4, .3], [2700, 3.6, .15], [3000, 4, .1]];
export function strictness(elo) {
  let i = 1; while (i < STRICT.length - 1 && elo > STRICT[i][0]) i++;
  const [a, b0, t0] = STRICT[i - 1], [b, b1, t1] = STRICT[i], k = clamp((elo - a) / (b - a), 0, 1);
  return [b0 + (b1 - b0) * k, t0 + (t1 - t0) * k];
}
// Their likeliest moves, plus Stockfish's own top three, scored by Stockfish in ms milliseconds. A move that loses more
// than the player would let slip gets much less likely. Some moves get more room: the more their style pulls toward a
// move (p against pb, a typical grandmaster), the more they would risk on it, and risky moves (sacrifices, pawn storms)
// get extra for players who take risks. Resolves to { p: final probabilities, ev: Map uci -> centipawns, best, depth } or null.
export async function check({ sf, fen, moves, legal, p, pb, x, elo, sharp, ms }) {
  const [beta, tol] = strictness(elo);
  if (!beta || legal.length < 2) return null;
  const order = [...p.keys()].sort((a, b) => p[b] - p[a]), cand = [];
  for (let i = 0, sum = 0; i < order.length && cand.length < 6 && (sum < .95 || cand.length < 2); i++) { cand.push(order[i]); sum += p[order[i]]; }
  const a = await sf.search({ fen, moves, ms: ms * .55, multipv: 3 }), ev = new Map();
  for (const l of a.lines) ev.set(l.pv[0], score(l));
  const miss = cand.map(i => legal[i]).filter(u => !ev.has(u));
  if (miss.length) for (const l of (await sf.search({ fen, moves, ms: ms * .45, multipv: miss.length, only: miss })).lines) ev.set(l.pv[0], score(l));
  if (!ev.size) return null;
  const best = Math.max(...ev.values()), risk = clamp(.15 + .8 * sharp, 0, .6);
  const room = i => tol + (sharpMove(x, i) ? risk : 0) + Math.min(.8, .5 * Math.max(0, Math.log(p[i] / pb[i])));
  const z = legal.map((u, i) => !ev.has(u) ? -Infinity : Math.log(Math.max(p[i], 1e-4)) - beta * Math.max(0, Math.min(10, (best - ev.get(u)) / 100) - room(i)));
  return { p: soft(z), ev, best, depth: a.depth };
}

// ---------- words ----------
// A line of UCI moves from a position, as SAN.
export function sans(fen, pv, max = 6) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, max)) { try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } }
  return out;
}
const both = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0];
// What a player weighed before move i, for the panels: the likeliest moves with Stockfish's scores, and the reasons.
// opp names the other side in the reasons ("Karpov's king"); without it they say "your king".
export function weighed({ id, ms, legal, p, i, st, book, chk, elo, opp }) {
  const rows = p.map((q, j) => ({ san: ms[j].san, p: q, ev: chk?.ev.get(legal[j]), me: j === i })).sort((a, b) => b.p - a.p);
  const s = {
    rank: rows.filter(r => !book || r.p > 0).slice(0, 5), mine: rows.find(r => r.me), elo: Math.round(elo / 50) * 50, who: STY[id]?.name, short: STY[id]?.label,
    book: book && [book.l.find(x => x[0] === i)[1], book.n], mult: st && st.p[i] / st.pb[i],
    says: st ? traitsOf(id, st, i).map(t => opp ? t.replace(/\byour\b/g, opp + "'s") : t) : [], risky: !!st && sharpMove(st.x, i) && sharpness(id) > 0,
    best: chk?.best, depth: chk?.depth,
  };
  if (!s.rank.includes(s.mine)) s.rank[Math.min(4, s.rank.length)] = s.mine;
  return s;
}
// Why a famous player chose its move: their games, their style compared with a typical grandmaster's, and Stockfish's check.
export function explain(s, who = 'It') {
  const m = s.mine;
  if (s.book) return `${who} played ${m.san}, an opening move ${s.who} chose in ${s.book[0]} of ${s.book[1]} games that reached this position.`;
  let t = `${who} played ${m.san}.`;
  if (s.mult >= 1.25) t += ` ${s.short}'s style made it ${s.mult < 10 ? s.mult.toFixed(1) : Math.round(s.mult)}× as likely as for a typical grandmaster` + (s.says.length ? `: it ${both(s.says)}.` : '.');
  else t += ` In ${s.short}'s style it had a ${pct(m.p)} chance.`;
  if (s.best !== undefined && m.ev !== undefined) {
    const loss = (s.best - m.ev) / 100;
    t += loss < .2 ? ` Stockfish checked it: one of the best moves here${s.depth < 64 ? ` (depth ${s.depth})` : ''}.`
      : ` Stockfish rates it ${loss.toFixed(1)} pawns below the best` + (s.risky ? `, a risk ${s.short} would take.` : '.');
  }
  return t;
}
// The moves weighed, as bars, with Stockfish's score for each when it checked them.
export function rowsHtml(s) {
  const ev = s.rank.some(r => r.ev !== undefined);
  return s.rank.map(r => `<div class="mv${r.me ? ' me' : ''}${ev ? ' e' : ''}"><div>${r.san}</div><span><i style="width:${Math.max(1, r.p * 100)}%"></i></span><em>${pct(r.p)}</em>`
    + (ev ? `<small>${r.ev === undefined ? '' : pawns(r.ev)}</small>` : '') + '</div>').join('')
    + (ev ? `<p class="note">How likely each move was in ${s.short}'s style after Stockfish's check, and Stockfish's score for it, from its side.</p>` : '');
}
// Stockfish's top lines, the move it played in bold.
export const linesHtml = (lines, mine) => lines.map(({ l, san }) => `<div class="ln${san[0] === mine ? ' me' : ''}"><b>${san[0] || ''}</b><em>${pawns(score(l))}</em><small>${san.slice(1).join(' ')}</small></div>`).join('')
  + '<p class="note">Its top lines, scored in pawns from its side: + means it thinks it is better.</p>';
export const pct = p => p < .01 ? '<1%' : Math.round(p * 100) + '%';
// Centipawns as pawns: +0.25, −1.30; mates as #3 or #-2.
export const pawns = s => Math.abs(s) >= 9000 ? (s > 0 ? '#' : '#-') + Math.round((10000 - Math.abs(s)) / 10) : (s > 0 ? '+' : s < 0 ? '−' : '') + Math.abs(s / 100).toFixed(2);
// A score's chance of winning, the way Lichess estimates it from centipawns (0 to 1, for the same side).
export const winChance = s => 1 / (1 + Math.exp(-0.00368208 * clamp(s, -1500, 1500)));
