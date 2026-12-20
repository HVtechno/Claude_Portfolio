// POST /api/cv/engine/gaps/draft { answers: [{key, term, org, notes, v}] } -> { lines }   (owner only)
// Your rough notes -> one CV line each. Every line is checked: no new numbers, no new skills.
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { draft } from "@/lib/cv/engine";
import { bad, deny, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  if (!Array.isArray(body?.answers)) return bad();
  const answers = (body!.answers as Record<string, unknown>[]).slice(0, 20).flatMap((a) => {
    const key = String(a.key || "").slice(0, 80), term = String(a.term || "").slice(0, 80), notes = String(a.notes || "").trim().slice(0, 800);
    if (!key || !term || !notes) return [];
    return [{ key, term, org: String(a.org || "").slice(0, 80), notes, v: a.v === "little" ? ("little" as const) : ("yes" as const) }];
  });
  try {
    const r = await draft(answers);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[engine] draft failed:", e);
    return bad("draft_failed", 502);
  }
}
