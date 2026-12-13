const VERSION = '2.5';
const SHELL_CACHE = `sst-shell-${VERSION}`;
const IMG_CACHE = 'sst-images-v1';

const SHELL = [
	'./',
	'index.html',
	'style.css',
	'pop.css',
	'app.js',
	'manifest.webmanifest',
	'i18n.js',
	'qr.js',
	'data/fr.js', 'data/en.js',
	'images/favicon.png', 'images/logo.png'
];

self.addEventListener('install', event => {
	event.waitUntil(
		caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', event => {
	event.waitUntil(
		caches.keys()
			.then(keys => Promise.all(keys.filter(k => k.startsWith('sst-shell-') && k !== SHELL_CACHE).map(k => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', event => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;

	if (req.mode === 'navigate') {
		event.respondWith(staleWhileRevalidate(new URL('index.html', self.registration.scope).href, req));
		return;
	}
	if (url.pathname.includes('/images/') && !/(favicon|logo)\.png$/.test(url.pathname)) {
		event.respondWith(cacheFirst(req, IMG_CACHE));
		return;
	}
	event.respondWith(staleWhileRevalidate(req.url, req));
});

async function staleWhileRevalidate(key, req) {
	const cache = await caches.open(SHELL_CACHE);
	const cached = await cache.match(key);
	const network = fetch(req).then(res => {
		if (res && res.ok) cache.put(key, res.clone());
		return res;
	}).catch(() => null);
	if (cached) return cached;
	return (await network) || new Response('Hors-ligne', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

async function cacheFirst(req, cacheName) {
	const cache = await caches.open(cacheName);
	const cached = await cache.match(req);
	if (cached) return cached;
	try {
		const res = await fetch(req);
		if (res && res.ok) cache.put(req, res.clone());
		return res;
	} catch (e) {
		return new Response('', { status: 504 });
	}
}
