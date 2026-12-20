// -----------------------------------------------------------------------------
// CV Engine · "Close the gaps"
// Turns every weak spot of a job into one question, so the engine stops guessing:
//   ask    a named tool your CV never mentions        -> yes / a little / no
//   proof  a skill listed without a project line      -> where + what
//   judge  the AI found an EXACT quote in your CV     -> accept / reject (code verifies the quote)
//   learn  a term the dictionary doesn't know         -> approve the AI's mapping / ignore
// Your answers become facts in the engine's memory. They change only the tailored
// CV of an application — never your public /cv or your CV draft.
// -----------------------------------------------------------------------------

import { CATS, CONCEPTS, SK, label, tag, type LearnedTerm } from "./dictionary";
import type { Graph } from "./graph";
import type { Imp, Job } from "./reader";
import type { Match } from "./match";
import { DRAFT, JUDGE, LEARN, MODELS, callJson, type Usage } from "./ai";
import { CLICHES, numbersIn } from "./writer";

export interface GapItem {
  key: string; term: string; imp: Imp; kind: "ask" | "proof" | "judge" | "learn"; q: string;
  quote?: string; achId?: string; from?: string;
  suggest?: { label: string; mapsTo?: string; cat: string; related: string[] }; seen?: number;
}
export interface Remembered { key: string; term: string; memo: string; why: string }

