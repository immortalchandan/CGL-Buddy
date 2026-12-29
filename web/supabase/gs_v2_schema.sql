-- ============================================================================
-- CGL-Buddy: Zero-Miss Multi-Episode GS Engine Schema (v2 / Supabase)
-- Supports: 11 Subjects, 121 Chapters, Multi-Episode Cards (learn, twin, order,
-- swipe, match, cloze, blitz), 100% Reference Notes, Auto Spaced Recall &
-- Revenge Queue, and User Issue Reports.
-- ============================================================================

-- 1. Subjects (All 11 Parmar SSC Fatman 2026 subjects pre-seeded below)
create table if not exists public.gs_subjects (
  id              serial primary key,
  slug            text unique not null,
  subject_no      smallint not null,
  title           text not null,
  tier            text not null check (tier in ('tier_1', 'tier_2', 'tier_3', 'static_drip')),
  total_chapters  smallint not null,
  page_start      smallint not null,
  page_end        smallint not null,
  created_at      timestamptz default now()
);

-- 2. Chapters (121 chapters + 100% Complete Reference Cheat Sheet per chapter)
create table if not exists public.gs_chapters (
  id              text primary key,              -- e.g. 'polity-05'
  subject_slug    text not null references public.gs_subjects(slug) on delete cascade,
  chapter_no      smallint not null,
  title           text not null,
  pages           text not null,                 -- e.g. 'pp. 198-202'
  page_start      smallint not null,
  page_end        smallint not null,
  cheat_sheet     jsonb not null default '[]',   -- [{"ep": 0, "key": "...", "val": "..."}]
  is_published    boolean default true,
  updated_at      timestamptz default now(),
  unique (subject_slug, chapter_no)
);

-- 3. Episodes (2 to 4 bite-sized 2-min episodes per chapter for 100% syllabus coverage)
create table if not exists public.gs_episodes (
  id              text primary key,              -- e.g. 'p05-ep1'
  chapter_id      text not null references public.gs_chapters(id) on delete cascade,
  episode_no      smallint not null,             -- 1..N
  short_title     text not null,                 -- e.g. 'Ep 1 · Equality (12–18)'
  takeaway        text not null,                 -- 1-line chapter/episode lock-in summary
  cards           jsonb not null default '[]',   -- Array of card objects (learn|twin|order|swipe|match|cloze|blitz)
  updated_at      timestamptz default now(),
  unique (chapter_id, episode_no)
);

-- 4. Per-User Episode Progress & Spaced Recall (Day 0 -> 1 -> 3 -> 7 -> 21)
create table if not exists public.user_gs_episode_progress (
  user_id         uuid not null references auth.users(id) on delete cascade,
  episode_id      text not null references public.gs_episodes(id) on delete cascade,
  chapter_id      text not null references public.gs_chapters(id) on delete cascade,
  completed       boolean not null default false,
  recall_stage    smallint not null default 0 check (recall_stage between 0 and 4), -- 0=Day0, 1=Day1, 2=Day3, 3=Day7, 4=Day21+
  next_review_at  timestamptz,
  xp_earned       integer not null default 0,
  updated_at      timestamptz default now(),
  primary key (user_id, episode_id)
);

-- 5. Per-User Revenge Queue (Missed or "Felt Shaky" cards resurface until mastered)
create table if not exists public.user_gs_revenge_queue (
  user_id         uuid not null references auth.users(id) on delete cascade,
  episode_id      text not null references public.gs_episodes(id) on delete cascade,
  card_id         text not null,
  streak_to_clear smallint not null default 0,   -- Clear row once user nails it 2x in a row
  added_at        timestamptz default now(),
  primary key (user_id, episode_id, card_id)
);

-- 6. User Issue Reports (Wrong Fact / Typo / Unclear Option / Missing Fact)
create table if not exists public.gs_card_reports (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users(id) on delete set null,
  episode_id      text not null references public.gs_episodes(id) on delete cascade,
  card_id         text not null,
  reason          text not null,
  notes           text,
  created_at      timestamptz default now()
);

-- Performance Indexes
create index if not exists idx_gs_chapters_subject   on public.gs_chapters(subject_slug, chapter_no);
create index if not exists idx_gs_episodes_chapter   on public.gs_episodes(chapter_id, episode_no);
create index if not exists idx_user_gs_ep_due        on public.user_gs_episode_progress(user_id, next_review_at);
create index if not exists idx_user_gs_revenge_user  on public.user_gs_revenge_queue(user_id);

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================
alter table public.gs_subjects              enable row level security;
alter table public.gs_chapters              enable row level security;
alter table public.gs_episodes              enable row level security;
alter table public.user_gs_episode_progress enable row level security;
alter table public.user_gs_revenge_queue    enable row level security;
alter table public.gs_card_reports          enable row level security;

drop policy if exists "Public read gs_subjects" on public.gs_subjects;
create policy "Public read gs_subjects" on public.gs_subjects for select using (true);

drop policy if exists "Public read gs_chapters" on public.gs_chapters;
create policy "Public read gs_chapters" on public.gs_chapters for select using (is_published = true);

drop policy if exists "Public read gs_episodes" on public.gs_episodes;
create policy "Public read gs_episodes" on public.gs_episodes for select using (true);

drop policy if exists "Users manage own episode progress" on public.user_gs_episode_progress;
create policy "Users manage own episode progress"
  on public.user_gs_episode_progress for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own revenge queue" on public.user_gs_revenge_queue;
create policy "Users manage own revenge queue"
  on public.user_gs_revenge_queue for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Anyone can submit card reports" on public.gs_card_reports;
create policy "Anyone can submit card reports"
  on public.gs_card_reports for insert
  with check (true);

-- ============================================================================
-- Pre-Seed All 11 GS Subjects (Parmar SSC Fatman 2nd Ed, 2026 — 121 Chapters)
-- ============================================================================
insert into public.gs_subjects (slug, subject_no, title, tier, total_chapters, page_start, page_end) values
  ('geography',        1,  'Geography',        'tier_2',      23,   1,  89),
  ('ancient-history',  2,  'Ancient History',  'tier_3',      11,  90, 130),
  ('medieval-history', 3,  'Medieval History', 'tier_3',       5, 131, 154),
  ('modern-history',   4,  'Modern History',   'tier_1',       9, 155, 186),
  ('polity',           5,  'Indian Polity',    'tier_1',      19, 187, 247),
  ('economics',        6,  'Economics',        'tier_2',      11, 248, 294),
  ('physics',          7,  'Physics',          'tier_2',       8, 295, 324),
  ('chemistry',        8,  'Chemistry',        'tier_2',       7, 325, 358),
  ('biology',          9,  'Biology',          'tier_1',      11, 359, 415),
  ('environment',     10,  'Environment',      'tier_3',       6, 416, 428),
  ('static-gk',       11,  'Static GK',        'static_drip', 11, 429, 509)
on conflict (slug) do update set
  title = excluded.title,
  tier = excluded.tier,
  total_chapters = excluded.total_chapters,
  page_start = excluded.page_start,
  page_end = excluded.page_end;
