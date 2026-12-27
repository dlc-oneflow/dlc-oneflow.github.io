/* DLC OneFlow 2.1.0 */

const ROOT = self.registration.scope;
const CACHE = 'DLC-OneFlow-oneflow-v2.1.0-' + ROOT;

const LEGACY = [
  'DLC-OneFlow-oneflow-v2.0.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.9.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.8.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.7.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.6.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.5.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.4.1-' + ROOT,
  'DLC-OneFlow-oneflow-v1.4.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.3.0-' + ROOT,
  'DLC-OneFlow-oneflow-v1.2.2-' + ROOT,
  'DLC-OneFlow-oneflow-v1.0-' + ROOT
];

const INDEX = new URL('index.html', ROOT).href;

const ASSETS = [
  'index.html',
  'manifest.json',
  'oneflow-icon-192.png',
  'oneflow-icon-512.png'
].map(file => new URL(file, ROOT).href);

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

function deadline(promise, ms, fallback) {
  return new Promise(resolve => {
    const timer = setTimeout(
      () => resolve(fallback), ms
    );

    Promise.resolve(promise).then(
      result => {
        clearTimeout(timer);
        resolve(result);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

async function cached(key) {
  for (const name of [CACHE, ...LEGACY]) {
    try {
      const hit = await (await caches.open(name)).match(key);
      if (hit && hit.ok) return hit;
    } catch (_) {}
  }

  return null;
}

function live(request, key, background = false) {
  const controller = new AbortController();

  let timer = setTimeout(
    () => controller.abort(),
    background ? 30000 : 10000
  );

  const clear = () => clearTimeout(timer);

  return fetch(request, {
    cache: 'no-store',
    signal: controller.signal

  }).then(response => {

    if (!background) clear();

    if (!response.ok) {
      clear();
      return {
        response: null,
        update: Promise.resolve()
      };
    }

    const copy = response.clone();

    const update = caches.open(CACHE)
      .then(cache => cache.put(key, copy))
      .catch(() => {})
      .finally(clear);

    return { response, update };

  }).catch(() => {

    clear();

    return {
      response: null,
      update: Promise.resolve()
    };
  });
}

function offlinePage() {
  return new Response(
    '<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DLC OneFlow</title><body style="background:#181123;color:#fff4ec;font:18px system-ui;padding:28px"><h1>DLC OneFlow</h1><p>De startpagina is nog niet bereikbaar. Controleer je internetverbinding en probeer opnieuw.</p><p>The home page is not available yet. Check your internet connection and try again.</p><a style="color:#ffceab" href="./?update=1">Opnieuw openen / Try again</a></body></html>',
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8'
      },
      status: 503
    }
  );
}

async function decide(request, key, isIndex, force) {

  const hit = await deadline(
    cached(key), 650, null
  );

  if (hit && !force) {

    const refresh = live(request, key, true)
      .then(async next => {

        if (next.response?.body) {
          next.response.body.cancel().catch(() => {});
        }

        await next.update;
      });

    return {
      response: hit,
      update: refresh
    };
  }

  const pending = live(request, key, !!hit);

  const fast = await deadline(
    pending,
    hit ? 1800 : 8000,
    null
  );

  if (fast?.response) {
    return {
      response: fast.response,
      update: fast.update
    };
  }

  const update = pending.then(async next => {

    if (next.response?.body) {
      next.response.body.cancel().catch(() => {});
    }

    await next.update;
  });

  return {
    response: hit || (
      isIndex ? offlinePage() : Response.error()
    ),
    update
  };
}

self.addEventListener('fetch', event => {

  const request = event.request;

  if (
    request.method !== 'GET' ||
    !request.url.startsWith(ROOT)
  ) return;

  const url = new URL(request.url);

  const isIndex = request.mode === 'navigate' &&
    [
      new URL(ROOT).pathname,
      new URL(INDEX).pathname
    ].includes(url.pathname);

  const isAsset = ASSETS.includes(url.href);

  if (!isIndex && !isAsset) return;

  const key = isIndex ? INDEX : request.url;

  const force = isIndex &&
    url.searchParams.has('update');

  const work = decide(
    request,
    key,
    isIndex,
    force
  );

  event.respondWith(
    work.then(result => result.response)
      .catch(() =>
        isIndex ? offlinePage() : Response.error()
      )
  );

  event.waitUntil(
    work.then(result => result.update)
      .catch(() => {})
  );
});
