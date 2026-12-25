// -----------------------------------------------------------------------------
// CV Engine · AI layer (OpenAI). Only 3 jobs: READ the job, WRITE selected facts
// in the job's words, CRITIQUE as a recruiter. (+ the letter writer.)
// Every output is JSON and is checked by code afterwards (guard.ts).
// -----------------------------------------------------------------------------

export const MODELS = {
  fast: () => process.env.OPENAI_ENGINE_FAST || "gpt-4o-mini",
  writer: () => process.env.OPENAI_ENGINE_WRITER || "gpt-4o",
};
export const aiEnabled = () => !!process.env.OPENAI_API_KEY && process.env.CV_ENGINE_AI !== "off";

export interface Usage { calls: number; inTok: number; outTok: number; usd: number }
export const newUsage = (): Usage => ({ calls: 0, inTok: 0, outTok: 0, usd: 0 });
// $ per 1M tokens (input, output) — update if OpenAI prices change
const PRICE: Record<string, [number, number]> = { "gpt-4o-mini": [0.15, 0.6], "gpt-4o": [2.5, 10] };

type Json = Record<string, unknown>;
export async function callJson(model: string, system: string, user: string, maxTokens: number, usage?: Usage, temperature = 0.2): Promise<Json> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("no_key");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, temperature, max_tokens: maxTokens, response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`openai_${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  if (usage) {
    const u = data?.usage || {};
    usage.calls++; usage.inTok += u.prompt_tokens || 0; usage.outTok += u.completion_tokens || 0;
    const p = PRICE[model] || PRICE["gpt-4o"];
    usage.usd += ((u.prompt_tokens || 0) * p[0] + (u.completion_tokens || 0) * p[1]) / 1e6;
  }
  try { return JSON.parse(data?.choices?.[0]?.message?.content ?? ""); } catch { throw new Error("bad_json"); }
}

// ------------------------------- prompts -------------------------------------

export const JOB_READER = `You extract the structured facts of a job posting. You read; you do not judge or embellish.
The text may be a formal job description, a recruiter's informal message, or written in Dutch — handle all.

Return ONLY JSON:
{
  "title": "the job title as the employer writes it (English if the posting is English, otherwise as written)",
  "company": "hiring company if stated (not the recruitment agency), else empty",
  "location": "city or 'Remote', else empty",
  "seniority": "junior | mid | senior | lead",
  "years_required": number or null,
  "language_requirements": [ { "language": "Dutch", "level": "required | preferred" } ]   (only when the text explicitly asks for the language; a posting that is merely written in Dutch does not count),
  "domain": ["industry words, e.g. payments, banking, energy, retail, games"],
  "posting_language": "en | nl",
  "requirements": [ { "term": "Data modelling", "original": "datamodellering", "importance": "must | nice", "quote": "short quote from the posting" } ]
}
Rules for requirements:
- Every skill, tool, technology, method, certification, diploma or responsibility the candidate must bring. Include non-technical ones (e.g. "PABO diploma", "stakeholder management").
- term: 1-4 words, ALWAYS in English, using the usual English name of the skill, even when the posting is Dutch ("datamodellering" -> "Data modelling", "leidinggeven" -> "Team leadership", "data-architectuur" -> "Data architecture"). Product names stay as they are. Split lists ("Spark and Airflow" -> two items).
- original: the same item in the posting's own words, 1-4 words copied exactly from the text (equal to term for an English posting).
- Leave out personality traits and generic soft skills that cannot be shown on a CV (communication skills, hands-on mentality, strategic thinking, flexibility, enthusiasm, eagerness to learn). Keep concrete ones such as stakeholder management, team leadership, mentoring, agile.
- Ignore benefits, salary, company description and contact details.
- importance "nice" only when the posting marks it as a plus / nice-to-have / preferred / bonus.
- 6-25 items, most important first. Never invent a requirement that is not in the text.`;

export const WRITER = `You are an expert CV writer. You rewrite SELECTED lines of a candidate's real CV so a recruiter for this job instantly sees the fit.

HARD RULES (a program checks every line; a line that breaks one is thrown away):
1. Use ONLY the facts in that line. Never add a tool, number, employer, team size, outcome or claim that is not in the original line.
2. Keep every number exactly as written (30%, 10+, 2). Never add numbers.
3. Reframe each line around the job: if one of the job's "responsibilities" describes the same kind of work, write the line the way that responsibility is phrased. Use the job's exact words from "use_terms" for that line (they are proven by this line), so an ATS finds them. Same work, the job's vocabulary.
4. Start with a strong past-tense verb; outcome or scope first when the line has one. No filler ("various", "robust", "seamless").
5. Each line at most 40% longer than the original. Shorter is welcome.
6. Never mention the hiring company or its location.
7. Never add a duty the original line doesn't describe. Rewording is allowed; inventing work is not.

