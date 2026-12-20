// Analysis: any position and any line, looked at by the engine you pick: Stockfish 19, Patricia, Rodent IV (in a personality if
// you like) or Lozza 12 for the best moves, Maia-3 for
// the moves people play at a rating, or a famous player's style (checked by Stockfish) for what they would play.
import { Chess } from './chess.js';
import { makeBoard } from './board.js';
import { Engine, UCI, PERSONAS } from './sf.js';
import { PLAYERS, GROUPS } from './players.js';
import { maia, ask, STY, styled, traitsOf, sharpness, getBook, bookAt, inGames, check, score, pct, pawns, sans, winChance } from './brain.js';

const $ = id => document.getElementById(id), START = new Chess().fen(), KEY = 'chess-ai0-analysis';
const AN = Object.fromEntries(Object.keys(UCI).map(k => [k, new Engine(k)])); // its own, apart from the ones in Play and Match
const MONO = { stockfish: 'SF', patricia: 'PA', rodent: 'RD', lozza: 'LZ', maia: 'M3' }, stopAll = () => { for (const E of Object.values(AN)) E.stop(); };
const GMS = Object.keys(PLAYERS).filter(id => STY[id]), TONE = Object.fromEntries(GROUPS.map(g => [g.id, g.c]));
const both = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0];
let root, cur, cg, byId, nid = 0, flip = false, shown = false, token = 0, lines = [], copy = async () => false;
let opt = { eng: 'stockfish', lines: 3, elo: 1500, who: 'magnus', check: true, pers: '' };

// ---------- the moves, as a tree: the main line is always each position's first branch ----------
function node(parent, uci, san, fen) {
  const n = { id: ++nid, parent, uci, san, fen, kids: [], d: parent ? parent.d + 1 : 0 };
  byId.set(n.id, n); return n;
}
function reset(fen = START) { byId = new Map(); root = cur = node(null, null, null, fen); cg = new Chess(fen); }
const path = (n = cur) => { const out = []; for (; n.parent; n = n.parent) out.unshift(n); return out; };
const ucis = () => path().map(n => n.uci);
const from = () => root.fen === START ? null : root.fen; // for Stockfish: null means the usual start
// Half-moves played before a position, counting from the start of the game.
const plyOf = n => { const f = root.fen.split(' '); return (Math.max(1, +f[5] || 1) - 1) * 2 + (f[1] === 'b' ? 1 : 0) + n.d; };
// A move from position at: the branch already there, or a new one at the end.
function add(m, at = cur) {
  const c = new Chess(at.fen);
  let mv; try { mv = c.move(typeof m === 'string' ? { from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] } : m); } catch { return null; }
  let k = at.kids.find(k => k.uci === mv.lan);
  if (!k) { k = node(at, mv.lan, mv.san, c.fen()); at.kids.push(k); }
  return { k, mv };
}
function goTo(n, mv) {
  token++; stopAll(); cur = n; cg = new Chess(n.fen);
  if (mv) board.moved(mv); else board.draw();
  board.arrows([]); moves(); save();
  if (shown) think();
}
const play = m => { const r = add(m); if (r) goTo(r.k, r.mv); };
function walk(list) { // several moves at once, as from a Stockfish line
  if (list.length === 1) return play(list[0]);
  let n = cur;
  for (const u of list) { const r = add(u, n); if (!r) break; n = r.k; }
  goTo(n);
}
const first = () => cur !== root && goTo(root);
const prev = () => cur.parent && goTo(cur.parent);
function next() { const k = cur.kids[0]; if (k) goTo(k, new Chess(cur.fen).move({ from: k.uci.slice(0, 2), to: k.uci.slice(2, 4), promotion: k.uci[4] })); }
function end() { let n = cur; while (n.kids[0]) n = n.kids[0]; if (n !== cur) goTo(n); }

// ---------- the board ----------
const board = makeBoard($('aBoard'), {
  state: () => ({ g: cg, flip, last: cur.uci ? { from: cur.uci.slice(0, 2), to: cur.uci.slice(2, 4) } : null }),
  canMove: () => shown && !cg.isGameOver(), onMove: play,
});
function bar(white) { // White's share of the bar, 0 to 1
  $('aFill').style.height = (Math.min(1, Math.max(0, white)) * 100).toFixed(1) + '%';
  $('aBar').classList.toggle('flip', flip);
}

