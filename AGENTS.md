# CGL-Buddy Workspace Rules

## 1. Autonomous Supabase SQL Deployment (Mandatory)
- **Never ask the user to manually paste SQL into Supabase Dashboard → SQL Editor** unless the automated workflow itself fails or lacks credentials.
- Keep canonical schema definitions in `web/supabase/*.sql`.
- To apply any schema change, RPC, policy, or data migration to Supabase:
  1. Write idempotent, migration-safe SQL (do **not** rely on `create table if not exists` alone when evolving an existing table; check `information_schema.columns` and safely migrate/rename legacy tables with RLS enabled on backups).
  2. Copy the SQL file to `supabase_sync/<ordered_name>.sql` (or `.sql.gz`).
  3. Commit and push to `main`. `.github/workflows/supabase_auto_sync.yml` automatically executes pending files with `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1` and deletes processed files via a bot commit (`[skip ci]`).
  4. Wait for the `supabase_auto_sync.yml` GitHub Actions run to reach `completed / success`.
  5. Verify the live table, view, or RPC via Supabase REST/PostgREST (without leaving test rows in the database).
  6. Run `git pull --rebase origin main` before subsequent pushes so the bot cleanup commit does not cause a non-fast-forward reject.

## 2. Git Hygiene & Build / Deploy Verification
- Project app root is `web/` (`npm run build` runs `tsc -b && vite build`).
- **Never commit** `web/tsconfig.tsbuildinfo` or `web/scripts/__pycache__/`.
- After pushing frontend changes to `main`, verify `.github/workflows/deploy_pages.yml` reaches `completed / success` via the public GitHub Actions REST API:
  `https://api.github.com/repos/immortalchandan/CGL-Buddy/actions/runs?per_page=5`
  (do not assume `gh` CLI is authenticated).

## 3. Windows PowerShell 5.1 Caveats
- Avoid inline `python -c` commands containing `$` or nested quotes; write a `.py` script file and execute it instead.
- When calling Supabase RPC endpoints with `curl.exe` from PowerShell 5.1, pipe JSON via `--data-binary '@-'` instead of inline single-quoted strings.
