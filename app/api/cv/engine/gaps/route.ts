// POST /api/cv/engine/gaps { job, facts? } -> { items, remembered, roles }   (owner only)
// The "Close the gaps" questions: ask · proof · judge (verified quotes) · learn (new terms).
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { gaps, mergeFacts, refreshJob, type Job } from "@/lib/cv/engine";
import { getApp, unknownCounts } from "@/lib/cv/engine/store";
import { bad, cleanFacts, deny, loadEngine, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  const job = body?.job as Job | undefined;
  if (!job || typeof job.title !== "string" || !Array.isArray(job.reqs)) return bad();
  try {
    const { memory, terms } = await loadEngine();
    const prev = body?.slug ? await getApp(String(body.slug)) : null;
    const cv = prev?.base_cv || (await getPublished());
    const facts = mergeFacts(memory, prev?.facts, cleanFacts(body?.facts));
    const r = await gaps(cv, refreshJob(job), { facts, learned: terms, unknownSeen: await unknownCounts() });
    return NextResponse.json({ items: r.items, remembered: r.remembered, roles: r.roles, usage: r.usage });
  } catch (e) {
    console.error("[engine] gaps failed:", e);
    return bad("gaps_failed", 502);
  }
}
