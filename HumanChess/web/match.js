// Match: two famous players play each other while you watch, on a clock if you like. Each move comes with its reasons,
// Stockfish scores every position for the bar and the graph, and any moment can go to Analysis.
import { Chess } from './chess.js';
import { makeBoard } from './board.js';
import { Engine } from './sf.js';
import { PLAYERS, GROUPS } from './players.js';
import { loadOpenings, openingOf } from './openings.js';
import { maia, ask, STY, styled, sharpness, getBook, fromBook, check, strictness, warmthFor, FIDS, FID_HINT, resignAt, drawPlan, choose, weighed, explain, rowsHtml, score, pct, pawns, winChance, clamp } from './brain.js';

const $ = id => document.getElementById(id), R = Math.random, KEY = 'chess-ai0-match';
const MSF = new Engine(); // Stockfish checking the players' choices
const EV = new Engine();  // Stockfish scoring every position, for the bar and the graph
const GMS = Object.keys(PLAYERS).filter(id => STY[id]);
// The clocks, as in Play: [name, seconds each, seconds added per move]. Any clock makes it a fast game for the players'
// style, opening book and habits; with no clock they play as in classical games, at a pace you can follow.
const TIMES = [['1+0', 60, 0], ['3+2', 180, 2], ['5+3', 300, 3], ['10+5', 600, 5], ['No clock', 0, 0]];
const COL = { w: 'White', b: 'Black' }, other = c => c === 'w' ? 'b' : 'w';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const initials = n => { const w = n.split(' '); return (w[0][0] + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };

// ---------- who can play ----------
// The menus' values: p:<player>. Only famous players play here; engines are for Play and Analysis.
const valid = v => { const [k, x] = String(v).split(':'); return k === 'p' && !!STY[x] && !!PLAYERS[x]; };
const any = k => GMS.length ? 'p:' + GMS[Math.min(k, GMS.length - 1)] : null;
function side(v, fallback = any(0)) {
  if (!valid(v)) v = valid(fallback) ? fallback : any(0);
  if (!v) return { v: '', id: null, elo: 0, name: 'No players', short: 'Nobody', tone: '', mono: '?', sub: "The players' styles didn't load" };
  const x = v.slice(2), p = PLAYERS[x], gr = GROUPS.find(g => g.id === p.group);
  return { v, id: x, elo: p.elo, name: p.name, short: STY[x].label, tone: 'g-' + p.group, mono: initials(p.name), sub: `${gr.one} · plays at ${p.elo}` };
}
function options() {
  const o = (v, t) => `<option value="${v}">${t}</option>`;
  return GROUPS.map(gr => `<optgroup label="${gr.name}">` + GMS.filter(id => PLAYERS[id].group === gr.id).sort((a, b) => PLAYERS[b].elo - PLAYERS[a].elo)
    .map(id => o('p:' + id, `${PLAYERS[id].name} (${PLAYERS[id].elo})`)).join('') + '</optgroup>').join('');
}

// ---------- the game ----------
let S = { w: side('p:tal'), b: side('p:petrosian', any(1)) }, time = '3+2', fid = 'life', flip = false;
let g, fens, hist, recs, evals, vg, phase = 'ready', over = null, winner, view = null, lost, msg = '';
let clk = { w: 0, b: 0 }, inc = 0, timed = false;
let token = 0, evGen = 0, evBusy = false, shown = false, resume = false, copy = async () => false, analyse = () => {};
// A side's name in sentences; with its colour when both sides are the same player.
const tag = c => S.w.short === S.b.short ? `${S[c].short} (${COL[c]})` : S[c].short;
const ucis = (k = hist.length) => hist.slice(0, k).map(m => m.lan);
const at = () => view ?? hist.length; // the half-move shown: the latest, unless you are looking back
const label = k => { const p = k - 1; return `${(p >> 1) + 1}${p % 2 ? '…' : '.'}${hist[p].san}`; };
const sc = v => Math.abs(v) >= 10000 ? 'mate' : pawns(v); // a score in pawns, or mate once it is on the board
const tc = () => TIMES.find(t => t[0] === time) || TIMES[1];
function setClocks() { const t = tc(); timed = t[1] > 0; clk = { w: t[1] * 1000, b: t[1] * 1000 }; inc = t[2] * 1000; }

function fresh() {
  token++; evGen++; MSF.stop(); EV.stop();
  g = new Chess(); fens = [g.fen()]; hist = []; recs = []; evals = []; vg = null;
  over = null; winner = undefined; view = null; lost = { w: 0, b: 0 }; msg = '';
  setClocks(); board.reset();
}
const board = makeBoard($('mBoard'), {
  state: () => view === null ? { g, flip, last: hist.at(-1) || null } : { g: vg ||= new Chess(fens[view]), flip, last: hist[view - 1] || null },
  canMove: () => false, // you watch; the players move
  onMove: () => {},
});

// Start, Pause, Resume, or a rematch with the colours swapped.
function go() {
  if (phase === 'run') return pause();
  if (phase === 'over') { [S.w, S.b] = [S.b, S.w]; fresh(); phase = 'ready'; }
  if (phase === 'ready') MSF.newGame().catch(() => {});
  phase = 'run'; msg = ''; view = null; vg = null; board.draw(); save(); step(); evalNext();
}
function pause(why = '') { phase = 'pause'; msg = why; token++; MSF.stop(); render(); save(); }

async function step() {
  render();
  if (phase !== 'run' || over || !maia.ready || !S.w.id || !S.b.id) return; // goes on when Maia-3 is ready
  const c = g.turn(), s = S[c], my = ++token, t0 = performance.now();
  let r;
  try { r = await decide(s, c, t0); } catch (e) { if (my === token) { console.error(e); pause(`${tag(c)} couldn't move (${e.message}). Press Resume to try again.`); } return; }
  if (my !== token) return;
  await sleep(Math.max(0, r.wait - (performance.now() - t0)));
  if (my !== token) return;
  if (r.resign) return finish(`${tag(c)} resigned. ${tag(other(c))} wins.`, other(c));
  apply(r.m, r.rec);
}

// How long to think, from the clock, as in Play: quick on book moves, recaptures and obvious replies, slow when several
// moves look good, now and then a long think, and hurried when time runs short. With no clock, about two seconds.
const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
function think(p, i, v, c, book) {
  const top = Math.max(...p), ply = hist.length, H = -p.reduce((a, x) => a + (x > 1e-9 ? x * Math.log(x) : 0), 0), last = hist.at(-1);
  if (!timed) return 1800 * (book ? .35 : ply < 8 ? .5 : clamp(.45 + H / 2.2, .45, 1.4)) * (top > .93 ? .5 : 1) * (.8 + R() * .4);
  const L = clk[c];
  let t = L / 38 + inc * .7;
  t *= .25 + clamp(H / 2.2, 0, 1) * 1.5;
  if (ply < 8) t *= .3; else if (ply < 16) t *= .65;
  if (last && v.captured && v.to === last.to) t *= top > .6 ? .25 : .6;
  if (p.length === 1 || top > .93) t *= .3;
  if (R() < .05 && ply > 14 && H > 1) t *= 2.6;
  t *= Math.exp(gauss() * .5) * (book ? .4 : 1);
  return clamp(t, 350 + R() * 350, Math.max(400, Math.min(L * .12, 45000)));
}
// How a famous player picks a move, as in Play: their book move from their own games, or Maia-3 at their rating tilted
// by their style, then Stockfish's check from 1600 up. Under 20 seconds they play worse, as people do.
async function decide(s, c, t0) {
  const ms = g.moves({ verbose: true }), legal = ms.map(m => m.lan), moves = ucis(), ply = hist.length, fen = g.fen(), id = s.id;
  const rush = timed ? clamp(1 - clk[c] / 20000, 0, 1) : 0, elo = Math.max(600, s.elo - 400 * rush);
  const out = await ask(fens.slice(-8), legal, elo);
  await getBook(id);
  const ctx = { fid, fast: timed, wdl: out.wdl };
  const book = fromBook(id, s.elo, ply, fen, legal, timed), st = !book ? styled(id, fen, hist.at(-1)?.lan || '', legal, out.probs, ctx) : null;
  let p = st ? st.p : out.probs, chk = null;
  if (book) { p = legal.map(() => 0); for (const [j, n] of book.l) p[j] = n / book.n; }
  const top = p.indexOf(Math.max(...p)), wait = think(p, top, ms[top], c, book);
  // Stockfish checks while they think; with seconds left there is no time to look deeply.
  if (st && strictness(elo)[0] > 0 && !(timed && clk[c] < 5000)) {
    try { chk = await check({ sf: MSF, moves, legal, p, pb: st.pb, x: st.x, elo, sharp: sharpness(id), ms: clamp(wait * .85 - (performance.now() - t0), 150, 3500) }); } catch {}
    if (chk) p = chk.p;
  }
  const [T, cut] = warmthFor(fid, elo, ply), i = book ? choose(p, 1) : choose(p, T + .15 * rush, cut), m = ms[i];
  const seen = weighed({ id, ms, legal, p, i, st, book, chk, elo, opp: S[other(c)].short });
  return { m, wait, resign: gives(c, chk?.best, out.wdl[2] + out.wdl[1] / 2), rec: { t: explain(seen, tag(c)), h: rowsHtml(seen), b: !!book } };
}
// Resigns after three hopeless turns in a row past move 20, as people do: as far down by Stockfish's score (the scoring
// engine's, else the check's) as their own games show they resign at, or with no score, Maia-3 giving it under a 5%
// chance. Not while the other side is about to run out of time.
function gives(c, own, win) {
  const v = evals[hist.length], mine = v !== undefined ? v * (c === 'w' ? 1 : -1) : own ?? null;
  lost[c] = (mine !== null ? mine <= resignAt(S[c].id, timed) : win !== undefined && win < .05) ? lost[c] + 1 : 0;
  return lost[c] >= 3 && hist.length > 40 && !(timed && clk[other(c)] < 15000);
}
// Level games end in a draw by agreement, as between people: once both players' games show they would agree one (the
// earliest fifth of their draws), after enough half-moves in a row within 0.3 pawns (fewer for players who draw often).
function agreed() {
  const a = drawPlan(S.w.id, timed), b = drawPlan(S.b.id, timed), from = Math.max(a.from, b.from), calm = Math.max(a.calm, b.calm);
  if (hist.length < from) return false;
  for (let k = hist.length - calm; k <= hist.length; k++) if (evals[k] === undefined || Math.abs(evals[k]) >= 30) return false;
  return true;
}
function apply(m, rec) {
  const c = g.turn();
  let mv; try { mv = g.move(m); } catch { return; }
  hist.push(mv); fens.push(g.fen()); recs.push(rec || { t: `${tag(c)} played ${mv.san}.`, h: '' });
  if (timed && hist.length > 2) clk[c] += inc; // clocks start after each side's first move
  if (view === null) board.moved(mv);
  evalNext();
  const end = g.isCheckmate() ? [`Checkmate. ${tag(c)} wins.`, c] : g.isStalemate() ? ['Stalemate. A draw.'] : g.isInsufficientMaterial() ? ['Not enough pieces left to win. A draw.']
    : g.isThreefoldRepetition() ? ['Same position three times. A draw.'] : g.isDraw() ? ['Fifty moves without progress. A draw.'] : agreed() ? ['They agreed a draw.']
    : hist.length >= 600 ? ['Three hundred moves each: called a draw.'] : null;
  if (end) return finish(...end);
  save(); step();
}
function finish(text, win) { token++; MSF.stop(); phase = 'over'; over = text; winner = win; render(); save(); }

// ---------- the clocks ----------
// The side to move's clock runs while the match plays and Match is on screen, once each side has moved.
const loneKing = c => g.board().flat().filter(p => p && p.color === c).length === 1;
let stamp = performance.now();
function tick() {
  const now = performance.now(), dt = now - stamp; stamp = now;
  if (!timed || phase !== 'run' || over || !shown || hist.length < 2) return;
  const c = g.turn(); clk[c] -= dt;
  if (clk[c] > 0) return;
  clk[c] = 0;
  if (loneKing(other(c))) finish(`${tag(c)} ran out of time, but ${tag(other(c))} had nothing left to win with. A draw.`);
  else finish(`${tag(c)} ran out of time. ${tag(other(c))} wins.`, other(c));
}
const fmt = ms => { const s = Math.max(0, ms) / 1000; return s < 10 ? s.toFixed(1) : `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`; };
function clocks() {
  for (const [el, c] of [[$('mTop'), flip ? 'w' : 'b'], [$('mBot'), flip ? 'b' : 'w']]) {
    const ck = el.querySelector('.clock');
    ck.hidden = !timed; ck.textContent = fmt(clk[c]); ck.setAttribute('aria-label', `${COL[c]}'s clock`);
    ck.classList.toggle('on', !over && phase === 'run' && g.turn() === c); ck.classList.toggle('low', timed && clk[c] < 20000);
  }
}
setInterval(() => { tick(); if (g && timed && phase === 'run' && !over) clocks(); }, 100);

// ---------- Stockfish's score for every position, one after another ----------
async function evalNext() {
  if (evBusy || !shown) return;
  const k = fens.findIndex((f, i) => evals[i] === undefined);
  if (k < 0) return;
  evBusy = true;
  const my = evGen, c = new Chess(fens[k]), sgn = c.turn() === 'w' ? 1 : -1;
  let v;
  if (c.isCheckmate()) v = -10000 * sgn;
  else if (c.isStalemate() || c.isInsufficientMaterial()) v = 0;
  else try { const r = await EV.search({ moves: ucis(k), ms: 350 }); if (r.lines.length) v = score(r.lines[0]) * sgn; } catch {}
  evBusy = false;
  if (my !== evGen) return evalNext(); // a new game, or the tab was left: start again from what is missing
  if (v === undefined) return; // tried again after the next move
  evals[k] = v; moves(); drawEval(); save();
  evalNext();
}

// ---------- what you see ----------
function render() {
  if (!g) return;
  for (const [el, c] of [[$('mTop'), flip ? 'w' : 'b'], [$('mBot'), flip ? 'b' : 'w']]) {
    const s = S[c], av = el.querySelector('.av'), [b, sub, st] = el.querySelectorAll('.who > *'), turn = !over && g.turn() === c;
    av.className = 'av ' + s.tone; av.textContent = s.mono; b.textContent = s.name; sub.textContent = `${s.sub} · ${COL[c]}`;
    st.textContent = over ? (winner ? (winner === c ? 'Won' : 'Lost') : 'Draw') : turn && phase === 'run' ? 'Thinking' : turn && phase === 'pause' ? 'Paused' : '';
    el.classList.toggle('thinks', turn && phase === 'run');
  }
  $('mGo').textContent = { ready: 'Start', run: 'Pause', pause: 'Resume', over: 'Rematch' }[phase];
  const busy = phase === 'run' || phase === 'pause'; // the players and the clock stay as they are until the game ends
  for (const id of ['mW', 'mB', 'mSwap']) $(id).disabled = busy;
  for (const el of document.querySelectorAll('input[name=mtime]')) { el.disabled = busy; el.checked = el.value === time; }
  for (const el of document.querySelectorAll('input[name=mfid]')) el.checked = el.value === fid;
  clocks();
  $('mW').value = S.w.v; $('mB').value = S.b.v;
  $('mStudy').disabled = $('mPgn').disabled = !hist.length; $('mLive').hidden = view === null;
  $('mStatus').textContent = msg || status();
  opening(); commentary(); moves(); drawEval();
}
function status() {
  if (over) return over;
  const c = g.turn(), s = S[c];
  if (phase === 'ready') return 'Pick the two players and a clock, then press Start.';
  if (phase === 'pause') return 'Paused. Press Resume to carry on.';
  if (!maia.ready) return maia.failed ? "Maia-3 couldn't load. Reload the page to try again." : 'Loading Maia-3…';
  return `${tag(c)} is thinking…`;
}
// The opening's name at the move shown, the line that reached it, and how long the players followed their own games.
function opening() {
  const k = at(), o = openingOf(fens, k), top = $('mOpen');
  if (!o) {
    top.textContent = !hist.length ? 'Its name shows here once the game reaches a named position.' : k ? 'Not a named opening yet.' : 'The starting position.';
    $('mLine').innerHTML = '';
  } else {
    top.innerHTML = `<span class="eco">${o.eco}</span> `; top.append(o.name);
    $('mLine').innerHTML = hist.slice(0, o.at).map((m, p) => (p % 2 ? '' : `<b>${(p >> 1) + 1}.</b>`)
      + `<button type="button" class="tm${p + 1 === k ? ' on' : ''}" data-k="${p + 1}">${m.san}</button>`).join(' ');
  }
  const own = [];
  for (const c of 'wb') {
    let n = 0;
    for (let j = c === 'w' ? 0 : 1; j < k && recs[j]?.b; j += 2) n++;
    if (n) own.push(`${tag(c)}'s first ${n === 1 ? 'move' : n + ' moves'}`);
  }
  $('mBook').textContent = (o && o.at < k ? `The last named position came after ${label(o.at)}. ` : '') + (own.length ? `From their own games: ${own.join(' and ')}.` : '');
}
function commentary() {
  const k = at(), r = recs[k - 1];
  $('mWhen').textContent = k ? `${view === null ? 'Last move' : 'Earlier move'}: ${label(k)}` : '';
  $('mWhy').textContent = !k ? 'Each move shows here with its reasons: what the player weighed, what their style added and what Stockfish thought of it.' : r ? r.t : 'No notes for this move.';
  $('mThink').innerHTML = r ? r.h : '';
}
// The moves as a table, White's and Black's side by side, with Stockfish's score after each: the graph's numbers.
function moves() {
  const n = hist.length, k = at(), box = $('mMoves');
  if (!n) { box.innerHTML = '<p class="note">No moves yet.</p>'; return; }
  const cell = j => j > n ? '<td></td>' : `<td><button type="button" class="tm${j === k ? ' on' : ''}" data-k="${j}" aria-current="${j === k}">${hist[j - 1].san}</button><small>${evals[j] === undefined ? '' : sc(evals[j])}</small></td>`;
  let rows = '';
  for (let j = 1; j <= n; j += 2) rows += `<tr><th scope="row">${(j + 1) / 2}</th>${cell(j)}${cell(j + 1)}</tr>`;
  box.innerHTML = `<table class="mt"><caption class="sr">Moves, White's then Black's, each with Stockfish's score after it; + is good for White</caption><tbody>${rows}</tbody></table>`;
  const on = box.querySelector('.tm.on');
  if (on) { const r = on.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - b.height / 2; }
}
function setView(j) {
  const n = hist.length, from = at();
  j = clamp(j, 0, n);
  view = j === n ? null : j; vg = null; board.reset();
  if (j === from + 1) board.moved(hist[j - 1]); else board.draw();
  render();
}

// ---------- the bar and the graph ----------
// The graph plots White's chances from Stockfish's score (the scale Lichess uses), so a won position stays near the
// edge instead of running off it. Above the dashed line White is better; below it, Black.
let geo = null;
function drawEval() {
  const k = at();
  let j = k; while (j > 0 && evals[j] === undefined) j--;
  const v = evals[j];
  $('mFill').style.height = ((v === undefined ? .5 : winChance(v)) * 100).toFixed(1) + '%';
  $('mBar').classList.toggle('flip', flip);
  $('mNow').textContent = v === undefined ? 'Stockfish scores every position as the game goes; + is good for White.'
    : `Stockfish: ${sc(v)} ${j ? 'after ' + label(j) : 'at the start'}${j < k ? ', still scoring the moves after it' : ''} · + is good for White`;
  graph();
}
function graph() {
  const box = $('mGraph'), W = box.clientWidth;
  if (!W) return;
  const H = 120, AX = 20, P = 6, n = hist.length, span = Math.max(n, 20), k = at(), f = z => z.toFixed(1);
  const x = j => P + j / span * (W - 2 * P), y = v => 4 + (1 - winChance(v)) * (H - 8), mid = y(0);
  geo = { W, P, span, x, y };
  let d = '', end = -1;
  for (let j = 0; j <= n && evals[j] !== undefined; j++) { d += (j ? 'L' : 'M') + f(x(j)) + ' ' + f(y(evals[j])); end = j; }
  const area = end > 0 ? `${d}L${f(x(end))} ${f(mid)}L${f(x(0))} ${f(mid)}Z` : '';
  const every = span > 160 ? 20 : span > 80 ? 10 : 5; // moves between ticks
  let ticks = '';
  for (let m = every; 2 * m <= span; m += every) ticks += `<text class="tk" x="${f(x(2 * m))}" y="${H + 15}" text-anchor="middle">${m}</text>`;
  const cur = view !== null ? `<line class="cur" x1="${f(x(k))}" x2="${f(x(k))}" y1="0" y2="${H}"/>` + (evals[k] !== undefined ? `<circle class="dot" r="4" cx="${f(x(k))}" cy="${f(y(evals[k]))}"/>` : '') : '';
  box.innerHTML = `<svg width="${W}" height="${H + AX}" viewBox="0 0 ${W} ${H + AX}" aria-hidden="true">`
    + `<defs><clipPath id="mUp"><rect width="${W}" height="${f(mid)}"/></clipPath><clipPath id="mDn"><rect y="${f(mid)}" width="${W}" height="${f(H - mid)}"/></clipPath></defs>`
    + `<path d="${area}" fill="#e8ecf2" fill-opacity=".16" clip-path="url(#mUp)"/><path d="${area}" fill="#05070b" fill-opacity=".6" clip-path="url(#mDn)"/>`
    + `<line class="axis" x1="0" x2="${W}" y1="${H}" y2="${H}"/><line class="ref" x1="${P}" x2="${W - P}" y1="${f(mid)}" y2="${f(mid)}"/>`
    + `<text class="lab" x="${P}" y="14">White better</text><text class="lab" x="${P}" y="${H - 6}">Black better</text><text class="lab" x="${P}" y="${f(mid + 15)}">Even</text>`
    + ticks + `<path class="ev" d="${d}"/>${cur}<line class="xh" y1="0" y2="${H}" visibility="hidden"/><circle class="dot hv" r="4" visibility="hidden"/></svg>`
    + '<div class="tip" hidden><b></b><span></span></div>';
}
// The half-move under the pointer, or null.
function plyAt(e) {
  const svg = $('mGraph').querySelector('svg');
  if (!svg || !geo || !hist.length) return null;
  const px = e.clientX - svg.getBoundingClientRect().left;
  return clamp(Math.round((px - geo.P) / (geo.W - 2 * geo.P) * geo.span), 0, hist.length);
}
function hover(e) {
  const box = $('mGraph'), xh = box.querySelector('.xh'), dot = box.querySelector('.hv'), tip = box.querySelector('.tip'), j = e ? plyAt(e) : null;
  if (!xh) return;
  if (j === null) { xh.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; return; }
  const v = evals[j], px = geo.x(j);
  xh.setAttribute('x1', px); xh.setAttribute('x2', px); xh.setAttribute('visibility', 'visible');
  if (v !== undefined) { dot.setAttribute('cx', px); dot.setAttribute('cy', geo.y(v)); dot.setAttribute('visibility', 'visible'); } else dot.setAttribute('visibility', 'hidden');
  tip.querySelector('b').textContent = v === undefined ? 'Scoring…' : sc(v);
  tip.querySelector('span').textContent = j ? 'after ' + label(j) : 'the start';
  tip.hidden = false;
  tip.style.left = (px + 12 + tip.offsetWidth > geo.W ? px - 12 - tip.offsetWidth : px + 12) + 'px';
}

// ---------- saving, copying ----------
function save() {
  const s = { w: S.w.v, b: S.b.v, time, fid, clk, flip, moves: ucis(), recs, evals: evals.map(v => v ?? null), over, winner: winner || null, phase: phase === 'run' ? 'pause' : phase };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}
function restore() {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!d) return;
  flip = !!d.flip; fid = FID_HINT[d.fid] ? d.fid : 'life';
  if (TIMES.some(t => t[0] === d.time)) time = d.time; else if (d.moves?.length) time = 'No clock'; // saved before Match had clocks
  setClocks();
  if (!valid(d.w) || !valid(d.b)) return; // a match from before Match was for famous players only: start afresh
  S = { w: side(d.w), b: side(d.b) };
  if (timed && d.clk && d.clk.w >= 0 && d.clk.b >= 0) clk = { w: d.clk.w, b: d.clk.b };
  try {
    for (const u of d.moves || []) { hist.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); fens.push(g.fen()); }
    recs = (d.recs || []).slice(0, hist.length); evals = (d.evals || []).slice(0, fens.length).map(v => v ?? undefined);
    over = d.over || null; winner = d.winner || undefined;
    phase = over ? 'over' : hist.length ? 'pause' : 'ready';
  } catch { fresh(); phase = 'ready'; }
}
const nameIn = s => `${s.name} style (Chess Ai0, ${s.elo})`;

