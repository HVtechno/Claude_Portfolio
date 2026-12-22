// -----------------------------------------------------------------------------
// CV Engine · storage (server-side only). Same pattern as lib/cv/store.ts:
// Supabase over REST in production (run supabase/cv_engine.sql once),
// .data/engine.json locally. The service key never reaches the browser.
// -----------------------------------------------------------------------------

import { promises as fs } from "fs";
import path from "path";
import { randomBytes } from "crypto";
import type { CvData } from "../types";
import type { Fact, Job, LearnedTerm, Letter, LetterType, Match, Selection, Tailored } from "./index";

export interface Application {
  slug: string;
  created_at: string;
  updated_at: string;
  status: "draft" | "link sent" | "applied" | "interview" | "offer" | "rejected";
  active: boolean;
  expires_at: string | null;
  views: number;
  include: { cover: boolean; motivation: boolean };
  base_cv: CvData; // the published CV this was built from (snapshot)
  job: Job;
  match: Match;
  selection: Selection;
  tailored: Tailored;
  letters: Partial<Record<LetterType, Letter>>;
  facts?: Fact[];            // answers used for THIS application (from "Close the gaps")
  roles?: { org: string; role: string; when: string; location: string; virtual?: boolean }[];
  ach?: { id: string; ri: number; text: string }[];
  lettersStale?: boolean;    // CV changed after the letters were written
  published_at?: string;     // when you published this CV to /cv (never the letters)
}
export interface JobLog { at: string; title: string; company: string; score: number; verdict: string; reqs: string[]; unknown: string[] }

const SB_URL = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const useSb = () => !!(SB_URL && SB_KEY);

