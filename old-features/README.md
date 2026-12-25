# old-features — backup of CV Studio before the agent redesign (25 Dec 2026)

An exact copy of every CV Studio file as it was in production before the agent UI.
Nothing in here is used or built (tsconfig.json excludes this folder).

## Roll back in 10 seconds (UI only)
In `app/cv/studio/page.tsx` change:
    import AgentStudio from "@/components/cv/agent/AgentStudio";   ->  import CvStudio from "@/components/cv/engine/CvStudio";
and render `<CvStudio />` instead of `<AgentStudio />`. The old UI file was never changed.

## Full roll back (UI + engine)
Copy every file in this folder back to the same path in the project, e.g.
    old-features/lib/cv/engine/feed/run.ts  ->  lib/cv/engine/feed/run.ts
Your data in Supabase is unaffected either way: the agent only adds fields.

## Delete
Once the agent UI is approved on your iPhone, delete this whole folder and the
"old-features" entry in tsconfig.json → "exclude".
