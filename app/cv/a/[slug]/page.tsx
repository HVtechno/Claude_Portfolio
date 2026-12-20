// /cv/a/<slug> — the private application page a recruiter receives.
// Tailored CV + (optionally) cover and motivation letters. Never indexed,
// never linked from the public site. Inactive or expired -> 404.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublished } from "@/lib/cv/store";
import { isAuthed } from "@/lib/cv/auth";
import { countView, getApp, isLive } from "@/lib/cv/engine/store";
import CvPaper from "@/components/cv/CvPaper";
import HueDrift from "@/components/cv/HueDrift";
import AppTabs from "@/components/cv/engine/AppTabs";
import "@/components/cv/engine/application.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Hari · Application",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ApplicationPage({ params, searchParams }: { params: { slug: string }; searchParams: { via?: string } }) {
  const app = await getApp(params.slug);
  const owner = isAuthed();
  if (!isLive(app) && !owner) {
    // reached through the portfolio link after the link was switched off: show the normal public CV
    if (searchParams.via === "portfolio") {
      const cv = await getPublished();
      return (
        <div className="cvp-page"><div className="ambient" /><HueDrift />
          <div className="cvp-wrap"><CvPaper data={cv} /></div>
        </div>
      );
    }
    notFound();
  }
  if (!app) notFound();
  if (!owner) await countView(app.slug);

  const letters = (["cover", "motivation"] as const)
    .filter((k) => app.letters[k] && app.include[k])
    .map((k) => ({
      key: k,
      label: k === "cover" ? "Cover letter" : "Motivation letter",
      node: (
        <article className="cva-letter">
          {app.letters[k]!.paras.map((p, i) => <p key={i}>{p.text}</p>)}
        </article>
      ),
    }));

  return (
    <div className="cvp-page">
      <div className="ambient" />
      <HueDrift />
      <div className="cva-wrap">
        <header className="cva-head">
          <div className="cva-lock">🔒 Private application · shared with you directly</div>
          <h1>{app.tailored.cv.name}</h1>
          <div className="cva-sub">Application for {app.job.title}{app.job.company ? ` · ${app.job.company}` : ""}</div>
        </header>
        <AppTabs
          slug={app.slug}
          tabs={[{ key: "cv", label: "CV", node: <CvPaper data={app.tailored.cv} /> }, ...letters]}
        />
        {owner && !isLive(app) && <div className="cva-owner">Only you can see this: the link is switched off or expired.</div>}
      </div>
    </div>
  );
}
