// Match: two sides play each other while you watch. A side is a famous player, an engine or Maia-3 at a strength,
// or you, taking turns on this board. Each move comes with its reasons, Stockfish scores every position for the bar
// and the graph, and any moment can go to Analysis.
import { Chess } from './chess.js';
import { makeBoard } from './board.js';
import { Engine, PERSONAS, playsAt } from './sf.js';
import { PLAYERS, GROUPS } from './players.js';
import { loadOpenings, openingOf } from './openings.js';
import { maia, ask, STY, styled, sharpness, getBook, fromBook, check, strictness, warmth, choose, weighed, explain, rowsHtml, linesHtml, score, pct, pawns, sans, winChance, clamp } from './brain.js';

const $ = id => document.getElementById(id), R = Math.random, KEY = 'chess-ai0-match';
const MSF = new Engine(); // Stockfish for the sides: its own moves, and the check on the famous players' choices
const EV = new Engine();  // Stockfish scoring every position, for the bar and the graph
// The other engines get one each per colour, made when first needed, so two of a kind keep their own game and personality.
const OWN = { w: {}, b: {} }, eng = (s, c) => s.eng === 'stockfish' ? MSF : (OWN[c][s.eng] ||= new Engine(s.eng));
const stopSides = () => { MSF.stop(); for (const c of 'wb') for (const E of Object.values(OWN[c])) E.stop(); };
const GMS = Object.keys(PLAYERS).filter(id => STY[id]);
const BUDGET = { slow: 4000, normal: 1800, fast: 800 }; // roughly how long a move takes, in milliseconds
const COL = { w: 'White', b: 'Black' }, other = c => c === 'w' ? 'b' : 'w';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const initials = n => { const w = n.split(' '); return (w[0][0] + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };

// ---------- who can play ----------
// The menus' values: you, p:<player>, sf:<strength> or pa:<strength> (9999 is full strength), rd:<personality> (Rodent at
// full strength; none for its own), lz (Lozza, always full strength) or m:<rating>.
// kind 'uci' is an engine searching for its best move: eng says which.
const SF_AT = [9999, 2800, 2400, 2000, 1600], PA_AT = [9999, 2500, 2000, 1500, 1000], MAIA_AT = [2200, 1800, 1500, 1100];
const RD_AS = ['', 'Tal', 'Alekhine', 'Morphy', 'Fischer', 'Kasparov', 'Anand', 'Karpov', 'Petrosian'], persona = id => PERSONAS.find(x => x.id === id);
const strength = (k, x) => playsAt(k, x) === 9999 ? 'full strength' : 'strength ' + playsAt(k, x);
function side(v) {
  const [k, x] = String(v).split(':');
  if (k === 'p' && STY[x] && PLAYERS[x]) {
    const p = PLAYERS[x], gr = GROUPS.find(g => g.id === p.group);
    return { v, kind: 'gm', id: x, elo: p.elo, name: p.name, short: STY[x].label, tone: 'g-' + p.group, mono: initials(p.name), sub: `${gr.one} · plays at ${p.elo}` };
  }
  if (k === 'lz') return { v, kind: 'uci', eng: 'lozza', elo: 9999, name: 'Lozza 12', short: 'Lozza', tone: 'e-lozza', mono: 'LZ', sub: 'Engine · full strength' };
  if (k === 'sf' && +x > 0) return { v, kind: 'uci', eng: 'stockfish', elo: +x, name: 'Stockfish 19', short: 'Stockfish', tone: 'e-stockfish', mono: 'SF', sub: 'Engine · ' + strength('stockfish', +x) };
  if (k === 'pa' && +x > 0) return { v, kind: 'uci', eng: 'patricia', elo: playsAt('patricia', +x), name: 'Patricia 5.1', short: 'Patricia', tone: 'e-patricia', mono: 'PA', sub: 'Engine · ' + strength('patricia', +x) };
  if (k === 'rd' && (!x || persona(x))) {
    const p = persona(x);
    return { v, kind: 'uci', eng: 'rodent', elo: 9999, persona: p?.id, name: p ? `Rodent IV as ${p.name}` : 'Rodent IV', short: p ? `Rodent-${p.name}` : 'Rodent', tone: 'e-rodent', mono: 'RD', sub: p ? `Engine · ${p.name} personality` : 'Engine · full strength' };
  }
  if (k === 'm' && +x > 0) return { v, kind: 'maia', elo: +x, name: 'Maia-3', short: 'Maia-3', tone: 'e-maia', mono: 'M3', sub: `Engine · plays like a ${x} player` };
  return { v: 'you', kind: 'you', name: 'You', short: 'You', tone: 'you', mono: 'You', sub: 'Your moves, on this board' };
}
function options() {
  const o = (v, t) => `<option value="${v}">${t}</option>`;
  return `<optgroup label="People">${o('you', 'You, on this board')}</optgroup>`
    + GROUPS.map(gr => `<optgroup label="${gr.name}">` + GMS.filter(id => PLAYERS[id].group === gr.id).sort((a, b) => PLAYERS[b].elo - PLAYERS[a].elo)
      .map(id => o('p:' + id, `${PLAYERS[id].name} (${PLAYERS[id].elo})`)).join('') + '</optgroup>').join('')
    + `<optgroup label="Engines">${SF_AT.map(e => o('sf:' + e, `Stockfish 19, ${strength('stockfish', e)}`)).join('')}${PA_AT.map(e => o('pa:' + e, `Patricia 5.1, ${strength('patricia', e)}`)).join('')}`
    + `${o('lz', 'Lozza 12, full strength')}${MAIA_AT.map(e => o('m:' + e, `Maia-3, plays like ${e}`)).join('')}</optgroup>`
    + `<optgroup label="Rodent IV, full strength">${RD_AS.map(x => o('rd:' + x, x ? `Rodent IV as ${x}` : 'Rodent IV, its own self')).join('')}</optgroup>`;
}

// ---------- the game ----------
let S = { w: side('p:tal'), b: side('p:petrosian') }, speed = 'normal', flip = false;
let g, fens, hist, recs, evals, vg, phase = 'ready', over = null, winner, view = null, lost, msg = '';
let token = 0, evGen = 0, evBusy = false, shown = false, resume = false, copy = async () => false, analyse = () => {};
// A side's name in sentences; with its colour when both sides have the same name.
const tag = c => S.w.short === S.b.short ? `${S[c].short} (${COL[c]})` : S[c].short;
const ucis = (k = hist.length) => hist.slice(0, k).map(m => m.lan);
const at = () => view ?? hist.length; // the half-move shown: the latest, unless you are looking back
const label = k => { const p = k - 1; return `${(p >> 1) + 1}${p % 2 ? '…' : '.'}${hist[p].san}`; };
const sc = v => Math.abs(v) >= 10000 ? 'mate' : pawns(v); // a score in pawns, or mate once it is on the board

function fresh() {
  token++; evGen++; stopSides(); EV.stop();
  g = new Chess(); fens = [g.fen()]; hist = []; recs = []; evals = []; vg = null;
  over = null; winner = undefined; view = null; lost = { w: 0, b: 0 }; msg = '';
  board.reset();
}
const board = makeBoard($('mBoard'), {
  state: () => view === null ? { g, flip, last: hist.at(-1) || null } : { g: vg ||= new Chess(fens[view]), flip, last: hist[view - 1] || null },
  canMove: () => shown && phase === 'run' && !over && view === null && S[g.turn()].kind === 'you',
  onMove: m => apply(m),
});

// Start, Pause, Resume, or a rematch with the colours swapped.
function go() {
  if (phase === 'run') return pause();
  if (phase === 'over') { [S.w, S.b] = [S.b, S.w]; fresh(); phase = 'ready'; }
  if (phase === 'ready') { MSF.newGame().catch(() => {}); for (const c of 'wb') if (S[c].kind === 'uci' && S[c].eng !== 'stockfish') eng(S[c], c).newGame().catch(() => {}); }
  phase = 'run'; msg = ''; view = null; vg = null; board.draw(); save(); step(); evalNext();
}
function pause(why = '') { phase = 'pause'; msg = why; token++; stopSides(); render(); save(); }

async function step() {
  render();
  if (phase !== 'run' || over) return;
  const c = g.turn(), s = S[c];
  if (s.kind === 'you') return; // the board takes your move
  if (s.kind !== 'uci' && !maia.ready) return; // goes on when Maia-3 is ready
  const my = ++token, t0 = performance.now();
  let r;
  try { r = await decide(s, c); } catch (e) { if (my === token) { console.error(e); pause(`${tag(c)} couldn't move (${e.message}). Press Resume to try again.`); } return; }
  if (my !== token) return;
  await sleep(Math.max(0, r.wait - (performance.now() - t0)));
  if (my !== token) return;
  if (r.resign) return finish(`${tag(c)} resigned. ${tag(other(c))} wins.`, other(c));
  apply(r.m, r.rec);
}

// How a side picks its move, as in Play: an engine searches; Maia-3 plays a human move for its rating; a famous player
// plays their book move or Maia-3 tilted by their style, checked by Stockfish from 1600 up.
async function decide(s, c) {
  const ms = g.moves({ verbose: true }), legal = ms.map(m => m.lan), moves = ucis(), ply = hist.length, fen = g.fen(), budget = BUDGET[speed];
  if (s.kind === 'uci') {
    const r = await eng(s, c).search({ moves, elo: s.elo, ms: budget * (.7 + R() * .5), multipv: 3, persona: s.persona });
    const m = ms.find(x => x.lan === r.best) || ms[0], ranked = [...r.lines].sort((a, b) => score(b) - score(a)), top = ranked.slice(0, 3), mine = ranked.find(l => l.pv[0] === m.lan);
    if (mine && !top.includes(mine)) top.push(mine);
    const best = !ranked.length || (!!mine && score(ranked[0]) - score(mine) < 30);
    const t = `${tag(c)} played ${m.san}` + (r.depth < 64 ? ` after searching to depth ${r.depth}.` : '.') + (best || playsAt(s.eng, s.elo) === 9999 ? '' : ' At this strength it sometimes passes over its best move on purpose.');
    return { m, wait: 350, resign: gives(c, ranked.length ? score(ranked[0]) : null), rec: { t, h: linesHtml(top.map(l => ({ l, san: sans(fen, l.pv) })), m.san) } };
  }
  const id = s.kind === 'gm' ? s.id : null, opp = S[other(c)].kind === 'you' ? null : S[other(c)].short;
  const out = await ask(fens.slice(-8), legal, s.elo);
  if (id) await getBook(id);
  const book = id && fromBook(id, s.elo, ply, fen, legal), st = id && !book ? styled(id, fen, hist.at(-1)?.lan || '', legal, out.probs) : null;
  let p = st ? st.p : out.probs, chk = null;
  if (book) { p = legal.map(() => 0); for (const [j, n] of book.l) p[j] = n / book.n; }
  if (st && strictness(s.elo)[0] > 0) {
    try { chk = await check({ sf: MSF, moves, legal, p, pb: st.pb, x: st.x, elo: s.elo, sharp: sharpness(id), ms: clamp(budget * .85, 650, 3500) }); } catch {}
    if (chk) p = chk.p;
  }
  const [T, cut] = warmth(s.elo, ply), i = book ? choose(p, 1) : choose(p, T, cut), m = ms[i];
  // Quick on book moves and obvious ones, slower when several moves look good.
  const top = Math.max(...p), H = -p.reduce((a, x) => a + (x > 1e-9 ? x * Math.log(x) : 0), 0);
  const wait = budget * (book ? .35 : ply < 8 ? .5 : clamp(.45 + H / 2.2, .45, 1.4)) * (top > .93 ? .5 : 1) * (.8 + R() * .4);
  const seen = weighed({ id, ms, legal, p, i, st, book, chk, elo: s.elo, opp });
  const t = id ? explain(seen, tag(c)) : `${tag(c)} played ${m.san}. It expects ${pct(seen.mine.p)} of ${seen.elo} players to choose that here.`;
  return { m, wait, resign: gives(c, chk?.best, out.wdl[2] + out.wdl[1] / 2), rec: { t, h: rowsHtml(seen), b: !!book } };
}
// Resigns after three hopeless turns in a row past move 20, as people do: 7 pawns down by Stockfish's score
// (the scoring engine's, else its own), or with no score, Maia-3 giving it under a 5% chance.
function gives(c, own, win) {
  const v = evals[hist.length], mine = v !== undefined ? v * (c === 'w' ? 1 : -1) : own ?? null;
  lost[c] = (mine !== null ? mine <= -700 : win !== undefined && win < .05) ? lost[c] + 1 : 0;
  return lost[c] >= 3 && hist.length > 40;
}
// Long, level games end in a draw by agreement, as between people: from move 50, after 16 half-moves within 0.3 pawns.
function agreed() {
  if (S.w.kind === 'you' || S.b.kind === 'you' || hist.length < 100) return false;
  for (let k = hist.length - 16; k <= hist.length; k++) if (evals[k] === undefined || Math.abs(evals[k]) >= 30) return false;
  return true;
}
function apply(m, rec) {
  const c = g.turn();
  let mv; try { mv = g.move(m); } catch { return; }
  hist.push(mv); fens.push(g.fen()); recs.push(rec || { t: `${tag(c)} played ${mv.san}.`, h: '' });
  if (view === null) board.moved(mv);
  evalNext();
  const end = g.isCheckmate() ? [`Checkmate. ${tag(c)} wins.`, c] : g.isStalemate() ? ['Stalemate. A draw.'] : g.isInsufficientMaterial() ? ['Not enough pieces left to win. A draw.']
    : g.isThreefoldRepetition() ? ['Same position three times. A draw.'] : g.isDraw() ? ['Fifty moves without progress. A draw.'] : agreed() ? ['They agreed a draw.']
    : hist.length >= 600 ? ['Three hundred moves each: called a draw.'] : null;
  if (end) return finish(...end);
  save(); step();
}
function finish(text, win) { token++; stopSides(); phase = 'over'; over = text; winner = win; render(); save(); }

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
    st.textContent = over ? (winner ? (winner === c ? 'Won' : 'Lost') : 'Draw') : turn && phase === 'run' ? (s.kind === 'you' ? 'Your move' : 'Thinking') : turn && phase === 'pause' ? 'Paused' : '';
    el.classList.toggle('thinks', turn && phase === 'run' && s.kind !== 'you');
  }
  $('mGo').textContent = { ready: 'Start', run: 'Pause', pause: 'Resume', over: 'Rematch' }[phase];
  for (const id of ['mW', 'mB', 'mSwap']) $(id).disabled = phase === 'run' || phase === 'pause';
  $('mW').value = S.w.v; $('mB').value = S.b.v;
  $('mStudy').disabled = $('mPgn').disabled = !hist.length; $('mLive').hidden = view === null;
  $('mStatus').textContent = msg || status();
  opening(); commentary(); moves(); drawEval();
}
function status() {
  if (over) return over;
  const c = g.turn(), s = S[c];
  if (phase === 'ready') return S.w.kind === 'you' && S.b.kind === 'you' ? 'Two people, one board: press Start, then White moves first.' : 'Pick the two sides, then press Start.';
  if (phase === 'pause') return 'Paused. Press Resume to carry on.';
  if (s.kind === 'you') return `${tag(c)} to move: play it on the board.`;
  if (s.kind !== 'uci' && !maia.ready) return maia.failed ? "Maia-3 couldn't load. Reload the page to try again." : 'Loading Maia-3…';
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
  const s = { w: S.w.v, b: S.b.v, speed, flip, moves: ucis(), recs, evals: evals.map(v => v ?? null), over, winner: winner || null, phase: phase === 'run' ? 'pause' : phase };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}