// ---------- the move list ----------
function moves() {
  const out = [];
  const line = (n, num) => {
    for (; n; n = n.kids[0]) {
      const p = plyOf(n) - 1, no = (p >> 1) + 1;
      if (p % 2 === 0) out.push(`<b>${no}.</b>`); else if (num) out.push(`<b>${no}…</b>`);
      out.push(`<button type="button" class="tm${n === cur ? ' on' : ''}" data-id="${n.id}" aria-current="${n === cur}">${n.san}</button>`);
      num = false;
      const sib = n.parent.kids;
      if (sib[0] === n && sib.length > 1) { for (const v of sib.slice(1)) { out.push('<span class="var">('); line(v, true); out.push(')</span>'); } num = true; }
    }
  };
  if (root.kids[0]) line(root.kids[0], true);
  const box = $('aMoves');
  box.innerHTML = out.join('') || '<span class="note">Make a move on the board, load your game, or paste one.</span>';
  const on = box.querySelector('.tm.on');
  if (on && (on.offsetTop < box.scrollTop || on.offsetTop > box.scrollTop + box.clientHeight - 28)) box.scrollTop = on.offsetTop - box.clientHeight / 2;
  $('aFirst').disabled = $('aPrev').disabled = cur === root; $('aNext').disabled = $('aLast').disabled = !cur.kids[0];
  const p = plyOf(cur) - 1;
  $('aWhere').textContent = cur === root ? (root.fen === START ? 'Starting position' : 'Set-up position') : `After ${(p >> 1) + 1}${p % 2 ? '…' : '.'}${cur.san}`;
}
// A line of SAN moves starting at half-move ply, with move numbers.
const numbered = (list, ply) => list.map((m, k) => { const p = ply + k, no = (p >> 1) + 1; return [p % 2 === 0 ? `<b>${no}.</b>` : k === 0 ? `<b>${no}…</b>` : '', m]; });

