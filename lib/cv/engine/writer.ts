// -----------------------------------------------------------------------------
// CV Engine · writer (AI wording) + honesty guard (code) + recruiter critic (AI)
// The algorithm already decided WHICH lines go in. The AI only rewords them,
// and every rewritten line is checked here; a line that fails goes back to the
// original wording. Works without AI too (deterministic draft).
// -----------------------------------------------------------------------------

import type { CvData } from "../types";
import { CONCEPTS, GENERIC, IMPLIED, SK, label, tag } from "./dictionary";
import type { Graph } from "./graph";
import type { Job } from "./reader";
import { atsCoverage, type Match, type Selection } from "./match";
import { CRITIC, MODELS, WRITER, callJson, type Usage } from "./ai";

export const CLICHES = ["passionate", "team player", "hard-working", "hardworking", "think outside the box", "go-getter", "synergy", "results-driven", "detail-oriented", "self-starter", "dynamic", "perfect fit", "dream job", "seamless", "robust"];

export const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)?\s*%?\+?/g) || []).map((n) => n.replace(/\s+/g, ""));
const andList = (a: string[]) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.slice(-1) : a.join(""));

/** why a candidate line is NOT allowed (null = ok) */
export function guardLine(orig: string, cand: string, allowedTags: Set<string>, job: Job): string | null {
  if (!cand || cand.length < 12) return "empty";
  if (cand.length > orig.length * 1.45 + 20) return "too long";
  const allowedNums = new Set(numbersIn(orig));
  const badNum = numbersIn(cand).find((n) => !allowedNums.has(n));
  if (badNum) return `new number “${badNum}”`;
  const newSkills = [...tag(cand)].filter((s) => !allowedTags.has(s) && SK[s].cat !== "domain" && s !== "automation");
  if (newSkills.length) return `new skill “${label(newSkills[0])}”`;
  for (const bad of [job.company, job.location].filter((x) => x && x.length > 2))
    if (cand.toLowerCase().includes(bad.toLowerCase()) && !orig.toLowerCase().includes(bad.toLowerCase())) return `mentions ${bad}`;
  const cl = CLICHES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(cand) && !new RegExp(`\\b${c}\\b`, "i").test(orig));
  if (cl) return `cliché “${cl}”`;
  return null;
}

// ---------- deterministic drafts (also the no-AI fallback) ----------
export function draftTitle(G: Graph, job: Job, m: Match) {
  if (m.verdict === "skip") return G.cv.title;
  const TOOLCAT = ["data", "cloud", "lang", "devops", "bi", "web", "store", "ai"];
  const tools = m.reqs.filter((r) => !r.unknown && (r.status === "strong" || r.status === "listed") && TOOLCAT.includes(SK[r.id].cat) && !CONCEPTS.has(r.id) && !IMPLIED[r.id] && !GENERIC.includes(r.id))
    .sort((a, b) => (a.imp === b.imp ? 0 : a.imp === "must" ? -1 : 1) || b.s - a.s);
  const segs = (G.cv.title || "").split("·").map((x) => x.trim()).filter(Boolean);
  const overlap = (sg: string) => job.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && sg.toLowerCase().includes(w)).length;
  // apply = mirror the job title (recruiters search for it); stretch = your own closest published title (no overclaiming)
  const base = m.verdict === "apply" ? job.title.replace(/\s+/g, " ") : segs.slice().sort((a, b) => overlap(b) - overlap(a))[0] || G.cv.title;
  const top = tools.slice(0, 3).map((r) => label(r.id));
  return `${base}${top.length ? " · " + top.join(", ") : ""}`;
}
function summaryFacts(G: Graph, job: Job, m: Match) {
  const proven = m.reqs.filter((r) => !r.unknown && (r.status === "strong" || r.status === "listed") && !CONCEPTS.has(r.id)).map((r) => (IMPLIED[r.id] ? label(r.id).toLowerCase() : label(r.id)));
  const related = m.reqs.filter((r) => !r.unknown && r.status === "related").map((r) => `${r.alias} (through ${label(r.via!)})`);
  const dom = job.domains.find((d) => G.skills[d]?.ev.length);
  const domRole = dom ? G.roles[[...G.skills[dom].roles][0]].org : "";
  const lead = m.reqs.some((r) => ["leadership", "mentoring"].includes(r.id) && r.status !== "missing") || /lead|mentor/i.test(G.cv.summary);
  const cert = G.cv.certs.find((c) => /expert|architect/i.test(c.name))?.name || G.cv.certs[0]?.name || "";
  return { years: `${G.totalYears}+ years`, proven_for_this_job: proven, related_capabilities: related,
    domain: dom ? `${label(dom)} at ${domRole}` : "", leads_and_mentors: lead, certification: cert,
    current_role: G.roles.find((r) => r.current) ? `${G.roles.find((r) => r.current)!.role} at ${G.roles.find((r) => r.current)!.org}` : "" };
}
export function draftSummary(G: Graph, job: Job, m: Match) {
  if (m.verdict === "skip") return G.cv.summary;
  const f = summaryFacts(G, job, m);
  const dom = job.domains.find((d) => G.skills[d]?.ev.length);
  const domRole = dom ? G.roles[[...G.skills[dom].roles][0]].org : "";
  const tools = f.proven_for_this_job.filter((t) => !["python", "sql", "azure", "etl / data pipelines", "automation"].includes(t.toLowerCase())).slice(0, 4);
  return `${job.seniority === "lead" ? "Senior data engineer and Azure architect" : "Senior Data Engineer"} with ${f.years} building data platforms on Azure${tools.length ? ` with ${andList(tools)}` : ""}.${f.related_capabilities.length ? ` Hands-on with ${andList(f.related_capabilities.slice(0, 2))}.` : ""}${dom ? ` Recent ${label(dom).toLowerCase()} experience at ${domRole}.` : ""}${f.leads_and_mentors ? " Leads and mentors engineers and works directly with product owners and stakeholders." : ""}${f.certification ? ` Microsoft ${f.certification.replace(/^Microsoft\s+/i, "")}.` : ""}`;
}

