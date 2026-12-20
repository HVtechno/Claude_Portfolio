// -----------------------------------------------------------------------------
// CV Engine · career graph
// The published CV turned into facts: role -> achievements -> skills, with
// years and recency computed from the dates (never guessed).
// Rebuilt from the CV on every request, so publishing in the editor updates it.
// -----------------------------------------------------------------------------

import type { CvData } from "../types";
import { ORG_DOMAINS, tag } from "./dictionary";

export interface YM { y: number; m: number }
export interface Role {
  ri: number; org: string; role: string; when: string; loc: string;
  start: YM | null; end: YM | null; current: boolean; mo: number; virtual?: boolean;
}
export interface Ach { id: string; ri: number; bi: number; text: string; tags: Set<string>; metric: boolean; fact?: string; light?: boolean }

/** an answer you gave in "Close the gaps" (never written to your CV) */
export interface Fact {
  key: string;            // dictionary skill id, or "?term" for terms the dictionary doesn't know
  term: string;           // how the job wrote it
  kind: "ask" | "proof" | "judge";
  v: "yes" | "little" | "no" | "accept" | "reject";
  org?: string;           // where (a CV employer, or "Own projects")
  notes?: string;         // your own words
  line?: string;          // the CV line written from your words
  quote?: string;         // judge: the exact CV line you accepted as evidence
  achId?: string;
  at: string; job?: string;
}
export const OWN_PROJECTS = "Own projects";
export interface SkillNode {
  id: string; ev: string[]; listed: boolean; cert: boolean; months: number; lastEnd: number | null; roles: Set<number>;
}
export interface Graph {
  cv: CvData; roles: Role[]; ach: Ach[]; skills: Record<string, SkillNode>; totalYears: number; now: YM; text: string;
  accepted: Record<string, string>; declined: Set<string>;
}

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function nowYM(d = new Date()): YM {
  return { y: d.getFullYear(), m: d.getMonth() + 1 };
}
function parsePoint(s: string, now: YM): YM | null {
  if (/present|now|current|heden/i.test(s)) return { ...now };
  const m = s.match(/([A-Za-z]{3,})\.?\s+(\d{4})/);
  if (m && MON[m[1].slice(0, 3).toLowerCase()]) return { y: +m[2], m: MON[m[1].slice(0, 3).toLowerCase()] };
  const y = s.match(/(\d{4})/);
  return y ? { y: +y[1], m: 1 } : null;
}
export function parseWhen(w: string, now: YM) {
  const [a = "", b = ""] = w.split(/\s+[–—-]\s+|[–—]/).map((x) => x.trim());
  const start = parsePoint(a, now);
  const end = b ? parsePoint(b, now) : start;
  return { start, end, current: /present|now|current|heden/i.test(b) };
}
export const months = (a: YM, b: YM) => (b.y - a.y) * 12 + (b.m - a.m) + 1;

export function cvPlainText(cv: CvData) {
  return [
    cv.title, cv.summary,
    ...cv.jobs.flatMap((j) => [j.role, j.org, ...j.bullets]),
    ...cv.skills.flatMap((s) => s.items),
    ...cv.certs.map((c) => `${c.name} ${c.meta}`),
    ...cv.education.map((e) => `${e.name} ${e.meta}`),
  ].join(" \n ");
}

export function buildGraph(cv: CvData, now = nowYM(), facts: Fact[] = []): Graph {
  const G: Graph = { cv, roles: [], ach: [], skills: {}, totalYears: 0, now, text: cvPlainText(cv), accepted: {}, declined: new Set() };
  const touch = (id: string) =>
    G.skills[id] || (G.skills[id] = { id, ev: [], listed: false, cert: false, months: 0, lastEnd: null, roles: new Set() });

  cv.jobs.forEach((j, ri) => {
    const w = parseWhen(j.when || "", now);
    const mo = w.start && w.end ? Math.max(1, months(w.start, w.end)) : 0;
    G.roles.push({ ri, org: j.org, role: j.role, when: j.when, loc: j.location || "", start: w.start, end: w.end, current: w.current, mo });
    const orgDomains = ORG_DOMAINS.filter(([re]) => re.test(j.org)).map(([, d]) => d);
    j.bullets.filter((b) => b.trim()).forEach((t, bi) => {
      const tags = tag(t);
      orgDomains.forEach((d) => tags.add(d));
      const a: Ach = { id: `${ri}.${bi}`, ri, bi, text: t, tags, metric: /\d+\s*%|\d+\+|\d+x\b/i.test(t) };
      G.ach.push(a);
      tags.forEach((s) => {
        const n = touch(s);
        n.ev.push(a.id);
        if (!n.roles.has(ri)) { n.roles.add(ri); n.months += mo; }
        if (w.end) { const end = w.end.y * 12 + w.end.m; if (!n.lastEnd || end > n.lastEnd) n.lastEnd = end; }
      });
    });
  });
  cv.skills.forEach((g) => g.items.forEach((it) => tag(it).forEach((s) => (touch(s).listed = true))));
  tag(cv.summary || "").forEach((s) => (touch(s).listed = true));
  tag(cv.title || "").forEach((s) => (touch(s).listed = true));
  cv.certs.forEach((c) => tag(`${c.name} ${/azure|microsoft/i.test(c.name) ? "azure" : ""}`).forEach((s) => (touch(s).cert = true)));
  if (cv.certs.some((c) => /architect/i.test(c.name))) touch("architecture").cert = true;

  applyFacts(G, facts, touch);

  const starts = G.roles.filter((r) => !r.virtual).map((r) => r.start).filter(Boolean) as YM[];
  if (starts.length) {
    const first = starts.reduce((a, b) => (a.y * 12 + a.m <= b.y * 12 + b.m ? a : b));
    G.totalYears = Math.floor(months(first, now) / 12);
  }
  return G;
}

