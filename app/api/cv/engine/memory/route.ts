// What the engine has learned (owner only).
//   GET                        -> { facts, terms }
//   DELETE { key } | { term }  -> forget one answer / one learned term (the next job asks again)
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/cv/auth";
import { forgetMemory, forgetTerm, listMemory, listTerms } from "@/lib/cv/engine/store";
import { bad, deny, readJson } from "@/lib/cv/engine/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAuthed()) return deny();
  try { return NextResponse.json({ facts: await listMemory(), terms: await listTerms() }); }
  catch (e) { console.error("[engine] memory failed:", e); return bad("storage", 500); }
}
export async function DELETE(req: Request) {
  if (!isAuthed()) return deny();
  const body = await readJson(req);
  try {
    if (body?.key) await forgetMemory(String(body.key));
    else if (body?.term) await forgetTerm(String(body.term));
    else return bad();
    return NextResponse.json({ ok: true });
  } catch (e) { console.error("[engine] forget failed:", e); return bad("storage", 500); }
}