function restore() {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!d) return;
  S = { w: side(d.w), b: side(d.b) }; speed = BUDGET[d.speed] ? d.speed : 'normal'; flip = !!d.flip;
  try {
    for (const u of d.moves || []) { hist.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); fens.push(g.fen()); }
    recs = (d.recs || []).slice(0, hist.length); evals = (d.evals || []).slice(0, fens.length).map(v => v ?? undefined);
    over = d.over || null; winner = d.winner || undefined;
    phase = over ? 'over' : hist.length ? 'pause' : 'ready';
  } catch { fresh(); phase = 'ready'; }
}
const nameIn = s => s.kind === 'gm' ? `${s.name} style (Chess Ai0, ${s.elo})` : s.kind === 'uci' ? (playsAt(s.eng, s.elo) === 9999 ? s.name : `${s.name} (strength ${s.elo})`) : s.kind === 'maia' ? `Maia-3 (${s.elo})` : 'You';

// ---------- the controls ----------
export function initMatch(o) {
  copy = o.copy; analyse = o.analyse;
  $('mW').innerHTML = $('mB').innerHTML = options();
  $('mSpeed').innerHTML = [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']].map(([v, t]) => `<label><input type="radio" name="mspeed" value="${v}" id="mspeed-${v}"><span>${t}</span></label>`).join('');
  fresh(); restore();
  $('mspeed-' + speed).checked = true;
  const newPair = () => { if (phase === 'over') { fresh(); phase = 'ready'; board.draw(); } render(); save(); };
  $('match').addEventListener('change', ({ target: t }) => {
    if (t.name === 'mspeed') { speed = t.value; save(); }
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
