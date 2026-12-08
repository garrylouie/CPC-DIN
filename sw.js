// Offline app shell. Change CACHE on every release; the app reloads itself when a new version takes over.
const CACHE = "cpc-din-v0.2.74";
const TILES = "cpc-din-tiles-1", TILE_HOST = "server.arcgisonline.com";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./css/app.css", "./js/app.js", "./js/config.js", "./js/schema.js", "./js/util.js", "./js/ui.js", "./js/db.js", "./js/auth.js", "./js/sync.js", "./js/rules.js", "./js/forms.js", "./js/imp.js", "./js/list.js", "./js/views.js", "./js/incentive.js", "./js/fields.js", "./js/fieldsui.js", "./js/laytime.js", "./js/laytimeui.js", "./js/crafts.js", "./js/prodcharts.js", "./js/eur.js", "./js/fuel.js", "./js/users.js", "./js/access.js", "./js/dash.js", "./js/exec.js", "./js/planning.js", "./js/mpdash.js", "./js/tf.js", "./js/geo.js", "./js/reports.js", "./lib/jspdf.umd.min.js", "./lib/jspdf.plugin.autotable.min.js", "./fonts/inter-latin.woff2", "./lib/exceljs.min.js", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => fetch(new Request(u, { cache: "no-store" })).then((r) => (r.ok ? c.put(u, r) : 0)).catch(() => 0)))).then(() => self.skipWaiting())); });   // one missing file must not keep an old version in charge
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === "GET" && u.hostname === TILE_HOST) return e.respondWith(caches.open(TILES).then((c) => c.match(e.request.url).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) c.put(e.request.url, r.clone()); return r; }))));   // map imagery: kept once seen, so the map works offline
  if (e.request.method !== "GET" || u.origin !== location.origin) return;       // Supabase calls always go to the network
  e.respondWith(fetch(e.request, { cache: "no-store" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match("./index.html"))));
});
