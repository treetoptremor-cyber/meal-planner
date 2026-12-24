// Keeps one page for when the app can't be reached: /offline, which shows the saved shopping list.
// Nothing else is kept. Signed-in pages and API answers always come from the network, so no
// household data is stored here.
const CACHE = `offline-${new URL(self.location.href).searchParams.get("v")}`;
const PAGE = "/offline";

async function keepPage() {
  const cache = await caches.open(CACHE);
  const response = await fetch(PAGE, { cache: "no-store", credentials: "omit" });
  if (!response.ok || response.redirected) throw new Error("The offline page didn't load");
  const html = await response.clone().text();
  // Everything the page loads: its scripts and styles, then the fonts those styles name.
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) ?? []);
  for (const file of [...files].filter((name) => /\.css(\?|$)/.test(name))) {
    const css = await (await fetch(file)).text();
    for (const [, url] of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      if (url.startsWith("data:")) continue;
      const { origin, pathname, search } = new URL(url, new URL(file, self.location.origin));
      if (origin === self.location.origin) files.add(pathname + search);
    }
  }
  await cache.addAll([...files]);
  await cache.put(PAGE, response);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(keepPage());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith("offline-") && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Signing in and the save button's window can't be finished from the offline page.
    if (url.pathname.startsWith("/api/") || url.pathname === "/save") return;
    event.respondWith(
      fetch(request).catch(async () => {
        const page = await caches.match(PAGE);
        if (!page) return Response.error();
        if (url.pathname === PAGE) return page;
        return Response.redirect(`${PAGE}?from=${encodeURIComponent(url.pathname + url.search)}`);
      }),
    );
  } else if (url.pathname.startsWith("/_next/static/")) {
    // These names change whenever their contents do, so a kept one is never out of date.
    event.respondWith(caches.match(request, { ignoreVary: true }).then((kept) => kept ?? fetch(request)));
  }
});
