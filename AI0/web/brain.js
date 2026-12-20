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
// fens: the last positions, oldest first (up to 8). Resolves to { probs per legal move, wdl: [loss, draw, win], net } for
// the side to move. who: a famous player, whose code (after player training) makes the player network give the
// probabilities (net: true); pass net on to styled() in its ctx.
export const ask = (fens, legal, elo, who) => new Promise((ok, no) => {
  const id = ++jid, code = who && STY._?.net ? STY[who]?.net?.code : undefined;
  jobs.set(id, { ok, no }); worker.postMessage({ id, fens, legal, elo, code });
});

// ---------- styles ----------
// styles.json: _.base is what all the players share, as weights on the traits in style.js; each player's d is
// how they differ from that. Played as base + amp x d: amp 1 is their style as learned from their games, more
// amplifies it so it shows in one game (the style setting below).
// After player training, a player can also have:
//   dp: their difference in each part of the game (opening, middlegame, endgame; style.js phase()), against _.bp,
//       what all the players share in that part;
//   at: small changes for the clock, { slow, fast }, and as: for the situation, { behind, ahead }, by Maia-3's
//       expected score against _.sit; these are never amplified;
//   habits: { slow, fast } how often and how soon they draw, and how lost they are when they resign;
//   sig: their trademark traits (indexes into style.js TRAITS), the only ones Amplified turns up;
//   era: [from, to], the years they are best known for, which their style and book were learned mostly from;
//   net: { code, d, dp, at, as }: their code for the player network (engine.js), and their style learned again on top of
//       it (against _.net: { base, bp }), when that predicts their real moves better than plain Maia-3 does.
// Training keeps each of dp, at and as only when it predicts their real moves better without it.
export const STY = await fetch('./styles.json').then(r => r.json()).catch(() => ({}));
const BASE = STY._?.base || [], BP = STY._?.bp, BOLD = STY._?.amp || 3, SIT = STY._?.sit || [.3, .7], W = {};
// How the famous players play their style: Authentic (life) plays it as learned, with the variety of choice their
// real games show; Amplified (bold) turns their difference from the others up (AMP, 3 times) and plays their favourite
// moves more surely, so their trademarks show in every game. Anything else saved (an older 'clear') plays Authentic.
export const FIDS = [['life', 'Authentic'], ['bold', 'Amplified']];
export const FID_HINT = {
  life: 'Their style as their games show it, with all its variety. The closest to how they really play.',
  bold: 'Their trademarks turned up, so they show in every game: the few things they clearly did more or less than the others. A little less like the real player, more like their legend.',
};
export const fidOf = v => v === 'bold' ? 'bold' : 'life';
const ampOf = fid => fid === 'bold' ? BOLD : 1;
// Behind, ahead or neither, from Maia-3's [loss, draw, win] for the side to move.
const sitOf = wdl => { if (!wdl) return ''; const e = wdl[2] + wdl[1] / 2; return e < SIT[0] ? 'behind' : e > SIT[1] ? 'ahead' : ''; };
// The shared weights (b), the player's own difference on plain Maia-3 (d) and the weights they play with (w), for this
// part of the game, on this clock (fast: any game with a clock) and in this situation. ctx: { fid, fast, wdl, net },
// net: the probabilities came from the player network with their code (ask()), so their style on top of it is used.
const NET = STY._?.net;
function weights(id, ph, ctx = {}) {
  const s = STY[id], o = ctx.net && NET && s.net ? s.net : s, sh = o === s ? { base: BASE, bp: BP } : NET;
  const by = !!(sh.bp && o.dp), amp = ampOf(ctx.fid), ck = o.at?.[ctx.fast ? 'fast' : 'slow'], sk = sitOf(ctx.wdl), sv = o.as?.[sk];
  const k = [id, o === s ? '' : 'net', by ? ph : '', amp, ck ? +!!ctx.fast : '', sv ? sk : ''].join('|');
  if (!W[k]) {
    const b = by ? sh.bp[ph] : sh.base, d = by ? o.dp[ph] : o.d, pd = BP && s.dp ? s.dp[ph] : s.d;
    // Amplified turns up only their trademark traits when training found them (sig), else every trait as before. On the
    // player network it adds the same: (amp - 1) x their difference on plain Maia-3, on those traits.
    const sig = amp !== 1 && s.sig ? new Set(s.sig) : null, ampj = j => !sig || sig.has(j) ? amp : 1;
    const w = o === s ? b.map((v, j) => v + ampj(j) * d[j] + (ck?.[j] || 0) + (sv?.[j] || 0))
      : b.map((v, j) => v + d[j] + (ampj(j) - 1) * pd[j] + (ck?.[j] || 0) + (sv?.[j] || 0));
    W[k] = { b, d: pd, amp, w };
  }
  return W[k];
}
// How much risk they take, from their games: + more sacrifices and pawn storms than the others, - more trades and quiet moves.
export const sharpness = id => STY[id]?.sharp || 0;

