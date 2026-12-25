# CV Engine — tailored CVs, letters and private application links

An add-on to the private CV editor. Nothing existing was changed: every file below is new.

## Use it
- **Phone app:** `https://h2ganesh.com/cv/studio` — same password as `/cv/edit`.
  On iPhone: Safari → Share → *Add to Home Screen* to open it like an app.
- **Flow:** paste a job → *Check my fit* → *Generate tailored CV* → cover / motivation letter → *Share link*.
- **Recruiter link:** `/cv/a/<slug>` — tailored CV + the letters you switch on. Never indexed, never on `/cv`.
- **Portfolio link:** `/?for=<slug>` — on that visitor's browser the portfolio's CV and PDF show the tailored
  version. `/?for=none` clears it. If the application is switched off, they see the normal public CV.

## One-time setup
1. Supabase → SQL Editor → run `supabase/cv_engine.sql` (creates `cv_applications`, `cv_engine_jobs`), then `supabase/cv_engine_memory.sql` (creates `cv_engine_memory`, `cv_engine_terms`).
2. Render env vars (already there for the rest of the site): `OPENAI_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `CV_ADMIN_PASSWORD`.
   Optional: `OPENAI_ENGINE_FAST` (default `gpt-4o-mini`), `OPENAI_ENGINE_WRITER` (default `gpt-4o`),
   `CV_ENGINE_AI=off` to run the engine without AI.

## Test it on real jobs (your machine)
```
npx tsx scripts/engine-test.ts              # 15 regression jobs + up to 50 live jobs, with AI
npx tsx scripts/engine-test.ts --no-ai      # free, engine only
```
Add your own jobs (LinkedIn, recruiter messages) as `.txt` files in `Claude outputs/linkedin-jobs/`.
Report: `Claude outputs/engine-test-report.html`.

## How it works
| Step | Who | File |
|---|---|---|
| Skills dictionary (aliases, related skills, profession check) | code | `lib/cv/engine/dictionary.ts` |
| Career graph from the published CV (years, recency per skill) | code | `lib/cv/engine/graph.ts` |
| Read the job (structured requirements; unknown terms still count) | AI (gpt-4o-mini) + code | `lib/cv/engine/reader.ts` |
| Fit score + caps (wrong profession, Dutch required, missing must-haves) | code | `lib/cv/engine/match.ts` |
| Pick the lines (weighted set cover, 2 pages, ≥2 bullets per role) | code | `lib/cv/engine/match.ts` |
| Reword selected lines in the job's words | AI (gpt-4o) | `lib/cv/engine/writer.ts` |
| Honesty guard: no new tools / numbers / employers / clichés | code | `lib/cv/engine/writer.ts` |
| Recruiter critique: inflated lines go back to the original | AI (gpt-4o-mini) | `lib/cv/engine/writer.ts` |
| Cover + motivation letters (plan by code, written by AI, checked by code) | AI + code | `lib/cv/engine/letters.ts` |
| Prompts | — | `lib/cv/engine/ai.ts` |

## Close the gaps, memory and publishing
- After **Check my fit**, tap **Answer all**: every question on one page (❓ tools you might have, 📎 skills without proof, 🔍 lines the AI found in your CV, quote checked by code, 📚 new terms for the dictionary).
- **Re-optimize** writes new lines only from your words (no new numbers or skills, checked by code), you edit them, then **Apply**. Only this recruiter's tailored CV changes; your public /cv and CV draft are not touched.
- Answers are remembered (`cv_engine_memory`), so similar jobs don't ask again. Approved terms go to `cv_engine_terms`. See and forget them under **My skills → What the engine has learned**.
- **Publish this CV on my portfolio** (tailored CV and letter screens) is off by default. Turning it on asks first, then uses the editor's normal Publish: /cv and the CV draft become this tailored CV, and earlier versions stay in History. Letters are never published.

## English and Dutch postings
- Dutch postings are read in English: the AI reader names each requirement in English and also returns the posting's own words. When code confirms the words are in the posting and the English name is one known skill, the engine learns the Dutch word by itself (`cv_engine_terms`, marked auto). The next Dutch job is then read correctly even without AI.
- Only grammar is fixed in code: Dutch filler words and section headings (benefits, company blurb and contact are skipped). Personality traits (communication, hands-on mentality) are never counted as requirements.
- Dutch: an explicit ask ("vloeiend Nederlands", "fluent Dutch") caps at 40; "preferred" warns; a posting merely written in Dutch caps at 64 (stretch) with a note to ask the recruiter.
- Wrongly learned words: My skills → What the engine has learned → remove. Removed auto words are kept as "ignored" so they are not learned again.

## Daily job search (Today + notifications)
Every morning the Studio searches new jobs, scores each one against your career graph and shows the best in **Tailor → Today**, with an iPhone notification. Everything runs inside this app; Supabase only holds the alarm clock.

**Sources:** Serpent API (LinkedIn job search + full job details, and the Jobs API for company career sites) and free company careers feeds (Greenhouse, Lever, Ashby, Recruitee) for companies the engine finds by itself.
**Scoring:** every job with a description is scored by the free rules engine; only the best 15 are read by the AI (gpt-4o-mini). Jobs without a description get no score ("needs the full text").
**Budgets:** Serpent and OpenAI each have a monthly budget (default $3). When one is reached the search stops for the month.
**Off means off:** switching Job search mode off removes the schedule in Supabase, so nothing runs. A pause keeps only a one-off "resume" alarm.

### One-time setup
1. Supabase → SQL Editor → run `supabase/cv_engine_feed.sql` (tables + pg_cron/pg_net scheduler).
2. On your laptop, in the project folder: `node scripts/make-vapid-keys.mjs`. It prints three lines.
3. Render → your service → Environment, add:
   - `SERPENT_API_KEY` = your key from apiserpent.com/dashboard
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CV_FEED_SECRET` = the three printed lines
   - optional `CV_SITE_URL` = `https://h2ganesh.com` (the address the alarm calls; otherwise taken from your request)
4. Deploy. On the iPhone: delete the CV Studio home-screen icon, open h2ganesh.com/cv/studio in Safari → Share → Add to Home Screen, open it from the icon.
5. In the Studio: 🔔 → switch **Job search mode** on → **Notifications → Turn on** → **Test**. Optional: **Run a search now**.

New files: `lib/cv/engine/feed/*` · `app/api/cv/engine/feed` · `app/api/cv/engine/feed/run` · `app/api/cv/engine/push` · `app/cv/studio/sw.js` · `app/cv/studio/manifest.webmanifest` · `scripts/make-vapid-keys.mjs` · `supabase/cv_engine_feed.sql`.

## New files
`lib/cv/engine/*` · `app/api/cv/engine/*` · `app/api/cv/a/[slug]/pdf/route.ts` · `app/cv/studio/page.tsx` ·
`app/cv/a/[slug]/page.tsx` · `components/cv/engine/*` · `middleware.ts` · `supabase/cv_engine.sql` · `supabase/cv_engine_memory.sql` · `lib/cv/engine/gaps.ts` · `app/api/cv/engine/{gaps,gaps/draft,gaps/apply,memory}` ·
`scripts/engine-test.ts` · `CV_ENGINE.md`

To remove the feature completely, delete those files. Nothing else depends on them.
