// -----------------------------------------------------------------------------
// CV Engine · skills dictionary
// Each skill: id, label, aliases (how jobs/CVs write it), category, related ids.
// "related" only earns partial credit for CAPABILITIES (CONCEPTS) or true
// equivalents (EQUIV) — never for a different named tool (CI/CD is not Terraform).
// Unknown terms found in jobs are queued (see store.ts) so this list can grow.
// -----------------------------------------------------------------------------

export type Cat =
  | "lang" | "data" | "cloud" | "devops" | "bi" | "web" | "store" | "ai" | "soft"
  | "domain" | "game" | "mobile" | "erp" | "other" | "lang-h" | "unknown";

export interface Skill {
  id: string;
  label: string;
  al: string[];
  cat: Cat;
  rel: string[];
  re: RegExp[];
}

type Row = [string, string, string[], Cat, string[]];

const ROWS: Row[] = [
  ["python", "Python", ["python"], "lang", ["pandas"]],
  ["pyspark", "PySpark", ["pyspark"], "data", ["spark", "databricks"]],
  ["spark", "Apache Spark", ["spark", "apache spark"], "data", ["pyspark", "databricks"]],
  ["sql", "SQL", ["sql", "t-sql", "stored procedures"], "lang", ["modelling", "azsql"]],
  ["javascript", "JavaScript", ["javascript"], "lang", ["typescript", "react"]],
  ["typescript", "TypeScript", ["typescript"], "lang", ["javascript"]],
  ["csharp", "C#", ["c#", ".net"], "lang", []],
  ["java", "Java", ["java"], "lang", ["scala"]],
  ["scala", "Scala", ["scala"], "lang", ["spark"]],
  ["azure", "Azure", ["azure", "microsoft azure"], "cloud", ["aws", "gcp"]],
  ["adf", "Azure Data Factory", ["azure data factory", "adf", "data factory"], "cloud", ["airflow", "etl"]],
  ["synapse", "Azure Synapse", ["azure synapse", "synapse"], "cloud", ["dwh", "snowflake"]],
  ["databricks", "Databricks", ["databricks"], "data", ["spark", "pyspark"]],
  ["delta", "Delta Lake", ["delta lake", "delta tables", "unity catalog"], "data", ["databricks", "dwh"]],
  ["azfunc", "Azure Functions", ["azure functions", "serverless"], "cloud", ["azure"]],
  ["adls", "Azure Data Lake", ["azure data lake", "adls", "data lake"], "cloud", ["dwh"]],
  ["fabric", "Microsoft Fabric", ["microsoft fabric"], "cloud", ["synapse"]],
  ["aws", "AWS", ["aws", "amazon web services"], "cloud", ["azure"]],
  ["gcp", "Google Cloud", ["google cloud", "gcp"], "cloud", ["azure"]],
  ["kafka", "Kafka", ["kafka", "apache kafka"], "data", ["streaming"]],
  ["streaming", "Streaming / event-driven", ["streaming", "real-time", "event-driven", "event streams", "event streaming"], "data", ["kafka"]],
  ["etl", "ETL / data pipelines", ["etl", "elt", "data pipelines", "pipelines", "ingestion"], "data", ["adf", "airflow"]],
  ["dataquality", "Data quality", ["data quality", "data-quality", "data validation"], "data", ["governance", "monitoring"]],
  ["governance", "Data governance", ["data governance", "governance", "lineage", "data catalog", "cataloging"], "data", ["dataquality"]],
  ["modelling", "Data modelling", ["data modelling", "data modeling", "dimensional model", "data models"], "data", ["sql", "dwh"]],
  ["dwh", "Data warehouse / lakehouse", ["data warehouse", "warehouse", "lakehouse", "data mesh"], "data", ["synapse", "databricks", "snowflake"]],
  ["airflow", "Airflow", ["airflow"], "data", ["adf"]],
  ["dbt", "dbt", ["dbt"], "data", ["sql", "modelling"]],
  ["snowflake", "Snowflake", ["snowflake"], "data", ["synapse", "dwh"]],
  ["terraform", "Terraform / IaC", ["terraform", "infrastructure as code", "iac", "bicep"], "devops", ["cicd"]],
  ["kubernetes", "Kubernetes", ["kubernetes", "k8s", "aks"], "devops", ["docker"]],
  ["docker", "Docker", ["docker", "containers"], "devops", ["kubernetes"]],
  ["cicd", "CI/CD", ["ci/cd", "cicd", "azure devops", "continuous integration", "deployments"], "devops", ["git"]],
  ["git", "Git / version control", ["git", "github", "gitlab", "version control"], "devops", ["cicd"]],
  ["ghactions", "GitHub Actions", ["github actions"], "devops", ["cicd"]],
  ["powerbi", "Power BI", ["power bi", "powerbi"], "bi", ["tableau"]],
  ["bi", "Business intelligence", ["business intelligence", "bi", "data & analytics", "data and analytics", "analytics"], "bi", ["powerbi", "reporting", "dwh"]],
  ["reporting", "Reporting / dashboards", ["reporting", "dashboards", "dashboard", "reports"], "bi", ["powerbi", "bi"]],
  ["tableau", "Tableau", ["tableau"], "bi", ["powerbi"]],
  ["dax", "DAX / Power Query", ["dax", "power query"], "bi", ["powerbi"]],
  ["ssis", "SSIS / SQL Server", ["ssis", "sql server"], "bi", ["sql", "adf"]],
  ["looker", "Looker", ["looker"], "bi", ["powerbi"]],
  ["react", "React", ["react", "react.js"], "web", ["javascript", "nextjs"]],
  ["nextjs", "Next.js", ["next.js"], "web", ["react"]],
  ["node", "Node.js", ["node.js", "nodejs"], "web", ["javascript"]],
  ["flask", "Flask", ["flask"], "web", ["fastapi", "python"]],
  ["fastapi", "FastAPI", ["fastapi"], "web", ["flask", "python"]],
  ["restapi", "REST APIs", ["rest api", "rest apis", "apis"], "web", ["flask", "fastapi", "node"]],
  ["css", "CSS / HTML", ["css", "html", "tailwind"], "web", ["react"]],
  ["fetest", "Frontend testing", ["jest", "storybook", "cypress", "playwright"], "web", []],
  ["llm", "GenAI / LLMs", ["openai", "llm", "llms", "gpt", "generative ai", "genai", "gen ai", "gen ai-assisted", "genai-assisted", "ai-assisted", "prompt engineering", "copilot"], "ai", ["rag"]],
  ["foundry", "Azure AI Foundry", ["microsoft foundry", "azure ai foundry", "ai foundry", "azure openai"], "ai", ["llm", "azure"]],
  ["rag", "RAG", ["rag", "retrieval-augmented"], "ai", ["llm"]],
  ["ai", "AI", ["ai", "artificial intelligence", "kunstmatige intelligentie"], "ai", ["llm", "ml"]],
  ["ml", "Machine learning", ["machine learning", "predictive models", "ml models", "ai/ml", "ml pipelines", "ml solutions"], "ai", ["pandas"]],
  ["pytorch", "PyTorch / TensorFlow", ["pytorch", "tensorflow", "keras"], "ai", ["ml"]],
  ["sklearn", "scikit-learn", ["scikit-learn", "sklearn"], "ai", ["ml", "pandas"]],
  ["mlops", "MLOps / MLflow", ["mlops", "mlflow", "feature store", "feature stores", "model registry", "model registries", "inference endpoints", "model serving"], "ai", ["ml", "cicd"]],
  ["postgres", "PostgreSQL", ["postgresql", "postgres"], "store", ["sql"]],
  ["mongodb", "MongoDB", ["mongodb"], "store", []],
  // concepts that jobs name, proven by the tools you used (see IMPLIED)
  ["relational", "Relational databases", ["relational database", "relational databases", "relational db", "relational data", "rdbms", "rdbmss"], "store", ["sql", "postgres", "oracle", "azsql", "ssis"]],
  ["migration", "Data migration", ["data migration", "data migrations", "database migration", "database migrations", "cloud migration", "cloud migrations", "platform migration", "migration", "migrations", "migrated", "migrating"], "data", ["etl", "adf"]],
  ["integration", "Data integration", ["data integration", "data integrations", "integrating data", "system integration", "systems integration"], "data", ["etl", "adf", "kafka", "ssis"]],
  ["clouddata", "Cloud data platforms", ["cloud data platform", "cloud data platforms", "cloud-based data platform", "cloud-based data platforms", "cloud-based data", "cloud platforms", "cloud platform", "cloud computing", "cloud-native"], "cloud", ["azure", "aws", "gcp", "adls", "synapse", "databricks", "fabric"]],
  ["bigdata", "Big data", ["big data", "large-scale data", "large datasets", "large data sets", "high-volume data"], "data", ["spark", "pyspark", "databricks", "kafka"]],
  ["dataproc", "Data processing", ["data processing", "batch processing", "data transformation", "data transformations", "transform data"], "data", ["etl", "spark", "pyspark", "pandas"]],
  ["oracle", "Oracle", ["oracle"], "store", ["sql"]],
  ["azsql", "Azure SQL", ["azure sql"], "store", ["sql"]],
  ["pandas", "Pandas / NumPy", ["pandas", "numpy"], "lang", ["python", "ml"]],
  ["purview", "Microsoft Purview", ["purview"], "data", ["governance"]],
  ["datavault", "Data Vault", ["data vault"], "data", ["modelling"]],
  ["monitoring", "Monitoring / observability", ["monitoring", "observability", "alerting", "prometheus", "grafana"], "devops", ["dataquality"]],
  ["automation", "Automation", ["automation", "automated", "automate", "automating"], "other", []],
  ["leadership", "Team leadership", ["team lead", "led a team", "leading a team", "lead a team", "leadership", "people management", "manage a team", "lead and grow"], "soft", ["mentoring"]],
  ["mentoring", "Mentoring", ["mentor", "mentoring", "mentored", "coaching"], "soft", ["leadership"]],
  ["stakeholder", "Stakeholder management", ["stakeholder", "stakeholders", "product owners", "business requirements"], "soft", []],
  ["agile", "Agile / Scrum", ["agile", "scrum"], "soft", []],
  ["architecture", "Solution / data architecture", ["architecture", "architect", "solution design", "target architecture"], "soft", ["azure"]],
  ["security", "Security & compliance", ["security", "compliance"], "other", []],
  ["finance", "Financial services", ["financial services", "fintech", "payments", "payment", "banking", "bank", "trade", "trading", "fpml", "financial"], "domain", []],
  ["energy", "Energy sector", ["energy", "utilities"], "domain", []],
  ["games", "Games industry", ["game", "games", "gaming"], "domain", []],
  ["retail", "Retail / FMCG", ["retail", "e-commerce", "ecommerce", "fmcg"], "domain", []],
  ["unity", "Unity", ["unity"], "game", ["csharp"]],
  ["gamedev", "Gameplay / game engines", ["gameplay", "game engine", "shipped title", "shipped game"], "game", []],
  ["math3d", "3D math / physics", ["3d math", "physics", "rendering"], "game", []],
  ["shaders", "Shaders (HLSL/GLSL)", ["shader", "shaders", "hlsl", "glsl"], "game", []],
  ["netcode", "Multiplayer networking", ["multiplayer", "netcode"], "game", []],
  ["ios", "iOS / Swift", ["swift", "ios"], "mobile", []],
  ["sap", "SAP", ["sap", "s/4hana"], "erp", []],
  ["dutch", "Dutch language", ["dutch", "nederlands"], "lang-h", []],
];

