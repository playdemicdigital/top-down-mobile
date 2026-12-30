// Offline cache for the installed app. Bump VERSION whenever any file changes.
const VERSION = 'cinder-gulch-0.3.0';
const MODELS = ['crate', 'barrel', 'keg', 'truck', 'cactus', 'rock', 'lamp', 'sandbags', 'tent', 'tower', 'shack', 'depot', 'minecart', 'deadtree',
  'cache', 'strongbox', 'relic', 'medkit', 'ammo', 'revolver', 'smg', 'shotgun', 'rifle', 'longrifle', 'launcher'];
const RIGS = ['warden', 'jackal', 'bruiser', 'sharpshooter', 'foreman', 'miner'];
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/game.css',
  ...['main', 'config', 'missions', 'save', 'audio', 'controls', 'textures', 'level', 'fx', 'units', 'game', 'ui', 'icons', 'models'].map((m) => `js/${m}.js`),
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js',
  ...MODELS.flatMap((m) => [`assets/models/${m}.mesh.json`, `assets/models/${m}.color.jpg`]),
  ...RIGS.flatMap((m) => [`assets/models/${m}.rig.json`, `assets/models/${m}.color.jpg`]),
  'assets/models/manifest.json', 'assets/audio/manifest.json', 'assets/art/title.jpg',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first, then network; anything fetched later (fonts, sound files) is kept for next time.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((res) => {
      if (res.ok || res.type === 'opaque') {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(event.request, copy));
      }
      return res;
    })),
  );
});
