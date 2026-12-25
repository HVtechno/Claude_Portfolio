// Letter PDF (A4, one page, vector text) — same look family as lib/cv/pdf.tsx.
// The CV itself reuses renderCvPdf() from lib/cv/pdf.tsx unchanged.
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { CvData } from "../types";
import type { Letter } from "./letters";

Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 44, paddingHorizontal: 58, fontFamily: "Helvetica", fontSize: 10.6, color: "#1f2937", lineHeight: 1.55 },
  name: { fontFamily: "Helvetica-Bold", fontSize: 18, color: "#0b1220" },
  title: { fontFamily: "Helvetica-Bold", fontSize: 10, color: "#1d4ed8", marginTop: 2 },
  contact: { fontSize: 8.8, color: "#4b5563", marginTop: 5 },
  bar: { height: 2, width: 26, backgroundColor: "#1d4ed8", marginTop: 12, marginBottom: 20, borderRadius: 1 },
  meta: { fontSize: 9.5, color: "#4b5563", marginBottom: 16 },
  p: { marginBottom: 10 },
});

export async function renderLetterPdf(cv: CvData, letter: Letter, jobTitle: string, company: string): Promise<Buffer> {
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const doc = (
    <Document title={`${cv.name} — ${letter.type === "cover" ? "Cover letter" : "Motivation letter"}`} author={cv.name} creator="h2ganesh.com">
      <Page size="A4" style={s.page}>
        <Text style={s.name}>{cv.name}</Text>
        {cv.title ? <Text style={s.title}>{cv.title}</Text> : null}
        <Text style={s.contact}>{cv.contact.filter(Boolean).join("   ·   ")}</Text>
        <View style={s.bar} />
        <Text style={s.meta}>{`${date}${company ? `   ·   ${company}` : ""}   ·   ${jobTitle}`}</Text>
        {letter.paras.map((p, i) => (
          <Text key={i} style={s.p}>{p.text}</Text>
        ))}
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
