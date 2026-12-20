// Describes each legal move by what kind of move it is (sacrifice, trade, pawn storm...).
// A player's style is one weight per trait, learned from their real games.
// Used both to learn the styles and to play them, so the two always agree.
export const TRAITS = ['logp', 'top', 'logpEnd', 'capture', 'recapture', 'captureEnd', 'check', 'offerPawn', 'offerPiece', 'trade', 'queenTrade',
  'pawn', 'pawnEnd', 'pawnFar', 'storm', 'rookPawn', 'loosen', 'short', 'long', 'kingEarly', 'kingLate', 'knight', 'bishop', 'rook', 'queen',
  'back', 'forward', 'dist', 'attack', 'exposed', 'active', 'restrict', 'centre', 'rim', 'bxn', 'nxb', 'badPawns', 'spoil', 'openFile',
  'threat', 'rescue', 'passer', 'outpost', 'tradeAhead', 'exchangeSac', 'quiet'];
const K = TRAITS.length, VAL = [0, 1, 3, 3, 5, 9, 100], LET = ' pnbrqk';
const N = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const B = [[1, 1], [1, -1], [-1, 1], [-1, -1]], R = [[1, 0], [-1, 0], [0, 1], [0, -1]], Q = [...B, ...R];
const sq = s => s.charCodeAt(0) - 97 + (s.charCodeAt(1) - 49) * 8;

// White pieces are 1..6, black -1..-6; a1 = 0, h8 = 63.
function parse(fen) {
  const b = new Int8Array(64), [p, t] = fen.split(' ');
  p.split('/').forEach((row, r) => {
    let f = 0;
    for (const c of row) if (c > '0' && c < '9') f += +c; else { const i = LET.indexOf(c.toLowerCase()); b[(7 - r) * 8 + f++] = c < 'a' ? i : -i; }
  });
  return [b, t === 'w' ? 1 : -1];
}
// For each side: which piece values hit each square, and how many free squares its pieces reach.
function scan(b) {
  const hit = { 1: Array.from({ length: 64 }, () => []), '-1': Array.from({ length: 64 }, () => []) }, mob = { 1: 0, '-1': 0 }, king = {};
  for (let s = 0; s < 64; s++) {
    if (!b[s]) continue;
    const c = Math.sign(b[s]), t = Math.abs(b[s]), f = s & 7, r = s >> 3;
    const add = (x, y) => { const q = y * 8 + x; hit[c][q].push(VAL[t]); if (t > 1 && t < 6 && b[q] * c <= 0) mob[c]++; return !b[q]; };
    if (t === 6) king[c] = s;
    if (t === 1) { for (const d of [-1, 1]) if (f + d >= 0 && f + d < 8 && r + c >= 0 && r + c < 8) add(f + d, r + c); }
    else for (const [x, y] of t === 2 ? N : t === 3 ? B : t === 4 ? R : Q)
      for (let i = f + x, j = r + y; i >= 0 && j >= 0 && i < 8 && j < 8; i += x, j += y) if (!add(i, j) || t === 2 || t === 6) break;
  }
  for (const c of [1, -1]) for (const l of hit[c]) l.sort((a, z) => a - z);
  return { hit, mob, king };
}
// What capturing on a square wins after all the recaptures.
const swap = (v, A, D, i = 0, j = 0) => i >= A.length ? 0 : Math.max(0, v - swap(A[i], D, A, j, i + 1));
// The most side c can lose to one capture.
function hanging(b, m, c) {
  let x = 0;
  for (let s = 0; s < 64; s++) if (b[s] * c > 0 && b[s] * c < 6 && m.hit[-c][s].length) x = Math.max(x, swap(VAL[b[s] * c], m.hit[-c][s], m.hit[c][s]));
  return x;
}
function ring(m, c) { // pressure by side c on the other king
  const k = m.king[-c]; let n = 0;
  for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const f = (k & 7) + x, r = (k >> 3) + y; if (f >= 0 && f < 8 && r >= 0 && r < 8) n += m.hit[c][r * 8 + f].length; }
  return n;
}
function weak(b, c) { // doubled and isolated pawns
  const n = new Array(10).fill(0);
  for (let s = 0; s < 64; s++) if (b[s] === c) n[(s & 7) + 1]++;
  let w = 0;
  for (let f = 1; f < 9; f++) if (n[f]) w += n[f] - 1 + (n[f - 1] || n[f + 1] ? 0 : 1);
  return w;
}
const near = (f, k) => Math.abs(f - (k & 7)) <= 1;

