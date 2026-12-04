const CACHE = 'muhasaba-v30';
const ASSETS = [
 "./",
 "./index.html",
 "./main.css",
 "./main.js",
 "./podcast.css",
 "./podcast.js",
 "./manifest.json",
 "./icon-192.png",
 "./icon-512.png",
 "./assets/2L3TNOC4.woff2",
 "./assets/2YKNWPCD.jpg",
 "./assets/35A2NI7H.jpg",
 "./assets/3H6SIXQI.ttf",
 "./assets/6HBTCF3E.woff2",
 "./assets/7UAGB34N.woff2",
 "./assets/DCUCO6EG.woff2",
 "./assets/DFKPVNSE.jpg",
 "./assets/DJGW6NP6.jpg",
 "./assets/E34RMFMI.woff2",
 "./assets/EDUFJISK.woff2",
 "./assets/ESVYJHOG.woff2",
 "./assets/GIXADSHZ.jpg",
 "./assets/GWBPHQBQ.woff2",
 "./assets/H457AKQJ.jpg",
 "./assets/HLYQVCQ2.jpg",
 "./assets/IMRJKNAJ.ttf",
 "./assets/KZYIEKM3.woff2",
 "./assets/LFN3QLXR.ttf",
 "./assets/M3VD2EYK.jpg",
 "./assets/NGUTT33D.ttf",
 "./assets/OJPRGVXI.csv",
 "./assets/PQNVRRKH.otf",
 "./assets/QIME4BJD.csv",
 "./assets/RK4X2PXO.woff2",
 "./assets/RXRRERMN.jpg",
 "./assets/T26S3NT4.jpg",
 "./assets/V4AKSKLO.ttf",
 "./assets/VITOD5VG.jpg",
 "./assets/VNCHIEFK.jpg",
 "./assets/W4XG7LYD.jpg",
 "./assets/WM77GZQE.ttf",
 "./assets/WN2BIM7R.jpg",
 "./assets/ZCPUNR5S.jpg",
 "./assets/ZITNQAWX.woff2",
 "./assets/ZVJ77CIG.jpg",
];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'mh-podcast-v1').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET') return;
    const p = new URL(e.request.url).pathname;
    if (p.endsWith('/update.html') || p.endsWith('/sw.js')) { e.respondWith(fetch(e.request)); return; }
    if (p.includes('/podcast/')) return; // مقاطع البودكاست: يديرها التطبيق (تحميل اختياري) وليس الـ SW
    const core = e.request.mode === 'navigate' || p.endsWith('/') || p.endsWith('/index.html') || p.endsWith('/main.js') || p.endsWith('/main.css');
    if (core) {
        e.respondWith(
            fetch(e.request).then((res) => {
                if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
                return res;
            }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
        );
        return;
    }
    e.respondWith(
        caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
            return res;
        }).catch(() => caches.match('./index.html')))
    );
});