// Maia's probabilities with a player's style on top (p), and with only what all the players share (pb), so the
// difference is theirs alone. x: the traits of every move, from style.js; d: the player's own difference used here,
// amp: how much it was turned up. ctx: { fid, fast, wdl, net } as for weights().
export function styled(id, fen, last, legal, probs, ctx = {}) {
  const x = describe(fen, last, legal, probs.map(p => Math.log(Math.max(p, 1e-9)))), { b: base, d, w, amp } = weights(id, phase(fen), ctx);
  const zs = [], zb = [];
  for (let i = 0; i < legal.length; i++) {
    let s = 0, b = 0;
    for (let j = 0; j < K; j++) { const v = x[i * K + j]; s += w[j] * v; b += base[j] * v; }
    zs.push(s); zb.push(b);
  }
  return { p: soft(zs), pb: soft(zb), x, d, amp };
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
  const d = st.d || STY[id].d, x = st.x, amp = st.amp || 1, out = [];
  for (const [t, s] of Object.entries(SAY)) { const v = x[i * K + T[t]]; if (v > 0 && d[T[t]] > 0) out.push([amp * d[T[t]] * v * (BLAND.has(t) ? .4 : 1), s]); }
  return out.sort((a, b) => b[0] - a[0]).filter(o => o[0] > .06).slice(0, max).map(o => o[1]);
}
export const sharpMove = (x, i) => x[i * K + T.offerPiece] > 0 || x[i * K + T.offerPawn] > 0 || x[i * K + T.exchangeSac] > 0 || x[i * K + T.storm] > 0;

