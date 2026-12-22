// The daily job search. Finds new jobs (Serpent API: LinkedIn + company career sites; free company feeds),
// scores every one with your own engine (free rules), lets the AI read only the best few, saves them for
// "Today" and sends the notification. Budgets stop it for the month; switched off, it never runs.
import { getPublished } from "@/lib/cv/store";
import { analyse, labelsFor, type Job, type Match } from "../index";
import { aiEnabled } from "../ai";
import { loadEngine } from "../api";
import { saveTerms } from "../store";
import type { CvData } from "@/lib/cv/types";
import { careerSiteSearch, linkedinJob, linkedinSearch, serpentEnabled, SERPENT_USD_PER_CALL, SerpentError, type Meter, type RawJob } from "./serpent";
import { detectFeed, readFeed } from "./careers";
import { sendPush } from "./push";
import { amsNow, isPaused, toMinutes } from "./schedule";
import {
  addUsage, getSettings, getUsage, listCompanies, pruneFeed, saveCompanies, saveFeedJobs, saveSettings, seenKeys,
  type FeedCompany, type FeedJob, type FeedSettings, type Region,
} from "./store";

export type RunKind = "morning" | "day" | "manual";
export interface RunSummary { ran: boolean; reason?: string; checked: number; added: number; good: number; serpentCalls: number; serpentUsd: number; openaiUsd: number; notes: string[] }

const LOC: Record<Region, string> = { nl: "Netherlands", in: "India", gb: "United Kingdom", us: "United States", remote: "Europe" };
const REGION_RE: [Region, RegExp][] = [
  ["nl", /netherlands|nederland|amsterdam|rotterdam|utrecht|den haag|the hague|eindhoven|leiden|haarlem|amstelveen|delft|\bnl\b/i],
  ["in", /india|bengaluru|bangalore|chennai|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|kolkata|kochi|coimbatore/i],
  ["gb", /united kingdom|\buk\b|england|scotland|wales|london|manchester|edinburgh|birmingham|cambridge|bristol/i],
  ["us", /united states|\busa\b|\bus\b|new york|california|texas|seattle|boston|chicago|atlanta|, [A-Z]{2}\b/],
  ["remote", /remote|anywhere|work from home/i],
];
const TITLE_YES = /\b(data|bi|business intelligence|analytics|etl|elt|azure|databricks|spark|cloud|platform|ml|machine learning|ai|mlops|dataops|big data|lakehouse|integration|fabric|power bi)\b/i;
const TITLE_ROLE = /engineer|engineering|developer|architect|lead|consultant|specialist|analyst|manager|head|ontwikkelaar|owner/i;
const TITLE_NO = /\b(sales|account (manager|executive)|recruit\w*|nurse|teacher|marketing|intern|internship|stage|stagiair|werkstudent|student|trainee|junior|graduate|driver|customer service|call ?cent(er|re)|cashier|mechanic|clerk|data entry|label+ing|annotat\w*|warehouse (worker|operative|associate))\b/i;
export const relevantTitle = (t: string) => TITLE_YES.test(t) && TITLE_ROLE.test(t) && !TITLE_NO.test(t);
const VISA = /right to work|authori[sz]ed to work|work authori[sz]ation|visa sponsorship|sponsorship|work permit|eligible to work|must be (a )?(us|u\.s\.) (citizen|person)|security clearance/i;
const norm = (x: string) => x.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const keyOf = (title: string, company: string) => `${norm(title)}|${norm(company)}`;
export function regionOf(loc: string, searched?: Region): Region | "" {
  for (const [r, re] of REGION_RE) if (re.test(loc)) return r;
  return searched || "";
}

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

    type Cand = RawJob & { sourceKind: FeedJob["source"]; fid: string; region: Region | "" };
    const cands: Cand[] = [];
    const push = (j: RawJob, sourceKind: FeedJob["source"], fid: string, searched?: Region) => {
      const region = regionOf(j.location, searched);
      if (!region || !s.regions.includes(region as Region)) return;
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

    // 1) LinkedIn (Serpent): new postings for each region × role
    if (s.sources.linkedin) for (const region of s.regions) for (const role of roles.slice(0, big ? 2 : 1)) {
      const list = await serpent(() => linkedinSearch(role, { location: LOC[region], remote: region === "remote", datePosted: "past_24h" }, meter));
      for (const j of list || []) push(j, "linkedin", `li:${j.id}`, region);
    }
    // 2) company career sites (Serpent Jobs API), morning only
    if (big && s.sources.careers && roles[0]) for (const region of s.regions) {
      const list = await serpent(() => careerSiteSearch(roles[0], { country: region === "remote" ? undefined : region, remote: region === "remote", datePosted: "past_day", num: 20 }, meter));
      for (const j of list || []) push(j, "career_site", `cs:${j.id}`, region === "remote" ? "remote" : region);
    }
    // 3) free company feeds for companies the engine found, morning only
    const touched = new Set<FeedCompany>();
    if (big && s.sources.feeds) {
      const watch = companies.filter((c) => c.feed !== "none" && !c.blocked).sort((a, b) => b.best - a.best).slice(0, 25);
      const since = Date.now() - 3 * 864e5;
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
    const pool = cands.slice(0, big ? 70 : 25);

    // 4) full descriptions for LinkedIn jobs (one call each), best-looking titles first
    let details = 0;
    for (const c of pool) {
      if (c.text || c.sourceKind !== "linkedin" || details >= (big ? 40 : 12)) continue;
      const d = await serpent(() => linkedinJob(c.id, meter));
      details++;
      if (d?.text) { c.text = d.text; if (d.applyUrl) c.url = c.url || d.applyUrl; }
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
        tags, status: "new", job, match, labels,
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

    // 7) notification
    const good = rows.filter((r) => r.full && (r.score || 0) >= s.minScore).sort((a, b) => (b.score || 0) - (a.score || 0));
    const waiting = rows.filter((r) => !r.full && relevantTitle(r.title)).length;
    sum.good = good.length;
    if (kind !== "day" && s.morningPush && good.length) {
      const t = good[0];
      const pick = s.topPicks && (t.score || 0) >= s.topScore ? "⭐ Top pick" : "Best";
      await sendPush({
        title: `🎯 ${good.length} new job${good.length > 1 ? "s" : ""} at ${s.minScore}+ today`,
        body: `${pick}: ${t.title}${t.company ? ` · ${t.company}` : ""} (${t.score})${waiting ? ` · +${waiting} need the full text` : ""}`,
        url: "/cv/studio", badge: s.badge ? good.length : 0, tag: "cv-feed-morning",
      });
    }
    if (kind === "day" && s.daytime) for (const t of good.filter((r) => (r.score || 0) >= s.topScore).slice(0, 2)) {
      await sendPush({ title: `⚡ ${t.score} · ${t.title}`, body: [t.company, t.location].filter(Boolean).join(" · "), url: "/cv/studio", tag: `cv-feed-${t.id}` });
    }

    // remember this run (re-read settings so changes made meanwhile are kept)
    const latest = await getSettings();
    if (!latest.roles.length) latest.roles = s.roles;
    latest.lastRun = { at: now, kind, checked: sum.checked, added: sum.added, note: sum.notes[0] };
    if (kind === "morning") latest.lastMorning = local.date;
    await saveSettings(latest);
    sum.ran = true;
    return sum;
  } finally { running = false; }
}
