// POST /api/cv/engine/read-images { images: [dataURL], strong?: boolean } -> { text, title, company, notes, model, usage }   (owner only)
// Screenshots or camera photos of a job -> the posting's text, for the Paste box. The images are sent to
// OpenAI for this one call and never stored. gpt-4o-mini first; gpt-4o when mini's reading is poor
// (or when the studio asks for the stronger read).
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { MODELS, READ_IMAGES, aiEnabled, callVision, newUsage } from "@/lib/cv/engine/ai";
import { bad, deny } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const MAX_IMAGES = 15;
const MAX_CHARS = 2_500_000; // one image as a data URL (the studio sends ~200-500 kB JPEGs)
const MAX_BODY = 20_000_000; // images are bigger than the engine's usual 200 kB JSON limit

async function readBig(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return null;
  if (!(req.headers.get("content-type") || "").includes("application/json")) return null;
  try { const t = await req.text(); return t.length > MAX_BODY ? null : JSON.parse(t); } catch { return null; }
}

/** overlap between screenshots: drop a line already written in the last few lines */
function dedupe(text: string) {
  const out: string[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const l = raw.trimEnd(), k = l.trim().toLowerCase();
    if (k.length > 12 && out.slice(-40).some((o) => o.trim().toLowerCase() === k)) continue;
    if (!k && !out[out.length - 1]?.trim()) continue; // no double blank lines
    out.push(l);
  }
  return out.join("\n").trim();
}

export async function POST(req: Request) {
  if (!isAuthed()) return deny();
  if (!aiEnabled()) return bad("ai_off", 503);
  const body = await readBig(req);
  const images = Array.isArray(body?.images) ? (body!.images as unknown[]) : [];
  if (!images.length) return bad("no_images");
  if (images.length > MAX_IMAGES) return bad("too_many_images");
  if (!images.every((x) => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x) && x.length < MAX_CHARS)) return bad("bad_image");
  const usage = newUsage();
  const note = `${images.length} image${images.length > 1 ? "s" : ""} of one job posting, in order.`;
  const read = async (model: string) => {
    const r = await callVision(model, READ_IMAGES, note, images as string[], 6000, usage);
    return { text: dedupe(String(r.text || "")).slice(0, 15000), title: String(r.title || "").slice(0, 120), company: String(r.company || "").slice(0, 80),
      notes: Array.isArray(r.unreadable) ? (r.unreadable as unknown[]).map(String).slice(0, 15) : [], model };
  };
  try {
    let out = body?.strong ? await read(MODELS.writer()) : await read(MODELS.fast()).catch(() => null);
    // fallback: mini failed, or read too little for this many images
    if (!out || out.text.length < Math.min(400, 120 * images.length)) out = await read(MODELS.writer());
    if (out.text.length < 60) return bad("nothing_read", 422);
    return NextResponse.json({ ...out, usage });
  } catch (e) {
    console.error("[engine] read-images failed:", e);
    return bad("read_failed", 502);
  }
}
