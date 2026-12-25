// -----------------------------------------------------------------------------
// CV Engine · job reader
// readJobRules(): deterministic, offline (also the fallback when AI is off).
// mergeAiJob(): takes the AI reader's structured JSON and maps every term
// through the dictionary; terms it doesn't know stay as real requirements.
// -----------------------------------------------------------------------------

import { FAMILY, SK, TITLE_OK, hitAlias, provisional, tag, type LearnedTerm } from "./dictionary";

export type Imp = "must" | "nice";
export interface Req { id: string; imp: Imp; alias: string; line: string; unknown?: boolean }
export interface Job {
  text: string; title: string; company: string; location: string;
  seniority: "junior" | "mid" | "senior" | "lead";
  yearsReq: number | null; family: string; famCounts: Record<string, number>;
  /** required/preferred = the text asks for Dutch; posting = written in Dutch but never asks for it */
  dutch: "required" | "preferred" | "posting" | null; domains: string[]; reqs: Req[]; titleOk: boolean;
  source: "rules" | "ai"; lang?: "en" | "nl";
  /** translations the engine verified and learned from this posting (saved by the fit route) */
  learned?: LearnedTerm[];
}

const NICE_RE = /nice to have|nice-to-have|is a plus|are a plus|a plus|bonus|preferred|desirable|good to have|ideally|advantage|pré|pluspunt|bij voorkeur|strekt tot aanbeveling|is een plus|mooi meegenomen/i;
// ---- language layer: grammar, not skills (fixed lists, never need updating) ----
/** sections that are not requirements: benefits, company blurb, contact (English + Dutch) */
const IGNORE_HEAD = /^(arbeidsvoorwaarden|wat (wij|we) (bieden|bieden je|jou bieden)|wij bieden|ons aanbod|wat krijg je|bedrijfsbeschrijving|over (ons|de organisatie|het bedrijf|de opdrachtgever)|wie zijn wij|sollicitatie|procedure|interesse|contact|benefits|perks|what we offer|our offer|we offer|about us|about the company|company description|who we are|compensation|salary|additional information|how to apply)\b/i;
const IGNORE_LINE = /^(heb je vragen|neem (dan )?(gerust )?contact|vragen\?|bel |questions\?|for questions|apply now|solliciteer)/i;
/** headings LinkedIn glues onto the next sentence ("BedrijfsbeschrijvingJe komt…") */
const GLUED = /(Bedrijfsbeschrijving|Functieomschrijving|Functie-eisen|Arbeidsvoorwaarden|Wat bieden wij|Over ons|Company Description|Job Description|Qualifications|Additional Information)(?=[A-Z])/g;
const NL_WORDS = /\b(de|het|een|en|van|je|jij|wij|we|ons|onze|jouw|met|voor|bij|ook|naar|niet|zijn|bent|hebt|wordt|worden|kun|kunt|binnen|ervaring|kennis|werken|zoeken|daarnaast|graag|vanuit|waar|samen|nieuwe|deze|dit|dat|als|om|op|aan|uit|tot)\b/gi;
const NL_STOP = "de het een en of van voor met bij op aan in uit tot om naar over door als dan ook nog wel niet geen je jij jou jouw wij we ons onze hun zij ze hij zij u uw deze dit dat die wie wat waar hoe waarom wanneer zijn is bent ben was wordt worden word heb hebt heeft hebben kan kun kunt kunnen zal zult zullen mag moet moeten wil wilt willen gaat gaan ga doen doet maak maakt maken krijg krijgt krijgen geef geeft daarnaast daarom echter verder bovendien bijvoorbeeld zoals ofwel zowel samen graag vanuit binnen buiten tussen onder boven na voor tijdens sinds per via jaar jaren maand maanden week dag dagen uur ervaring kennis vaardigheden vaardigheid affiniteit vermogen inzicht sterke goede uitstekende ruime meerdere minimaal enkele eigen nieuwe moderne huidige verschillende diverse eerste tweede mensen team collega collega's organisatie bedrijf opdrachtgever klant klanten functie rol baan vacature werk werkzaamheden taken profiel aanbod salaris bonus pensioen vakantiegeld reiskosten hybride thuiswerken kantoor locatie regio fulltime parttime uren contract vast tijdelijk sollicitatie sollicitatieprocedure interesse vragen contact bel bellen mail mailen leuk mooi groot klein informele korte lijnen ruimte vrijheid impact energie initiatief verantwoordelijkheid ontwikkeling groei groeiende uitdaging uitdagingen kans kansen mogelijkheden zelf hands mouwen steekt juist echt veel weinig meer minder alle elk elke ieder iedere wel".split(" ");
const STOP_EXTRA = new Set<string>(NL_STOP);
/** headings that start a requirements / tasks section again after an ignored one */
const REQ_HEAD = /^(functie-eisen|functieomschrijving|wat (vragen|verwachten) (wij|we)|wat wij vragen|jouw profiel|je profiel|wie ben jij|wie zoeken (wij|we)|wat ga je doen|wat neem je mee|wat breng je mee|taken|verantwoordelijkheden|requirements|qualifications|what you('ll)? bring|what you('ll)? do|responsibilities|your profile|who you are|must.haves?|nice to have|about the role|about the job|the role|skills|experience)\b/i;
/** personality traits are not skills anyone can show on a CV: never counted as requirements */
const TRAIT = /communicat|communicatie|mentalit|attitude|mindset|motivat|gedreven|passion|passie|enthousias|eager|leergierig|curious|nieuwsgierig|proactie?f|pro-active|team ?player|teamspeler|zelfstandig|independent|flexib|resilien|ownership|eigenaarschap|analytisch vermogen|analytical (mind|skills|thinking)|problem.solving|probleemoplossend|strateg(ic|isch) (thinking|denken)|strategie vertalen|schakelen|hands-on|no-nonsense|positive|positief|stressbestendig|accuraat|nauwkeurig|detail.?oriented|creativ|creatief|humor|empath|integer|integrity|sterke communicat|sociaal/i;
export const isTrait = (t: string) => TRAIT.test(t);
/** which language the posting is written in */
export function postingLang(text: string): "en" | "nl" {
  return (text.match(NL_WORDS) || []).length >= 12 ? "nl" : "en";
}
const STOP = new Set(
  ("data a1 a2 b1 b2 c1 c2 hari harihara subramanian ganesh i you we our your us they he she it hi hello hey the a an and or of for to in on with at by from as is are be this that these those join build develop define own train deploy work plan support configure lead run use help strong experience knowledge nice plus bonus senior junior medior role team teams interested requirements responsibilities about what who why how years year months month contract full-time part-time hybrid remote office day days new great good excellent ideally must should will can may also more you'll we're let me i'm job position company client customers customer business technical background english minimum advanced expertise hands-on familiarity demonstrated understanding ability proven knowledge exposure proficiency design create ensure contribute collaborate optimize optimise integrate operationalize operationalise develop implement manage deliver drive enable support provide maintain lead build own we're you'll").split(" ")
);
const PLACES = /^(amsterdam|utrecht|rotterdam|the hague|den haag|eindhoven|leiden|delft|haarlem|netherlands|nederland|nl|europe|germany|berlin|london|prague|chennai|india|monday|friday|zuid-holland|noord-holland|randstad|gelderland|brabant|noord-brabant|zeeland|limburg|overijssel|groningen|friesland|flevoland|drenthe)$/i;
const isStop = (w: string) => STOP.has(w) || STOP_EXTRA.has(w);

