// POST /api/cv/engine/tailor { jd, job? } -> { app }   (owner only)
// Selection + AI wording + honesty guard + recruiter critic, saved as a new
// application with its own private link. The public /cv is never touched.
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { analyse, mergeFacts, refreshJob, tailor, type Job } from "@/lib/cv/engine";
import { getApp, makeSlug, newSuffix, saveApp, type Application } from "@/lib/cv/engine/store";
import { bad, cleanFacts, deny, loadEngine, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

function looksLikeJob(j: unknown): j is Job {
  const o = j as Job;
  return !!o && typeof o === "object" && typeof o.title === "string" && Array.isArray(o.reqs) && o.reqs.length <= 80 &&
    o.reqs.every((r) => r && typeof r.id === "string" && typeof r.alias === "string" && (r.imp === "must" || r.imp === "nice"));
}

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  const jd = String(body?.jd ?? "").trim().slice(0, 15000);
  if (jd.length < 30) return bad("jd_too_short");
  try {
    const { memory } = await loadEngine();
    const prev = body?.slug ? await getApp(String(body.slug)) : null;
    const cv = prev?.base_cv || (await getPublished());
    const own = cleanFacts(body?.facts, String((body?.job as Job | undefined)?.title || ""));
    const facts = mergeFacts(memory, prev?.facts, own); // answers for THIS application win
    const job = looksLikeJob(body?.job) ? refreshJob({ ...(body!.job as Job), text: jd }) : (await analyse(cv, jd, { facts })).job;
    const r = await tailor(cv, job, { facts });
    if (r.match.verdict === "skip" && body?.force !== true) return bad("not_a_fit", 409);
    const now = new Date();
    const app: Application = prev
      ? { ...prev, job: r.job, match: r.match, selection: r.selection, tailored: r.tailored, roles: r.roles, ach: r.ach,
          facts: mergeFacts(prev.facts, own), lettersStale: Object.keys(prev.letters || {}).length > 0 }
      : {
          slug: makeSlug(r.job, "co-role", newSuffix()), created_at: now.toISOString(), updated_at: now.toISOString(),
          status: "draft", active: true, expires_at: new Date(now.getTime() + 60 * 864e5).toISOString(), views: 0,
          include: { cover: true, motivation: false }, base_cv: cv, job: r.job, match: r.match, selection: r.selection,
          tailored: r.tailored, letters: {}, facts: own, roles: r.roles, ach: r.ach,
        };
    await saveApp(app);
    return NextResponse.json({ app, usage: r.usage, ai: r.ai });
  } catch (e) {
    console.error("[engine] tailor failed:", e);
    return bad("tailor_failed", 502);
  }
}
