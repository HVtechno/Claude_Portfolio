// POST /api/cv/engine/fit { jd } -> { job, match, labels, ai, usage }   (owner only)
// Reads the job (AI + dictionary), scores the fit against the PUBLISHED CV, and
// logs the job for Insights. Saves nothing else.
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { analyse, labelsFor } from "@/lib/cv/engine";
import { logJob } from "@/lib/cv/engine/store";
import { bad, deny, loadEngine, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  const jd = String(body?.jd ?? "").trim().slice(0, 15000);
  if (jd.length < 30) return bad("jd_too_short");
  try {
    const cv = await getPublished();
    const { memory } = await loadEngine(); // remembered answers + learned dictionary terms
    const a = await analyse(cv, jd, { facts: memory });
    await logJob({
      at: new Date().toISOString(), title: a.job.title, company: a.job.company, score: a.match.score, verdict: a.match.verdict,
      reqs: a.job.reqs.filter((r) => !r.unknown).map((r) => r.id).concat(a.job.domains), unknown: a.job.reqs.filter((r) => r.unknown).map((r) => r.alias),
    });
    return NextResponse.json({ job: a.job, match: a.match, labels: labelsFor(a.job), ai: a.ai, usage: a.usage });
  } catch (e) {
    console.error("[engine] fit failed:", e);
    return bad("fit_failed", 502);
  }
}