/** your answers become extra facts in the graph — the CV itself is never changed */
function applyFacts(G: Graph, facts: Fact[], touch: (id: string) => SkillNode) {
  for (const f0 of facts) {
    // a term answered before it was in the dictionary resolves to its dictionary id once learned
    const f = f0.key.startsWith("?") && tag(f0.term).size ? { ...f0, key: [...tag(f0.term)][0] } : f0;
    if (f.v === "no" || f.v === "reject") { G.declined.add(f.key); continue; }
    if (f.v === "accept") {
      const a = G.ach.find((x) => x.id === f.achId) || G.ach.find((x) => f.quote && x.text.toLowerCase().includes(f.quote.toLowerCase().slice(0, 60)));
      if (!a) continue; // the quoted line is no longer on the CV
      G.accepted[f.key] = a.text;
      if (!f.key.startsWith("?") && !a.tags.has(f.key)) {
        a.tags.add(f.key);
        const n = touch(f.key), r = G.roles[a.ri];
        n.ev.push(a.id);
        if (!n.roles.has(a.ri)) { n.roles.add(a.ri); n.months += r.mo; }
        if (r.end) { const end = r.end.y * 12 + r.end.m; if (!n.lastEnd || end > n.lastEnd) n.lastEnd = end; }
      }
      continue;
    }
    if (!f.line) continue;
    let ri = G.roles.findIndex((r) => !r.virtual && f.org && r.org.toLowerCase() === f.org.toLowerCase());
    if (ri < 0) {
      ri = G.roles.findIndex((r) => r.virtual);
      if (ri < 0) {
        ri = G.roles.length;
        G.roles.push({ ri, org: OWN_PROJECTS, role: "Independent projects", when: "Ongoing", loc: "", start: null, end: { ...G.now }, current: true, mo: 0, virtual: true });
      }
    }
    const r = G.roles[ri];
    const tags = tag(f.line);
    if (!f.key.startsWith("?")) tags.add(f.key);
    const a: Ach = { id: `f.${f.key.replace(/[^a-z0-9]+/gi, "_")}`, ri, bi: 900 + G.ach.length, text: f.line, tags, metric: /\d+\s*%|\d+\+|\d+x\b/i.test(f.line), fact: f.key, light: f.v === "little" };
    G.ach.push(a);
    if (f.key.startsWith("?")) G.accepted[f.key] = f.line;
    tags.forEach((s) => {
      const n = touch(s);
      n.ev.push(a.id);
      if (!n.roles.has(ri)) { n.roles.add(ri); n.months += r.mo; }
      if (r.end) { const end = r.end.y * 12 + r.end.m; if (!n.lastEnd || end > n.lastEnd) n.lastEnd = end; }
    });
  }
}

/** compact, JSON-safe view for the "My skills" screen */
export function graphSummary(G: Graph) {
  return {
    roles: G.roles.length,
    achievements: G.ach.length,
    totalYears: G.totalYears,
    skills: Object.values(G.skills).map((n) => ({
      id: n.id, years: +(n.months / 12).toFixed(1), lines: n.ev.length, listed: n.listed, cert: n.cert,
      roles: [...n.roles].map((r) => G.roles[r].org),
      evidence: n.ev.map((e) => { const a = G.ach.find((x) => x.id === e)!; return { text: a.text, org: G.roles[a.ri].org, when: G.roles[a.ri].when }; }),
    })),
  };
}