export interface LineOut { id: string; orig: string; text: string; source: "ai" | "original"; rejected?: string; flagged?: string }
export interface Tailored {
  cv: CvData; title: string; summary: string; summarySource: "ai" | "draft"; summaryRejected?: string;
  lines: Record<string, LineOut>; critic: Record<string, unknown> | null;
  ats: { before: number; after: number; miss: string[]; hit?: string[]; added?: string[]; total?: number }; checks: [boolean, string][];
}

export async function writeCv(G: Graph, job: Job, m: Match, sel: Selection, ai: boolean, usage: Usage): Promise<Tailored> {
  const byId = Object.fromEntries(G.ach.map((a) => [a.id, a]));
  const lines: Record<string, LineOut> = {};
  sel.picked.forEach((id) => (lines[id] = { id, orig: byId[id].text, text: byId[id].text, source: "original" }));
  const title = draftTitle(G, job, m);
  let summary = draftSummary(G, job, m), summarySource: Tailored["summarySource"] = "draft", summaryRejected: string | undefined;
  let critic: Record<string, unknown> | null = null;
  const allowedFor = (id: string) => {
    const s = new Set(byId[id].tags);
    sel.log[id].serves.forEach((x) => s.add(x));
    return s;
  };

  if (ai && m.verdict !== "skip") {
    const useTerms = (id: string) => sel.log[id].serves.map((s) => m.reqs.find((r) => r.id === s)?.alias).filter(Boolean);
    const never = m.reqs.filter((r) => r.status === "missing").map((r) => r.alias);
    const payload = {
      job: { title: job.title, seniority: job.seniority, top_requirements: m.reqs.filter((r) => r.imp === "must").map((r) => r.alias),
        responsibilities: [...new Set(m.reqs.filter((r) => r.status !== "missing").map((r) => r.line.trim()).filter((l) => l.length > 12))].slice(0, 14).map((l) => l.slice(0, 220)) },
      summary_facts: summaryFacts(G, job, m), never_mention: never,
      lines: sel.picked.map((id) => ({ id, role: `${G.roles[byId[id].ri].role} · ${G.roles[byId[id].ri].org}`, text: byId[id].text, use_terms: useTerms(id) })),
    };
    try {
      const out = await callJson(MODELS.writer(), WRITER, JSON.stringify(payload), 3000, usage, 0.3);
      const got = Array.isArray(out.lines) ? (out.lines as { id?: string; text?: string }[]) : [];
      for (const g of got) {
        const id = String(g.id || ""); const cand = String(g.text || "").trim();
        if (!lines[id]) continue;
        const why = guardLine(lines[id].orig, cand, allowedFor(id), job);
        if (why) lines[id].rejected = why; else { lines[id].text = cand; lines[id].source = "ai"; }
      }
      const s = String(out.summary || "").trim();
      if (s) {
        const allowed = new Set<string>([...Object.keys(G.skills), ...m.reqs.filter((r) => r.status !== "missing").map((r) => r.id)]);
        const sumNums = new Set([...numbersIn(G.cv.summary), `${G.totalYears}+`, `${G.totalYears}`, "10+"]);
        const badNum = numbersIn(s).find((n) => !sumNums.has(n));
        const badSkill = [...tag(s)].find((x) => !allowed.has(x) && SK[x].cat !== "domain" && x !== "automation");
        const cl = CLICHES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(s));
        summaryRejected = badNum ? `new number “${badNum}”` : badSkill ? `skill not in your graph “${label(badSkill)}”` : cl ? `cliché “${cl}”` : s.length > 900 ? "too long" : undefined;
        if (!summaryRejected) { summary = s; summarySource = "ai"; }
      }
    } catch (e) { console.error("[engine] writer failed:", e); }

    // recruiter critic: lines it calls inflated go back to the original wording
    try {
      const draft = renderText(title, summary, G, sel, lines);
      critic = await callJson(MODELS.fast(), CRITIC, `JOB:\n${job.text.slice(0, 6000)}\n\nCV (line ids in brackets):\n${draft}`, 900, usage);
      const infl = Array.isArray(critic.inflated) ? (critic.inflated as { id?: string; reason?: string }[]) : [];
      for (const f of infl) { const id = String(f.id || "").replace(/[[\]]/g, ""); if (lines[id] && lines[id].source === "ai") { lines[id].flagged = String(f.reason || "flagged"); lines[id].text = lines[id].orig; lines[id].source = "original"; } }
    } catch (e) { console.error("[engine] critic failed:", e); }
  }

  const cv = buildCvData(G, job, m, sel, lines, title, summary);
  const before = atsCoverage(job, G.text), afterA = atsCoverage(job, plain(cv));
  const show = (k: string) => { const r = job.reqs.find((x) => x.alias === k); return r && !r.unknown ? spell(r.id, k) : k; };
  return { cv, title, summary, summarySource, summaryRejected, lines, critic,
    ats: { before: before.pct, after: afterA.pct, miss: afterA.miss.map(show), hit: afterA.hit.map(show), added: afterA.hit.filter((k) => !before.hit.includes(k)).map(show), total: afterA.total }, checks: recruiterChecks(G, job, m, cv) };
}

