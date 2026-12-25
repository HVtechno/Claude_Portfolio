// Serpent API (apiserpent.com): LinkedIn job search + job details, and the Jobs API (company career sites).
// Key: SERPENT_API_KEY (Render env), sent as the X-API-Key header. Pay as you go: about $0.50 per 1,000 calls.
// Response field names are read defensively, so small changes on Serpent's side don't break the search.
const BASE = process.env.SERPENT_BASE_URL || "https://apiserpent.com/api"; // override only for local tests
export const SERPENT_USD_PER_CALL = 0.0005;
export const serpentEnabled = () => !!process.env.SERPENT_API_KEY;

export class SerpentError extends Error { constructor(public code: string, msg: string) { super(msg); } }
export interface Meter { calls: number }

type Obj = Record<string, unknown>;
async function call(p: string, params: Record<string, string | number | undefined>, meter: Meter): Promise<Obj> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
  try {
    meter.calls++;
    const res = await fetch(`${BASE}${p}?${q}`, { headers: { "X-API-Key": process.env.SERPENT_API_KEY || "", Accept: "application/json" }, cache: "no-store", signal: ctl.signal });
    if (res.status === 402) throw new SerpentError("insufficient_credits", "Serpent API: not enough credit");
    if (res.status === 401 || res.status === 403) throw new SerpentError("bad_key", "Serpent API: key refused");
    if (!res.ok) throw new SerpentError(`http_${res.status}`, `Serpent API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as Obj;
  } finally { clearTimeout(t); }
}
/** the first array of objects in a response ({data:{jobs:[…]}} today; tolerant of other wrappers) */
function rows(r: Obj): Obj[] {
  const seen = new Set<unknown>();
  const walk = (v: unknown, d: number): Obj[] | null => {
    if (!v || typeof v !== "object" || seen.has(v) || d > 4) return null;
    seen.add(v);
    if (Array.isArray(v)) return v.length && typeof v[0] === "object" ? (v as Obj[]) : null;
    const o = v as Obj;
    for (const k of ["jobs", "results", "items"]) { const x = walk(o[k], d + 1); if (x) return x; }
    for (const k of Object.keys(o)) { const x = walk(o[k], d + 1); if (x) return x; }
    return null;
  };
  return walk(r, 0) || [];
}
const str = (o: Obj, ...keys: string[]) => { for (const k of keys) { const v = o[k]; if (typeof v === "string" && v.trim()) return v.trim(); if (typeof v === "number") return String(v); } return ""; };
/** longest text under a key that looks like a description */
function description(o: Obj): string {
  let best = "";
  const walk = (v: unknown, k: string, d: number) => {
    if (d > 3 || !v) return;
    if (typeof v === "string") { if (/desc|summary|text|body|content/i.test(k) && !/html/i.test(k) && v.length > best.length) best = v; return; }
    if (typeof v === "object") for (const [kk, vv] of Object.entries(v as Obj)) walk(vv, kk, d + 1);
  };
  walk(o, "", 0);
  if (!best) { // only HTML available
    const h = str(o, "job_description_html", "description_html", "descriptionHtml");
    best = h ? htmlToText(h) : "";
  }
  return best.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 15000);
}
export function htmlToText(h: string) {
  return h.replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

export interface RawJob { source: "linkedin" | "career_site"; id: string; title: string; company: string; location: string; url: string; posted: string; via: string; text: string }

export async function linkedinSearch(keywords: string, opt: { location?: string; remote?: boolean; datePosted: "past_hour" | "past_24h" | "past_week"; start?: number }, meter: Meter): Promise<RawJob[]> {
  const r = await call("/linkedin/jobs", { keywords, location: opt.location, remote: opt.remote ? "remote" : undefined, date_posted: opt.datePosted, sort: "recent", start: opt.start ?? 0 }, meter);
  return rows(r).map((o) => ({
    source: "linkedin" as const, id: str(o, "job_id", "id"), title: str(o, "job_title", "title"), company: str(o, "company_name", "company"),
    location: str(o, "location", "job_location"), url: str(o, "job_url", "url", "link"), posted: str(o, "job_posted_date", "posted_at", "date"), via: "LinkedIn", text: "",
  })).filter((j) => j.id && j.title);
}
/** full description of one LinkedIn posting */
let fieldsLogged = false;
export async function linkedinJob(id: string, meter: Meter): Promise<{ text: string; applyUrl: string; applicants: number | null; poster: Poster | null }> {
  const r = await call("/linkedin/job", { job_id: id }, meter);
  const o = ((r.data && typeof r.data === "object" ? r.data : r) as Obj);
  if (!fieldsLogged) { // once per server start: only the field NAMES (no values), to check where Serpent puts the applicant count and poster
    fieldsLogged = true;
    console.log("[feed] Serpent job details fields:", Object.entries(o).map(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? `${k}{${Object.keys(v as Obj).join(",")}}` : Array.isArray(v) ? `${k}[${v.length}]` : k)).join(", "));
  }
  return { text: description(o), applyUrl: str(o, "apply_url", "job_apply_link", "applyUrl"), applicants: applicantsOf(o), poster: posterOf(o) };
}
export interface Poster { name: string; title?: string; url?: string }
/** applicant count: field names differ between providers ("num_applicants", "applicants": "Over 200 applicants", …) */
export function applicantsOf(o: Obj): number | null {
  let found: number | null = null;
  const num = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.round(v);
    if (typeof v === "string") { const m = v.replace(/[.,](?=\d{3}\b)/g, "").match(/(\d+)\s*\+?/); if (m) return Number(m[1]); }
    return null;
  };
  const walk = (v: unknown, k: string, d: number) => {
    if (found !== null || d > 3 || v === null || v === undefined) return;
    if (/applicant|applied|applications_?count/i.test(k) && (typeof v === "number" || typeof v === "string")) { const n = num(v); if (n !== null) { found = n; return; } }
    if (typeof v === "string" && v.length < 80) { const m = v.match(/(?:over\s+|more than\s+)?(\d[\d,.]*)\+?\s+(?:applicants|people (?:clicked apply|applied)|sollicitanten)/i); if (m) { found = Number(m[1].replace(/[,.]/g, "")); return; } }
    if (Array.isArray(v)) { for (const x of v.slice(0, 20)) walk(x, k, d + 1); return; }
    if (typeof v === "object") for (const [kk, vv] of Object.entries(v as Obj)) walk(vv, kk, d + 1);
  };
  walk(o, "", 0);
  return found;
}
/** who posted the job (LinkedIn "Meet the hiring team" / job poster), when the response carries it */
export function posterOf(o: Obj): Poster | null {
  for (const [k, v] of Object.entries(o)) {
    if (!/poster|hiring_?(team|manager)|recruiter|posted_?by|job_?poster/i.test(k) || !v) continue;
    const x = (Array.isArray(v) ? v[0] : v) as unknown;
    if (typeof x === "string" && x.trim().length > 2 && x.length < 80) return { name: x.trim() };
    if (x && typeof x === "object") {
      const p = x as Obj;
      const name = str(p, "name", "full_name", "fullName", "poster_name");
      if (name) return { name, title: str(p, "title", "headline", "position", "subtitle") || undefined, url: str(p, "url", "profile_url", "linkedin_url", "profileUrl") || undefined };
    }
  }
  return null;
}
/** is a LinkedIn posting still open? One details call. "unknown" when the answer isn't clear */
export async function linkedinOpen(id: string, meter: Meter): Promise<"open" | "closed" | "unknown"> {
  let r: Obj;
  try { r = await call("/linkedin/job", { job_id: id }, meter); }
  catch (e) { if (e instanceof SerpentError && (e.code === "http_404" || e.code === "http_410")) return "closed"; throw e; }
  return closedSignal((r.data && typeof r.data === "object" ? r.data : r) as Obj);
}
const CLOSED_TEXT = /no longer accepting applications|no longer available|job (has )?expired|position (has been )?filled|this job is closed|vacature is gesloten|niet langer beschikbaar/i;
/** looks through a job response for a closed marker (field names differ between providers) */
export function closedSignal(o: Obj): "open" | "closed" | "unknown" {
  let verdict: "open" | "closed" | "unknown" = "unknown";
  const walk = (v: unknown, k: string, d: number) => {
    if (d > 3 || v === null || v === undefined || verdict === "closed") return;
    if (typeof v === "boolean") {
      if (/closed|expired|no_?longer|filled/i.test(k)) verdict = v ? "closed" : verdict === "unknown" ? "open" : verdict;
      else if (/^(is_?)?(active|open|accepting|applications_?open|accepting_?applications)$/i.test(k)) verdict = v ? (verdict === "unknown" ? "open" : verdict) : "closed";
      return;
    }
    if (typeof v === "string") {
      if (/status|state/i.test(k) && /closed|expired|inactive|filled/i.test(v)) verdict = "closed";
      else if (v.length < 300 && CLOSED_TEXT.test(v)) verdict = "closed";
      return;
    }
    if (typeof v === "object") for (const [kk, vv] of Object.entries(v as Obj)) walk(vv, kk, d + 1);
  };
  walk(o, "", 0);
  if (verdict === "unknown" && (str(o, "job_title", "title") || description(o).length > 200)) verdict = "open";
  return verdict;
}
export async function careerSiteSearch(query: string, opt: { country?: string; remote?: boolean; datePosted: "past_day" | "past_3days" | "past_week"; num?: number }, meter: Meter): Promise<RawJob[]> {
  const r = await call("/jobs/search", { query, country: opt.country, remote: opt.remote ? "remote" : undefined, date_posted: opt.datePosted, num: opt.num ?? 20 }, meter);
  return rows(r).map((o) => ({
    source: "career_site" as const, id: str(o, "job_id", "id"), title: str(o, "job_title", "title"), company: str(o, "employer_name", "company_name", "company"),
    location: str(o, "job_location", "location"), url: str(o, "job_apply_link", "job_url", "url"), posted: str(o, "job_posted_at", "posted_at"),
    via: str(o, "job_publisher") || "company site", text: description(o),
  })).filter((j) => j.id && j.title);
}
