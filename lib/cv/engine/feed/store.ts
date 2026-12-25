// Daily job search ("Today"): storage. Supabase when configured (supabase/cv_engine_feed.sql),
// otherwise a local file (.data/feed.json) for development. Owner-only data; never public.
import { promises as fs } from "fs";
import path from "path";
import type { Job, Match } from "../index";

/** "nl", "in", "gb", "us", "remote", or any country you add ("de", "ae", …; unknown ones as "x-<name>") */
export type Region = string;
export interface CustomRegion { code: string; name: string; iso?: string } // iso: the country a city is in (company-site search)
export interface FeedSettings {
  enabled: boolean;
  pausedUntil: string | null;   // ISO date; the schedule is removed while paused and comes back by itself
  time: string;                 // "07:30", Europe/Amsterdam
  minScore: number;             // shown in Today + counted in the morning notification
  topScore: number;             // "top pick" (and daytime alert, when on)
  morningPush: boolean; topPicks: boolean; daytime: boolean; badge: boolean;
  regions: Region[];             // active regions
  regionPrio: Record<string, "main" | "optional">; // main: searched with 2 roles; optional: 1 role
  customRegions: CustomRegion[];  // countries you added
  roles: string[];              // searched role titles (filled from your CV the first time)
  rolesOff: string[];           // (older versions turned roles off; now roles are simply deleted)
  skills: string[];             // skills to search by too (e.g. "Databricks"); jobs must still have a data/BI/cloud title
  sources: { linkedin: boolean; careers: boolean; feeds: boolean };
  lookback: "1h" | "24h" | "7d"; // how far back each search looks (default: the last 24 hours)
  serpentBudget: number; openaiBudget: number; // USD per month; the search stops for the month when reached
  lastMorning?: string;         // YYYY-MM-DD (Amsterdam) of the last morning run
  lastMorningAt?: string;       // when it finished: Today shows only jobs found since then (and at most 24 hours)
  lastRun?: { at: string; kind: string; checked: number; added: number; note?: string };
}
export const DEFAULT_SETTINGS: FeedSettings = {
  enabled: false, pausedUntil: null, time: "07:30", minScore: 80, topScore: 90,
  morningPush: true, topPicks: true, daytime: false, badge: true,
  regions: ["nl", "in", "remote", "gb", "us"], regionPrio: { nl: "main", in: "main", remote: "main", gb: "optional", us: "optional" }, customRegions: [],
  roles: [], rolesOff: [], skills: [],
  sources: { linkedin: true, careers: true, feeds: true }, lookback: "24h", serpentBudget: 3, openaiBudget: 3,
};

export interface FeedJob {
  id: string;            // "li:<id>", "cs:<id>", "fd:<company>:<id>"
  key: string;           // normalised title|company, to spot the same job from two sources
  found_at: string; posted_at: string | null;
  source: "linkedin" | "career_site" | "feed"; via: string; url: string;
  title: string; company: string; location: string; region: Region | "";
  text: string; full: boolean;           // full description (exact score) or short one (quick score)
  score: number | null; verdict: string; ai: boolean; why: string; tags: string[];
  status: "new" | "seen" | "dismissed" | "tailored";
  saved?: string | null;      // when ★ Saved (kept past the 30-day clean-up until tailored or removed)
  closed?: string | null;     // when the posting was found closed
  checked_at?: string | null; // last "is it still open?" check
  applicants?: number | null; // how many applied (LinkedIn, via Serpent job details), when known
  poster?: { name: string; title?: string; url?: string } | null; // who posted the job, when known
  job: Job | null; match: Match | null; labels: Record<string, string>;
}
export interface FeedCompany { name: string; feed: "greenhouse" | "lever" | "ashby" | "recruitee" | "none"; board: string; found_at: string; checked_at: string | null; jobs: number; best: number; blocked: boolean }
export interface PushSub { endpoint: string; keys: { p256dh: string; auth: string }; created_at: string; device?: string }
export interface FeedUsage { month: string; serpent_calls: number; serpent_usd: number; openai_usd: number }