// ---------- the engines ----------
const status = t => { $('aStatus').innerHTML = t; };
const out = h => { $('aOut').innerHTML = h; };
const scoreText = t => { $('aScore').textContent = t ? ' · ' + t : ''; };
function head() {
  const e = opt.eng, id = opt.who, p = PLAYERS[id];
  $('aAv').className = 'av ' + (e === 'player' ? 'g-' + p.group : 'eng');
  $('aAv').textContent = MONO[e] || p.name.split(' ').map((w, i, a) => i === 0 || i === a.length - 1 ? w[0] : '').join('').toUpperCase();
  const as = e === 'rodent' && PERSONAS.find(x => x.id === opt.pers);
  $('aName').textContent = UCI[e] ? UCI[e].name + (as ? ' as ' + as.name : '') : e === 'maia' ? `Maia-3 at ${opt.elo}` : `${p.name}, at ${p.elo}`;
  $('aopt-lines').hidden = !UCI[e];
  for (const k of ['maia', 'player', 'rodent']) $('aopt-' + k).hidden = k !== e;
}
function think() {
  const my = ++token;
  stopAll(); board.arrows([]); head(); scoreText('');
  if (cg.isGameOver()) return over();
  if (UCI[opt.eng]) engine(my, AN[opt.eng]); else human(my);
}
function over() {
  const mate = cg.isCheckmate(), win = cg.turn() === 'w' ? 'Black' : 'White';
  status(mate ? `Checkmate. ${win} wins.` : 'The game is over: a draw.'); out('');
  bar(mate ? (win === 'White' ? 1 : 0) : .5); scoreText(mate ? (win === 'White' ? '1-0' : '0-1') : '½-½');
}
function engine(my, E) {
  const fen = cg.fen(), sgn = cg.turn() === 'w' ? 1 : -1, ply = plyOf(cur);
  status(`Starting ${E.name.split(' ')[0]}…`); out('');
  let latest, raf = 0;
  E.analyse({ fen: from(), moves: ucis(), multipv: opt.lines, persona: E.kind === 'rodent' ? opt.pers : '' }, u => {
    latest = u;
    raf ||= requestAnimationFrame(() => {
      raf = 0; if (my !== token) return;
      const ls = latest.lines.slice(0, opt.lines), s = score(ls[0]) * sgn;
      lines = ls; bar(winChance(s)); scoreText(pawns(s));
      status(`${latest.depth < 64 ? 'Depth ' + latest.depth : 'Mate found'} · ${Math.round(latest.nps / 1000)}k positions a second · + is good for White`);
      out(ls.map((l, i) => `<div class="al"><em>${pawns(score(l) * sgn)}</em><div class="pv">`
        + numbered(sans(fen, l.pv, 12), ply).map(([n, m], k) => `${n}<button type="button" data-line="${i}" data-k="${k}">${m}</button>`).join(' ') + '</div></div>').join(''));
      board.arrows(ls.slice(0, 3).map((l, i) => ({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), opacity: [.85, .5, .32][i], width: i ? .12 : .17 })));
    });
  }).catch(() => {});
}
// Maia-3 at a rating, or a famous player: Maia-3 at their rating tilted by their style, then Stockfish's check.
async function human(my) {
  const id = opt.eng === 'player' ? opt.who : null, p = id && PLAYERS[id], elo = p ? p.elo : opt.elo;
  if (!maia.ready) { status(maia.failed ? "Maia-3 couldn't load. Reload the page to try again." : 'Loading Maia-3…'); out(''); return; }
  const ms = cg.moves({ verbose: true }), legal = ms.map(m => m.lan), sgn = cg.turn() === 'w' ? 1 : -1, fen = cg.fen();
  let r; try { r = await ask([root.fen, ...path().map(n => n.fen)].slice(-8), legal, elo, id); } catch { return; }
  if (id) await getBook(id);
  if (my !== token) return;
  const white = sgn > 0 ? r.wdl[2] + r.wdl[1] / 2 : r.wdl[0] + r.wdl[1] / 2, wdl = sgn > 0 ? [r.wdl[2], r.wdl[1], r.wdl[0]] : r.wdl;
  bar(white); scoreText(`${Math.round(white * 100)}% for White`);
  const wdlRow = `<div class="wdl" role="img" aria-label="White wins ${pct(wdl[0])}, draw ${pct(wdl[1])}, Black wins ${pct(wdl[2])}">${wdl.map(v => `<i style="flex:${v}"></i>`).join('')}</div>`
    + `<p class="note">White wins ${pct(wdl[0])} · draw ${pct(wdl[1])} · Black wins ${pct(wdl[2])}, as players at ${elo} would finish it</p>`;
  const color = id ? TONE[p.group] : '#f472b6';
  const show = (q, ev) => {
    const order = [...q.keys()].sort((a, b) => q[b] - q[a]).slice(0, 7), top = q[order[0]];
    board.arrows(order.slice(0, 3).filter(i => q[i] > .04).map(i => ({ from: legal[i].slice(0, 2), to: legal[i].slice(2, 4), color, opacity: .25 + .6 * q[i] / top, width: .08 + .09 * q[i] / top })));
    return order.map(i => `<button type="button" class="mv pick${ev ? ' e' : ''}" data-u="${legal[i]}"><div>${ms[i].san}</div><span><i style="width:${Math.max(1, q[i] * 100)}%"></i></span><em>${pct(q[i])}</em>`
      + (ev ? `<small>${ev.has(legal[i]) ? pawns(ev.get(legal[i]) * sgn) : ''}</small>` : '') + '</button>').join('');
  };
  if (!id) { status(`How often players rated ${elo} choose each move`); out(show(r.probs) + wdlRow); return; }
  // Authentic, in classical chess, in this situation (Maia-3's expected score for the side to move).
  const st = styled(id, fen, cur.uci || '', legal, r.probs, { fid: 'life', fast: false, wdl: r.wdl, net: r.net }), short = STY[id].label;
  // As in Play: in a position from their games they mostly play what they played there (more often the more games),
  // up to the depth of theory someone of their rating knows.
  const book = plyOf(cur) < Math.min(40, 4 + (elo - 600) / 60) && bookAt(id, fen, legal), q = book ? book.n / (book.n + 1.5) : 0;
  const mix = p => !book ? p : p.map((v, i) => (1 - q) * v + q * (book.l.find(([j]) => j === i)?.[1] || 0) / book.n);
  const times = n => Number.isInteger(n) && Number.isInteger(book.n) ? n + '×' : pct(n / book.n);
  const bookRow = book ? `<p class="book">In their games from here${Number.isInteger(book.n) ? '' : ', recent ones counting more'}: ${book.l.sort((a, b) => b[1] - a[1]).map(([i, n]) => `<button type="button" data-u="${legal[i]}">${ms[i].san}</button> ${times(n)}`).join(' · ')}</p>` : '';
  const why = p => {
    const i = p.indexOf(Math.max(...p)), m = st.p[i] / st.pb[i], says = traitsOf(id, st, i).map(s => s.replace(/\byour\b/g, "the opponent's")), b = book && book.l.find(([j]) => j === i);
    if (b && b[1] / book.n >= .5) return `<p class="why">Top choice <b>${ms[i].san}</b>: ${short} played it in ${inGames(b[1], book.n)} from this position.</p>`;
    return `<p class="why">Top choice <b>${ms[i].san}</b>.` + (m >= 1.25 ? ` ${short}'s style makes it ${m < 10 ? m.toFixed(1) : Math.round(m)}× as likely as for a typical grandmaster${says.length ? `: it ${both(says)}` : ''}.` : '') + '</p>';
  };
  status(`What ${short} would play here` + (opt.check ? ' · Stockfish is checking…' : ''));
  out(bookRow + show(mix(st.p)) + why(mix(st.p)) + wdlRow);
  if (!opt.check) return;
  let chk = null;
  try { chk = await check({ sf: AN.stockfish, fen: from(), moves: ucis(), legal, p: st.p, pb: st.pb, x: st.x, elo, sharp: sharpness(id), ms: 1500 }); } catch {}
  if (my !== token || !chk) { if (my === token) status(`What ${short} would play here`); return; }
  const s = chk.best * sgn;
  bar(winChance(s)); scoreText(pawns(s));
  status(`What ${short} would play here, after Stockfish's check${chk.depth < 64 ? ` (depth ${chk.depth})` : ''} · scores: + is good for White`);
  out(bookRow + show(mix(chk.p), chk.ev) + why(mix(chk.p)) + wdlRow);
}

