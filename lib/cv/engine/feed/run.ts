// The daily job search. Finds new jobs (Serpent API: LinkedIn + company career sites; free company feeds),
// scores every one with your own engine (free rules), lets the AI read only the best few, saves them for
// "Today" and sends the notification. Budgets stop it for the month; switched off, it never runs.
import { getPublished } from "@/lib/cv/store";
import { analyse, labelsFor, type Job, type Match } from "../index";
import { aiEnabled } from "../ai";
import { loadEngine } from "../api";
import { saveTerms } from "../store";
import type { CvData } from "@/lib/cv/types";
import { careerSiteSearch, closedSignal, linkedinJob, linkedinOpen, linkedinSearch, serpentEnabled, SERPENT_USD_PER_CALL, SerpentError, type Meter, type RawJob } from "./serpent";
import { detectFeed, readFeed } from "./careers";
import { sendPush } from "./push";
import { amsNow, isPaused, toMinutes } from "./schedule";
import {
  addUsage, getFeedJob, getSettings, listSavedLite, patchJob, getUsage, listCompanies, pruneFeed, saveCompanies, saveFeedJobs, saveSettings, seenKeys,
  type FeedCompany, type FeedJob, type FeedSettings, type Region,
} from "./store";

export type RunKind = "morning" | "day" | "manual";
export interface RunSummary { ran: boolean; reason?: string; checked: number; added: number; good: number; serpentCalls: number; serpentUsd: number; openaiUsd: number; notes: string[] }

