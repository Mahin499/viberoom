const cacheName = "viberoom-offline-v1";
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(cacheName).then((c) => c.add("/offline.html"))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("viberoom-offline-") && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate")
    e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
});