// ---------- loading, saving, copying ----------
function pgn() {
  const head = ['[Event "Analysis"]', '[Site "Chess AI0"]'], parts = [];
  if (root.fen !== START) head.push('[SetUp "1"]', `[FEN "${root.fen}"]`);
  const line = (n, num) => {
    for (; n; n = n.kids[0]) {
      const p = plyOf(n) - 1, no = (p >> 1) + 1;
      if (p % 2 === 0) parts.push(no + '.'); else if (num) parts.push(no + '...');
      parts.push(n.san); num = false;
      const sib = n.parent.kids;
      if (sib[0] === n && sib.length > 1) { for (const v of sib.slice(1)) { parts.push('('); line(v, true); parts.push(')'); } num = true; }
    }
  };
  if (root.kids[0]) line(root.kids[0], true);
  return head.join('\n') + '\n\n' + (parts.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')') + ' *').trim() + '\n';
}
// A game (PGN) or a position (FEN). Returns what went wrong, or '' once it is on the board.
function loadText(t) {
  t = t.trim();
  if (!t) return 'Paste a game (PGN) or a position (FEN) first.';
  if (/^[1-8pnbrqk]+(\/[1-8pnbrqk]+){7}\s+[wb]\b/i.test(t)) {
    try { new Chess(t); } catch (x) { return "That position isn't valid. " + x.message; }
    reset(t); goTo(root); return '';
  }
  const c = new Chess();
  try { c.loadPgn(t); } catch (x) { return "Couldn't read that game. Check the moves are legal and written like 1. e4 e5 2. Nf3."; }
  const h = c.history({ verbose: true }), hd = c.getHeaders(), fen = Object.entries(hd).find(([k]) => k.toLowerCase() === 'fen')?.[1];
  if (!h.length && !fen) return 'No moves found in that text.';
  reset(fen || START);
  let n = root;
  for (const m of h) { const r = add(m.lan, n); if (!r) break; n = r.k; }
  goTo(n); return '';
}
// A game from Play or Match: all its moves, showing the position after the first at of them (all, unless given).
export function loadGame(list, at = list.length) {
  reset();
  let n = root, stop = root;
  for (const [k, u] of list.entries()) { const r = add(u, n); if (!r) break; n = r.k; if (k < at) stop = n; }
  goTo(stop);
}
function save() {
  const enc = n => n.kids.map(k => [k.uci, enc(k)]);
  try { localStorage.setItem(KEY, JSON.stringify({ fen: root.fen, tree: enc(root), at: path().map(n => n.parent.kids.indexOf(n)), opt, flip })); } catch {}
}
function restore() {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (d?.opt) opt = { ...opt, ...d.opt };
  if (!GMS.includes(opt.who)) opt.who = 'magnus';
  if (!UCI[opt.eng] && opt.eng !== 'maia' && opt.eng !== 'player') opt.eng = 'stockfish';
  if (!PERSONAS.some(x => x.id === opt.pers)) opt.pers = '';
  flip = !!d?.flip;
  try {
    reset(d?.fen || START);
    const dec = (n, list) => { for (const [u, kids] of list || []) { const r = add(u, n); if (r) dec(r.k, kids); } };
    dec(root, d?.tree);
    let n = root; for (const i of d?.at || []) n = n.kids[i] || n; cur = n; cg = new Chess(n.fen);
  } catch { reset(); }
}

