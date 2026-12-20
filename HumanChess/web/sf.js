// The engines that run in the browser over UCI, each Engine its own worker, started on first use, doing one job at a time.
// Stockfish 19: the lite, single-threaded WebAssembly build from stockfish.js by Nathan Rugg (GPL-3.0), in stockfish/.
// Patricia 5.1: Adam Kulju's engine built to play as aggressively as it can (MIT), in patricia/.
// Rodent IV: Pawel Koziol and Bernhard C. Maerz's engine with personalities (GPL-3.0), in rodent/.
// Lozza 12: Colin Jenkins's JavaScript engine (free to use, see lozza/LICENCE), its network taught by self-play alone.
// Patricia and Rodent are built for the browser from their source by tools/engines.
// limit: the strength range it can play weaker in; above it, or without one, it plays at full strength.
// strength(elo): the options that set it. slow: it only notices stop between search depths, which can take seconds
// (or, built for the browser, not at all), so stopping it ends the worker and the next job starts a new one.
// boot: commands sent once it starts. depth: the deepest it can search, if under 99. Scores are for the side to move.
const byElo = ([lo, hi]) => elo => elo > hi ? { UCI_LimitStrength: false } : { UCI_LimitStrength: true, UCI_Elo: Math.max(lo, Math.round(elo)) };
// Patricia's 20 skill levels and the rating it gives each; level 21 is full strength. (It reads UCI_LimitStrength
// as its Chess960 switch, so that is never sent to it.)
export const LEVELS = [500, 800, 1000, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400, 2500, 2650, 2800, 3000];
const level = elo => LEVELS.reduce((b, x, i) => Math.abs(x - elo) < Math.abs(LEVELS[b] - elo) ? i : b, 0);
export const UCI = {
  stockfish: { js: './stockfish/stockfish-19-lite-single.js', wasm: true, name: 'Stockfish 19', limit: [1320, 3190], strength: byElo([1320, 3190]) },
  patricia: { js: './patricia/patricia.js', name: 'Patricia 5.1', slow: true, limit: [500, 3000], strength: elo => ({ Skill_Level: elo > 3000 ? 21 : level(elo) + 1 }) },
  rodent: { js: './rodent/rodent.js', name: 'Rodent IV', slow: true, limit: [800, 2800], strength: byElo([800, 2800]), boot: ['setoption name UseBook value false'], depth: 63 },
  lozza: { js: './lozza/lozza12_1024.js', name: 'Lozza 12', slow: true },
};
// The rating an engine really plays at for elo, or 9999 for full strength.
export const playsAt = (kind, elo) => { const l = UCI[kind].limit; return !l || elo > l[1] ? 9999 : kind === 'patricia' ? LEVELS[level(elo)] : Math.max(l[0], Math.round(elo)); };
// Rodent's personalities, from its own notes or, where they say nothing, the weights in each file. Each changes how it judges positions, not how strong it is.
export const PERSONAS = [
  ['Alekhine', 'Aggressive and active, likes bishops'], ['Anand', 'A tribute to Viswanathan Anand'], ['Anderssen', 'After the 1800s attacking master'],
  ['Bosboom.txt', 'After Manuel Bosboom, the wild Dutch blitz player', 'Bosboom'], ['Botvinnik', 'Balanced, cares about pawn structure'],
  ['Fischer', 'Attacking, plays on in level positions, values mobility for both sides'], ['Karpov', 'Puts pawn structure first'], ['Kasparov', 'Attack and very active pieces'],
  ['Kortchnoi', 'After Viktor Korchnoi'], ['Larsen', 'Tricky, follows the ideas of Nimzowitsch'], ['Lasker', 'After Emanuel Lasker'],
  ['Marshall', 'A tribute to Frank Marshall'], ['Morphy', 'Values material less than most'], ['Nimzowitsch', 'After Aron Nimzowitsch'],
  ['Petrosian', 'Defence and restraint, likes closed positions and exchange sacrifices'], ['Reti', 'Ignores classical piece placement, keeps a solid pawn structure'],
  ['Rubinstein', 'Classical, leans a little towards defence'], ['Spassky', 'Defensive, likes grabbing space, cares about pawn structure'],
  ['Steinitz', 'Defensive, accepts cramped positions and sacrifices, solid with pawns'], ['Tal', 'Throws everything at the king'],
  ['Tarrasch', 'Mobility and bishops, likes open games'], ['Topalov', 'After Veselin Topalov'],
  ['Amanda', 'Attacks first, then looks for room for its pieces'], ['Ampere', 'An attacker that cares about pawn structure'], ['Cloe', 'Likes closed positions'],
  ['Deborah', 'Defensive, likes bishops'], ['Defender', 'Defends first, values material, grabs little space'], ['Dynamic', 'An attacker that likes bishops and will sometimes sacrifice'],
  ['Grumpy', 'Attack and restraint, plays on in level positions, likes blocked positions'], ['Partisan', 'Attacks, but with quiet openings'],
  ['Pawnsacker', 'Balanced, but gives up pawns more readily'], ['Pedrita', 'Pawns, defence and restraint'], ['Preston', 'A materialistic, moderate attacker'],
  ['Simple', 'Plain piece-square tables, some features switched off'], ['Spitfire', 'Watches closely for attacks on its own king'], ['Strangler', 'Attacks hard, cares little about piece mobility'],
].map(([id, about, name = id]) => ({ id, name, about }));
const where = (fen, moves = []) => (fen ? 'position fen ' + fen : 'position startpos') + (moves.length ? ' moves ' + moves.join(' ') : '');

