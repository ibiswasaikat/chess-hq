// Tournament: famous players in a round robin or a knockout, simulated. Pick blitz, rapid or classical, a time control and the
// players; every game is played out move by move by the players' bots as in Match (brain.js playerMove), only as fast
// as they can choose: the clocks are simulated, each move taking the time the player would have spent on it, so a
// player can still lose on time. Two games run at once, with a live board following them; Fast simulation plays the
// same games with no board, several at once. Standings and rounds follow it, any game opens in Analysis, and at the end
// a summary tells what happened: the story, the accuracy and the errors of each player, and the games to look at.
import { Chess } from './chess.js';
import { makeBoard } from './board.js';
import { Engine } from './sf.js';
import { PLAYERS, GROUPS } from './players.js';
import { loadOpenings, openingOf } from './openings.js';
import { maia, STY, playerMove, resignAt, drawPlan, FIDS, FID_HINT, fidOf, clamp } from './brain.js';

const $ = id => document.getElementById(id), KEY = 'chess-ai0-tournament';
const GMS = Object.keys(PLAYERS).filter(id => STY[id]).sort((a, b) => PLAYERS[b].elo - PLAYERS[a].elo);
// The three kinds of event, each with its time controls: [name, minutes, seconds added per move]. Blitz and rapid are
// fast chess for the players' style, openings and habits; classical is their classical play. Stockfish's check gets
// more time the slower the game, so classical games come out a little cleaner. per: about how many seconds a game
// takes to simulate, until real games say otherwise.
const KINDS = {
  blitz: { name: 'Blitz', times: [['3+0', 3, 0], ['3+2', 3, 2], ['5+0', 5, 0], ['5+3', 5, 3]], check: 200, fast: true, per: 30 },
  rapid: { name: 'Rapid', times: [['10+0', 10, 0], ['10+5', 10, 5], ['15+10', 15, 10], ['25+10', 25, 10]], check: 300, fast: true, per: 40 },
  classical: { name: 'Classical', times: [['60+30', 60, 30], ['90+30', 90, 30], ['120+30', 120, 30]], check: 500, fast: false, per: 60 },
};
const FORMATS = [['single', 'Round robin'], ['double', 'Double round robin'], ['knockout', 'Knockout']];
// How many players each format takes, and in a knockout, how many games each match has before an Armageddon decides it.
const LIMITS = { single: [3, 12], double: [3, 12], knockout: [4, 64] }, lim = (f = (T || D).format) => LIMITS[f] || LIMITS.single;
const LEGS = [1, 2, 4], LIVE = 2;
const FAST_GAIN = 3; // about how many times faster fast simulation finishes, as measured (3.1x on a 10-core Mac)
// Fast simulation runs more games at once: each has its own Stockfish (one thread each), and they share Maia-3. Leaving
// two of the Mac's cores free keeps the rest of the app responsive.
const FAST = Math.max(LIVE, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
const seats = () => T?.fast ? FAST : LIVE;
const SF = []; // one Stockfish per game being played, checking the players' choices; started when first needed
const sfAt = k => SF[k] ||= new Engine();
const COL = { w: 'White', b: 'Black' }, other = c => c === 'w' ? 'b' : 'w';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const label = id => STY[id]?.label || id, name = id => PLAYERS[id]?.name || id;
const initials = n => { const w = n.split(' '); return (w[0][0] + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };
const half = x => (x % 1 ? (Math.floor(x) || '') + '½' : String(x));
const fmt = ms => { const s = Math.max(0, ms) / 1000; return s < 10 ? s.toFixed(1) : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`; };

// ---------- pairings ----------
// Every player meets every other once (twice in a double round robin, colours reversed), by the circle method. With
// an odd number of players the empty seat stays put, so each player sits out once and gets as many whites as blacks.
function roundRobin(ids, double) {
  let p = ids.length % 2 ? [null, ...ids] : [...ids];
  const n = p.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = p[i], b = p[n - 1 - i], swap = i === 0 ? r % 2 === 1 : i % 2 === 1;
      if (a && b) pairs.push(swap ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    p = [p[0], p.at(-1), ...p.slice(1, -1)];
  }
  return double ? [...rounds, ...rounds.map(rd => rd.map(([a, b]) => [b, a]))] : rounds;
}

// ---------- knockout ----------
// Seeded by rating into a bracket of the next power of two, in the usual order (1 v 16, 8 v 9, 4 v 13, … so the top two
// seeds can only meet in the final); the top seeds get byes when there are fewer players. Each match is D.legs games,
// colours alternating, the higher seed White first; if it is level, an Armageddon game decides it: White has 5 minutes,
// Black 4, and a draw puts Black through. Colours for it are drawn by lot.
// T.ko = { legs, seed: { id: seed number }, rounds: [[match]] }, each match { a, b (the players, a from the upper half
// of its pair; b null for a bye), w: who went through, g: [its games' indexes] }.
const slots = n => { let o = [1]; while (o.length < n) { const m = 2 * o.length + 1; o = o.flatMap(k => [k, m - k]); } return o; };
const ARM = [5, 4]; // Armageddon minutes, White and Black
function koStart(legs) {
  const ids = [...T.ids].sort((a, b) => PLAYERS[b].elo - PLAYERS[a].elo || label(a).localeCompare(label(b)));
  let size = 2; while (size < ids.length) size *= 2;
  const order = slots(size), rounds = [];
  for (let k = size / 2; k >= 1; k /= 2) rounds.push(Array.from({ length: k }, () => ({ a: null, b: null, w: null, g: [] })));
  T.ko = { legs, seed: Object.fromEntries(ids.map((id, k) => [id, k + 1])), rounds };
  rounds[0].forEach((m, k) => { m.a = ids[order[2 * k] - 1]; m.b = ids[order[2 * k + 1] - 1] || null; });
  rounds[0].forEach((m, k) => m.b ? games(0, k) : (m.w = m.a, onward(0, k)));
}
// A match's games, once both players are known.
function games(r, k) {
  const m = T.ko.rounds[r][k], [, min] = tc(T);
  for (let leg = 0; leg < T.ko.legs; leg++) {
    const [w, b] = leg % 2 ? [m.b, m.a] : [m.a, m.b];
    m.g.push(T.games.push(newGame(r, w, b, min, { m: k, leg })) - 1);
  }
}
// After each game of a knockout: the match's score, and if it is over, who goes through and on to the next round.
function score(m) {
  const s = { [m.a]: 0, [m.b]: 0 };
  for (const i of m.g) { const x = T.games[i]; if (x.res && !x.arm) { const pw = ptsOf(x); s[x.w] += pw; s[x.b] += 1 - pw; } }
  return [s[m.a], s[m.b]];
}
function advance(x) {
  const m = T.ko.rounds[x.r][x.m], gs = m.g.map(i => T.games[i]);
  if (m.w || gs.some(g => !g.res)) return;
  const arm = gs.find(g => g.arm);
  if (arm) m.w = arm.res === '1-0' ? arm.w : arm.b;
  else {
    const [sa, sb] = score(m);
    if (sa !== sb) m.w = sa > sb ? m.a : m.b;
    else {
      const [w, b] = Math.random() < .5 ? [m.a, m.b] : [m.b, m.a];
      m.g.push(T.games.push(newGame(x.r, w, b, ARM[0], { m: x.m, arm: true, inc: 0, clk: { w: ARM[0] * 60000, b: ARM[1] * 60000 } })) - 1);
      return;
    }
  }
  onward(x.r, x.m);
}
function onward(r, k) {
  const R = T.ko.rounds; if (r + 1 >= R.length) return;
  const up = R[r][k & ~1], down = R[r][k | 1], m = R[r + 1][k >> 1];
  if (up.w && down.w && !m.g.length) { m.a = up.w; m.b = down.w; games(r + 1, k >> 1); }
}
const champion = () => T?.ko?.rounds.at(-1)[0].w || null;
// The rounds by how many players are left in them.
function roundName(r, ko = T.ko) {
  const left = 2 * ko.rounds[r].length;
  return left === 2 ? 'Final' : left === 4 ? 'Semi-finals' : left === 8 ? 'Quarter-finals' : `Round of ${left}`;
}
// Where a game was: its round, and in a knockout which game of the match.
const gameAt = x => !T.ko ? `Round ${x.r + 1}` : `${roundName(x.r)}, ${x.arm ? 'Armageddon' : T.ko.legs > 1 ? `game ${x.leg + 1}` : 'the game'}`;
const roundOf = x => !T.ko ? `round ${x.r + 1}` : (roundName(x.r) === 'Final' ? 'the final' : `the ${roundName(x.r).toLowerCase()}`) + (x.arm ? ', Armageddon' : '');
// Games still to come in a knockout: those of matches under way, plus about 2.35 for each match not yet drawn (a
// third of matches go to Armageddon, about).
function koLeft() {
  let n = 0;
  for (const rd of T.ko.rounds) for (const m of rd) {
    if (m.w) continue;
    if (!m.g.length) { n += T.ko.legs + .35; continue; }
    n += m.g.filter(i => !T.games[i].res).length + (m.g.some(i => T.games[i].arm) ? 0 : .35 * (T.ko.legs % 2 ? .6 : 1));
  }
  return n;
}
const seedOf = id => T.ko.seed[id];

// ---------- state ----------
// D: the settings being picked. T: the tournament, once started: its settings, games (in round order) and phase
// (run, pause or over). Each game: { r: round, w, b, moves: [uci], clk: { w, b } ms left, ev: [White's score per
// position from Stockfish's check], q: [per move, Stockfish's check of it: [score of the best move, score of the move
// played], both for the side that moved, in centipawns], lost, res: '1-0' | '0-1' | '½-½' | null, why, op: opening,
// secs: time it took, at: when it ended }. T.fast: played as a fast simulation, with no live board.
// A knockout also has T.ko (see the knockout below), and each of its games m: its match in the round, leg: which game
// of the match, or arm: true for an Armageddon (with inc: its increment).
let D = { kind: 'blitz', time: { blitz: '3+2', rapid: '10+5', classical: '90+30' }, format: 'single', legs: 2, fid: 'life', ids: GMS.slice(0, 8) };
let T = null, gen = 0, shown = false, where = 'home', feat = -1, follow = true, flip = false, msg = '', editing = false, copy = async () => false, analyse = () => {};
let sumOpen = true; // once it is over: the summary in place of the board, until a game is picked
const ends = []; // when each game ended (this session, this mode), for the time left
const live = new Map(); // game index -> { g, fens, hist } while it is being played
const K = () => KINDS[T ? T.kind : D.kind];
const tc = (t = T || D) => KINDS[t.kind].times.find(x => x[0] === t.time?.[t.kind] || x[0] === t.tc) || KINDS[t.kind].times[0];
// The engines are shared with Play and Match, so the tournament waits while you are there.
const allowed = () => where !== 'play' && where !== 'match';

// A fair shuffle (Fisher-Yates): every order equally likely.
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const newGame = (r, w, b, min, more = {}) => ({ r, w, b, moves: [], clk: { w: min * 60000, b: min * 60000 }, ev: [], q: [], lost: { w: 0, b: 0 }, res: null, ...more });
function start(fast = false) {
  editing = false;
  const [tcName, min] = tc(D), ko = D.format === 'knockout';
  T = { kind: D.kind, tc: tcName, format: D.format, fid: D.fid, ids: [...D.ids], phase: 'run', began: Date.now(), fast, games: [] };
  if (ko) koStart(D.legs);
  else T.games = roundRobin(shuffle([...D.ids]), D.format === 'double').flatMap((rd, r) => rd.map(([w, b]) => newGame(r, w, b, min)));
  feat = 0; follow = true; msg = ''; live.clear(); clearTimeout(holdT); holdUntil = 0; ends.length = 0; sumOpen = true;
  board.reset(); board.draw(); save(); render(); run();
}
// Switches between the live board and fast simulation, carrying on from where the games are (a move being chosen
// is chosen again).
function setFast(on) {
  if (!T || T.phase === 'over' || !!T.fast === on) return;
  const running = T.phase === 'run';
  if (running) pause();
  T.fast = on; ends.length = 0;
  if (!on) { follow = true; holdUntil = 0; }
  if (running) resume(); else { save(); render(); }
}
function pause(why = '') { if (T?.phase !== 'run') return; T.phase = 'pause'; msg = why; gen++; for (const s of SF) s.stop(); save(); render(); }
function resume() { if (T?.phase !== 'pause') return; T.phase = 'run'; msg = ''; save(); render(); run(); }

// ---------- running it ----------
// Two boards take the games in round order; a round ends before the next begins, so the standings are after whole rounds.
async function run() {
  const my = ++gen;
  await Promise.all(Array.from({ length: seats() }, (_, k) => seat(k, sfAt(k), my)));
  if (my === gen && T?.phase === 'run' && T.games.every(x => x.res)) finish();
}
const busy = new Set();
async function seat(k, sf, my) {
  sf.newGame().catch(() => {});
  while (my === gen && T?.phase === 'run') {
    const open = T.games.findIndex(x => !x.res);
    if (open < 0) return;
    // Live, a round ends before the next begins, so the standings are after whole rounds; fast, any game not yet
    // played is next, as the order makes no difference to the results.
    const r = T.games[open].r, i = T.games.findIndex(x => (T.fast || x.r === r) && !x.res && !busy.has(x));
    if (i < 0) { await sleep(250); continue; } // the rest is being played on the other boards
    busy.add(T.games[i]);
    try { await play(i, sf, my); } catch (e) { console.error(e); if (my === gen) pause(`A game stopped (${e.message}). Press Resume to carry on.`); }
    finally { busy.delete(T.games[i]); }
  }
}
// One game, from where it was left: the players move in turn on simulated clocks until it ends.
async function play(i, sf, my) {
  const x = T.games[i], [, , inc] = tc(T), incMs = (x.inc ?? inc) * 1000, fast = x.arm || K().fast, t0 = performance.now();
  const g = new Chess(), fens = [g.fen()], hist = [];
  for (const u of x.moves) { hist.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); fens.push(g.fen()); }
  live.set(i, { g, fens, hist });
  if (!T.fast) { if (feat === i) board.draw(); if (follow && !live.has(feat)) followLive(); }
  rounds();
  try {
    while (!x.res) {
      if (my !== gen || T.phase !== 'run') return;
      if (!allowed() || !maia.ready) { await sleep(400); continue; }
      const c = g.turn(), id = x[c];
      const r = await playerMove({ g, id, elo: PLAYERS[id].elo, fens, hist, clock: x.clk[c], inc: incMs, timed: true, fid: T.fid, sf,
        opp: label(x[other(c)]), who: label(id), checkMs: () => x.arm ? KINDS.blitz.check : K().check });
      if (my !== gen || T.phase !== 'run') return; // paused meanwhile: this move is chosen again on resume
      const ply = hist.length, mine = r.chk?.ev.get(r.m.lan);
      if (r.chk) x.ev[ply] = Math.round(r.chk.best * (c === 'w' ? 1 : -1));
      if (mine !== undefined) (x.q ||= [])[ply] = [Math.round(r.chk.best), Math.round(mine)];
      x.clk[c] -= r.wait; // the time they would have taken
      if (x.clk[c] <= 0) {
        x.clk[c] = 0;
        end(x, lone(g, other(c)) ? '½-½' : c === 'w' ? '0-1' : '1-0', lone(g, other(c)) ? 'time, nothing to mate with' : 'on time');
        break;
      }
      if (gives(x, c, r, ply, fast)) { end(x, c === 'w' ? '0-1' : '1-0', 'resigned'); break; }
      const mv = g.move(r.m);
      hist.push(mv); fens.push(g.fen()); x.moves.push(mv.lan);
      if (hist.length > 2) x.clk[c] += incMs; // clocks start after each side's first move
      if (feat === i && !T.fast) { board.moved(mv); strips(); }
      const done = g.isCheckmate() ? [c === 'w' ? '1-0' : '0-1', 'checkmate'] : g.isStalemate() ? ['½-½', 'stalemate'] : g.isInsufficientMaterial() ? ['½-½', 'no mating material']
        : g.isThreefoldRepetition() ? ['½-½', 'repetition'] : g.isDraw() ? ['½-½', '50 moves'] : !x.arm && agreed(x, fast) ? ['½-½', 'agreed'] : hist.length >= 600 ? ['½-½', '300 moves'] : null;
      if (done) { end(x, ...done); break; }
      progress(); later();
    }
    x.op = openingOf(fens) ? `${openingOf(fens).eco} ${openingOf(fens).name}` : '';
    x.secs = Math.round((performance.now() - t0) / 1000); x.at = Date.now(); ends.push(performance.now());
    if (T.ko) advance(x);
    save(); render();
  } finally {
    live.delete(i);
    if (follow && feat === i && !T.fast) { holdUntil = performance.now() + HOLD; followLive(); }
  }
}
const lone = (g, c) => g.board().flat().filter(p => p && p.color === c).length === 1;
function end(x, res, why) { x.res = res; x.why = why; }
// Resigns after three hopeless turns in a row past move 20, as in Match: as far down by Stockfish's check as their games
// show they resign at, or with no check, Maia-3 giving them under 5%; not while the other side is short of time.
function gives(x, c, r, ply, fast) {
  x.lost[c] = (r.chk ? r.chk.best <= resignAt(x[c], fast) : r.win < .05) ? x.lost[c] + 1 : 0;
  return x.lost[c] >= 3 && ply > 40 && x.clk[other(c)] >= 15000;
}
// Level games end in an agreed draw once both players' games show they would agree one, as in Match.
function agreed(x, fast) {
  const a = drawPlan(x.w, fast), b = drawPlan(x.b, fast), n = x.moves.length, calm = Math.max(a.calm, b.calm);
  if (n < Math.max(a.from, b.from)) return false;
  for (let k = n - 1 - calm; k < n; k++) if (x.ev[k] == null || Math.abs(x.ev[k]) >= 30) return false;
  return true;
}
function finish() { T.phase = 'over'; msg = ''; sumOpen = true; save(); render(); }

// ---------- results ----------
// Points, wins, draws and losses, and Sonneborn-Berger (the points of everyone they beat, plus half of everyone they
// drew with) to split ties, as in most round robins.
function standings() {
  const s = Object.fromEntries(T.ids.map(id => [id, { id, pts: 0, n: 0, w: 0, d: 0, l: 0, sb: 0 }]));
  const done = T.games.filter(x => x.res);
  for (const x of done) {
    const pw = x.res === '1-0' ? 1 : x.res === '0-1' ? 0 : .5;
    for (const [id, p] of [[x.w, pw], [x.b, 1 - pw]]) { const e = s[id]; e.pts += p; e.n++; p === 1 ? e.w++ : p === 0 ? e.l++ : e.d++; }
  }
  for (const x of done) {
    const pw = x.res === '1-0' ? 1 : x.res === '0-1' ? 0 : .5;
    s[x.w].sb += pw * s[x.b].pts; s[x.b].sb += (1 - pw) * s[x.w].pts;
  }
  return Object.values(s).sort((a, b) => b.pts - a.pts || b.sb - a.sb || b.w - a.w || label(a.id).localeCompare(label(b.id)));
}
function winnerLine() {
  if (T.ko) {
    const f = T.ko.rounds.at(-1)[0], ch = f.w, ru = ch === f.a ? f.b : f.a, [sa, sb] = score(f), arm = f.g.some(i => T.games[i].arm);
    return `${label(ch)} wins the ${KINDS[T.kind].name.toLowerCase()} knockout (${tc(T)[0]}), beating ${label(ru)} in the final`
      + (arm ? ` in Armageddon after ${half(sa)}–${half(sb)}.` : ` ${half(Math.max(sa, sb))}–${half(Math.min(sa, sb))}.`);
  }
  const st = standings(), top = st[0], [tcName] = tc(T), tied = st.filter(e => e.pts === top.pts);
  const of = `${half(top.pts)}/${top.n}`;
  return tied.length === 1 ? `${label(top.id)} wins the ${KINDS[T.kind].name.toLowerCase()} tournament (${tcName}) with ${of}.`
    : `${label(top.id)} wins the ${KINDS[T.kind].name.toLowerCase()} tournament (${tcName}) on tiebreak, level with ${tied.slice(1).map(e => label(e.id)).join(' and ')} on ${half(top.pts)}.`;
}

// ---------- the board ----------
const board = makeBoard($('trBoard'), {
  state: () => { const v = view(); return { g: v.g, flip, last: v.hist.at(-1) || null }; },
  canMove: () => false,
  onMove: () => {},
});
let cache = null; // a finished game shown on the board
function view() {
  if (!T || feat < 0 || !T.games[feat]) return { g: new Chess(), hist: [], fens: [] };
  if (live.has(feat)) return live.get(feat);
  if (cache?.i === feat && cache.n === T.games[feat].moves.length) return cache;
  const g = new Chess(), hist = [], fens = [g.fen()];
  for (const u of T.games[feat].moves) { hist.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); fens.push(g.fen()); }
  return cache = { i: feat, n: hist.length, g, hist, fens };
}
// While following, a game that ends stays on the board for a moment, with its result, before the next live game.
const HOLD = 2500;
let holdUntil = 0, holdT = 0;
function followLive() {
  clearTimeout(holdT);
  const wait = holdUntil - performance.now();
  if (wait > 0) { holdT = setTimeout(followLive, wait); return; }
  if (!follow || live.has(feat)) return;
  const n = [...live.keys()][0]; if (n !== undefined) feature(n, true);
}
// A game picked by hand shows on the board: in place of the summary, or leaving fast simulation to watch it.
function feature(i, auto = false) {
  if (!auto) { sumOpen = false; if (T?.fast && T.phase !== 'over') setFast(false); }
  feat = i; if (!auto) follow = live.has(i);
  stage(); board.reset(); board.draw(); strips(); rounds();
}
function strips() {
  const x = T?.games[feat];
  for (const [el, c] of [[$('trTop'), flip ? 'w' : 'b'], [$('trBot'), flip ? 'b' : 'w']]) {
    const av = el.querySelector('.av'), [b, sub, st] = el.querySelectorAll('.who > *'), ck = el.querySelector('.clock');
    if (!x) { av.className = 'av'; av.textContent = ''; b.textContent = c === 'w' ? 'White' : 'Black'; sub.textContent = ''; st.textContent = ''; ck.hidden = true; continue; }
    const id = x[c], p = PLAYERS[id], gr = GROUPS.find(g => g.id === p.group), playing = live.has(feat), turn = playing && view().g.turn() === c;
    av.className = 'av g-' + p.group; av.textContent = initials(p.name); b.textContent = p.name;
    sub.textContent = `${gr.one} · ${p.elo} · ${COL[c]}`;
    st.textContent = x.res ? (x.res === '½-½' ? 'Draw' : (x.res === '1-0') === (c === 'w') ? 'Won' : 'Lost') : turn ? (T.phase === 'run' ? 'Thinking' : 'Paused') : '';
    el.classList.toggle('thinks', turn && T.phase === 'run');
    ck.hidden = false; ck.textContent = fmt(x.clk[c]); ck.classList.toggle('on', turn); ck.classList.toggle('low', x.clk[c] < 20000);
  }
  const x2 = T?.games[feat];
  $('trGame').title = $('trGame').textContent = !x2 ? 'The games show here once the tournament starts.'
    : `${gameAt(x2)}: ${label(x2.w)} vs ${label(x2.b)}` + (x2.res ? ` · ${x2.res} (${x2.why})` + (x2.op ? ` · ${x2.op}` : '') : live.has(feat) ? ` · move ${(view().hist.length >> 1) + 1}` : ' · not played yet')
      + (follow && live.has(feat) ? ' · following the live games' : '');
  $('trStudy').disabled = !x2 || !x2.moves.length;
  $('trFollow').hidden = follow || !T || T.phase === 'over' || !!T.fast; $('trFollow').disabled = !live.size;
}

// ---------- what you see ----------
let lastSave = 0;
const later = () => { if (performance.now() - lastSave > 1500) save(); };
function save() {
  lastSave = performance.now();
  try { localStorage.setItem(KEY, JSON.stringify({ D, T: T && { ...T, phase: T.phase === 'run' ? 'pause' : T.phase }, flip })); } catch {}
}
function restore() {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!d) return;
  const ok = ids => Array.isArray(ids) && ids.every(id => STY[id] && PLAYERS[id]);
  if (d.D && KINDS[d.D.kind] && ok(d.D.ids)) D = { ...D, ...d.D, time: { ...D.time, ...d.D.time }, fid: fidOf(d.D.fid), legs: LEGS.includes(d.D.legs) ? d.D.legs : 2,
    format: LIMITS[d.D.format] ? d.D.format : 'single' };
  if (d.T && KINDS[d.T.kind] && ok(d.T.ids) && Array.isArray(d.T.games)) { T = { ...d.T, fid: fidOf(d.T.fid) }; feat = T.games.findIndex(x => !x.res); if (feat < 0) feat = T.games.length - 1; }
  flip = !!d.flip;
}
function progress() {
  const go = $('trGo'), ph = T?.phase;
  go.textContent = !T ? 'Start' : ph === 'run' ? 'Pause' : ph === 'pause' ? 'Resume' : 'Play it again';
  const n = D.ids.length, [MIN, MAX] = lim(D.format);
  go.disabled = $('trFast').disabled = (!T || ph === 'over') && (n < MIN || n > MAX);
  // Once it starts, the settings fold into one line, so the standings stay in view; after it, they can be changed.
  $('trSet').hidden = !!T && !(ph === 'over' && editing);
  $('trSum').hidden = !T;
  if (T) $('trSum').innerHTML = `<b>${KINDS[T.kind].name} ${T.tc}</b> · ${formatName(T)} · ${FIDS.find(f => f[0] === T.fid)[1].toLowerCase()} · ${T.ids.length} players`;
  $('trTableH').textContent = (T || D).format === 'knockout' ? 'Bracket' : 'Standings';
  $('trEdit').hidden = !T || ph !== 'over' || editing;
  if (!T) {
    const ko = D.format === 'knockout', games = ko ? Math.round((n - 1) * (D.legs + (D.legs % 2 ? .2 : .35))) : n * (n - 1) / 2 * (D.format === 'double' ? 2 : 1);
    const mins = g => Math.max(1, Math.round(games * KINDS[D.kind].per / g / 60)), m = mins(LIVE), f = mins(LIVE * FAST_GAIN);
    $('trStatus').textContent = n < MIN ? `Pick at least ${MIN} players.` : n > MAX ? `At most ${MAX} players: ${n} are picked.`
      : `${n} players, ${ko ? `${n - 1} matches, about ${games} games` : `${games} games`}. Simulating takes about ${m} minute${m > 1 ? 's' : ''}` + (f < m ? `, or about ${f} with Fast simulation.` : '.');
    $('trProg').hidden = true; return;
  }
  const done = T.games.filter(x => x.res).length, all = T.ko ? done + koLeft() : T.games.length, rd = (T.games.find(x => !x.res) || T.games.at(-1)).r + 1, rds = T.games.at(-1).r + 1;
  const left = minutesLeft();
  $('trProg').hidden = false; $('trBar').style.width = (ph === 'over' ? 100 : 100 * done / all).toFixed(1) + '%';
  $('trStatus').textContent = msg || (ph === 'over' ? winnerLine()
    : (T.ko ? `${roundName(rd - 1)} · ${2 * T.ko.rounds[rd - 1].length - T.ko.rounds[rd - 1].filter(m => m.w).length} players left · ${done} games played`
      : `Round ${rd} of ${rds} · ${done} of ${all} games played`) + (ph === 'pause' ? ' · paused'
      : !maia.ready ? ' · loading Maia-3…' : !allowed() ? ' · waiting while you are in Play or Match' : ` · about ${left} minute${left > 1 ? 's' : ''} left`));
}
const formatName = t => t.format === 'knockout' ? `knockout, ${t.ko?.legs ?? t.legs ?? 2}-game matches` : FORMATS.find(f => f[0] === t.format)[1].toLowerCase();
// A knockout's bracket as a list, the latest round first: each match with the seeds, the score, and who went through.
function bracketHtml() {
  const R = T.ko.rounds, now = R.findIndex(rd => rd.some(m => m.a && !m.w)), from = now < 0 ? R.length - 1 : now;
  const side = (m, id, sc) => !id ? `<span class="kp bye">${m.a ? 'bye' : 'to be decided'}</span>`
    : `<span class="kp${m.w === id ? ' won' : m.w ? ' out' : ''}"><small>${seedOf(id)}</small><i class="dot g-${PLAYERS[id].group}"></i><b>${label(id)}</b><em>${sc ?? ''}</em></span>`;
  return `<div class="kb">` + R.map((rd, r) => [rd, r]).filter(([, r]) => r <= from).reverse().map(([rd, r]) => `<div class="rd"><h3>${roundName(r)}</h3>`
    + rd.map(m => {
      const [sa, sb] = m.g.length ? score(m) : [], arm = m.g.map(i => T.games[i]).find(x => x.arm), first = m.g.find(i => !T.games[i].res) ?? m.g[0];
      const tag = m.g.length ? 'button' : 'div';
      return `<${tag}${tag === 'button' ? ` type="button" class="km" data-i="${first}" title="Show this match's games on the board"` : ' class="km"'}>`
        + side(m, m.a, m.g.length ? half(sa) : '') + side(m, m.b, m.g.length ? half(sb) : '')
        + (arm ? `<small class="ka">Armageddon: ${arm.res ? `${label(arm.res === '1-0' ? arm.w : arm.b)} won it${arm.res === '½-½' ? ' with a draw as Black' : ''}` : 'to play'}</small>` : '') + `</${tag}>`;
    }).join('') + '</div>').join('') + '</div>';
}
function standingsHtml() {
  if (!T) return '<p class="note">The table fills in as the games finish.</p>';
  if (T.ko) return bracketHtml();
  const st = standings();
  let rank = 0;
  const rows = st.map((e, k) => {
    if (!k || e.pts !== st[k - 1].pts || e.sb !== st[k - 1].sb) rank = k + 1;
    const p = PLAYERS[e.id];
    return `<tr${T.phase === 'over' && rank === 1 ? ' class="win"' : ''}><td>${rank}</td><th scope="row"><i class="dot g-${p.group}"></i>${label(e.id)} <small>${p.elo}</small></th>`
      + `<td><b>${half(e.pts)}</b></td><td>${e.n}</td><td>${e.w}–${e.d}–${e.l}</td><td>${+e.sb.toFixed(2)}</td></tr>`;
  }).join('');
  return `<table class="stand"><caption class="sr">Standings: points, games, wins–draws–losses and the Sonneborn-Berger tiebreak</caption>`
    + '<colgroup><col class="n"><col><col class="p"><col class="g"><col class="r"><col class="s"></colgroup>'
    + `<thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Pts</th><th scope="col">Games</th><th scope="col" title="Wins, draws and losses">W–D–L</th><th scope="col" title="Sonneborn-Berger: the points of everyone they beat, plus half of everyone they drew with">SB</th></tr></thead><tbody>${rows}</tbody></table>`;
}
// The list is built once per tournament; after that only each game's result and the highlight change, so it never
// jumps or loses its scroll position while the games run.
let roundsFor = null;
function rounds() {
  const box = $('trRounds');
  if (!T) { roundsFor = null; box.innerHTML = '<p class="note">Each round\'s games show here. Click one to see it on the board.</p>'; return; }
  if (roundsFor !== T || box.querySelectorAll('.rg').length !== T.games.length) {
    roundsFor = T;
    const by = [];
    T.games.forEach((x, i) => (by[x.r] ||= []).push([x, i]));
    const tag = x => !T.ko ? '' : x.arm ? ' <i class="kt">Armageddon</i>' : T.ko.legs > 1 ? ` <i class="kt">game ${x.leg + 1}</i>` : '';
    box.innerHTML = by.map((list, r) => `<div class="rd"><h3>${T.ko ? roundName(r) : `Round ${r + 1}`}</h3>` + list.map(([x, i]) =>
      `<button type="button" class="rg" data-i="${i}"><span><b>${label(x.w)}</b> – <b>${label(x.b)}</b>${tag(x)}</span><em></em><small></small></button>`).join('') + '</div>').join('');
  }
  for (const b of box.querySelectorAll('.rg')) {
    const i = +b.dataset.i, x = T.games[i], [res, why] = x.res ? [x.res, x.why] : live.has(i) ? ['…', 'playing'] : ['', 'to play'];
    const em = b.querySelector('em'), sm = b.querySelector('small');
    b.classList.toggle('on', i === feat);
    if (em.textContent !== res) em.textContent = res;
    if (sm.textContent !== why) sm.textContent = why;
  }
}
function setup() {
  for (const el of document.querySelectorAll('input[name=trkind]')) el.checked = el.value === D.kind;
  $('trTime').innerHTML = KINDS[D.kind].times.map(([v]) => `<label><input type="radio" name="trtime" value="${v}" id="trtime-${v.replace(/\W/g, '')}"${D.time[D.kind] === v ? ' checked' : ''}><span>${v}</span></label>`).join('');
  $('trTimeL').textContent = `${KINDS[D.kind].name} clock`;
  for (const el of document.querySelectorAll('input[name=trformat]')) el.checked = el.value === D.format;
  for (const el of document.querySelectorAll('input[name=trlegs]')) el.checked = +el.value === D.legs;
  $('trLegsF').hidden = D.format !== 'knockout'; $('trAll').hidden = D.format !== 'knockout';
  for (const el of document.querySelectorAll('input[name=trfid]')) el.checked = el.value === D.fid;
  for (const el of document.querySelectorAll('input[name=trp]')) el.checked = D.ids.includes(el.value);
  $('trCount').textContent = `${D.ids.length} picked`;
}
function render() {
  setup(); progress(); $('trTable').innerHTML = standingsHtml(); rounds(); strips(); stage();
}
// Minutes until the end: from how fast games have been finishing, or before that, the usual time a game takes.
function minutesLeft() {
  const left = T.ko ? koLeft() : T.games.filter(x => !x.res).length, k = Math.min(ends.length, 9);
  const secs = T.games.filter(x => x.secs).map(x => x.secs), per = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : K().per;
  const each = k >= 3 ? (ends.at(-1) - ends.at(-k)) / (k - 1) / 1000 : per / (T.fast ? LIVE * FAST_GAIN : LIVE);
  return Math.max(1, Math.round(left * each / 60));
}

// ---------- fast simulation and the summary ----------
// What the left side shows: the board, the fast simulation while one runs, or the summary once it is over.
function stage() {
  const st = !T ? 'board' : T.phase === 'over' ? (sumOpen ? 'sum' : 'board') : T.fast ? 'fast' : 'board';
  const hid = $('trLive').hidden;
  $('trLive').hidden = st !== 'board'; $('trFastBox').hidden = st !== 'fast'; $('trSumBox').hidden = st !== 'sum';
  if (st === 'board' && hid) board.draw();
  if (st === 'fast') fastPanel();
  if (st === 'sum' && $('trSumBox').dataset.for !== String(T.began)) { $('trSumBox').innerHTML = summaryHtml(); $('trSumBox').dataset.for = T.began; }
  $('trStudy').hidden = $('trFlip').hidden = st !== 'board';
  $('trView').hidden = !T || T.phase !== 'over'; $('trView').textContent = st === 'sum' ? 'Show the board' : 'Summary';
  $('trFast').textContent = !T || T.phase === 'over' ? 'Fast simulation' : T.fast ? 'Show the live board' : 'Skip the live board';
}
function fastPanel() {
  const done = T.games.filter(x => x.res).length, all = T.ko ? Math.round(done + koLeft()) : T.games.length, rds = T.ko ? T.ko.rounds.length : T.games.at(-1).r + 1;
  const full = T.ko ? T.ko.rounds.filter(rd => rd.every(m => m.w)).length : Array.from({ length: rds }, (_, r) => T.games.every(x => x.r !== r || x.res)).filter(Boolean).length;
  const top = done && !T.ko ? standings()[0] : null, ph = T.phase;
  const now = T.ko && T.ko.rounds.findIndex(rd => rd.some(m => !m.w)), alive = T.ko && now >= 0 && T.ko.rounds[now].flatMap(m => m.w ? [m.w] : [m.a, m.b]).filter(Boolean);
  const recent = T.games.filter(x => x.res).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 6);
  $('trFastBox').innerHTML = `<h3>Fast simulation</h3>`
    + `<p class="note">${ph === 'pause' ? 'Paused. Press Resume to carry on.' : !maia.ready ? 'Loading Maia-3…' : !allowed() ? 'Waiting while you are in Play or Match.'
      : `${FAST} games at a time, with no live board. They are the same games the live board would show.`}</p>`
    + `<div class="tfig"><div><b>${done}/${T.ko ? '~' : ''}${all}</b><span>games played</span></div><div><b>${full}/${rds}</b><span>rounds complete</span></div>`
    + `<div><b>${done < all ? '~' + minutesLeft() + ' min' : 'Done'}</b><span>left</span></div></div>`
    + `<div class="tprog"><i><b style="width:${(100 * done / all).toFixed(1)}%"></b></i></div>`
    + (top ? `<p class="lede">${label(top.id)} leads with ${half(top.pts)} from ${top.n}.</p>` : '')
    + (alive ? `<p class="lede">${roundName(now)}: ${alive.length === 2 * T.ko.rounds[now].length ? 'under way' : `${alive.length} players still in`}${alive.length <= 8 ? ` (${and(alive.map(label))})` : ''}.</p>` : '')
    + (recent.length ? `<h4>Latest results</h4><div class="tfeed">` + recent.map(x => `<p><span><i class="dot g-${PLAYERS[x.w].group}"></i>${label(x.w)} <em>${x.res}</em> `
      + `<i class="dot g-${PLAYERS[x.b].group}"></i>${label(x.b)} <small>· ${x.why} · ${roundOf(x)}</small></span></p>`).join('') + '</div>' : '');
}

// Each checked move has Stockfish's score for the best move and for the move played (x.q). As on Lichess, what a move
// cost is the drop in winning chances (0 to 100) from the position before it to the position after it: that gives its
// accuracy, and a drop of 10, 20 or 30 makes it an inaccuracy, a mistake or a blunder. The position after it is judged by
// the opponent's own check of it, which looks again from there (a player's check passed the moves it chose, so it alone
// would hardly ever call one a blunder); when that is missing (a book move, little time left, the game over), by the score
// the move had in the player's check.
const judged = (x, ply) => { const q = x.q[ply], n = x.q[ply + 1]; return [q[0], n ? -n[0] : q[1]]; };
const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
function rate([best, mine]) {
  const d = Math.max(0, winPct(best) - winPct(mine));
  return { d, acc: clamp(103.1668 * Math.exp(-0.04354 * d) - 3.1669, 0, 100), kind: d >= 30 ? 'b' : d >= 20 ? 'm' : d >= 10 ? 'i' : '' };
}
const ptsOf = x => x.res === '1-0' ? 1 : x.res === '0-1' ? 0 : .5;
const winner = x => x.res === '1-0' ? x.w : x.res === '0-1' ? x.b : null;
const moveName = (x, ply) => {
  const g = new Chess(); let san = '';
  for (const u of x.moves.slice(0, ply + 1)) san = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san;
  return `${(ply >> 1) + 1}${ply % 2 ? '…' : '.'}${san}`;
};
const pawns = cp => Math.abs(cp) >= 9000 ? (cp > 0 ? 'a forced mate' : 'being mated') : Math.abs(cp) < 30 ? 'level' : `${(Math.abs(cp) / 100).toFixed(1)} pawns ${cp > 0 ? 'up' : 'down'}`;
const cost = ([best, mine]) => best >= 9000 && mine < 9000 ? 'missed a forced mate' : mine <= -9000 && best > -9000 ? 'walked into a forced mate' : `went from ${pawns(best)} to ${pawns(mine)}`;
// How often the lead changed hands: Stockfish's check had one side clearly ahead (1.5 pawns), then the other.
function swings(x) { let side = 0, n = 0; for (const v of x.ev || []) { if (v == null || Math.abs(v) < 150) continue; if (side && Math.sign(v) !== side) n++; side = Math.sign(v); } return n; }
const ENDS = { checkmate: ['checkmate', 'checkmates'], resigned: ['resignation', 'resignations'], 'on time': ['loss on time', 'losses on time'],
  agreed: ['agreed draw', 'agreed draws'], repetition: ['draw by repetition', 'draws by repetition'], stalemate: ['stalemate', 'stalemates'],
  'no mating material': ['draw with no mating material left', 'draws with no mating material left'], '50 moves': ['50-move draw', '50-move draws'],
  'time, nothing to mate with': ['draw on time with nothing to mate with', 'draws on time with nothing to mate with'], '300 moves': ['300-move draw', '300-move draws'] };
const many = (n, [one, more]) => `${n} ${n === 1 ? one : more}`;
const and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '';
const pct = v => `${v.toFixed(1)}%`;

// A knockout's story: the final, the champion's route, how the seeds fared, the biggest upset and the Armageddons.
function koStory() {
  const R = T.ko.rounds, f = R.at(-1)[0], ch = f.w, out = [], res = m => { const [sa, sb] = score(m), w = m.w === m.a, arm = m.g.some(i => T.games[i].arm);
    return `${half(w ? sa : sb)}–${half(w ? sb : sa)}${arm ? ', then Armageddon' : ''}`; };
  out.push(`${label(ch)} (seed ${seedOf(ch)}) won, beating ${label(ch === f.a ? f.b : f.a)} (seed ${seedOf(ch === f.a ? f.b : f.a)}) in the final, ${res(f)}.`);
  const route = R.map((rd, r) => [rd.find(m => m.w === ch && m.b), r]).filter(([m]) => m);
  if (route.length > 1) out.push(`${label(ch)}'s route: ${and(route.map(([m, r]) => `${label(m.a === ch ? m.b : m.a)} (${roundName(r).toLowerCase()}, ${res(m)})`))}.`);
  const top = Object.keys(T.ko.seed).find(id => seedOf(id) === 1);
  if (top !== ch) { const r = R.findIndex(rd => rd.some(m => (m.a === top || m.b === top) && m.w && m.w !== top)), m = R[r]?.find(m => m.a === top || m.b === top);
    if (m) out.push(`Top seed ${label(top)} went out in ${roundName(r) === 'Final' ? 'the final' : `the ${roundName(r).toLowerCase()}`}, to ${label(m.w)}.`); }
  else out.push(`Top seed ${label(top)} lived up to it.`);
  const ups = R.flatMap((rd, r) => rd.filter(m => m.b && m.w).map(m => { const l = m.w === m.a ? m.b : m.a; return { m, r, w: m.w, l, d: seedOf(m.w) - seedOf(l) }; })).filter(u => u.d > 0).sort((a, b) => b.d - a.d);
  if (ups.length && ups[0].d >= 3) { const u = ups[0]; out.push(`Biggest upset: seed ${seedOf(u.w)} ${label(u.w)} knocked out seed ${seedOf(u.l)} ${label(u.l)} in ${roundName(u.r) === 'Final' ? 'the final' : `the ${roundName(u.r).toLowerCase()}`}.`); }
  const ms = R.flat().filter(m => m.b && m.g.length), arms = ms.filter(m => m.g.some(i => T.games[i].arm));
  out.push(arms.length ? `${arms.length} of ${ms.length} matches went to Armageddon; Black came through in ${arms.filter(m => { const x = T.games[m.g.find(i => T.games[i].arm)]; return x.res !== '1-0'; }).length}.` : 'No match went to Armageddon.');
  return out;
}
// The bracket as a tree, from the round of 16 on (the earlier rounds are in the Bracket list): each round a column, each
// match level with the two it came from; the final framed.
function treeHtml() {
  const R = T.ko.rounds, from = Math.max(0, R.findIndex(rd => rd.length <= 8)), n = R[from].length;
  const line = (m, id) => { if (!id) return `<span class="kp bye">bye</span>`; const [sa, sb] = m.g.length ? score(m) : ['', ''];
    return `<span class="kp${m.w === id ? ' won' : m.w ? ' out' : ''}"><small>${seedOf(id)}</small><i class="dot g-${PLAYERS[id].group}"></i><b>${label(id)}</b><em>${m.g.length ? half(id === m.a ? sa : sb) : ''}${m.g.some(i => T.games[i].arm) && m.w === id ? '<sup title="won the Armageddon">A</sup>' : ''}</em></span>`; };
  return `<div class="ktree" style="--rows:${n}">` + R.slice(from).map((rd, j) => `<div class="kcol"><h5>${roundName(from + j)}</h5><div class="kg">`
    + rd.map((m, k) => `<div class="kcell" style="grid-row:${k * 2 ** j + 1} / span ${2 ** j}"><div class="km${from + j === R.length - 1 ? ' champ' : ''}">${line(m, m.a)}${line(m, m.b)}</div></div>`).join('') + '</div></div>').join('') + '</div>';
}
function summaryHtml() {
  const games = T.games.map((x, i) => ({ x, i })).filter(({ x }) => x.res), st = standings(), N = games.length;
  const P = Object.fromEntries(T.ids.map(id => [id, { id, n: 0, acc: 0, i: 0, m: 0, b: 0, g: 0, opp: 0, s: 0 }]));
  const ga = new Map(); let worst = null, checked = 0, sum = 0;
  for (const { x, i } of games) {
    const pw = ptsOf(x), a = { w: [0, 0], b: [0, 0] };
    for (const [c, sc] of [['w', pw], ['b', 1 - pw]]) { const e = P[x[c]]; e.g++; e.s += sc; e.opp += PLAYERS[x[other(c)]].elo; }
    (x.q || []).forEach((_, ply) => {
      if (!x.q[ply] || ply >= x.moves.length) return; // a resigning or flagging side's move was never played
      const c = ply % 2 ? 'b' : 'w', e = P[x[c]], q = judged(x, ply), r = rate(q);
      e.n++; e.acc += r.acc; if (r.kind) e[r.kind]++; a[c][0] += r.acc; a[c][1]++; checked++; sum += r.acc;
      if (!worst || r.d > worst.d) worst = { d: r.d, x, i, ply, c, q };
    });
    ga.set(i, { w: a.w[1] >= 8 ? a.w[0] / a.w[1] : null, b: a.b[1] >= 8 ? a.b[0] / a.b[1] : null });
  }
  const row = Object.values(P).map(e => ({ ...e, a: e.n ? e.acc / e.n : null, perf: e.g >= 2 ? Math.round(e.opp / e.g + 400 * (2 * e.s - e.g) / e.g) : null }));
  // The story.
  const story = T.ko ? koStory() : [];
  if (!T.ko) {
    const top = st[0], second = st[1], tied = st.filter(e => e.pts === top.pts), gap = second ? top.pts - second.pts : 0;
    story.push(tied.length > 1 ? `${label(top.id)} won on tiebreak, level with ${and(tied.slice(1).map(e => label(e.id)))} on ${half(top.pts)} from ${top.n}.`
      : `${label(top.id)} won with ${half(top.pts)} from ${top.n}` + (second ? `, ${gap === .5 ? 'half a point' : gap === 1 ? 'a point' : half(gap) + ' points'} ahead of ${label(second.id)}.` : '.'));
    const unbeaten = st.filter(e => e.n && !e.l), winless = st.filter(e => e.n && !e.w);
    if (unbeaten.length && unbeaten.length < st.length) story.push(`Unbeaten: ${and(unbeaten.map(e => label(e.id)))}.`);
    if (winless.length && winless.length < st.length) story.push(`Without a win: ${and(winless.map(e => label(e.id)))}.`);
  }
  const ww = games.filter(({ x }) => x.res === '1-0').length, bw = games.filter(({ x }) => x.res === '0-1').length, dec = ww + bw;
  story.push(!dec ? `All ${N} games were drawn.` : `${dec} of ${N} games were decisive (White won ${ww}, Black ${bw}) and ${N - dec} ${N - dec === 1 ? 'was' : 'were'} drawn.`);
  const why = {}; for (const { x } of games) why[x.why] = (why[x.why] || 0) + 1;
  story.push(`They ended in ${and(Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, n]) => many(n, ENDS[w] || [w, w])))}.`);
  const by = GROUPS.map(gr => { const ps = row.filter(e => PLAYERS[e.id].group === gr.id && e.g); return ps.length && { gr, n: ps.length, v: 100 * ps.reduce((a, e) => a + e.s, 0) / ps.reduce((a, e) => a + e.g, 0) }; }).filter(Boolean);
  if (by.length > 1) story.push(`By playstyle: ${and(by.sort((a, b) => b.v - a.v).map(o => `${o.gr.name} ${Math.round(o.v)}%${o.n > 1 ? ` (${o.n} players)` : ''}`))}.`);
  const B = row.reduce((a, e) => a + e.b, 0), M = row.reduce((a, e) => a + e.m, 0);
  if (checked) story.push(`Average accuracy ${pct(sum / checked)}, with ${many(B, ['blunder', 'blunders'])} and ${many(M, ['mistake', 'mistakes'])} in all.`);
  // The awards: a player's, or a game's (those open the game on the board).
  const aw = [], game = ({ x }) => `${label(x.w)} ${x.res} ${label(x.b)}`;
  const enough = row.filter(e => e.a !== null && e.n >= 10), acc = (enough.length ? enough : row.filter(e => e.a !== null)).sort((a, b) => b.a - a.a);
  if (acc.length) aw.push({ k: 'Most accurate', id: acc[0].id, b: label(acc[0].id), t: `${pct(acc[0].a)} accuracy over ${acc[0].n} checked moves` });
  const bl = row.filter(e => e.b).sort((a, b) => b.b - a.b || a.a - b.a);
  if (bl.length) aw.push({ k: 'Most blunders', id: bl[0].id, b: label(bl[0].id), t: `${many(bl[0].b, ['blunder', 'blunders'])} in ${many(bl[0].g, ['game', 'games'])}` });
  else if (checked) story.push('Nobody blundered.');
  if (worst && worst.d >= 10) {
    const { x, i, ply, c, q } = worst;
    aw.push({ k: worst.d >= 30 ? 'Biggest blunder' : 'Worst move', id: x[c], b: `${label(x[c])}: ${moveName(x, ply)}`, t: `against ${label(x[other(c)])} in ${roundOf(x)}: ${cost(q)}`, i });
  }
  const pf = row.filter(e => e.perf !== null).sort((a, b) => (b.perf - PLAYERS[b.id].elo) - (a.perf - PLAYERS[a.id].elo));
  if (pf.length) { const e = pf[0], d = e.perf - PLAYERS[e.id].elo; aw.push({ k: 'Best performance', id: e.id, b: label(e.id), t: `played like a ${e.perf} (rated ${PLAYERS[e.id].elo}, ${d >= 0 ? '+' : '−'}${Math.abs(d)})` }); }
  const up = games.filter(({ x }) => winner(x)).map(o => { const w = winner(o.x), l = w === o.x.w ? o.x.b : o.x.w; return { ...o, w, l, gap: PLAYERS[l].elo - PLAYERS[w].elo }; }).sort((a, b) => b.gap - a.gap)[0];
  if (up && up.gap >= 25) aw.push({ k: 'Biggest upset', id: up.w, b: `${label(up.w)} beat ${label(up.l)}`, t: `${PLAYERS[up.w].elo} against ${PLAYERS[up.l].elo}, ${roundOf(up.x)}, ${up.x.why}`, i: up.i });
  const best = games.filter(({ x, i }) => winner(x) && ga.get(i).w !== null && ga.get(i).b !== null).sort((a, b) => (ga.get(b.i).w + ga.get(b.i).b) - (ga.get(a.i).w + ga.get(a.i).b))[0];
  if (best) aw.push({ k: 'Best game', id: winner(best.x), b: game(best), t: `${roundOf(best.x)}, ${best.x.why}; accuracy ${pct(ga.get(best.i).w)} and ${pct(ga.get(best.i).b)}`, i: best.i });
  const wild = games.map(o => ({ ...o, n: swings(o.x) })).sort((a, b) => b.n - a.n)[0];
  if (wild && wild.n >= 2) aw.push({ k: 'Wildest game', id: winner(wild.x) || wild.x.w, b: game(wild), t: `the lead changed hands ${wild.n} times; ${roundOf(wild.x)}`, i: wild.i });
  const long = [...games].sort((a, b) => b.x.moves.length - a.x.moves.length)[0];
  if (long) aw.push({ k: 'Longest game', id: winner(long.x) || long.x.w, b: game(long), t: `${Math.ceil(long.x.moves.length / 2)} moves, ${long.x.why}; ${roundOf(long.x)}`, i: long.i });
  const quick = games.filter(({ x }) => winner(x)).sort((a, b) => a.x.moves.length - b.x.moves.length)[0];
  if (quick && quick !== long) aw.push({ k: 'Quickest win', id: winner(quick.x), b: game(quick), t: `${Math.ceil(quick.x.moves.length / 2)} moves, ${quick.x.why}; ${roundOf(quick.x)}`, i: quick.i });
  const card = a => { const p = PLAYERS[a.id], tag = a.i === undefined ? 'div' : 'button';
    return `<${tag}${tag === 'button' ? ` type="button" data-i="${a.i}" title="Show this game on the board"` : ''} class="aw g-${p.group}"><small>${a.k}</small><span class="av g-${p.group}" aria-hidden="true">${initials(p.name)}</span><b>${a.b}</b><span>${a.t}</span></${tag}>`; };
  // Each player's play: accuracy, errors and performance, most accurate first.
  const rows = [...row].sort((a, b) => (b.a ?? -1) - (a.a ?? -1)).map(e => `<tr><th scope="row"><i class="dot g-${PLAYERS[e.id].group}"></i>${label(e.id)}</th>`
    + `<td>${e.a === null ? '–' : pct(e.a)}</td><td>${e.n ? e.b : '–'}</td><td>${e.n ? e.m : '–'}</td><td>${e.perf ?? '–'}</td></tr>`).join('');
  return `<h3>Summary</h3><p class="lede">${KINDS[T.kind].name} ${T.tc} · ${formatName(T)} · ${T.ids.length} players · ${N} games</p>`
    + `<h4>What happened</h4><ul class="tstory">${story.map(t => `<li>${t}</li>`).join('')}</ul>`
    + (T.ko ? `<h4>Bracket</h4>${treeHtml()}` : '')
    + (aw.length ? `<h4>Awards</h4><div class="awards">${aw.map(card).join('')}</div>` : '')
    + `<h4>How each player played</h4><table class="tacc"><caption class="sr">Each player's accuracy, blunders, mistakes and performance rating</caption>`
    + `<colgroup><col><col class="c"><col class="d"><col class="d"><col class="c"></colgroup>`
    + `<thead><tr><th scope="col">Player</th><th scope="col">Accuracy</th><th scope="col">Blunders</th><th scope="col">Mistakes</th><th scope="col" title="Performance: their opponents' average rating, plus 400 for each win more than losses, per game">Perf.</th></tr></thead><tbody>${rows}</tbody></table>`
    + `<p class="note">${checked ? "Accuracy and errors use Lichess's formula on Stockfish's quick check of each move, so take them as a guide. Book moves and moves made with under 5 seconds left aren't checked."
      : 'This tournament was played before moves were checked for the summary, so it has no accuracy or errors.'} Performance: the rating their results were worth, from their opponents' average rating plus 400 for each win more than losses, per game.</p>`;
}

// ---------- the controls ----------
export function initTournament(o) {
  copy = o.copy; analyse = o.analyse;
  const chip = (nm, v, t, tip = '') => `<label${tip ? ` title="${tip}"` : ''}><input type="radio" name="${nm}" value="${v}" id="${nm}-${v.replace(/\W/g, '')}"><span>${t}</span></label>`;
  $('trKind').innerHTML = Object.entries(KINDS).map(([v, k]) => `<label><input type="radio" name="trkind" value="${v}" id="trkind-${v}"><span><b>${k.name}</b><small>${k.times[0][0]} to ${k.times.at(-1)[0]}</small></span></label>`).join('');
  $('trFormat').innerHTML = FORMATS.map(([v, t]) => chip('trformat', v, t)).join('');
  $('trLegs').innerHTML = LEGS.map(n => chip('trlegs', String(n), `${n} game${n > 1 ? 's' : ''}`, 'If it is level after these, an Armageddon game decides it: White has 5 minutes, Black 4, and a draw puts Black through')).join('');
  $('trAll').textContent = `All ${GMS.length}`;
  $('trFid').innerHTML = FIDS.map(([v, t]) => chip('trfid', v, t, FID_HINT[v])).join('');
  $('trPlayers').innerHTML = GMS.map(id => `<label title="${name(id)}, ${PLAYERS[id].elo}"><input type="checkbox" name="trp" value="${id}" id="trp-${id}"><span><i class="dot g-${PLAYERS[id].group}"></i>${label(id)}<small>${PLAYERS[id].elo}</small></span></label>`).join('');
  restore();
  $('tour').addEventListener('change', ({ target: t }) => {
    if (t.name === 'trkind') D.kind = t.value;
    else if (t.name === 'trtime') D.time[D.kind] = t.value;
    else if (t.name === 'trformat') D.format = t.value;
    else if (t.name === 'trlegs') D.legs = +t.value;
    else if (t.name === 'trfid') D.fid = t.value;
    else if (t.name === 'trp') D.ids = GMS.filter(id => id === t.value ? t.checked : D.ids.includes(id));
    else return;
    save(); setup(); progress();
  });
  $('trTop8').onclick = () => { D.ids = GMS.slice(0, 8); save(); setup(); progress(); };
  $('trRandom').onclick = () => { const pick = new Set(shuffle([...GMS]).slice(0, 8)); D.ids = GMS.filter(id => pick.has(id)); save(); setup(); progress(); };
  $('trNone').onclick = () => { D.ids = []; save(); setup(); progress(); };
  $('trAll').onclick = () => { D.ids = [...GMS]; save(); setup(); progress(); };
  $('trTable').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) feature(+b.dataset.i); });
  $('trGo').onclick = () => !T || T.phase === 'over' ? start() : T.phase === 'run' ? pause() : resume();
  $('trFast').onclick = () => !T || T.phase === 'over' ? start(true) : setFast(!T.fast);
  $('trView').onclick = () => { sumOpen = $('trLive').hidden ? false : true; stage(); };
  $('trSumBox').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) feature(+b.dataset.i); });
  $('trEdit').onclick = () => { editing = true; progress(); };
  $('trNew').onclick = () => { if (T?.phase === 'run') pause(); gen++; clearTimeout(holdT); holdUntil = 0; T = null; editing = false; feat = -1; live.clear(); msg = ''; board.reset(); board.draw(); save(); render(); };
  $('trFlip').onclick = () => { flip = !flip; board.draw(); strips(); save(); };
  $('trFollow').onclick = () => { follow = true; holdUntil = 0; const n = [...live.keys()][0]; if (n !== undefined) feature(n, true); else strips(); };
  $('trStudy').onclick = () => { const v = view(); if (v.hist.length) analyse(v.hist.map(m => m.lan), v.hist.length); };
  $('trRounds').addEventListener('click', e => { const b = e.target.closest('.rg'); if (b) feature(+b.dataset.i); });
  maia.addEventListener('ready', () => { if (T) progress(); });
  loadOpenings();
  board.draw(); render();
}
// A line for the home page: what is set up, playing or finished.
export function tournamentSummary() {
  if (!T) return `Ready to set up: ${D.ids.length} players, ${KINDS[D.kind].name.toLowerCase()} ${D.time[D.kind]}.`;
  const done = T.games.filter(x => x.res).length;
  if (T.phase === 'over') return winnerLine();
  if (T.ko) { const r = T.ko.rounds.findIndex(rd => rd.some(m => !m.w)); return `${KINDS[T.kind].name} ${T.tc} knockout, ${roundName(r).toLowerCase()}; ${done} games played.` + (T.phase === 'pause' ? ' Paused.' : ''); }
  const top = standings()[0];
  return `${KINDS[T.kind].name} ${T.tc}, ${done} of ${T.games.length} games played` + (done ? `; ${label(top.id)} leads with ${half(top.pts)}.` : '.') + (T.phase === 'pause' ? ' Paused.' : '');
}
// Called on every change of section. The tournament keeps going on the home page, in Analysis and here, and waits while
// you are in Play or Match, which use the same engines.
export function tournamentView(v) {
  where = v; const was = shown; shown = v === 'tour';
  if (shown && !was) { board.draw(); render(); }
  if (T) progress();
}
