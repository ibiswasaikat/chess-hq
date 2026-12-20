// Player training, on the home page: the game base (every famous player's real games) and the training that turns them
// into styles. Both run in the backend (backend/server.py) on your Mac; this panel shows them and starts them. Opened
// any other way (the website, the Mac app) the panel just says how to start it.
import { PLAYERS } from './players.js';

const $ = id => document.getElementById(id);
const api = (path, post) => fetch('./api/' + path, post ? { method: 'POST', headers: { 'X-Chess-Ai0': '1' } } : { cache: 'no-store' })
  .then(r => r.json().then(d => r.ok ? d : Promise.reject(new Error(d.error || r.statusText))));
let on = false, live = null, timer = 0, trainedAt = null;
const nf = new Intl.NumberFormat('en'), pc = v => (v * 100).toFixed(1) + '%';
function ago(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes ago` : s < 129600 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`;
}
// The share of held-out positions where a bot's first choice was the move the player really played.
const trained = r => r.held[r.by_phase ? 'by phase' : 'style'].top;

function render(st) {
  const gb = st.gamebase, rep = st.training, job = st.job, busy = job?.state === 'running';
  $('tOn').hidden = false; $('tOff').hidden = true;
  $('tGames').textContent = nf.format(gb.total);
  $('tFresh').textContent = ago(gb.refreshed);
  $('tTrained').textContent = rep ? ago(rep.trained) : 'not yet';
  const rows = rep ? Object.values(rep.players) : [];
  const avg = f => rows.reduce((a, r) => a + f(r), 0) / rows.length;
  $('tLike').textContent = rows.length ? `${pc(avg(trained))} vs ${pc(avg(r => r.held.maia.top))}` : '–';
  $('tRefresh').disabled = $('tTrain').disabled = busy;
  $('tTrain').disabled ||= !gb.total;
  $('tStop').hidden = !busy;
  // The job: running, or how the last one ended.
  $('tProg').hidden = !job;
  if (job) {
    const what = job.kind === 'refresh' ? 'Refreshing the game base' : 'Training the players';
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
    const prev = r?.previous?.held, was = prev ? (prev[r.by_phase ? 'by phase' : 'style'] || prev.style)?.top : null;
    const like = r ? `${pc(r.held.maia.top)} → <b>${pc(trained(r))}</b>` + (was != null ? ` <small>(${trained(r) >= was ? '+' : ''}${((trained(r) - was) * 100).toFixed(1)} since last time)</small>` : '') : '–';
    return `<tr><th scope="row">${name}</th><td>${nf.format(g.games)}<small>${g.lichess ? ` · ${nf.format(g.lichess)} from Lichess` : ''}</small></td>`
      + `<td>${fresh > 0 ? '+' + nf.format(fresh) : '–'}</td><td>${like}</td><td>${r ? (r.by_phase ? 'Yes' : 'No') : '–'}</td></tr>`;
  }).join('');
}

async function poll() {
  clearTimeout(timer);
  if (!on || live === false) return;
  try {
    const st = await api('status');
    live = true; render(st);
    timer = setTimeout(poll, st.job?.state === 'running' ? 1000 : 15000);
  } catch {
    if (live === null) { live = false; $('tOff').hidden = false; $('tOn').hidden = true; } // not served by the backend
    else timer = setTimeout(poll, 5000); // the server went away for a moment
  }
}
async function act(path) {
  if (path !== 'stop') $('tRefresh').disabled = $('tTrain').disabled = true;   // until the server's answer arrives
  try { await api(path, true); } catch (e) { $('tProg').hidden = false; $('tStage').textContent = e.message; }
  poll();
}

export function initTraining() {
  $('tRefresh').onclick = () => act('refresh');
  $('tTrain').onclick = () => act('train');
  $('tStop').onclick = () => act('stop');
  $('tReload').onclick = () => location.reload();
}
// Polls while the home page is shown.
export function showTraining(show) {
  on = show;
  if (on) poll(); else clearTimeout(timer);
}
