// GET /api/cv/a/<slug>/pdf?doc=cv|cover|motivation  (public, but only for an
// active, unexpired private link, and only for documents switched on for it)
import { getApp, isLive } from "@/lib/cv/engine/store";
import { pdfFileName, renderCvPdf } from "@/lib/cv/pdf";
import { getPublished } from "@/lib/cv/store";
import { renderLetterPdf } from "@/lib/cv/engine/pdf";
import { isAuthed } from "@/lib/cv/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const doc = new URL(req.url).searchParams.get("doc") || "cv";
  try {
    const app = await getApp(params.slug);
    const owner = isAuthed();
    if (!app || (!isLive(app) && !owner)) {
      // portfolio link whose application was switched off: serve the normal public CV
      if (req.headers.get("x-cv-via") === "portfolio" || new URL(req.url).searchParams.get("via") === "portfolio") {
        const cv = await getPublished();
        return new Response(new Uint8Array(await renderCvPdf(cv)), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${pdfFileName(cv)}"`, "Cache-Control": "no-store" } });
      }
      return new Response("Not found", { status: 404 });
    }
    const base = (app.base_cv.name || "CV").trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    let pdf: Buffer, name: string;
    if (doc === "cover" || doc === "motivation") {
      const l = app.letters[doc];
      if (!l || (!app.include[doc] && !owner)) return new Response("Not found", { status: 404 });
      pdf = await renderLetterPdf(app.tailored.cv, l, app.job.title, app.job.company);
      name = `${base}-${doc === "cover" ? "Cover-letter" : "Motivation-letter"}.pdf`;
    } else {
      pdf = await renderCvPdf(app.tailored.cv);
      name = `${base}-CV.pdf`;
    }
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  } catch (e) {
    console.error("[engine] pdf failed:", e);
    return new Response("PDF failed", { status: 500 });
  }
}
