// -----------------------------------------------------------------------------
// CV Engine · matcher + explainable fit score
// evidence: strong (project line) = 1.0 × recency · listed/cert only = 0.6 ·
// related capability = 0.5 · missing = 0.  Must-haves weigh double.
// score = 0.55 must + 0.15 nice + 0.10 years + 0.10 seniority + 0.10 domain,
// then hard caps (wrong profession, Dutch required, too little info, gaps).
// -----------------------------------------------------------------------------

import { CONCEPTS, EQUIV, IMPLIED, MY_FAMILIES, SK, label } from "./dictionary";
import type { Graph } from "./graph";
import type { Job, Req } from "./reader";

export type Status = "strong" | "listed" | "related" | "missing";
export interface MReq extends Req { status: Status; s: number; why: string; via?: string; closest?: string; ev: string[]; memo?: "yes" | "little" | "accept" | "no" }
export interface Match {
  reqs: MReq[]; dims: Record<string, number | null>; parts: [string, number, number][];
  score: number; caps: string[]; verdict: "apply" | "stretch" | "skip"; famOk: boolean;
  confidence: "high" | "medium" | "low";
}

function recency(G: Graph, lastEnd: number | null) {
  if (!lastEnd) return 0.7;
  const gap = (G.now.y * 12 + G.now.m - lastEnd) / 12;
  return gap <= 0.1 ? 1 : gap <= 2 ? 0.95 : gap <= 5 ? 0.85 : 0.7;
}

