// POST /api/cv/engine/gaps/apply { job, facts, terms, remember } -> { job, match, labels }   (owner only)
// Saves what the engine learned (dictionary terms always; your answers if remember=true)
// and re-scores the job. Never touches your public /cv or your CV draft.
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { labelsFor, mergeFacts, rescore, applyLearned, type Job } from "@/lib/cv/engine";
import { getApp, saveMemory, saveTerms } from "@/lib/cv/engine/store";
import { bad, cleanFacts, cleanTerms, deny, loadEngine, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  const job = body?.job as Job | undefined;
  if (!job || typeof job.title !== "string" || !Array.isArray(job.reqs)) return bad();
  try {
    const facts = cleanFacts(body?.facts, job.title);
    const terms = cleanTerms(body?.terms);
    await saveTerms(terms);
    applyLearned(terms);
    if (body?.remember !== false) await saveMemory(facts);
    const { memory } = await loadEngine();
    const prev = body?.slug ? await getApp(String(body.slug)) : null;
    const cv = prev?.base_cv || (await getPublished());
    const r = rescore(cv, job, mergeFacts(memory, prev?.facts, facts));
    return NextResponse.json({ job: r.job, match: r.match, labels: labelsFor(r.job), facts });
  } catch (e) {
    console.error("[engine] apply failed:", e);
    return bad("apply_failed", 502);
  }
}
