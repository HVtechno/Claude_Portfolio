"use client";
// -----------------------------------------------------------------------------
// CV Studio as a job agent — the owner's app at /cv/studio (iPhone home-screen app + web).
// Today (what the agent found and got ready) · Jobs (everything it found) · Me (what it
// knows, where and how it searches, notifications, usage, CV, applications, insights).
// The ask bar opens "Show me a job" (paste, camera, screenshots). The job flow (fit → gaps →
// tailored CV → letters → ready to send) is the same engine as before.
// The previous UI is components/cv/engine/CvStudio.tsx (untouched) and old-features/.
// -----------------------------------------------------------------------------
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CvData, CvJob } from "@/lib/cv/types";
import type { Fact, GapItem, Job, LearnedTerm, Letter, LetterType, Match, Remembered } from "@/lib/cv/engine";
import type { Application } from "@/lib/cv/engine/store";
import type { FeedCompany, FeedJob, FeedLite, FeedSettings, FeedUsage } from "@/lib/cv/engine/feed/store";

type Tab = "today" | "jobs" | "me";
type Screen = "home" | "jobs" | "me" | "paste" | "fit" | "gaps" | "review" | "cv" | "letter" | "fjob" | "search" | "notif" | "usage" | "companies" | "memory" | "insights" | "apps" | "mycv";
interface FeedState {
  settings: FeedSettings; roles: string[]; jobs: FeedLite[]; todaySince?: string; usage: FeedUsage; running: boolean; countries: Record<string, string>;
  companies: { found: number; withFeed: number }; schedule: { ready: boolean; jobs: { jobname: string; schedule: string }[] };
  ready: { serpent: boolean; push: boolean; devices: number; publicKey: string };
  scheduleResult?: { ok: boolean; note?: string } | null;
}
interface GapAns { v?: string; org?: string; notes?: string }
interface Draft { key: string; line: string; source: string; rejected?: string }
interface Fit { job: Job; match: Match; labels: Record<string, string>; feed?: { id: string; via: string; url: string } }
interface AppSummary { slug: string; created_at: string; status: string; active: boolean; views: number; title: string; company: string; score: number; verdict: string }
interface GraphSkill { id: string; years: number; lines: number; listed: boolean; cert: boolean; roles: string[]; evidence: { text: string; org: string; when: string }[] }
interface GraphData { graph: { roles: number; achievements: number; totalYears: number; skills: GraphSkill[] }; jobs: { at: string; title: string; company: string; score: number; verdict: string; reqs: string[]; unknown: string[] }[]; labels: Record<string, string>; cats: Record<string, string> }

const col = (v: number) => (v >= 70 ? "var(--ok)" : v >= 45 ? "var(--warn)" : "var(--bad)");
const andList = (a: string[]) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.slice(-1) : a.join(""));
const STATUSES = ["draft", "link sent", "applied", "interview", "offer", "rejected"];