// ---------- the controls ----------
export function initAnalysis(o) {
  copy = o.copy;
  restore();
  $('aLines').innerHTML = [1, 2, 3, 4, 5].map(v => `<label><input type="radio" name="alines" value="${v}" id="alines-${v}"><span>${v}</span></label>`).join('');
  $('aWho').innerHTML = GROUPS.map(gr => `<optgroup label="${gr.name}">` + GMS.filter(id => PLAYERS[id].group === gr.id).sort((a, b) => PLAYERS[b].elo - PLAYERS[a].elo)
    .map(id => `<option value="${id}">${PLAYERS[id].name} (${PLAYERS[id].elo})</option>`).join('') + '</optgroup>').join('');
  const sync = () => {
    $('aeng-' + opt.eng).checked = true; $('alines-' + opt.lines).checked = true;
    $('aElo').value = opt.elo; $('aEloOut').textContent = opt.elo; $('aWho').value = opt.who; $('aCheck').checked = opt.check; $('aPers').value = opt.pers;
  };
  sync();
  const change = () => { save(); if (shown) think(); };
  $('study').addEventListener('change', ({ target: t }) => {
    if (t.name === 'aeng') opt.eng = t.value;
    else if (t.name === 'alines') opt.lines = +t.value;
    else if (t.id === 'aWho') opt.who = t.value;
    else if (t.id === 'aCheck') opt.check = t.checked;
    else if (t.id === 'aPers') opt.pers = t.value;
    else if (t.id === 'aElo') opt.elo = +t.value;
    else return;
    change();
  });
  $('aElo').addEventListener('input', () => { $('aEloOut').textContent = $('aElo').value; });
  $('aMoves').addEventListener('click', e => { const b = e.target.closest('.tm'); if (b) goTo(byId.get(+b.dataset.id)); });
  $('aOut').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.line !== undefined) { const l = lines[+b.dataset.line]; if (l) walk(l.pv.slice(0, +b.dataset.k + 1)); }
    else if (b.dataset.u) play(b.dataset.u);
  });
  $('aFirst').onclick = first; $('aPrev').onclick = prev; $('aNext').onclick = next; $('aLast').onclick = end;
  $('aFlip').onclick = () => { flip = !flip; board.draw(); bar(parseFloat($('aFill').style.height || 50) / 100); save(); if (shown) think(); };
  $('aMine').onclick = () => loadGame(o.game());
  $('aClear').onclick = () => { reset(); goTo(root); };
  $('aPaste').onclick = () => { $('pasteT').value = ''; $('pasteE').textContent = ''; $('pasteDlg').showModal(); };
  $('pasteF').addEventListener('submit', e => {
    if (e.submitter?.value !== 'go') return;
    const err = loadText($('pasteT').value);
    if (err) { e.preventDefault(); $('pasteE').textContent = err; }
  });
  const done = (b, t) => { const was = b.textContent; b.textContent = t; setTimeout(() => b.textContent = was, 1600); };
  $('aPgn').onclick = async () => done($('aPgn'), await copy(pgn()) ? 'Copied' : 'Copy blocked');
  $('aFen').onclick = async () => done($('aFen'), await copy(cur.fen) ? 'Copied' : 'Copy blocked');
  document.addEventListener('keydown', e => {
    if (!shown || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const f = { ArrowLeft: prev, ArrowRight: next, ArrowUp: first, Home: first, ArrowDown: end, End: end }[e.key];
    if (f) { e.preventDefault(); f(); } else if (e.key === 'f') $('aFlip').click();
  });
  maia.addEventListener('ready', () => { if (shown && !UCI[opt.eng]) think(); });
  board.draw(); bar(.5); moves(); head();
}
// A line for the home page: where you left off, if anywhere.
export function studySummary() {
  if (!root.kids.length && root.fen === START) return '';
  const w = $('aWhere').textContent;
  return `Where you left off: ${w[0].toLowerCase() + w.slice(1)}.`;
}
// Showing Analysis starts the engine on the current position; hiding it stops it.
export function showAnalysis(on) {
  shown = on;
  if (on) { board.draw(); moves(); think(); } else { token++; stopAll(); }
}