// One row of traits per legal move. logp = the network's log probability of each move.
export function describe(fen, last, legal, logp) {
  const [b, c] = parse(fen), m0 = scan(b), out = new Float32Array(legal.length * K);
  let pieces = 0, mat = 0;
  for (const p of b) { const a = Math.abs(p); if (a > 1 && a < 6) pieces += VAL[a]; if (a < 6) mat += Math.sign(p) * c * VAL[a]; }
  const ph = Math.min(1, pieces / 62), end = 1 - ph, opp = m0.king[-c], own = m0.king[c], a0 = ring(m0, c), e0 = ring(m0, -c), h0 = hanging(b, m0, c), t0 = hanging(b, m0, -c), w0 = weak(b, c), z0 = weak(b, -c);
  const best = logp.indexOf(Math.max(...logp));
  legal.forEach((u, i) => {
    const x = {}, s = sq(u), t = sq(u.slice(2)), p = Math.abs(b[s]), n = b.slice(), f = t & 7, r0 = s >> 3, r1 = t >> 3, rel = c > 0 ? r1 : 7 - r1, up = (r1 - r0) * c;
    let cap = Math.abs(b[t]);
    n[t] = n[s]; n[s] = 0;
    if (p === 1 && !cap && (s & 7) !== f) { cap = 1; n[r0 * 8 + f] = 0; }
    const castle = p === 6 && Math.abs(f - (s & 7)) === 2;
    if (castle) { const r = r0 * 8; if (f === 6) { n[r + 5] = n[r + 7]; n[r + 7] = 0; } else { n[r + 3] = n[r]; n[r] = 0; } }
    if (u[4]) n[t] = c * LET.indexOf(u[4]);
    const m = scan(n), h = hanging(n, m, c), th = hanging(n, m, -c), guarded = m.hit[-c][t].length > 0, trade = cap && guarded && VAL[cap] === VAL[p] && p > 1;
    const offer = h > h0 ? h - VAL[cap] : 0; // material it newly leaves en prise, less what it took
    x.logp = logp[i]; x.top = i === best; x.logpEnd = logp[i] * end;
    x.capture = cap > 0; x.recapture = cap && last && last.slice(2, 4) === u.slice(2, 4); x.captureEnd = cap ? end : 0;
    x.check = m.hit[c][opp].length > 0;
    x.offerPawn = offer >= 1 && offer < 2; x.offerPiece = offer >= 2;
    x.trade = trade && p < 5;
    const q = n.indexOf(5 * c), qq = n.indexOf(-5 * c);
    x.queenTrade = (trade && p === 5) || (p === 5 && !cap && q >= 0 && qq >= 0 && m.hit[c][qq].includes(9) && m.hit[c][q].length > 0);
    if (p === 1 && !cap) {
      x.pawn = 1; x.pawnEnd = end; x.pawnFar = rel >= 4; x.rookPawn = f === 0 || f === 7;
      if (ph > .35) { x.storm = near(f, opp) && !near(f, own); x.loosen = near(f, own); }
      let free = true;
      for (let r = r1 + c; r >= 0 && r < 8; r += c) for (let g = Math.max(0, f - 1); g <= Math.min(7, f + 1); g++) if (n[r * 8 + g] === -c) free = false;
      x.passer = free;
    }
    if (castle) { x.short = f === 6; x.long = f === 2; } else if (p === 6) { x.kingEarly = ph > .4; x.kingLate = ph <= .4; }
    x.knight = p === 2; x.bishop = p === 3; x.rook = p === 4; x.queen = p === 5;
    if (p > 1 && p < 6) { x.back = up < 0; x.forward = up > 0; x.dist = Math.max(Math.abs(r1 - r0), Math.abs(f - (s & 7))) / 7; }
    x.attack = (ring(m, c) - a0) / 2; x.exposed = (ring(m, -c) - e0) / 2;
    x.active = (m.mob[c] - m0.mob[c]) / 5; x.restrict = (m0.mob[-c] - m.mob[-c]) / 5;
    x.centre = f > 1 && f < 6 && r1 > 1 && r1 < 6; x.rim = p === 2 && (f === 0 || f === 7);
    x.bxn = p === 3 && cap === 2; x.nxb = p === 2 && cap === 3;
    x.badPawns = weak(n, c) - w0; x.spoil = weak(n, -c) - z0;
    if (p === 4) { let o = true; for (let r = 0; r < 8; r++) if (n[r * 8 + f] === c) o = false; x.openFile = o; }
    x.threat = Math.min(9, th) / 3; x.rescue = Math.max(0, h0 - h) / 3;
    x.outpost = p === 2 && rel >= 4 && m.hit[c][t][0] === 1;
    x.tradeAhead = (trade || x.queenTrade) && mat >= 1;
    x.exchangeSac = p === 4 && (cap === 2 || cap === 3) && guarded;
    x.quiet = !cap && !x.check && !castle && x.attack <= 0 && th <= t0;
    TRAITS.forEach((k, j) => { out[i * K + j] = +x[k] || 0; });
  });
  return out;
}

// Move probabilities with a style applied. Returns log scores that add up to probability 1.
export function restyle(fen, last, legal, probs, w) {
  const x = describe(fen, last, legal, probs.map(p => Math.log(Math.max(p, 1e-9))));
  const z = legal.map((_, i) => { let s = 0; for (let j = 0; j < K; j++) s += w[j] * x[i * K + j]; return s; });
  const m = Math.max(...z), e = z.map(v => Math.exp(v - m)), t = e.reduce((a, v) => a + v, 0);
  return e.map(v => v / t);
}

// The part of the game, for styles that differ by it: 2 endgame (at most 26 points of pieces left on the board, kings and
// pawns aside, out of 62 at the start), else 0 opening (up to move 15) or 1 middlegame.
export function phase(fen) {
  const [place, , , , , move] = fen.split(' ');
  let pieces = 0;
  for (const c of place) pieces += { n: 3, b: 3, r: 5, q: 9 }[c.toLowerCase()] || 0;
  return pieces <= 26 ? 2 : (+move || 1) <= 15 ? 0 : 1;
}

// Short key for a position, used by the opening book.
export function key(fen) {
  const s = fen.split(' ').slice(0, 3).join(' ');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
