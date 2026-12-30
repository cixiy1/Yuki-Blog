// Cache just the anonymous shell and its local, hashed dependencies. All personal
// data, including the account check, stays outside Cache Storage.
const shell = "/reader/";
const name = "yuki-reader-shell-v2";
const assets = new Set([
	"/reader/icon.png",
	"/reader/app.webmanifest",
	"/favicon/favicon-light-180.png",
	"/favicon/favicon-light-192.png",
]);
const bundle = /^\/_astro\/[\w.-]+\.(?:js|css|png)$/;

async function cacheShell(cache) {
	const options = { credentials: "omit", cache: "no-cache", redirect: "error" };
	const response = await fetch(shell, options);
	if (
		!response.ok ||
		!response.headers.get("content-type")?.includes("text/html")
	)
		throw Error("Missing reader shell");
	const source = await response.clone().text();
	const seen = new Set();
	async function preload(path) {
		if (seen.has(path) || (!assets.has(path) && !bundle.test(path))) return;
		seen.add(path);
		const file = await fetch(path, options);
		if (!file.ok) throw Error("Missing reader dependency");
		if (path.endsWith(".js")) {
			const code = await file.clone().text();
			const imports = code.matchAll(
				/(?:\bfrom|\bimport)\s*(?:\(\s*)?["'](\.\/[\w.-]+\.js)["']/g,
			);
			await Promise.all(
				[...imports].map(([, url]) => preload(new URL(url, file.url).pathname)),
			);
		}
		await cache.put(path, file);
	}
	const deps = [
		...source.matchAll(
			/(?:src|href|component-url|renderer-url)="(\/_astro\/[^"]+)"/g,
		),
	];
	await Promise.all([...assets, ...deps.map(([, path]) => path)].map(preload));
	await cache.put(shell, response);
	return seen;
}
self.addEventListener("install", (event) =>
	event.waitUntil(
		(async () => {
			await cacheShell(await caches.open(name));
			await self.skipWaiting();
		})(),
	),
);
self.addEventListener("activate", (event) =>
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys())
				if (key.startsWith("yuki-reader-shell-") && key !== name)
					await caches.delete(key);
			await self.clients.claim();
		})(),
	),
);
self.addEventListener("fetch", (event) => {
	const req = event.request;
	const url = new URL(req.url);
	if (url.origin !== location.origin || req.method !== "GET") return;
	const home = url.pathname === shell && req.mode === "navigate";
	if (!home && !assets.has(url.pathname) && !bundle.test(url.pathname)) return;
	event.respondWith(
		(async () => {
			const cache = await caches.open(name);
			if (!home) return (await cache.match(url.pathname)) || fetch(req);
			// Refresh on navigation, even if a new release kept the same worker script.
			// Switch the cached HTML only after every required module is available.
			try {
				const fresh = await fetch(req);
				if (fresh.ok && !fresh.redirected) {
					const old = await cache.match(shell);
					if (!old || (await old.text()) !== (await fresh.clone().text())) {
						const current = await cacheShell(cache);
						for (const key of await cache.keys()) {
							const path = new URL(key.url).pathname;
							if (path !== shell && !current.has(path)) await cache.delete(key);
						}
					}
				}
				return fresh;
			} catch {
				return (await cache.match(shell)) || Response.error();
			}
		})(),
	);
});
