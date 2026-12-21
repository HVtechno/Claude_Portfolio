// -----------------------------------------------------------------------------
// CV Engine · end-to-end test runner (run on your own machine)
//
//   npx tsx scripts/engine-test.ts                 # 50 live jobs + 15 regression jobs, with AI
//   npx tsx scripts/engine-test.ts --limit 20      # fewer live jobs
//   npx tsx scripts/engine-test.ts --no-ai         # engine only, free
//   npx tsx scripts/engine-test.ts --no-letters    # skip letters (cheaper)
//
// Jobs: public job boards (Greenhouse, Lever, Remotive, Arbeitnow — open APIs)
//       + every .txt file you drop in "Claude outputs/linkedin-jobs/" (one job per file).
// Uses OPENAI_API_KEY (+ Supabase for your published CV) from .env.local.
// Writes: "Claude outputs/engine-test-report.html" and ".json". Changes nothing else.
// -----------------------------------------------------------------------------

import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "fs";
import path from "path";
import type { CvData } from "../lib/cv/types";
import { analyse, tailor, letter } from "../lib/cv/engine/index";
import { CV_SEED } from "../data/cv";

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "Claude outputs");
const args = process.argv.slice(2);
const LIMIT = Number(args[args.indexOf("--limit") + 1]) || 50;
const AI = !args.includes("--no-ai");
const LETTERS = !args.includes("--no-letters");