// ---------- the controls ----------
export function initMatch(o) {
  copy = o.copy; analyse = o.analyse;
  $('mW').innerHTML = $('mB').innerHTML = options();
  const chip = (name, v, t, tip = '') => `<label${tip ? ` title="${tip}"` : ''}><input type="radio" name="${name}" value="${v}" id="${name}-${v.replace(/\W/g, '')}"><span>${t}</span></label>`;
  $('mTime').innerHTML = TIMES.map(([v]) => chip('mtime', v, v)).join('');
  $('mFid').innerHTML = FIDS.map(([v, t]) => chip('mfid', v, t, FID_HINT[v])).join('');
  fresh(); restore();
  const newPair = () => { if (phase === 'over') { fresh(); phase = 'ready'; board.draw(); } render(); save(); };
  $('match').addEventListener('change', ({ target: t }) => {
    if (t.name === 'mtime') { time = t.value; if (phase === 'ready') setClocks(); newPair(); }
    else if (t.name === 'mfid') { fid = t.value; save(); }
    else if (t.id === 'mW' || t.id === 'mB') { S[t.id === 'mW' ? 'w' : 'b'] = side(t.value); newPair(); }
  });
  $('mSwap').onclick = () => { [S.w, S.b] = [S.b, S.w]; newPair(); };
  $('mGo').onclick = go;
  $('mNew').onclick = () => { fresh(); phase = 'ready'; board.draw(); render(); save(); evalNext(); };
  $('mFlip').onclick = () => { flip = !flip; board.draw(); render(); save(); };
  $('mStudy').onclick = () => analyse(ucis(), at());
  $('mLive').onclick = () => setView(hist.length);
  for (const id of ['mMoves', 'mLine']) $(id).addEventListener('click', e => { const b = e.target.closest('.tm'); if (b) setView(+b.dataset.k); });
  loadOpenings().then(() => render());
  $('mGraph').addEventListener('pointermove', hover);
  $('mGraph').addEventListener('pointerleave', () => hover(null));
  $('mGraph').addEventListener('click', e => { const j = plyAt(e); if (j !== null) setView(j); });
  new ResizeObserver(() => { if (geo?.W !== $('mGraph').clientWidth) graph(); }).observe($('mGraph'));
  $('mPgn').onclick = async () => {
    g.setHeader('Event', 'Chess Ai0 match'); g.setHeader('Site', 'Chess Ai0'); g.setHeader('White', nameIn(S.w)); g.setHeader('Black', nameIn(S.b));
    g.setHeader('Result', !over ? '*' : !winner ? '1/2-1/2' : winner === 'w' ? '1-0' : '0-1');
    g.setHeader('TimeControl', timed ? `${tc()[1]}+${tc()[2]}` : '-');
    const o = openingOf(fens); if (o) { g.setHeader('ECO', o.eco); g.setHeader('Opening', o.name); }
    const b = $('mPgn'); b.textContent = await copy(g.pgn()) ? 'Copied' : 'Copy blocked'; setTimeout(() => b.textContent = 'Copy PGN', 1600);
  };
  document.addEventListener('keydown', e => {
    if (!shown || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = at(), to = { ArrowLeft: k - 1, ArrowRight: k + 1, ArrowUp: 0, Home: 0, ArrowDown: hist.length, End: hist.length }[e.key];
    if (to !== undefined) { e.preventDefault(); setView(to); } else if (e.key === 'f') $('mFlip').click();
  });
  maia.addEventListener('ready', () => { if (shown) step(); });
  maia.addEventListener('fail', () => { if (shown) render(); });
  board.draw(); render();
}
// A line for the home page: who is playing, and how far the match has got.
export function matchSummary() {
  const vs = `${S.w.short} vs ${S.b.short}`;
  if (!hist.length) return `Ready to go: ${vs}.`;
  return over ? `${vs}: ${over}` : `${vs}, at move ${(hist.length >> 1) + 1}.`;
}
// Showing Match carries on a match that was playing when you left; leaving pauses it, so it never plays unseen.
export function showMatch(on) {
  shown = on;
  if (on) { board.draw(); render(); if (resume) { resume = false; go(); } else evalNext(); }
  else { evGen++; EV.stop(); if (phase === 'run') { resume = true; pause(); } }
}
