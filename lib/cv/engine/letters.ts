// -----------------------------------------------------------------------------
// CV Engine · cover letter + motivation letter
// 1) PLAN by code: stories = metric-backed selected lines covering must-haves,
//    one per role, career order; top requirements; honest main gap.
// 2) AI writes paragraph by paragraph from those facts only.
// 3) CODE checks: numbers, skills (gaps only in the gap paragraph), clichés,
//    one-page length. Fails -> one retry with the reasons -> else the draft.
// -----------------------------------------------------------------------------

import { CONCEPTS, GENERIC, SK, label, tag } from "./dictionary";
import type { Graph } from "./graph";
import type { Job } from "./reader";
import type { Match, Selection } from "./match";
import { CLICHES, numbersIn } from "./writer";
import { LETTER, MODELS, callJson, type Usage } from "./ai";

export type LetterType = "cover" | "motivation";
export interface Para { key: string; text: string; why: string }
export interface Letter { type: LetterType; paras: Para[]; checks: [boolean, string][]; source: "ai" | "draft"; words: number; rejected?: string[] }

export const RANGE: Record<LetterType, [number, number]> = { cover: [250, 350], motivation: [350, 500] };
const andList = (a: string[]) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.slice(-1) : a.join(""));
const lcFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const nm = (s: string) => (CONCEPTS.has(s) ? label(s).toLowerCase().replace(/ \/.*$/, "") : label(s));

export function letterPlan(G: Graph, job: Job, m: Match, sel: Selection) {
  const must = m.reqs.filter((r) => r.imp === "must");
  const isMust = (id: string) => must.some((r) => r.id === id && r.status !== "missing");
  const ach = Object.fromEntries(G.ach.map((a) => [a.id, a]));
  const sc = (x: { a: typeof G.ach[number]; serve: string[] }) => Math.min(x.serve.length, 3) + (x.a.metric ? 1.2 : 0) - x.a.ri * 0.6;
  const pool = sel.picked.map((id) => ({ a: ach[id], serve: sel.log[id].serves.filter(isMust) })).filter((x) => x.serve.length).sort((x, y) => sc(y) - sc(x));
  const stories: typeof pool = [], used = new Set<number>(), covered = new Set<string>();
  for (const x of pool) {
    if (stories.length >= 3) break;
    if (used.has(x.a.ri)) continue;
    if (stories.length && x.serve.every((s) => covered.has(s))) continue;
    stories.push(x); used.add(x.a.ri); x.serve.forEach((s) => covered.add(s));
  }
  stories.sort((x, y) => x.a.ri - y.a.ri);
  const strongM = must.filter((r) => r.status === "strong" && !r.unknown);
  const top = [...strongM.filter((r) => !GENERIC.includes(r.id) && !CONCEPTS.has(r.id)), ...strongM.filter((r) => CONCEPTS.has(r.id) && !GENERIC.includes(r.id)), ...strongM.filter((r) => GENERIC.includes(r.id))]
    .map((r) => nm(r.id)).slice(0, 3);
  const gap = must.find((r) => r.status === "missing");
  const dom = job.domains.find((d) => G.skills[d]?.ev.length);
  const lead = m.reqs.some((r) => ["leadership", "mentoring"].includes(r.id) && r.status !== "missing");
  return { stories, top, gap, closest: gap?.closest ? label(gap.closest) : null, dom, domRole: dom ? G.roles[[...G.skills[dom].roles][0]].org : null, lead };
}