const SB_URL = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
export const useSb = () => !!(SB_URL && SB_KEY);
export async function sb(p: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${p}`, {
    ...init, cache: "no-store",
    headers: { apikey: SB_KEY as string, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

const FILE = path.join(process.cwd(), ".data", "feed.json");
type FileDb = { settings?: FeedSettings; jobs: FeedJob[]; companies: FeedCompany[]; subs: PushSub[]; usage: FeedUsage[] };
async function readDb(): Promise<FileDb> {
  try { return { jobs: [], companies: [], subs: [], usage: [], ...JSON.parse(await fs.readFile(FILE, "utf8")) }; } catch { return { jobs: [], companies: [], subs: [], usage: [] }; }
}
async function writeDb(db: FileDb) { // atomic: write a temp file, then rename
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db), "utf8"); await fs.rename(tmp, FILE);
}
/** one change at a time, so parallel saves (e.g. "Score all") never overwrite each other */
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(f: () => Promise<T>): Promise<T> { const r = chain.then(f, f); chain = r.catch(() => {}); return r; }
const UPSERT = { Prefer: "resolution=merge-duplicates,return=minimal" };

// ---- settings
export async function getSettings(): Promise<FeedSettings> {
  let s: Partial<FeedSettings> | undefined;
  if (useSb()) s = ((await sb("cv_feed_settings?id=eq.1&select=data")) || [])[0]?.data;
  else s = (await readDb()).settings;
  return { ...DEFAULT_SETTINGS, ...(s || {}), sources: { ...DEFAULT_SETTINGS.sources, ...(s?.sources || {}) }, regionPrio: { ...DEFAULT_SETTINGS.regionPrio, ...(s?.regionPrio || {}) } };
}
export function saveSettings(s: FeedSettings) { return locked(() => _saveSettings(s)); }
async function _saveSettings(s: FeedSettings) {
  if (useSb()) { await sb("cv_feed_settings", { method: "POST", headers: UPSERT, body: JSON.stringify([{ id: 1, data: s, updated_at: new Date().toISOString() }]) }); return; }
  const db = await readDb(); db.settings = s; await writeDb(db);
}

// ---- jobs
export async function getFeedJob(id: string): Promise<FeedJob | null> {
  if (useSb()) return ((await sb(`cv_feed_jobs?id=eq.${encodeURIComponent(id)}&select=data`)) || [])[0]?.data || null;
  return (await readDb()).jobs.find((j) => j.id === id) || null;
}
/** Today's list without the heavy parts (full text, engine job, match): fast to load on the phone */
export type FeedLite = Omit<FeedJob, "text" | "job" | "match" | "labels">;
export async function listFeedLite(sinceIso: string, limit = 300): Promise<FeedLite[]> {
  const F = ["id", "key", "found_at", "posted_at", "source", "via", "url", "title", "company", "location", "region", "full", "score", "verdict", "ai", "why", "tags", "status", "saved", "closed", "checked_at", "applicants", "poster"];
  if (useSb()) {
    const sel = F.map((f) => `${f}:data->${f}`).join(",");
    return (await sb(`cv_feed_jobs?select=${sel}&found_at=gte.${encodeURIComponent(sinceIso)}&status=neq.dismissed&order=found_at.desc&limit=${limit}`)) || [];
  }
  return (await readDb()).jobs.filter((j) => j.found_at >= sinceIso && j.status !== "dismissed").slice(0, limit).map(lite);
}
const lite = ({ text, job, match, labels, ...r }: FeedJob): FeedLite => { void text; void job; void match; void labels; return r; };
/** ★ Saved jobs of any age (tailored ones drop out) */
export async function listSavedLite(): Promise<FeedLite[]> {
  if (useSb()) {
    const F = ["id", "key", "found_at", "posted_at", "source", "via", "url", "title", "company", "location", "region", "full", "score", "verdict", "ai", "why", "tags", "status", "saved", "closed", "checked_at", "applicants", "poster"];
    const sel = F.map((f) => `${f}:data->${f}`).join(",");
    return (await sb(`cv_feed_jobs?select=${sel}&data->>saved=not.is.null&status=in.(new,seen)&limit=200`)) || [];
  }
  return (await readDb()).jobs.filter((j) => j.saved && (j.status === "new" || j.status === "seen")).map(lite);
}
/** change a few fields of one saved job */
export function patchJob(id: string, patch: Partial<FeedJob>) { return locked(() => _patchJob(id, patch)); }
async function _patchJob(id: string, patch: Partial<FeedJob>): Promise<FeedJob | null> {
  if (useSb()) {
    const row = ((await sb(`cv_feed_jobs?id=eq.${encodeURIComponent(id)}&select=data`)) || [])[0];
    if (!row) return null;
    const data = { ...row.data, ...patch };
    await sb(`cv_feed_jobs?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ data }) });
    return data;
  }
  const db = await readDb(); const j = db.jobs.find((x) => x.id === id);
  if (!j) return null;
  Object.assign(j, patch); await writeDb(db); return j;
}
export async function listFeed(days = 7): Promise<FeedJob[]> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  if (useSb()) return ((await sb(`cv_feed_jobs?select=data&found_at=gte.${encodeURIComponent(since)}&order=found_at.desc&limit=400`)) || []).map((r: { data: FeedJob }) => r.data);
  return (await readDb()).jobs.filter((j) => j.found_at >= since);
}
/** ids and keys seen in the last 30 days (dismissed included), so nothing is shown twice */
export async function seenKeys(): Promise<{ ids: Set<string>; keys: Set<string> }> {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const rows: { id: string; key: string }[] = useSb()
    ? (await sb(`cv_feed_jobs?select=id,key&found_at=gte.${encodeURIComponent(since)}&limit=5000`)) || []
    : (await readDb()).jobs.filter((j) => j.found_at >= since);
  // ★ Saved jobs count as seen whatever their age, so a new search never overwrites them
  for (const j of await listSavedLite().catch(() => [] as FeedLite[])) rows.push({ id: j.id, key: j.key });
  return { ids: new Set(rows.map((r) => r.id)), keys: new Set(rows.map((r) => r.key)) };
}
export function saveFeedJobs(jobs: FeedJob[]) { return locked(() => _saveFeedJobs(jobs)); }
async function _saveFeedJobs(jobs: FeedJob[]) {
  if (!jobs.length) return;
  if (useSb()) {
    await sb("cv_feed_jobs", { method: "POST", headers: UPSERT, body: JSON.stringify(jobs.map((j) => ({ id: j.id, key: j.key, found_at: j.found_at, status: j.status, data: j }))) });
    return;
  }
  const db = await readDb(); const ids = new Set(jobs.map((j) => j.id));
  db.jobs = [...jobs, ...db.jobs.filter((j) => !ids.has(j.id))].slice(0, 3000); await writeDb(db);
}
export function setJobStatus(id: string, status: FeedJob["status"]) { return locked(() => _setJobStatus(id, status)); }
async function _setJobStatus(id: string, status: FeedJob["status"]) {
  if (useSb()) {
    const row = ((await sb(`cv_feed_jobs?id=eq.${encodeURIComponent(id)}&select=data`)) || [])[0];
    if (!row) return;
    await sb(`cv_feed_jobs?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status, data: { ...row.data, status } }) });
    return;
  }
  const db = await readDb(); const j = db.jobs.find((x) => x.id === id); if (j) { j.status = status; await writeDb(db); }
}
export function pruneFeed() { return locked(() => _pruneFeed()); }
async function _pruneFeed() {
  const before = new Date(Date.now() - 30 * 864e5).toISOString();
  // older than 30 days goes, except ★ Saved jobs you haven't tailored or removed yet
  if (useSb()) { await sb(`cv_feed_jobs?found_at=lt.${encodeURIComponent(before)}&or=(data->>saved.is.null,status.in.(tailored,dismissed))`, { method: "DELETE" }); return; }
  const db = await readDb(); db.jobs = db.jobs.filter((j) => j.found_at >= before || (!!j.saved && (j.status === "new" || j.status === "seen"))); await writeDb(db);
}

// ---- companies the engine found
export async function listCompanies(): Promise<FeedCompany[]> {
  if (useSb()) return ((await sb("cv_feed_companies?select=data&limit=1000")) || []).map((r: { data: FeedCompany }) => r.data);
  return (await readDb()).companies;
}
export function saveCompanies(cs: FeedCompany[]) { return locked(() => _saveCompanies(cs)); }
async function _saveCompanies(cs: FeedCompany[]) {
  if (!cs.length) return;
  if (useSb()) { await sb("cv_feed_companies", { method: "POST", headers: UPSERT, body: JSON.stringify(cs.map((c) => ({ name: c.name, data: c }))) }); return; }
  const db = await readDb(); const names = new Set(cs.map((c) => c.name));
  db.companies = [...cs, ...db.companies.filter((c) => !names.has(c.name))]; await writeDb(db);
}

// ---- push subscriptions (one per device that switched notifications on)
export async function listSubs(): Promise<PushSub[]> {
  if (useSb()) return ((await sb("cv_push_subs?select=data")) || []).map((r: { data: PushSub }) => r.data);
  return (await readDb()).subs;
}
export function saveSub(s: PushSub) { return locked(() => _saveSub(s)); }
async function _saveSub(s: PushSub) {
  if (useSb()) {
    await sb("cv_push_subs", { method: "POST", headers: UPSERT, body: JSON.stringify([{ endpoint: s.endpoint, data: s }]) });
    // the same phone or browser switching on again replaces its old entry instead of adding one
    if (s.device) await sb(`cv_push_subs?data->>device=eq.${encodeURIComponent(s.device)}&endpoint=neq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" });
    return;
  }
  const db = await readDb(); db.subs = [s, ...db.subs.filter((x) => x.endpoint !== s.endpoint && !(s.device && x.device === s.device))]; await writeDb(db);
}
/** remove every device except this one */
export function keepOnlySub(endpoint: string) { return locked(async () => {
  if (useSb()) { await sb(`cv_push_subs?endpoint=neq.${encodeURIComponent(endpoint)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.subs = db.subs.filter((x) => x.endpoint === endpoint); await writeDb(db);
}); }
export function deleteSub(endpoint: string) { return locked(() => _deleteSub(endpoint)); }
async function _deleteSub(endpoint: string) {
  if (useSb()) { await sb(`cv_push_subs?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.subs = db.subs.filter((x) => x.endpoint !== endpoint); await writeDb(db);
}

// ---- monthly usage (budgets)
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
export async function getUsage(month = monthKey()): Promise<FeedUsage> {
  const blank = { month, serpent_calls: 0, serpent_usd: 0, openai_usd: 0 };
  if (useSb()) return ((await sb(`cv_feed_usage?month=eq.${month}&select=month,serpent_calls,serpent_usd,openai_usd`)) || [])[0] || blank;
  return (await readDb()).usage.find((u) => u.month === month) || blank;
}
export function addUsage(add: { serpent_calls: number; serpent_usd: number; openai_usd: number }) { return locked(() => _addUsage(add)); }
async function _addUsage(add: { serpent_calls: number; serpent_usd: number; openai_usd: number }) {
  const u = await getUsage();
  const next = { month: u.month, serpent_calls: u.serpent_calls + add.serpent_calls, serpent_usd: +(Number(u.serpent_usd) + add.serpent_usd).toFixed(4), openai_usd: +(Number(u.openai_usd) + add.openai_usd).toFixed(4) };
  if (useSb()) { await sb("cv_feed_usage", { method: "POST", headers: UPSERT, body: JSON.stringify([next]) }); return next; }
  const db = await readDb(); db.usage = [next, ...db.usage.filter((x) => x.month !== next.month)].slice(0, 24); await writeDb(db); return next;
}
