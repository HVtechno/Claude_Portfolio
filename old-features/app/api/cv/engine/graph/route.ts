// GET /api/cv/engine/graph -> career graph of the PUBLISHED CV (owner only), for "My skills"
//                            + job history for "Insights"
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { getPublished } from "@/lib/cv/store";
import { buildGraph, graphSummary, skillLabel } from "@/lib/cv/engine";
import { listJobs } from "@/lib/cv/engine/store";
import { SK } from "@/lib/cv/engine/dictionary";
import { deny } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAuthed()) return deny();
  try {
    const G = buildGraph(await getPublished());
    const graph = graphSummary(G);
    const jobs = await listJobs().catch(() => []);
    const labels: Record<string, string> = {};
    const cats: Record<string, string> = {};
    Object.keys(SK).forEach((id) => { if (SK[id].cat !== "unknown") { labels[id] = skillLabel(id); cats[id] = SK[id].cat; } });
    return NextResponse.json({ graph, jobs, labels, cats });
  } catch (e) {
    console.error("[engine] graph failed:", e);
    return NextResponse.json({ error: "graph_failed" }, { status: 500 });
  }
}