/** countries the search knows: LinkedIn location name + words that identify a job's location */
export const COUNTRIES: Record<string, { name: string; re: RegExp }> = {
  nl: { name: "Netherlands", re: /netherlands|nederland|amsterdam|rotterdam|utrecht|den haag|the hague|eindhoven|leiden|haarlem|amstelveen|delft|\bnl\b/i },
  in: { name: "India", re: /india|bengaluru|bangalore|chennai|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|kolkata|kochi|coimbatore/i },
  gb: { name: "United Kingdom", re: /united kingdom|\buk\b|england|scotland|wales|london|manchester|edinburgh|birmingham|cambridge|bristol/i },
  us: { name: "United States", re: /united states|\busa\b|new york|california|texas|seattle|boston|chicago|atlanta/i },
  de: { name: "Germany", re: /germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf/i },
  be: { name: "Belgium", re: /belgium|belgië|belgique|brussels|antwerp|ghent|leuven/i },
  fr: { name: "France", re: /france|paris|lyon|toulouse|lille/i },
  ie: { name: "Ireland", re: /ireland|dublin|cork|galway/i },
  ch: { name: "Switzerland", re: /switzerland|zurich|zürich|geneva|basel|bern|lausanne/i },
  es: { name: "Spain", re: /spain|españa|madrid|barcelona|valencia/i },
  pt: { name: "Portugal", re: /portugal|lisbon|lisboa|porto/i },
  it: { name: "Italy", re: /italy|italia|milan|milano|rome|roma|turin/i },
  pl: { name: "Poland", re: /poland|polska|warsaw|krakow|kraków|wroclaw|gdansk/i },
  se: { name: "Sweden", re: /sweden|sverige|stockholm|gothenburg|malmö/i },
  dk: { name: "Denmark", re: /denmark|danmark|copenhagen|aarhus/i },
  no: { name: "Norway", re: /norway|norge|oslo|bergen/i },
  fi: { name: "Finland", re: /finland|suomi|helsinki|espoo/i },
  at: { name: "Austria", re: /austria|österreich|vienna|wien/i },
  cz: { name: "Czechia", re: /czech|prague|praha|brno/i },
  lu: { name: "Luxembourg", re: /luxembourg/i },
  ae: { name: "United Arab Emirates", re: /united arab emirates|\buae\b|dubai|abu dhabi/i },
  sa: { name: "Saudi Arabia", re: /saudi|riyadh|jeddah/i },
  qa: { name: "Qatar", re: /qatar|doha/i },
  sg: { name: "Singapore", re: /singapore/i },
  my: { name: "Malaysia", re: /malaysia|kuala lumpur/i },
  ca: { name: "Canada", re: /canada|toronto|vancouver|montreal|ottawa|calgary/i },
  au: { name: "Australia", re: /australia|sydney|melbourne|brisbane|perth/i },
  nz: { name: "New Zealand", re: /new zealand|auckland|wellington/i },
  jp: { name: "Japan", re: /japan|tokyo|osaka/i },
};
const REMOTE_RE = /remote|anywhere|work from home/i;
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** LinkedIn location + matcher for a region code, including countries you added yourself */
function regionInfo(code: string, s: FeedSettings): { name: string; re: RegExp; iso?: string } | null {
  if (code === "remote") return { name: "Europe", re: REMOTE_RE };
  if (COUNTRIES[code]) return { ...COUNTRIES[code], iso: code };
  const c = s.customRegions.find((x) => x.code === code);
  return c ? { name: c.name, re: new RegExp(esc(c.name), "i"), iso: /^[a-z]{2}$/.test(c.code) ? c.code : c.iso && /^[a-z]{2}$/.test(c.iso) ? c.iso : undefined } : null;
}
const TITLE_YES = /\b(data|bi|business intelligence|analytics|etl|elt|azure|databricks|spark|cloud|platform|ml|machine learning|ai|mlops|dataops|big data|lakehouse|integration|fabric|power bi)\b/i;
const TITLE_ROLE = /engineer|engineering|developer|architect|lead|consultant|specialist|analyst|manager|head|ontwikkelaar|owner/i;
const TITLE_NO = /\b(sales|account (manager|executive)|recruit\w*|nurse|teacher|marketing|intern|internship|stage|stagiair|werkstudent|student|trainee|junior|graduate|driver|customer service|call ?cent(er|re)|cashier|mechanic|clerk|data entry|label+ing|annotat\w*|warehouse (worker|operative|associate))\b/i;
export const relevantTitle = (t: string) => TITLE_YES.test(t) && TITLE_ROLE.test(t) && !TITLE_NO.test(t);
const VISA = /right to work|authori[sz]ed to work|work authori[sz]ation|visa sponsorship|sponsorship|work permit|eligible to work|must be (a )?(us|u\.s\.) (citizen|person)|security clearance/i;
const norm = (x: string) => x.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const keyOf = (title: string, company: string) => `${norm(title)}|${norm(company)}`;
export function regionOf(loc: string, s: FeedSettings, searched?: Region): Region | "" {
  // places you added yourself (cities like Chennai) first, so "Chennai, India" files under Chennai, not India
  const order = [...s.regions].sort((a, b) => Number(!a.startsWith("x-")) - Number(!b.startsWith("x-")));
  for (const code of order) { if (code === "remote") continue; const r = regionInfo(code, s); if (r && r.re.test(loc)) return code; }
  if (REMOTE_RE.test(loc) && s.regions.includes("remote")) return "remote";
  for (const [code, c] of Object.entries(COUNTRIES)) if (c.re.test(loc)) return code; // outside your regions: filtered out
  return searched || "";
}
/** how far back a search looks (Me › Daily search › Look back) */
export const LOOKBACK: Record<FeedSettings["lookback"], { ms: number; linkedin: "past_hour" | "past_24h" | "past_week"; label: string }> = {
  "1h": { ms: 2 * 36e5, linkedin: "past_hour", label: "the last hour" },
  "24h": { ms: 25 * 36e5, linkedin: "past_24h", label: "the last 24 hours" },
  "7d": { ms: 7 * 864e5 + 36e5, linkedin: "past_week", label: "the last 7 days" },
};
/** only jobs posted inside the look-back window (default 24 hours; a date without a time counts as that whole day) */
export function fresh(posted: string, now = Date.now(), windowMs = 25 * 36e5) {
  if (!posted) return true; // the search itself was limited to the window
  if (/^\d{4}-\d{2}-\d{2}$/.test(posted)) return Date.parse(`${posted}T23:59:59Z`) >= now - Math.max(864e5, windowMs);
  const t = Date.parse(posted);
  if (Number.isNaN(t)) {
    if (windowMs > 3 * 864e5) return !/\b(\d{2,}|[8-9]) days?\b|\b([2-9]|\d{2,}) weeks?\b|\bmonths?\b/i.test(posted); // "3 days ago" is fine for 7 days
    return !/\b([2-9]|\d{2,}) (days?|weeks?|months?)\b|\bweek|\bmonth/i.test(posted);
  }
  return t >= now - windowMs;
}
const prioOf = (s: FeedSettings, r: string) => s.regionPrio[r] || "optional";

