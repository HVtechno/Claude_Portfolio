// Shared helpers for the /api/cv/engine/* routes (owner-only).
import { NextResponse } from "next/server";
import type { Application } from "./store";
import { listMemory, listTerms } from "./store";
import { applyLearned, type LearnedTerm } from "./dictionary";
import type { Fact } from "./graph";

export const MAX_BYTES = 200_000;
export const deny = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });
export const bad = (error = "bad_request", status = 400) => NextResponse.json({ error }, { status });

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return null;
  if (!(req.headers.get("content-type") || "").includes("application/json")) return null;
  try {
    const t = await req.text();
    if (t.length > MAX_BYTES) return null;
    const v = JSON.parse(t);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** keep the tailored CV in sync with the selected/edited lines */
export function syncCv(app: Application) {
  const t = app.tailored;
  const roles = app.roles || app.base_cv.jobs.map((j) => ({ org: j.org, role: j.role, when: j.when, location: j.location || "" }));
  t.cv = {
    ...t.cv,
    jobs: roles
      .map((r, ri) => ({ ...(app.base_cv.jobs[ri] && !("virtual" in r && r.virtual) ? app.base_cv.jobs[ri] : { when: "", role: r.role, org: r.org, location: "" }),
        bullets: (app.selection.byRole[ri] || []).map((id) => t.lines[id]?.text).filter(Boolean) as string[] }))
      .filter((j) => j.bullets.length),
  };
}

/** load what the engine has learned (memory + dictionary terms) and switch the terms on */
export async function loadEngine(): Promise<{ memory: Fact[]; terms: LearnedTerm[] }> {
  const [memory, terms] = await Promise.all([listMemory().catch(() => []), listTerms().catch(() => [])]);
  applyLearned(terms);
  return { memory, terms };
}

const V = ["yes", "little", "no", "accept", "reject"];
const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : undefined);
/** facts sent by the studio: validated and trimmed */
export function cleanFacts(input: unknown, jobTitle = ""): Fact[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 40).flatMap((x) => {
    const f = x as Record<string, unknown>;
    const key = s(f.key, 80), term = s(f.term, 80), v = String(f.v);
    if (!key || !term || !V.includes(v)) return [];
    const kind = (["ask", "proof", "judge"].includes(String(f.kind)) ? f.kind : "ask") as Fact["kind"];
    return [{ key, term, kind, v: v as Fact["v"], org: s(f.org, 80), notes: s(f.notes, 800), line: s(f.line, 300), quote: s(f.quote, 400), achId: s(f.achId, 40),
      at: new Date().toISOString(), job: jobTitle.slice(0, 120) }];
  });
}
export function cleanTerms(input: unknown): LearnedTerm[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 30).flatMap((x) => {
    const t = x as Record<string, unknown>;
    const term = s(t.term, 80);
    if (!term) return [];
    return [{ term, label: s(t.label, 60) || term, mapsTo: s(t.mapsTo, 40), cat: (s(t.cat, 12) || "other") as LearnedTerm["cat"],
      related: Array.isArray(t.related) ? t.related.map(String).slice(0, 3) : [], status: t.status === "ignored" ? "ignored" : "approved",
      seen: Number(t.seen) || 1, at: new Date().toISOString() } as LearnedTerm];
  });
}
