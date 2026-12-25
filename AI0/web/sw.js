// Keeps the whole game on the device after the first visit, so it opens with no connection.
// Change VERSION whenever any file changes, or people keep the old one.
const VERSION = 'chess-ai0-18';
const FILES = [
  "./",
  "analysis.js",
  "board.js",
  "book-alekhine.json",
  "book-arjun.json",
  "book-aronian.json",
  "book-capablanca.json",
  "book-caruana.json",
  "book-ding.json",
  "book-firouzja.json",
  "book-fischer.json",
  "book-gukesh.json",
  "book-hou.json",
  "book-karpov.json",
  "book-kasparov.json",
  "book-kramnik.json",
  "book-magnus.json",
  "book-morphy.json",
  "book-nakamura.json",
  "book-nepo.json",
  "book-petrosian.json",
  "book-polgar.json",
  "book-pragg.json",
  "book-sindarov.json",
  "book-tal.json",
  "book-vidit.json",
  "book-vishy.json",
  "brain.js",
  "chess.js",
  "engine.js",
  "fonts.css",
  "fonts/gabarito-latin-400-normal.woff2",
  "fonts/gabarito-latin-500-normal.woff2",
  "fonts/gabarito-latin-700-normal.woff2",
  "fonts/gabarito-latin-ext-400-normal.woff2",
  "fonts/gabarito-latin-ext-500-normal.woff2",
  "fonts/gabarito-latin-ext-700-normal.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/logo-matte.svg",
  "index.html",
  "match.js",
  "openings.js",
  "openings.json",
  "maia3-5m.onnx",
  "manifest.webmanifest",
  "moves.json",
  "ort.js",
  "ort.wasm",
  "pieces.css",
  "players.js",
  "sf.js",
  "stockfish/stockfish-19-lite-single.js",
  "stockfish/stockfish-19-lite-single.wasm",
  "lozza/lozza12_1024.js",
  "lozza/LICENCE",
  "patricia/patricia.js",
  "patricia/patricia.wasm",
  "patricia/LICENSE",
  "rodent/rodent.js",
  "rodent/rodent.wasm",
  "rodent/LICENSE",
  "style.js",
  "tournament.js",
  "training.js",
  "styles.json",
  "attributes.json"
];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => (k.startsWith('human-chess-') || k.startsWith('chess-ai0-')) && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// The styles, opening books and player network come from the network first, so newly trained ones (from the player
// training server, or a new version of the site) are used at once; the saved copies are for offline. The training
// server's /api/ is never cached.
const FRESH = /\/(styles\.json|book-[a-z]+\.json|players\.onnx)$/;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  if (FRESH.test(url.pathname)) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
