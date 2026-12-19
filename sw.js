/* THE SERVICE WORKER — every file the app needs is cached on install, so the installed app opens offline.
   Bump VERSION when any shell file changes; the old cache is deleted on activate. */

const VERSION = 'ylf-iphone-v34';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/tokens.css',
  './styles/app.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './src/app.js',
  './src/data/csv.js',
  './src/data/markers.js',
  './src/data/table.js',
  './src/data/rules.js',
  './src/data/sort.js',
  './src/data/language.js',
  './src/data/import.js',
  './src/data/store.js',
  './src/data/settings.js',
  './src/audio/speak.js',
  './src/audio/player.js',
  './src/audio/record.js',
  './src/audio/screen.js',
  './styles/fonts/roboto-latin-400.woff2',
  './styles/fonts/roboto-latin-500.woff2',
  './styles/fonts/roboto-latin-ext-400.woff2',
  './styles/fonts/roboto-latin-ext-500.woff2',
  './src/ui/dom.js',
  './src/ui/icons.js',
  './src/ui/reader.js',
  './src/ui/columns-view.js',
  './src/ui/settings-view.js',
  './src/version.js',
  './src/ui/dictionaries-view.js',
  './src/ui/menu.js',
  './src/ui/drawer.js',
  './src/ui/menu-forms.js',
  './src/ui/card-dialogs.js',
  './src/ui/quiz.js',
  './src/ui/quiz-setup.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // The page shell goes to the network first so one reload picks up a new version; the cache
  // still answers when the phone is offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(req, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