/** the role titles to search: yours from settings, else built from your CV */
export function defaultRoles(cv: CvData): string[] {
  const out: string[] = [];
  const add = (t: string) => { const c = t.replace(/\s*[(|–-].*$/, "").replace(/\s+/g, " ").trim(); if (c && relevantTitle(c) && !out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c); };
  // broad titles first (a LinkedIn search for "Data Engineer" also finds the senior ones), then your own titles
  for (const t of ["Data Engineer", "Azure Data Engineer", "Senior Data Engineer"]) add(t);
  for (const j of cv.jobs || []) add(j.role || "");
  return out.slice(0, 5);
}
export const activeRoles = (s: FeedSettings) => s.roles.filter((r) => !s.rolesOff.includes(r));

function whyLine(m: Match, labels: Record<string, string>) {
  const L = (id: string) => labels[id] || id;
  const hit = m.reqs.filter((r) => r.status === "strong" || r.status === "listed" || r.status === "related").length;
  const must = m.reqs.filter((r) => r.imp === "must");
  const allMust = must.length > 0 && must.every((r) => r.status === "strong");
  const miss = m.reqs.filter((r) => r.status === "missing").slice(0, 2).map((r) => L(r.id));
  return [`Matches ${hit} of ${m.reqs.length}`, allMust ? "all must-haves strong" : "", miss.length ? `missing: ${miss.join(", ")}` : "", m.caps[0] || ""].filter(Boolean).join(" · ");
}

// ---- notification wording: the headline carries the news (iPhone adds "from CV Studio" itself),
// and the body stays short enough to be read in full on the lock screen
const city = (loc: string) => loc.split(",")[0].trim();
const short = (t0: string, n = 42) => { const t = t0.split(/\s+[|–—-]\s+/)[0]; return t.length > n ? `${t.slice(0, n - 1).trim()}…` : t; };
export function morningMessage(good: FeedJob[], s: FeedSettings) {
  const t = good[0], more = good.length - 1;
  const where = [t.company, city(t.location)].filter(Boolean).join(" · ");
  const crowd = applicantsLine(t.applicants);
  const top = s.topPicks && (t.score || 0) >= s.topScore;
  const title = top || good.length === 1 ? `${t.company || short(t.title)} · ${t.score}% match` : `${good.length} jobs fit you today`;
  const lead = top || good.length === 1 ? `${short(t.title, 40)}${city(t.location) ? ` in ${city(t.location)}` : ""}.` : `Best: ${short(t.title, 34)} at ${where} (${t.score}%).`;
  const tail = more && (top || good.length === 1) ? ` ${more} more ${more === 1 ? "fits" : "fit"} you too.` : "";
  const body = `${lead}${crowd ? ` ${crowd}` : ""}${tail} Your CV is ready to tailor.`;
  return { title, body, url: `/cv/studio?job=${encodeURIComponent(t.id)}`, tag: "cv-feed-morning" };
}
export function instantMessage(t: FeedJob) {
  const crowd = applicantsLine(t.applicants);
  return {
    title: `${t.company || "New job"} · ${t.score}% match`,
    body: `${short(t.title, 40)}${city(t.location) ? ` in ${city(t.location)}` : ""}, posted today.${crowd ? ` ${crowd}` : ""} Worth a look now.`,
    url: `/cv/studio?job=${encodeURIComponent(t.id)}`, tag: `cv-feed-${t.id}`,
  };
}
/** "Only 12 applicants so far." for early chances, plain count otherwise, nothing when unknown */
function applicantsLine(n?: number | null) {
  if (n === null || n === undefined) return "";
  return n < 25 ? `Only ${n} applicant${n === 1 ? "" : "s"} so far.` : `${n}${n >= 100 ? "+" : ""} applicants.`;
}

let running = false;
export const isRunning = () => running;

export async function runFeed(kind: RunKind): Promise<RunSummary> {
  const sum: RunSummary = { ran: false, checked: 0, added: 0, good: 0, serpentCalls: 0, serpentUsd: 0, openaiUsd: 0, notes: [] };
  if (running) return { ...sum, reason: "already_running" };
  const s = await getSettings();
  const local = amsNow();
  if (kind !== "manual") {
    if (!s.enabled) return { ...sum, reason: "off" };
    if (isPaused(s)) return { ...sum, reason: "paused" };
    if (kind === "day" && !s.daytime) return { ...sum, reason: "daytime_off" };
    if (kind === "morning") {
      if (s.lastMorning === local.date) return { ...sum, reason: "already_ran_today" };
      const diff = local.minutes - toMinutes(s.time);
      if (diff < -20 || diff > 75) return { ...sum, reason: "not_time_yet" };
    }
  }
  running = true;
  try {
    const usage = await getUsage();
    const meter: Meter = { calls: 0 };
    const serpentLeft = () => s.serpentBudget - usage.serpent_usd - meter.calls * SERPENT_USD_PER_CALL;
    let serpentOk = serpentEnabled() && serpentLeft() > 0.002;
    if (!serpentEnabled()) sum.notes.push("Serpent API key missing (SERPENT_API_KEY)");
    else if (!serpentOk) sum.notes.push("Serpent budget for this month reached");
    let aiLeft = s.openaiBudget - usage.openai_usd;
    const big = kind !== "day";

    const cv = await getPublished();
    const { memory, terms } = await loadEngine();
    if (!s.roles.length) s.roles = defaultRoles(cv);
    const roles = activeRoles(s);
    const seen = await seenKeys();
    const companies = await listCompanies().catch(() => [] as FeedCompany[]);
    const blocked = new Set(companies.filter((c) => c.blocked).map((c) => norm(c.name)));

    type Cand = RawJob & { sourceKind: FeedJob["source"]; fid: string; region: Region | ""; applicants?: number | null; poster?: FeedJob["poster"] };
    const win = LOOKBACK[s.lookback] || LOOKBACK["24h"];
    const cands: Cand[] = [];
    const push = (j: RawJob, sourceKind: FeedJob["source"], fid: string, searched?: Region) => {
      const region = regionOf(j.location, s, searched);
      if (!region || !s.regions.includes(region)) return;
      if (!fresh(j.posted, Date.now(), win.ms)) return; // only inside the look-back window
      if (!relevantTitle(j.title) || blocked.has(norm(j.company))) return;
      const key = keyOf(j.title, j.company);
      if (seen.ids.has(fid) || seen.keys.has(key)) return;
      const dup = cands.find((c) => keyOf(c.title, c.company) === key);
      if (dup) { if (!dup.text && j.text) Object.assign(dup, { ...j, sourceKind, fid, region }); return; }
      cands.push({ ...j, sourceKind, fid, region });
    };
    const serpent = async <T,>(f: () => Promise<T>): Promise<T | null> => {
      if (!serpentOk) return null;
      if (serpentLeft() <= 0.002) { serpentOk = false; sum.notes.push("Serpent budget for this month reached"); return null; }
      try { return await f(); }
      catch (e) {
        if (e instanceof SerpentError && (e.code === "insufficient_credits" || e.code === "bad_key")) { serpentOk = false; sum.notes.push(e.message); }
        else console.error("[feed] serpent call failed:", e);
        return null;
      }
    };

    // main regions first (searched with 2 roles), then optional ones (1 role)
    const regions = [...s.regions].sort((a, b) => Number(prioOf(s, a) !== "main") - Number(prioOf(s, b) !== "main"));
    // 1) LinkedIn (Serpent): postings from the last 24 hours, each region × role
    if (s.sources.linkedin) for (const region of regions) {
      const info = regionInfo(region, s);
      if (!info) continue;
      const main = prioOf(s, region) === "main";
      // main: first two roles + up to 3 skills; optional: first role (+ first skill); daytime check: first role only
      const terms = !big ? roles.slice(0, 1) : main ? [...roles.slice(0, 2), ...s.skills.slice(0, 3)] : [...roles.slice(0, 1), ...s.skills.slice(0, 1)];
      for (const term of terms) {
        const list = await serpent(() => linkedinSearch(term, { location: info.name, remote: region === "remote", datePosted: win.linkedin }, meter));
        for (const j of list || []) push(j, "linkedin", `li:${j.id}`, region);
      }
    }
    // 2) company career sites (Serpent Jobs API), last day, morning only
    if (big && s.sources.careers && roles[0]) for (const region of regions) {
      const info = regionInfo(region, s);
      if (!info || (region !== "remote" && !info.iso)) continue;
      const list = await serpent(() => careerSiteSearch(roles[0], { country: region === "remote" ? undefined : info.iso, remote: region === "remote", datePosted: s.lookback === "7d" ? "past_week" : "past_day", num: 20 }, meter));
      for (const j of list || []) push(j, "career_site", `cs:${j.id}`, region);
    }
    // 3) free company feeds for companies the engine found, morning only
    const touched = new Set<FeedCompany>();
    if (big && s.sources.feeds) {
      const watch = companies.filter((c) => c.feed !== "none" && !c.blocked).sort((a, b) => b.best - a.best).slice(0, 25);
      const since = Date.now() - win.ms; // inside the look-back window only
      for (const c of watch) {
        const posts = await readFeed(c).catch(() => []);
        for (const p of posts) {
          const t = p.posted ? new Date(p.posted).getTime() : NaN;
          if (!Number.isNaN(t) && t < since) continue;
          push({ source: "career_site", id: p.id, title: p.title, company: c.name, location: p.location, url: p.url, posted: p.posted, via: "company site", text: p.text }, "feed", `fd:${norm(c.name)}:${p.id}`);
        }
        c.checked_at = new Date().toISOString(); touched.add(c);
      }
    }
    sum.checked = cands.length;
    // main regions first; then titles closest to the roles you search
    const roleWords = new Set([...roles, ...s.skills].join(" ").toLowerCase().split(/\W+/).filter((w) => w.length > 2));
    const closeness = (t: string) => t.toLowerCase().split(/\W+/).filter((w) => roleWords.has(w)).length;
    cands.sort((a, b) => Number(prioOf(s, a.region) !== "main") - Number(prioOf(s, b.region) !== "main") || closeness(b.title) - closeness(a.title));
    const pool = cands.slice(0, big ? 150 : 40);

    // 4) the full description of every LinkedIn job (one call each), so every job gets a real score
    for (const c of pool) {
      if (c.text || c.sourceKind !== "linkedin") continue;
      const d = await serpent(() => linkedinJob(c.id, meter));
      if (d) { c.applicants = d.applicants; c.poster = d.poster; }
      if (d?.text) { c.text = d.text; if (d.applyUrl) c.url = c.url || d.applyUrl; }
      else if (d === null && !serpentOk) break; // budget or credit ran out
    }

    // 5) score everything with the free rules engine, then let the AI read only the best few
    type Scored = { c: Cand; job: Job | null; match: Match | null; ai: boolean };
    const scored: Scored[] = pool.map((c) => ({ c, job: null, match: null, ai: false }));
    for (const x of scored) {
      if (x.c.text.length < 200) continue;
      const a = await analyse(cv, `${x.c.title}\n${x.c.company}\n${x.c.location}\n\n${x.c.text}`, { ai: false, facts: memory });
      x.job = a.job; x.match = a.match;
    }
    const known = new Set(terms.map((t) => t.term.toLowerCase()));
    const top = scored.filter((x) => x.match && x.match.score >= 60).sort((a, b) => (b.match!.score - a.match!.score)).slice(0, big ? 15 : 6);
    if (aiEnabled()) for (const x of top) {
      if (aiLeft <= 0.002) { sum.notes.push("OpenAI budget for this month reached: the rest were scored by the free rules"); break; }
      try {
        const a = await analyse(cv, `${x.c.title}\n${x.c.company}\n${x.c.location}\n\n${x.c.text}`, { facts: memory });
        x.job = a.job; x.match = a.match; x.ai = a.ai; aiLeft -= a.usage.usd; sum.openaiUsd += a.usage.usd;
        const fresh = (a.job.learned || []).filter((t) => !known.has(t.term.toLowerCase()));
        if (fresh.length) { fresh.forEach((t) => known.add(t.term.toLowerCase())); await saveTerms(fresh).catch(() => {}); }
        delete a.job.learned;
      } catch (e) { console.error("[feed] AI read failed:", e); }
    }

    // 6) save
    const now = new Date().toISOString();
    const rows: FeedJob[] = scored.map(({ c, job, match, ai }) => {
      const full = c.text.length >= 400;
      const tags = [...(VISA.test(c.text) && (c.region === "gb" || c.region === "us") ? ["visa"] : []), ...(job && (job.dutch === "posting" || job.dutch === "required") ? ["dutch"] : [])];
      if (job) delete job.learned;
      const labels = job ? labelsFor(job) : {};
      return {
        id: c.fid, key: keyOf(c.title, c.company), found_at: now, posted_at: c.posted || null, source: c.sourceKind, via: c.via,
        url: c.url, title: c.title, company: c.company, location: c.location, region: c.region, text: c.text, full,
        score: match ? match.score : null, verdict: match?.verdict || "", ai, why: match ? whyLine(match, labels) : "No description yet. Open it to get the score.",
        tags, status: "new", applicants: c.applicants ?? null, poster: c.poster ?? null, job, match, labels,
      };
    });
    await saveFeedJobs(rows);
    sum.added = rows.length;

    // companies the engine found (and whether they have a free feed)
    const byName = new Map(companies.map((c) => [norm(c.name), c]));
    const changed: FeedCompany[] = [...touched];
    let detects = 0;
    for (const r of rows) {
      if (!r.company) continue;
      let c = byName.get(norm(r.company));
      if (!c) {
        c = { name: r.company, feed: "none", board: "", found_at: now, checked_at: null, jobs: 0, best: 0, blocked: false };
        if (big && detects < 8) { detects++; Object.assign(c, await detectFeed(r.company).catch(() => ({ feed: "none" as const, board: "" }))); }
        byName.set(norm(r.company), c);
      }
      c.jobs++; c.best = Math.max(c.best, r.score || 0);
      if (!changed.includes(c)) changed.push(c);
    }
    await saveCompanies(changed).catch((e) => console.error("[feed] companies save failed:", e));

    sum.serpentCalls = meter.calls; sum.serpentUsd = +(meter.calls * SERPENT_USD_PER_CALL).toFixed(4);
    await addUsage({ serpent_calls: meter.calls, serpent_usd: sum.serpentUsd, openai_usd: +sum.openaiUsd.toFixed(4) });
    await pruneFeed().catch(() => {});
    if (kind === "morning") await checkSaved().catch((e) => console.error("[feed] saved check failed:", e));

    // 7) notification
    const good = rows.filter((r) => r.full && (r.score || 0) >= s.minScore).sort((a, b) => (b.score || 0) - (a.score || 0));
    sum.good = good.length;
    if (kind !== "day" && s.morningPush && good.length) await sendPush({ ...morningMessage(good, s), badge: s.badge ? good.length : 0 });
    if (kind === "day" && s.daytime) for (const t of good.filter((r) => (r.score || 0) >= s.topScore).slice(0, 2)) await sendPush(instantMessage(t));

    // remember this run (re-read settings so changes made meanwhile are kept)
    const latest = await getSettings();
    if (!latest.roles.length) latest.roles = s.roles;
    latest.lastRun = { at: now, kind, checked: sum.checked, added: sum.added, note: sum.notes[0] };
    if (kind === "morning") { latest.lastMorning = local.date; latest.lastMorningAt = now; }
    await saveSettings(latest);
    sum.ran = true;
    return sum;
  } finally { running = false; }
}

/** score one saved job now (fetches its description first if it had none): "Get score" on a card */
export async function scoreOne(id: string, opt: { ai?: boolean } = {}): Promise<FeedJob | null> {
  const j = await getFeedJob(id);
  if (!j) return null;
  const s = await getSettings();
  const usage = await getUsage();
  const meter: Meter = { calls: 0 };
  if (!j.text && j.source === "linkedin" && serpentEnabled() && usage.serpent_usd < s.serpentBudget) {
    try { const d = await linkedinJob(id.replace(/^li:/, ""), meter); if (d.text) j.text = d.text; if (d.applicants !== null) j.applicants = d.applicants; if (d.poster) j.poster = d.poster; }
    catch (e) { console.error("[feed] details failed:", e); }
  }
  let ai = 0;
  if (j.text.length >= 200) {
    const cv = await getPublished();
    const { memory } = await loadEngine();
    const useAi = opt.ai !== false && aiEnabled() && usage.openai_usd < s.openaiBudget;
    const a = await analyse(cv, `${j.title}\n${j.company}\n${j.location}\n\n${j.text}`, { ai: useAi, facts: memory });
    delete a.job.learned;
    ai = a.usage.usd;
    j.job = a.job; j.match = a.match; j.ai = a.ai; j.score = a.match.score; j.verdict = a.match.verdict;
    j.labels = labelsFor(a.job); j.why = whyLine(a.match, j.labels); j.full = j.text.length >= 400;
    if (a.job.dutch === "posting" || a.job.dutch === "required") j.tags = [...new Set([...j.tags, "dutch"])];
  }
  await saveFeedJobs([j]);
  await addUsage({ serpent_calls: meter.calls, serpent_usd: meter.calls * SERPENT_USD_PER_CALL, openai_usd: ai });
  return j;
}

/** "Score all": every job in Today that has no score yet. Descriptions in parallel (4 at a time), free rules
 *  score for all, then the AI reads the best 5. */
export async function scoreAll(ids: string[]): Promise<number> {
  const todo = ids.slice(0, 60);
  const done: FeedJob[] = [];
  for (let i = 0; i < todo.length; i += 4) {
    const part = await Promise.all(todo.slice(i, i + 4).map((id) => scoreOne(id, { ai: false }).catch(() => null)));
    for (const j of part) if (j) done.push(j);
  }
  const best = done.filter((j) => (j.score ?? 0) >= 60).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 5);
  for (const j of best) await scoreOne(j.id).catch(() => null);
  return done.filter((j) => j.score !== null).length;
}

