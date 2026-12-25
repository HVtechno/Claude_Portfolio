# CV Studio → AI agent: the full checklist

Every feature from the final preview (`agent-final-preview.html`), in build order.
`[x]` built and tested · `[ ]` still to build · each phase ships on its own, so production keeps working.

## Phase 0 · Safety
- [x] `old-features/` holds an exact copy of all CV Studio files (UI, engine, routes), with restore steps
- [x] `old-features` is excluded from the build (tsconfig.json)
- [x] Old UI file `components/cv/engine/CvStudio.tsx` stays untouched → 1-line rollback in `app/cv/studio/page.tsx`
- [x] No new npm packages, no database migrations (new fields live inside the existing JSON rows)

## Phase 1 · Agent UI on the current engine (built 25 Dec 2026 · waiting for your iPhone review)
### Shell
- [x] Three tabs: ☀️ Today · 💼 Jobs · 🧠 Me (bottom glass bar on iPhone, sidebar on laptop)
- [x] Ask bar on every main screen: "Ask me, or paste a job…" + 📷
- [x] iPhone glass look: moving colour background, frosted cards, agent orb, large titles
- [x] Laptop/web layout: sidebar, centred column, two-column job screens, dialogs instead of sheets
- [x] Opens instantly from the phone cache, refreshes when you come back to the app
- [x] Badge on the app icon cleared when Today opens

### Today
- [x] Agent summary: jobs checked, how many fit, next search (or paused/off)
- [x] ⚡ Best chance card: score, 👥 applicants, posted time, one button "Review & send"
- [x] "Also for you": up to 4 more (70+), carry-over from earlier days tagged "from Mon"
- [x] "In progress": recent applications (Continue / Delete)
- [x] Quiet morning: "Nothing new today" + next search time

### Jobs
- [x] Time chips: Today · 7 days · ★ Saved · Sent
- [x] Place chips: All + every country/city you search, ＋ jumps to Places
- [x] Score chips: All · 80+ · 70–79 · Below 70 · Not scored (with Score all) · 👥 Under 25 applicants
- [x] One sentence from the agent describing the list
- [x] Job cards: score ring, 👥 applicants, via, posted, ☆ save, Not interested, 🚫 hide company

### Job screen (from a card, a notification or a paste)
- [x] Closed-job check for jobs older than 2 days
- [x] Your fit: score, verdict in plain words, blockers, requirements, how the score was calculated
- [x] Close the gaps: questions with tap answers, re-score, review new lines, remembered answers
- [x] Tailored CV: photo, recruiter's view, ATS before → after, why each line, left out + add back, edit lines
- [x] Cover letter / motivation letter: write, rewrite, Dutch, edit paragraphs, on/off on the link
- [x] ✉️ Ready-to-send pack: message to the job poster by name (when Serpent gives it), private link,
      letter switches, Copy & open LinkedIn / Share, status, expiry, link on/off, publish to /cv
- [x] Quick score for postings without a description (paste full text / screenshots)

### Ask bar → compose
- [x] Paste a job (📋), type, 📷 in-app camera (up to 15, never saved to Photos), 🖼 screenshots
- [x] Read images (gpt-4o-mini, "read again carefully" with gpt-4o), Dutch postings
- [x] ✨ Check my fit

### Me
- [x] Agent card → Memory
- [x] Roles I search: list, ✕ remove, ＋ add
- [x] Places: countries **and cities** (e.g. Chennai), main/optional, ✕ remove, ＋ add
- [x] Daily search: on/off (off = nothing runs, no cost), look-back 24 hours / 7 days / last hour,
      pause 1 week / 2 weeks / 1 month, Search now, hidden companies
- [x] Notifications screen: this device on/off/Test, morning summary, top picks, daytime 90+, badge, morning time
- [x] API usage screen: Serpent and OpenAI spend this month, calls, limits
- [x] My CV: phone editor + CV Edit link, publish
- [x] My applications: all, Continue, Delete, views
- [x] Insights: costly gaps, strengths, new terms, best matches, clear
- [x] Companies the engine found (watch / hide)
- [x] Memory screen: career graph skills with proof, remembered answers (forget), learned words (remove)
- [x] Search sources (LinkedIn, company sites, company feeds) and score thresholds

### Engine (this release)
- [x] Look-back setting used by the search: last hour / 24 hours / 7 days
- [x] Cities as places (searched by name on LinkedIn, matched by name)
- [x] Applicant count saved on each LinkedIn job (from Serpent job details, read tolerantly)
- [x] Job poster (name, title, profile link) saved when Serpent returns it
- [x] Notifications in the agent's voice: plain, no emojis, applicants when known; same schedule
- [x] Test notification in the agent's voice

### Checks before you deploy
- [x] `next build` passes · engine test (17 jobs) passes
- [x] Mock-Serpent end-to-end: search, applicants/poster saved, look-back respected, cities searched
- [x] Every screen clicked through at iPhone size and laptop size, no errors
- [x] Only CV Studio files changed (git status)

## Phase 2 · The memory engine (next)
- [ ] "Where I learn from": CV + h2ganesh.com projects + any link (GitHub API, public pages), re-read weekly
- [ ] Facts with proof (source, date, confidence) · guesses marked until confirmed
- [ ] Career map: employer → role → project → skills → results
- [ ] Skill strength from proof (years, recency, depth, projects); project skills kept apart (honesty rule)
- [ ] Meaning search with embeddings in Supabase (pgvector) for matching
- [ ] ESCO skills/job-title map → related roles so none are missed
- [ ] "Anything new?" one line or voice → updates role, seniority, skills, searches
- [ ] One quick question a day, always skippable
- [ ] Memory check: test questions + the 17 jobs, scored on every change
- [ ] Memory screen: 94%-style "how well I know you" from real coverage, learned-on-my-own feed

## Phase 3 · The agent loop (after)
- [ ] Agent picks searches itself from the memory (keep / try / drop), within your limits
- [ ] Learns from taps: tailored, saved, skipped, hidden → plain-sentence "What I've learned" with ✕
- [ ] Outcomes: interview / rejected / recruiter opened link → ranks by chance of an interview
- [ ] Drafts ready before you wake: CV + letters + message for the top 80+ jobs, max N a day (budget-capped)
- [ ] Ask-bar commands: "Chennai, last 7 days", "also search X", "only under 25 applicants", career updates
- [ ] Nightly clean-up: merge duplicates, fade old preferences, resolve contradictions
- [ ] Notifications: early chance (< 25 applicants), "I learned something", recruiter opened your CV
- [ ] Usage: daily chart, AI drafts per day limit

## Before a public launch (decide first)
- [ ] Job source you're allowed to use commercially (company ATS feeds, licensed APIs, user-pasted jobs)
- [ ] Accounts, per-user data with row-level security, sign-up
- [ ] Ownership check for links (GitHub sign-in or a code on the site)
- [ ] GDPR: see, export, delete everything
- [ ] Price per user that covers Serpent + OpenAI
