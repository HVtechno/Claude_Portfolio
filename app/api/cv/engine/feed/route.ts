// GET  /api/cv/engine/feed            -> Today's jobs, settings, usage, schedule and notification status (owner only)
// GET  /api/cv/engine/feed?companies=1 -> the companies the engine found
// GET  /api/cv/engine/feed?range=week -> the last 7 days (All jobs › This week)
// PATCH /api/cv/engine/feed { action: "settings" | "dismiss" | "seen" | "block" | "save" | "check", ... }
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { bad, deny, readJson } from "@/lib/cv/engine/api";
import { COUNTRIES, activeRoles, checkJob, defaultRoles, isRunning, scoreAll, scoreOne } from "@/lib/cv/engine/feed/run";
import { applySchedule, currentSchedule, siteUrlOf } from "@/lib/cv/engine/feed/schedule";
import { pushEnabled, vapidPublicKey } from "@/lib/cv/engine/feed/push";
import { serpentEnabled } from "@/lib/cv/engine/feed/serpent";
import {
  getFeedJob, getSettings, getUsage, listCompanies, listFeedLite, listSavedLite, listSubs, patchJob, saveCompanies, saveSettings, setJobStatus, type FeedLite, type FeedSettings, type Region,
} from "@/lib/cv/engine/feed/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const CODE = /^(remote|[a-z]{2}|x-[a-z0-9-]{2,30})$/;
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : d);

/** Today = jobs found since the last morning run, and never older than 24 hours */
const todaySince = (s: FeedSettings) => new Date(Math.max(Date.now() - 864e5, s.lastMorningAt ? Date.parse(s.lastMorningAt) - 5 * 6e4 : 0)).toISOString();
async function state() {
  const s = await getSettings();
  if (!s.roles.length) { s.roles = defaultRoles(await getPublished()); await saveSettings(s).catch(() => {}); }
  const since = todaySince(s);
  const [recent, saved, usage, companies, sched, subs] = await Promise.all([
    listFeedLite(new Date(Date.now() - 5 * 864e5).toISOString(), 800), listSavedLite().catch(() => []), getUsage(), listCompanies().catch(() => []), currentSchedule(), listSubs().catch(() => []),
  ]);
  // Today's jobs, plus earlier good matches (70+) not acted on yet (carry-over), plus ★ Saved ones
  const carry = (j: FeedLite) => j.found_at < since && (j.score ?? 0) >= 70 && (j.status === "new" || j.status === "seen") && !j.closed;
  const list = recent.filter((j) => j.found_at >= since || carry(j) || j.saved);
  const have = new Set(list.map((j) => j.id));
  for (const j of saved) if (!have.has(j.id)) list.push(j);
  return {
    todaySince: since,
    settings: s, roles: activeRoles(s), jobs: list, usage, countries: Object.fromEntries(Object.entries(COUNTRIES).map(([k, v]) => [k, v.name])),
    companies: { found: companies.length, withFeed: companies.filter((c) => c.feed !== "none").length },
    schedule: sched, running: isRunning(),
    ready: { serpent: serpentEnabled(), push: pushEnabled(), devices: subs.length, publicKey: vapidPublicKey() },
  };
}

export async function GET(req: Request) {
  if (!isAuthed()) return deny();
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (id) { const j = await getFeedJob(id); return j ? NextResponse.json({ job: j }) : bad("not_found", 404); }
    if (new URL(req.url).searchParams.get("range") === "week") {
      // the last 7 days for "All jobs › This week": up to 40 per day, best first
      const rows = (await listFeedLite(new Date(Date.now() - 7 * 864e5).toISOString(), 1500)).filter((j) => j.status === "new" || j.status === "seen");
      const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
      const by = new Map<string, FeedLite[]>();
      for (const j of rows) { const d = day(j.found_at); if (!by.has(d)) by.set(d, []); by.get(d)!.push(j); }
      const jobs = [...by.values()].flatMap((js) => js.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 40));
      return NextResponse.json({ jobs });
    }
    if (new URL(req.url).searchParams.get("companies")) {
      const cs = (await listCompanies()).sort((a, b) => Number(a.blocked) - Number(b.blocked) || b.best - a.best);
      return NextResponse.json({ companies: cs });
    }
    return NextResponse.json(await state());
  } catch (e) {
    console.error("[feed] state failed:", e);
    return bad("feed_failed", 500);
  }
}

