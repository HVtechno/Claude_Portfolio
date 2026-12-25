// Owner-only management of tailored applications.
//   GET                 -> { apps: [summary…] }
//   GET ?slug=x         -> { app }
//   PATCH { slug, action, … }:
//     include {cover?, motivation?} · active {value} · expires {days|null} · status {value}
//     rename {mode, recruiter?} · line {id, text|null} · restore {id} · para {type, index, text}
//     publish  (make this tailored CV the public /cv — the letters are never published)
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { publishCv } from "@/lib/cv/store";
import { deleteApp, forgetJob, getApp, listApps, makeSlug, renameApp, saveApp, type Application } from "@/lib/cv/engine/store";
import { bad, deny, readJson, syncCv } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES: Application["status"][] = ["draft", "link sent", "applied", "interview", "offer", "rejected"];

export async function GET(req: Request) {
  if (!isAuthed()) return deny();
  const slug = new URL(req.url).searchParams.get("slug");
  try {
    if (slug) {
      const app = await getApp(slug);
      return app ? NextResponse.json({ app }) : bad("not_found", 404);
    }
    const apps = (await listApps()).map((a) => ({
      slug: a.slug, created_at: a.created_at, status: a.status, active: a.active, expires_at: a.expires_at, views: a.views,
      title: a.job.title, company: a.job.company, score: a.match.score, verdict: a.match.verdict,
      letters: Object.keys(a.letters), include: a.include,
    }));
    return NextResponse.json({ apps });
  } catch (e) {
    console.error("[engine] applications failed:", e);
    return bad("storage", 500);
  }
}

// DELETE { slug }: removes the application, its tailored CV and letters. The private link stops working.
// Your public /cv is not touched (even if this CV was published there), and remembered answers stay.
export async function DELETE(req: Request) {
  if (!isAuthed()) return deny();
  const b = await readJson(req);
  const slug = String(b?.slug ?? "");
  if (!slug) return bad();
  try {
    const app = await getApp(slug);
    if (!app) return bad("not_found", 404);
    await deleteApp(slug);
    await forgetJob(app.job.title, app.job.company).catch(() => {}); // and from Insights' best matches
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[engine] delete failed:", e);
    return bad("storage", 500);
  }
}

export async function PATCH(req: Request) {
  if (!isAuthed()) return deny();
  const b = await readJson(req);
  if (!b) return bad();
  try {
    const app = await getApp(String(b.slug ?? ""));
    if (!app) return bad("not_found", 404);
    const t = app.tailored;
    const oldSlug = app.slug;
    switch (b.action) {
      case "include": {
        if (typeof b.cover === "boolean") app.include.cover = b.cover;
        if (typeof b.motivation === "boolean") app.include.motivation = b.motivation;
        break;
      }
      case "active": app.active = !!b.value; break;
      case "expires": {
        const d = Number(b.days);
        app.expires_at = b.days === null ? null : d > 0 && d <= 365 ? new Date(Date.now() + d * 864e5).toISOString() : app.expires_at;
        break;
      }
      case "status": if (STATUSES.includes(b.value as Application["status"])) app.status = b.value as Application["status"]; break;
      case "rename": {
        const mode = ["co-role", "co", "role", "recruiter"].includes(String(b.mode)) ? (b.mode as "co-role") : "co-role";
        const suffix = app.slug.split("-").pop() || "x";
        app.slug = makeSlug(app.job, mode, suffix, String(b.recruiter ?? "").slice(0, 30));
        break;
      }
      case "line": {
        const id = String(b.id ?? "");
        const text = b.text === null ? null : String(b.text ?? "").trim().slice(0, 1200);
        if (id === "title" && text) { t.title = text; t.cv.title = text; break; }
        if (id === "summary" && text) { t.summary = text; t.cv.summary = text; break; }
        if (!t.lines[id]) return bad("no_line", 404);
        if (text === null) {
          app.selection.picked = app.selection.picked.filter((x) => x !== id);
          app.selection.byRole = app.selection.byRole.map((ids) => ids.filter((x) => x !== id));
          app.selection.log[id] = { ...app.selection.log[id], sel: false, why: "Removed by you" };
        } else if (text) { t.lines[id] = { ...t.lines[id], text, source: "original", rejected: undefined, flagged: undefined }; }
        syncCv(app);
        break;
      }
      case "restore": {
        const id = String(b.id ?? "");
        const snap = app.ach?.find((a) => a.id === id);
        const [ri0, bi] = id.split(".").map(Number);
        const ri = snap ? snap.ri : ri0;
        const orig = snap ? snap.text : app.base_cv.jobs[ri]?.bullets.filter((x) => x.trim())[bi];
        if (!orig || app.selection.picked.includes(id)) return bad("no_line", 404);
        app.selection.picked.push(id);
        (app.selection.byRole[ri] ||= []).push(id);
        app.selection.log[id] = { ...(app.selection.log[id] || { serves: [] }), sel: true, why: "Added back by you" };
        t.lines[id] = { id, orig, text: orig, source: "original" };
        syncCv(app);
        break;
      }
      case "para": {
        const type = b.type === "motivation" ? "motivation" : "cover";
        const l = app.letters[type];
        const i = Number(b.index);
        if (!l || !l.paras[i]) return bad("no_para", 404);
        l.paras[i] = { ...l.paras[i], text: String(b.text ?? "").trim().slice(0, 3000) };
        l.words = l.paras.map((p) => p.text).join(" ").split(/\s+/).filter(Boolean).length;
        break;
      }
      case "publish": {
        await publishCv(t.cv); // existing editor function: draft + published + History version
        app.published_at = new Date().toISOString();
        break;
      }
      default: return bad("bad_action");
    }
    await renameApp(oldSlug, app);
    return NextResponse.json({ app });
  } catch (e) {
    console.error("[engine] patch failed:", e);
    return bad("storage", 500);
  }
}
