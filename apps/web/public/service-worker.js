const CACHE_NAME = 'hashtag-static-v21';
const APP_SHELL = [
  '/',
  '/index.html',
  '/catalog.html',
  '/product.html',
  '/checkout.html',
  '/account.html',
  '/repair.html',
  '/support.html',
  '/signin.html',
  '/reset-password.html',
  '/signup.html',
  '/admin.html',
  '/technician.html',
  '/technician-signin.html',
  '/technician-signup.html',
  '/manifest.webmanifest',
  '/hashtag-icon-192.png',
  '/hashtag-icon-512.png',
  '/hashtag-icon.svg'
];

self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    let builtAssets=[];
    try {
      const response=await fetch('/precache-manifest.json',{cache:'no-store'});
      if(response.ok){const manifest=await response.json();if(Array.isArray(manifest.assets))builtAssets=manifest.assets;}
    } catch {}
    await cache.addAll([...new Set([...APP_SHELL,...builtAssets])]);
  })());
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/rest/') || url.pathname.startsWith('/storage/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match('/index.html'))));
    return;
  }

  event.respondWith(caches.match(request).then(cached => {
    const update = fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => cached);
    return cached || update;
  }));
});