// ---------- env ----------
for (const f of [".env.local", ".env"]) {
  const p = path.join(ROOT, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (AI && !process.env.OPENAI_API_KEY) { console.error("OPENAI_API_KEY missing in .env.local (or run with --no-ai)"); process.exit(1); }

// ---------- your published CV ----------
async function publishedCv(): Promise<{ cv: CvData; from: string }> {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    try {
      const r = await fetch(`${url}/rest/v1/cv_documents?id=eq.published&select=data`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      const rows = await r.json();
      if (rows?.[0]?.data) return { cv: rows[0].data, from: "Supabase (published)" };
    } catch (e) { console.warn("Supabase read failed, using data/cv.ts:", (e as Error).message); }
  }
  return { cv: CV_SEED, from: "data/cv.ts (seed)" };
}

// ---------- jobs ----------
interface TJob { id: string; source: string; url: string; text: string; expect?: string }
const strip = (h: string) => h.replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "• ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const RELEVANT = /\b(data|analytics|bi|business intelligence|etl|platform|cloud|azure|devops|ml|machine learning|backend|software engineer|architect)\b/i;
const NL = /netherlands|amsterdam|utrecht|rotterdam|the hague|eindhoven|remote|europe|emea/i;

async function getJson(u: string) { const r = await fetch(u, { headers: { "User-Agent": "cv-engine-test" } }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }

// Public job boards. Unknown / renamed boards are skipped automatically.
const GREENHOUSE = ["adyen", "mollie", "bunq", "elastic", "gitlab", "databricks", "messagebird", "booking", "miro", "catawiki", "picnic", "bol", "framer", "mews", "remote"];
const LEVER = ["spotify", "eneco", "veeva", "palantir", "netflix", "mistral", "deliveroo"];

async function liveJobs(): Promise<TJob[]> {
  const out: TJob[] = [];
  const seen = new Set<string>();
  const add = (j: TJob) => { const k = j.text.slice(0, 200); if (!seen.has(k) && j.text.length > 300) { seen.add(k); out.push(j); } };
  for (const b of GREENHOUSE) {
    try {
      const d = await getJson(`https://boards-api.greenhouse.io/v1/boards/${b}/jobs?content=true`);
      for (const j of (d.jobs || []).filter((j: { title: string; location?: { name?: string } }) => RELEVANT.test(j.title) && NL.test(j.location?.name || "")).slice(0, 6))
        add({ id: `gh-${b}-${j.id}`, source: `Greenhouse · ${b}`, url: j.absolute_url, text: `${j.title}\n${b}\n${j.location?.name || ""}\n\n${strip(j.content || "")}` });
      console.log(`  greenhouse/${b}: ok`);
    } catch { console.log(`  greenhouse/${b}: skipped`); }
  }
  for (const b of LEVER) {
    try {
      const d = await getJson(`https://api.lever.co/v0/postings/${b}?mode=json`);
      for (const j of (d || []).filter((j: { text: string; categories?: { location?: string } }) => RELEVANT.test(j.text) && NL.test(j.categories?.location || "")).slice(0, 6))
        add({ id: `lv-${b}-${j.id}`, source: `Lever · ${b}`, url: j.hostedUrl, text: `${j.text}\n${b}\n${j.categories?.location || ""}\n\n${j.descriptionPlain || ""}\n${(j.lists || []).map((l: { text: string; content: string }) => `${l.text}\n${strip(l.content)}`).join("\n")}` });
      console.log(`  lever/${b}: ok`);
    } catch { console.log(`  lever/${b}: skipped`); }
  }
  try {
    const d = await getJson("https://remotive.com/api/remote-jobs?category=data&limit=40");
    for (const j of (d.jobs || []).slice(0, 25)) add({ id: `rm-${j.id}`, source: "Remotive", url: j.url, text: `${j.title}\n${j.company_name}\n${j.candidate_required_location}\n\n${strip(j.description || "")}` });
    console.log("  remotive: ok");
  } catch { console.log("  remotive: skipped"); }
  try {
    const d = await getJson("https://www.arbeitnow.com/api/job-board-api");
    for (const j of (d.data || []).filter((j: { title: string }) => RELEVANT.test(j.title)).slice(0, 15)) add({ id: `an-${j.slug}`, source: "Arbeitnow", url: j.url, text: `${j.title}\n${j.company_name}\n${j.location}\n\n${strip(j.description || "")}` });
    // a few clearly unrelated jobs, to test that the engine refuses them
    for (const j of (d.data || []).filter((j: { title: string }) => !RELEVANT.test(j.title)).slice(0, 5)) add({ id: `an-${j.slug}`, source: "Arbeitnow (unrelated, expect skip)", url: j.url, text: `${j.title}\n${j.company_name}\n${j.location}\n\n${strip(j.description || "")}`, expect: "skip" });
    console.log("  arbeitnow: ok");
  } catch { console.log("  arbeitnow: skipped"); }
  return out;
}

function pastedJobs(): TJob[] {
  const dir = path.join(OUT, "linkedin-jobs");
  if (!existsSync(dir)) { mkdirSync(dir, { recursive: true }); return []; }
  return readdirSync(dir).filter((f) => f.endsWith(".txt")).map((f) => ({ id: `li-${f}`, source: "Pasted (LinkedIn / recruiter)", url: "", text: readFileSync(path.join(dir, f), "utf8") }));
}

const REGRESSION: [string, string, string][] = [
  ["Azure DE @ bank", "apply", "Senior Azure Data Engineer at Rabobank, Utrecht. You build data pipelines with Azure Data Factory, Azure Synapse and Databricks using Python and SQL. You deliver Power BI datasets and work in an Agile team. 5+ years experience. Knowledge of data modelling is a plus."],
  ["Recruiter one-liner", "apply", "Hi Hari, I have a 6-month contract for a Senior Data Engineer at a large bank in Amsterdam, Azure and Databricks heavy, PySpark. Interested?"],
  ["Analytics Engineer", "stretch|skip", "Analytics Engineer at Mollie. Build and maintain our dbt models on Snowflake. Strong SQL. Experience with Looker and data modelling. Python is nice to have. 3+ years."],
  ["ML Engineer", "stretch|skip", "Machine Learning Engineer. Train and deploy models with PyTorch and scikit-learn, build MLOps pipelines with MLflow, deploy on Kubernetes. Strong Python. 4+ years."],
  ["Frontend dev", "stretch|skip", "Frontend Developer at Bol. Build user interfaces with React, TypeScript and Next.js. Strong CSS and accessibility skills. Experience with Storybook and Jest. 3+ years."],
  ["DevOps engineer", "stretch", "DevOps Engineer: Azure cloud, Terraform, Kubernetes (AKS), Docker, CI/CD with Azure DevOps and GitHub Actions. Monitoring with Prometheus and Grafana. 5+ years."],
  ["BI developer", "apply|stretch", "BI Developer. Develop Power BI dashboards using DAX and Power Query. Build SSIS packages and T-SQL stored procedures on SQL Server. Stakeholder management. 4+ years."],
  ["Product manager", "skip", "Product Manager Data Platform. Own the roadmap, prioritise the backlog, run discovery with customers, align stakeholders and define OKRs. Experience in Agile teams. Technical background is a plus."],
  ["Primary teacher", "skip", "Primary school teacher (groep 5). You plan lessons, support pupils' development, communicate with parents and work closely with colleagues. PABO diploma required."],
  ["SAP FICO", "skip", "SAP FICO Consultant. Configure SAP S/4HANA finance modules, lead fit-gap workshops, support month-end closing processes. 5+ years SAP FICO."],
  ["Dutch-language JD", "skip", "Wij zoeken een Senior Data Engineer in Amsterdam. Je bouwt datapijplijnen met Azure Data Factory en Databricks, programmeert in Python en SQL en werkt met Kafka. Je hebt minimaal 5 jaar ervaring. Vloeiend Nederlands is een vereiste."],
  ["Data architect lead", "stretch", "Lead Data Architect. Define the enterprise data architecture on Azure, data governance with Microsoft Purview, data modelling (Data Vault), lead a team of architects. 10+ years."],
  ["Payments DE", "apply", "Hi Hari, my client, a payments scale-up in Amsterdam, is hiring a Senior Data Engineer (hybrid).\nThe role:\n• Build batch and streaming pipelines with Azure Data Factory, Databricks and PySpark\n• Own data quality and monitoring across payment data flows\n• Work with Kafka event streams\n• Improve CI/CD in Azure DevOps\n• Mentor engineers in a team of 6\nYou bring 6+ years in data engineering, strong Python and SQL.\nNice to have: dbt, Terraform, data modelling. Financial services experience is a plus."],
  ["Energy architect", "stretch", "Lead Data Platform Architect at Lowlands Energy Group (Rotterdam, hybrid)\nLead the target architecture of our Azure and Databricks platform and lead and grow a team of 5–7 data engineers. Define data governance and data quality standards. Infrastructure as code with Terraform; workloads on Kubernetes. Partner with stakeholders across trading and operations.\nRequirements:\n8+ years in data, 2+ years leading teams. Terraform, Kubernetes, Azure, Databricks.\nSnowflake and energy sector experience are a plus. Dutch (B2) preferred."],
  ["Lead Data & AI Engineer (real LinkedIn post)", "stretch|apply", "Lead Data & AI Engineer, Netherlands, hybrid. Design and deliver advanced data solutions and AI-assisted capabilities on modern cloud platforms.\nResponsibilities\n* Design and implement robust data architectures using cloud-native technologies\n* Build large-scale ETL/ELT workflows\n* Create data models optimized for AI/ML pipelines\n* Develop streaming and batch pipelines leveraging Azure Data Factory and Databricks\n* Operationalize ML solutions, integrating feature stores, model registries and inference endpoints\n* Integrate GenAI-assisted development methods into data workflows\n* Ensure data governance, lineage, cataloging and quality frameworks\n* Mentoring engineering teams\nRequirements\n* Minimum 8+ years in data engineering, with proven architecture and leadership experience\n* Advanced proficiency in SQL\n* Strong programming skills in Python\n* Expertise in PySpark\n* Hands-on experience with Databricks, including Delta Lake\n* Knowledge of Azure Data Factory\n* Familiarity with AI/ML pipeline development\n* Demonstrated exposure to Gen AI-assisted development workflows\n* CI/CD for data and ML pipelines such as GitHub Actions, Azure DevOps\nNice to have\n* Prompt Engineering and RAG workflows\n* Microsoft Foundry\n* dbt, MKDocs"],
  ["Dutch BI team lead (real LinkedIn post, Dutch)", "stretch", "About the job\nTeamleider Business Intelligence | Zuid-Holland | Den Haag\nBen jij een ervaren BI-professional die graag leidinggeeft, maar ook zelf inhoudelijk met Business Intelligence bezig blijft? In deze rol combineer je het aansturen van een klein team met een hands-on betrokkenheid bij de dagelijkse BI-praktijk. Je krijgt veel vrijheid om BI verder op te bouwen, verbeteringen door te voeren en zelf met oplossingen aan de slag te gaan. Je kunt hybride werken en krijgt de ruimte om echt impact te maken!\nVoor een groeiende organisatie in de energiesector zijn wij op zoek naar een Teamleider Business Intelligence. Je komt terecht in een informele, laagdrempelige organisatie waar de lijnen kort zijn en ideeën worden gewaardeerd. BI kent momenteel de nodige uitdagingen. Daarom zoeken we iemand die energie krijgt van het verder opbouwen en ontwikkelen van BI en graag zelf de handen uit de mouwen steekt.Het huidige BI-team bestaat uit twee medewerkers. Jij stuurt hen aan, maar bent juistook zelf hands on betrokken bij het ontwikkelen en verbeteren van datamodellen, rapportages en het BI-platform. Je schakelt met developers en externe specialisten, beoordeelt hun oplossingen en zorgt dat BI goed aansluit op de behoeften van de organisatie.Daarnaast krijg je de ruimte om het BI-landschap verder in te richten, de datakwaliteit te verbeteren en het team op termijn uit te bouwen. Ook zijn er mogelijkheden om moderne dataplatformen en AI verder toe te passen.\nWat ga je doen?\nLeidinggeven aan het BI-team van twee medewerkers en externe partners.\nZelf inhoudelijk betrokken blijven bij BI-vraagstukken en de verdere ontwikkeling van het BI-landschap.\nBI verder opbouwen en professionaliseren, inclusief de BI-architectuur en het datalandschap.\nPrioriteren van BI-vraagstukken en bewaken van de roadmap.\nDoorontwikkelen van het BI-platform, datamodellen en rapportages.\nBI-oplossingen, datamodellen en rapportages inhoudelijk beoordelen en optreden als sparringpartner voor developers en stakeholders.\nBewaken van datakwaliteit, data governance, veiligheid, architectuurprincipes en consistente werkwijzen.\nSturen op een effectieve samenwerking met externe leveranciers en duidelijke afspraken maken over kwaliteit en resultaat.\nStimuleren van innovatie binnen BI, data en AI.\n\nArbeidsvoorwaarden\nEen passend salaris op basis van kennis en ervaring.\n8% vakantiegeld.\nEen aantrekkelijke bonusregeling.\nHybride werken mogelijk.\nEen transparante pensioenregeling, waarbij 75% betaald word door de opdrachtgever\nReiskostenvergoeding van € 0,25 per kilometer of een volledige OV-vergoeding.\nVeel ruimte voor initiatief, verantwoordelijkheid en ontwikkeling.\n24 vakantie dagen en elk kwartaal een extra vrije dag als je dat kwartaal niet ziek bent geweest.\nKorting op verschillende sportschoolabonnementen en de zorgverzekering.\nPersoneelskorting op je energiecontract en gratis gebruik van de kantoorfietsen.\n\nBedrijfsbeschrijvingJe komt terecht bij een groeiende organisatie in de energiesector waar een informele werksfeer, korte lijnen en initiatief centraal staan. Ideeën worden gewaardeerd en je krijgt de ruimte om verbeteringen daadwerkelijk door te voeren.De organisatie is volop in ontwikkeling en data speelt daarin een steeds belangrijkere rol. Er liggen uitdagingen op het gebied van BI, data-architectuur, datakwaliteit en de verdere inrichting van het datalandschap. Je krijgt de kans om hier actief aan bij te dragen, samen met een klein team een solide BI-fundament neer te zetten en mee te bouwen aan de verdere ontwikkeling van datagedreven werken binnen de organisatie.\nFunctie-eisen\nMeerdere jaren ervaring binnen BI, Data & Analytics.\nErvaring in een leidinggevende of coördinerende rol.\nKennis van data-architectuur, datamodellering en data governance.\nErvaring met Power BI, SQL en moderne dataplatformen.\nKennis van moderne dataplatformen; ervaring met Microsoft Fabric is een duidelijke pré.\nInzicht in data-architectuur en data governance. Je kunt architectuurkeuzes overzien en bewaken.\nErvaring met het prioriteren van een backlog en werken volgens een agile werkwijze.\nSterke communicatieve vaardigheden en het vermogen om op verschillende niveaus te schakelen.\nHet vermogen om strategie te vertalen naar concrete, uitvoerbare resultaten.\nAffiniteit met en bij voorkeur ervaring met AI.\nHands-on mentaliteit: je geeft leiding, maar vindt het ook leuk om zelf inhoudelijk betrokken te blijven, BI-oplossingen te ontwikkelen en BI vanaf de basis verder op te bouwen.\n\nHeb je vragen over deze rol? Neem dan gerust contact op met the recruiter. Ik vertel je graag meer over de organisatie, de BI-uitdagingen die er liggen en de mogelijkheden om jezelf verder te ontwikkelen en Business Intelligence binnen deze groeiende organisatie naar een hoger niveau te brengen."],
  ["Unity dev", "skip", "Unity Game Developer at Pixel Harbor Studios (Utrecht)\nBuild gameplay systems in Unity and C#, work on rendering, shaders and performance, and implement multiplayer networking for our mobile games.\nYou have 3+ years of professional Unity development, at least one shipped title, and strong 3D math and physics. HLSL is a plus."],
];

// ---------- run ----------
interface Row {
  id: string; source: string; url: string; expect?: string; ok?: boolean; error?: string; ms: number; usd: number;
  title: string; company: string; family: string; score: number; verdict: string; confidence: string; caps: string[];
  reqs: { term: string; imp: string; status: string; why: string }[];
  tailored?: { title: string; summary: string; summarySource: string; summaryRejected?: string; ats: string; shortlist?: string; impression?: string; concerns?: string[];
    lines: { orig: string; text: string; source: string; rejected?: string; flagged?: string }[]; checks: [boolean, string][] };
  letter?: { source: string; words: number; text: string; checks: [boolean, string][]; rejected?: string[] };
}

async function runOne(cv: CvData, j: TJob): Promise<Row> {
  const t0 = Date.now();
  const row: Row = { id: j.id, source: j.source, url: j.url, expect: j.expect, ms: 0, usd: 0, title: "", company: "", family: "", score: 0, verdict: "", confidence: "", caps: [], reqs: [] };
  try {
    const a = await analyse(cv, j.text, { ai: AI });
    row.usd += a.usage.usd;
    Object.assign(row, { title: a.job.title, company: a.job.company, family: a.job.family, score: a.match.score, verdict: a.match.verdict, confidence: a.match.confidence, caps: a.match.caps,
      reqs: a.match.reqs.map((r) => ({ term: r.alias, imp: r.imp, status: r.status, why: r.why })) });
    if (j.expect) row.ok = j.expect.split("|").includes(a.match.verdict);
    if (a.match.verdict !== "skip") {
      const t = await tailor(cv, a.job, { ai: AI });
      row.usd += t.usage.usd;
      const c = t.tailored.critic as { shortlist?: string; first_impression?: string; concerns?: string[] } | null;
      row.tailored = { title: t.tailored.title, summary: t.tailored.summary, summarySource: t.tailored.summarySource, summaryRejected: t.tailored.summaryRejected,
        ats: `${t.tailored.ats.before}% → ${t.tailored.ats.after}%`, shortlist: c?.shortlist, impression: c?.first_impression, concerns: c?.concerns,
        lines: Object.values(t.tailored.lines), checks: t.tailored.checks };
      if (LETTERS) {
        const l = await letter(cv, a.job, t.selection, "cover", { ai: AI });
        row.usd += l.usage.usd;
        row.letter = { source: l.letter.source, words: l.letter.words, text: l.letter.paras.map((p) => p.text).join("\n\n"), checks: l.letter.checks, rejected: l.letter.rejected };
      }
    }
  } catch (e) { row.error = (e as Error).message; }
  row.ms = Date.now() - t0;
  return row;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function report(rows: Row[], meta: Record<string, string>) {
  const tail = rows.filter((r) => r.tailored);
  const lines = tail.flatMap((r) => r.tailored!.lines);
  const aiLines = lines.filter((l) => l.source === "ai").length, rej = lines.filter((l) => l.rejected).length, flg = lines.filter((l) => l.flagged).length;
  const reg = rows.filter((r) => r.expect);
  const cost = rows.reduce((t, r) => t + r.usd, 0);
  const dist = (k: string) => rows.filter((r) => r.verdict === k).length;
  const sl = (k: string) => tail.filter((r) => r.tailored!.shortlist === k).length;
  const letters = rows.filter((r) => r.letter);
  const col = (v: number) => (v >= 70 ? "#18a56b" : v >= 45 ? "#c98a00" : "#d6455a");
  const stat = (l: string, v: string) => `<div class="st"><b>${v}</b><span>${l}</span></div>`;
  const body = rows.map((r) => `<details class="job ${r.ok === false ? "fail" : ""}"><summary>
      <span class="sc" style="background:${col(r.score)}">${r.score}</span><span class="v">${esc(r.verdict)}${r.expect ? (r.ok ? " ✓" : ` ✗ (expected ${esc(r.expect)})`) : ""}</span>
      <span class="t">${esc(r.title)}${r.company ? ` · ${esc(r.company)}` : ""}</span><span class="s">${esc(r.source)} · ${(r.ms / 1000).toFixed(1)}s · $${r.usd.toFixed(3)}</span></summary>
    ${r.error ? `<p class="err">Error: ${esc(r.error)}</p>` : ""}
    ${r.url ? `<p><a href="${esc(r.url)}" target="_blank">Job posting ↗</a></p>` : ""}
    <p class="m">${esc(r.family)} · confidence ${esc(r.confidence)}${r.caps.length ? ` · caps: ${esc(r.caps.join(" | "))}` : ""}</p>
    <table>${r.reqs.map((q) => `<tr><td>${esc(q.term)}</td><td>${esc(q.imp)}</td><td class="${q.status}">${esc(q.status)}</td><td>${esc(q.why)}</td></tr>`).join("")}</table>
    ${r.tailored ? `<h4>Tailored CV · ATS ${esc(r.tailored.ats)} · recruiter: ${esc(r.tailored.shortlist || "–")}</h4>
      ${r.tailored.impression ? `<p><i>“${esc(r.tailored.impression)}”</i></p>` : ""}${r.tailored.concerns?.length ? `<p class="m">Concerns: ${esc(r.tailored.concerns.join(" · "))}</p>` : ""}
      <p><b>${esc(r.tailored.title)}</b></p><p>${esc(r.tailored.summary)} <span class="m">(${esc(r.tailored.summarySource)}${r.tailored.summaryRejected ? `, AI rejected: ${esc(r.tailored.summaryRejected)}` : ""})</span></p>
      <p class="m">${r.tailored.checks.map(([ok, l]) => `${ok ? "✓" : "◐"} ${esc(l)}`).join(" · ")}</p>
      <table class="lines">${r.tailored.lines.map((l) => `<tr><td>${esc(l.orig)}</td><td class="${l.source}">${l.source === "ai" ? esc(l.text) : "—"}</td><td>${l.rejected ? `rejected: ${esc(l.rejected)}` : l.flagged ? `flagged: ${esc(l.flagged)}` : ""}</td></tr>`).join("")}</table>` : ""}
    ${r.letter ? `<h4>Cover letter · ${r.letter.words} words · ${esc(r.letter.source)}</h4><p class="m">${r.letter.checks.map(([ok, l]) => `${ok ? "✓" : "◐"} ${esc(l)}`).join(" · ")}${r.letter.rejected?.length ? ` · checker notes: ${esc(r.letter.rejected.join("; "))}` : ""}</p><pre>${esc(r.letter.text)}</pre>` : ""}
  </details>`).join("");
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CV Engine test report</title>
<style>body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;max-width:1100px;margin:0 auto;padding:24px;color:#1b2233;background:#f6f7fb}h1{margin:0 0 4px}.m{color:#667;font-size:12.5px}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:18px 0}.st{background:#fff;border-radius:12px;padding:12px 14px;box-shadow:0 1px 3px #0001}.st b{font-size:22px;display:block}.st span{font-size:12px;color:#667}
.job{background:#fff;border-radius:12px;margin:8px 0;padding:10px 14px;box-shadow:0 1px 3px #0001}.job.fail{outline:2px solid #d6455a}summary{cursor:pointer;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.sc{color:#fff;border-radius:8px;padding:2px 8px;font-weight:700}.v{font-weight:600;width:170px}.t{flex:1;font-weight:600}.s{font-size:12px;color:#667}
table{width:100%;border-collapse:collapse;margin:8px 0;font-size:12.5px}td{border-top:1px solid #eef;padding:4px 6px;vertical-align:top}.strong{color:#18a56b}.missing{color:#d6455a}.related,.listed{color:#5468d4}
.lines td{width:45%}.lines td.ai{color:#5b3fd0}pre{white-space:pre-wrap;background:#f6f7fb;padding:12px;border-radius:8px;font:13px/1.55 Georgia,serif}.err{color:#d6455a}</style>
<h1>CV Engine · test report</h1><div class="m">${Object.entries(meta).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(" · ")}</div>
<div class="stats">${stat("jobs tested", String(rows.length))}${stat("regression verdicts as expected", `${reg.filter((r) => r.ok).length}/${reg.length}`)}
${stat("apply / stretch / skip", `${dist("apply")} / ${dist("stretch")} / ${dist("skip")}`)}${stat("tailored CVs", String(tail.length))}
${stat("lines reworded by AI", `${aiLines}/${lines.length}`)}${stat("AI lines blocked by honesty guard", String(rej))}${stat("lines flagged by recruiter check", String(flg))}
${stat("recruiter: yes / maybe / no", `${sl("yes")} / ${sl("maybe")} / ${sl("no")}`)}${stat("letters written by AI", `${letters.filter((r) => r.letter!.source === "ai").length}/${letters.length}`)}
${stat("errors", String(rows.filter((r) => r.error).length))}${stat("total OpenAI cost", `$${cost.toFixed(2)}`)}${stat("avg time per job", `${(rows.reduce((t, r) => t + r.ms, 0) / Math.max(1, rows.length) / 1000).toFixed(1)}s`)}</div>
${body}`;
}

(async () => {
  const { cv, from } = await publishedCv();
  console.log(`CV: ${from}\nAI: ${AI ? "on" : "off"} · letters: ${LETTERS ? "on" : "off"}\nFetching live jobs…`);
  const live = (await liveJobs()).slice(0, LIMIT);
  const pasted = pastedJobs();
  const jobs: TJob[] = [
    ...REGRESSION.map(([n, e, t], i) => ({ id: `reg-${i}`, source: `Regression · ${n}`, url: "", text: t, expect: e })),
    ...pasted, ...live,
  ];
  console.log(`Jobs: ${REGRESSION.length} regression + ${pasted.length} pasted + ${live.length} live = ${jobs.length}\n`);
  const rows: Row[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AI ? 3 : 6 }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const r = await runOne(cv, j);
      rows.push(r);
      console.log(`${String(rows.length).padStart(3)}/${jobs.length} ${String(r.score).padStart(3)} ${r.verdict.padEnd(7)} ${r.ok === false ? "✗ " : ""}${(r.title || j.id).slice(0, 50)}${r.error ? "  ERROR " + r.error : ""}`);
    }
  }));
  const order = new Map(jobs.map((j, i) => [j.id, i]));
  rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  mkdirSync(OUT, { recursive: true });
  const meta = { date: new Date().toISOString().slice(0, 16).replace("T", " "), cv: from, ai: AI ? "on" : "off", letters: LETTERS ? "on" : "off" };
  writeFileSync(path.join(OUT, "engine-test-report.json"), JSON.stringify({ meta, rows }, null, 1));
  writeFileSync(path.join(OUT, "engine-test-report.html"), report(rows, meta));
  const cost = rows.reduce((t, r) => t + r.usd, 0);
  console.log(`\nDone. ${rows.length} jobs · $${cost.toFixed(2)} · report: Claude outputs/engine-test-report.html`);
})();
