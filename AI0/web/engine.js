// Runs the Maia-3 5M network (human move prediction) in a worker.
// In:  {id, fens:[oldest..current] (max 8), legal:[uci], elo, code}
// Out: {id, probs:[per legal move], wdl:[loss,draw,win], net} for the side to move
// code: a famous player's code for the player network (players.onnx, made by player training: Maia-3 retrained on the
// players' games, with each player's code in place of a rating). Then the move probabilities come from it (net: true),
// loaded the first time it is needed; the [loss, draw, win] always come from Maia-3. Without the file, Maia-3 alone.
import * as ort from './ort.js';

let session, index, players = null;   // players: the player network's session, or false when there is none

async function bytes(url, size, done) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const rd = r.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done: end, value } = await rd.read();
    if (end) break;
    parts.push(value); n += value.length;
    done(Math.min(n, size));
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const SIZE = { 'ort.wasm': 14848852, 'maia3-5m.onnx': 12248887 };

async function load() {
  const got = {}, total = SIZE['ort.wasm'] + SIZE['maia3-5m.onnx'];
  const note = f => n => {
    got[f] = n;
    postMessage({ progress: Object.values(got).reduce((a, b) => a + b, 0) / total });
  };
  const [wasm, model, moves] = await Promise.all([
    bytes('./ort.wasm', SIZE['ort.wasm'], note('ort.wasm')),
    bytes('./maia3-5m.onnx', SIZE['maia3-5m.onnx'], note('maia3-5m.onnx')),
    fetch('./moves.json').then(r => r.json()),
  ]);
  index = new Map(moves.map((m, i) => [m, i]));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm.buffer;
  session = await ort.InferenceSession.create(model);
  postMessage({ ready: true });
}

async function playerNet() {
  if (players === null) {
    try {
      const r = await fetch('./players.onnx');
      players = r.ok ? await ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer())) : false;
    } catch { players = false; }
  }
  return players;
}

const CH = 'PNBRQKpnbrqk';

// One board as 64 squares x 12 piece types, always seen from the side to move.
function tokens(fen) {
  const [place, turn] = fen.split(' '), t = new Float32Array(768);
  place.split('/').forEach((row, r) => {
    let f = 0;
    for (const c of row) {
      if (c > '0' && c < '9') { f += +c; continue; }
      let ch = CH.indexOf(c), rank = 7 - r;
      if (turn === 'b') { ch = (ch + 6) % 12; rank = 7 - rank; }
      t[(rank * 8 + f) * 12 + ch] = 1;
      f++;
    }
  });
  return t;
}

const mirror = u => u[0] + (9 - u[1]) + u[2] + (9 - u[3]) + u.slice(4);

function softmax(a) {
  const m = Math.max(...a), e = a.map(x => Math.exp(x - m)), s = e.reduce((x, y) => x + y, 0);
  return e.map(x => x / s);
}

async function predict({ id, fens, legal, elo, code }) {
  const boards = fens.slice(-8).map(tokens);
  while (boards.length < 8) boards.unshift(boards[0]);
  const x = new Float32Array(6144);
  for (let s = 0; s < 64; s++)
    for (let h = 0; h < 8; h++)
      x.set(boards[h].subarray(s * 12, s * 12 + 12), s * 96 + h * 12);
  const e = () => new ort.Tensor('int64', BigInt64Array.of(BigInt(Math.round(elo))), [1]), t = () => new ort.Tensor('float32', x, [1, 64, 96]);
  const out = await session.run({ tokens: t(), self_elo: e(), oppo_elo: e() });
  const net = !!(code && await playerNet());
  const l = net ? (await players.run({ tokens: t(), self_code: new ort.Tensor('float32', Float32Array.from(code), [1, 128]), self_elo: e(), oppo_elo: e() })).logits_move.data
    : out.logits_move.data;
  const black = fens.at(-1).split(' ')[1] === 'b';
  postMessage({
    id,
    probs: softmax(legal.map(u => l[index.get(black ? mirror(u) : u)])),
    wdl: softmax([...out.logits_value.data]),
    net,
  });
}

let queue = load().catch(e => postMessage({ error: String(e && e.message || e) }));
onmessage = e => {
  queue = queue.then(() => predict(e.data)).catch(x => postMessage({ id: e.data.id, error: String(x) }));
};
