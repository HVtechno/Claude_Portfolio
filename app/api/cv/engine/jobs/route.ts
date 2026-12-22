// DELETE /api/cv/engine/jobs { title, company } | { all: true }   (owner only)
// Removes checked jobs from Insights. Applications, recruiter links, remembered answers and
// learned words are not touched.
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { clearJobs, forgetJob } from "@/lib/cv/engine/store";
import { bad, deny, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(req: Request) {
  if (!isAuthed()) return deny();
  const b = await readJson(req);
  if (!b) return bad();
  try {
    if (b.all === true) await clearJobs();
    else if (typeof b.title === "string") await forgetJob(b.title, String(b.company ?? ""));
    else return bad();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[engine] job history delete failed:", e);
    return bad("storage", 500);
  }
}