/** a stable id for this phone or browser, so switching notifications on again never adds a second entry */
function deviceId() {
  try {
    let id = localStorage.getItem("cv-device-id");
    if (!id) { id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`); localStorage.setItem("cv-device-id", id); }
    return id;
  } catch { return undefined; }
}
async function api<T = Record<string, unknown>>(path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  if (r.status === 401) { window.location.reload(); throw new Error("unauthorized"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `error ${r.status}`);
  return j as T;
}

export default function AgentStudio() {
  const [tab, setTab] = useState<Tab>("today");
  const [screen, setScreen] = useState<Screen>("home");
  const [jd, setJd] = useState("");
  const [fit, setFit] = useState<Fit | null>(null);
  const [app, setApp] = useState<Application | null>(null);
  const [ltype, setLtype] = useState<LetterType>("cover");
  const [sheet, setSheet] = useState<ReactNode>(null);
  const [dyn, setDyn] = useState<null | { kind: "share" } | { kind: "why"; id: string } | { kind: "dropped" }>(null);
  const [shareMode, setShareMode] = useState("co-role");
  const [shareRec, setShareRec] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [busy, setBusy] = useState<string[] | null>(null);
  const [recent, setRecent] = useState<AppSummary[]>([]);
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [gapsData, setGapsData] = useState<{ items: GapItem[]; remembered: Remembered[]; roles: string[] } | null>(null);
  const [gapAns, setGapAns] = useState<Record<string, GapAns>>({});
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [remember, setRemember] = useState(true);
  const [sessionFacts, setSessionFacts] = useState<Fact[]>([]);
  const [mem, setMem] = useState<{ facts: Fact[]; terms: LearnedTerm[] } | null>(null);
  const [shots, setShots] = useState<string[]>([]); // screenshots / camera photos (phone only), never stored
  const [camOpen, setCamOpen] = useState(false);
  const [lastRead, setLastRead] = useState<string>("");
  const pickRef = useRef<HTMLInputElement>(null);
  // daily job search ("Today")
  const [feed, setFeed] = useState<FeedState | null>(null);
  const [feedCos, setFeedCos] = useState<FeedCompany[] | null>(null);
  const [feedJob, setFeedJob] = useState<FeedJob | null>(null);
  const [jScore, setJScore] = useState<"all" | "top" | "mid" | "low" | "wait" | "early">("all");
  const [jWhen, setJWhen] = useState<"today" | "week" | "saved" | "sent">("today");
  const [jPlace, setJPlace] = useState<string>("all");
  const [feedWeek, setFeedWeek] = useState<FeedLite[] | null>(null);
  const [feedCtx, setFeedCtx] = useState<FeedLite | null>(null); // the found job behind the current fit (poster, applicants)
  const [cvPub, setCvPub] = useState<CvData | null>(null); // published CV, for the career cards in Memory
  const [memOpen, setMemOpen] = useState(0);
  const [memAll, setMemAll] = useState(false);
  const [memAllSk, setMemAllSk] = useState(false);
  const [goalAll, setGoalAll] = useState(false);
  const [goalDone, setGoalDone] = useState<Record<string, "add" | "drop">>({}); // added in the draft this session, counts once published
  const [pushOn, setPushOn] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const toastT = useRef<number>();

  const toast = (m: string) => { setToastMsg(m); window.clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setToastMsg(""), 2400); };
  const go = (s: Screen) => { setScreen(s); scrollRef.current?.scrollTo({ top: 0 }); };
  const close = () => { setSheet(null); setDyn(null); };
  const openSheet = (n: ReactNode) => { setDyn(null); setSheet(n); };
  const fail = (e: unknown) => { setBusy(null); toast(`Something went wrong: ${(e as Error).message}`); };

  const loadRecent = () => api<{ apps: AppSummary[] }>("/api/cv/engine/applications").then((r) => { setRecent(r.apps); saveCache({ recent: r.apps }); }).catch(() => {});
  const loadGraph = () => api<GraphData>("/api/cv/engine/graph").then(setGraph).catch(() => {});
  // open instantly with the last list saved on this phone, then refresh quietly
  useEffect(() => {
    try { const c = JSON.parse(localStorage.getItem(CACHE) || "null"); if (c?.feed) setFeed(c.feed); if (c?.recent) setRecent(c.recent); } catch { /* no cache */ }
    loadRecent(); loadFeed();
    const onShow = () => { if (document.visibilityState === "visible") { loadFeed(); loadRecent(); } };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);
  // notifications: re-register the service worker and see whether this device is already subscribed
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("Notification" in window) || Notification.permission !== "granted") return;
    navigator.serviceWorker.register("/cv/studio/sw.js", { scope: "/cv/studio/" }).then((r) => r.pushManager?.getSubscription()).then((sub) => setPushOn(!!sub)).catch(() => {});
  }, []);
  // tapped a notification: open that job straight away (?job=<id>)
  const [jobFromLink, setJobFromLink] = useState<string | null>(null);
  useEffect(() => {
    try { const id = new URLSearchParams(window.location.search).get("job"); if (id) { setJobFromLink(id); window.history.replaceState(null, "", "/cv/studio"); } } catch { /* ignore */ }
    // the app was already open: the service worker tells it which job was tapped
    const onMsg = (e: MessageEvent) => { if (e.data?.type === "open" && typeof e.data.url === "string") { const id = new URL(e.data.url, location.origin).searchParams.get("job"); if (id) { loadFeed(); setJobFromLink(id); } } };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!jobFromLink || !feed) return;
    const j = feed.jobs.find((x) => x.id === jobFromLink);
    setJobFromLink(null);
    if (j) { setTab("today"); openFeedJob(j); }
  }, [jobFromLink, feed]); // eslint-disable-line react-hooks/exhaustive-deps
  // back from a job opened from Today or Jobs: forget it, so the next paste starts empty
  useEffect(() => { if ((screen === "home" || screen === "jobs" || screen === "me") && fit?.feed) { setJd(""); setFit(null); setFeedCtx(null); } }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps
  // opening Today clears the badge on the app icon
  useEffect(() => { if (screen === "home") (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => {}); }, [screen]);
  useEffect(() => { if ((screen === "me" || screen === "memory" || screen === "insights") && !graph) loadGraph(); }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------- actions ----------------
  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_SHOTS - shots.length;
    if (room <= 0) return toast(`Up to ${MAX_SHOTS} images per job`);
    const list = [...files].slice(0, room);
    try {
      const out = await Promise.all(list.map((f) => shrink(f)));
      setShots((s) => [...s, ...out].slice(0, MAX_SHOTS)); setLastRead("");
      if (files.length > room) toast(`Only the first ${room} were added (max ${MAX_SHOTS})`);
    } catch { toast("Couldn't open one of the images"); }
  }
  async function readShots(strong = false) {
    if (!shots.length) return;
    setBusy(["Reading your images", "Joining the parts in order", "Removing LinkedIn's buttons and menus"]);
    try {
      const r = await api<{ text: string; notes: string[]; model: string }>("/api/cv/engine/read-images", "POST", { images: shots, strong });
      setBusy(null); setJd(r.text); setLastRead(r.model);
      toast(r.notes.length ? `Read, but check: ${r.notes[0]}` : "Job text added. Give it a quick look");
    } catch (e) {
      setBusy(null);
      const m = (e as Error).message;
      toast(m === "nothing_read" ? "Couldn't read any job text in these images" : m === "ai_off" ? "Reading images needs OpenAI, which is off" : `Reading failed: ${m}`);
    }
  }
  async function checkFit() {
    if (jd.trim().length < 40) return toast("Paste a bit more of the job first");
    setBusy(["Reading the job", "Matching it to your career graph", "Scoring your fit"]);
    try {
      const r = await api<Fit & { learnedNow?: string[] }>("/api/cv/engine/fit", "POST", { jd });
      setFit(r); setFeedCtx(null); setApp(null); setBusy(null); go("fit"); setGraph(null); setGapsData(null); setGapAns({}); setSessionFacts([]); setMem(null); setShots([]); setLastRead("");
      if (r.learnedNow?.length) toast(`🧠 Learned ${r.learnedNow.length} new word${r.learnedNow.length > 1 ? "s" : ""}: ${r.learnedNow.slice(0, 2).join(", ")}${r.learnedNow.length > 2 ? "…" : ""}`);
    } catch (e) { fail(e); }
  }
  async function generate(force = false) {
    if (!fit) return;
    setBusy(["Picking your best lines", "AI writes them in the job's words", "Honesty check (code)", "Recruiter check"]);
    try {
      const r = await api<{ app: Application }>("/api/cv/engine/tailor", "POST", { jd, job: fit.job, force, facts: sessionFacts });
      setApp(r.app); setBusy(null); go("cv"); loadRecent();
      if (fit.feed) api("/api/cv/engine/feed", "PATCH", { action: "tailored", id: fit.feed.id }).catch(() => {});
    } catch (e) { fail(e); }
  }
  // ---------------- daily job search ----------------
  async function loadFeed() {
    try { const f = await api<FeedState>("/api/cv/engine/feed"); setFeed(f); saveCache({ feed: f }); } catch { /* feed not set up yet: Today simply stays hidden */ }
  }
  async function scoreAllFeed() {
    setBusy(["Reading the full job posts", "Scoring them against your career graph", "AI reads the best ones"]);
    try {
      const r = await api<FeedState & { scored: number; pending: number }>("/api/cv/engine/feed", "PATCH", { action: "scoreAll" });
      setBusy(null); setFeed(r); saveCache({ feed: r });
      toast(`Scored ${r.scored} of ${r.pending}`);
    } catch (e) { setBusy(null); fail(e); }
  }
  async function saveFeed(patchS: Partial<FeedSettings>, msg?: string) {
    if (!feed) return;
    setFeed({ ...feed, settings: { ...feed.settings, ...patchS } });
    try {
      const r = await api<FeedState>("/api/cv/engine/feed", "PATCH", { action: "settings", settings: patchS });
      setFeed(r);
      if (r.scheduleResult && !r.scheduleResult.ok) toast(r.scheduleResult.note || "Couldn't set the schedule");
      else if (msg) toast(msg);
    } catch (e) { fail(e); loadFeed(); }
  }
  /** "Get score": fetch the description now and score it (about a second) */
  async function scoreFeedJob(j: FeedLite): Promise<FeedJob | null> {
    setBusy(["Reading the full job post", "Scoring it against your career graph"]);
    try {
      const r = await api<{ job: FeedJob }>("/api/cv/engine/feed", "PATCH", { action: "score", id: j.id });
      setBusy(null);
      const { text, job, match, labels, ...lite } = r.job; void text; void job; void match; void labels;
      setFeed((f) => (f ? { ...f, jobs: f.jobs.map((x) => (x.id === j.id ? lite : x)) } : f));
      return r.job;
    } catch (e) { setBusy(null); fail(e); return null; }
  }
  async function openFeedJob(j0: FeedLite) {
    const old = Date.now() - Date.parse(j0.found_at) > 2 * 864e5;
    if (old && (!j0.checked_at || Date.now() - Date.parse(j0.checked_at) > 12 * 36e5)) {
      setBusy(["Checking the job is still open"]);
      const c = await api<{ state: "open" | "closed" | "unknown"; closed: string | null; checked_at: string | null }>("/api/cv/engine/feed", "PATCH", { action: "check", id: j0.id }).catch(() => null);
      setBusy(null);
      if (c) patchLocal(j0.id, (x) => ({ ...x, closed: c.closed, checked_at: c.checked_at }));
      if (c?.state === "closed") { toast("This job has closed, so it's off your list"); return; }
    } else if (j0.closed) { toast("This job has closed"); return; }
    if (j0.status === "new") api("/api/cv/engine/feed", "PATCH", { action: "seen", id: j0.id }).catch(() => {});
    let j: FeedJob | null = null;
    if (j0.full && j0.score !== null) { try { j = (await api<{ job: FeedJob }>(`/api/cv/engine/feed?id=${encodeURIComponent(j0.id)}`)).job; } catch (e) { return fail(e); } }
    if (!j || !j.full || !j.job || !j.match) {
      const r = await scoreFeedJob(j0);
      if (!r) return;
      j = r;
      if (!j.full || !j.job || !j.match) { setFeedJob(j); go("fjob"); return; }
      toast(`Scored ${j.score}`);
    }
    setFit({ job: j.job, match: j.match, labels: j.labels, feed: { id: j.id, via: j.via, url: j.url } }); setFeedCtx(j0);
    setJd(`${j.title}\n${j.company}\n${j.location}\n\n${j.text}`);
    setApp(null); setGraph(null); setGapsData(null); setGapAns({}); setSessionFacts([]); setShots([]); setLastRead("");
    go("fit");
  }
  /** change one job everywhere it's shown (Today and All jobs › This week) */
  function patchLocal(id: string, f: (x: FeedLite) => FeedLite | null) {
    const m = (xs: FeedLite[]) => xs.flatMap((x) => (x.id === id ? (f(x) ? [f(x) as FeedLite] : []) : [x]));
    setFeed((fd) => (fd ? { ...fd, jobs: m(fd.jobs) } : fd));
    setFeedWeek((w) => (w ? m(w) : w));
  }
  function toggleSave(j: FeedLite) {
    const on = !j.saved;
    patchLocal(j.id, (x) => ({ ...x, saved: on ? new Date().toISOString() : null }));
    if (on && feed && !feed.jobs.some((x) => x.id === j.id)) setFeed({ ...feed, jobs: [...feed.jobs, { ...j, saved: new Date().toISOString() }] });
    toast(on ? "★ Saved · find it in Jobs › Saved" : "Removed from Saved");
    api("/api/cv/engine/feed", "PATCH", { action: "save", id: j.id, saved: on }).catch((e) => { fail(e); patchLocal(j.id, (x) => ({ ...x, saved: j.saved ?? null })); });
  }
  async function loadWeek() {
    try { setFeedWeek((await api<{ jobs: FeedLite[] }>("/api/cv/engine/feed?range=week")).jobs); } catch (e) { fail(e); }
  }
  function dismissFeed(j: FeedLite) {
    if (!feed) return;
    setFeed({ ...feed, jobs: feed.jobs.filter((x) => x.id !== j.id) });
    setFeedWeek((w) => (w ? w.filter((x) => x.id !== j.id) : w));
    api("/api/cv/engine/feed", "PATCH", { action: "dismiss", id: j.id }).then(() => toast("Hidden. The engine learns what you skip"), fail);
  }
  function blockCompany(j: FeedLite) {
    if (!feed || !j.company) return;
    setFeed({ ...feed, jobs: feed.jobs.filter((x) => x.company !== j.company) });
    setFeedWeek((w) => (w ? w.filter((x) => x.company !== j.company) : w));
    api("/api/cv/engine/feed", "PATCH", { action: "block", company: j.company, blocked: true }).then(() => toast(`No more jobs from ${j.company} (undo in Me › Companies found)`), fail);
  }
  async function runFeedNow() {
    try {
      await api("/api/cv/engine/feed/run", "POST", { kind: "manual" });
      toast("Searching now… results in about a minute");
      if (feed) setFeed({ ...feed, running: true });
      let n = 0;
      const tick = async () => { n++; const r = await api<FeedState>("/api/cv/engine/feed").catch(() => null); if (r) setFeed(r); if (r?.running && n < 16) window.setTimeout(tick, 10000); else if (r) showWindow(r); };
      window.setTimeout(tick, 12000);
    } catch (e) { fail(e); }
  }
  /** after a search: every job posted inside the look-back window (also ones found by earlier searches), not only the new ones */
  async function showWindow(r: FeedState) {
    const lb = r.settings.lookback || "24h";
    const ms = lb === "1h" ? 36e5 : lb === "7d" ? 7 * 864e5 : 864e5;
    const label = lb === "1h" ? "the last hour" : lb === "7d" ? "the last 7 days" : "the last 24 hours";
    const wk = (await api<{ jobs: FeedLite[] }>("/api/cv/engine/feed?range=week").catch(() => null))?.jobs;
    if (wk) setFeedWeek(wk);
    const all = [...new Map([...(wk || []), ...r.jobs].map((j) => [j.id, j])).values()];
    const n = all.filter((j) => j.status !== "dismissed" && j.status !== "tailored" && !j.closed && inPlaces(j, r.settings.regions) && Date.parse(j.posted_at || j.found_at) >= Date.now() - ms).length;
    const added = r.settings.lastRun?.added ?? 0;
    toast(`Search done · ${n} job${n === 1 ? "" : "s"} from ${label}${added ? ` · ${added} new` : ""}`);
    setJWhen(lb === "7d" ? "week" : "today"); setJScore("all"); setJPlace("all");
  }
  async function enablePush() {
    if (!feed) return;
    if (!feed.ready.push) return toast("Notification keys are missing on the server (VAPID keys in Render)");
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
      return toast("On iPhone, open CV Studio from its home-screen icon to turn notifications on");
    try {
      const reg = await navigator.serviceWorker.register("/cv/studio/sw.js", { scope: "/cv/studio/" });
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return toast("Notifications are blocked: allow them in iPhone Settings → Notifications → CV Studio");
      const key = Uint8Array.from(atob(feed.ready.publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      await api("/api/cv/engine/push", "POST", { subscription: sub.toJSON(), device: deviceId() });
      setPushOn(true); toast("Notifications are on for this device"); loadFeed();
    } catch (e) { toast(`Couldn't turn on notifications: ${(e as Error).message}`); }
  }
  async function keepOnlyThis() {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration("/cv/studio/"))?.pushManager.getSubscription();
      if (!sub) return toast("Turn notifications on for this device first");
      await api("/api/cv/engine/push", "POST", { subscription: sub.toJSON(), device: deviceId() });
      await api("/api/cv/engine/push", "POST", { keepOnly: sub.endpoint });
      toast("Only this device gets notifications now"); loadFeed();
    } catch (e) { fail(e); }
  }
  async function disablePush() {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/cv/studio/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await api("/api/cv/engine/push", "DELETE", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setPushOn(false); toast("Notifications off for this device"); loadFeed();
    } catch (e) { fail(e); }
  }
  async function loadCompanies() {
    try { setFeedCos((await api<{ companies: FeedCompany[] }>("/api/cv/engine/feed?companies=1")).companies); } catch (e) { fail(e); }
  }
  async function patch(body: Record<string, unknown>, msg?: string) {
    if (!app) return;
    try { const r = await api<{ app: Application }>("/api/cv/engine/applications", "PATCH", { slug: app.slug, ...body }); setApp(r.app); if (msg) toast(msg); loadRecent(); return r.app; }
    catch (e) { fail(e); }
  }
  /** switches answer at once (optimistic), then save; a failed save flips them back */
  async function flip(change: Partial<Application>, body: Record<string, unknown>, msg: string) {
    if (!app) return;
    const before = app;
    setApp({ ...app, ...change, include: { ...app.include, ...(change.include || {}) } } as Application);
    try { const r = await api<{ app: Application }>("/api/cv/engine/applications", "PATCH", { slug: app.slug, ...body }); setApp(r.app); toast(msg); loadRecent(); }
    catch (e) { setApp(before); fail(e); }
  }
  /** letter switch: not written yet -> write it now and put it on the link */
  function letterSwitch(k: LetterType) {
    if (!app) return;
    if (!app.letters[k]) {
      if (!app.include[k]) flip({ include: { ...app.include, [k]: true } }, { action: "include", [k]: true }, "It will be on your link");
      close(); setLtype(k); go("letter"); // the letter screen writes it automatically
      return;
    }
    const on = !app.include[k];
    flip({ include: { ...app.include, [k]: on } }, { action: "include", [k]: on }, on ? "Added to your private link" : "Removed from your private link");
  }
  async function makeLetter(type: LetterType, lang: "English" | "Dutch" = "English") {
    if (!app) return;
    setBusy(["Planning the letter from your graph", `AI writes it${lang === "Dutch" ? " in Dutch" : ""}`, "Checking every claim"]);
    try { const r = await api<{ app: Application }>("/api/cv/engine/letter", "POST", { slug: app.slug, type, lang }); setApp(r.app); setBusy(null); }
    catch (e) { fail(e); }
  }
  // ---------------- Close the gaps ----------------
  async function loadGaps() {
    if (!fit) return;
    setBusy(["Finding your gaps", "Checking your CV for evidence (exact quotes)", "Looking up new terms"]);
    try {
      const r = await api<{ items: GapItem[]; remembered: Remembered[]; roles: string[] }>("/api/cv/engine/gaps", "POST", { job: fit.job, facts: sessionFacts, slug: app?.slug });
      setGapsData(r); setGapAns({}); setBusy(null); go("gaps");
    } catch (e) { fail(e); }
  }
  const setGap = (key: string, patch: GapAns) => setGapAns((a) => { const cur = { ...(a[key] || {}), ...patch }; if (patch.v === "") { const n = { ...a }; delete n[key]; return n; } return { ...a, [key]: cur }; });
  async function reoptimize() {
    if (!gapsData) return;
    const writeItems = gapsData.items.filter((g) => (g.kind === "ask" || g.kind === "proof") && (gapAns[g.key]?.v === "yes" || gapAns[g.key]?.v === "little"));
    const empty = writeItems.filter((g) => !(gapAns[g.key]?.notes || "").trim());
    if (empty.length) return toast(`Add a few words for: ${empty.map((g) => g.term).join(", ")}`);
    if (!writeItems.length) { setDrafts([]); return applyGaps([]); }
    setBusy([`Writing ${writeItems.length} line${writeItems.length > 1 ? "s" : ""} from your words`, "Honesty check on every line"]);
    try {
      const r = await api<{ lines: Draft[] }>("/api/cv/engine/gaps/draft", "POST", { answers: writeItems.map((g) => ({ key: g.key, term: g.term, org: gapAns[g.key]?.org || "Own projects", notes: gapAns[g.key]?.notes, v: gapAns[g.key]?.v })) });
      setDrafts(r.lines); setBusy(null); go("review");
    } catch (e) { fail(e); }
  }
  async function applyGaps(lines: Draft[]) {
    if (!gapsData || !fit) return;
    const facts: Partial<Fact>[] = [], terms: Partial<LearnedTerm>[] = [];
    for (const g of gapsData.items) {
      const a = gapAns[g.key]; if (!a?.v) continue;
      if (g.kind === "learn") { terms.push({ term: g.term, label: g.suggest?.label, mapsTo: g.suggest?.mapsTo, cat: g.suggest?.cat as LearnedTerm["cat"], related: g.suggest?.related || [], status: a.v === "approve" ? "approved" : "ignored", seen: g.seen || 1 }); continue; }
      if (g.kind === "judge") { facts.push({ key: g.key, term: g.term, kind: "judge", v: a.v === "accept" ? "accept" : "reject", quote: g.quote, achId: g.achId }); continue; }
      if (a.v === "no") { facts.push({ key: g.key, term: g.term, kind: g.kind as Fact["kind"], v: "no" }); continue; }
      const d = lines.find((l) => l.key === g.key);
      if (d) facts.push({ key: g.key, term: g.term, kind: g.kind as Fact["kind"], v: a.v as Fact["v"], org: a.org || "Own projects", notes: a.notes, line: d.line });
    }
    setBusy(["Teaching the engine", "Re-scoring with your answers", ...(app ? ["Rebuilding this recruiter's CV"] : [])]);
    try {
      const r = await api<Fit & { facts: Fact[] }>("/api/cv/engine/gaps/apply", "POST", { job: fit.job, facts, terms, remember, slug: app?.slug });
      const all = [...sessionFacts.filter((f) => !r.facts.some((x) => x.key === f.key)), ...r.facts];
      setSessionFacts(all);
      const before = fit.match.score;
      setFit({ job: r.job, match: r.match, labels: r.labels });
      if (app) {
        const t = await api<{ app: Application }>("/api/cv/engine/tailor", "POST", { jd, job: r.job, facts: all, slug: app.slug, force: true });
        setApp(t.app); setBusy(null); go("cv");
      } else { setBusy(null); go("fit"); }
      toast(`Fit ${before} → ${r.match.score}${remember ? " · answers remembered" : ""}`);
    } catch (e) { fail(e); }
  }
  async function loadMem() { try { setMem(await api<{ facts: Fact[]; terms: LearnedTerm[] }>("/api/cv/engine/memory")); } catch { /* ignore */ } }
  useEffect(() => { if ((screen === "me" || screen === "memory") && !mem) loadMem(); }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (screen === "memory" && !cvPub) api<{ published: CvData }>("/api/cv").then((r) => setCvPub(r.published)).catch(() => {}); }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps

  function askDelete(slug: string, name: string) {
    openSheet(<Confirm title="Delete this application?" text={`“${name}”: the tailored CV, its letters and its private link are removed. A recruiter who opens the link sees “not found”. Your public /cv and your remembered answers stay as they are.`} ok="Delete" danger onOk={async () => {
      close();
      try {
        await api("/api/cv/engine/applications", "DELETE", { slug });
        setRecent((r) => r.filter((x) => x.slug !== slug)); setGraph(null);
        if (app?.slug === slug) { setApp(null); setFit(null); go(ROOT[tab]); }
        toast("Application deleted");
      } catch (e) { fail(e); }
    }} onCancel={close} />);
  }
  async function openApp(slug: string) {
    try {
      const r = await api<{ app: Application }>(`/api/cv/engine/applications?slug=${encodeURIComponent(slug)}`);
      const labels: Record<string, string> = {};
      r.app.job.reqs.forEach((q) => (labels[q.id] = q.alias));
      setApp(r.app); setFit({ job: r.app.job, match: r.app.match, labels }); setFeedCtx(null); setJd(r.app.job.text); go("cv");
    } catch (e) { fail(e); }
  }
  useEffect(() => { if (screen === "letter" && app && !app.letters[ltype] && !busy) makeLetter(ltype); }, [screen, ltype]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------- layout ----------------
  const ROOT: Record<Tab, Screen> = { today: "home", jobs: "jobs", me: "me" };
  const isRoot = screen === "home" || screen === "jobs" || screen === "me";
  const jobFlow = screen === "fit" || screen === "gaps" || screen === "review" || screen === "cv" || screen === "letter";
  const titles: Record<Screen, string> = { home: "Today", jobs: "Jobs", me: "Me", paste: "Show me a job", fit: "Your fit", gaps: "Close the gaps", review: "Your new lines", cv: "Tailored CV", letter: ltype === "cover" ? "Cover letter" : "Motivation letter", fjob: "Quick score", search: "Daily search", notif: "Notifications", usage: "API usage", companies: "Companies found", memory: "Memory", insights: "Insights", apps: "My applications", mycv: "My CV" };
  const backTo = (): Screen => ({ home: "home", jobs: "jobs", me: "me", paste: ROOT[tab], fit: fit?.feed || !jd ? ROOT[tab] : "paste", gaps: app ? "cv" : "fit", review: "gaps", cv: "fit", letter: "cv", fjob: ROOT[tab], search: "me", notif: "me", usage: "me", companies: "search", memory: "me", insights: "me", apps: "me", mycv: "me" } as Record<Screen, Screen>)[screen];
  const step = { fit: 1, gaps: 1, review: 1, cv: 2, letter: 2 }[screen as "fit"] ?? 0;
  const goTab = (t: Tab) => { setTab(t); go(ROOT[t]); };
  let cta: ReactNode = null;
  if (screen === "paste" && (jd.trim() || shots.length)) cta = shots.length && !lastRead
    ? <button className="btn ai full" onClick={() => readShots()}>✨ Read the job text · {shots.length} image{shots.length > 1 ? "s" : ""}</button>
    : <button className="btn primary full" onClick={checkFit}>✨ Check my fit</button>;
  if (screen === "fit" && fit) cta = fit.match.verdict === "skip"
    ? <><button className="btn grow" onClick={() => go(ROOT[tab])}>Not for me</button><button className="btn grow" onClick={() => openSheet(<Confirm title="Generate anyway?" text="You'll get an honest, low-match CV: it only re-orders and re-emphasises what's true. Nothing missing is added." ok="Generate low-match CV" onOk={() => { close(); generate(true); }} onCancel={close} />)}>Generate anyway</button></>
    : <button className="btn primary full" onClick={() => generate()}>✨ Get my CV ready</button>;
  if (screen === "gaps" && gapsData) { const n = Object.keys(gapAns).length; cta = <button className="btn primary full" disabled={!n} onClick={reoptimize}>✨ Re-optimize · {n}/{gapsData.items.length} answered</button>; }
  if (screen === "review") cta = <button className="btn primary full" onClick={() => applyGaps(drafts)}>{app ? "Apply to this recruiter's CV" : "Apply and re-score"}</button>;
  if (screen === "cv" && app) cta = <><a className="btn grow" href={`/api/cv/a/${app.slug}/pdf?doc=cv`}>⬇ PDF</a><button className="btn primary grow" onClick={() => setDyn({ kind: "share" })}>✉️ Ready to send</button></>;
  if (screen === "letter" && app && app.letters[ltype]) cta = <><button className="btn grow" onClick={() => copyText(app.letters[ltype]!.paras.map((p) => p.text).join("\n\n"))}>⧉ Copy</button><a className="btn grow" href={`/api/cv/a/${app.slug}/pdf?doc=${ltype}`}>⬇ PDF</a><button className="btn primary grow" onClick={() => setDyn({ kind: "share" })}>✉️ Send</button></>;
  const copyText = (t: string) => navigator.clipboard.writeText(t).then(() => toast("Copied"), () => toast("Couldn't copy: select the text manually"));

  // ---------------- screens ----------------
  function FitView() {
    if (!fit) return null;
    const { job: j, match: m } = fit;
    const L = (id: string) => fit.labels[id] || id;
    const C = 2 * Math.PI * 46, off = C * (1 - m.score / 100);
    const miss = m.reqs.filter((r) => r.status === "missing"), mustMiss = miss.filter((r) => r.imp === "must");
    const GEN = ["python", "sql", "azure", "etl", "automation"];
    const feedNote = fit.feed ? <div className="alert a-ok">✓<div>Already scored from the full job text (via {fit.feed.via}). No extra cost.{fit.feed.url && <> <a href={fit.feed.url} target="_blank" rel="noreferrer" style={{ color: "#b9a8ff", fontWeight: 600 }}>Open posting ↗</a></>}</div></div> : null;
    const strong = m.reqs.filter((r) => r.status === "strong").sort((a, b) => +GEN.includes(a.id) - +GEN.includes(b.id) || (a.imp === b.imp ? 0 : a.imp === "must" ? -1 : 1));
    const vt = { apply: "Strong fit: apply", stretch: "Stretch: apply with care", skip: "Not a fit: don't apply" }[m.verdict];
    const verdictTxt = m.verdict === "skip"
      ? `${!j.titleOk && j.title !== "This role" ? `“${j.title}” is a different profession from yours.` : `This is a ${j.family.toLowerCase()} role.`} ${miss.length} of ${m.reqs.length} requirements have no evidence in your career, so I won't write a CV for it: it would only hold up if I made things up.`
      : `You match ${m.reqs.length - miss.length} of ${m.reqs.length} requirements${mustMiss.length ? `, but ${mustMiss.length} must-have${mustMiss.length > 1 ? "s are" : " is"} missing (${mustMiss.map((r) => L(r.id)).join(", ")})` : ", including every must-have"}. Strongest proof: ${strong.slice(0, 3).map((r) => L(r.id)).join(", ")}.`;
    return <div className="cols c2"><div className="c-a">
      {feedNote}
      <div className="card"><div className="row" style={{ gap: 16 }}>
        <div className="ring"><svg width="108" height="108"><circle cx="54" cy="54" r="46" stroke="rgba(255,255,255,.08)" strokeWidth="10" fill="none" /><circle cx="54" cy="54" r="46" stroke={col(m.score)} strokeWidth="10" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} /></svg>
          <div className="v"><div><b>{m.score}</b><span>FIT</span></div></div></div>
        <div className="grow"><div className="verdict" style={{ color: col(m.score) }}>{vt}</div>
          <div className="small muted" style={{ marginTop: 5 }}>{j.title}{j.company ? ` · ${j.company}` : ""}</div>
          <div style={{ marginTop: 7, display: "flex", flexWrap: "wrap", gap: 6 }}><span className="badge b-mut">{j.family} · {j.seniority}</span>{j.source === "ai" && <span className="badge b-mut">AI-read</span>}{j.lang === "nl" && <span className="badge b-rel">Dutch posting · read in English</span>}</div></div>
      </div></div>
      <div className="ai-card"><div className="row" style={{ marginBottom: 6 }}><span className="pill">✨ Verdict</span></div><div className="small" style={{ color: "#e2dcfa" }}>{verdictTxt}</div></div>
      {m.caps.map((c, i) => <div key={i} className="alert a-bad">⛔<div>{c}</div></div>)}
      {m.confidence === "low" && m.verdict !== "skip" && <div className="alert a-warn">ℹ︎<div>Only {m.reqs.length} requirements to go on, so this score is a rough guess. Ask the recruiter for the full job description.</div></div>}
      {j.dutch === "preferred" && <div className="alert a-warn">⚠︎<div>Dutch is listed as preferred and isn&apos;t on your CV. Expect the question.</div></div>}
      {j.dutch === "posting" && <div className="alert a-warn">🇳🇱<div>This posting is in Dutch but doesn&apos;t ask for Dutch. It was read in English, and your CV stays in English. Ask the recruiter whether English is fine.</div></div>}
      {m.verdict !== "skip" && !m.caps.length && j.dutch !== "preferred" && j.dutch !== "posting" && <div className="alert a-ok">✓<div>No blockers: role type, language and years all fit.</div></div>}
      {(() => {
        const memo = m.reqs.filter((r) => r.memo);
        const open = m.reqs.filter((r) => !r.memo && (r.status === "missing" || r.status === "listed" || (r.status === "related" && r.imp === "must")));
        return <>
          {memo.length > 0 && <div className="ai-card"><div className="row" style={{ marginBottom: 8 }}><span className="pill">🧠 Remembered</span></div>
            <div className="small" style={{ color: "#e2dcfa", marginBottom: 6 }}>{memo.length} of this job&apos;s gaps were answered before, so no questions for them.</div>
            {memo.map((r) => <div key={r.id} className="xs" style={{ margin: "4px 0", color: "#d7d0f5" }}>{r.memo === "no" ? "○" : "✓"} <b>{L(r.id)}</b> · {r.why}</div>)}</div>}
          {m.verdict !== "skip" && open.length > 0 && <div className="ai-card"><div className="row" style={{ marginBottom: 8 }}><span className="pill">✨ Close the gaps</span><span className="badge b-mut">{open.length} questions</span></div>
            <div className="small" style={{ color: "#e2dcfa" }}>Answer them on one page: tools you might have, skills without proof, lines the AI found in your CV, new terms. Only this recruiter&apos;s CV changes; the engine remembers your answers for next time.</div>
            <button className="btn ai full" style={{ marginTop: 12 }} onClick={loadGaps}>Answer all · about 2 minutes</button></div>}
        </>;
      })()}
      </div><div className="c-b">
      <div className="list"><details open={m.verdict !== "skip"}><summary className="sum">Requirements · {m.reqs.length - miss.length}/{m.reqs.length} matched</summary>
        {[...m.reqs].sort((a, b) => (a.imp === b.imp ? 0 : a.imp === "must" ? -1 : 1)).map((r) => <div key={r.id} className="req"><div className="grow">
          <div className="small" style={{ fontWeight: 600 }}>{L(r.id)} <span className="xs muted mono">{r.imp}</span></div>
          <div className="xs muted" style={{ marginTop: 2 }}>{r.unknown ? <span style={{ color: "#b9a8ff" }}>new term · </span> : null}{r.why}</div></div>
          <span className={`badge ${{ strong: "b-ok", listed: "b-rel", related: "b-rel", missing: "b-bad" }[r.status]}`}>{{ strong: "✓ strong", listed: "listed", related: "≈ related", missing: "missing" }[r.status]}</span></div>)}
      </details></div>
      <div className="list"><details><summary className="sum">How {m.score} was calculated</summary><div style={{ padding: "0 16px 14px" }}>
        {m.parts.map(([l, v, w]) => <div key={l} className="dim"><div className="t"><span>{l} <span className="xs muted">×{w}</span></span><b>{v}%</b></div><div className="bar"><i style={{ width: `${v}%`, background: col(v) }} /></div></div>)}
        <div className="xs muted" style={{ marginTop: 8 }}>Strong evidence = 1.0 × recency · listed only = 0.6 · related skill = 0.5 · missing = 0. Must-haves weigh most.</div></div></details></div>
      {m.verdict !== "skip" && mustMiss.length > 0 && <><div className="sec">Interview prep</div><div className="card small">
        {mustMiss.map((r) => <div key={r.id} style={{ marginBottom: 8 }}>❓ <b>{L(r.id)}</b>: they&apos;ll ask. {r.closest ? `Talk about your ${L(r.closest) || r.closest} work instead.` : "Be upfront that it's new to you and show how you learn."}</div>)}
      </div></>}
    </div></div>;
  }

  // estimated score while answering (same formula as the engine; the real re-score runs on Apply)
  function estimate() {
    if (!fit) return { sc: 0, cap: "" };
    const m = fit.match;
    const reqs = m.reqs.map((r) => {
      const a = gapAns[r.id];
      if (a?.v === "yes" && (a.notes || "").trim()) return { ...r, status: "strong", s: 0.95 };
      if (a?.v === "little" && (a.notes || "").trim()) return { ...r, status: "listed", s: 0.6 };
      if (a?.v === "accept") return { ...r, status: r.unknown ? "related" : "strong", s: r.unknown ? 0.5 : 0.95 };
      return r;
    });
    const must = reqs.filter((r) => r.imp === "must"), nice = reqs.filter((r) => r.imp === "nice");
    const avg = (a: typeof reqs) => a.reduce((t, r) => t + r.s, 0) / a.length;
    const M = must.length ? avg(must) * 100 : 0, N = nice.length ? avg(nice) * 100 : must.length ? 100 : 0;
    let sc = Math.round(0.55 * M + 0.15 * N + 0.1 * (m.dims.years ?? 100) + 0.1 * (m.dims.seniority ?? 85) + 0.1 * (m.dims.domain ?? 80));
    let cap = "";
    const miss = must.filter((r) => r.status === "missing").length;
    if (!m.famOk) { sc = Math.min(sc, 25); cap = "different profession"; }
    if (fit.job.dutch === "required") { sc = Math.min(sc, 40); cap = "Dutch required"; }
    if (fit.job.dutch === "posting" && sc > 64) { sc = 64; cap = "Dutch posting → at most 64"; }
    if (must.length && miss / must.length > 0.5) { sc = Math.min(sc, 35); cap = `${miss} must-haves missing`; }
    else if (miss >= 2) { sc = Math.min(sc, 64); cap = `${miss} must-haves missing → capped at 64`; }
    return { sc, cap };
  }
  function GapsView() {
    if (!gapsData || !fit) return null;
    const est = estimate();
    const n = Object.keys(gapAns).length;
    const KIND: Record<string, [string, string]> = { ask: ["❓", "You might have this"], proof: ["📎", "On your CV, but no proof"], judge: ["🔍", "Found in your CV by the AI"], learn: ["📚", "New terms: teach the engine"] };
    const roles = [...new Set([...gapsData.roles, "Own projects"])];
    const seg = (key: string, opts: [string, string][]) => <div className="row" style={{ gap: 6 }}>{opts.map(([v, l]) =>
      <button key={v} className={`btn sm grow ${gapAns[key]?.v === v ? "primary" : ""}`} onClick={() => setGap(key, { v: gapAns[key]?.v === v ? "" : v })}>{l}</button>)}</div>;
    const Card = (g: GapItem) => {
      const a = gapAns[g.key] || {};
      return <div key={g.key} className="card" style={a.v ? { borderColor: "rgba(61,220,151,.4)" } : undefined}>
        <div className="row" style={{ marginBottom: 6 }}><div className="grow small" style={{ fontWeight: 700 }}>{g.term}</div><span className="badge b-mut">{g.imp}</span></div>
        <div className="small" style={{ color: "#c3cde2", marginBottom: 10 }}>{g.kind === "learn" ? `Seen in ${g.seen || 1} of your jobs. Where does it belong?` : g.q}</div>
        {(g.kind === "ask" || g.kind === "proof") && <>
          {seg(g.key, g.kind === "ask" ? [["yes", "Yes"], ["little", "A little"], ["no", "No"]] : [["yes", "Add proof"], ["no", "Not really"]])}
          {(a.v === "yes" || a.v === "little") && <>
            <div className="xs muted" style={{ margin: "10px 2px 6px" }}>Where</div>
            <div className="chips" style={{ flexWrap: "wrap" }}>{roles.map((r) => <button key={r} className={`chip ${(a.org || "") === r ? "on" : ""}`} onClick={() => setGap(g.key, { org: r })}>{r}</button>)}</div>
            <div className="xs muted" style={{ margin: "8px 2px 6px" }}>What did you do? Rough words are fine</div>
            <textarea className="in" style={{ minHeight: 76 }} defaultValue={a.notes || ""} placeholder="where, what, which tools, any number you remember" onBlur={(e) => setGap(g.key, { notes: e.target.value })} />
          </>}
          {a.v === "no" && <div className="xs" style={{ marginTop: 10, color: "var(--warn)" }}>Stays an honest gap → interview prep. Remembered as “not yet”.</div>}
        </>}
        {g.kind === "judge" && <>
          <div className="paper" style={{ fontSize: 13, margin: "6px 0 10px" }}><span style={{ background: "#fff3c4", borderRadius: 4, padding: "1px 3px" }}>“{g.quote}”</span><div style={{ fontSize: 11, color: "#6a7690", marginTop: 5 }}>{g.from} · quote verified in your CV ✓</div></div>
          {seg(g.key, [["accept", "Yes, use it"], ["reject", "Not really"]])}
        </>}
        {g.kind === "learn" && <>
          <div className="small" style={{ color: "#d7d0f5", marginBottom: 10 }}>✨ {g.suggest?.mapsTo ? <>Another name for <b>{fit.labels[g.suggest.mapsTo] || g.suggest.mapsTo}</b></> : <>New skill <b>{g.suggest?.label}</b> · {g.suggest?.cat}{g.suggest?.related.length ? ` · related to ${g.suggest.related.join(", ")}` : ""}</>}</div>
          {seg(g.key, [["approve", "Approve"], ["ignore", "Ignore"]])}
        </>}
      </div>;
    };
    return <div className="cols c-gaps"><div className="c-a stick">
      <div className="card row" style={{ gap: 14, position: "sticky", top: 0, zIndex: 5, background: "rgba(18,22,38,.94)" }}>
        <div className="ring" style={{ width: 72, height: 72 }}><svg width="72" height="72"><circle cx="36" cy="36" r="29" stroke="rgba(255,255,255,.08)" strokeWidth="8" fill="none" /><circle cx="36" cy="36" r="29" stroke={col(est.sc)} strokeWidth="8" fill="none" strokeLinecap="round" strokeDasharray={2 * Math.PI * 29} strokeDashoffset={2 * Math.PI * 29 * (1 - est.sc / 100)} /></svg><div className="v"><div><b style={{ fontSize: 22 }}>{est.sc}</b></div></div></div>
        <div className="grow"><div className="small" style={{ fontWeight: 600 }}>{n} of {gapsData.items.length} answered</div><div className="xs muted" style={{ marginTop: 3 }}>{est.cap || "No cap"} · estimated</div>
          <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${(n / Math.max(1, gapsData.items.length)) * 100}%`, background: "var(--ai)" }} /></div></div>
      </div>
      <div className="alert a-ok xs">🔒<div>Answers change <b>only this recruiter&apos;s tailored CV</b> and teach the engine. Your public /cv and your CV draft are never touched.</div></div>
      {gapsData.remembered.length > 0 && <div className="xs muted" style={{ margin: "0 4px 8px" }}>🧠 Already remembered (no questions): {gapsData.remembered.map((r) => r.term).join(", ")}</div>}
      </div><div className="c-b">
      {!gapsData.items.length && <div className="card small muted">Nothing to ask: the engine already knows everything this job needs.</div>}
      {(["ask", "proof", "judge", "learn"] as const).map((k) => { const list = gapsData.items.filter((g) => g.kind === k); return list.length ? <div key={k}><div className="sec">{KIND[k][0]} {KIND[k][1]}</div>{list.map(Card)}</div> : null; })}
    </div></div>;
  }
  function ReviewView() {
    if (!gapsData) return null;
    return <>
      <div className="ai-card small" style={{ color: "#e2dcfa" }}>{drafts.length} new line{drafts.length === 1 ? "" : "s"}, written only from your words. Edit any of them, then apply.</div>
      {drafts.map((d, i) => { const g = gapsData.items.find((x) => x.key === d.key); const a = gapAns[d.key] || {};
        return <div key={d.key} className="card"><div className="row" style={{ marginBottom: 6 }}><b className="small grow">{g?.term}</b><span className="badge b-mut">{a.org || "Own projects"}</span></div>
          <div className="xs muted" style={{ marginBottom: 8 }}>Your words: “{(a.notes || "").slice(0, 100)}{(a.notes || "").length > 100 ? "…" : ""}”</div>
          <textarea className="in" style={{ minHeight: 96, background: "#fff", color: "#1b2233" }} defaultValue={d.line} onBlur={(e) => setDrafts(drafts.map((x, k) => (k === i ? { ...x, line: e.target.value.trim() } : x)))} />
          <div className="xs" style={{ marginTop: 6, color: d.rejected ? "var(--warn)" : "var(--ok)" }}>{d.rejected ? `AI version rejected (${d.rejected}), so this is your own wording` : d.source === "ai" ? "✓ only your facts · ✓ no numbers added" : "Your own wording"}</div></div>; })}
      <div className="sec">Where this goes</div>
      <div className="list">
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>This recruiter&apos;s tailored CV</div><div className="xs muted">{app ? "Re-optimized now" : "Used when you generate"}</div></div><span className="badge b-ok">✓ always</span></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Engine memory</div><div className="xs muted">Reuse these answers in future jobs</div></div><button className={`tgl ${remember ? "on" : ""}`} onClick={() => setRemember(!remember)} /></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600, color: "var(--muted)" }}>Your public /cv and CV draft</div><div className="xs muted">Never changed by this</div></div><span className="badge b-mut">🔒 untouched</span></div>
      </div>
    </>;
  }
  function PublishRow() {
    if (!app) return null;
    if (app.published_at) return <div className="card row" style={{ padding: "12px 14px" }}><div className="grow"><div className="small" style={{ fontWeight: 600 }}>✓ Published on your portfolio</div><div className="xs muted">{new Date(app.published_at).toLocaleDateString()} · your previous CV is in History (My CV or /cv/edit)</div></div></div>;
    return <div className="card row" style={{ padding: "12px 14px" }}><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Publish this CV on my portfolio</div><div className="xs muted">Off: only this recruiter sees it. Letters are never published.</div></div>
      <button className="tgl" onClick={() => openSheet(<Confirm title="Publish this CV on your portfolio?" text="Everyone who opens /cv will see this tailored CV. Like Publish in the editor, it also becomes your CV draft. Your earlier published versions stay in History, so you can switch back. Your cover and motivation letters stay private." ok="Publish to /cv" onOk={() => { close(); patch({ action: "publish" }, "Published on your portfolio"); }} onCancel={close} />)} /></div>;
  }



  // ---------------- daily job search: Today, settings, companies ----------------
  function FeedCard(j: FeedLite, o: { from?: boolean; savedList?: boolean } = {}) {
    const fs = feed!.settings;
    const dayName = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? "today" : new Date(iso).toLocaleDateString(undefined, { weekday: "short" }));
    const ago = (iso: string | null) => { if (!iso) return ""; const t = Date.parse(iso); if (Number.isNaN(t)) return iso.slice(0, 10); const h = Math.round((Date.now() - t) / 36e5); return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };
    const sc = j.score, R = 20, C2 = 2 * Math.PI * R;
    return <div key={j.id} className={`fjob ${j.status === "new" ? "new" : ""} ${j.closed ? "gone" : ""}`}>
      <button className={`star ${j.saved ? "on" : ""}`} aria-label={j.saved ? "Remove from Saved" : "Save this job"} onClick={() => toggleSave(j)}>{j.saved ? "★" : "☆"}</button>
      <div className="row" style={{ alignItems: "flex-start", gap: 12, paddingRight: 34 }}>
        <div className="fsc"><svg width="50" height="50"><circle cx="25" cy="25" r={R} stroke="rgba(255,255,255,.08)" strokeWidth="5" fill="none" />{sc !== null && <circle cx="25" cy="25" r={R} stroke={col(sc)} strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray={C2} strokeDashoffset={C2 * (1 - sc / 100)} />}</svg><b>{sc ?? "–"}</b></div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.3 }}>{j.title}</div>
          <div className="small" style={{ color: "#c3cde2", marginTop: 2 }}>{[j.company, j.location].filter(Boolean).join(" · ")}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>
            {sc !== null && sc >= fs.topScore && fs.topPicks && <span className="badge b-ok">⭐ top pick</span>}
            {j.applicants !== null && j.applicants !== undefined && <span className={`badge ${j.applicants < 25 ? "b-ok" : j.applicants >= 100 ? "b-warn" : "b-mut"}`}>👥 {j.applicants}{j.applicants >= 100 ? "+" : ""}{j.applicants < 25 ? " · early" : ""}</span>}
            {j.via && <span className="badge b-mut">via {j.via}</span>}
            {j.full ? <span className="badge b-ok">full text</span> : <span className="badge b-warn">{sc === null ? "tap Get score" : "quick score"}</span>}
            {j.tags.includes("visa") && <span className="badge b-warn">visa needed?</span>}
            {j.tags.includes("dutch") && <span className="badge b-rel">Dutch posting</span>}
            {o.from && <span className="badge b-warn">from {dayName(j.found_at)}</span>}
            {o.savedList && j.saved && <span className="badge b-star">★ saved {dayName(j.saved)}</span>}
            {j.closed ? <span className="badge b-mut">Closed</span> : (j.posted_at || j.found_at) && <span className="badge b-mut">{ago(j.posted_at || j.found_at)}</span>}
            {j.status === "new" && <span className="badge b-ok">new</span>}
          </div>
        </div>
      </div>
      {j.why && sc !== null && <div className="small" style={{ color: "#d7d0f5", marginTop: 10 }}>✨ {j.why}</div>}
      <div className="facts">
        <button className="btn sm primary grow" onClick={() => openFeedJob(j)}>{j.full && j.score !== null ? "Review & send" : "Get score"}</button>
        {o.savedList ? <button className="btn sm" onClick={() => toggleSave(j)}>Remove</button> : <button className="btn sm" onClick={() => dismissFeed(j)}>Not interested</button>}
        <button className="btn sm ico" aria-label="Hide this company" title="Hide all jobs from this company" onClick={() => blockCompany(j)}>🚫</button>
      </div>
    </div>;
  }
  function FeedJobView() {
    const j = feedJob;
    if (!j) return null;
    return <>
      <div className="alert a-warn">ℹ︎<div>{j.score === null ? "This posting came without a description, so it has no score yet." : <>This posting had only a <b>short description</b>, so <b>{j.score}</b> is a quick score.</>} Open it and add the full text for the real check.</div></div>
      {FeedCard({ ...j, status: "seen" })}
      {j.url && <a className="btn full" style={{ marginBottom: 10 }} href={j.url} target="_blank" rel="noreferrer">↗ Open the job</a>}
      <div className="row">
        <button className="btn sm grow" onClick={() => { setJd(""); go("paste"); toast("Paste the full job text in the box"); }}>📋 Paste full text</button>
        <button className="btn sm grow" onClick={() => { setJd(""); go("paste"); toast("Tap 🖼 Screenshots"); }}>🖼 Screenshots</button>
      </div>
      {j.text.length >= 200 && <button className="btn sm full" style={{ marginTop: 10 }} onClick={() => { setJd(`${j.title}\n${j.company}\n${j.location}\n\n${j.text}`); go("paste"); }}>Use the short text anyway</button>}
    </>;
  }
  function CompaniesView() {
    if (!feedCos) return <div className="card small muted">Loading…</div>;
    const FEED: Record<FeedCompany["feed"], string> = { greenhouse: "Greenhouse feed · full text", lever: "Lever feed · full text", ashby: "Ashby feed · full text", recruitee: "Recruitee feed · full text", none: "Search results only" };
    return <>
      <div className="ai-card small" style={{ color: "#e2dcfa" }}>Found by the engine in the search results. When a company has its own careers feed, it&apos;s checked for free every morning. Switch a company off to never see its jobs.</div>
      {!feedCos.length ? <div className="card small muted">None yet: they appear after the first search.</div> : <div className="list">{feedCos.map((c) =>
        <div key={c.name} className="li"><div className="grow"><div className="small" style={{ fontWeight: 600, color: c.blocked ? "var(--muted)" : undefined }}>{c.name}</div><div className="xs muted">{FEED[c.feed]} · {c.jobs} job{c.jobs === 1 ? "" : "s"}{c.best ? ` · best ${c.best}` : ""}</div></div>
          <button className={`tgl ${c.blocked ? "" : "on"}`} aria-label={`Watch ${c.name}`} onClick={() => { setFeedCos(feedCos.map((x) => (x.name === c.name ? { ...x, blocked: !c.blocked } : x))); api("/api/cv/engine/feed", "PATCH", { action: "block", company: c.name, blocked: !c.blocked }).catch(fail); }} /></div>)}</div>}
    </>;
  }

  function CvView() {
    if (!app) return null;
    const t = app.tailored, sel = app.selection;
    const critic = t.critic as { shortlist?: string; first_impression?: string; concerns?: string[] } | null;
    const dropped = Object.entries(sel.log).filter(([, l]) => !l.sel);
    // ---- two numbers: real fit + ATS keywords (before → after) ----
    const fitNow = app.match.score, fitWas = fit && fit.match.score !== fitNow ? fit.match.score : null;
    const added = t.ats.added || [], hitAll = t.ats.hit || [], miss = t.ats.miss || [];
    const okKw = hitAll.filter((k) => !added.includes(k));
    const total = t.ats.total || hitAll.length + miss.length;
    const rewritten = Object.values(t.lines).filter((l) => l.source === "ai").length;
    const keyGroup = t.cv.skills.find((g) => g.label === "Key skills for this role");
    const lo = (x: string) => x.toLowerCase();
    const ex = Object.values(t.lines).filter((l) => l.source === "ai" && l.text !== l.orig)
      .map((l) => ({ l, n: added.filter((k) => lo(l.text).includes(lo(k)) && !lo(l.orig).includes(lo(k))).length })).sort((x, y) => y.n - x.n)[0]?.l;
    const mark = (txt: string, orig: string) => {
      const ks = hitAll.filter((k) => k.length > 2 && lo(txt).includes(lo(k)) && !lo(orig).includes(lo(k))).sort((x, y) => y.length - x.length);
      if (!ks.length) return txt;
      const re = new RegExp(`(${ks.map((k) => k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|")})`, "gi");
      return txt.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
    };
    const noProof = [...new Map(app.match.reqs.filter((r) => r.status === "missing" && !r.unknown).map((r) => [r.alias.toLowerCase(), r])).values()];
    const ring = (v: number, c: string) => { const C = 2 * Math.PI * 33; return <svg viewBox="0 0 76 76" width="76" height="76"><circle cx="38" cy="38" r="33" stroke="rgba(255,255,255,.1)" strokeWidth="6" fill="none" /><circle cx="38" cy="38" r="33" style={{ stroke: c }} strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(100, v) / 100)} transform="rotate(-90 38 38)" /></svg>; };
    const left = miss.length;
    return <div className="cols c-doc"><div className="c-a">
      <div className="glass tduo">
        <div className="row2">
          <div><div className="trg">{ring(fitNow, col(fitNow))}<b>{fitNow}</b></div><div className="k">Your fit</div><small>{fitWas !== null ? `was ${fitWas} · real proof` : "real proof only"}</small></div>
          <div><div className="trg">{ring(t.ats.after, "#3ddc97")}<b>{t.ats.after}%</b></div><div className="k">ATS keywords</div><small><span style={{ color: "#ff9db3" }}>{t.ats.before}%</span> → {t.ats.after}% in this CV</small></div>
        </div>
        <div className="tv">{left === 0 ? <>✨ <b>Ready to send.</b> All {total} of the job&apos;s keywords are in your CV, in the job&apos;s own words.</>
          : <>✨ <b>{t.ats.after >= 75 ? "Ready to send." : t.ats.after >= 55 ? "Good to send." : "A stretch."}</b> {hitAll.length} of the job&apos;s {total} keywords are now in your CV, in the job&apos;s own words. The {left} left {left === 1 ? "is something" : "are things"} you have no proof of yet.</>}</div>
      </div>

      <div className="sec">What I changed for this job</div>
      <div className="glass tchg">
        <div className="r"><span>🎯</span><div><b>{t.summarySource === "ai" ? "Objective rewritten" : "Objective drafted"}</b> for this role.<small>Your years, your tools, your certification. Nothing new.</small></div></div>
        <div className="r"><span>✍️</span><div><b>{rewritten} bullet{rewritten === 1 ? "" : "s"} rewritten</b> to match their responsibilities.<small>{rewritten ? "Same work, same numbers, in the job's words." : "AI wording was off, so your original lines are used."}</small></div></div>
        <div className="r"><span>🔑</span><div><b>{added.length} keyword{added.length === 1 ? "" : "s"} added</b> that your work proves.<small>{keyGroup ? `In “Key skills for this role”: ${keyGroup.items.slice(0, 3).join(", ")}${keyGroup.items.length > 3 ? "…" : ""}` : "Already in your CV's words."}</small></div></div>
        <div className="r"><span>↕️</span><div><b>Best lines first</b> in every role, skills reordered.</div></div>
      </div>

      {ex && <><div className="sec">Example · {(app.roles || [])[app.ach?.find((a) => a.id === ex.id)?.ri ?? -1]?.org || "your CV"}</div>
        <div className="glass tba"><div className="l" style={{ color: "#aaa3c8" }}>Before</div><p className="old">{ex.orig}</p>
          <div className="l" style={{ color: "#ffd98a" }}>For {app.job.company || "this job"}</div><p className="new">{mark(ex.text, ex.orig)}</p></div></>}

      {total > 0 && <><div className="sec">Keywords in your CV now</div>
        <div className="glass kwc">{okKw.map((k) => <span key={k} className="ok">✓ {k}</span>)}{added.map((k) => <span key={k} className="nw">＋ {k}</span>)}{miss.map((k) => <span key={k} className="no">✕ {k}</span>)}</div></>}

      {noProof.length > 0 && <><div className="sec">Not added: no proof yet</div>
        <div className="glass tmiss">{noProof.map((r) => <div key={r.alias} className="r"><div className="grow"><b>{fit?.labels[r.id] || r.alias}</b><small>{r.imp === "must" ? "must-have" : "nice-to-have"} · {r.closest ? `closest: ${fit?.labels[r.closest] || r.closest.replace(/^./, (c) => c.toUpperCase())}` : "not in your career"}</small></div>
          {fit && <button onClick={loadGaps}>I&apos;ve used it</button>}</div>)}
          <div className="xs muted" style={{ padding: "4px 0 10px" }}>Done it for real? Tap and tell me where. I remember it for every job. If not, it stays honest and goes to interview prep.</div></div></>}

      <div className="ai-card"><div className="row" style={{ marginBottom: 8 }}><span className="pill">✨ Recruiter&apos;s view</span>{critic?.shortlist && <span className={`badge ${critic.shortlist === "yes" ? "b-ok" : critic.shortlist === "maybe" ? "b-warn" : "b-bad"}`}>shortlist: {critic.shortlist}</span>}</div>
        {critic?.first_impression && <div className="small" style={{ color: "#e2dcfa", marginBottom: 8 }}>“{critic.first_impression}”</div>}
        {t.checks.map(([ok, l]) => <div key={l} className="small" style={{ margin: "3px 0" }}>{ok ? <span style={{ color: "var(--ok)" }}>✓</span> : <span style={{ color: "var(--warn)" }}>◐</span>} {l}</div>)}
        {critic?.concerns?.length ? <div className="xs" style={{ marginTop: 8, color: "#ffd9a8" }}>Concerns: {critic.concerns.join(" · ")}</div> : null}
      </div>
      <PublishRow />
      </div><div className="c-b">
      <div className="xs muted" style={{ margin: "0 4px 8px" }}>Tap any line to see why it&apos;s there. <span style={{ color: "#a28bff" }}>Underlined</span> = reworded by AI.</div>
      <div className="paper">
        <div className="phead">
          {/* same photo as /cv, the recruiter page and the PDF */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hari.jpg" alt={t.cv.name} />
          <div style={{ minWidth: 0 }}>
            <div className="pn">{t.cv.name.toUpperCase()}</div>
            <div className="pt tap" onClick={() => openSheet(<EditText title="Title line" value={t.title} onSave={(v) => { close(); patch({ action: "line", id: "title", text: v }, "Title updated"); }} />)}>{t.title}</div>
          </div>
        </div>
        <div className="ps">Summary</div>
        <div className={`tap ${t.summarySource === "ai" ? "ai-line" : ""}`} onClick={() => openSheet(<EditText title="Summary" value={t.summary} note={t.summarySource === "ai" ? "Written by AI from your career facts, then checked by code." : t.summaryRejected ? `The AI version was rejected (${t.summaryRejected}), so this is the engine's draft.` : "The engine's draft from your career facts."} onSave={(v) => { close(); patch({ action: "line", id: "summary", text: v }, "Summary updated"); }} />)}>{t.summary}</div>
        <div className="ps">Experience</div>
        {(app.roles || app.base_cv.jobs.map((j) => ({ org: j.org, role: j.role, when: j.when, location: j.location || "" }))).map((j, ri) => (sel.byRole[ri] || []).length ? <div key={ri}>
          <div className="pj">{j.role}<span>{j.when === "Ongoing" ? "" : j.when}</span></div><div className="po">{j.org}{j.location ? ` · ${j.location}` : ""}</div>
          <ul>{sel.byRole[ri].map((id) => <li key={id} className={t.lines[id]?.source === "ai" ? "ai-line" : ""} onClick={() => setDyn({ kind: "why", id })}>{t.lines[id]?.text}</li>)}</ul>
        </div> : null)}
        <div className="ps">Skills</div>
        {t.cv.skills.map((g) => <div key={g.label}><b>{g.label}:</b> {g.items.join(", ")}</div>)}
        {t.cv.certs.length > 0 && <><div className="ps">Certifications</div>
          {t.cv.certs.map((c, i) => <div key={i} style={{ marginBottom: 3 }}><b>{c.name}</b>{c.meta ? <span style={{ color: "#6a7690" }}> · {c.meta}</span> : null}</div>)}</>}
        {t.cv.education.length > 0 && <><div className="ps">Education</div>
          {t.cv.education.map((c, i) => <div key={i} style={{ marginBottom: 3 }}><b>{c.name}</b>{c.meta ? <span style={{ color: "#6a7690" }}> · {c.meta}</span> : null}</div>)}</>}
      </div>
      <button className="btn sm full" onClick={() => setDyn({ kind: "dropped" })}>See what was left out, and why ({dropped.length})</button>
      </div><div className="c-c">
      <div className="sec">Also for this job</div>
      <div className="row"><button className="btn grow" onClick={() => { setLtype("cover"); go("letter"); }}>✉️ Cover letter</button><button className="btn grow" onClick={() => { setLtype("motivation"); go("letter"); }}>📝 Motivation letter</button></div>
    </div></div>;
  }

  function WhyLine({ id }: { id: string }) {
    if (!app || !fit) return null;
    const l = app.selection.log[id], line = app.tailored.lines[id];
    const snap = app.ach?.find((a) => a.id === id);
    const ri = snap ? snap.ri : Number(id.split(".")[0]);
    const j = app.roles?.[ri] || app.base_cv.jobs[ri];
    return <>
      <h3>Why this line?</h3>
      <div className="small" style={{ color: "#c3cde2", marginBottom: 12 }}>{line?.text}</div>
      <dl className="kv">
        <dt>Serves</dt><dd>{l.serves.length ? l.serves.map((s) => { const q = app.match.reqs.find((x) => x.id === s); return <span key={s} className={`badge ${q?.imp === "must" ? "b-ok" : "b-rel"}`} style={{ margin: "0 4px 4px 0" }}>{fit.labels[s] || s} · {q?.imp}</span>; }) : <span className="muted">no direct requirement</span>}</dd>
        <dt>From</dt><dd>{j?.org} · {j?.when}</dd>
        <dt>Decision</dt><dd>{l.why}</dd>
        <dt>Wording</dt><dd>{line?.source === "ai" ? "Reworded by AI, passed the honesty check" : line?.flagged ? `AI version flagged by the recruiter check (${line.flagged}), so kept your original` : line?.rejected ? `AI version rejected (${line.rejected}), so kept your original` : "Your original wording"}</dd>
        {line?.source === "ai" && <><dt>Original</dt><dd className="muted">{line.orig}</dd></>}
      </dl>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn sm grow danger" onClick={() => { close(); patch({ action: "line", id, text: null }, "Removed from this CV"); }}>Remove</button>
        {line?.source === "ai" && <button className="btn sm grow" onClick={() => { close(); patch({ action: "line", id, text: line.orig }, "Back to your original"); }}>↺ Original</button>}
        <button className="btn sm grow" onClick={() => openSheet(<EditText title="Edit line" value={line?.text || ""} note="For this application only. Your /cv is not changed." onSave={(v) => { close(); patch({ action: "line", id, text: v }, "Line updated"); }} />)}>✎ Edit</button>
      </div>
    </>;
  }
  function Dropped() {
    if (!app) return null;
    const d = Object.entries(app.selection.log).filter(([, l]) => !l.sel);
    return <>
      <h3>Left out ({d.length})</h3><div className="xs muted" style={{ marginBottom: 10 }}>Tap “Add back” to include a line in this CV.</div>
      {d.map(([id, l]) => { const snap = app.ach?.find((a) => a.id === id); const [ri0, bi] = id.split(".").map(Number); const ri = snap ? snap.ri : ri0;
        const j = app.roles?.[ri] || app.base_cv.jobs[ri]; const text = snap ? snap.text : app.base_cv.jobs[ri]?.bullets.filter((x) => x.trim())[bi];
        return <div key={id} className="card" style={{ padding: 12, marginBottom: 8 }}><div className="small">{text}</div>
          <div className="row" style={{ marginTop: 6 }}><div className="xs grow" style={{ color: "var(--warn)" }}>{j?.org} · {l.why}</div>
            <button className="btn sm" onClick={() => { close(); patch({ action: "restore", id }, "Added back"); }}>Add back</button></div></div>; })}
    </>;
  }

  function LetterView() {
    if (!app) return null;
    const l: Letter | undefined = app.letters[ltype];
    const inc = app.include[ltype];
    return <div className="cols c-doc"><div className="c-a">
      <div className="card row" style={{ padding: "12px 14px" }}><div className="grow"><div className="small" style={{ fontWeight: 600 }}>{inc ? "🔒 On your private link" : "Not on your private link"}</div><div className="xs muted">Recruiter-only. Never on /cv or your portfolio.</div></div>
        <button className={`tgl ${inc ? "on" : ""}`} aria-label="Letter on the link" onClick={() => flip({ include: { ...app.include, [ltype]: !inc } }, { action: "include", [ltype]: !inc }, !inc ? "Added to your private link" : "Removed from your private link")} /></div>
      <div className="chips" style={{ marginBottom: 10 }}>
        <button className={`chip ${ltype === "cover" ? "on" : ""}`} onClick={() => setLtype("cover")}>✉️ Cover letter</button>
        <button className={`chip ${ltype === "motivation" ? "on" : ""}`} onClick={() => setLtype("motivation")}>📝 Motivation letter</button>
        <button className="chip" onClick={() => makeLetter(ltype, "Dutch")}>🇳🇱 Write in Dutch</button>
        <button className="chip" onClick={() => makeLetter(ltype)}>↻ Rewrite</button>
      </div>
      <PublishRow />
      {l && app.lettersStale && <div className="alert a-warn">↻<div>Your tailored CV changed after this letter was written. <button style={{ color: "#b9a8ff", fontWeight: 600 }} onClick={() => makeLetter(ltype)}>Rewrite it</button> to include the new facts.</div></div>}
      {l && <div className="ai-card"><div className="row" style={{ marginBottom: 8 }}><span className="pill">✨ Letter checks</span>{l.source === "draft" && <span className="badge b-warn">engine draft (AI unavailable)</span>}</div>
          {l.checks.map(([ok, t]) => <div key={t} className="small" style={{ margin: "3px 0" }}>{ok ? <span style={{ color: "var(--ok)" }}>✓</span> : <span style={{ color: "var(--warn)" }}>◐</span>} {t}</div>)}</div>}
      </div><div className="c-b">
      {!l ? <div className="card small muted">Writing your letter…</div> : <>
        <div className="xs muted" style={{ margin: "0 4px 8px" }}>Tap a paragraph to see why it&apos;s there or edit it.</div>
        <div className="paper letter">{l.paras.map((p, i) => <p key={i} className="tap" onClick={() => openSheet(<EditText title={p.key} value={p.text} note={p.why} onSave={(v) => { close(); patch({ action: "para", type: ltype, index: i, text: v }, "Paragraph updated"); }} />)}>{p.text}</p>)}</div>
      </>}
    </div></div>;
  }

  function ShareSheet() {
    const mode = shareMode, setMode = setShareMode, rec = shareRec, setRec = setShareRec;
    if (!app) return null;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const host = origin.replace(/^https?:\/\//, "");
    const link = `${origin}/cv/a/${app.slug}`;
    const parts = ["my CV", ...(app.include.cover && app.letters.cover ? ["cover letter"] : []), ...(app.include.motivation && app.letters.motivation ? ["motivation letter"] : [])];
    const poster = feedCtx?.poster || null;
    const first = poster?.name ? poster.name.split(/\s+/)[0] : "";
    const posting = fit?.feed?.url || feedCtx?.url || "";
    const msg = first
      ? `Hi ${first}, I saw your ${app.job.title} role${app.job.company ? " at " + app.job.company : ""} and it fits my last years closely. Here is my application (${andList(parts)}):\n${link}\n\nAnd my portfolio, if you'd like to see my work:\n${origin}/?for=${app.slug}\n\nHappy to talk this week.\nHari`
      : `Hi! Thanks for reaching out about the ${app.job.title} role${app.job.company ? " at " + app.job.company : ""}. Here is my application (${andList(parts)}):\n${link}\n\nAnd my portfolio, if you'd like to see my work:\n${origin}/?for=${app.slug}\n\nHappy to talk this week.\nHari`;
    const rename = (m: string, r = rec) => { setMode(m); patch({ action: "rename", mode: m, recruiter: r }); };
    const days = app.expires_at ? Math.max(0, Math.round((new Date(app.expires_at).getTime() - Date.now()) / 864e5)) : null;
    return <>
      <div className="sendpack">
        <div className="kick">✉️ Ready to send · review first</div>
        {poster ? <div className="row" style={{ gap: 11, margin: "10px 0" }}><span className="pa">{poster.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span><div className="grow" style={{ minWidth: 0 }}><b>{poster.name}</b><div className="xs muted">{poster.title || "Posted this job"} · via {feedCtx?.via || "LinkedIn"}</div></div>{poster.url && <a className="btn sm" href={poster.url} target="_blank" rel="noreferrer">Profile ↗</a>}</div>
          : <div className="xs muted" style={{ margin: "6px 0 10px" }}>Your tailored CV{parts.length > 1 ? ` and ${andList(parts.slice(1))}` : ""} on one private link, with a message ready to paste.</div>}
        <div className="msg">{msg}</div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn sm grow" onClick={() => copyText(msg)}>⧉ Copy message</button>
          {posting ? <button className="btn sm primary grow" onClick={() => { navigator.clipboard.writeText(msg).catch(() => {}); window.open(posting, "_blank", "noopener"); if (app.status === "draft") patch({ action: "status", value: "link sent" }); toast("Message copied · paste it there"); }}>{/linkedin\./i.test(posting) ? "Copy & open LinkedIn" : "Copy & open posting"}</button>
            : <button className="btn sm primary grow" onClick={() => { if (navigator.share) navigator.share({ title: "My application", text: msg }).then(() => { if (app.status === "draft") patch({ action: "status", value: "link sent" }); }).catch(() => {}); else copyText(msg); }}>⬆︎ Share…</button>}
        </div>
      </div>
      <h3 style={{ marginTop: 16 }}>Your private link</h3>
      <div className="xs muted" style={{ margin: "0 2px 6px" }}>One private link for this application</div>
      <div className="card mono small" style={{ wordBreak: "break-all", padding: "12px 14px" }}>{host}/cv/a/<b style={{ color: "hsl(258,90%,80%)" }}>{app.slug}</b></div>
      <div className="chips" style={{ margin: "-2px 0 8px" }}>{[["co-role", "Company + role"], ["co", "Company"], ["role", "Role"], ["recruiter", "Recruiter's name"]].map(([k, l]) => <button key={k} className={`chip ${mode === k ? "on" : ""}`} onClick={() => rename(k)}>{l}</button>)}</div>
      {mode === "recruiter" && <input className="in" style={{ marginBottom: 8 }} placeholder="Recruiter's first name, e.g. Anna" value={rec} onChange={(e) => setRec(e.target.value)} onBlur={() => rename("recruiter", rec)} />}
      <div className="xs muted" style={{ margin: "0 2px 10px" }}>The short code at the end keeps every link unique and unguessable.</div>
      <div className="list">
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>📄 Tailored CV</div><div className="xs muted">Always included</div></div><span className="badge b-ok">✓</span></div>
        {(["cover", "motivation"] as const).map((k) => <div key={k} className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>{k === "cover" ? "✉️ Cover letter" : "📝 Motivation letter"}</div><div className="xs muted">{app.letters[k] ? (k === "cover" ? "1 page · 250–350 words" : "1 page · 350–500 words") : "Not written yet: switch on to write it now"}</div></div>
          <button className={`tgl ${app.include[k] && app.letters[k] ? "on" : ""}`} aria-label={`${k} letter on the link`} onClick={() => letterSwitch(k)} /></div>)}
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Link active</div><div className="xs muted">Off = “not found” for the recruiter</div></div><button className={`tgl ${app.active ? "on" : ""}`} aria-label="Link active" onClick={() => flip({ active: !app.active }, { action: "active", value: !app.active }, app.active ? "Link off: the recruiter now sees “not found”" : "Link is on again")} /></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Expires</div><div className="xs muted">{days === null ? "Never" : `In ${days} days`} · 👁 {app.views} views</div></div>
          <select className="in" style={{ width: "auto", padding: "6px 10px" }} value="" onChange={(e) => patch({ action: "expires", days: e.target.value === "never" ? null : Number(e.target.value) }, "Expiry updated")}><option value="" disabled>Change</option><option value="30">30 days</option><option value="60">60 days</option><option value="90">90 days</option><option value="never">Never</option></select></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Status</div></div>
          <select className="in" style={{ width: "auto", padding: "6px 10px" }} value={app.status} onChange={(e) => patch({ action: "status", value: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
      </div>
      <a className="btn full" style={{ marginBottom: 10 }} href={`/cv/a/${app.slug}`} target="_blank" rel="noreferrer">👁 Open as the recruiter sees it</a>
      <div className="alert a-ok xs">🔒<div>Letters only ever appear on this private link, never on your public /cv or portfolio.</div></div>
      <button className="btn primary full" onClick={() => { if (navigator.share) navigator.share({ title: "My application", text: msg }).then(() => { if (app.status === "draft") patch({ action: "status", value: "link sent" }); }).catch(() => {}); else copyText(msg); }}>⬆︎ Share…</button>
      <button className="btn full" style={{ marginTop: 10 }} onClick={() => openSheet(<Confirm title="Make this CV your public CV?" text="Everyone who opens /cv will see this tailored version. Your current CV is saved in History first. Letters are never published." ok="Publish to /cv" onOk={() => { close(); patch({ action: "publish" }, "Published to /cv"); }} onCancel={() => setDyn({ kind: "share" })} />)}>Make this CV my public CV</button>
    </>;
  }

  // ---------------- Memory / Insights ----------------
  function MemoryView() {
    if (!graph) return <div className="glass agent"><Orb /><div><p>Opening what I know about you…</p></div></div>;
    const L = (id: string) => graph.labels[id] || id;
    const list = graph.graph.skills.filter((s) => graph.cats[s.id] !== "domain").sort((a, b) => b.years - a.years || b.lines - a.lines || +b.listed - +a.listed);
    const ev = list.filter((s) => s.lines), thin = list.filter((s) => !s.lines);
    const proofPct = list.length ? Math.round((ev.length / list.length) * 100) : 0;
    const C = 2 * Math.PI * 58, R = C * (1 - proofPct / 100);
    const facts = mem?.facts || [], terms = mem?.terms || [];
    const cv = cvPub;
    const certN = cv?.certs.length ?? graph.graph.skills.filter((s) => s.cert).length;
    const level = (s: GraphSkill) => s.years >= 5 && s.lines >= 3 ? ["Expert", "ex"] : s.years >= 2 && s.lines >= 2 ? ["Strong", ""] : s.lines ? ["Used", ""] : s.cert ? ["Certified", "pj"] : ["Listed", "ln"];
    const now = (s: GraphSkill) => s.evidence.some((e) => /present|now|ongoing/i.test(e.when));
    const initials = (org: string) => org.replace(/\b(the|bv|b\.v\.|nv|n\.v\.|ltd|inc)\b/gi, "").split(/[\s\-&·]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    const HUES = ["#ff6200", "#2d6cdf", "#c8102e", "#0f9d8a", "#0066a1", "#8e44ad", "#d35400"];
    const proof = (s: GraphSkill) => openSheet(<>
      <h3>{L(s.id)}</h3>
      <div className="xs muted" style={{ marginBottom: 12 }}>Why I rate this <b style={{ color: "#fff" }}>{level(s)[0]}</b>. Every line below is from your CV.</div>
      <div className="m4g">
        <div className="m4"><small>How long</small><b>{s.years ? `${s.years} years` : "–"}</b></div>
        <div className="m4"><small>Last used</small><b>{now(s) ? "Now" : s.evidence[0]?.when?.split(/[–-]/).pop()?.trim() || "–"}</b></div>
        <div className="m4"><small>Where</small><b>{[...new Set(s.roles.map((r) => r.split(" ")[0]))].length || 0} role{[...new Set(s.roles.map((r) => r.split(" ")[0]))].length === 1 ? "" : "s"}</b></div>
        <div className="m4"><small>Proof</small><b>{s.lines} line{s.lines === 1 ? "" : "s"}{s.cert ? " · cert" : ""}</b></div>
      </div>
      {s.evidence.map((e, i) => <div key={i} className="ev"><span className="tile" style={{ background: "rgba(255,255,255,.1)" }}>📄</span><div className="grow"><div className="small">{e.text}</div><div className="xs muted" style={{ marginTop: 3 }}>{e.org} · {e.when} · <span style={{ color: "#79f2bd" }}>✓ from your CV</span></div></div></div>)}
      {!s.evidence.length && <div className="small muted">No project line yet. Add one in My CV and this becomes strong proof.</div>}
      <button className="btn full" style={{ marginTop: 14 }} onClick={() => { close(); go("mycv"); }}>Not right? Fix it in My CV</button>
    </>);
    const feed: { k: string; ic: string; bg: string; t: ReactNode; s: string; at: string; rm: () => void }[] = [
      ...facts.map((f) => ({ k: `f:${f.key}`, ic: f.v === "no" || f.v === "reject" ? "🙅" : f.kind === "judge" ? "🔍" : "💬", bg: f.v === "no" || f.v === "reject" ? "rgba(255,107,139,.2)" : "rgba(79,134,234,.22)",
        t: <>{{ yes: "You have", little: "You have a little", no: "Not yet:", accept: "Proof found for", reject: "Not proof for" }[f.v]} <b>{f.term}</b></>,
        s: `${f.line || f.quote || f.notes || ""}`.slice(0, 110) || `${f.org ? f.org + " · " : ""}from ${f.job || "a job"}`, at: f.at,
        rm: () => api("/api/cv/engine/memory", "DELETE", { key: f.key }).then(() => { loadMem(); toast("Forgotten: the next job will ask again"); }, fail) })),
      ...terms.map((t) => ({ k: `t:${t.term}`, ic: t.lang === "nl" ? "🇳🇱" : "📚", bg: "rgba(123,92,240,.26)",
        t: <>{t.status === "approved" ? "Learned" : "Ignoring"} <b>{t.term}</b>{t.mapsTo ? <> = {t.label}</> : null}</>,
        s: `${t.mapsTo ? "Another name for a skill I know" : `${t.label} · ${t.cat}`}${t.auto ? ` · learned on my own${t.lang === "nl" ? " from a Dutch job" : ""}` : " · you approved it"}`, at: t.at,
        rm: () => api("/api/cv/engine/memory", "DELETE", { term: t.term }).then(() => { loadMem(); toast("Removed from what I know"); }, fail) })),
    ].sort((a, b) => (b.at || "").localeCompare(a.at || ""));
    const shown = memAll ? feed : feed.slice(0, 5);
    return <>
      <div className="memtop">
        <div className="bigr"><svg viewBox="0 0 130 130" width="130" height="130"><circle cx="65" cy="65" r="58" stroke="rgba(255,255,255,.1)" strokeWidth="7" fill="none" /><circle cx="65" cy="65" r="58" stroke="url(#memg)" strokeWidth="7" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={R} /><defs><linearGradient id="memg"><stop offset="0" stopColor="#3ddc97" /><stop offset="1" stopColor="#7b5cf0" /></linearGradient></defs></svg>
          <div className="orb big"><b>{proofPct}%</b></div></div>
        <h2>{proofPct >= 80 ? "I know you well" : proofPct >= 50 ? "I know you quite well" : "I'm still learning you"}</h2>
        <p>{thin.length ? <>{ev.length} of your {list.length} skills have real proof in your career. Prove the other {thin.length} and I know you 100%.</> : <>Every skill on your CV has real proof in your career.</>}</p>
        <div className="kpis"><div className="kpi"><b style={{ color: "#79f2bd" }}>{ev.length}</b><small>skills with proof</small></div><div className="kpi"><b>{facts.length}</b><small>answers remembered</small></div><div className="kpi"><b>{terms.length}</b><small>words learned</small></div></div>
      </div>

      {thin.length > 0 && (() => {
        const asked: Record<string, number> = {};
        graph.jobs.forEach((j) => new Set(j.reqs).forEach((r) => (asked[r] = (asked[r] || 0) + 1)));
        const todo = [...thin].sort((a, b) => (asked[b.id] || 0) - (asked[a.id] || 0) || +b.cert - +a.cert);
        const left = todo.filter((s) => !goalDone[s.id]).length;
        const adds = Object.values(goalDone).filter((v) => v === "add").length, drops = Object.values(goalDone).filter((v) => v === "drop").length;
        const after = list.length - drops ? Math.min(100, Math.round(((ev.length + adds) / (list.length - drops)) * 100)) : 100;
        const step = Math.max(1, Math.round(100 / list.length));
        const rows = (goalAll ? todo : todo.slice(0, 5));
        const done = (id: string, v: "add" | "drop") => setGoalDone((g) => ({ ...g, [id]: v }));
        return <div className="glass goal">
          <div className="gk">🎯 Get to 100%</div>
          <h3>{left ? `${left} skill${left === 1 ? "" : "s"} need${left === 1 ? "s" : ""} one line of proof` : "All done · publish to reach 100%"}</h3>
          <div className="gs">They&apos;re on your CV, but no job line shows you used them.{graph.jobs.length ? " Most asked-for first: each one also lifts your job scores." : ""}</div>
          <div className="gtrack"><i className="a" style={{ width: `${proofPct}%` }} /><i className="b" style={{ width: `${Math.max(0, after - proofPct)}%` }} /></div>
          <div className="gtl"><span>{proofPct}% now{adds || drops ? ` · ${after}% after you publish` : ""}</span><span>100%</span></div>
          <div style={{ marginTop: 8 }}>{rows.map((s) => { const st = goalDone[s.id]; const n = asked[s.id] || 0;
            return <div key={s.id} className={`git ${st ? "done" : ""}`}>
              <div className="grow" style={{ minWidth: 0 }}><div className="n">{L(s.id)}</div>
                <small>{st === "add" ? "✓ added to your CV draft · publish to count" : st === "drop" ? "✓ taken off your skills list in the draft" : n ? `asked in ${n} of your jobs` : s.cert ? "certified, no work line yet" : "on your CV, no work line yet"}</small></div>
              {!st && <span className="gplus">+{step}%</span>}
              {st === "drop" ? null : <button onClick={() => openSheet(<ProofSheet skill={L(s.id)} asked={n} jobs={cvPub?.jobs || []} toast={toast} close={close} onDone={(v) => done(s.id, v)} />)}>{st ? "Edit" : "Add proof"}</button>}
            </div>; })}</div>
          {todo.length > 5 && <button className="gmore" onClick={() => setGoalAll(!goalAll)}>{goalAll ? "Show fewer" : `Show all ${todo.length}`}</button>}
          <div className="ghint">🌐 <span>Projects on <b>h2ganesh.com</b> will count on their own once I can read your portfolio (next update).</span></div>
        </div>;
      })()}

      <div className="asec"><b>Where I learn from</b><span className="xs muted">updates when you publish</span></div>
      <div className="glass mlist">
        <div className="mrow"><span className="tile" style={{ background: "rgba(61,220,151,.18)" }}>📄</span><div className="grow"><div className="t1">Your published CV</div><div className="t2">{graph.graph.roles} roles · {graph.graph.totalYears}+ years</div></div><span className="pill p-ok">✓ {graph.graph.achievements} lines</span></div>
        <div className="mrow"><span className="tile" style={{ background: "rgba(79,134,234,.22)" }}>💬</span><div className="grow"><div className="t1">Your answers</div><div className="t2">From “Close the gaps”, reused on every job</div></div><span className="pill p-ok">✓ {facts.length}</span></div>
        <div className="mrow"><span className="tile" style={{ background: "rgba(247,201,72,.17)" }}>🎓</span><div className="grow"><div className="t1">Certificates &amp; education</div><div className="t2">{cv ? cv.certs.slice(0, 2).map((c) => c.name.replace(/^Microsoft Certified:\s*/i, "")).join(" · ") || "None listed" : "From your CV"}</div></div><span className="pill p-ok">✓ {certN}</span></div>
        <div className="mrow"><span className="tile" style={{ background: "rgba(123,92,240,.26)" }}>🌐</span><div className="grow"><div className="t1">h2ganesh.com and other links</div><div className="t2">Your portfolio projects · coming next</div></div><span className="pill p-m">next</span></div>
      </div>

      {feed.length > 0 && <><div className="asec"><b>Learned from you</b>{feed.length > 5 && <button onClick={() => setMemAll(!memAll)}>{memAll ? "Show less" : `All ${feed.length} ›`}</button>}</div>
        <div className="glass mlist">{shown.map((x) => <div key={x.k} className="mrow">
          <span className="tile" style={{ background: x.bg }}>{x.ic}</span>
          <div className="grow" style={{ minWidth: 0 }}><div className="t1 wrap">{x.t}</div><div className="t2 wrap">{x.s}</div></div>
          <button className="xbtn" aria-label="Forget this" onClick={x.rm}>✕</button></div>)}</div>
        <div className="xs muted" style={{ margin: "-4px 6px 4px" }}>Something wrong? Tap ✕ and I forget it.</div></>}

      {cv && cv.jobs.length > 0 && <><div className="asec"><b>Your career</b><span className="xs muted">tap to open</span></div>
        <div className="glass career">{cv.jobs.map((j, i) => {
          const open = memOpen === i;
          const sk = ev.filter((s) => s.evidence.some((e) => e.org && j.org && (e.org.toLowerCase().includes(j.org.toLowerCase().split(" ")[0]) || j.org.toLowerCase().includes(e.org.toLowerCase().split(" ")[0])))).slice(0, 8);
          return <div key={i} className={`emp ${open ? "open" : ""}`} role="button" onClick={() => setMemOpen(open ? -1 : i)}>
            <div className="eh"><span className="lg" style={{ background: HUES[i % HUES.length] }}>{initials(j.org) || "•"}</span>
              <div className="grow" style={{ minWidth: 0 }}><b>{j.role}</b><small>{j.org}{j.location ? ` · ${j.location}` : ""}</small></div>
              <span className="yr">{j.when.replace(/\s*[–-]\s*/, "\n")}</span></div>
            {open && <div className="ed">
              {j.bullets.filter((b) => b.trim()).slice(0, 4).map((b, k) => <div key={k} className="bl">{b}</div>)}
              {sk.length > 0 && <div className="tags" style={{ marginTop: 8 }}>{sk.map((s) => <span key={s.id} className="tag sm">{L(s.id)}</span>)}</div>}
            </div>}
          </div>; })}
          {cv.education.map((e, i) => <div key={`e${i}`} className="emp"><div className="eh"><span className="lg" style={{ background: "#5b4bd8" }}>🎓</span><div className="grow" style={{ minWidth: 0 }}><b>{e.name}</b><small>{e.meta}</small></div></div></div>)}
        </div></>}

      <div className="asec"><b>Skill strength</b><span className="xs muted">worked out from proof</span></div>
      <div className="glass mlist">{ev.slice(0, memAllSk ? ev.length : 10).map((s) => { const [lv, cls] = level(s); return <button key={s.id} className="skr" onClick={() => proof(s)}>
        <span className="n">{L(s.id)}</span><span className="sbar"><i style={{ width: `${Math.min(100, Math.max(8, (s.years / 8) * 100))}%` }} /></span><span className={`lv ${cls}`}>{lv}</span><span className="chev">›</span></button>; })}</div>
      {ev.length > 10 && <button className="btn sm full" style={{ marginBottom: 12 }} onClick={() => setMemAllSk(!memAllSk)}>{memAllSk ? "Show fewer" : `Show all ${ev.length} skills`}</button>}


      <button className="glass agent" style={{ width: "100%", textAlign: "left" }} onClick={() => go("mycv")}><Orb s={34} /><div className="grow"><p><b>Something new?</b> Add it to your CV and publish. I learn from it straight away.</p><small style={{ color: "#b9a8ff" }}>Open My CV ›</small></div></button>
    </>;
  }
  function InsightsView() {
    if (!graph) return <div className="card small muted">Loading…</div>;
    const jobs = graph.jobs;
    const have = new Set(graph.graph.skills.filter((s) => s.lines || s.listed || s.cert).map((s) => s.id));
    const freq: Record<string, number> = {}, unk: Record<string, number> = {};
    jobs.forEach((j) => { new Set(j.reqs).forEach((r) => (freq[r] = (freq[r] || 0) + 1)); new Set(j.unknown.map((u) => u.toLowerCase())).forEach((u) => (unk[u] = (unk[u] || 0) + 1)); });
    const gaps = Object.entries(freq).filter(([id]) => !have.has(id) && !["domain", "game"].includes(graph.cats[id])).sort((a, b) => b[1] - a[1]);
    const strengths = Object.entries(freq).filter(([id]) => have.has(id) && graph.cats[id] !== "domain").sort((a, b) => b[1] - a[1]).slice(0, 8);
    const newTerms = Object.entries(unk).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8);
    // one row per job (a job checked again or re-scored appears once, with its latest score)
    const seen = new Set<string>();
    const best = jobs.filter((j) => { const k = `${j.title}|${j.company}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => b.score - a.score).slice(0, 5);
    if (!jobs.length) return <div className="ai-card small" style={{ color: "#d7d0f5" }}>💡 Check a few jobs and your personal market view appears here: your most costly gaps, what employers want that you already have, and your best matches.</div>;
    return <>
      <div className="ai-card"><div className="row" style={{ marginBottom: 6 }}><span className="pill">💡 Your buddy</span></div><div className="small" style={{ color: "#d7d0f5" }}>From the <b>{jobs.length} job{jobs.length > 1 ? "s" : ""}</b> you&apos;ve checked.</div></div>
      {gaps.length > 0 && <><div className="sec">Most costly gaps</div><div className="list">{gaps.slice(0, 5).map(([id, c]) => <div key={id} className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>{graph.labels[id] || id}</div><div className="xs muted">asked in {c} of {jobs.length} jobs</div></div><div style={{ width: 70 }} className="bar"><i style={{ width: `${(c / jobs.length) * 100}%`, background: "var(--warn)" }} /></div></div>)}</div>
        <div className="card small">💡 Learning <b>{graph.labels[gaps[0][0]] || gaps[0][0]}</b> would lift your fit on {gaps[0][1]} of the jobs you&apos;ve looked at. A small project you can put on your CV is enough to move it from “missing” to “strong”.</div></>}
      <div className="sec">What employers want that you already have</div><div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{strengths.map(([id, c]) => <span key={id} className="badge b-ok">{graph.labels[id] || id} · {c}×</span>)}</div>
      {newTerms.length > 0 && <><div className="sec">New terms seen (dictionary queue)</div><div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{newTerms.map(([t, c]) => <span key={t} className="badge b-rel">{t} · {c}×</span>)}</div></>}
      <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>Best matches
        <button className="xs" style={{ color: "var(--bad)", textTransform: "none", letterSpacing: 0, fontWeight: 600 }} onClick={() => openSheet(<Confirm danger title="Clear all checked jobs?" text={`Removes the ${jobs.length} job${jobs.length > 1 ? "s" : ""} you've checked from Insights, so the counts and best matches start fresh. Your applications, recruiter links, remembered answers and learned words stay.`} ok="Clear all" onOk={() => { close(); setGraph({ ...graph, jobs: [] }); api("/api/cv/engine/jobs", "DELETE", { all: true }).then(() => toast("Job history cleared"), fail); }} onCancel={close} />)}>🗑 Clear all</button></div>
      <div className="list">{best.map((j) => { const a = recent.find((x) => x.title === j.title && (x.company || "") === (j.company || ""));
        return <div key={`${j.title}|${j.company}`} className="li">
          <button className="grow row" style={{ textAlign: "left", minWidth: 0 }} onClick={() => (a ? openApp(a.slug) : toast("Only the score was kept for this one. Paste the job again to tailor it"))}>
            <div className="grow small" style={{ fontWeight: 600 }}>{j.title}{j.company ? ` · ${j.company}` : ""}{a && <span className="xs muted" style={{ fontWeight: 400 }}> ›</span>}</div>
            <b style={{ color: col(j.score) }}>{j.score}</b></button>
          <button aria-label="Remove from Insights" className="xs muted" style={{ padding: "6px 2px 6px 8px", fontSize: 15 }} onClick={() => { setGraph({ ...graph, jobs: graph.jobs.filter((x) => !(x.title === j.title && x.company === j.company)) }); api("/api/cv/engine/jobs", "DELETE", { title: j.title, company: j.company }).catch(fail); }}>✕</button>
        </div>; })}</div>
      <div className="xs muted" style={{ margin: "8px 4px" }}>Based on the jobs you checked in the last 60 days.</div>
    </>;
  }

  // ---------------- agent screens ----------------
  const FLAG: Record<string, string> = { nl: "🇳🇱", in: "🇮🇳", gb: "🇬🇧", us: "🇺🇸", remote: "🌍", de: "🇩🇪", be: "🇧🇪", fr: "🇫🇷", ie: "🇮🇪", ch: "🇨🇭", es: "🇪🇸", pt: "🇵🇹", it: "🇮🇹", pl: "🇵🇱", se: "🇸🇪", dk: "🇩🇰", no: "🇳🇴", fi: "🇫🇮", at: "🇦🇹", cz: "🇨🇿", lu: "🇱🇺", ae: "🇦🇪", sa: "🇸🇦", qa: "🇶🇦", sg: "🇸🇬", my: "🇲🇾", ca: "🇨🇦", au: "🇦🇺", nz: "🇳🇿", jp: "🇯🇵" };
  const placeName = (c: string) => !feed ? c : c === "remote" ? "Remote" : c === "gb" ? "UK" : c === "us" ? "US" : feed.countries[c] || feed.settings.customRegions.find((x) => x.code === c)?.name || c;
  const placeFlag = (c: string) => FLAG[c] || FLAG[feed?.settings.customRegions.find((x) => x.code === c)?.iso || ""] || "📍";
  const ago = (iso: string | null | undefined) => { if (!iso) return ""; const t = Date.parse(iso); if (Number.isNaN(t)) return iso.slice(0, 10); const h = Math.round((Date.now() - t) / 36e5); return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };
  const crowd = (n?: number | null, long = false) => n === null || n === undefined ? null
    : <span className={`st ${n < 25 ? "early" : n >= 100 ? "busy" : ""}`}>👥 {n}{n >= 100 ? "+" : ""}{long ? ` applicant${n === 1 ? "" : "s"}` : ""}{n < 25 ? " · be early" : ""}</span>;
  /** only the places you search now (jobs found while other places were on stay hidden; ★ Saved ones always show) */
  const inPlaces = (j: FeedLite, regions = feed?.settings.regions || []) => !!j.saved || !j.region || regions.includes(j.region);
  const liveJobs = () => (feed?.jobs || []).filter((j) => j.status !== "dismissed" && j.status !== "tailored" && !j.closed && inPlaces(j));
  const forYouList = () => {
    if (!feed) return [];
    const floor = Math.min(70, feed.settings.minScore), since = feed.todaySince || "";
    return liveJobs().filter((j) => (j.score ?? 0) >= floor && (j.found_at >= since || Date.now() - Date.parse(j.found_at) <= 5 * 864e5)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  };
  const Orb = ({ s }: { s?: number }) => <div className="orb" style={s ? { width: s, height: s } : undefined} />;
  const Ring = ({ v, size = 52 }: { v: number | null; size?: number }) => { const R = size / 2 - 5, C = 2 * Math.PI * R; return <div className="aring" style={{ width: size, height: size }}>
    <svg width={size} height={size}><circle cx={size / 2} cy={size / 2} r={R} stroke="rgba(255,255,255,.1)" strokeWidth="5" fill="none" />{v !== null && <circle cx={size / 2} cy={size / 2} r={R} stroke={col(v)} strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - v / 100)} />}</svg><b>{v ?? "–"}</b></div>; };
  const JobRow = (j: FeedLite, from = false) => <button key={j.id} className="jrow glass" onClick={() => openFeedJob(j)}>
    <Ring v={j.score} size={48} />
    <div className="grow" style={{ minWidth: 0 }}><div className="tt">{j.title}</div><div className="m">{[j.company, j.location.split(",")[0]].filter(Boolean).join(" · ")}</div></div>
    <div className="r">{from && <span className="pill p-w">from {new Date(j.found_at).toLocaleDateString(undefined, { weekday: "short" })}</span>}{j.applicants !== null && j.applicants !== undefined && <span className={`pill ${j.applicants < 25 ? "p-ok" : j.applicants >= 100 ? "p-w" : "p-b"}`}>👥 {j.applicants}{j.applicants >= 100 ? "+" : ""}{j.applicants < 25 ? " · early" : ""}</span>}<span className="pill p-m">{ago(j.posted_at || j.found_at)}</span></div>
  </button>;
  const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
  const nextSearch = () => {
    if (!feed) return "";
    const fs = feed.settings;
    if (!fs.enabled) return "Daily search is off · nothing runs, nothing is charged";
    if (fs.pausedUntil && Date.parse(fs.pausedUntil) > Date.now()) return `Paused until ${new Date(fs.pausedUntil).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · switches back on by itself`;
    const main = fs.regions.filter((c) => (fs.regionPrio[c] || "optional") === "main").map(placeName).slice(0, 3).join(", ");
    return `Next search ${fs.time}${main ? ` · ${main}` : ""}`;
  };

  function TodayView() {
    const greetLine = <h2>{greet().replace(/^Good /, "Good ")}, Hari</h2>;
    if (!feed) return <><div className="eye">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</div><div className="trow">{greetLine}</div><div className="ntf"><div className="hd"><span className="appic">HS</span><span>CV STUDIO</span></div><b className="t">Getting your jobs…</b></div></>;
    const fs = feed.settings, since = feed.todaySince || "";
    const live = liveJobs();
    const today = live.filter((j) => j.found_at >= since).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const strong = today.filter((j) => (j.score ?? 0) >= fs.minScore);
    const best = strong[0];
    const rows = (best ? today.slice(1) : today).slice(0, 5);
    const earlier = live.filter((j) => j.found_at < since && (j.score ?? 0) >= 70 && Date.now() - Date.parse(j.found_at) <= 7 * 864e5).length;
    const saved = (feed.jobs || []).filter((j) => j.saved && j.status !== "tailored" && j.status !== "dismissed").length;
    const lr = fs.lastRun;
    const at = lr ? new Date(lr.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";
    const paused = !!fs.pausedUntil && Date.parse(fs.pausedUntil) > Date.now();
    const top = today[0];
    const where = (j: FeedLite) => j.company || j.location.split(",")[0];
    let title: string, body: ReactNode;
    if (!fs.enabled) { title = "Daily search is off"; body = "Switch it on and I'll check new jobs every morning, score them against your career and get your CV ready."; }
    else if (feed.running) { title = "Searching now"; body = "New jobs appear here in about a minute."; }
    else if (!lr) { title = `First search at ${fs.time}`; body = "Or start one now from Me › Daily search."; }
    else if (best) { title = `${strong.length} strong match${strong.length === 1 ? "" : "es"}`; body = <>{best.applicants !== null && best.applicants !== undefined && best.applicants < 25 ? `The best one has only ${best.applicants} applicant${best.applicants === 1 ? "" : "s"}, so it's an early chance.` : `The best is ${best.title} at ${where(best)} (${best.score}%).`} Your CV is ready to tailor.</>; }
    else if (top && top.score !== null) { title = `None reached ${fs.minScore}`; body = `The closest is ${top.title} at ${where(top)} (${top.score}%). I'll keep looking.`; }
    else { title = "No new jobs"; body = `Nothing new matched your searches. I'll look again ${paused ? "when the pause ends" : `tomorrow at ${fs.time}`}.`; }
    return <>
      <div className="eye">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</div>
      <div className="trow">{greetLine}<button className="tpill" onClick={() => { setJWhen("today"); setJScore("all"); setJPlace("all"); goTab("jobs"); }}>All {today.length}{saved > 0 && <b> · ★{saved}</b>} ›</button></div>
      <div className={`ntf ${!fs.enabled || paused ? "off" : ""}`}>
        <div className="hd"><span className="appic">HS</span><span>CV STUDIO</span><span>{feed.running ? "now" : at}</span></div>
        <b className="t">{title}</b><p>{body}</p>
        <div className="meta"><span className="dot" />{feed.running ? "Searching now…" : nextSearch()}</div>
        {!fs.enabled && <button className="btn sm primary" style={{ marginTop: 10 }} onClick={() => { setTab("me"); go("search"); }}>Turn on daily search</button>}
      </div>
      <div className="nstack" />
      {best && <div className="glass hero" role="button" onClick={() => openFeedJob(best)}>
        <div className="kick">⚡ Best chance</div>
        <div className="row" style={{ gap: 14, marginTop: 10 }}><Ring v={best.score} size={58} /><div className="grow" style={{ minWidth: 0 }}><h3>{best.title}</h3><div className="m">{[best.company, best.location].filter(Boolean).join(" · ")}</div></div></div>
        <div className="stats">{crowd(best.applicants, true)}<span className="st">🕐 {ago(best.posted_at || best.found_at)}</span><span className="st">✨ ready to tailor</span></div>
        <button className="btn primary full" style={{ marginTop: 14 }}>Review &amp; send <span className="xs" style={{ opacity: .8, fontWeight: 600 }}>· 1 tap</span></button>
      </div>}
      {rows.map((j) => JobRow(j))}
      {earlier > 0 && <button className="earlier" onClick={() => { setJWhen("week"); setJScore("all"); setJPlace("all"); if (!feedWeek) loadWeek(); goTab("jobs"); }}>🗓 {earlier} good match{earlier === 1 ? "" : "es"} from earlier this week<i>7 days ›</i></button>}
      {recent.length > 0 && <><div className="asec"><b>In progress</b><button onClick={() => { setTab("me"); go("apps"); }}>See all ›</button></div>
        <div className="glass mlist">{recent.slice(0, 3).map((a) => <button key={a.slug} className="mrow" onClick={() => openApp(a.slug)}>
          <span className="tile" style={{ background: a.status === "draft" ? "rgba(255,159,67,.16)" : "rgba(61,220,151,.16)" }}>{a.status === "draft" ? "✍️" : "📨"}</span>
          <div className="grow" style={{ minWidth: 0 }}><div className="t1">{a.title}{a.company ? ` · ${a.company}` : ""}</div><div className="t2">{a.status}{a.views ? ` · recruiter opened ${a.views}×` : ""}{a.active ? "" : " · link off"}</div></div>
          <b style={{ color: col(a.score) }}>{a.score}</b></button>)}</div></>}
    </>;
  }

  function JobsView() {
    if (!feed) return <><h1 className="lt">Jobs</h1><div className="card small muted">Loading…</div></>;
    const fs = feed.settings, since = feed.todaySince || "";
    const ok = (j: FeedLite) => j.status !== "dismissed" && j.status !== "tailored" && !j.closed && inPlaces(j);
    const saved = feed.jobs.filter((j) => j.saved && j.status !== "dismissed" && j.status !== "tailored");
    const raw = jWhen === "week" ? (feedWeek || []).filter(ok) : jWhen === "saved" ? saved : jWhen === "today" ? feed.jobs.filter((j) => j.found_at >= since && ok(j)) : [];
    const placed = jPlace === "all" ? raw : raw.filter((j) => j.region === jPlace);
    const hi = fs.minScore, lo = Math.min(70, hi);
    const f = { all: placed, top: placed.filter((j) => (j.score ?? -1) >= hi), mid: placed.filter((j) => j.score !== null && j.score >= 70 && j.score < hi), low: placed.filter((j) => j.score !== null && j.score < lo), wait: placed.filter((j) => j.score === null), early: placed.filter((j) => j.applicants !== null && j.applicants !== undefined && j.applicants < 25) };
    const scoreOpts: [typeof jScore, string][] = [["all", "All"], ["top", `${hi}+`], ...(hi > 70 ? [["mid", `70–${hi - 1}`] as [typeof jScore, string]] : []), ["low", `Below ${lo}`], ["wait", "Not scored"], ["early", "👥 Under 25"]];
    const list = [...f[jScore]].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const nF = Number(jPlace !== "all") + Number(jScore !== "all");
    const wl = { today: "found today", week: "from the last 7 days", saved: "you saved", sent: "" }[jWhen];
    const dayLabel = (iso: string) => { const d = new Date(iso), t = new Date(); const y = new Date(t.getTime() - 864e5); return d.toDateString() === t.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }); };
    const openFilters = () => openSheet(<FilterSheet places={[["all", "All places"], ...fs.regions.map((c) => [c, `${placeFlag(c)} ${placeName(c)}`] as [string, string])]} scores={scoreOpts.map(([k, l]) => [k, l, raw.length ? undefined : undefined] as [string, string, undefined])}
      place={jPlace} score={jScore} onAdd={addPlace} onRemove={removePlace} onApply={(p, s) => { close(); setJPlace(p); setJScore(s as typeof jScore); }} />);
    let body: ReactNode;
    if (jWhen === "sent") body = !recent.length ? <div className="tempty"><div>📨</div>Nothing sent yet. When you send an application, I keep track of it here.</div>
      : <div className="glass mlist">{recent.map((a) => <button key={a.slug} className="mrow" onClick={() => openApp(a.slug)}><span className="tile" style={{ background: "rgba(79,134,234,.2)" }}>📨</span><div className="grow" style={{ minWidth: 0 }}><div className="t1">{a.title}{a.company ? ` · ${a.company}` : ""}</div><div className="t2">{new Date(a.created_at).toLocaleDateString()} · {a.status}{a.views ? ` · opened ${a.views}×` : ""}</div></div><b style={{ color: col(a.score) }}>{a.score}</b></button>)}</div>;
    else if (jWhen === "week" && !feedWeek) body = <div className="card small muted">Loading the last 7 days…</div>;
    else if (!list.length) body = <div className="tempty"><div>{jWhen === "saved" ? "☆" : "🔍"}</div>{jWhen === "saved" ? <>No saved jobs yet.<br />Tap the ☆ on any job to keep it here until you tailor it.</> : <>Nothing here with these filters.</>}</div>;
    else if (jWhen === "week") {
      const groups: { k: string; label: string; js: FeedLite[] }[] = [];
      for (const j of [...list].sort((a, b) => b.found_at.localeCompare(a.found_at))) { const k = new Date(j.found_at).toDateString(); let g = groups.find((x) => x.k === k); if (!g) { g = { k, label: dayLabel(j.found_at), js: [] }; groups.push(g); } g.js.push(j); }
      body = groups.map((g) => <div key={g.k}><div className="sec">{g.label} · {g.js.length}</div>{g.js.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 30).map((j) => FeedCard(j))}</div>);
    } else body = list.slice(0, 40).map((j) => FeedCard(j, { savedList: jWhen === "saved", from: jWhen === "today" ? false : j.found_at < since }));
    const scoreLabel = scoreOpts.find(([k]) => k === jScore)?.[1] || "";
    return <>
      <h1 className="lt">Jobs</h1>
      <div className="one">
        <div className="segc">{([["today", "Today"], ["week", "7 days"], ["saved", "★ Saved"], ["sent", "Sent"]] as const).map(([k, l]) => <button key={k} className={jWhen === k ? "on" : ""} onClick={() => { setJWhen(k); if (k === "week" && !feedWeek) loadWeek(); }}>{l}{k === "saved" && saved.length ? ` ${saved.length}` : ""}</button>)}</div>
        {jWhen !== "sent" && <button className={`fbtn ${nF ? "on" : ""}`} onClick={openFilters}>⚙︎ Filters{nF > 0 && <i>{nF}</i>}</button>}
      </div>
      {jWhen !== "sent" && <div className="glass agent sm"><Orb s={26} /><p className="grow">{list.length ? <><b>{list.length} job{list.length === 1 ? "" : "s"}</b> {wl}{jPlace !== "all" ? <> in <b>{placeName(jPlace)}</b></> : null}{jScore !== "all" ? <>, <b>{scoreLabel}</b></> : null}, best first.</> : <>Nothing to show{nF ? " with these filters" : ""}.</>}</p>
        {nF > 0 && <button className="xclear" onClick={() => { setJPlace("all"); setJScore("all"); }}>✕ Clear</button>}</div>}
      {jScore === "wait" && f.wait.length > 0 && <button className="btn sm ai full" style={{ marginBottom: 10 }} onClick={scoreAllFeed}>✨ Score all {f.wait.length} now</button>}
      {body}
    </>;
  }

  function MeView() {
    const fs = feed?.settings;
    const ev = graph ? graph.graph.skills.filter((s) => s.lines && graph.cats[s.id] !== "domain").length : null;
    const paused = !!fs?.pausedUntil && Date.parse(fs.pausedUntil) > Date.now();
    const roles = fs ? fs.roles.filter((r) => !fs.rolesOff.includes(r)) : [];
    const setRoles = (next: string[], msg?: string) => saveFeed({ roles: next, rolesOff: [] }, msg);
    const Row = ({ ic, bg, t, s, on }: { ic: string; bg: string; t: string; s: string; on: () => void }) => <button className="mrow" onClick={on}><span className="tile" style={{ background: bg }}>{ic}</span><div className="grow" style={{ minWidth: 0 }}><div className="t1">{t}</div><div className="t2">{s}</div></div><span className="chev">›</span></button>;
    return <>
      <h1 className="lt">Me</h1>
      <button className="glass agent" style={{ width: "100%", textAlign: "left" }} onClick={() => go("memory")}><Orb />
        <div className="grow"><p>{ev !== null ? <><b>I know your career:</b> {ev} skills with proof across {graph!.graph.roles} roles and {graph!.graph.totalYears}+ years{mem ? `, and ${mem.facts.length} answer${mem.facts.length === 1 ? "" : "s"} you gave me` : ""}.</> : <><b>What I know about you</b> · your career, skills and answers.</>}</p><small style={{ color: "#b9a8ff" }}>Open my memory ›</small></div>
      </button>
      {fs && <>
        <div className="glass card2"><div className="ch"><span className="tile" style={{ background: "rgba(61,220,151,.18)" }}>🎯</span><div className="grow"><b>Roles I search</b><small>The first two are searched in your main places</small></div></div>
          <div className="tags">{roles.map((r, i) => <span key={r} className="tag">{r}{i < 2 && <em>{i === 0 ? "1st" : "2nd"}</em>}<button aria-label={`Remove ${r}`} onClick={() => setRoles(roles.filter((x) => x !== r), `I won't search “${r}” any more`)}>✕</button></span>)}
            <button className="tag plus" onClick={() => openSheet(<EditText title="Add a role" value="" note="A job title to search for, e.g. “Analytics Engineer” or “Data Architect”." onSave={(v) => { close(); const t = v.trim(); if (t && !roles.some((x) => x.toLowerCase() === t.toLowerCase())) setRoles([...roles, t], `Added “${t}” to your daily search`); }} />)}>＋ Add role</button></div></div>
        <div className="glass card2"><div className="ch"><span className="tile" style={{ background: "rgba(79,134,234,.22)" }}>📍</span><div className="grow"><b>Places</b><small>Countries or cities · tap one to switch main / optional</small></div></div>
          <div className="tags">{fs.regions.map((c) => { const pr = (fs.regionPrio[c] || "optional") as "main" | "optional"; return <span key={c} className={`tag ${pr === "optional" ? "opt" : ""}`}>
            <span role="button" onClick={() => saveFeed({ regionPrio: { ...fs.regionPrio, [c]: pr === "main" ? "optional" : "main" } }, `${placeName(c)} is now ${pr === "main" ? "optional" : "main"}`)}>{placeFlag(c)} {placeName(c)} <em>{pr}</em></span>
            <button aria-label={`Remove ${placeName(c)}`} onClick={() => saveFeed({ regions: fs.regions.filter((x) => x !== c), customRegions: fs.customRegions.filter((x) => x.code !== c) }, `I won't search ${placeName(c)} any more`)}>✕</button></span>; })}
            <button className="tag plus" onClick={() => openSheet(<EditText title="Add a place" value="" note="A country (Germany, UK, US, UAE…), “Remote”, or a city (Chennai, Bengaluru, Berlin…). It starts as optional." onSave={(v) => { close(); addPlace(v); }} />)}>＋ Add place</button></div></div>
        <div className="glass card2"><div className="row"><span className="tile" style={{ background: "rgba(247,201,72,.17)" }}>☀️</span><div className="grow"><b>Daily search</b><div className="t2">{!fs.enabled ? "Off · nothing runs, nothing is charged" : paused ? `Paused until ${new Date(fs.pausedUntil as string).toLocaleDateString()}` : `Every morning at ${fs.time}`}</div></div>
            <button className={`tgl ${fs.enabled ? "on" : ""}`} aria-label="Daily search" onClick={() => saveFeed({ enabled: !fs.enabled, pausedUntil: null }, fs.enabled ? "Daily search off: nothing runs and nothing is charged" : `Daily search on: every morning at ${fs.time}`)} /></div>
          {fs.enabled && <>
            <div className="lbl2">Look back</div>
            <div className="seg2">{([["24h", "24 hours"], ["7d", "7 days"], ["1h", "Last hour"]] as const).map(([k, l]) => <button key={k} className={(fs.lookback || "24h") === k ? "on" : ""} onClick={() => saveFeed({ lookback: k }, `Each search now looks at jobs from ${l === "Last hour" ? "the last hour" : `the last ${l}`}`)}>{l}</button>)}</div>
            <div className="lbl2">{paused ? "Paused" : "Pause for a while"}</div>
            {paused ? <button className="btn sm full" onClick={() => saveFeed({ pausedUntil: null }, "Daily search is back on")}>Resume now</button>
              : <div className="seg2">{([[7, "1 week"], [14, "2 weeks"], [30, "1 month"]] as const).map(([d, l]) => <button key={d} onClick={() => saveFeed({ pausedUntil: new Date(Date.now() + d * 864e5).toISOString() }, `Paused for ${l}. It switches itself back on`)}>{l}</button>)}</div>}
            <div className="row" style={{ marginTop: 12, gap: 8 }}><button className="btn sm grow" disabled={feed!.running} onClick={runFeedNow}>{feed!.running ? "🔎 Searching…" : "▶ Search now"}</button><button className="btn sm grow" onClick={() => go("search")}>More settings</button></div>
          </>}
        </div>
      </>}
      <div className="glass mlist">
        <Row ic="🔔" bg="rgba(255,77,109,.18)" t="Notifications" s={pushOn ? `On · ${feed?.ready.devices ?? 0} device${feed?.ready.devices === 1 ? "" : "s"}` : "Off on this device"} on={() => go("notif")} />
        <Row ic="💰" bg="rgba(61,220,151,.16)" t="API usage & budget" s={feed ? `$${(Number(feed.usage.serpent_usd) + Number(feed.usage.openai_usd)).toFixed(2)} of $${fs!.serpentBudget + fs!.openaiBudget} this month` : "This month's spend"} on={() => go("usage")} />
        <Row ic="📄" bg="rgba(123,92,240,.22)" t="My CV" s="Edit and publish your master CV" on={() => go("mycv")} />
        <Row ic="📨" bg="rgba(79,134,234,.22)" t="My applications" s={recent.length ? `${recent.length} · Continue or delete` : "None yet"} on={() => go("apps")} />
        <Row ic="📊" bg="rgba(255,255,255,.12)" t="Insights" s="Your costly gaps and best matches" on={() => go("insights")} />
        {feed && <Row ic="🏢" bg="rgba(255,255,255,.12)" t="Companies found" s={`${feed.companies.found} · watch or hide`} on={() => { setFeedCos(null); loadCompanies(); go("companies"); }} />}
      </div>
      <div className="foot">Nothing is ever sent without your tap.</div>
    </>;
  }
  /** a country, "Remote" or a city (cities are searched by name; their country is used for company sites) */
  function addPlace(raw: string): [string, string] | null {
    if (!feed) return null;
    const fs = feed.settings, n = raw.trim(); if (!n) return null;
    const low = n.toLowerCase();
    const ALIAS: Record<string, string> = { uk: "gb", "great britain": "gb", england: "gb", usa: "us", america: "us", "united states of america": "us", holland: "nl", uae: "ae", remote: "remote", "remote (europe)": "remote" };
    const CITY: Record<string, string> = { chennai: "in", bengaluru: "in", bangalore: "in", hyderabad: "in", pune: "in", mumbai: "in", delhi: "in", "new delhi": "in", gurgaon: "in", gurugram: "in", noida: "in", kochi: "in", coimbatore: "in", amsterdam: "nl", rotterdam: "nl", utrecht: "nl", "the hague": "nl", eindhoven: "nl", leiden: "nl", london: "gb", manchester: "gb", berlin: "de", munich: "de", hamburg: "de", frankfurt: "de", dublin: "ie", paris: "fr", brussels: "be", zurich: "ch", dubai: "ae", "abu dhabi": "ae", singapore: "sg", toronto: "ca", "new york": "us", "san francisco": "us" };
    const hit = ALIAS[low] || Object.entries(feed.countries).find(([k, v]) => v.toLowerCase() === low || k === low)?.[0];
    const code = hit || `x-${low.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30)}`;
    const name = hit === "remote" ? "Remote" : hit ? feed.countries[hit] || n : n.replace(/\b\w/g, (c) => c.toUpperCase());
    if (fs.regions.includes(code)) { toast(`${name} is already in your places`); return null; }
    const iso = CITY[low];
    saveFeed({ customRegions: hit ? fs.customRegions : [...fs.customRegions, { code, name, ...(iso ? { iso } : {}) }], regions: [...fs.regions, code], regionPrio: { ...fs.regionPrio, [code]: fs.regionPrio[code] || "optional" } }, `I'll search ${name} every morning`);
    return [code, `${hit ? placeFlag(code) : FLAG[iso || ""] || "📍"} ${name}`];
  }
  function removePlace(c: string) {
    if (!feed) return;
    const fs = feed.settings;
    saveFeed({ regions: fs.regions.filter((x) => x !== c), customRegions: fs.customRegions.filter((x) => x.code !== c) }, `I won't search ${placeName(c)} any more`);
    if (jPlace === c) setJPlace("all");
  }

  function SearchView() {
    if (!feed) return <div className="card small muted">Loading…</div>;
    const fs = feed.settings;
    const sw = (on: boolean, f: () => void, label?: string) => <button className={`tgl ${on ? "on" : ""}`} aria-label={label} onClick={f} />;
    const missing = [!feed.ready.serpent && "SERPENT_API_KEY", !feed.ready.push && "VAPID keys", !feed.schedule.ready && "Supabase scheduler (supabase/cv_engine_feed.sql)"].filter(Boolean);
    const sched = feed.schedule.jobs.find((x) => x.jobname === "cv-feed-morning");
    const paused = !!fs.pausedUntil && Date.parse(fs.pausedUntil) > Date.now();
    return <>
      <div className="card row"><div className="grow"><div style={{ fontWeight: 700 }}>Daily search</div>
        <div className="xs muted">{!fs.enabled ? "Off · nothing is scheduled, nothing runs, no cost" : paused ? `Paused until ${new Date(fs.pausedUntil as string).toLocaleDateString()}` : `On · every morning at ${fs.time}${fs.daytime ? ", and every 3 hours for 90+" : ""}`}</div></div>
        {sw(fs.enabled, () => saveFeed({ enabled: !fs.enabled, pausedUntil: null }, fs.enabled ? "Daily search off: the schedule is removed" : `Daily search on: every morning at ${fs.time}`), "Daily search")}</div>
      {missing.length > 0 && <div className="alert a-warn">⚙︎<div>Still to set up: <b>{missing.join(", ")}</b>. See CV_ENGINE.md → Daily job search.</div></div>}
      {fs.enabled && feed.schedule.ready && <div className="xs muted" style={{ margin: "0 4px 10px" }}>{sched ? "⏰ Scheduled in Supabase ✓" : paused ? "⏰ Only the resume alarm is scheduled" : "⏰ Not scheduled yet: switch off and on again"}{fs.lastRun ? ` · last search ${new Date(fs.lastRun.at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}, ${fs.lastRun.checked} new checked${fs.lastRun.note ? ` · ${fs.lastRun.note}` : ""}` : ""}</div>}
      <div className="sec">Scores</div>
      <div className="card">
        <div className="row small"><span className="grow">Strong match from (notifications, 80+ chip)</span><b>{fs.minScore}</b></div>
        <input className="slider" type="range" min={60} max={95} defaultValue={fs.minScore} onChange={(e) => setFeed({ ...feed, settings: { ...fs, minScore: Number(e.target.value) } })} onPointerUp={(e) => saveFeed({ minScore: Number((e.target as HTMLInputElement).value) })} onBlur={(e) => saveFeed({ minScore: Number(e.target.value) })} />
        <div className="row small" style={{ marginTop: 10 }}><span className="grow">Top pick from</span><b>{fs.topScore}</b></div>
        <input className="slider" type="range" min={70} max={100} defaultValue={fs.topScore} onChange={(e) => setFeed({ ...feed, settings: { ...fs, topScore: Number(e.target.value) } })} onPointerUp={(e) => saveFeed({ topScore: Number((e.target as HTMLInputElement).value) })} onBlur={(e) => saveFeed({ topScore: Number(e.target.value) })} />
      </div>
      <div className="sec">Where jobs come from</div>
      <div className="list">
        {([["linkedin", "LinkedIn jobs (Serpent API)", "New LinkedIn postings with the full description and applicant count"], ["careers", "Company career sites (Serpent Jobs API)", "Jobs posted directly on company websites"], ["feeds", "Company careers feeds", "Free, checked for companies I found"]] as const).map(([k, t, d]) =>
          <div key={k} className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>{t}</div><div className="xs muted">{d}</div></div>{sw(fs.sources[k], () => saveFeed({ sources: { ...fs.sources, [k]: !fs.sources[k] } }), t)}</div>)}
      </div>
      <div className="sec">Skills I also search by</div>
      <div className="list">
        {!fs.skills.length && <div className="li small muted">None yet. Add a skill to also find jobs that ask for it, e.g. Databricks or Python.</div>}
        {fs.skills.map((k, i) => <div key={k} className="li">
          <div className="grow small" style={{ fontWeight: 600 }}>{k}{i >= 3 && <span className="xs muted" style={{ fontWeight: 400 }}> · not searched (max 3)</span>}</div>
          {i > 0 && <button className="del" aria-label={`Move ${k} up`} onClick={() => { const n = [...fs.skills]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; saveFeed({ skills: n }); }}>↑</button>}
          <button className="del" aria-label={`Remove ${k}`} onClick={() => saveFeed({ skills: fs.skills.filter((x) => x !== k) }, `“${k}” removed`)}>🗑</button>
        </div>)}
        <div className="li"><button className="btn sm grow" onClick={() => openSheet(<EditText title="Add a skill" value="" note="A skill or tool, e.g. Databricks, Python, Microsoft Fabric. Only jobs with a data, BI or cloud title are kept." onSave={(v) => { close(); const t = v.trim(); if (t && !fs.skills.some((x) => x.toLowerCase() === t.toLowerCase())) saveFeed({ skills: [...fs.skills, t] }, `Added “${t}”`); }} />)}>＋ Add skill</button></div>
      </div>
      <div className="xs muted" style={{ margin: "-4px 4px 12px" }}>Main places: your first two roles and up to 3 skills. Optional places: your first role and first skill. Each search is one Serpent call.</div>
      <button className="btn full" onClick={() => { setFeedCos(null); loadCompanies(); go("companies"); }}>🏢 Companies I found · {feed.companies.found}</button>
    </>;
  }
  function NotifView() {
    if (!feed) return <div className="card small muted">Loading…</div>;
    const fs = feed.settings;
    const sw = (on: boolean, f: () => void, label?: string) => <button className={`tgl ${on ? "on" : ""}`} aria-label={label} onClick={f} />;
    return <>
      <div className="glass agent sm"><Orb s={26} /><p>Plain and professional, like any app on your iPhone. I only notify you when a job is worth it.</p></div>
      <div className="list">
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>This device</div><div className="xs muted">{pushOn ? `On ✓ · ${feed.ready.devices} device${feed.ready.devices === 1 ? "" : "s"} get notifications` : "Off · on iPhone, open CV Studio from its home-screen icon first"}</div></div>
          {pushOn ? <><button className="btn sm" onClick={() => api("/api/cv/engine/push", "POST", { test: true }).then(() => toast("Test sent"), fail)}>Test</button><button className="btn sm" onClick={disablePush}>Off</button></> : <button className="btn sm primary" onClick={enablePush}>Turn on</button>}</div>
        {pushOn && feed.ready.devices > 1 && <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Old devices</div><div className="xs muted">{feed.ready.devices - 1} old sign-up{feed.ready.devices - 1 === 1 ? "" : "s"} from earlier installs. Only this phone should get them.</div></div><button className="btn sm primary" onClick={keepOnlyThis}>Keep only this one</button></div>}
      </div>
      <div className="list">
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>☀️ Morning summary</div><div className="xs muted">{fs.time} · when a job scores {fs.minScore}+ · with the applicant count</div></div>{sw(fs.morningPush, () => saveFeed({ morningPush: !fs.morningPush }), "Morning summary")}</div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>⭐ Top picks first</div><div className="xs muted">A job at {fs.topScore}+ is named in the headline</div></div>{sw(fs.topPicks, () => saveFeed({ topPicks: !fs.topPicks }), "Top picks")}</div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>⚡ Daytime check for {fs.topScore}+</div><div className="xs muted">Every 3 hours, only for {fs.topScore}+ · about $0.50/month extra</div></div>{sw(fs.daytime, () => saveFeed({ daytime: !fs.daytime }), "Daytime check")}</div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>🔴 Badge on the app icon</div><div className="xs muted">Number of new jobs at {fs.minScore}+</div></div>{sw(fs.badge, () => saveFeed({ badge: !fs.badge }), "Badge")}</div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>⏰ Morning time</div><div className="xs muted">Netherlands time</div></div>
          <input type="time" className="in" style={{ width: 110, minHeight: 36, padding: "4px 10px" }} defaultValue={fs.time} onBlur={(e) => e.target.value && e.target.value !== fs.time && saveFeed({ time: e.target.value }, `Every morning at ${e.target.value}`)} /></div>
      </div>
      <div className="sec">Example</div>
      <div className="notif-demo"><span className="appic">HS</span><div className="grow"><div className="row"><b className="grow">Adyen · 91% match</b><span className="xs muted">now</span></div><div className="xs muted">from CV Studio</div><div className="small">Senior Data Engineer in Amsterdam. Only 12 applicants so far. Your CV is ready to tailor.</div></div></div>
    </>;
  }
  function UsageView() {
    if (!feed) return <div className="card small muted">Loading…</div>;
    const fs = feed.settings, u = feed.usage;
    const s$ = Number(u.serpent_usd), o$ = Number(u.openai_usd), cap = fs.serpentBudget + fs.openaiBudget;
    return <>
      <div className="glass card2"><div className="xs muted">This month · resets on the 1st</div>
        <div className="bigusd"><b>${(s$ + o$).toFixed(2)}</b><span>of ${cap}</span></div>
        <div className="meter2"><i style={{ width: `${Math.min(100, (s$ / Math.max(cap, 0.01)) * 100)}%`, background: "#4f86ea" }} /><i style={{ width: `${Math.min(100, (o$ / Math.max(cap, 0.01)) * 100)}%`, background: "#3ddc97" }} /></div>
        <div className="legend2"><span><i style={{ background: "#4f86ea" }} />Serpent · job search ${s$.toFixed(2)}</span><span><i style={{ background: "#3ddc97" }} />OpenAI ${o$.toFixed(2)}</span></div>
      </div>
      <div className="list">
        <div className="li"><div className="grow small">🔎 Serpent calls this month</div><b>{u.serpent_calls}</b></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>Serpent limit</div><div className="xs muted">${s$.toFixed(2)} used</div></div>
          <select className="in" style={{ width: 74, minHeight: 34, padding: "2px 8px" }} value={fs.serpentBudget} onChange={(e) => saveFeed({ serpentBudget: Number(e.target.value) }, "Limit saved")}>{[1, 3, 5, 10, 20].map((v) => <option key={v} value={v}>${v}</option>)}</select></div>
        <div className="li"><div className="grow"><div className="small" style={{ fontWeight: 600 }}>OpenAI limit</div><div className="xs muted">${o$.toFixed(2)} used · scoring is free, AI only reads the best jobs</div></div>
          <select className="in" style={{ width: 74, minHeight: 34, padding: "2px 8px" }} value={fs.openaiBudget} onChange={(e) => saveFeed({ openaiBudget: Number(e.target.value) }, "Limit saved")}>{[1, 3, 5, 10, 20].map((v) => <option key={v} value={v}>${v}</option>)}</select></div>
      </div>
      <div className="xs muted" style={{ margin: "0 4px 12px" }}>When a limit is reached, the search stops for the rest of the month, so it can never spend more than you set.</div>
    </>;
  }
  function AppsView() {
    if (!recent.length) return <div className="tempty"><div>📨</div>No applications yet. Tailor a CV for a job and it appears here.</div>;
    return <div className="list">{recent.map((a) => <div key={a.slug} className="li" style={{ display: "block" }}>
      <button className="row" style={{ width: "100%", textAlign: "left" }} onClick={() => openApp(a.slug)}>
        <div className="grow"><div className="small" style={{ fontWeight: 600 }}>{a.title}{a.company ? ` · ${a.company}` : ""}</div>
          <div className="xs muted">{new Date(a.created_at).toLocaleDateString()} · {a.status}{a.views ? ` · 👁 ${a.views}` : ""}{a.active ? "" : " · link off"}</div></div>
        <b style={{ color: col(a.score) }}>{a.score}</b></button>
      <div className="row" style={{ marginTop: 10, gap: 8 }}>
        <button className="btn sm grow" onClick={() => openApp(a.slug)}>Continue ›</button>
        <button className="btn sm" style={{ color: "var(--bad)" }} onClick={() => askDelete(a.slug, `${a.title}${a.company ? ` · ${a.company}` : ""}`)}>🗑 Delete</button>
      </div></div>)}</div>;
  }
  function ComposeView() {
    return <>
      <div className="glass agent sm"><Orb s={28} /><p>Paste a job, take photos of it or add screenshots. A LinkedIn post, a recruiter&apos;s WhatsApp, an email or a full description, in English or Dutch.</p></div>
      <textarea className="in jd" value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the job description here…" autoFocus />
      <div className="row" style={{ margin: "10px 0 4px" }}>
        <button className="btn sm grow" onClick={() => navigator.clipboard.readText().then((t) => t && setJd(t), () => toast("Long-press the box and choose Paste"))}>📋 Paste</button>
        <button className="btn sm grow phone-only" onClick={() => (shots.length >= MAX_SHOTS ? toast(`Up to ${MAX_SHOTS} images per job`) : setCamOpen(true))}>📷 Camera</button>
        <button className="btn sm grow phone-only" onClick={() => pickRef.current?.click()}>🖼 Screenshots</button>
        <button className="btn sm" onClick={() => { setJd(""); setShots([]); setLastRead(""); }}>Clear</button>
        <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>
      {shots.length > 0 && <div className="card phone-only" style={{ display: "block", padding: 12, marginTop: 8 }}>
        <div className="shots">{shots.map((src, i) => <div key={i} className="shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`Image ${i + 1}`} /><b>{i + 1}</b>
          <button className="rm" aria-label="Remove" onClick={() => setShots(shots.filter((_, k) => k !== i))}>✕</button>
          {i > 0 && <button className="mv" aria-label="Move earlier" onClick={() => { const n = [...shots]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setShots(n); }}>‹</button>}
        </div>)}</div>
        <div className="xs muted" style={{ margin: "8px 2px 0" }}>{shots.length} of {MAX_SHOTS} · in reading order (‹ moves one earlier) · not saved anywhere</div>
        {lastRead && lastRead.includes("mini") && <button className="xs" style={{ marginTop: 10, color: "#b9a8ff", width: "100%" }} onClick={() => readShots(true)}>Text looks wrong? Read again more carefully (GPT-4o)</button>}
      </div>}
    </>;
  }

  // ---------------- render ----------------
  const badgeN = feed ? forYouList().filter((j) => j.status === "new").length : 0;
  const views: Record<Screen, () => ReactNode> = { home: TodayView, jobs: JobsView, me: MeView, paste: ComposeView, fit: FitView, gaps: GapsView, review: ReviewView, cv: CvView, letter: LetterView, fjob: FeedJobView, search: SearchView, notif: NotifView, usage: UsageView, companies: CompaniesView, memory: MemoryView, insights: InsightsView, apps: AppsView, mycv: () => null };
  const openCompose = (camera = false) => { setJd(""); setShots([]); setLastRead(""); go("paste"); if (camera) setCamOpen(true); };
  return (
    <div className="cs ag" style={{ ["--hue" as string]: 258, ["--hb" as string]: jobFlow ? "66px" : "56px", ["--pb" as string]: screen === "mycv" ? "190px" : isRoot ? "200px" : cta ? "120px" : "40px" }}>
      <div className="frame">
        <div className="aurora"><i /><i /><i /></div>
        <header className="appbar">
          <div className="bar1">
            {isRoot ? <span className="wmk">HARI<i>·</i>CV</span> : <button className="back" onClick={() => go(backTo())}>‹ {titles[backTo()]}</button>}
            <span className="ttl">{isRoot ? "" : titles[screen]}</span>
            <span className="rt"><button className="avatar" aria-label="Me" onClick={() => goTab("me")}>HS</button></span>
          </div>
          {jobFlow && <div className="prog">{[0, 1, 2].map((i) => <i key={i} className={step >= i ? "on" : ""} />)}</div>}
        </header>
        {screen === "mycv" ? <CvEditorTab toast={toast} setSheet={openSheet} close={close} onPublished={() => { setGraph(null); setCvPub(null); }} /> : <main className="scroll" ref={scrollRef}>{views[screen]()}</main>}
        {cta && <div className="cta">{cta}</div>}
        {isRoot && <div className="askbar" role="button" onClick={() => openCompose()}>
          <span className="ph">Ask me, or paste a job…</span>
          <button className="b phone-only" aria-label="Camera" onClick={(e) => { e.stopPropagation(); openCompose(true); }}>📷</button>
          <button className="b g" aria-label="Paste a job" onClick={(e) => { e.stopPropagation(); openCompose(); }}>↑</button>
        </div>}
        <nav className={`tabbar ${isRoot ? "" : "inflow"}`}><div className="brand">HARI<i>·</i>CV <span>Your job agent</span></div>{([["today", "☀️", "Today"], ["jobs", "💼", "Jobs"], ["me", "🧠", "Me"]] as const).map(([k, ic, l]) =>
          <button key={k} className={tab === k ? "on" : ""} onClick={() => goTab(k)}><span className="ic">{ic}</span>{l}{k === "today" && badgeN > 0 && <i className="bd">{badgeN}</i>}</button>)}
          <button className="side-new" onClick={() => openCompose()}>＋ Check a job</button>
          <a className="side-link" href="/cv" target="_blank" rel="noreferrer">↗ Public CV</a></nav>
        <div className={`sheet-wrap ${sheet || dyn || busy ? "show" : ""}`} onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
          <div className="sheet"><div className="grab" />{busy ? <Busy steps={busy} /> : dyn ? (dyn.kind === "share" ? ShareSheet() : dyn.kind === "why" ? WhyLine({ id: dyn.id }) : Dropped()) : sheet}</div>
        </div>
        {camOpen && <CameraView max={MAX_SHOTS - shots.length} onCancel={() => setCamOpen(false)} onDone={(imgs) => { setCamOpen(false); setShots((s) => [...s, ...imgs].slice(0, MAX_SHOTS)); setLastRead(""); }} />}
        <div className={`toast ${toastMsg ? "show" : ""}`}>{toastMsg}</div>
      </div>
    </div>
  );
}


// small cache on the phone so the Studio opens instantly (refreshed in the background every time)
const CACHE = "cv-studio-cache-v1";
function saveCache(part: Record<string, unknown>) {
  try { const c = JSON.parse(localStorage.getItem(CACHE) || "{}"); localStorage.setItem(CACHE, JSON.stringify({ ...c, ...part, at: Date.now() })); } catch { /* storage full or blocked: no cache */ }
}

// =============================================================================
// images: screenshots and the in-app camera (phone only). Images are shrunk on the phone,
// sent once to be read, and never stored.
// =============================================================================
const MAX_SHOTS = 15;
/** a picture -> JPEG data URL, at most 1100 px wide (screenshots stay readable, upload stays small) */
async function shrink(src: Blob | HTMLVideoElement): Promise<string> {
  let w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void;
  if (src instanceof HTMLVideoElement) {
    w = src.videoWidth; h = src.videoHeight; draw = (c, W, H) => c.drawImage(src, 0, 0, W, H);
  } else {
    const url = URL.createObjectURL(src);
    const img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    w = img.naturalWidth; h = img.naturalHeight; draw = (c, W, H) => { c.drawImage(img, 0, 0, W, H); URL.revokeObjectURL(url); };
  }
  const maxW = src instanceof HTMLVideoElement ? 1600 : 1100;
  const k = Math.min(1, maxW / w, 3000 / h);
  const W = Math.round(w * k), H = Math.round(h * k);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); draw(ctx, W, H);
  return cv.toDataURL("image/jpeg", 0.82);
}
/** live camera inside the app; photos go to memory only (never to the Photos library) */
function CameraView({ max, onDone, onCancel }: { max: number; onDone: (imgs: string[]) => void; onCancel: () => void }) {
  const vid = useRef<HTMLVideoElement>(null);
  const [shots, setShots] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => { stream = s; if (vid.current) { vid.current.srcObject = s; vid.current.play().catch(() => {}); } })
      .catch(() => setErr("The camera isn't available. Allow camera access for this app in iPhone Settings, or take a photo below."));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);
  const snap = async () => {
    const v = vid.current;
    if (!v || !v.videoWidth || shots.length >= max) return;
    setFlash(true); window.setTimeout(() => setFlash(false), 120);
    const img = await shrink(v); setShots((s) => [...s, img]);
  };
  const full = shots.length >= max;
  return <div className="cam">
    {!err ? <video ref={vid} playsInline muted autoPlay /> : <div className="cam-err small">{err}
      <button className="btn sm" style={{ marginTop: 14 }} onClick={() => fileRef.current?.click()}>Take a photo</button>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const img = await shrink(f); setShots((s) => [...s, img].slice(0, max)); } e.target.value = ""; }} /></div>}
    <div className={`cam-flash ${flash ? "on" : ""}`} />
    <div className="cam-top"><span className="small">{full ? `That's the maximum (${max})` : "Fill the frame with the text, hold steady"}</span></div>
    {shots.length > 0 && <div className="cam-strip">{shots.map((src, i) => <div key={i} className="shot">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`Photo ${i + 1}`} /><b>{i + 1}</b><button className="rm" aria-label="Remove" onClick={() => setShots(shots.filter((_, k) => k !== i))}>✕</button></div>)}</div>}
    <div className="cam-bar">
      <button className="btn sm" onClick={onCancel}>Cancel</button>
      <button className="shutter" aria-label="Take photo" disabled={!!err || full} onClick={snap} />
      <button className="btn sm primary" disabled={!shots.length} onClick={() => onDone(shots)}>Done{shots.length ? ` (${shots.length})` : ""}</button>
    </div>
  </div>;
}

