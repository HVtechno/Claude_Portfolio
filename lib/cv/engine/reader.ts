// -----------------------------------------------------------------------------
// CV Engine · job reader
// readJobRules(): deterministic, offline (also the fallback when AI is off).
// mergeAiJob(): takes the AI reader's structured JSON and maps every term
// through the dictionary; terms it doesn't know stay as real requirements.
// -----------------------------------------------------------------------------

import { FAMILY, SK, TITLE_OK, hitAlias, provisional, tag } from "./dictionary";

export type Imp = "must" | "nice";
export interface Req { id: string; imp: Imp; alias: string; line: string; unknown?: boolean }
export interface Job {
  text: string; title: string; company: string; location: string;
  seniority: "junior" | "mid" | "senior" | "lead";
  yearsReq: number | null; family: string; famCounts: Record<string, number>;
  dutch: "required" | "preferred" | null; domains: string[]; reqs: Req[]; titleOk: boolean;
  source: "rules" | "ai";
}

const NICE_RE = /nice to have|nice-to-have|is a plus|are a plus|a plus|bonus|preferred|desirable|good to have|ideally|advantage|pré|pluspunt/i;
const STOP = new Set(
  ("a1 a2 b1 b2 c1 c2 hari harihara subramanian ganesh i you we our your us they he she it hi hello hey the a an and or of for to in on with at by from as is are be this that these those join build develop define own train deploy work plan support configure lead run use help strong experience knowledge nice plus bonus senior junior medior role team teams interested requirements responsibilities about what who why how years year months month contract full-time part-time hybrid remote office day days new great good excellent ideally must should will can may also more you'll we're let me i'm job position company client customers customer business technical background english minimum advanced expertise hands-on familiarity demonstrated understanding ability proven knowledge exposure proficiency design create ensure contribute collaborate optimize optimise integrate operationalize operationalise develop implement manage deliver drive enable support provide maintain lead build own we're you'll").split(" ")
);
const PLACES = /^(amsterdam|utrecht|rotterdam|the hague|den haag|eindhoven|leiden|delft|haarlem|netherlands|nl|europe|germany|berlin|london|prague|chennai|india|monday|friday)$/i;

function splitLines(text: string) {
  return text.split(/\n|(?<=[.!?])\s+(?=[A-Z•*\-])/).map((s) => s.replace(/^[\s•·*\-–—]+/, "").trim()).filter(Boolean);
}
function familyOf(ids: Set<string>) {
  const fam: Record<string, number> = {};
  for (const f in FAMILY) fam[f] = FAMILY[f].filter((s) => ids.has(s)).length;
  const best = Object.entries(fam).sort((a, b) => b[1] - a[1])[0];
  return { family: best && best[1] > 0 ? best[0] : "General", famCounts: fam };
}
function dutchNeed(text: string, mentioned: boolean): Job["dutch"] {
  const dutchPosting = (text.match(/\b(wij|je|jij|ervaring|met|een|zoeken|werkt|bent|vereiste)\b/gi) || []).length >= 6;
  if (dutchPosting || /vloeiend nederlands|nederlands.{0,20}vereist/i.test(text)) return "required";
  if (!mentioned) return null;
  const req = /(fluent|native|required|must)[^.\n]{0,30}dutch|dutch[^.\n]{0,30}(fluent|native|required|mandatory|c1|b2)/i.test(text);
  const pref = /dutch[^.\n]{0,40}(preferred|plus|nice|bonus|advantage)/i.test(text);
  return req && !pref ? "required" : "preferred";
}
function seniorityOf(s: string): Job["seniority"] {
  return /\b(lead|principal|head of|staff|architect)\b/i.test(s) ? "lead" : /\bsenior|sr\.?\b/i.test(s) ? "senior" : /\bjunior|graduate|entry|trainee\b/i.test(s) ? "junior" : "mid";
}

