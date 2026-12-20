// POST /api/cv/engine/letter { slug, type: "cover"|"motivation", lang? } -> { app }   (owner only)
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { letter, mergeFacts } from "@/lib/cv/engine";
import { getApp, saveApp } from "@/lib/cv/engine/store";
import { bad, deny, loadEngine, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  const type = body?.type === "motivation" ? "motivation" : body?.type === "cover" ? "cover" : null;
  const lang = body?.lang === "Dutch" ? "Dutch" : "English";
  if (!type) return bad();
  try {
    const app = await getApp(String(body?.slug ?? ""));
    if (!app) return bad("not_found", 404);
    const { memory } = await loadEngine();
    const { letter: l, usage } = await letter(app.base_cv, app.job, app.selection, type, { lang, facts: mergeFacts(memory, app.facts) });
    app.letters = { ...app.letters, [type]: l };
    app.lettersStale = false;
    await saveApp(app);
    return NextResponse.json({ app, usage });
  } catch (e) {
    console.error("[engine] letter failed:", e);
    return bad("letter_failed", 502);
  }
}
