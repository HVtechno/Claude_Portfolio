// -----------------------------------------------------------------------------
// CV Engine · orchestrator
//   analyse(cv, jobText)  -> job + explainable fit        (1 AI call: reader)
//   tailor(cv, job)       -> selection + tailored CV      (2 AI calls: writer, critic)
//   letter(app, type)     -> cover / motivation letter    (1-2 AI calls)
// Pure functions: no storage, no Next.js — the test runner uses them directly.
// -----------------------------------------------------------------------------

import type { CvData } from "../types";
import { aiEnabled, callJson, JOB_READER, MODELS, newUsage, type Usage } from "./ai";
import { SK, applyLearned, label, provisional, tag, type LearnedTerm } from "./dictionary";
import { buildGraph, graphSummary, type Fact, type Graph } from "./graph";
import { buildGaps, draftLines, type GapItem, type Remembered } from "./gaps";
import { match, select, type Match, type Selection } from "./match";
import { mergeAiJob, readJobRules, type AiJob, type Job } from "./reader";
import { writeCv, type Tailored } from "./writer";
import { writeLetter, type Letter, type LetterType } from "./letters";

export type { Job, Match, Selection, Tailored, Letter, LetterType, Usage, Fact, LearnedTerm, GapItem, Remembered };
export { buildGraph, graphSummary, label, applyLearned };

/** newest answer per key wins (this application's answers over remembered ones) */
export function mergeFacts(...lists: (Fact[] | undefined)[]): Fact[] {
  const m = new Map<string, Fact>();
  for (const l of lists) for (const f of l || []) m.set(f.key, f);
  return [...m.values()];
}

export interface Analysis { job: Job; match: Match; usage: Usage; ai: boolean }

export async function analyse(cv: CvData, text: string, opts: { ai?: boolean; facts?: Fact[] } = {}): Promise<Analysis> {
  const usage = newUsage();
  const G = buildGraph(cv, undefined, opts.facts);
  const rules = readJobRules(text);
  let job = rules;
  const ai = (opts.ai ?? true) && aiEnabled();
  if (ai) {
    try {
      const out = (await callJson(MODELS.fast(), JOB_READER, text.slice(0, 12000), 1800, usage)) as AiJob;
      job = mergeAiJob(text, out, rules);
    } catch (e) { console.error("[engine] job reader failed, using rules:", e); }
  }
  return { job, match: match(G, job), usage, ai };
}

export interface TailorResult { job: Job; match: Match; selection: Selection; tailored: Tailored; usage: Usage; ai: boolean }

/** job: from analyse() (re-registers unknown terms so labels survive a round-trip) */
export async function tailor(cv: CvData, job: Job, opts: { ai?: boolean; facts?: Fact[] } = {}): Promise<TailorResult & { roles: { org: string; role: string; when: string; location: string; virtual?: boolean }[]; ach: { id: string; ri: number; text: string }[] }> {
  job.reqs.filter((r) => r.unknown).forEach((r) => provisional(r.alias));
  const usage = newUsage();
  const G = buildGraph(cv, undefined, opts.facts);
  const m = match(G, job);
  const selection = select(G, m);
  const ai = (opts.ai ?? true) && aiEnabled();
  const tailored = await writeCv(G, job, m, selection, ai, usage);
  return { job, match: m, selection, tailored, usage, ai,
    roles: G.roles.map((r) => ({ org: r.org, role: r.role, when: r.when, location: r.loc, ...(r.virtual ? { virtual: true } : {}) })),
    ach: G.ach.map((a) => ({ id: a.id, ri: a.ri, text: a.text })) };
}

export async function letter(cv: CvData, job: Job, selection: Selection, type: LetterType, opts: { ai?: boolean; lang?: "English" | "Dutch"; facts?: Fact[] } = {}) {
  job.reqs.filter((r) => r.unknown).forEach((r) => provisional(r.alias));
  const usage = newUsage();
  const G = buildGraph(cv, undefined, opts.facts);
  const m = match(G, job);
  const ai = (opts.ai ?? true) && aiEnabled();
  const l = await writeLetter(type, G, job, m, selection, ai, usage, opts.lang || "English");
  return { letter: l, usage };
}

/** the "Close the gaps" questions for a job */
export async function gaps(cv: CvData, job: Job, opts: { ai?: boolean; facts?: Fact[]; learned?: LearnedTerm[]; unknownSeen?: Record<string, number> } = {}) {
  job.reqs.filter((r) => r.unknown).forEach((r) => provisional(r.alias));
  const usage = newUsage();
  const G = buildGraph(cv, undefined, opts.facts);
  const m = match(G, job);
  const ai = (opts.ai ?? true) && aiEnabled();
  const r = await buildGaps(G, job, m, { ai, usage, learned: opts.learned || [], unknownSeen: opts.unknownSeen || {} });
  return { ...r, match: m, usage, roles: G.roles.filter((x) => !x.virtual).map((x) => x.org) };
}
export async function draft(answers: Parameters<typeof draftLines>[0], opts: { ai?: boolean } = {}) {
  const usage = newUsage();
  const lines = await draftLines(answers, (opts.ai ?? true) && aiEnabled(), usage);
  return { lines, usage };
}

/** labels for the UI (dictionary + provisional terms) */
export function labelsFor(job: Job) {
  const out: Record<string, string> = {};
  job.reqs.forEach((r) => (out[r.id] = r.unknown ? r.alias : label(r.id)));
  job.domains.forEach((d) => (out[d] = label(d)));
  return out;
}
export const skillLabel = (id: string) => SK[id]?.label ?? id;
export type { Graph };

/** after terms were learned, requirements that were unknown now map to dictionary skills */
export function refreshJob(job: Job): Job {
  const seen = new Set<string>();
  const reqs = job.reqs.map((r) => {
    if (!r.unknown) return r;
    const id = [...tag(r.alias)][0];
    return id ? { ...r, id, unknown: false } : r;
  }).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  return { ...job, reqs };
}
/** re-score a job with answers, without reading the job again (no AI call) */
export function rescore(cv: CvData, job: Job, facts: Fact[]) {
  const j = refreshJob(job);
  j.reqs.filter((r) => r.unknown).forEach((r) => provisional(r.alias));
  const G = buildGraph(cv, undefined, facts);
  return { job: j, match: match(G, j) };
}