export function match(G: Graph, job: Job): Match {
  const cvLow = G.text.toLowerCase();
  const out: MReq[] = job.reqs.map((r) => {
    if (G.declined.has(r.id)) return { ...r, status: "missing" as Status, s: 0, ev: [], memo: "no" as const, why: "You said “not yet” earlier (remembered) → interview prep" };
    if (r.unknown) {
      if (G.accepted[r.id]) return { ...r, status: "related" as Status, s: 0.5, ev: [], memo: "accept" as const, why: `Your evidence (remembered): “${G.accepted[r.id].slice(0, 90)}”` };
      const inCv = cvLow.includes(r.alias.toLowerCase());
      return { ...r, status: inCv ? "strong" : "missing", s: inCv ? 0.9 : 0, ev: [],
        why: inCv ? "Found in your CV text (not yet in the dictionary)" : "Not in the dictionary and not in your CV, so counted as missing" };
    }
    const n = G.skills[r.id];
    if (n && n.ev.length) {
      const evA = n.ev.map((e) => G.ach.find((a) => a.id === e)!).filter(Boolean);
      const facts = evA.filter((a) => a.fact);
      if (facts.length && facts.length === evA.length && facts.every((a) => a.light))
        return { ...r, status: "listed" as Status, s: 0.6, ev: n.ev, memo: "little" as const, why: "You said “a little” (remembered)" };
      const rec = recency(G, n.lastEnd);
      if (facts.length === evA.length) return { ...r, status: "strong" as Status, s: Math.max(rec, 0.95), ev: n.ev, memo: "yes" as const, why: `Your answer (remembered): ${G.roles[facts[0].ri].org}` };
      return { ...r, status: "strong", s: rec, ev: n.ev, ...(G.accepted[r.id] ? { memo: "accept" as const } : {}),
        why: G.accepted[r.id] ? `Evidence you accepted (remembered): “${G.accepted[r.id].slice(0, 90)}”` : `${label(r.id)} used in ${n.roles.size} role${n.roles.size > 1 ? "s" : ""} · ${(n.months / 12).toFixed(1)} yrs · ${rec === 1 ? "current" : "recency ×" + rec}` };
    }
    const imp = (IMPLIED[r.id] || []).filter((x) => G.skills[x]?.ev.length).sort((a, b) => G.skills[b].months - G.skills[a].months)[0];
    if (imp) return { ...r, status: "strong", s: Math.max(0.6, recency(G, G.skills[imp].lastEnd) * 0.95), via: imp, ev: G.skills[imp].ev,
      why: `Proven through your ${label(imp)} work (${(G.skills[imp].months / 12).toFixed(1)} yrs)` };
    if (n && (n.listed || n.cert)) return { ...r, status: "listed", s: 0.6, ev: [], why: `${n.cert ? "Backed by a certification" : "Listed in your skills"}, no project line yet` };
    const rel = (SK[r.id]?.rel || []).find((x) => G.skills[x] && G.skills[x].ev.length);
    if (rel && (CONCEPTS.has(r.id) || EQUIV.has(r.id + "|" + rel)))
      return { ...r, status: "related", s: 0.5, via: rel, ev: G.skills[rel].ev,
        why: `Related: ${label(rel)} (${(G.skills[rel].months / 12).toFixed(1)} yrs) via dictionary link` };
    return { ...r, status: "missing", s: 0, ev: [], closest: rel,
      why: rel ? `Not in your graph · closest: ${label(rel)} (a different tool, so it doesn't count)` : "No evidence in your career graph" };
  });

  const must = out.filter((r) => r.imp === "must"), nice = out.filter((r) => r.imp === "nice");
  const avg = (a: MReq[]) => a.reduce((t, r) => t + r.s, 0) / a.length;
  const dims: Record<string, number | null> = {};
  dims.must = must.length ? Math.round(avg(must) * 100) : 0;
  dims.nice = nice.length ? Math.round(avg(nice) * 100) : must.length ? 100 : 0;
  dims.years = job.yearsReq ? Math.round(Math.min(1, G.totalYears / job.yearsReq) * 100) : 100;
  dims.seniority = { senior: 100, lead: 72, mid: 85, junior: 55 }[job.seniority];
  dims.domain = job.domains.length
    ? Math.round(job.domains.reduce((t, d) => t + (G.skills[d]?.ev.length ? 100 : 35), 0) / job.domains.length) : null;
  const parts: [string, number, number][] = [
    ["Must-haves", dims.must!, 0.55], ["Nice-to-haves", dims.nice!, 0.15], ["Years", dims.years!, 0.1],
    ["Seniority", dims.seniority!, 0.1], ["Domain", dims.domain ?? 80, 0.1],
  ];
  let score = Math.round(parts.reduce((t, [, v, w]) => t + v * w, 0));
  const caps: string[] = [];
  const famOk = (job.family === "General" || MY_FAMILIES.includes(job.family)) && job.titleOk;
  if (!famOk) {
    score = Math.min(score, 25);
    caps.push(!job.titleOk
      ? job.title === "This role" ? "No recognisable tech role in this text → capped at 25" : `“${job.title}” is a different profession from your career → capped at 25`
      : `Role type is “${job.family}”, outside your career graph → capped at 25`);
  }
  if (job.dutch === "required") { score = Math.min(score, 40); caps.push("Fluent Dutch required → capped at 40"); }
  if (job.dutch === "posting" && score > 64) { score = 64; caps.push("The posting is written in Dutch, so Dutch is probably expected → at most a stretch (64)"); }
  if (out.length < 3) { score = Math.min(score, 30); caps.push(`Only ${out.length} requirement${out.length === 1 ? "" : "s"} could be read → not enough to judge (capped at 30)`); }
  const mustMissing = must.filter((r) => r.status === "missing").length;
  if (must.length && mustMissing / must.length > 0.5) { score = Math.min(score, 35); caps.push(`${mustMissing} of ${must.length} must-haves missing → capped at 35`); }
  else if (mustMissing >= 2) { score = Math.min(score, 64); caps.push(`${mustMissing} must-haves missing → at most a stretch (capped at 64)`); }

  const verdict = score >= 70 ? "apply" : score >= 45 ? "stretch" : "skip";
  const confidence = out.length >= 8 ? "high" : out.length >= 5 ? "medium" : "low";
  return { reqs: out, dims, parts, score, caps, verdict, famOk, confidence };
}

// -----------------------------------------------------------------------------
// Selection: greedy weighted set-cover under a 2-page budget.
// value(line) = Σ weight(req it serves) × (new? 1 : 0.25) + metric 0.6 + recency
// Every role keeps its 2 best lines (no thin one-liners, no timeline gaps).
// -----------------------------------------------------------------------------
export const CAPS = [6, 4, 4, 4, 3, 2, 2];
export const BUDGET = 20;
export const MIN_PER_ROLE = 2;
export interface LineLog { sel: boolean; serves: string[]; newly?: string[]; why: string }
export interface Selection { byRole: string[][]; log: Record<string, LineLog>; picked: string[] }

