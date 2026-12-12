/* 云上驿 · 离线缓存 */
const CACHE = 'yunshangyi-v2'
const PRECACHE = ['/', '/manifest.json', '/icons/icon-192.png']
const IMMUTABLE = /\.(?:woff2?|png|jpe?g|gif|svg|webp|avif|ico)$/i

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()).catch(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

const cachePut = (request, response) => {
  if (!response || !response.ok || response.type === 'opaque') return response
  const copy = response.clone()
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {})
  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== location.origin) return

  // 页面：先网络，失败回缓存，最后回首页
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => cachePut(request, response))
        .catch(() => caches.match(request).then((hit) => hit || caches.match('/')))
    )
    return
  }

  // 图片字体：缓存优先
  if (IMMUTABLE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => cachePut(request, response)))
    )
    return
  }

  // 样式脚本等：网络优先，离线回缓存，保证样式与逻辑不至于过期
  event.respondWith(
    fetch(request)
      .then((response) => cachePut(request, response))
      .catch(() => caches.match(request))
  )
})