export const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
export const wordRe = (a: string) =>
  new RegExp("(^|[^a-z0-9+#])" + escRe(a.toLowerCase()) + "(?=$|[^a-z0-9+#])", "i");

export const SK: Record<string, Skill> = {};
for (const [id, label, al, cat, rel] of ROWS) SK[id] = { id, label, al, cat, rel, re: al.map(wordRe) };

/** capabilities: may earn "related" credit through a neighbouring proven skill */
export const CONCEPTS = new Set([
  "streaming", "etl", "dataquality", "governance", "modelling", "dwh", "monitoring", "leadership",
  "mentoring", "stakeholder", "architecture", "restapi", "ml", "automation", "git", "cicd", "security", "agile", "migration",
]);
/** a concept the job names is PROVEN by real work with one of these tools (SQL work proves "relational databases") */
export const IMPLIED: Record<string, string[]> = {
  relational: ["sql", "postgres", "oracle", "azsql", "ssis"],
  integration: ["etl", "adf", "kafka", "ssis"],
  clouddata: ["azure", "aws", "gcp", "adls", "synapse", "databricks", "fabric"],
  bigdata: ["spark", "pyspark", "databricks", "kafka"],
  dataproc: ["etl", "spark", "pyspark", "pandas"],
};
/** true equivalents between named tools */
export const EQUIV = new Set([
  "spark|pyspark", "pyspark|spark", "spark|databricks", "typescript|javascript", "fastapi|flask", "flask|fastapi",
]);
/** too generic to headline a title or summary on their own */
export const GENERIC = ["etl", "automation", "sql", "python", "azure"];