function splitLines(text: string) {
  // also split sentences glued without a space ("…opbouwen.Het huidige…") and glued headings
  return text.replace(GLUED, "$1\n").split(/\n|(?<=[.!?])\s*(?=[A-Z•*\-])(?<![A-Z]\.)/).map((s) => s.replace(/^[\s•·*\-–—]+/, "").trim()).filter(Boolean);
}
const isHeading = (l: string) => /:$/.test(l) || (l.length < 40 && !/[.]/.test(l));
/** drop benefits / company blurb / contact sections and lines (they are not requirements) */
function requirementLines(text: string) {
  let skip = false;
  return splitLines(text).filter((l) => {
    const h = l.replace(/:$/, "");
    if (IGNORE_HEAD.test(h) && isHeading(l)) { skip = true; return false; }
    if (REQ_HEAD.test(h) || (/:$/.test(l) && l.length < 60)) { skip = false; return true; }
    return !skip && !IGNORE_LINE.test(l);
  });
}
function familyOf(ids: Set<string>) {
  const fam: Record<string, number> = {};
  for (const f in FAMILY) fam[f] = FAMILY[f].filter((s) => ids.has(s)).length;
  const best = Object.entries(fam).sort((a, b) => b[1] - a[1])[0];
  return { family: best && best[1] > 0 ? best[0] : "General", famCounts: fam };
}
/** explicit asks only; a posting merely written in Dutch is "posting" (a softer cap) */
export function dutchNeed(text: string): Job["dutch"] {
  const pref = /(dutch|nederlands)[^.\n]{0,40}(preferred|plus|nice|bonus|advantage|pré|pluspunt|bij voorkeur|strekt tot aanbeveling)/i.test(text);
  const req = /(fluent|native|required|must|excellent|good|strong|proficien)[^.\n]{0,30}\bdutch\b|\bdutch\b[^.\n]{0,30}(fluent|native|required|mandatory|is a must|c1|b2)|(vloeiend|uitstekend|goed|perfect|beheersing|moedertaal)[^.\n]{0,30}\bnederlands|\bnederlands\b[^.\n]{0,30}(vereist|vloeiend|moedertaal|niveau|beheersing|is een must|c1|b2|in woord en geschrift)|nederlandstalig/i.test(text);
  if (pref) return "preferred";
  if (req) return "required";
  return postingLang(text) === "nl" ? "posting" : null;
}
function seniorityOf(s: string): Job["seniority"] {
  return /\b(lead|principal|head of|staff|architect|teamleider|teamlead|leidinggevende|manager)\b/i.test(s) ? "lead" : /\bsenior|sr\.?\b/i.test(s) ? "senior" : /\bjunior|graduate|entry|trainee|starter|stagiair\b/i.test(s) ? "junior" : "mid";
}

