// Faheen cache: makes the dashboard open instantly and keeps it usable offline.
// Pages: network first, so a new release shows as soon as it's online; the cached copy is the fallback.
// CSS and JS: network first too, so a page never pairs new HTML with an old stylesheet or script.
// Fonts and images: served from cache at once and refreshed in the background.
// Never cached: anything that isn't a GET to Faheen itself (Gemini, Claude, Google sign-in, Firebase).
const VERSION = "faheen-v85";
const SHELL = ["index.html", "signed-out.html", "dashboard.html", "files.html", "flow.html", "channel.html", "whatsapp-activity.html", "chatbot.html", "builder.html", "install.html", "crm.html", "settings.html",
  "assets/faheen.css", "assets/auth.css", "assets/shell.js", "assets/campaigns.js", "assets/charts.js", "assets/search.js",
  "assets/account.js", "assets/portal-auth.js", "assets/billing.js", "assets/whatsapp.js", "assets/email.js", "assets/wa-activity.js", "assets/welcome.js", "assets/google-connect.js", "assets/notifications.js", "assets/firebase-config.js", "assets/logo.svg", "widget.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: "reload" }))))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(new URL("./", location).pathname)) return;
  if (url.pathname.endsWith("/sw.js")) return;

  // Fetch Google onboarding code fresh. An old copy can send invalid provisioning requests.
  if (url.pathname.endsWith("/assets/google-connect.js")) {
    e.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  if (req.destination === "style" || req.destination === "script" || /\.(css|m?js)$/.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: "no-cache" }).then(res => { if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(req, copy))); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }

  if (req.mode === "navigate" || req.destination === "document") {
    e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(req, copy))); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match("dashboard.html"))));
    return;
  }

  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; });
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    return fresh;
  }));
});
