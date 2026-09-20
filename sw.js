/* sw.js — AirsurfX hors-ligne.

   Trois politiques, parce que les ressources n'ont pas la même nature :
   - coque de l'app (HTML/CSS/JS/icônes) : réseau d'abord, cache en secours.
     L'app s'ouvre sans réseau, et une mise en production est prise en compte
     dès la visite suivante.
   - tuiles de carte et de relief : cache d'abord, plafonné. Ce qu'on a déjà
     regardé reste consultable sur le spot, sans téléchargement délibéré.
   - synchro, prévision, recherche : jamais de cache. Une donnée périmée y
     serait pire que pas de donnée. */

const BUILD = '__BUILD__';
const SHELL = `airsurfx-shell-${BUILD}`;
const TILES = 'airsurfx-tiles';
const TILE_MAX = 700;

// En développement, les modules ES sont servis tels quels. Au déploiement,
// deploy.sh remplace cette ligne par le bundle unique : l'hébergement mutualisé
// répond 429 quand le navigateur réclame seize fichiers d'un coup.
// Sur UNE ligne : deploy.sh la remplace entière par un sed. Répartie sur
// plusieurs lignes, la substitution n'en prenait que la première et laissait
// derrière elle un reste de tableau — worker illisible, aucune mise en cache.
const APP_SCRIPTS = ['./js/main.js','./js/ui.js','./js/map.js','./js/store.js','./js/sync.js','./js/glide.js','./js/dem.js','./js/geo.js','./js/geomrope.js','./js/wind.js','./js/wings.js','./js/qr.js','./js/bus.js'];

// Volontairement court. Le gestionnaire `fetch` met déjà en cache ce qui passe
// pendant la navigation ; ce préchargement ne sert qu'à garantir la disponibilité
// si l'utilisateur coupe le réseau juste après la première visite. Chaque entrée
// en trop est une requête de plus vers un hébergeur qui limite les rafales.
const SHELL_FILES = [
  './index.html', './css/app.css', './manifest.webmanifest',
  ...APP_SCRIPTS,
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
];

const isTile = url =>
  /elevation-tiles-prod|server\.arcgisonline\.com|tile\.openstreetmap\.org|tile\.opentopomap\.org/
    .test(url.hostname + url.pathname);
const isLive = url =>
  /api\.php$/.test(url.pathname) ||
  /open-meteo\.com|nominatim\.openstreetmap\.org/.test(url.hostname);

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    // On laisse d'abord la page finir de se charger : précharger pendant qu'elle
    // télécharge encore recrée la rafale qu'on cherche à éviter. Puis un fichier
    // à la fois. Une ressource absente ne doit pas faire échouer l'installation.
    await new Promise(r => setTimeout(r, 1500));
    const c = await caches.open(SHELL);
    for (const f of SHELL_FILES) {
      try { await c.add(f); } catch { /* ignoré */ }
      await new Promise(r => setTimeout(r, 120));
    }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys())
      if (k.startsWith('airsurfx-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** garde le cache de tuiles sous un plafond, en évinçant les plus anciennes */
async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isLive(url)) return;                       // laisser passer tel quel

  if (isTile(url)) {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') {
        c.put(req, res.clone());
        trim(TILES, TILE_MAX);
      }
      return res;
    })());
    return;
  }

  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(req);
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const idx = await caches.match('./index.html');
        if (idx) return idx;
      }
      throw err;
    }
  })());
});