export function readJobRules(text: string): Job {
  const lines = splitLines(text);
  const reqs: Record<string, Req> = {};
  let niceSection = false;
  lines.forEach((l) => {
    const heading = /:$/.test(l) || (l.length < 40 && !/[.]/.test(l));
    if (heading) niceSection = NICE_RE.test(l);
    const nice = niceSection || NICE_RE.test(l);
    tag(l).forEach((id) => {
      const prev = reqs[id];
      const imp: Imp = nice ? "nice" : "must";
      if (!prev) reqs[id] = { id, imp, alias: hitAlias(l, id) || SK[id].label, line: l };
      else if (prev.imp === "nice" && imp === "must") prev.imp = "must";
    });
  });
  // open world: capitalised tech-looking terms the dictionary doesn't know
  const unknown: Record<string, Req & { term: string }> = {};
  let niceSec = false;
  lines.forEach((l0) => {
    if (/:$/.test(l0) || (l0.length < 40 && !/[.]/.test(l0))) niceSec = NICE_RE.test(l0);
    const nice = niceSec || NICE_RE.test(l0);
    let l = l0;
    [...tag(l0)].flatMap((id) => SK[id].re).sort((a, b) => b.source.length - a.source.length)
      .forEach((r) => { l = l.replace(new RegExp(r.source, "gi"), (m) => " ".repeat(m.length)); });
    for (const m of l.matchAll(/\b([A-Z][A-Za-z0-9+#./-]*[A-Za-z0-9+#](?:\s[A-Z][A-Za-z0-9+#./-]*[A-Za-z0-9+#])?)/g)) {
      const first = m.index === 0 || /^[\s•·*\-–—\d.)]*$/.test(l.slice(0, m.index));
      const words = m[1].split(" ");
      if (first && !/[A-Z].*[A-Z]|\d|[+#]/.test(words[0])) words.shift();
      const t = words.join(" ");
      if (!t || t.length < 2 || STOP.has(t.toLowerCase()) || (words.length === 1 && STOP.has(words[0].toLowerCase()))) continue;
      if (tag(t).size) continue;
      const k = t.toLowerCase();
      if (!unknown[k]) unknown[k] = { id: "?" + k, term: t, imp: nice ? "nice" : "must", alias: t, line: l0, unknown: true };
      else if (!nice) unknown[k].imp = "must";
    }
  });
  ["automation", "security"].forEach((g) => { if (reqs[g]?.imp === "nice") delete reqs[g]; });

  const yrs = [...text.matchAll(/(\d+)\s*\+?\s*(?:years|yrs|jaar)/gi)].map((m) => +m[1]).filter((n) => n < 30);
  const head = text.slice(0, 400);
  const tm = head.match(/((?:senior|lead|principal|staff|junior|medior|head of)\s+)?(?:[A-Za-z/&-]+\s){0,3}?(engineer|developer|architect|scientist|analyst|manager|consultant|specialist|teacher|designer|nurse|officer|coordinator|accountant|recruiter)\b/i);
  let title = tm ? tm[0].trim() : "This role";
  title = title.replace(/^((a|an|our|the|for|is|as|hiring|een|wij|zoeken)\s+)+/i, "").replace(/\b\w/g, (c) => c.toUpperCase());
  const cm = text.match(/(?:at|with|join|for|bij)\s+((?:[A-Z][\w&.-]+)(?:\s[A-Z][\w&.-]+){0,3})/);
  let company = cm ? cm[1] : "";
  if (/^(My|Our|The|We|You|This|Azure|Databricks|Kafka|Python)\b/.test(company) || /^[A-Z]{1,3}\b/.test(company) || tag(company).size) company = "";
  const loc = (text.match(/\b(Amsterdam|Utrecht|Rotterdam|The Hague|Den Haag|Eindhoven|Leiden|Delft|Haarlem|Remote)\b/) || [])[1] || "";

  const dutch = dutchNeed(text, !!reqs.dutch);
  delete reqs.dutch;
  const domains = Object.values(reqs).filter((r) => SK[r.id].cat === "domain").map((r) => r.id);
  domains.forEach((d) => delete reqs[d]);
  const ids = new Set(Object.keys(reqs));
  const { family, famCounts } = familyOf(ids);

  const titleWords = new Set(title.toLowerCase().split(/\s+/));
  const co = company.toLowerCase();
  const unk = Object.values(unknown).filter((u) =>
    !titleWords.has(u.term.toLowerCase().split(" ")[0]) && !co.includes(u.term.toLowerCase()) && !PLACES.test(u.term));
  unk.forEach((u) => provisional(u.term));

  return {
    text, title, company, location: loc, seniority: seniorityOf(head), yearsReq: yrs.length ? Math.max(...yrs) : null,
    family, famCounts, dutch, domains, reqs: [...Object.values(reqs), ...unk.map(({ term, ...r }) => r)],
    titleOk: TITLE_OK.test(title), source: "rules",
  };
}

/** shape the AI job reader must return (see prompts.ts) */
export interface AiJob {
  title?: string; company?: string; location?: string; seniority?: string; years_required?: number | null;
  language_requirements?: { language: string; level: "required" | "preferred" }[];
  domain?: string[];
  requirements?: { term: string; importance: "must" | "nice"; quote?: string }[];
}

/** AI reading wins for wording/structure; the dictionary still decides what each term IS */
export function mergeAiJob(text: string, ai: AiJob, rules: Job): Job {
  const reqs: Record<string, Req> = {};
  for (const r of (ai.requirements || []).slice(0, 40)) {
    const term = String(r.term || "").trim().slice(0, 80);
    if (!term) continue;
    const imp: Imp = r.importance === "nice" ? "nice" : "must";
    const ids = [...tag(term)];
    if (ids.length) {
      for (const id of ids) {
        if (id === "dutch") continue;
        const prev = reqs[id];
        if (!prev) reqs[id] = { id, imp, alias: hitAlias(term, id) || term, line: String(r.quote || term) };
        else if (prev.imp === "nice" && imp === "must") prev.imp = "must";
      }
    } else {
      const sk = provisional(term);
      if (!reqs[sk.id]) reqs[sk.id] = { id: sk.id, imp, alias: term, line: String(r.quote || term), unknown: true };
    }
  }
  // keep any dictionary hit the AI missed (cheap safety net)
  rules.reqs.filter((r) => !r.unknown && !reqs[r.id]).forEach((r) => (reqs[r.id] = r));
  const domainIds = new Set<string>(rules.domains);
  (ai.domain || []).forEach((d) => tag(String(d)).forEach((id) => SK[id].cat === "domain" && domainIds.add(id)));
  Object.keys(reqs).forEach((id) => { if (SK[id]?.cat === "domain") { domainIds.add(id); delete reqs[id]; } });

  const nl = (ai.language_requirements || []).find((l) => /dutch|nederlands/i.test(l.language));
  const title = (ai.title || rules.title || "This role").trim().slice(0, 120);
  const ids = new Set(Object.keys(reqs));
  const { family, famCounts } = familyOf(ids);
  const yrs = typeof ai.years_required === "number" && ai.years_required > 0 && ai.years_required < 30 ? ai.years_required : rules.yearsReq;
  return {
    // the AI reader is trusted on the company: an empty answer means "not stated"
    ...rules, source: "ai", title, company: (typeof ai.company === "string" ? ai.company : rules.company || "").trim().slice(0, 80),
    location: (ai.location || rules.location || "").trim().slice(0, 80),
    seniority: seniorityOf(`${title} ${ai.seniority || ""}`), yearsReq: yrs,
    dutch: nl ? nl.level : rules.dutch, domains: [...domainIds], reqs: Object.values(reqs),
    family, famCounts, titleOk: TITLE_OK.test(title),
  };
}
