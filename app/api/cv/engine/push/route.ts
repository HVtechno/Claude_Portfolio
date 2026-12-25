// POST   /api/cv/engine/push { subscription }  -> this device gets the notifications   (owner only)
// POST   /api/cv/engine/push { test: true }    -> sends a test notification
// POST   /api/cv/engine/push { keepOnly }      -> every other device stops getting them
// DELETE /api/cv/engine/push { endpoint }      -> this device stops getting them
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { bad, deny, readJson } from "@/lib/cv/engine/api";
import { pushEnabled, sendPush } from "@/lib/cv/engine/feed/push";
import { deleteSub, getSettings, keepOnlySub, saveSub } from "@/lib/cv/engine/feed/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const B64U = /^[A-Za-z0-9_-]+$/;

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  if (!pushEnabled()) return bad("push_not_configured", 503);
  const b = await readJson(req);
  if (b?.test) {
    const s = await getSettings().catch(() => null);
    return NextResponse.json(await sendPush({ title: "Notifications are on", body: `I'll tell you here every morning at ${s?.time || "07:30"} when a job fits you.`, url: "/cv/studio", tag: "cv-test" }));
  }
  if (typeof b?.keepOnly === "string") {
    if (!/^https:\/\/[^\s]{10,900}$/.test(b.keepOnly)) return bad();
    await keepOnlySub(b.keepOnly);
    return NextResponse.json({ ok: true });
  }
  const sub = b?.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "", auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!/^https:\/\/[^\s]{10,900}$/.test(endpoint) || !B64U.test(p256dh) || !B64U.test(auth) || p256dh.length > 200 || auth.length > 60) return bad("bad_subscription");
  const device = typeof b?.device === "string" && /^[A-Za-z0-9-]{8,64}$/.test(b.device) ? b.device : undefined;
  await saveSub({ endpoint, keys: { p256dh, auth }, created_at: new Date().toISOString(), ...(device ? { device } : {}) });
  return NextResponse.json({ ok: true });
}
export async function DELETE(req: Request) {
  if (!isAuthed()) return deny();
  const b = await readJson(req);
  if (typeof b?.endpoint !== "string") return bad();
  await deleteSub(b.endpoint);
  return NextResponse.json({ ok: true });
}