export function readJobRules(text: string): Job {
  const lang = postingLang(text);
  const lines = requirementLines(text);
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
      if (!t || t.length < 2 || isStop(t.toLowerCase()) || (words.length === 1 && isStop(words[0].toLowerCase()))) continue;
      if (tag(t).size || isTrait(t)) continue;
      if (/^[A-Z]{2,}-[a-z]/.test(t)) continue; // Dutch compounds like "BI-team", "OV-vergoeding": not tools
      const k = t.toLowerCase();
      if (!unknown[k]) unknown[k] = { id: "?" + k, term: t, imp: nice ? "nice" : "must", alias: t, line: l0, unknown: true };
      else if (!nice) unknown[k].imp = "must";
    }
  });
  ["automation", "security"].forEach((g) => { if (reqs[g]?.imp === "nice") delete reqs[g]; });

  const yrs = [...text.matchAll(/(\d+)\s*\+?\s*(?:years|yrs|jaar)/gi)].map((m) => +m[1]).filter((n) => n < 30);
  const head = text.slice(0, 400);
  const tm = head.match(/((?:senior|lead|principal|staff|junior|medior|head of)\s+)?(?:[A-Za-z/&-]+\s){0,3}?(engineer|developer|architect|scientist|analyst|manager|consultant|specialist|teacher|designer|nurse|officer|coordinator|accountant|recruiter)\b/i);
  // Dutch / LinkedIn style: "Teamleider Business Intelligence | Zuid-Holland | Den Haag" on its own line
  const firstLine = splitLines(head).find((l) => !/^about the job$|^over de functie$|^functieomschrijving$/i.test(l) && l.length < 90);
  let title = tm ? tm[0].trim() : firstLine && /\|| – | - /.test(firstLine) ? firstLine.split(/\s*(?:\||–| - )\s*/)[0] : "This role";
  title = title.replace(/^((a|an|our|the|for|is|as|hiring|een|wij|zoeken)\s+)+/i, "").replace(/\b\w/g, (c) => c.toUpperCase());
  const cm = text.match(/(?:at|with|join|for|bij)\s+((?:[A-Z][\w&.-]+)(?:\s[A-Z][\w&.-]+){0,3})/);
  let company = cm ? cm[1] : "";
  if (/^(My|Our|The|We|You|This|Azure|Databricks|Kafka|Python)\b/.test(company) || /^[A-Z]{1,3}\b/.test(company) || tag(company).size) company = "";
  const loc = (text.match(/\b(Amsterdam|Utrecht|Rotterdam|The Hague|Den Haag|Eindhoven|Leiden|Delft|Haarlem|Remote)\b/) || [])[1] || "";

  const dutch = dutchNeed(text);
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
    titleOk: TITLE_OK.test(title), source: "rules", lang,
  };
}

