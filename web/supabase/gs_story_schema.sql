-- ============================================================================
-- CGL-Buddy: Story-Driven GS & Chapter Quiz Schema (Supabase / PostgreSQL)
-- Designed for public read access across all users + per-user recall progress
-- ============================================================================

-- 1. Subjects (11 core GS subjects matching CGL-Buddy's Fatman 2026 Roadmap)
create table if not exists public.gs_subjects (
  id              serial primary key,
  slug            text unique not null,          -- e.g. 'polity', 'modern-history', 'static-gk'
  subject_no      smallint not null,             -- 1..11
  title           text not null,
  tier            text not null check (tier in ('tier_1', 'tier_2', 'tier_3', 'static_drip')),
  total_chapters  smallint not null,
  page_start      smallint not null,
  page_end        smallint not null,
  created_at      timestamptz default now()
);

-- 2. Chapters (121 chapters across all 11 subjects)
create table if not exists public.gs_chapters (
  id              text primary key,              -- deterministic slug, e.g. 'polity-01'
  subject_slug    text not null references public.gs_subjects(slug) on delete cascade,
  chapter_no      smallint not null,
  title           text not null,
  page_start      smallint not null,
  page_end        smallint not null,
  est_read_mins   smallint default 5,
  is_published    boolean default true,
  created_at      timestamptz default now(),
  unique (subject_slug, chapter_no)
);

-- 3. Story & Memory Modules (1-to-1 per chapter; original narrative + cloze + audio script)
create table if not exists public.gs_story_modules (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      text unique not null references public.gs_chapters(id) on delete cascade,
  story_title     text not null,
  story_narrative text not null,                 -- engaging cause-and-effect story (Markdown/plain)
  audio_script    text not null,                 -- 45-60s spoken script for Web Speech API TTS
  visual_mnemonic text not null,                 -- single vivid mental-image / memory-palace hook
  cloze_cards     jsonb not null default '[]',   -- [{"id":"...", "template":"In 1946, {{0}}...", "answers":["Cabinet Mission"]}]
  exam_traps      jsonb not null default '[]',   -- [{"trap":"...", "fix":"..."}]
  updated_at      timestamptz default now()
);

-- 4. Chapter-Specific Quizzes (5-10 targeted SSC CGL MCQs per chapter)
create table if not exists public.gs_quizzes (
  id              text primary key,              -- e.g. 'polity-01-q1'
  chapter_id      text not null references public.gs_chapters(id) on delete cascade,
  question        text not null,
  options         jsonb not null,                -- ["Option A", "Option B", "Option C", "Option D"]
  correct_index   smallint not null check (correct_index between 0 and 3),
  explanation     text not null,
  difficulty      text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  tags            text[] default '{}',
  created_at      timestamptz default now()
);

-- 5. Per-User Progress & 5-Box Spaced Recall (optional sync when signed in)
create table if not exists public.user_gs_progress (
  user_id         uuid not null references auth.users(id) on delete cascade,
  chapter_id      text not null references public.gs_chapters(id) on delete cascade,
  status          text not null default 'unread' check (status in ('unread', 'read', 'mastered')),
  recall_box      smallint not null default 1 check (recall_box between 1 and 5),
  next_review_at  timestamptz,
  best_quiz_score smallint default 0,
  updated_at      timestamptz default now(),
  primary key (user_id, chapter_id)
);

-- Indexes for fast chapter & quiz lookups
create index if not exists idx_gs_chapters_subject on public.gs_chapters(subject_slug, chapter_no);
create index if not exists idx_gs_quizzes_chapter  on public.gs_quizzes(chapter_id);
create index if not exists idx_user_gs_due         on public.user_gs_progress(user_id, next_review_at);

-- ============================================================================
-- Row Level Security (RLS): Public read for all users; private write per user
-- ============================================================================
alter table public.gs_subjects      enable row level security;
alter table public.gs_chapters      enable row level security;
alter table public.gs_story_modules enable row level security;
alter table public.gs_quizzes       enable row level security;
alter table public.user_gs_progress enable row level security;

create policy "Public read gs_subjects"      on public.gs_subjects      for select using (true);
create policy "Public read gs_chapters"      on public.gs_chapters      for select using (is_published = true);
create policy "Public read gs_story_modules" on public.gs_story_modules for select using (true);
create policy "Public read gs_quizzes"       on public.gs_quizzes       for select using (true);

create policy "Users manage own GS progress"
  on public.user_gs_progress
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
