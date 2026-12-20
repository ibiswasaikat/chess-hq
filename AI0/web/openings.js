// Opening names by position, from the Lichess opening list (CC0), built into openings.json by tools/openings. Keyed
// like the opening books, so a game that reaches a named position by another move order still gets its name.
import { key } from './style.js';

let table = null, loading = null;
export const loadOpenings = () => loading ||= fetch(new URL('./openings.json', import.meta.url).href)
  .then(r => r.json()).catch(() => ({})).then(t => { table = t; });
// The last named position in fens (oldest first, the start at 0) up to index upto: { eco, name, at }, or null
// before any named position, or while the names are still loading.
export function openingOf(fens, upto = fens.length - 1) {
  if (!table) return null;
  for (let k = Math.min(upto, fens.length - 1); k > 0; k--) {
    const v = table[key(fens[k])];
    if (v) return { eco: v.slice(0, 3), name: v.slice(4), at: k };
  }
  return null;
}
