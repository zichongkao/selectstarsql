---
layout: null
---
const CACHE_NAME = 'selectstarsql-{{ site.time | date: "%s" }}';

const PRECACHE_URLS = Array.from(new Set([
  '/',
  '/manifest.webmanifest',
  '/data/tx_deathrow_small.db',
  {%- for p in site.html_pages -%}
    {%- unless p.url contains '404' %}
      '{{ p.url }}',
    {%- endunless -%}
  {%- endfor -%}
  {%- for f in site.static_files -%}
    {%- if f.path contains '/css/' or f.path contains '/scripts/' or f.path contains '/imgs/' or f.path contains 'icon' %}
      '{{ f.path }}',
    {%- endif -%}
  {%- endfor %}
]));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        const batchSize = 6;
        for (let i = 0; i < PRECACHE_URLS.length; i += batchSize) {
          const batch = PRECACHE_URLS.slice(i, i + batchSize);
          await Promise.all(
            batch.map((url) =>
              cache.add(url).catch((err) => {
                console.warn('Precache failed for:', url, err);
              })
            )
          );
        }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('selectstarsql-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  const url = new URL(event.request.url);

  // Cache Google Fonts opportunistically for offline typography
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(event));
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  // Skip large raw CSV/SQL data dumps from runtime caching
  if (url.pathname.startsWith('/data/') && !url.pathname.endsWith('.db')) {
    return;
  }

  // Navigation requests: network-first with cache fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.status >= 500) {
            throw new Error(`Server error: ${response.status}`);
          }
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
            );
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/') || Response.error()))
    );
    return;
  }

  // SQLite databases (including 114_congress_small.db): cache-first
  if (url.pathname.startsWith('/data/') && url.pathname.endsWith('.db')) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  // All other same-origin assets: stale-while-revalidate
  event.respondWith(staleWhileRevalidate(event));
});

function cacheFirst(request) {
  return caches.match(request).then((cached) => {
    if (cached) {
      return cached;
    }
    return fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => Response.error());
  });
}

function staleWhileRevalidate(event) {
  const { request } = event;
  return caches.match(request).then((cached) => {
    const networkFetch = fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => cached || Response.error());

    event.waitUntil(networkFetch);
    return cached || networkFetch;
  });
}