// =============================================================================
// small pieces
// =============================================================================
function Busy({ steps }: { steps: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setI((x) => Math.min(x + 1, steps.length - 1)), 2600); return () => window.clearInterval(t); }, [steps]);
  return <div className="ai-card" style={{ marginTop: 4 }}><div className="row" style={{ marginBottom: 6 }}><span className="pill">✨</span><b>Working on it</b></div>
    {steps.map((s, k) => <div key={s} className="stg" style={{ opacity: k > i ? 0.45 : 1 }}>{k < i ? <span style={{ color: "var(--ok)", width: 26, textAlign: "center" }}>✓</span> : k === i ? <div className="d"><div className="spinner" /></div> : <span className="muted" style={{ width: 26, textAlign: "center" }}>{k + 1}</span>}<div className="small" style={{ fontWeight: 600 }}>{s}</div></div>)}
  </div>;
}
function Confirm({ title, text, ok, onOk, onCancel, danger }: { title: string; text: string; ok: string; onOk: () => void; onCancel: () => void; danger?: boolean }) {
  return <><h3>{title}</h3><div className="small" style={{ color: "#c3cde2", marginBottom: 16 }}>{text}</div>
    <button className="btn primary full" style={danger ? { background: "rgba(255,107,125,.9)", borderColor: "rgba(255,255,255,.25)" } : undefined} onClick={onOk}>{ok}</button><button className="btn full" style={{ marginTop: 10 }} onClick={onCancel}>Cancel</button></>;
}
/** Jobs › ⚙︎ Filters: places and score in one sheet */
/** Add one line of proof for a skill to the CV draft (never publishes), or take the skill off the list. */
function ProofSheet({ skill, asked, jobs, toast, close, onDone }: { skill: string; asked: number; jobs: CvJob[]; toast: (m: string) => void; close: () => void; onDone: (v: "add" | "drop") => void }) {
  const [role, setRole] = useState(0);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9#+]/g, "");
  const edit = async (fn: (d: CvData) => string | null, ok: (m: string) => void) => {
    setBusy(true);
    try {
      const { draft } = await api<{ draft: CvData }>("/api/cv");
      const err = fn(draft);
      if (err) { toast(err); setBusy(false); return; }
      await api("/api/cv", "PUT", { draft });
      close(); ok("");
    } catch (e) { toast(`Save failed: ${(e as Error).message}`); setBusy(false); }
  };
  const add = () => {
    let line = text.trim().replace(/\s+/g, " ");
    if (line.length < 8) { toast("Write a short line about what you did"); return; }
    line = line[0].toUpperCase() + line.slice(1);
    if (!norm(line).includes(norm(skill))) line = line.replace(/[.\s]+$/, "") + ` (${skill})`;
    if (!/[.!?]$/.test(line)) line += ".";
    const j = jobs[role];
    edit((d) => {
      const i = d.jobs.findIndex((x) => x.org === j?.org && x.role === j?.role);
      const k = i >= 0 ? i : Math.min(role, d.jobs.length - 1);
      if (k < 0) return "Add a job in My CV first";
      d.jobs[k].bullets = [...d.jobs[k].bullets.filter((b) => b.trim()), line];
      return null;
    }, () => { onDone("add"); toast(`Added to ${j?.org || "your CV"} in your draft · publish in My CV to count`); });
  };
  const drop = () => edit((d) => {
    let hit = false;
    d.skills = d.skills.map((g) => ({ ...g, items: g.items.filter((it) => { const m = norm(it) === norm(skill); if (m) hit = true; return !m; }) }));
    return hit ? null : `I couldn't find “${skill}” in your skills list. Remove it in My CV.`;
  }, () => { onDone("drop"); toast(`${skill} comes off your skills list in the draft`); });
  return <>
    <h3>{skill}</h3>
    <div className="xs muted" style={{ margin: "4px 0 10px", lineHeight: 1.4 }}>{asked ? `Asked in ${asked} of your jobs. ` : ""}Where did you use it? One line in your own words is enough.</div>
    {jobs.length > 0 ? <><div className="xs muted" style={{ fontWeight: 600, margin: "6px 2px 7px" }}>Where</div>
      <div className="fch">{jobs.map((j, i) => <button key={i} className={role === i ? "on" : ""} onClick={() => setRole(i)}>{j.org}{i < 3 || jobs.filter((x) => x.org === j.org).length > 1 ? ` · ${j.role}` : ""}</button>)}</div></>
      : <div className="small muted">Loading your roles…</div>}
    <div className="xs muted" style={{ fontWeight: 600, margin: "12px 2px 7px" }}>What did you do with it?</div>
    <textarea className="in" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. built pipelines that load client files into the data lake every night" />
    <div className="row" style={{ gap: 8, marginTop: 14 }}>
      <button className="btn grow" disabled={busy} onClick={drop}>Haven&apos;t used it at work</button>
      <button className="btn primary grow" disabled={busy || !jobs.length} onClick={add}>{busy ? "Saving…" : "Add to my CV"}</button>
    </div>
    <div className="xs muted" style={{ textAlign: "center", marginTop: 10 }}>🔒 Goes into your CV draft. Nothing is public until you publish in My CV.</div>
  </>;
}
function FilterSheet({ places, scores, place, score, onApply, onAdd, onRemove }: { places: [string, string][]; scores: [string, string, undefined][]; place: string; score: string; onApply: (p: string, s: string) => void; onAdd: (name: string) => [string, string] | null; onRemove: (code: string) => void }) {
  const [p, setP] = useState(place), [s, setS] = useState(score);
  const [list, setList] = useState(places), [edit, setEdit] = useState(false), [adding, setAdding] = useState(false), [nm, setNm] = useState("");
  const add = () => { const r = nm.trim() && onAdd(nm.trim()); if (r) { setList((l) => [...l, r]); setNm(""); setAdding(false); } };
  return <><h3>Filters</h3>
    <div className="fsl row" style={{ justifyContent: "space-between" }}><span>Places</span>{list.length > 1 && <button className="fedit" onClick={() => { setEdit(!edit); setAdding(false); }}>{edit ? "Done" : "Edit"}</button>}</div>
    <div className="fch">{list.map(([k, l]) => edit && k !== "all"
      ? <button key={k} className="rmv" aria-label={`Remove ${l}`} onClick={() => { onRemove(k); setList((x) => x.filter(([c]) => c !== k)); if (p === k) setP("all"); }}>{l}<i>✕</i></button>
      : <button key={k} className={p === k && !edit ? "on" : ""} onClick={() => !edit && setP(k)}>{l}</button>)}
      {!edit && !adding && <button onClick={() => setAdding(true)}>＋ Add</button>}</div>
    {adding && <div className="row" style={{ gap: 8, marginTop: 10 }}>
      <input className="in grow" autoFocus value={nm} placeholder="Country, city or Remote" onChange={(e) => setNm(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
      <button className="btn primary" onClick={add}>Add</button><button className="btn" onClick={() => { setAdding(false); setNm(""); }}>✕</button></div>}
    {edit && <div className="xs muted" style={{ margin: "8px 2px 0" }}>Tap ✕ to stop searching a place. The morning search changes too.</div>}
    <div className="fsl">Score</div>
    <div className="fch">{scores.map(([k, l]) => <button key={k} className={s === k ? "on" : ""} onClick={() => setS(k)}>{l}</button>)}</div>
    <div className="row" style={{ gap: 8, marginTop: 20 }}><button className="btn grow" onClick={() => { setP("all"); setS("all"); }}>Reset</button><button className="btn primary grow" onClick={() => onApply(p, s)}>Show jobs</button></div>
  </>;
}
function EditText({ title, value, note, onSave }: { title: string; value: string; note?: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <><h3 style={{ textTransform: "capitalize" }}>{title.replace(/_/g, " ")}</h3>{note && <div className="xs muted" style={{ marginBottom: 10 }}>{note}</div>}
    <textarea className="in" style={{ minHeight: 160 }} value={v} onChange={(e) => setV(e.target.value)} />
    <button className="btn primary full" style={{ marginTop: 10 }} onClick={() => v.trim() && onSave(v.trim())}>Save</button></>;
}

// =============================================================================
// My CV tab — same draft / publish as the existing /cv/edit (via /api/cv)
// =============================================================================
function CvEditorTab({ toast, setSheet, close, onPublished }: { toast: (m: string) => void; setSheet: (n: ReactNode) => void; close: () => void; onPublished: () => void }) {
  const [draft, setDraft] = useState<CvData | null>(null);
  const [published, setPublished] = useState<CvData | null>(null);
  const [err, setErr] = useState("");
  const [here, setHere] = useState(false);
  useEffect(() => { api<{ draft: CvData; published: CvData }>("/api/cv").then((r) => { setDraft(r.draft); setPublished(r.published); }).catch((e) => setErr(String(e.message))); }, []);
  if (!here) return <main className="scroll">
    <div className="ai-card small" style={{ color: "#e2dcfa" }}>Two ways to edit your CV. Both change the same draft and publish the same way, so use one at a time.</div>
    <div className="list">
      <a className="li" href="/cv/edit" target="_blank" rel="noreferrer"><span style={{ fontSize: 22, width: 30 }}>🖥️</span><div className="grow"><div style={{ fontWeight: 600 }}>Open CV Edit</div><div className="xs muted">The full editor with the whole CV on one page. Opens in Safari; sign in there once if it asks.</div></div><span className="muted">↗</span></a>
      <button className="li" onClick={() => setHere(true)}><span style={{ fontSize: 22, width: 30 }}>📱</span><div className="grow"><div style={{ fontWeight: 600 }}>Edit here, section by section</div><div className="xs muted">Title, summary, experience, skills, certifications and education, one at a time. Made for the phone.</div></div><span className="muted">›</span></button>
    </div>
  </main>;
  if (err) return <main className="scroll"><div className="alert a-bad">⛔<div>Couldn&apos;t load your CV: {err}</div></div></main>;
  if (!draft) return <main className="scroll"><div className="card small muted">Loading your CV…</div></main>;
  const changed = JSON.stringify(draft) !== JSON.stringify(published);
  const save = async (d: CvData, msg = "Draft saved") => { setDraft(d); close(); try { await api("/api/cv", "PUT", { draft: d }); toast(msg); } catch (e) { toast(`Save failed: ${(e as Error).message}`); } };
  const publish = async () => { close(); try { await api("/api/cv", "POST", { action: "publish", draft }); setPublished(draft); onPublished(); toast("Published: /cv and your career graph are updated"); } catch (e) { toast(`Publish failed: ${(e as Error).message}`); } };
  const Row = ({ ic, t, s, on }: { ic: string; t: string; s: string; on: () => void }) => <button className="li" onClick={on}><span style={{ fontSize: 19, width: 26 }}>{ic}</span><div className="grow" style={{ minWidth: 0 }}><div className="small" style={{ fontWeight: 600 }}>{t}</div><div className="xs muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s}</div></div><span className="muted">›</span></button>;
  return <><main className="scroll">
    <button className="btn sm" style={{ marginBottom: 10 }} onClick={() => setHere(false)}>‹ Both options</button>
    <div className="card row"><div className="grow"><div style={{ fontWeight: 600 }}>Your CV</div><div className="xs muted">Same draft and publish as CV Edit</div></div><span className={`badge ${changed ? "b-warn" : "b-ok"}`}>{changed ? "● Draft changes" : "✓ Published"}</span></div>
    <div className="sec">Profile</div>
    <div className="list">
      <Row ic="👤" t="Name, title & contact" s={draft.title} on={() => setSheet(<HeaderSheet d={draft} onSave={save} />)} />
      <Row ic="📝" t="Summary" s={draft.summary} on={() => setSheet(<ListOrText title="Summary" text={draft.summary} onSave={(v) => save({ ...draft, summary: v })} />)} />
    </div>
    <div className="sec">Experience</div>
    <button className="btn full" style={{ marginBottom: 12 }} onClick={() => setSheet(<JobSheet d={draft} i={-1} onSave={save} />)}>＋ Add new job</button>
    <div className="list">{draft.jobs.map((j, i) => <Row key={i} ic="💼" t={j.role || "(no role)"} s={`${j.org} · ${j.when} · ${j.bullets.length} bullets`} on={() => setSheet(<JobSheet d={draft} i={i} onSave={save} />)} />)}</div>
    <div className="sec">Skills & credentials</div>
    <div className="list">
      <Row ic="🧰" t="Skills" s={`${draft.skills.length} groups · ${draft.skills.reduce((n, g) => n + g.items.length, 0)} skills`} on={() => setSheet(<SkillsSheet d={draft} onSave={save} />)} />
      <Row ic="🏅" t="Certifications" s={`${draft.certs.length} certifications`} on={() => setSheet(<PairSheet title="Certifications" items={draft.certs} a="Certification" b="Issuer · Month Year" onSave={(v) => save({ ...draft, certs: v })} />)} />
      <Row ic="🎓" t="Education" s={`${draft.education.length} entries`} on={() => setSheet(<PairSheet title="Education" items={draft.education} a="Degree" b="School · years" onSave={(v) => save({ ...draft, education: v })} />)} />
    </div>
  </main>
    <div className="cta above">
      <button className="btn grow" onClick={() => save(draft)}>Save draft</button>
      <button className="btn primary grow" disabled={!changed} onClick={() => setSheet(<Confirm title="Publish your CV?" text="Updates /cv and its PDF (the old version goes to History) and rebuilds your career graph, so new tailored CVs use it." ok="Publish" onOk={publish} onCancel={close} />)}>Publish</button>
    </div>
  </>;
}
function Lines({ values, set, placeholder, area }: { values: string[]; set: (v: string[]) => void; placeholder: string; area?: boolean }) {
  return <>{values.map((v, i) => <div key={i} className="edrow">
    {area ? <textarea className="in" style={{ minHeight: 96 }} value={v} placeholder={placeholder} onChange={(e) => set(values.map((x, k) => (k === i ? e.target.value : x)))} />
      : <input className="in" value={v} placeholder={placeholder} onChange={(e) => set(values.map((x, k) => (k === i ? e.target.value : x)))} />}
    <button className="x" onClick={() => set(values.filter((_, k) => k !== i))}>✕</button></div>)}
    <button className="btn sm full" style={{ marginBottom: 12 }} onClick={() => set([...values, ""])}>＋ Add</button></>;
}
function HeaderSheet({ d, onSave }: { d: CvData; onSave: (d: CvData) => void }) {
  const [name, setName] = useState(d.name), [title, setTitle] = useState(d.title), [contact, setContact] = useState(d.contact);
  return <><h3>Name, title & contact</h3>
    <div className="lbl">Full name</div><input className="in" style={{ marginBottom: 10 }} value={name} onChange={(e) => setName(e.target.value)} />
    <div className="lbl">Headline / title</div><textarea className="in" style={{ minHeight: 70, marginBottom: 10 }} value={title} onChange={(e) => setTitle(e.target.value)} />
    <div className="lbl">Contact lines (email, phone, city, links)</div><Lines values={contact} set={setContact} placeholder="e.g. h2ganesh.com" />
    <button className="btn primary full" onClick={() => onSave({ ...d, name: name.trim(), title: title.trim(), contact: contact.map((c) => c.trim()).filter(Boolean) })}>Save to draft</button></>;
}
function ListOrText({ title, text, onSave }: { title: string; text: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(text);
  return <><h3>{title}</h3><div className="xs muted" style={{ marginBottom: 8 }}>{v.split(/\s+/).filter(Boolean).length} words · ideal 50–80</div>
    <textarea className="in" style={{ minHeight: 220 }} value={v} onChange={(e) => setV(e.target.value)} />
    <button className="btn primary full" style={{ marginTop: 10 }} onClick={() => onSave(v.trim())}>Save to draft</button></>;
}
function JobSheet({ d, i, onSave }: { d: CvData; i: number; onSave: (d: CvData) => void }) {
  const j: CvJob = i < 0 ? { when: "", role: "", org: "", location: "", bullets: [""] } : d.jobs[i];
  const [role, setRole] = useState(j.role), [org, setOrg] = useState(j.org), [when, setWhen] = useState(j.when), [loc, setLoc] = useState(j.location || ""), [bullets, setBullets] = useState(j.bullets);
  const [msg, setMsg] = useState("");
  const submit = () => {
    const w = when.trim().replace(/\s*[-–—]\s*/, " – ");
    if (!role.trim() || !org.trim()) return setMsg("Add a role and a company");
    if (!/^[A-Z][a-z]{2,8}\.? \d{4} – ([A-Z][a-z]{2,8}\.? \d{4}|Present)$/.test(w)) return setMsg("Dates like: Jan 2027 – Present");
    const job: CvJob = { role: role.trim(), org: org.trim(), when: w, location: loc.trim(), bullets: bullets.map((b) => b.trim()).filter(Boolean) };
    if (!job.bullets.length) return setMsg("Add at least one bullet");
    const jobs = i < 0 ? [job, ...d.jobs] : d.jobs.map((x, k) => (k === i ? job : x));
    onSave({ ...d, jobs });
  };
  return <><h3>{i < 0 ? "Add new job" : "Edit job"}</h3>
    <div className="lbl">Role</div><input className="in" style={{ marginBottom: 10 }} value={role} onChange={(e) => setRole(e.target.value)} />
    <div className="lbl">Company</div><input className="in" style={{ marginBottom: 10 }} value={org} onChange={(e) => setOrg(e.target.value)} />
    <div className="lbl">Dates · e.g. Jan 2027 – Present</div><input className="in" style={{ marginBottom: 10 }} value={when} onChange={(e) => setWhen(e.target.value)} />
    <div className="lbl">City, country</div><input className="in" style={{ marginBottom: 10 }} value={loc} onChange={(e) => setLoc(e.target.value)} />
    <div className="lbl">Bullets: what you did and the result</div><Lines values={bullets} set={setBullets} placeholder="What you did and the impact" area />
    {msg && <div className="alert a-warn">⚠︎<div>{msg}</div></div>}
    {i >= 0 && <button className="btn full danger" style={{ marginBottom: 10 }} onClick={() => onSave({ ...d, jobs: d.jobs.filter((_, k) => k !== i) })}>Delete this job</button>}
    <button className="btn primary full" onClick={submit}>Save to draft</button></>;
}
function SkillsSheet({ d, onSave }: { d: CvData; onSave: (d: CvData) => void }) {
  const [groups, setGroups] = useState(d.skills.map((g) => ({ label: g.label, items: [...g.items], add: "" })));
  const upd = (i: number, f: (g: (typeof groups)[number]) => (typeof groups)[number]) => setGroups(groups.map((g, k) => (k === i ? f(g) : g)));
  return <><h3>Skills</h3>
    {groups.map((g, i) => <div key={i} className="card" style={{ padding: 12 }}>
      <div className="edrow"><input className="in" style={{ fontWeight: 600 }} value={g.label} placeholder="Group name" onChange={(e) => upd(i, (x) => ({ ...x, label: e.target.value }))} /><button className="x" onClick={() => setGroups(groups.filter((_, k) => k !== i))}>🗑</button></div>
      <div>{g.items.map((s, k) => <span key={k} className="chip" style={{ display: "inline-flex", gap: 6, margin: "0 6px 8px 0" }}>{s}<button style={{ opacity: 0.6 }} onClick={() => upd(i, (x) => ({ ...x, items: x.items.filter((_, z) => z !== k) }))}>✕</button></span>)}</div>
      <div className="edrow"><input className="in" value={g.add} placeholder="Add a skill" onChange={(e) => upd(i, (x) => ({ ...x, add: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter" && g.add.trim()) upd(i, (x) => ({ ...x, items: [...x.items, x.add.trim()], add: "" })); }} />
        <button className="btn sm" onClick={() => g.add.trim() && upd(i, (x) => ({ ...x, items: [...x.items, x.add.trim()], add: "" }))}>Add</button></div>
    </div>)}
    <button className="btn sm full" style={{ marginBottom: 12 }} onClick={() => setGroups([...groups, { label: "", items: [], add: "" }])}>＋ Add skill group</button>
    <button className="btn primary full" onClick={() => onSave({ ...d, skills: groups.filter((g) => g.label.trim() && g.items.length).map((g) => ({ label: g.label.trim(), items: g.items })) })}>Save to draft</button></>;
}
function PairSheet({ title, items, a, b, onSave }: { title: string; items: { name: string; meta: string }[]; a: string; b: string; onSave: (v: { name: string; meta: string }[]) => void }) {
  const [list, setList] = useState(items.map((x) => ({ ...x })));
  return <><h3>{title}</h3>
    {list.map((x, i) => <div key={i} className="card" style={{ padding: 12 }}>
      <div className="edrow"><input className="in" value={x.name} placeholder={a} onChange={(e) => setList(list.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} /><button className="x" onClick={() => setList(list.filter((_, k) => k !== i))}>✕</button></div>
      <input className="in" value={x.meta} placeholder={b} onChange={(e) => setList(list.map((y, k) => (k === i ? { ...y, meta: e.target.value } : y)))} /></div>)}
    <button className="btn sm full" style={{ marginBottom: 12 }} onClick={() => setList([...list, { name: "", meta: "" }])}>＋ Add</button>
    <button className="btn primary full" onClick={() => onSave(list.map((x) => ({ name: x.name.trim(), meta: x.meta.trim() })).filter((x) => x.name))}>Save to draft</button></>;
}