// A board you tap or drag on: pieces that slide, a promotion picker, and arrows. Play, Match and Analysis each have one.
// state() gives { g: a Chess game, flip, last: the last move or null }; canMove() says whether the side to move
// may move now; onMove({ from, to, promotion }) plays it.
export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const FILES = 'abcdefgh', SVG = 'http://www.w3.org/2000/svg';

export function makeBoard(el, { state, canMove, onMove }) {
  let sel = null, drag = null, arrows = [];
  const sqs = [], pcs = new Map(); // square -> piece element
  const st = () => state(), g = () => st().g;
  const xy = s => { const f = FILES.indexOf(s[0]), r = s[1] - 1; return st().flip ? [7 - f, r] : [f, 7 - r]; };
  const at = (x, y) => st().flip ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
  for (let i = 0; i < 64; i++) {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'sq' + ((i % 8 + (i >> 3)) % 2 ? ' d' : ''); el.append(b); sqs.push(b);
    b.addEventListener('click', e => { if (e.detail === 0) tap(b.dataset.s); }); // keyboard
  }
  const promo = document.createElement('div'); promo.className = 'promo'; promo.hidden = true;
  const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('class', 'arrows'); svg.setAttribute('viewBox', '0 0 8 8'); svg.setAttribute('aria-hidden', 'true');
  el.append(promo, svg);

  function squares() {
    const G = g(), last = st().last, dests = sel ? G.moves({ square: sel, verbose: true }) : [];
    const chk = G.inCheck() && G.board().flat().find(p => p && p.type === 'k' && p.color === G.turn())?.square;
    sqs.forEach((b, i) => {
      const x = i % 8, y = i >> 3, s = at(x, y), p = G.get(s), c = b.classList, d = dests.find(m => m.to === s);
      b.dataset.s = s; b.setAttribute('aria-label', s + (p ? `, ${p.color === 'w' ? 'white' : 'black'} ${NAMES[p.type]}` : ''));
      b.innerHTML = (x === 0 ? `<i class="r">${s[1]}</i>` : '') + (y === 7 ? `<i class="f">${s[0]}</i>` : '');
      c.toggle('last', !!last && (s === last.from || s === last.to)); c.toggle('sel', s === sel);
      c.toggle('to', !!d); c.toggle('x', !!d && !!(p || d.isEnPassant())); c.toggle('chk', s === chk);
    });
  }
  const put = (e, s) => { const [x, y] = xy(s); e.style.transform = `translate(${x * 100}%,${y * 100}%)`; };
  function pieces(mv) {
    // After one move, the elements are kept so they slide. Only if the board shows the position before it, though: if the
    // moving piece (or the castling rook) isn't where the move starts, the board was showing something else, so it is
    // drawn afresh from the game instead.
    const rook = mv && (mv.isKingsideCastle() ? 'h' : mv.isQueensideCastle() ? 'a' : null), on = (s, c) => pcs.get(s)?.classList.contains(c);
    if (mv && on(mv.from, mv.color + mv.piece) && (!rook || on(rook + mv.from[1], mv.color + 'r'))) {
      const cap = mv.isEnPassant() ? mv.to[0] + mv.from[1] : mv.to;
      if (mv.captured) { pcs.get(cap)?.remove(); pcs.delete(cap); }
      const go = (a, b) => { const e = pcs.get(a); pcs.delete(a); pcs.set(b, e); put(e, b); return e; };
      const e = go(mv.from, mv.to);
      if (mv.promotion) e.className = `pc ${mv.color}${mv.promotion}`;
      const r = mv.from[1];
      if (mv.isKingsideCastle()) go('h' + r, 'f' + r);
      if (mv.isQueensideCastle()) go('a' + r, 'd' + r);
      return;
    }
    pcs.forEach(e => e?.remove()); pcs.clear();
    for (const p of g().board().flat()) if (p) {
      const e = document.createElement('div'); e.className = `pc ${p.color}${p.type}`; put(e, p.square); el.insertBefore(e, promo); pcs.set(p.square, e);
    }
  }
  // Arrows: [{ from, to, color, width (in squares), opacity }]
  function drawArrows() {
    svg.innerHTML = arrows.map(({ from, to, color = '#0d0e10', width = .16, opacity = .8 }) => {
      const [x1, y1] = xy(from).map(v => v + .5), [x2, y2] = xy(to).map(v => v + .5);
      const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L, nx = -uy, ny = ux;
      const sw = width / 2, hw = width + .14, hl = .38, sx = x1 + ux * .18, sy = y1 + uy * .18, ex = x2 - ux * .08, ey = y2 - uy * .08, bx = ex - ux * hl, by = ey - uy * hl;
      const pts = [[sx + nx * sw, sy + ny * sw], [bx + nx * sw, by + ny * sw], [bx + nx * hw, by + ny * hw], [ex, ey], [bx - nx * hw, by - ny * hw], [bx - nx * sw, by - ny * sw], [sx - nx * sw, sy - ny * sw]];
      return `<polygon points="${pts.map(p => p.map(v => v.toFixed(3)).join(',')).join(' ')}" fill="${color}" opacity="${opacity}"/>`;
    }).join('');
  }

  function tap(s) {
    if (!canMove() || !promo.hidden) return;
    const p = g().get(s);
    if (sel && sel !== s && tryMove(sel, s)) return;
    sel = p && p.color === g().turn() && sel !== s ? s : null; squares();
  }
  function tryMove(a, b) {
    const ms = g().moves({ square: a, verbose: true }).filter(m => m.to === b), c = g().turn();
    if (!ms.length) return false;
    if (ms[0].promotion) {
      promo.innerHTML = '<div>' + [...'qrbn'].map(t => `<button type="button" data-p="${t}" aria-label="Promote to ${NAMES[t]}"><span class="pc ${c}${t}"></span></button>`).join('') + '</div>';
      promo.hidden = false;
      for (const btn of promo.querySelectorAll('button')) btn.onclick = () => { promo.hidden = true; sel = null; onMove({ from: a, to: b, promotion: btn.dataset.p }); };
      promo.querySelector('button').focus({ preventScroll: true });
    } else { sel = null; onMove({ from: a, to: b }); }
    return true;
  }
  const hit = e => { const r = el.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8); return x < 0 || y < 0 || x > 7 || y > 7 ? null : at(x, y); };
  el.addEventListener('pointerdown', e => {
    if (!promo.hidden) { if (e.target === promo) { promo.hidden = true; pieces(); } return; }
    if (e.button || !canMove()) return;
    const s = hit(e), p = s && g().get(s);
    if (p && p.color === g().turn()) {
      drag = { s, el: pcs.get(s), x: e.clientX, y: e.clientY, was: sel === s, on: false };
      sel = s; squares();
      try { el.setPointerCapture(e.pointerId); } catch {}
    } else if (s) tap(s);
  });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.on = true; drag.el.classList.add('drag');
    const r = el.getBoundingClientRect(), q = r.width / 8;
    drag.el.style.transform = `translate(${e.clientX - r.left - q / 2}px,${e.clientY - r.top - q * (e.pointerType === 'touch' ? .95 : .5)}px) scale(${e.pointerType === 'touch' ? 1.35 : 1.1})`;
  });
  const drop = e => {
    if (!drag) return;
    const d = drag; drag = null; d.el.classList.remove('drag');
    if (!d.on) { if (d.was) { sel = null; squares(); } return; }
    const s = e.type === 'pointerup' && hit(e);
    if (canMove() && s && s !== d.s && tryMove(d.s, s)) { if (!promo.hidden) put(d.el, s); return; }
    put(d.el, pcs.get(d.s) === d.el ? d.s : s || d.s);
  };
  el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);

  return {
    draw() { pieces(); squares(); drawArrows(); },     // everything, from scratch
    moved(mv) { pieces(mv); squares(); },              // after one move, sliding the piece
    squares,
    arrows(list) { arrows = list || []; drawArrows(); },
    reset() { sel = null; promo.hidden = true; },      // drop the selection and any open promotion picker
  };
}
