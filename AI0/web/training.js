// Player training, on the home page: the game base (every famous player's real games) and the training that turns them
// into styles. Both run in the backend (backend/server.py) on your Mac; this panel shows them and starts them. The Mac
// app built by build-mac.sh runs the backend itself. Opened any other way (the website, a downloaded Mac app) the
// panel just says how to start it.
import { PLAYERS } from './players.js';

const $ = id => document.getElementById(id);
const api = (path, post) => fetch('./api/' + path, post ? { method: 'POST', headers: { 'X-Chess-Ai0': '1' } } : { cache: 'no-store' })
  .then(r => r.json().then(d => r.ok ? d : Promise.reject(Object.assign(new Error(d.error || r.statusText), { why: d.error }))));
let on = false, live = null, timer = 0, trainedAt = null;
const nf = new Intl.NumberFormat('en'), pc = v => (v * 100).toFixed(1) + '%';
function ago(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes ago` : s < 129600 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`;
}
// The style the bots play when Authentic (with each adjustment that was kept), measured on positions held out of training:
// how often its first choice was the player's move (top), and the typical chance it gives that move (from the log likelihood).
const pick = r => r.held.final || r.held[r.by_phase ? 'by phase' : 'style'], chance = h => Math.exp(h.ll);
// What else the style takes into account, where that predicted their real moves better.
const kept = r => [r.net && 'own network', r.by_phase && 'phase', r.clock && 'clock', r.situation && 'situation', r.recent && (r.era ? `best years ${r.era[0]}–${r.era[1]}` : 'recent games')].filter(Boolean);
const both = (r, f, prev) => {
  const was = prev ? f(prev.final || prev[r.by_phase ? 'by phase' : 'style'] || prev.style) : null, now = f(pick(r));
  return `${pc(f(r.held.maia))} → <b>${pc(now)}</b>` + (was != null ? ` <small>(${now >= was ? '+' : ''}${((now - was) * 100).toFixed(1)} since last time)</small>` : '');
};

function render(st) {
  const gb = st.gamebase, rep = st.training, job = st.job, busy = job?.state === 'running';
  $('tOn').hidden = false; $('tOff').hidden = true;
  $('tGames').textContent = nf.format(gb.total);
  $('tFresh').textContent = ago(gb.refreshed);
  $('tTrained').textContent = rep ? ago(rep.trained) : 'not yet';
  const rows = rep ? Object.values(rep.players) : [];
  const avg = f => rows.reduce((a, r) => a + f(r), 0) / rows.length;
  $('tLike').textContent = rows.length ? `${pc(avg(r => chance(r.held.maia)))} → ${pc(avg(r => chance(pick(r))))}` : '–';
  $('tRefresh').disabled = $('tTrain').disabled = $('tNet').disabled = busy;
  $('tTrain').disabled ||= !gb.total; $('tNet').disabled ||= !gb.total;
  // The player network (on Macs with Apple silicon, which can retrain it).
  const net = st.network;
  $('tNet').hidden = !net?.gpu; $('tNetBox').hidden = !net?.made;
  if (net?.made) $('tNetAt').textContent = net.trained ? ago(net.trained.includes('T') ? net.trained : net.trained + 'T12:00:00') : 'yes';
  $('tStop').hidden = !busy;
  // The job: running, or how the last one ended.
  $('tProg').hidden = !job;
  if (job) {
    const what = job.kind === 'refresh' ? 'Refreshing the game base' : job.kind === 'network' ? 'Making the player network' : 'Training the players';
    $('tBar').style.width = (job.total ? Math.min(100, 100 * job.done / job.total) : 3) + '%';
    $('tStage').textContent = busy ? `${what}: ${job.stage}${job.total ? ` (${job.done} of ${job.total})` : ''}`
      : job.state === 'done' ? (job.kind === 'refresh' ? `Refreshed: ${nf.format(Object.values(job.result?.new || {}).reduce((a, b) => a + b, 0))} new games.` + (job.result?.failed?.length ? ` Couldn't read ${job.result.failed.join(', ')} this time: refresh again later to fetch ${job.result.failed.length > 1 ? 'them' : 'it'}.` : '') : 'Trained.')
      : job.state === 'stopped' ? `${what} stopped.` : `${what} failed: ${job.error}`;
    $('tLog').textContent = busy ? job.lines.at(-1) || '' : '';
    $('tProg').classList.toggle('bad', job.state === 'failed');
  }
  // Newly trained styles only reach the bots after a reload, as the page reads them once.
  if (trainedAt === null) trainedAt = rep?.trained || '';
  $('tReload').hidden = !rep || rep.trained === trainedAt;
  $('tRows').innerHTML = Object.entries(gb.players).sort((a, b) => b[1].games - a[1].games).map(([k, g]) => {
    const r = rep?.players[k], name = PLAYERS[k]?.name || k, fresh = r ? g.games - (r.base_games || 0) : 0;
    // Measured on the same footing only: after the years a player is learned from change, last time's numbers don't compare.
    const prev = String(r?.previous?.era ?? '') === String(r?.era ?? '') ? r?.previous?.held : null;
    return `<tr><th scope="row">${name}</th><td>${nf.format(g.games)}<small>${g.lichess ? ` · ${nf.format(g.lichess)} from Lichess` : ''}</small></td>`
      + `<td>${fresh > 0 ? '+' + nf.format(fresh) : '–'}</td><td>${r ? both(r, h => h.top, prev) : '–'}</td><td>${r ? both(r, chance, prev) : '–'}</td>`
      + `<td>${r ? kept(r).join(' · ') || 'one style' : '–'}</td></tr>`;
  }).join('');
}

async function poll() {
  clearTimeout(timer);
  if (!on || live === false) return;
  try {
    const st = await api('status');
    live = true; render(st);
    timer = setTimeout(poll, st.job?.state === 'running' ? 1000 : 15000);
  } catch (e) {
    if (live === null) { // not served by the backend; the Mac app says why
      live = false; $('tOff').hidden = false; $('tOn').hidden = true;
      if (e.why) { $('tWhy').textContent = e.why; $('tWhy').hidden = false; }
    }
    else timer = setTimeout(poll, 5000); // the server went away for a moment
  }
}
async function act(path) {
  if (path !== 'stop') $('tRefresh').disabled = $('tTrain').disabled = $('tNet').disabled = true;   // until the server's answer arrives
  try { await api(path, true); } catch (e) { $('tProg').hidden = false; $('tStage').textContent = e.message; }
  poll();
}

export function initTraining() {
  $('tRefresh').onclick = () => act('refresh');
  $('tTrain').onclick = () => act('train');
  // Two hours of work: the first click asks, a second within a few seconds starts it.
  let armed = 0;
  $('tNet').onclick = () => {
    if (Date.now() - armed < 6000) { armed = 0; $('tNet').textContent = 'Retrain network'; act('network'); return; }
    armed = Date.now(); $('tNet').textContent = 'Click again: about two hours';
    setTimeout(() => { if (armed && Date.now() - armed >= 6000) $('tNet').textContent = 'Retrain network'; }, 6100);
  };
  $('tStop').onclick = () => act('stop');
  $('tReload').onclick = () => location.reload();
}
// Polls while the home page is shown.
export function showTraining(show) {
  on = show;
  if (on) poll(); else clearTimeout(timer);
}
