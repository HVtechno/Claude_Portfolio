// /cv/studio — the owner's job agent (iPhone home-screen app + web): finds, scores and tailors.
// Roll back to the previous UI: import CvStudio from "@/components/cv/engine/CvStudio" and render <CvStudio /> (see old-features/README.md).
// Same password and session as /cv/edit (lib/cv/auth). Never indexed or linked.
import type { Metadata, Viewport } from "next";
import { editorEnabled, isAuthed } from "@/lib/cv/auth";
import CvGate from "@/components/cv/CvGate";
import AgentStudio from "@/components/cv/agent/AgentStudio";
import "@/components/cv/engine/studio.css";
import "@/components/cv/agent/agent.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "CV Studio",
  robots: { index: false, follow: false, nocache: true },
  appleWebApp: { capable: true, title: "CV Studio", statusBarStyle: "black-translucent" },
  manifest: "/cv/studio/manifest.webmanifest",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#070a14" };

export default function CvStudioPage() {
  if (!editorEnabled()) return <div className="cvp-page"><div className="ambient" /><CvGate disabled /></div>;
  if (!isAuthed()) return <div className="cvp-page"><div className="ambient" /><CvGate /></div>;
  return <AgentStudio />;
}