export function select(G: Graph, m: Match): Selection {
  const reqW: Record<string, number> = {};
  m.reqs.forEach((r) => { if (r.status !== "missing") reqW[r.id] = (r.imp === "must" ? 2 : 1) * r.s; });
  const viaMap: Record<string, string[]> = {};
  m.reqs.forEach((r) => { if (r.via && r.status !== "missing") (viaMap[r.via] ||= []).push(r.id); });
  const capOf = (ri: number) => CAPS[Math.min(ri, CAPS.length - 1)];
  const covers = (a: Graph["ach"][number]) => {
    const c = new Set<string>();
    a.tags.forEach((t) => { if (reqW[t]) c.add(t); (viaMap[t] || []).forEach((x) => c.add(x)); });
    return c;
  };
  const covered = new Set<string>(), picked: string[] = [], perRole: Record<number, number> = {}, log: Record<string, LineLog> = {};
  const value = (a: Graph["ach"][number]) => {
    let v = 0;
    covers(a).forEach((r) => (v += reqW[r] * (covered.has(r) ? 0.25 : 1)));
    return v + (a.metric ? 0.6 : 0) + Math.max(0, 0.8 - 0.12 * a.ri);
  };
  const take = (a: Graph["ach"][number], why: string) => {
    picked.push(a.id);
    perRole[a.ri] = (perRole[a.ri] || 0) + 1;
    const c = covers(a), newly = [...c].filter((x) => !covered.has(x));
    c.forEach((x) => covered.add(x));
    log[a.id] = { sel: true, serves: [...c], newly, why };
  };
  for (let k = 0; k < MIN_PER_ROLE; k++)
    G.roles.filter((r) => !r.virtual).forEach((r) => {
      const best = G.ach.filter((a) => a.ri === r.ri && !picked.includes(a.id)).sort((x, y) => value(y) - value(x))[0];
      if (best) take(best, k === 0 ? "Best line for this role" : "2nd line, so every role shows real substance");
    });
  while (picked.length < BUDGET) {
    const cand = G.ach.filter((a) => !picked.includes(a.id) && (perRole[a.ri] || 0) < capOf(a.ri))
      .map((a) => ({ a, v: value(a) })).sort((x, y) => y.v - x.v)[0];
    if (!cand || cand.v < 0.9) break;
    take(cand.a, covers(cand.a).size ? "Highest value for this job's requirements" : "Strong, recent line with a metric");
  }
  G.ach.forEach((a) => {
    if (log[a.id]) return;
    const c = covers(a);
    log[a.id] = { sel: false, serves: [...c],
      why: !c.size ? "Doesn't serve anything this job asks for" : [...c].every((x) => covered.has(x)) ? "Already covered by a stronger line"
        : (perRole[a.ri] || 0) >= capOf(a.ri) ? "Role's space is full (older roles get less room)" : "2-page budget reached" };
  });
  const byRole = G.roles.map((r) =>
    picked.filter((id) => G.ach.find((a) => a.id === id)!.ri === r.ri)
      .sort((x, y) => log[y].serves.length - log[x].serves.length || +G.ach.find((a) => a.id === y)!.metric - +G.ach.find((a) => a.id === x)!.metric));
  return { byRole, log, picked };
}

/** ATS read-back: how many of the job's own keywords appear (word-form tolerant) */
export function atsCoverage(job: Job, text: string) {
  const ks = [...new Set(job.reqs.map((r) => r.alias).filter(Boolean))];
  const lo = text.toLowerCase();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const hit = ks.filter((k) =>
    new RegExp("(^|[^a-z0-9+#])" + esc(k.toLowerCase().replace(/(s|ing|ed)$/, "")) + "(s|es|ing|ed|ors?)?(?=$|[^a-z0-9+#])", "i").test(lo));
  return { pct: ks.length ? Math.round((hit.length / ks.length) * 100) : 0, hit, miss: ks.filter((k) => !hit.includes(k)), total: ks.length };
}