/** shape the AI job reader must return (see prompts.ts) */
export interface AiJob {
  title?: string; company?: string; location?: string; seniority?: string; years_required?: number | null;
  language_requirements?: { language: string; level: "required" | "preferred" }[];
  domain?: string[];
  requirements?: { term: string; original?: string; importance: "must" | "nice"; quote?: string }[];
  posting_language?: string;
}
const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();

/** AI reading wins for wording/structure; the dictionary still decides what each term IS */
export function mergeAiJob(text: string, ai: AiJob, rules: Job): Job {
  const reqs: Record<string, Req> = {};
  const learned: LearnedTerm[] = [];
  const low = norm(text);
  for (const r of (ai.requirements || []).slice(0, 40)) {
    const term = String(r.term || "").trim().slice(0, 80);
    if (!term || isTrait(term) || isTrait(String(r.original || ""))) continue;
    const imp: Imp = r.importance === "nice" ? "nice" : "must";
    const ids = [...tag(term)];
    // self-learning: the AI gave the English name AND the posting's own words. Code verifies before learning:
    // the words really are in the posting, the English name means exactly one known skill, and the
    // original words don't already mean something (else it would be a list like "SQL en Python").
    const orig = norm(String(r.original || ""));
    if (ids.length === 1 && orig && orig !== norm(term) && orig.split(" ").length <= 5 && orig.length <= 60 && low.includes(orig)
      && !tag(orig).size && !isStop(orig) && !PLACES.test(orig) && SK[ids[0]].cat !== "domain" && learned.length < 12) {
      learned.push({ term: orig, label: SK[ids[0]].label, mapsTo: ids[0], cat: SK[ids[0]].cat as LearnedTerm["cat"], related: [], status: "approved",
        seen: 1, at: new Date().toISOString(), auto: true, lang: rules.lang === "nl" ? "nl" : "en" });
    }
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

  // the AI may call a Dutch posting "Dutch required"; only an explicit ask in the text counts as required
  const nl = (ai.language_requirements || []).find((l) => /dutch|nederlands/i.test(l.language));
  const dutch: Job["dutch"] = rules.dutch === "required" || rules.dutch === "preferred" ? rules.dutch
    : nl?.level === "preferred" ? "preferred" : rules.dutch === "posting" ? "posting" : nl ? nl.level : null;
  const title = (ai.title || rules.title || "This role").trim().slice(0, 120);
  const ids = new Set(Object.keys(reqs));
  const { family, famCounts } = familyOf(ids);
  const yrs = typeof ai.years_required === "number" && ai.years_required > 0 && ai.years_required < 30 ? ai.years_required : rules.yearsReq;
  return {
    // the AI reader is trusted on the company: an empty answer means "not stated"
    ...rules, source: "ai", title, company: (typeof ai.company === "string" ? ai.company : rules.company || "").trim().slice(0, 80),
    location: (ai.location || rules.location || "").trim().slice(0, 80),
    seniority: seniorityOf(`${title} ${ai.seniority || ""}`), yearsReq: yrs,
    dutch, domains: [...domainIds], reqs: Object.values(reqs),
    family, famCounts, titleOk: TITLE_OK.test(title), lang: rules.lang, learned,
  };
}
