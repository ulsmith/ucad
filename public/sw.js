const CACHE = 'cad-shell-v6';
const SHELL = ['/', '/index.html', '/privacy', '/privacy/', '/privacy/index.html', '/terms', '/terms/', '/terms/index.html', '/manifest.webmanifest', '/icon.svg', '/geometry-worker.js'];

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL).catch(() => undefined)));
	self.skipWaiting();
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))),
	);
	self.clients.claim();
});

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (url.origin !== self.location.origin) return;
	if (event.request.method !== 'GET') return;
	if (/^\/(session|account|oauth|documents|document|library)(\/|$)/.test(url.pathname)) return;
	event.respondWith(
		fetch(event.request)
			.then((response) => {
				if (response.ok) {
					const copy = response.clone();
					caches.open(CACHE).then((cache) => cache.put(event.request, copy));
				}
				return response;
			})
			.catch(() => caches.match(event.request).then((cached) => {
				if (cached) return cached;
				if (event.request.mode !== 'navigate') return undefined;
				if (url.pathname === '/privacy' || url.pathname === '/privacy/' || url.pathname === '/privacy/index.html') return caches.match('/privacy/index.html');
				if (url.pathname === '/terms' || url.pathname === '/terms/' || url.pathname === '/terms/index.html') return caches.match('/terms/index.html');
				return caches.match('/index.html');
			})),
	);
});