SUMMARY (the candidate's objective): 3-5 sentences, written for THIS job. Open with the job's own title wording if it fits the candidate's career, then years and the proven tools and capabilities this job asks for, in the job's words ("proven_for_this_job"), then domain, leadership and certification from "summary_facts". Never mention a skill from "never_mention".

Return ONLY JSON: { "summary": "...", "lines": [ { "id": "0.2", "text": "..." } ] }`;

export const CRITIC = `You are a senior recruiter screening a tailored CV against a job. Be strict and honest.
Return ONLY JSON:
{
  "shortlist": "yes | maybe | no",
  "first_impression": "one sentence: what a recruiter sees in 6 seconds",
  "strengths": ["max 3"],
  "concerns": ["max 3, e.g. missing must-haves, seniority, unclear impact"],
  "inflated": [ { "id": "line id", "reason": "why it sounds exaggerated, vague or keyword-stuffed" } ]
}
Flag a line as inflated ONLY if it reads exaggerated, vague or keyword-stuffed. Most lines should not be flagged.`;

export const LETTER = `You write a {TYPE} for a job application, in {LANG}, as the candidate (first person).
Use ONLY the facts provided. Never invent experience, numbers, tools, employers or company details.
{LENGTH}
Structure (one entry per paragraph, in this order): {STRUCTURE}
Style: specific, warm, confident, plain language. No clichés ("passionate", "team player", "results-driven", "dynamic", "perfect fit", "hard-working").
Mention a skill from "gaps" ONLY in the "gap" paragraph, honestly as something new to the candidate.
Use "company_context" only for facts that are literally stated there; if it is empty, talk about the role, not the company.
Return ONLY JSON: { "paragraphs": [ { "key": "greeting|hook|proof|fit|gap|why_company|why_role|bring|growth|close", "text": "..." } ] }
The "close" paragraph ends with the sign-off and the candidate's full name on separate lines.`;

export const JUDGE = `You check whether a candidate's CV already proves some job requirements.
For each requirement, pick the ONE CV line that best proves it and copy an exact quote from that line (a continuous piece of 6-25 words, copied character for character).
If no line genuinely proves it, return an empty quote. Do not stretch: a weak or vague link means empty.
Return ONLY JSON: { "results": [ { "term": "...", "line_id": "2.1", "quote": "exact words from that line" } ] }`;

export const LEARN = `You maintain a skills dictionary for a CV-matching engine. For each new term from job postings, propose where it belongs.
- If it is another name for an existing skill, set "maps_to" to that skill's id (from the list given).
- Otherwise it is a new skill: give a clean "label", a "category" from [lang, data, cloud, devops, bi, web, store, ai, soft, domain, other], and up to 3 "related" ids from the list.
Return ONLY JSON: { "terms": [ { "term": "...", "label": "...", "maps_to": "id or empty", "category": "...", "related": ["id"] } ] }`;

export const DRAFT = `You turn a candidate's own rough notes into CV bullet lines. One line per item.
HARD RULES (a program checks every line):
- Use ONLY facts in the notes. Never add tools, numbers, team sizes, outcomes or employers that are not in the notes.
- Keep any number exactly as written. Never add numbers.
- Start with a strong past-tense verb. 10-28 words. No filler, no clichés.
- If "level" is "a little", word it modestly and truthfully (e.g. "Used …", "Set up a basic …"), never as expertise.
Return ONLY JSON: { "lines": [ { "key": "...", "line": "..." } ] }`;

// ------------------------------- vision (screenshots / camera) ----------------
/** same as callJson, but the user turn carries images (data URLs). Used only to read job text from pictures. */
export async function callVision(model: string, system: string, note: string, images: string[], maxTokens: number, usage?: Usage): Promise<Json> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("no_key");
  const content = [{ type: "text", text: note }, ...images.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } }))];
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, temperature: 0, max_tokens: maxTokens, response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content }] }),
  });
  if (!res.ok) throw new Error(`openai_${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  if (usage) {
    const u = data?.usage || {};
    usage.calls++; usage.inTok += u.prompt_tokens || 0; usage.outTok += u.completion_tokens || 0;
    const p = PRICE[model] || PRICE["gpt-4o"];
    usage.usd += ((u.prompt_tokens || 0) * p[0] + (u.completion_tokens || 0) * p[1]) / 1e6;
  }
  try { return JSON.parse(data?.choices?.[0]?.message?.content ?? ""); } catch { throw new Error("bad_json"); }
}

export const READ_IMAGES = `You copy the text of ONE job posting from screenshots or photos, in order. You are a careful transcriber, not a writer.
- The images are consecutive parts of the same page, in the order given. Consecutive images often overlap: write overlapping text only once.
- Copy the posting's words exactly. Do not translate (Dutch stays Dutch), summarise, correct or add anything.
- Keep headings and bullet points (start bullets with "- "). Keep line breaks between sections.
- Leave out the app's own interface: buttons (Apply, Easy Apply, Save, Share, Follow, Message), menus, tabs, status bar, clock, battery, notifications, "Promoted", "People also viewed", "Similar jobs", "Meet the hiring team", reactions, ads, job-seeker insights and premium banners.
- Keep the job title, company, location and work type if shown at the top.
- If part of an image is unreadable, skip it and mention it in "unreadable".
Return ONLY JSON: { "text": "the full posting", "title": "job title or empty", "company": "company or empty", "unreadable": ["image 2: bottom cut off"] }`;