/** which kind of job is this */
export const FAMILY: Record<string, string[]> = {
  "Data engineering": ["etl", "pyspark", "spark", "databricks", "adf", "kafka", "dwh", "dataquality", "airflow", "dbt", "synapse", "snowflake", "modelling", "streaming", "adls"],
  "Game development": ["unity", "gamedev", "math3d", "shaders", "netcode", "games"],
  "Frontend / web": ["react", "nextjs", "javascript", "typescript", "node", "css", "fetest"],
  "Mobile apps": ["ios"],
  "Data science / ML": ["ml", "pandas", "llm", "rag"],
  "ML engineering": ["pytorch", "sklearn", "mlops", "ml"],
  "Platform / DevOps": ["kubernetes", "terraform", "docker", "cicd", "monitoring", "ghactions"],
  "Business intelligence": ["powerbi", "tableau", "dax", "ssis", "looker", "bi", "reporting"],
  "ERP / SAP": ["sap"],
};
/** families Hari's career supports, strongest first */
export const MY_FAMILIES = ["Data engineering", "Business intelligence", "Platform / DevOps", "Data science / ML", "ML engineering", "Frontend / web"];
/** job titles his career can honestly target; anything else is a different profession */
export const TITLE_OK = /\b(engineer|engineering|developer|architect|programmer|analyst|devops|bi|data|platform|cloud|etl|ml|intelligence|analytics|ontwikkelaar|analist|architectuur)\b/i;

