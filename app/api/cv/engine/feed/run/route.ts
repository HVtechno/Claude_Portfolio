// POST /api/cv/engine/feed/run { kind: "morning" | "day" | "resume" }
// Called by the Supabase schedule (header x-feed-secret = CV_FEED_SECRET), or by you with "Run now" (signed in).
// Answers at once; the search runs in the background on the server (about a minute).
import crypto from "crypto";
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { bad, deny, readJson } from "@/lib/cv/engine/api";
import { isRunning, runFeed, type RunKind } from "@/lib/cv/engine/feed/run";
import { applySchedule, siteUrlOf } from "@/lib/cv/engine/feed/schedule";
import { getSettings, saveSettings } from "@/lib/cv/engine/feed/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function secretOk(req: Request) {
  const want = process.env.CV_FEED_SECRET || "", got = req.headers.get("x-feed-secret") || "";
  if (want.length < 24 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function POST(req: Request) {
  const owner = isAuthed();
  if (!owner && !secretOk(req)) return deny();
  const body = await readJson(req);
  const kind = String(body?.kind || (owner ? "manual" : ""));
  if (kind === "resume") {
    const s = await getSettings();
    s.pausedUntil = null;
    await saveSettings(s);
    const r = await applySchedule(s, siteUrlOf(req));
    return NextResponse.json({ ok: r.ok, resumed: true, note: r.note });
  }
  if (!["morning", "day", "manual"].includes(kind)) return bad();
  if (kind === "manual" && !owner) return deny();
  if (isRunning()) return NextResponse.json({ started: false, running: true }, { status: 202 });
  // background run: the response returns now; the server keeps working
  void runFeed(kind as RunKind).then((r) => console.log("[feed] run", kind, JSON.stringify({ ...r, notes: r.notes.slice(0, 3) })))
    .catch((e) => console.error("[feed] run failed:", e));
  return NextResponse.json({ started: true }, { status: 202 });
}