const norm = (s: string) => s.toLowerCase().replace(/[“”"'’]/g, "").replace(/\s+/g, " ").trim();

export async function buildGaps(
  G: Graph, job: Job, m: Match,
  opts: { ai: boolean; usage: Usage; learned: LearnedTerm[]; unknownSeen: Record<string, number> },
): Promise<{ items: GapItem[]; remembered: Remembered[] }> {
  const remembered: Remembered[] = m.reqs.filter((r) => r.memo).map((r) => ({ key: r.id, term: r.alias, memo: r.memo!, why: r.why }));
  const items: GapItem[] = [];
  const judgeCands: typeof m.reqs = [];
  const decided = new Set(opts.learned.map((t) => t.term.toLowerCase()));
  for (const r of m.reqs) {
    if (r.memo) continue;
    if (r.status === "listed") items.push({ key: r.id, term: r.alias, imp: r.imp, kind: "proof", q: `“${r.alias}” is on your CV, but no job line proves it. Where did you use it?` });
    else if (r.status === "missing" && !r.unknown && !CONCEPTS.has(r.id)) items.push({ key: r.id, term: r.alias, imp: r.imp, kind: "ask", q: `This job needs ${r.alias}. Have you used it?` });
    else if (r.status === "missing" || (r.status === "related" && r.imp === "must" && CONCEPTS.has(r.id))) judgeCands.push(r);
  }

  // evidence judge: the AI must return an exact quote; code checks it really is in your CV
  const judged = new Set<string>();
  if (opts.ai && judgeCands.length) {
    try {
      const lines = G.ach.filter((a) => !a.fact).map((a) => ({ id: a.id, text: a.text }));
      const out = await callJson(MODELS.fast(), JUDGE, JSON.stringify({ requirements: judgeCands.map((r) => r.alias), cv_lines: lines }), 1400, opts.usage);
      for (const res of (Array.isArray(out.results) ? out.results : []) as { term?: string; line_id?: string; quote?: string }[]) {
        const r = judgeCands.find((x) => norm(x.alias) === norm(String(res.term || "")));
        const a = G.ach.find((x) => x.id === String(res.line_id || ""));
        const quote = String(res.quote || "").trim();
        if (!r || !a || quote.split(/\s+/).length < 4 || !norm(a.text).includes(norm(quote))) continue; // not verifiable -> not evidence
        judged.add(r.id);
        items.push({ key: r.id, term: r.alias, imp: r.imp, kind: "judge", quote: a.text, achId: a.id, from: `${G.roles[a.ri].org} · ${G.roles[a.ri].when}`,
          q: r.unknown ? `“${r.alias}” isn't a tool, so no dictionary has it. The AI found this line in your CV:` : `${label(r.id)} has no line of its own, but the AI found this in your CV:` });
      }
    } catch (e) { console.error("[engine] judge failed:", e); }
  }
  for (const r of judgeCands) if (!judged.has(r.id) && r.status === "missing")
    items.push({ key: r.id, term: r.alias, imp: r.imp, kind: "ask", q: r.unknown ? `This job asks for “${r.alias}”. Do you have experience with it?` : `This job needs ${label(r.id).toLowerCase()}. Have you done this?` });

  // dictionary learning: suggestions for terms the dictionary doesn't know
  const fresh = m.reqs.filter((r) => r.unknown && !decided.has(r.alias.toLowerCase()));
  if (fresh.length) {
    let sugg: Record<string, GapItem["suggest"]> = {};
    if (opts.ai) {
      try {
        const known = Object.values(SK).filter((s) => s.cat !== "unknown" && !s.id.startsWith("?")).map((s) => `${s.id}=${s.label}`).join("; ");
        const out = await callJson(MODELS.fast(), LEARN, JSON.stringify({ existing_skills: known, new_terms: fresh.map((r) => r.alias) }), 1200, opts.usage);
        for (const t of (Array.isArray(out.terms) ? out.terms : []) as { term?: string; label?: string; maps_to?: string; category?: string; related?: string[] }[]) {
          const term = String(t.term || "");
          const mapsTo = t.maps_to && SK[t.maps_to] && SK[t.maps_to].cat !== "unknown" ? t.maps_to : undefined;
          const cat = CATS.includes(t.category as never) ? String(t.category) : "other";
          sugg[norm(term)] = { label: String(t.label || term).slice(0, 60), mapsTo, cat, related: (t.related || []).filter((x) => SK[x] && SK[x].cat !== "unknown").slice(0, 3) };
        }
      } catch (e) { console.error("[engine] learn failed:", e); sugg = {}; }
    }
    for (const r of fresh)
      items.push({ key: r.id, term: r.alias, imp: r.imp, kind: "learn", q: "New term for the dictionary. Where does it belong?",
        suggest: sugg[norm(r.alias)] || { label: r.alias, cat: "other", related: [] }, seen: opts.unknownSeen[r.alias.toLowerCase()] || 1 });
  }
  const order = { ask: 0, proof: 1, judge: 2, learn: 3 };
  items.sort((a, b) => (a.imp === b.imp ? 0 : a.imp === "must" ? -1 : 1) || order[a.kind] - order[b.kind]);
  return { items: items.slice(0, 16), remembered };
}

/** your rough notes -> one CV line each (AI), every line checked by code */
export async function draftLines(
  answers: { key: string; term: string; org: string; notes: string; v: "yes" | "little" }[], ai: boolean, usage: Usage,
): Promise<{ key: string; line: string; source: "ai" | "notes"; rejected?: string }[]> {
  const fallback = (n: string) => { const t = n.trim().replace(/\s+/g, " "); return (t.charAt(0).toUpperCase() + t.slice(1)).replace(/[.\s]*$/, "."); };
  const out = answers.map((a) => ({ key: a.key, line: fallback(a.notes), source: "notes" as "ai" | "notes", rejected: undefined as string | undefined }));
  if (!ai || !answers.length) return out;
  try {
    const res = await callJson(MODELS.writer(), DRAFT, JSON.stringify({ items: answers.map((a) => ({ key: a.key, skill: a.term, where: a.org, level: a.v === "little" ? "a little" : "hands-on", notes: a.notes })) }), 1500, usage, 0.3);
    for (const r of (Array.isArray(res.lines) ? res.lines : []) as { key?: string; line?: string }[]) {
      const i = out.findIndex((o) => o.key === String(r.key || ""));
      if (i < 0) continue;
      const a = answers[i], cand = String(r.line || "").trim();
      const allowed = new Set([...tag(a.notes), ...tag(a.term), ...(a.key.startsWith("?") ? [] : [a.key])]);
      const nums = new Set(numbersIn(a.notes));
      const why = !cand || cand.length > 260 ? "length"
        : numbersIn(cand).find((n) => !nums.has(n)) ? "added a number"
        : [...tag(cand)].find((s) => !allowed.has(s) && SK[s].cat !== "domain" && s !== "automation") ? "added a skill you didn't mention"
        : CLICHES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(cand)) ? "cliché" : null;
      if (why) out[i].rejected = why; else { out[i].line = cand; out[i].source = "ai"; }
    }
  } catch (e) { console.error("[engine] draft failed:", e); }
  return out;
}