// ---------------- is the job still open? ----------------
const CLOSED_PAGE = /no longer accepting applications|no longer available|job (has )?expired|position (has been )?filled|this job is closed|vacature is gesloten|niet langer beschikbaar/i;
/** company-site jobs: the page itself (404/410 or a "closed" notice). Never LinkedIn pages: those go through Serpent */
async function pageOpen(url: string): Promise<"open" | "closed" | "unknown"> {
  let u: URL; try { u = new URL(url); } catch { return "unknown"; }
  if (!/^https?:$/.test(u.protocol) || /(^|\.)linkedin\.com$/i.test(u.hostname)) return "unknown";
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(u, { redirect: "follow", cache: "no-store", signal: ctl.signal, headers: { Accept: "text/html,application/json" } });
    if (res.status === 404 || res.status === 410) return "closed";
    if (!res.ok) return "unknown";
    const body = (await res.text()).slice(0, 60000);
    if (/^\s*[{[]/.test(body)) { try { return closedSignal(JSON.parse(body)); } catch { /* not JSON */ } }
    return CLOSED_PAGE.test(body) ? "closed" : "open";
  } catch { return "unknown"; } finally { clearTimeout(t); }
}
/** check one saved job; records the answer on the job. LinkedIn costs one Serpent call */
export async function checkJob(id: string): Promise<{ state: "open" | "closed" | "unknown"; job: FeedJob | null }> {
  const j = await getFeedJob(id);
  if (!j) return { state: "unknown", job: null };
  let state: "open" | "closed" | "unknown" = "unknown";
  const meter: Meter = { calls: 0 };
  try {
    if (j.source === "linkedin") {
      const s = await getSettings(); const usage = await getUsage();
      if (serpentEnabled() && usage.serpent_usd < s.serpentBudget) state = await linkedinOpen(id.replace(/^li:/, ""), meter);
    } else if (j.url) state = await pageOpen(j.url);
  } catch (e) { console.error("[feed] open check failed:", e); }
  if (meter.calls) await addUsage({ serpent_calls: meter.calls, serpent_usd: meter.calls * SERPENT_USD_PER_CALL, openai_usd: 0 });
  const now = new Date().toISOString();
  const job = await patchJob(id, { checked_at: now, ...(state === "closed" ? { closed: j.closed || now } : state === "open" ? { closed: null } : {}) });
  return { state, job };
}
/** morning run: re-check ★ Saved jobs older than 2 days; a closed one leaves Saved after 3 days */
async function checkSaved() {
  const now = Date.now();
  const saved = await listSavedLite();
  for (const j of saved) if (j.closed && now - Date.parse(j.closed) > 3 * 864e5) await patchJob(j.id, { saved: null });
  const due = saved.filter((j) => !j.closed && now - Date.parse(j.found_at) > 2 * 864e5 && (!j.checked_at || now - Date.parse(j.checked_at) > 20 * 36e5)).slice(0, 20);
  for (const j of due) await checkJob(j.id);
}
