// Offline gebruik. Muziek en video's komen hier nooit langs: die blijven als lokale blob in de pagina.
const CACHE = 'vakantiefilm-v11';
const FILES = ['./', './index.html', './style.css', './manifest.webmanifest', './icon.svg', './js/main.js', './js/beats.js', './js/clips.js', './js/plan.js', './js/render.js', './js/opslag.js', './js/invoer.js', './js/lettertype.js', './js/postvak.js', './icon-192.png', './icon-512.png', './fonts/pacifico.woff2', './fonts/shrikhand.woff2', './fonts/mountains-of-christmas.woff2', './fonts/amatic-sc.woff2', './fonts/yellowtail.woff2', './fonts/bebas-neue.woff2', './fonts/lilita-one.woff2', './fonts/playfair-display.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('vakantiefilm-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Deelmenu van Android: de gedeelde bestanden gaan naar het postvak op dit apparaat (zie js/postvak.js), nooit naar het netwerk.
function inPostvak(files) {
  return new Promise((ok, nee) => {
    const r = indexedDB.open('vakantiefilm-postvak', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('bestanden', { autoIncrement: true });
    r.onerror = () => nee(r.error);
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('bestanden', 'readwrite');
      for (const f of files) tx.objectStore('bestanden').add(f);
      tx.oncomplete = () => { db.close(); ok(); };
      tx.onabort = tx.onerror = () => { db.close(); nee(tx.error); };
    };
  });
}
async function ontvang(req) {
  let uitslag = 'ja';
  try {
    const files = (await req.formData()).getAll('beelden').filter((f) => f instanceof File && f.size);
    if (files.length) await inPostvak(files); else uitslag = 'leeg';
  } catch { uitslag = 'fout'; }
  return Response.redirect(new URL('./?gedeeld=' + uitslag, self.registration.scope).href, 303);
}

self.addEventListener('fetch', (e) => {
  if (e.request.method === 'POST' && e.request.url === new URL('./deel', self.registration.scope).href) { e.respondWith(ontvang(e.request)); return; }
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); return res; })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
