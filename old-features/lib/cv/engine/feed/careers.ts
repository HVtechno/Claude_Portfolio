// Company careers feeds: free, public job boards that many companies use (Greenhouse, Lever, Ashby, Recruitee).
// The engine finds a company in the search results, checks once whether it has one of these boards,
// and from then on reads that company's new jobs (full text) every morning for free.
import { htmlToText } from "./serpent";
import type { FeedCompany } from "./store";

export interface FeedPosting { id: string; title: string; location: string; url: string; posted: string; text: string }
const TIMEOUT = 8000;
async function getJson(url: string): Promise<unknown | null> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "h2ganesh-cv-studio/1.0" }, cache: "no-store", signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}
/** board names to try for a company ("Booking.com" -> bookingcom, booking, booking-com) */
export function slugs(name: string): string[] {
  const base = name.toLowerCase().replace(/\b(b\.?v\.?|n\.?v\.?|inc\.?|ltd\.?|llc|gmbh|plc|group|holding|the|pvt|private|limited)\b/g, " ").replace(/[^a-z0-9\s.-]/g, "").trim();
  const words = base.split(/[\s.]+/).filter(Boolean);
  return [...new Set([words.join(""), words.join("-"), words[0] || ""].filter((x) => x.length >= 2))].slice(0, 3);
}
/** which free board the company uses, if any (a few small requests, done once per company) */
export async function detectFeed(name: string): Promise<{ feed: FeedCompany["feed"]; board: string }> {
  for (const s of slugs(name)) {
    const gh = await getJson(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`) as { jobs?: unknown[] } | null;
    if (gh?.jobs) return { feed: "greenhouse", board: s };
    const lv = await getJson(`https://api.lever.co/v0/postings/${s}?mode=json&limit=1`);
    if (Array.isArray(lv)) return { feed: "lever", board: s };
    const ab = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${s}`) as { jobs?: unknown[] } | null;
    if (ab?.jobs) return { feed: "ashby", board: s };
    const rc = await getJson(`https://${s}.recruitee.com/api/offers/`) as { offers?: unknown[] } | null;
    if (rc?.offers) return { feed: "recruitee", board: s };
  }
  return { feed: "none", board: "" };
}
type O = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** a company's current postings, with full text */
export async function readFeed(c: FeedCompany): Promise<FeedPosting[]> {
  if (c.feed === "greenhouse") {
    const r = await getJson(`https://boards-api.greenhouse.io/v1/boards/${c.board}/jobs?content=true`) as { jobs?: O[] } | null;
    return (r?.jobs || []).map((j) => ({ id: s(j.id), title: s(j.title), location: s((j.location as O)?.name), url: s(j.absolute_url), posted: s(j.updated_at || j.first_published), text: htmlToText(htmlToText(s(j.content))) }));
  }
  if (c.feed === "lever") {
    const r = await getJson(`https://api.lever.co/v0/postings/${c.board}?mode=json`);
    return (Array.isArray(r) ? (r as O[]) : []).map((j) => ({
      id: s(j.id), title: s(j.text), location: s((j.categories as O)?.location), url: s(j.hostedUrl),
      posted: j.createdAt ? new Date(Number(j.createdAt)).toISOString() : "",
      text: [s(j.descriptionPlain), ...((j.lists as O[]) || []).map((l) => `${s(l.text)}\n${htmlToText(s(l.content))}`), s(j.additionalPlain)].filter(Boolean).join("\n\n"),
    }));
  }
  if (c.feed === "ashby") {
    const r = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${c.board}`) as { jobs?: O[] } | null;
    return (r?.jobs || []).map((j) => ({ id: s(j.id), title: s(j.title), location: s(j.location), url: s(j.jobUrl), posted: s(j.publishedAt), text: s(j.descriptionPlain) || htmlToText(s(j.descriptionHtml)) }));
  }
  if (c.feed === "recruitee") {
    const r = await getJson(`https://${c.board}.recruitee.com/api/offers/`) as { offers?: O[] } | null;
    return (r?.offers || []).map((j) => ({ id: s(j.id), title: s(j.title), location: [s(j.city), s(j.country)].filter(Boolean).join(", "), url: s(j.careers_url), posted: s(j.published_at || j.created_at), text: htmlToText(`${s(j.description)}\n${s(j.requirements)}`) }));
  }
  return [];
}