async function sb(p: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${p}`, {
    ...init, cache: "no-store",
    headers: { apikey: SB_KEY as string, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}: ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

const FILE = path.join(process.cwd(), ".data", "engine.json");
type FileDb = { apps: Application[]; jobs: JobLog[]; memory?: Fact[]; terms?: LearnedTerm[] };
async function readDb(): Promise<FileDb> {
  try { return JSON.parse(await fs.readFile(FILE, "utf8")); } catch { return { apps: [], jobs: [] }; }
}
async function writeDb(db: FileDb) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(db), "utf8");
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const newSuffix = () => randomBytes(4).toString("hex").slice(0, 5);
const kebab = (t: string) => (t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export function makeSlug(job: Pick<Job, "company" | "title">, mode: "co-role" | "co" | "role" | "recruiter", suffix: string, recruiter = "") {
  const co = kebab(job.company).split("-").filter((w) => w && !["bv", "nv", "group", "the", "inc", "ltd"].includes(w)).slice(0, 2).join("-");
  const role = kebab(job.title.replace(/\(.*?\)/g, "")).split("-").slice(0, 4).join("-");
  const parts = { "co-role": [co, role], co: [co || role], role: [role], recruiter: [kebab(recruiter).split("-")[0] || "recruiter", co] }[mode].filter(Boolean);
  let out = "";
  for (const w of parts.join("-").split("-")) { if ((out + "-" + w).length > 48 && out) break; out = out ? `${out}-${w}` : w; }
  return `${out || "application"}-${suffix}`;
}

// ------------------------------- applications --------------------------------
export async function saveApp(app: Application) {
  app.updated_at = new Date().toISOString();
  if (useSb()) {
    await sb("cv_applications", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ slug: app.slug, data: app, active: app.active, expires_at: app.expires_at, views: app.views, created_at: app.created_at, updated_at: app.updated_at }]),
    });
    return;
  }
  const db = await readDb();
  db.apps = [app, ...db.apps.filter((a) => a.slug !== app.slug)];
  await writeDb(db);
}
export async function getApp(slug: string): Promise<Application | null> {
  if (!SLUG_RE.test(slug)) return null;
  if (useSb()) {
    const rows = await sb(`cv_applications?slug=eq.${encodeURIComponent(slug)}&select=data,views,active,expires_at`);
    if (!rows?.[0]) return null;
    return { ...rows[0].data, views: rows[0].views, active: rows[0].active, expires_at: rows[0].expires_at };
  }
  return (await readDb()).apps.find((a) => a.slug === slug) || null;
}
export async function listApps(): Promise<Application[]> {
  if (useSb()) {
    const rows = await sb("cv_applications?select=data,views,active,expires_at&order=created_at.desc&limit=200");
    return (rows || []).map((r: { data: Application; views: number; active: boolean; expires_at: string | null }) => ({ ...r.data, views: r.views, active: r.active, expires_at: r.expires_at }));
  }
  return (await readDb()).apps;
}
export async function renameApp(oldSlug: string, app: Application) {
  await saveApp(app);
  if (oldSlug === app.slug) return;
  if (useSb()) { await sb(`cv_applications?slug=eq.${encodeURIComponent(oldSlug)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.apps = db.apps.filter((a) => a.slug !== oldSlug); await writeDb(db);
}
/** remove one application for good (its private link then answers "not found") */
export async function deleteApp(slug: string) {
  if (useSb()) { await sb(`cv_applications?slug=eq.${encodeURIComponent(slug)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.apps = db.apps.filter((a) => a.slug !== slug); await writeDb(db);
}
export async function countView(slug: string) {
  try {
    if (useSb()) { await sb("rpc/cv_app_view", { method: "POST", body: JSON.stringify({ p_slug: slug }) }); return; }
    const db = await readDb(); const a = db.apps.find((x) => x.slug === slug); if (a) { a.views++; await writeDb(db); }
  } catch (e) { console.error("[engine] view count failed:", e); }
}
/** what a recruiter may see: active and not expired */
export function isLive(app: Application | null): app is Application {
  return !!app && app.active && (!app.expires_at || new Date(app.expires_at).getTime() > Date.now());
}

// ------------------------------- job history (Insights) ----------------------
export async function logJob(j: JobLog) {
  try {
    if (useSb()) { await sb("cv_engine_jobs", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ ...j }]) }); return; }
    const db = await readDb(); db.jobs = [j, ...db.jobs].slice(0, 500); await writeDb(db);
  } catch (e) { console.error("[engine] job log failed:", e); }
}
export async function listJobs(): Promise<JobLog[]> {
  // Insights only look at the last 60 days, so they show what employers want now
  const since = new Date(Date.now() - JOB_DAYS * 864e5).toISOString();
  if (useSb()) return (await sb(`cv_engine_jobs?select=at,title,company,score,verdict,reqs,unknown&at=gte.${encodeURIComponent(since)}&order=at.desc&limit=500`)) || [];
  return (await readDb()).jobs.filter((j) => j.at >= since);
}
const JOB_DAYS = 60;
/** remove one job (every check of it) from Insights */
export async function forgetJob(title: string, company: string) {
  if (useSb()) { await sb(`cv_engine_jobs?title=eq.${encodeURIComponent(title)}&company=eq.${encodeURIComponent(company)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.jobs = db.jobs.filter((j) => !(j.title === title && j.company === company)); await writeDb(db);
}
/** empty the Insights job history (applications, memory and learned words are not touched) */
export async function clearJobs() {
  if (useSb()) { await sb("cv_engine_jobs?id=gt.0", { method: "DELETE" }); return; }
  const db = await readDb(); db.jobs = []; await writeDb(db);
}

// ------------------------------- engine memory (your answers) -----------------
// Separate from your CV: nothing here is ever written to /cv or the CV draft.
export async function listMemory(): Promise<Fact[]> {
  if (useSb()) return ((await sb("cv_engine_memory?select=data&order=updated_at.desc&limit=1000")) || []).map((r: { data: Fact }) => r.data);
  return (await readDb()).memory || [];
}
export async function saveMemory(facts: Fact[]) {
  if (!facts.length) return;
  if (useSb()) {
    await sb("cv_engine_memory", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(facts.map((f) => ({ key: f.key, data: f, updated_at: new Date().toISOString() }))) });
    return;
  }
  const db = await readDb();
  const keys = new Set(facts.map((f) => f.key));
  db.memory = [...facts, ...(db.memory || []).filter((f) => !keys.has(f.key))];
  await writeDb(db);
}
export async function forgetMemory(key: string) {
  if (useSb()) { await sb(`cv_engine_memory?key=eq.${encodeURIComponent(key)}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.memory = (db.memory || []).filter((f) => f.key !== key); await writeDb(db);
}

// ------------------------------- learned dictionary terms ---------------------
export async function listTerms(): Promise<LearnedTerm[]> {
  if (useSb()) return ((await sb("cv_engine_terms?select=data&limit=2000")) || []).map((r: { data: LearnedTerm }) => r.data);
  return (await readDb()).terms || [];
}
export async function saveTerms(terms: LearnedTerm[]) {
  if (!terms.length) return;
  if (useSb()) {
    await sb("cv_engine_terms", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(terms.map((t) => ({ term: t.term.toLowerCase(), data: t, updated_at: new Date().toISOString() }))) });
    return;
  }
  const db = await readDb();
  const keys = new Set(terms.map((t) => t.term.toLowerCase()));
  db.terms = [...terms, ...(db.terms || []).filter((t) => !keys.has(t.term.toLowerCase()))];
  await writeDb(db);
}
export async function forgetTerm(term: string) {
  if (useSb()) { await sb(`cv_engine_terms?term=eq.${encodeURIComponent(term.toLowerCase())}`, { method: "DELETE" }); return; }
  const db = await readDb(); db.terms = (db.terms || []).filter((t) => t.term.toLowerCase() !== term.toLowerCase()); await writeDb(db);
}
/** how often each unknown term appeared across the jobs you checked */
export async function unknownCounts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const j of await listJobs().catch(() => [])) new Set((j.unknown || []).map((u) => u.toLowerCase())).forEach((u) => (out[u] = (out[u] || 0) + 1));
  return out;
}
