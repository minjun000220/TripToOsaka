/* 오프라인·빠른 실행용 서비스 워커
 * - 사이트 파일(html/css/js): 인터넷 먼저, 안 되면 저장본
 * - 지명 사전(vendor/)·CDN 라이브러리: 저장본 먼저 (한 번 받으면 다시 안 받음)
 * - 로그인·공유 데이터, 지도 타일, 번역·AI 요청(/api)은 저장하지 않음
 */
const VERSION = 'trip-v2';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/icons.js', 'js/config.js', 'js/ko-labels.js', 'js/geocode.js', 'js/files-local.js', 'js/cloud.js', 'js/ai.js', 'js/translate.js', 'js/app.js',
  'icons/icon-192.png', 'icons/favicon.png',
];
const CDN = ['unpkg.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return cache.match('index.html');
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return; // AI 요청은 저장하지 않음
    if (url.pathname.includes('/vendor/')) e.respondWith(cacheFirst(req));
    else e.respondWith(networkFirst(req));
    return;
  }
  // 버전이 고정된 CDN 라이브러리만 저장 (tesseract 언어 자료 포함)
  if (CDN.includes(url.hostname)) e.respondWith(cacheFirst(req));
});
