// The "alarm clock": Supabase pg_cron calls the Studio's run route. Switching the job search off removes the
// schedule entirely (nothing runs); a pause leaves only a one-off "resume" alarm. See supabase/cv_engine_feed.sql.
import { sb, useSb, type FeedSettings } from "./store";

/** the site address the alarm calls back (CV_SITE_URL, else the address this request came in on) */
export const siteUrlOf = (req: Request) => process.env.CV_SITE_URL
  || `${req.headers.get("x-forwarded-proto") || "https"}://${req.headers.get("x-forwarded-host") || req.headers.get("host")}`;
export interface Sched { name: string; cron: string; url: string; headers: string; body: string }
/** current local time in the Netherlands */
export function amsNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
export const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
export const isPaused = (s: FeedSettings) => !!s.pausedUntil && new Date(s.pausedUntil).getTime() > Date.now();

/** which alarms the settings need (pg_cron runs in UTC; the run route checks the Amsterdam time itself) */
export function plan(s: FeedSettings, siteUrl: string, secret: string): Sched[] {
  if (!s.enabled) return [];
  const url = `${siteUrl.replace(/\/+$/, "")}/api/cv/engine/feed/run`;
  const headers = JSON.stringify({ "Content-Type": "application/json", "x-feed-secret": secret });
  const job = (name: string, cron: string, kind: string): Sched => ({ name, cron, url, headers, body: JSON.stringify({ kind }) });
  if (isPaused(s)) {
    const d = new Date(s.pausedUntil as string);
    return [job("cv-feed-resume", `0 6 ${d.getUTCDate()} ${d.getUTCMonth() + 1} *`, "resume")];
  }
  const [h, m] = s.time.split(":").map(Number);
  // Amsterdam is UTC+1 in winter and UTC+2 in summer: fire at both UTC hours, the route runs only once a day
  const jobs = [job("cv-feed-morning", `${m || 0} ${(h + 23) % 24},${(h + 22) % 24} * * *`, "morning")];
  if (s.daytime) jobs.push(job("cv-feed-day", "0 9,12,15,18 * * *", "day"));
  return jobs;
}

export async function applySchedule(s: FeedSettings, siteUrl: string): Promise<{ ok: boolean; note?: string; jobs: string[] }> {
  const secret = process.env.CV_FEED_SECRET || "";
  if (!useSb()) return { ok: false, note: "The schedule needs Supabase. Use “Run now” to test locally.", jobs: [] };
  if (s.enabled && secret.length < 24) return { ok: false, note: "Add CV_FEED_SECRET (at least 24 characters) in Render first.", jobs: [] };
  const jobs = plan(s, siteUrl, secret);
  try {
    await sb("rpc/cv_feed_schedule", { method: "POST", body: JSON.stringify({ p_jobs: jobs }) });
    return { ok: true, jobs: jobs.map((j) => `${j.name} (${j.cron} UTC)`) };
  } catch (e) {
    console.error("[feed] schedule failed:", e);
    return { ok: false, note: "Couldn't set the schedule. Run supabase/cv_engine_feed.sql in Supabase (it enables pg_cron and pg_net).", jobs: [] };
  }
}
export async function currentSchedule(): Promise<{ ready: boolean; jobs: { jobname: string; schedule: string }[] }> {
  if (!useSb()) return { ready: false, jobs: [] };
  try { return { ready: true, jobs: (await sb("rpc/cv_feed_schedules", { method: "POST", body: "{}" })) || [] }; }
  catch { return { ready: false, jobs: [] }; }
}