// ---------- opening books ----------
const books = {};
export const getBook = async id => books[id] ||= await fetch(`./book-${id}.json`).then(r => r.json()).catch(() => ({}));
// The moves this player chose in this exact position: { l: [[index in legal, games]], n: games in all }, or null.
// After player training a book has two halves, { v: 2, slow, fast }: classical games, and games with a fast clock.
// The half for this game's clock comes first, then the other; games count less the older they are, for players still
// active (so counts can be fractions). Older books are one table for all games.
const MOVE = /^([a-h][1-8][a-h][1-8][qrbn]?)(\d+(?:\.\d+)?)$/;
export function bookAt(id, fen, legal, fast = false) {
  const b = books[id], k = key(fen);
  const e = !b ? null : b.v === 2 ? (b[fast ? 'fast' : 'slow']?.[k] || b[fast ? 'slow' : 'fast']?.[k]) : b[k];
  if (!e) return null;
  const l = [];
  for (const s of e.split(' ')) { const m = MOVE.exec(s), i = m ? legal.indexOf(m[1]) : -1; if (i >= 0) l.push([i, +m[2]]); }
  const n = l.reduce((a, [, c]) => a + c, 0);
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
// For a famous player, by style setting: Authentic draws from their style's own odds (their real games choose the
// likeliest move only about half the time), keeping only the wildest moves out; Amplified sharpens as the table does.
export function warmthFor(fid, e, ply) {
  const [T, cut] = warmth(e, ply);
  return fid === 'bold' ? [T, cut] : [1, Math.min(cut, .02)];
}
// A move's index, drawn from p sharpened (T < 1) or flattened (T > 1), skipping moves under cut x the likeliest.
export function choose(p, T = 1, cut = 0) {
  const floor = cut * Math.max(...p), w = p.map(x => x < floor ? 0 : Math.pow(x, 1 / T)), s = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * s;
  for (let i = 0; i < w.length; i++) if (w[i] && (r -= w[i]) <= 0) return i;
  return p.indexOf(Math.max(...p));
}
// The moves this player chose in this exact position, if someone of this rating would know it this deep (weaker
// players know less theory; at their own rating, up to move 20). Played more surely the more games there are.
export function fromBook(id, elo, ply, fen, legal, fast = false) {
  if (ply >= clamp(4 + (elo - 600) / 60, 4, 40)) return null;
  const b = bookAt(id, fen, legal, fast);
  return b && Math.random() < b.n / (b.n + 1.5) ? b : null;
}

// ---------- their habits ----------
// How they draw and resign, from their games (styles.json habits), for this kind of game, else the other kind.
export function habitsOf(id, fast = false) {
  const h = STY[id]?.habits;
  return h?.[fast ? 'fast' : 'slow'] || h?.[fast ? 'slow' : 'fast'] || null;
}
const avg = (f, fast) => { const v = Object.keys(STY).filter(k => k !== '_').map(k => f(habitsOf(k, fast))).filter(x => x != null); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; };
const RS = { false: avg(h => h?.resign_score?.[0], false), true: avg(h => h?.resign_score?.[0], true) };
const DR = { false: avg(h => h?.draw_rate, false), true: avg(h => h?.draw_rate, true) };
// How far down, in centipawns, before they count a position as hopeless: players who resigned in less lost positions
// than the others (by Maia-3's expected score when they resigned) give up sooner. Without habits, 7 pawns.
export function resignAt(id, fast = false) {
  const rs = habitsOf(id, fast)?.resign_score?.[0], a = RS[!!fast];
  return rs == null || a == null ? -700 : Math.round(clamp(-700 + (rs - a) * 3000, -1100, -450));
}
// How much readier than the others they are to draw: their share of drawn games against everyone's, from -1 to 1.
export function drawish(id, fast = false) {
  const r = habitsOf(id, fast)?.draw_rate, a = DR[!!fast];
  return r == null || a == null ? 0 : clamp((r - a) / Math.max(a, .05), -1, 1);
}
// The move (in half-moves) from which they agree draws in level positions, and how many level half-moves in a row it
// takes: the earliest fifth of their own draws, and fewer moves for players who draw often. Without habits, 100 and 16.
export function drawPlan(id, fast = false) {
  const h = habitsOf(id, fast);
  if (!h) return { from: 100, calm: 16 };
  return { from: clamp(h.draw_plies?.[0] ?? 100, 40, 160), calm: Math.round(clamp(24 - 24 * h.draw_rate, 10, 20)) };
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
// How often a book move was chosen, in words: "5 of 9 games", or with recent games counting more, a share.
export const inGames = (k, n) => Number.isInteger(k) && Number.isInteger(n) ? `${k} of ${n} games` : `${pct(k / n)} of the games, recent ones counting more,`;
// Why a famous player chose its move: their games, their style compared with a typical grandmaster's, and Stockfish's check.
export function explain(s, who = 'It') {
  const m = s.mine;
  if (s.book) return `${who} played ${m.san}, an opening move ${s.who} chose in ${inGames(s.book[0], s.book[1])} that reached this position.`;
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

// ---------- a famous player's move in a game against another one (Match, Tournament) ----------
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
// How long they think, in ms, as in Play: from their clock (ms left, inc added per move), quick on book moves,
// recaptures and obvious replies, slow when several moves look good, now and then a long think, hurried when time runs
// short. p: the odds they give each move; v: their likeliest move; last: the move before. With no clock, about two seconds.
export function thinkTime({ p, v, ply, last, clock = 0, inc = 0, timed = false, book = false }) {
  const top = Math.max(...p), H = -p.reduce((a, x) => a + (x > 1e-9 ? x * Math.log(x) : 0), 0), R = Math.random;
  if (!timed) return 1800 * (book ? .35 : ply < 8 ? .5 : clamp(.45 + H / 2.2, .45, 1.4)) * (top > .93 ? .5 : 1) * (.8 + R() * .4);
  let t = clock / 38 + inc * .7;
  t *= .25 + clamp(H / 2.2, 0, 1) * 1.5;
  if (ply < 8) t *= .3; else if (ply < 16) t *= .65;
  if (last && v.captured && v.to === last.to) t *= top > .6 ? .25 : .6;
  if (p.length === 1 || top > .93) t *= .3;
  if (R() < .05 && ply > 14 && H > 1) t *= 2.6;
  t *= Math.exp(gauss() * .5) * (book ? .4 : 1);
  return clamp(t, 350 + R() * 350, Math.max(400, Math.min(clock * .12, 45000)));
}
// Their move: their book move from their own games, or Maia-3 at their rating tilted by their style, then Stockfish's
// check from 1600 up. Under 20 seconds they play worse, and under 5 there is no time for Stockfish's look.
// g: the game (chess.js); fens: its positions so far; hist: its moves so far (verbose); clock, inc: ms; timed: a clock is
// on, which makes it fast chess; sf: the Stockfish that checks; opp, who: the two players' names for the reasons;
// checkMs(wait): how long the check may take, given how long they will think.
// Resolves to { m: the move, wait: ms they think, chk, book, win: Maia-3's expected score for them, text, rows }.
export async function playerMove({ g, id, elo, fens, hist, clock = 0, inc = 0, timed = false, fid = 'life', sf, opp, who, checkMs }) {
  const ms = g.moves({ verbose: true }), legal = ms.map(m => m.lan), moves = hist.map(m => m.lan), ply = hist.length, fen = g.fen();
  const rush = timed ? clamp(1 - clock / 20000, 0, 1) : 0, e = Math.max(600, elo - 400 * rush);
  const out = await ask(fens.slice(-8), legal, e, id);
  await getBook(id);
  const book = fromBook(id, elo, ply, fen, legal, timed), st = !book ? styled(id, fen, hist.at(-1)?.lan || '', legal, out.probs, { fid, fast: timed, wdl: out.wdl, net: out.net }) : null;
  let p = st ? st.p : out.probs, chk = null;
  if (book) { p = legal.map(() => 0); for (const [j, n] of book.l) p[j] = n / book.n; }
  const top = p.indexOf(Math.max(...p)), wait = thinkTime({ p, v: ms[top], ply, last: hist.at(-1), clock, inc, timed, book: !!book });
  if (st && strictness(e)[0] > 0 && !(timed && clock < 5000)) {
    try { chk = await check({ sf, moves, legal, p, pb: st.pb, x: st.x, elo: e, sharp: sharpness(id), ms: checkMs(wait) }); } catch {}
    if (chk) p = chk.p;
  }
  const [T, cut] = warmthFor(fid, e, ply), i = book ? choose(p, 1) : choose(p, T + .15 * rush, cut);
  const seen = weighed({ id, ms, legal, p, i, st, book, chk, elo: e, opp });
  return { m: ms[i], wait, chk, book, win: out.wdl[2] + out.wdl[1] / 2, text: explain(seen, who), rows: rowsHtml(seen) };
}