function renderText(title: string, summary: string, G: Graph, sel: Selection, lines: Record<string, LineOut>) {
  return [title, summary, ...G.roles.flatMap((r, ri) => [`${r.role} — ${r.org} (${r.when})`, ...sel.byRole[ri].map((id) => `[${id}] ${lines[id].text}`)])].join("\n");
}
const plain = (cv: CvData) => [cv.title, cv.summary, ...cv.jobs.flatMap((j) => j.bullets), ...cv.skills.flatMap((s) => s.items), ...cv.certs.map((c) => c.name)].join(" \n ");

function buildCvData(G: Graph, job: Job, m: Match, sel: Selection, lines: Record<string, LineOut>, title: string, summary: string): CvData {
  const want = new Set(m.reqs.filter((r) => r.status !== "missing").map((r) => r.id));
  const skills = G.cv.skills
    .map((g) => {
      const s = g.items.map((it) => ({ it, hit: [...tag(it)].some((x) => want.has(x)) }));
      return { label: g.label, items: [...s.filter((x) => x.hit), ...s.filter((x) => !x.hit)].map((x) => x.it), n: s.filter((x) => x.hit).length };
    })
    .sort((a, b) => b.n - a.n).map(({ label: l, items }) => ({ label: l, items }));
  // "Key skills for this role": the job's own words for things your career proves (an ATS matches words)
  const have = (G.cv.skills.flatMap((g) => g.items).join(" | ") + " " + G.cv.title).toLowerCase();
    const key = [...new Set(m.reqs.filter((r) => !r.unknown && (r.status === "strong" || r.status === "related") && SK[r.id]?.cat !== "domain")
    .sort((a, b) => (a.imp === b.imp ? b.s - a.s : a.imp === "must" ? -1 : 1)).map((r) => spell(r.id, r.alias.trim())))]
    .filter((a) => a.length > 1 && !have.includes(a.toLowerCase())).slice(0, 12);
  if (key.length) skills.unshift({ label: "Key skills for this role", items: key });
  return {
    ...G.cv, title, summary, skills,
    jobs: G.roles.map((r, ri) => ({
      ...(G.cv.jobs[ri] && !r.virtual ? G.cv.jobs[ri] : { when: "", role: r.role, org: r.org, location: "" }),
      bullets: (sel.byRole[ri] || []).map((id) => lines[id].text),
    })).filter((j) => j.bullets.length),
  };
}

/** the dictionary's spelling when the job's word is part of it ("etl" → "ETL", "ci/cd" → "CI/CD"), else first letter up */
function spell(id: string, al: string) {
  const lab = SK[id]?.label || "", i = lab.toLowerCase().indexOf(al.toLowerCase());
  const x = i >= 0 ? lab.slice(i, i + al.length) : al;
  return x === x.toLowerCase() ? x[0].toUpperCase() + x.slice(1) : x;
}

export function recruiterChecks(G: Graph, job: Job, m: Match, cv: CvData): [boolean, string][] {
  const firstThird = `${cv.title} ${cv.summary} ${(cv.jobs[0]?.bullets || []).join(" ")}`.toLowerCase();
  const top3 = m.reqs.filter((r) => r.imp === "must" && r.status === "strong" && !r.unknown).slice(0, 3);
  const lines = cv.jobs.reduce((n, j) => n + j.bullets.length, 0);
  return [
    [job.title.split(/\s+/).some((w) => w.length > 3 && cv.title.toLowerCase().includes(w.toLowerCase())), "Title line matches the job title"],
    [/\d+\+?\s*years/i.test(cv.summary), "Years of experience visible in 2 seconds"],
    [top3.every((r) => SK[r.id].re.some((x) => x.test(firstThird))), "Top 3 must-haves in the top third of page 1"],
    [!job.domains.length || job.domains.some((d) => SK[d]?.re.some((x) => x.test(cv.summary))) || !job.domains.some((d) => G.skills[d]?.ev.length), "Domain experience stated up front"],
    [lines <= 20, "Fits 2 pages"],
  ];
}
