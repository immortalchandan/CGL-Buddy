-- ============================================================================
-- CGL-Buddy: Question Issue Reports (`public.question_reports`)
-- Aggregates user-reported improper/glitched questions across ALL subjects
-- and devices so maintainers can query open reports, fix questions in
-- pyq_2025_26 / Pinnacle / Supabase, and mark rows status = 'fixed'.
-- ============================================================================

create table if not exists public.question_reports (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users(id) on delete set null,
  reporter_email  text,
  question_id     text not null,
  book            text,                               -- 'pyq2526' | 'pinnacle' | 'aditya' | 'mock'
  subject         text not null default 'Quant',
  topic           text not null,
  year            text,
  shift           text,
  reason          text not null,
  notes           text,
  snapshot        jsonb not null default '{}'::jsonb, -- { q, img, opts, ans, sol }
  status          text not null default 'open' check (status in ('open', 'fixed', 'dismissed')),
  created_at      timestamptz not null default now()
);

create index if not exists idx_question_reports_status on public.question_reports(status, created_at desc);
create index if not exists idx_question_reports_qid    on public.question_reports(question_id);

alter table public.question_reports enable row level security;

drop policy if exists "Anyone can submit question reports" on public.question_reports;
create policy "Anyone can submit question reports"
  on public.question_reports for insert
  with check (true);

drop policy if exists "Users read own question reports" on public.question_reports;
create policy "Users read own question reports"
  on public.question_reports for select
  using (auth.uid() is not null and auth.uid() = user_id);
