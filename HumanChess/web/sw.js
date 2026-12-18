// Keeps the whole game on the device after the first visit, so it opens with no connection.
// Change VERSION whenever any file changes, or people keep the old one.
const VERSION = 'human-chess-1';
const FILES = [
  "./",
  "book-alekhine.json",
  "book-capablanca.json",
  "book-fischer.json",
  "book-karpov.json",
  "book-kasparov.json",
  "book-magnus.json",
  "book-morphy.json",
  "book-nakamura.json",
  "book-petrosian.json",
  "book-polgar.json",
  "book-tal.json",
  "book-vishy.json",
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
  "index.html",
  "maia3-5m.onnx",
  "manifest.webmanifest",
  "moves.json",
  "ort.js",
  "ort.wasm",
  "pieces.css",
  "style.js",
  "styles.json"
];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('human-chess-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
