/* 시험 정리 노트 — 서비스 워커 (버전별 캐시 + 자동 갱신)
   version.json 은 항상 네트워크에서 새로 받고, 앱 껍데기는 캐시 우선. */
const VERSION = '1.0.1';
const CACHE = 'exam-prep-widget-v' + VERSION;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './version.json',
  './js/store.js',
  './js/parser.js',
  './js/pdf-extract.js',
  './js/sync.js',
  './js/print.js',
  './js/update.js',
  './js/app.js',
  './vendor/pdfjs/pdf.min.js',
  './vendor/pdfjs/pdf.worker.min.js',
  './vendor/lib/html2canvas.min.js',
  './vendor/lib/jspdf.umd.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.indexOf('exam-prep-widget-') === 0 && k !== CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith('/version.json')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() =>
        caches.match('./version.json').then(
          (hit) =>
            hit ||
            new Response(JSON.stringify({ app: 'exam-prep-widget', version: VERSION, offline: true }), {
              headers: { 'Content-Type': 'application/json' }
            })
        )
      )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});