export async function PATCH(req: Request) {
  if (!isAuthed()) return deny();
  const b = await readJson(req);
  if (!b) return bad();
  try {
    if (b.action === "dismiss" || b.action === "seen" || b.action === "tailored") {
      const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).filter((x): x is string => typeof x === "string").slice(0, 50);
      const st = b.action === "dismiss" ? "dismissed" : b.action === "seen" ? "seen" : "tailored";
      for (const id of ids) await setJobStatus(id, st);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "save" && typeof b.id === "string") {
      const j = await patchJob(b.id, { saved: b.saved ? new Date().toISOString() : null });
      return j ? NextResponse.json({ ok: true, saved: j.saved || null }) : bad("not_found", 404);
    }
    if (b.action === "check" && typeof b.id === "string") {
      const r = await checkJob(b.id);
      if (!r.job) return bad("not_found", 404);
      return NextResponse.json({ state: r.state, closed: r.job.closed || null, checked_at: r.job.checked_at || null });
    }
    if (b.action === "scoreAll") {
      const s = await getSettings();
      const pending = (await listFeedLite(todaySince(s))).filter((j) => j.score === null && j.status !== "tailored").map((j) => j.id);
      const n = await scoreAll(pending);
      return NextResponse.json({ ...(await state()), scored: n, pending: pending.length });
    }
    if (b.action === "score" && typeof b.id === "string") {
      const j = await scoreOne(b.id);
      return j ? NextResponse.json({ job: j }) : bad("not_found", 404);
    }
    if (b.action === "block" && typeof b.company === "string") {
      const cs = await listCompanies();
      const c = cs.find((x) => x.name.toLowerCase() === String(b.company).toLowerCase())
        || { name: String(b.company).slice(0, 120), feed: "none" as const, board: "", found_at: new Date().toISOString(), checked_at: null, jobs: 0, best: 0, blocked: false };
      c.blocked = b.blocked !== false;
      await saveCompanies([c]);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "settings" && b.settings && typeof b.settings === "object") {
      const cur = await getSettings();
      const p = b.settings as Partial<FeedSettings>;
      const next: FeedSettings = {
        ...cur,
        enabled: typeof p.enabled === "boolean" ? p.enabled : cur.enabled,
        pausedUntil: p.pausedUntil === null ? null : typeof p.pausedUntil === "string" && !Number.isNaN(Date.parse(p.pausedUntil)) ? new Date(p.pausedUntil).toISOString() : cur.pausedUntil,
        time: typeof p.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : cur.time,
        minScore: num(p.minScore, 50, 99, cur.minScore), topScore: num(p.topScore, 60, 100, cur.topScore),
        morningPush: typeof p.morningPush === "boolean" ? p.morningPush : cur.morningPush,
        topPicks: typeof p.topPicks === "boolean" ? p.topPicks : cur.topPicks,
        daytime: typeof p.daytime === "boolean" ? p.daytime : cur.daytime,
        badge: typeof p.badge === "boolean" ? p.badge : cur.badge,
        regions: Array.isArray(p.regions) ? [...new Set((p.regions as unknown[]).filter((r): r is Region => typeof r === "string" && CODE.test(r)))].slice(0, 20) : cur.regions,
        regionPrio: p.regionPrio && typeof p.regionPrio === "object"
          ? Object.fromEntries(Object.entries(p.regionPrio).filter(([k, v]) => CODE.test(k) && (v === "main" || v === "optional")).slice(0, 30)) as FeedSettings["regionPrio"] : cur.regionPrio,
        customRegions: Array.isArray(p.customRegions)
          ? (p.customRegions as { code?: unknown; name?: unknown; iso?: unknown }[]).filter((c) => typeof c?.code === "string" && CODE.test(c.code) && typeof c.name === "string" && c.name.trim().length >= 2)
            .map((c) => ({ code: c.code as string, name: (c.name as string).trim().slice(0, 40), ...(typeof c.iso === "string" && /^[a-z]{2}$/.test(c.iso) ? { iso: c.iso } : {}) })).slice(0, 15) : cur.customRegions,
        lookback: p.lookback === "1h" || p.lookback === "24h" || p.lookback === "7d" ? p.lookback : cur.lookback,
        roles: Array.isArray(p.roles) ? [...new Set((p.roles as unknown[]).filter((r): r is string => typeof r === "string").map((r) => r.trim().slice(0, 60)).filter(Boolean))].slice(0, 8) : cur.roles,
        skills: Array.isArray(p.skills) ? [...new Set((p.skills as unknown[]).filter((r): r is string => typeof r === "string").map((r) => r.trim().slice(0, 40)).filter(Boolean))].slice(0, 8) : cur.skills,
        rolesOff: Array.isArray(p.rolesOff) ? (p.rolesOff as unknown[]).filter((r): r is string => typeof r === "string").slice(0, 8) : cur.rolesOff,
        sources: p.sources && typeof p.sources === "object" ? { ...cur.sources, ...Object.fromEntries(Object.entries(p.sources).filter(([k, v]) => k in cur.sources && typeof v === "boolean")) } : cur.sources,
        serpentBudget: num(p.serpentBudget, 0, 50, cur.serpentBudget), openaiBudget: num(p.openaiBudget, 0, 50, cur.openaiBudget),
      };
      if (next.topScore < next.minScore) next.topScore = next.minScore;
      await saveSettings(next);
      const schedChanged = ["enabled", "pausedUntil", "time", "daytime"].some((k) => JSON.stringify(next[k as keyof FeedSettings]) !== JSON.stringify(cur[k as keyof FeedSettings]));
      const sched = schedChanged ? await applySchedule(next, siteUrlOf(req)) : null;
      return NextResponse.json({ ...(await state()), scheduleResult: sched });
    }
    return bad();
  } catch (e) {
    console.error("[feed] patch failed:", e);
    return bad("feed_failed", 500);
  }
}
