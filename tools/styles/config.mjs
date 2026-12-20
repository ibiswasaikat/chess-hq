// Writes build.json for fit.py combine: the players in players.tsv order, their labels, full names (from the app's
// players.js) and the app's trait names (from style.js). Usage: node config.mjs [data folder]
import { args, read, write, log, dataDir } from './jsrt.mjs';
import { PLAYERS } from '../../HumanChess/web/players.js';
import { TRAITS } from '../../HumanChess/web/style.js';
// This folder, from the module's own file:// address (jsc has no URL class).
const here = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '').replace(/[^/]*$/, ''));
const dir = dataDir(args[0]), order = [], labels = {}, names = {};
for (const line of read(here + 'players.tsv').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [key, , , label] = line.split('\t');
  if (!PLAYERS[key]) throw new Error(`${key} is in players.tsv but not in players.js`);
  order.push(key); labels[key] = label; names[key] = PLAYERS[key].name;
}
write(dir + 'build.json', JSON.stringify({ order, labels, names, traits: TRAITS }));
log(`${order.length} players`);