export class Engine {
  w = null; loading = null; on = null; no = null; chain = Promise.resolve(); gen = 0; ready = false; waking = null; going = false; stuck = 0;
  sent = {}; persona = ''; // the options this worker has been sent, and Rodent's personality in it
  constructor(kind = 'stockfish') { this.kind = kind; this.def = UCI[kind]; this.name = this.def.name; }
  send(c) { this.w.postMessage(c); }
  load() {
    return this.loading ||= new Promise((ok, no) => {
      // Stockfish's wasm address goes after the #, so it is found under any address scheme (the Mac app uses its own).
      const js = new URL(this.def.js, import.meta.url).href;
      const w = this.w = new Worker(this.def.wasm ? js + '#' + encodeURIComponent(js.replace(/\.js$/, '.wasm')) : js);
      w.onmessage = e => { if (typeof e.data === 'string') this.on?.(e.data.trim()); }; // Lozza ends its lines with a space
      w.onerror = e => { const err = new Error(e.message || this.name + ' stopped'); this.loading = null; this.on = null; w.terminate(); this.no?.(err); };
      this.no = no; this.sent = {}; this.persona = '';
      this.on = l => { if (l === 'uciok') { for (const c of this.def.boot || []) this.send(c); this.send('isready'); } else if (l === 'readyok') { this.on = null; ok(); } };
      this.send('uci');
    });
  }
  // Ends the worker; the next job starts a new one.
  kill() { clearTimeout(this.stuck); this.w?.terminate(); this.w = null; this.loading = null; this.on = null; this.going = false; }
  // Jobs run one after another. A job sends its commands and calls done(result) on the line that ends it.
  // Any job still waiting when stop() is called is dropped. persona: the Rodent personality the job needs. One
  // stays in the engine once read and none undoes all of another, so a different one needs a new worker.
  job(start, persona = '') {
    const gen = this.gen;
    const run = () => {
      if (gen !== this.gen) return Promise.reject(new Error('stopped'));
      if (persona !== this.persona && this.persona) this.kill();
      return this.load().then(() => new Promise((ok, no) => {
        if (gen !== this.gen) return no(new Error('stopped')); // stopped while the worker was starting
        this.no = no;
        if (persona !== this.persona) { this.send(`setoption name Personality value ${persona}`); this.persona = persona; this.sent = {}; }
        start(ok, no);
      }));
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }
  // Ends the search in progress early (its job still resolves with what it found, or for a slow one is dropped too)
  // and drops waiting jobs.
  stop() {
    this.gen++;
    if (!this.w || !this.on) return;
    if (!this.def.slow) return this.send('stop');
    if (!this.going) return;
    const no = this.no;
    this.kill();
    no?.(new Error('stopped'));
  }
  go(c) { this.going = true; this.send(c); }
  done() { this.going = false; clearTimeout(this.stuck); this.on = null; }
  // Sends only the options that changed. MultiPV always goes, as Patricia resets it after a search at a skill level.
  set(o) {
    for (const [k, v] of Object.entries(o)) if (k === 'MultiPV' || this.sent[k] !== v) { this.send(`setoption name ${k} value ${v}`); this.sent[k] = v; }
  }
  newGame() {
    return this.job(done => { this.on = l => { if (l === 'readyok') { this.on = null; done(); } }; this.send('ucinewgame'); this.send('isready'); });
  }
  // Keeps the latest line for each rank as the search deepens, skipping scores still being checked.
  // Returns the depth when the top line moves on. Engines put the fields in different orders.
  lines(l, out) {
    const d = /\bdepth (\d+)/.exec(l), s = /\bscore (cp|mate) (-?\d+)/.exec(l), pv = /\bpv (.+)$/.exec(l);
    if (!d || !s || !pv || /\b(lower|upper)bound\b/.test(l)) return 0;
    const k = +(/\bmultipv (\d+)/.exec(l)?.[1] || 1); // Lozza leaves out multipv when it shows one line
    out[k - 1] = { [s[1]]: +s[2], pv: pv[1].trim().split(' '), depth: +d[1] };
    return k === 1 ? +d[1] : 0;
  }
  // One timed search from fen (or the start) after moves, in UCI. elo inside the engine's limit range lowers its
  // strength; above it, or for an engine without one, it is full strength. only: just consider these moves (Stockfish).
  // persona: Rodent's personality. Resolves to { best, depth, lines: [{ cp } or { mate }, pv] }.
  search({ fen, moves = [], elo = 9999, ms = 1000, multipv = 1, only, persona = '' }) {
    return this.job((done, no) => {
      const out = [];
      this.stuck = setTimeout(() => { this.done(); no(new Error(this.name + ' took too long')); }, ms + 20000);
      let depth = 0;
      this.on = l => {
        if (l.startsWith('info ')) depth = this.lines(l, out) || depth;
        else if (l.startsWith('bestmove')) { this.done(); done({ best: l.split(' ')[1], depth, lines: out.filter(Boolean) }); }
      };
      this.set({ ...this.def.strength?.(elo), MultiPV: multipv });
      this.send(where(fen, moves));
      this.go(`go movetime ${Math.max(50, Math.round(ms))}` + (only?.length ? ' searchmoves ' + only.join(' ') : ''));
    }, this.kind === 'rodent' ? persona : '');
  }
  // Live analysis at full strength until stop() or the depth limit, calling back as the lines improve.
  analyse({ fen, moves = [], multipv = 3, depth = 99, persona = '' }, cb) {
    return this.job(done => {
      const out = [];
      let d = 0, nps = 0;
      this.on = l => {
        if (l.startsWith('info ')) {
          d = this.lines(l, out) || d;
          const s = /\bnps (\d+)/.exec(l); if (s) nps = +s[1];
          if (out.length) cb({ depth: d, nps, lines: out.filter(Boolean) });
        } else if (l.startsWith('bestmove')) { this.done(); done({ depth: d, lines: out.filter(Boolean) }); }
      };
      this.set({ ...this.def.strength?.(Infinity), MultiPV: multipv });
      this.send(where(fen, moves));
      this.go(`go depth ${Math.min(depth, this.def.depth || 99)}`);
    }, this.kind === 'rodent' ? persona : '');
  }
}