/** employers whose sector isn't written in the bullets (facts, not guesses) */
export const ORG_DOMAINS: [RegExp, string][] = [
  [/\b(ing|rabobank|abn amro|adyen|bunq|knab|triodos|de volksbank|asn|nn group|aegon|mollie|klarna)\b/i, "finance"],
  [/\b(anheuser-busch|ab inbev|heineken|unilever|ahold|albert heijn|jumbo)\b/i, "retail"],
  [/\b(shell|eneco|vattenfall|essent|tennet|alliander)\b/i, "energy"],
];

export function tag(text: string): Set<string> {
  const out = new Set<string>();
  for (const id in SK) if (SK[id].cat !== "unknown" && SK[id].re.some((r) => r.test(text))) out.add(id);
  return out;
}
export function hitAlias(text: string, id: string): string | undefined {
  const sk = SK[id];
  if (!sk) return undefined;
  const i = sk.re.findIndex((r) => r.test(text));
  if (i < 0) return undefined;
  return TRANSLATED.has(`${id}|${sk.al[i]}`) ? sk.label : sk.al[i];
}
/** a term the dictionary doesn't know (from a job): provisional, for labels + regex only */
export function provisional(term: string): Skill {
  const id = "?" + term.toLowerCase();
  if (!SK[id]) SK[id] = { id, label: term, al: [term.toLowerCase()], cat: "unknown", rel: [], re: [wordRe(term)] };
  return SK[id];
}
export const label = (id: string) => SK[id]?.label ?? id.replace(/^\?/, "");

/** a term the engine learned from your jobs (approved by you in "Close the gaps") */
export interface LearnedTerm { term: string; label: string; mapsTo?: string; cat: Cat; related: string[]; status: "approved" | "ignored"; seen: number; at: string;
  /** learned by the engine itself (an AI translation that code verified), not by your answer */ auto?: boolean; lang?: "en" | "nl" }
/** id|alias pairs that are translations: matched in a job, but shown/written under the English label */
const TRANSLATED = new Set<string>();
export const CATS: Cat[] = ["lang", "data", "cloud", "devops", "bi", "web", "store", "ai", "soft", "domain", "other"];
const learnedId = (t: string) => "l:" + t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** register approved terms so tag() recognises them in every job */
export function applyLearned(terms: LearnedTerm[]) {
  for (const t of terms) {
    if (t.status !== "approved" || !t.term) continue;
    const alias = t.term.toLowerCase().trim();
    if (t.mapsTo && SK[t.mapsTo] && SK[t.mapsTo].cat !== "unknown") {
      if (!SK[t.mapsTo].al.includes(alias)) { SK[t.mapsTo].al.push(alias); SK[t.mapsTo].re.push(wordRe(alias)); }
      if (t.lang === "nl") TRANSLATED.add(`${t.mapsTo}|${alias}`);
      continue;
    }
    const id = learnedId(t.term);
    if (!SK[id]) SK[id] = { id, label: t.label || t.term, al: [alias], cat: CATS.includes(t.cat) ? t.cat : "other", rel: (t.related || []).filter((r) => SK[r]), re: [wordRe(alias)] };
  }
}
