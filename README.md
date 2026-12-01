# ARISE // CGL SYSTEM v3 — GitHub Pages + Supabase Deployment Pack

## Files Included
- `index.html` — Complete self-contained SSC CGL web app (paste your Supabase URL & anon key into `DEFAULT_SUPABASE_URL` / `DEFAULT_SUPABASE_ANON_KEY`, then upload to GitHub Pages).
- `supabase_setup.sql` — Run once in Supabase SQL Editor to create per-user `hunter_saves` and owner-only read-only `public.questions`.
- `supabase_seed_questions.sql` — Run once in Supabase SQL Editor to immediately load 52 high-yield categorized SSC CGL questions across all 5 subjects.
- `supabase_questions_template.csv` — CSV template to bulk-upload thousands of your own questions anytime via **Supabase -> Table Editor -> questions -> Import data from CSV** (no editing `index.html` required!).