function draftParas(type: LetterType, G: Graph, job: Job, P: ReturnType<typeof letterPlan>): Para[] {
  const co = job.company, at = co ? ` at ${co}` : "", sig = `Kind regards,\n${G.cv.name}`;
  const story = (x: (typeof P.stories)[number], lead: string) =>
    `${lead}${G.roles[x.a.ri].org}, I ${lcFirst(x.a.text).replace(/\.$/, "")}.`;
  const lead0 = (x: (typeof P.stories)[number]) => (G.roles[x.a.ri].current ? "In my current role at " : "At ");
  const out: Para[] = [{ key: "greeting", text: `Dear Hiring Team${at},`, why: "Addressed to the company the job names." }];
  if (type === "cover") {
    out.push({ key: "hook", text: `I'm applying for the ${job.title} role${at}. You're looking for strength in ${andList(P.top)}, and that is the core of my last ${G.totalYears} years of work.`, why: `Opens with the job title and its top must-haves (${P.top.join(", ")}).` });
    P.stories.forEach((x, i) => out.push({ key: "proof", text: story(x, i === 0 ? lead0(x) : i === 1 ? "Before that, at " : "Earlier, at "), why: `Covers ${x.serve.map(label).join(", ")}. Source: ${G.roles[x.a.ri].org}.` }));
    out.push({ key: "fit", text: `${G.cv.certs[0] ? `I hold the ${G.cv.certs[0].name} certification` : "I bring"}${P.dom ? `, and my work at ${P.domRole} gave me hands-on ${label(P.dom).toLowerCase()} experience` : ""}.${P.lead ? " I also lead and mentor engineers." : ""}`, why: "Certification, domain and leadership from your graph." });
    if (P.gap) out.push({ key: "gap", text: `${P.gap.alias} would be new for me in production${P.closest ? `; my closest experience is ${P.closest}` : ""}.`, why: "The main gap, stated honestly." });
    out.push({ key: "close", text: `I'd welcome a conversation about how I can help${co ? " " + co : " your team"} with ${andList(P.top.slice(0, 2)) || "your data platform"}.\n\n${sig}`, why: "Short, specific close." });
  } else {
    out.push({ key: "why_role", text: `The ${job.title} role brings together ${andList(P.top)}, which is exactly the work I want to keep growing in after ${G.totalYears} years in data engineering.`, why: "Ties the role's must-haves to your direction." });
    out.push({ key: "bring", text: P.stories.map((x, i) => story(x, [lead0(x), "Before that, at ", "Earlier, at "][i])).join(" "), why: "Stories picked by the selection algorithm." });
    out.push({ key: "growth", text: P.gap ? `${P.gap.alias} would be new for me; ${P.closest ? `I'd build on my ${P.closest} experience and ` : "I'd "}make it an early focus.` : "I keep developing on the architecture side, which is where I want to take my career next.", why: P.gap ? "Names the gap before the interviewer does." : "Career direction." });
    out.push({ key: "close", text: `I'd be glad to talk about how I can contribute${co ? " to " + co : ""}. Thank you for your time and consideration.\n\n${sig}`, why: "Polite European-style close." });
  }
  return out;
}

function checkLetter(type: LetterType, paras: Para[], G: Graph, job: Job, m: Match): { checks: [boolean, string][]; bad: string[]; words: number } {
  const txt = paras.map((p) => p.text).join(" ");
  const words = txt.split(/\s+/).filter(Boolean).length;
  const [lo, hi] = RANGE[type];
  const bad: string[] = [];
  const okNums = new Set([...numbersIn(G.text), `${G.totalYears}`, `${G.totalYears}+`, "10+", ...numbersIn(job.text)]);
  const badNum = numbersIn(txt).find((n) => !okNums.has(n));
  if (badNum) bad.push(`number “${badNum}” is not in the CV`);
  const missing = new Set(m.reqs.filter((r) => r.status === "missing").map((r) => r.id));
  paras.forEach((p) => {
    if (p.key === "gap" || p.key === "growth") return;
    const claimed = [...tag(p.text)].find((s) => missing.has(s));
    if (claimed) bad.push(`claims ${label(claimed)} outside the gap paragraph`);
  });
  let scan = txt.toLowerCase();
  G.roles.forEach((r) => (scan = scan.split(r.org.toLowerCase()).join(" ")));
  if (job.company) scan = scan.split(job.company.toLowerCase()).join(" ");
  // a word that is already in your own CV line is yours, not a letter cliché
  const cvLow = G.text.toLowerCase();
  const cl = CLICHES.filter((c) => new RegExp(`\\b${c}\\b`).test(scan) && !new RegExp(`\\b${c}\\b`).test(cvLow));
  if (cl.length) bad.push(`clichés: ${cl.join(", ")}`);
  if (words < lo - 40 || words > hi + 40) bad.push(`${words} words (one page = ${lo}–${hi})`);
  return {
    words, bad,
    checks: [
      [!badNum && !bad.some((b) => b.startsWith("claims")), "Every claim traced to your career graph"],
      [!!job.company || type === "cover", job.company ? "Company and role named" : "Role named (no company in the job text)"],
      [!cl.length, cl.length ? `Clichés found: ${cl.join(", ")}` : "No clichés"],
      [words >= lo && words <= hi, `${words} words · one A4 page = ${lo}–${hi}`],
    ],
  };
}

export async function writeLetter(type: LetterType, G: Graph, job: Job, m: Match, sel: Selection, ai: boolean, usage: Usage, lang: "English" | "Dutch" = "English"): Promise<Letter> {
  const P = letterPlan(G, job, m, sel);
  const draft = draftParas(type, G, job, P);
  if (!ai) { const c = checkLetter(type, draft, G, job, m); return { type, paras: draft, checks: c.checks, source: "draft", words: c.words }; }
  const [lo, hi] = RANGE[type];
  const facts = {
    candidate: G.cv.name, job_title: job.title, company: job.company, years_experience: `${G.totalYears}+`,
    top_requirements_they_have: P.top,
    stories: P.stories.map((x) => ({ employer: G.roles[x.a.ri].org, when: G.roles[x.a.ri].when, current: G.roles[x.a.ri].current, fact: x.a.text, proves: x.serve.map((s) => m.reqs.find((r) => r.id === s)?.alias || label(s)) })),
    certification: G.cv.certs.map((c) => c.name).slice(0, 3),
    domain: P.dom ? `${label(P.dom)} at ${P.domRole}` : "", leads_and_mentors: P.lead,
    gaps: P.gap ? [{ skill: P.gap.alias, closest_experience: P.closest }] : [],
    company_context: job.text.slice(0, 2500),
  };
  const structure = type === "cover" ? "greeting, hook, proof (one per story), fit, " + (P.gap ? "gap, " : "") + "close"
    : "greeting, why_company (only if company_context gives real facts, else skip), why_role, bring, growth" + (P.gap ? " (include the gap here)" : "") + ", close";
  const sys = LETTER.replace("{TYPE}", type === "cover" ? "cover letter" : "motivation letter (Dutch/European style)").replace("{LANG}", lang)
    .replace("{LENGTH}", `Length: ${lo}-${hi} words in total, so it fits one A4 page.`).replace("{STRUCTURE}", structure);
  let rejected: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const user = JSON.stringify(facts) + (rejected.length ? `\n\nYour previous version was rejected by the checker: ${rejected.join("; ")}. Fix these.` : "");
      const out = await callJson(MODELS.writer(), sys, user, 1400, usage, 0.5);
      const paras: Para[] = (Array.isArray(out.paragraphs) ? out.paragraphs : []).map((p: { key?: string; text?: string }) => ({
        key: String(p.key || "para"), text: String(p.text || "").trim(), why: whyFor(String(p.key || ""), P),
      })).filter((p: Para) => p.text);
      if (!paras.length) throw new Error("empty letter");
      const c = checkLetter(type, paras, G, job, m);
      const hard = c.bad.filter((b) => !b.includes("words"));
      if (!hard.length) return { type, paras, checks: c.checks, source: "ai", words: c.words, rejected: c.bad.length ? c.bad : undefined };
      rejected = c.bad;
    } catch (e) { console.error("[engine] letter failed:", e); break; }
  }
  const c = checkLetter(type, draft, G, job, m);
  return { type, paras: draft, checks: c.checks, source: "draft", words: c.words, rejected };
}

function whyFor(key: string, P: ReturnType<typeof letterPlan>) {
  const w: Record<string, string> = {
    greeting: "Addressed to the company the job names.",
    hook: `Opens with the job title and its top must-haves: ${P.top.join(", ")}.`,
    proof: `A story chosen by the selection algorithm: real line from your CV that proves a must-have.`,
    fit: "Certification, domain and leadership, all from your career graph.",
    gap: "Your main gap, stated honestly so it doesn't surprise anyone in the interview.",
    why_company: "Only facts the job text itself states about the company.",
    why_role: "Ties the role's must-haves to your career direction.",
    bring: `${P.stories.length} stories from your CV, most recent first.`,
    growth: P.gap ? "Names the gap before the interviewer does." : "Your career direction.",
    close: "Short, specific close.",
  };
  return w[key] || "Written from your career graph facts only.";
}
