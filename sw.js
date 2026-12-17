"use strict";
const CACHE = "link-calendar-web-v36";
/* Pinned-version CDN assets for OCR / PDF. Kept in a separate cache that
   survives app version bumps, so the second open does not re-download
   the tesseract core, language data, or pdf.js. */
const CDN_CACHE = "link-calendar-cdn-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png"];

function isCdnAsset(url) {
  if (url.protocol !== "https:") return false;
  if (url.hostname === "cdn.jsdelivr.net") {
    // tesseract.js@5 script, its worker/core (versioned as @v5.x.y),
    // and the @tesseract.js-data language packages it may fetch.
    return /^\/npm\/tesseract\.js(-core)?@[^/]+\//.test(url.pathname) ||
      url.pathname.startsWith("/npm/@tesseract.js-data/");
  }
  if (url.hostname === "cdnjs.cloudflare.com") {
    return url.pathname.startsWith("/ajax/libs/pdf.js/3.11.174/");
  }
  if (url.hostname === "tessdata.projectnaptha.com") {
    return url.pathname.startsWith("/4.0.0/");
  }
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  // Pinned CDN assets (tesseract.js core/lang, pdf.js): cache-first.
  // Only cache readable (CORS) OK responses; opaque/error responses are
  // passed through untouched so a CDN hiccup can never poison the cache.
  if (isCdnAsset(url)) {
    event.respondWith(
      caches.open(CDN_CACHE).then((cache) =>
        cache.match(event.request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.ok && res.type !== "opaque") {
              cache.put(event.request, res.clone()).catch(() => {});
            }
            return res;
          });
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return; // let other external requests go to network

  // Page and manifest: network-first so overwriting index.html on
  // GitHub Pages actually reaches the home-screen app on next open.
  // Falls back to the cached copy when offline.
  const isPage = event.request.mode === "navigate" ||
    url.pathname.endsWith("/") ||
    url.pathname.endsWith("/index.html") ||
    url.pathname.endsWith("/manifest.webmanifest");
  if (isPage) {
    event.respondWith(
      fetch(event.request, { cache: "no-store" }).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      }).catch(() =>
        caches.match(event.request, { ignoreSearch: true })
          .then((cached) => cached || caches.match("./index.html"))
      )
    );
    return;
  }

  // Static assets (icons): cache-first, refreshed in the background.
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
