// /cv/studio/sw.js: the Studio's service worker (scope /cv/studio/). Shows the job notifications,
// keeps the badge on the app icon, and opens the Studio when a notification is tapped. No caching.
export const dynamic = "force-static";
const SW = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { m = { title: "CV Studio", body: e.data ? e.data.text() : "" }; }
  const jobs = [self.registration.showNotification(m.title || "CV Studio", {
    body: m.body || "", tag: m.tag || "cv-studio", icon: "/cv/studio/apple-icon.png", badge: "/cv/studio/apple-icon.png", data: { url: m.url || "/cv/studio" },
  })];
  if (typeof m.badge === "number" && self.navigator.setAppBadge) jobs.push(m.badge > 0 ? self.navigator.setAppBadge(m.badge) : self.navigator.clearAppBadge());
  e.waitUntil(Promise.all(jobs).catch(() => {}));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/cv/studio";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.includes("/cv/studio") && "focus" in c) { c.postMessage({ type: "open", url }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
`;
export function GET() {
  return new Response(SW, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": "/cv/studio/" } });
}
