-- ============================================================================
-- CGL-Buddy: Central Question-Wise Issue Reports (`public.question_reports`)
-- Keeps EXACTLY ONE row per `question_id` so multiple users reporting the same
-- question increment `report_count`, aggregate `reason_counts`, and append
-- short notes atomically without duplicate rows.
--
-- How to install:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query
--   2. Paste this entire file and click Run
-- ============================================================================

-- Safe upgrade from older per-row `question_reports` schema (no `report_count`).
-- Renames old table to `question_reports_legacy` (kept private via RLS) and
-- migrates existing rows into the new central table at the bottom of this file.
do $$
declare
  v_has_table boolean;
  v_has_col   boolean;
  v_legacy    text;
begin
  select exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'question_reports'
  ) into v_has_table;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'question_reports'
      and column_name = 'report_count'
  ) into v_has_col;

  if v_has_table and not v_has_col then
    v_legacy := case
      when exists (
        select 1 from information_schema.tables
        where table_schema = 'public' and table_name = 'question_reports_legacy'
      ) then 'question_reports_legacy_' || to_char(now(), 'YYYYMMDDHH24MISS')
      else 'question_reports_legacy'
    end;

    execute format('alter table public.question_reports rename to %I', v_legacy);
    execute format('alter table public.%I enable row level security', v_legacy);
    raise notice 'Renamed legacy public.question_reports to public.%', v_legacy;
  end if;
end;
$$;

create table if not exists public.question_reports (
  question_id       text primary key,
  book              text,                                      -- 'pyq2526' | 'pinnacle' | 'aditya' | 'mock'
  subject           text not null default 'Quant',
  topic             text not null,
  year              text,
  shift             text,
  snapshot          jsonb not null default '{}'::jsonb,        -- { q, img, opts, ans, sol }
  report_count      integer not null default 1 check (report_count >= 1),
  top_reason        text not null,
  reason_counts     jsonb not null default '{}'::jsonb,        -- { "Wrong answer": 3, "Visual / math glitch": 5 }
  reporter_ids      text[] not null default '{}'::text[],      -- dedupes repeat reports from same user
  notes_list        jsonb not null default '[]'::jsonb,        -- last 15 notes: [{ by, reason, note, at }]
  status            text not null default 'open' check (status in ('open', 'fixed', 'dismissed')),
  first_reported_at timestamptz not null default now(),
  last_reported_at  timestamptz not null default now()
);

create index if not exists idx_question_reports_queue
  on public.question_reports(status, report_count desc, last_reported_at desc);
create index if not exists idx_question_reports_subject
  on public.question_reports(subject, topic);

-- RLS: direct table writes are blocked for clients; all inserts/updates go through
-- the atomic SECURITY DEFINER RPC `submit_question_report` below.
alter table public.question_reports enable row level security;

drop policy if exists "Anyone can submit question reports" on public.question_reports;
drop policy if exists "Users read own question reports" on public.question_reports;
drop policy if exists "Users read reported questions they flagged" on public.question_reports;
create policy "Users read reported questions they flagged"
  on public.question_reports for select
  using (auth.uid() is not null and (auth.uid()::text = any(reporter_ids)));

-- Atomic upsert RPC: 1 central row per `question_id`.
-- Repeat reports from the SAME signed-in user do NOT inflate `report_count`.
create or replace function public.submit_question_report(
  p_question_id  text,
  p_book         text default null,
  p_subject      text default 'Quant',
  p_topic        text default 'General',
  p_year         text default null,
  p_shift        text default null,
  p_reason       text default 'Visual / math glitch',
  p_notes        text default null,
  p_snapshot     jsonb default '{}'::jsonb,
  p_reporter_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qid         text := nullif(trim(coalesce(p_question_id, '')), '');
  v_reason      text := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Visual / math glitch');
  v_note        text := nullif(left(trim(coalesce(p_notes, '')), 300), '');
  v_reporter    text := coalesce(
                  case when auth.uid() is not null then auth.uid()::text else null end,
                  nullif(left(trim(coalesce(p_reporter_key, '')), 64), ''),
                  'anon'
                );
  v_now         timestamptz := now();
  v_row         public.question_reports%rowtype;
  v_is_new_user boolean;
  v_counts      jsonb;
  v_top         text;
  v_notes       jsonb;
  v_note_entry  jsonb;
  v_reporters   text[];
begin
  if v_qid is null then
    raise exception 'question_id is required';
  end if;

  if v_note is not null then
    v_note_entry := jsonb_build_object(
      'by', case when auth.uid() is not null then left(v_reporter, 8) else 'guest' end,
      'reason', v_reason,
      'note', v_note,
      'at', v_now
    );
  end if;

  select * into v_row
  from public.question_reports
  where question_id = v_qid
  for update;

  if not found then
    v_counts := jsonb_build_object(v_reason, 1);
    v_notes := case when v_note_entry is not null then jsonb_build_array(v_note_entry) else '[]'::jsonb end;
    v_reporters := case when v_reporter <> 'anon' then array[v_reporter] else '{}'::text[] end;

    insert into public.question_reports (
      question_id, book, subject, topic, year, shift, snapshot,
      report_count, top_reason, reason_counts, reporter_ids, notes_list,
      status, first_reported_at, last_reported_at
    ) values (
      v_qid, p_book, coalesce(nullif(trim(p_subject), ''), 'Quant'),
      coalesce(nullif(trim(p_topic), ''), 'General'), p_year, p_shift,
      coalesce(p_snapshot, '{}'::jsonb),
      1, v_reason, v_counts, v_reporters, v_notes,
      'open', v_now, v_now
    )
    returning * into v_row;
  else
    v_is_new_user := (v_reporter = 'anon') or not (v_reporter = any(v_row.reporter_ids));

    if v_is_new_user then
      v_counts := jsonb_set(
        coalesce(v_row.reason_counts, '{}'::jsonb),
        array[v_reason],
        to_jsonb(coalesce((v_row.reason_counts ->> v_reason)::int, 0) + 1),
        true
      );
      if v_reporter <> 'anon' then
        v_reporters := array_append(coalesce(v_row.reporter_ids, '{}'::text[]), v_reporter);
      else
        v_reporters := coalesce(v_row.reporter_ids, '{}'::text[]);
      end if;
    else
      v_counts := coalesce(v_row.reason_counts, '{}'::jsonb);
      if not (v_counts ? v_reason) then
        v_counts := jsonb_set(v_counts, array[v_reason], to_jsonb(1), true);
      end if;
      v_reporters := coalesce(v_row.reporter_ids, '{}'::text[]);
    end if;

    -- Recompute top_reason cleanly by highest count
    select kv.key into v_top
    from jsonb_each_text(v_counts) as kv(key, value)
    order by kv.value::int desc, kv.key asc
    limit 1;

    -- Append note and cap to last 15 entries so row stays compact
    v_notes := coalesce(v_row.notes_list, '[]'::jsonb);
    if v_note_entry is not null then
      v_notes := v_notes || jsonb_build_array(v_note_entry);
      if jsonb_array_length(v_notes) > 15 then
        select jsonb_agg(elem) into v_notes
        from (
          select elem
          from jsonb_array_elements(v_notes) with ordinality as t(elem, ord)
          order by ord desc
          limit 15
        ) s;
      end if;
    end if;

    update public.question_reports
    set
      book             = coalesce(v_row.book, p_book),
      year             = coalesce(v_row.year, p_year),
      shift            = coalesce(v_row.shift, p_shift),
      snapshot         = case when v_row.snapshot = '{}'::jsonb then coalesce(p_snapshot, '{}'::jsonb) else v_row.snapshot end,
      report_count     = v_row.report_count + case when v_is_new_user then 1 else 0 end,
      top_reason       = coalesce(v_top, v_reason),
      reason_counts    = v_counts,
      reporter_ids     = v_reporters,
      notes_list       = v_notes,
      status           = case when v_row.status = 'fixed' then 'open' else v_row.status end,
      last_reported_at = v_now
    where question_id = v_qid
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'question_id',  v_row.question_id,
    'report_count', v_row.report_count,
    'top_reason',   v_row.top_reason,
    'status',       v_row.status
  );
end;
$$;

revoke all on function public.submit_question_report(text, text, text, text, text, text, text, text, jsonb, text) from public;
grant execute on function public.submit_question_report(text, text, text, text, text, text, text, text, jsonb, text) to anon, authenticated;

-- Quick triage view for maintainers (most-reported open questions first)
create or replace view public.open_question_reports
with (security_invoker = true) as
select
  question_id,
  report_count,
  top_reason,
  reason_counts,
  subject,
  topic,
  book,
  year,
  shift,
  notes_list,
  snapshot,
  first_reported_at,
  last_reported_at
from public.question_reports
where status = 'open'
order by report_count desc, last_reported_at desc;

-- Backfill rows once if an older `question_reports` table was renamed above.
do $$
declare
  v_legacy   text;
  v_rec      record;
  v_j        jsonb;
  v_qid      text;
  v_ts       timestamptz;
  v_reporter text;
  v_migrated integer := 0;
begin
  -- Find the most recent legacy backup table if present.
  select table_name into v_legacy
  from information_schema.tables
  where table_schema = 'public'
    and (table_name = 'question_reports_legacy' or table_name like 'question_reports_legacy_%')
  order by table_name desc
  limit 1;

  if v_legacy is null then
    return;
  end if;

  -- Only backfill into a fresh empty central table so re-runs never double-count.
  if exists (select 1 from public.question_reports limit 1) then
    return;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = v_legacy
      and column_name = 'question_id'
  ) then
    return;
  end if;

  for v_rec in execute format(
    'select to_jsonb(t) as j from public.%I t order by (to_jsonb(t)->>''created_at'') asc nulls last',
    v_legacy
  ) loop
    v_j := v_rec.j;
    v_qid := nullif(trim(coalesce(v_j->>'question_id', '')), '');
    if v_qid is null then
      continue;
    end if;

    v_reporter := coalesce(
      nullif(trim(coalesce(v_j->>'user_id', '')), ''),
      nullif(trim(coalesce(v_j->>'reporter_email', '')), ''),
      case when nullif(v_j->>'id', '') is not null then 'legacy_' || (v_j->>'id') else null end,
      'legacy_' || v_migrated::text
    );

    perform public.submit_question_report(
      p_question_id  => v_qid,
      p_book         => nullif(v_j->>'book', ''),
      p_subject      => coalesce(nullif(v_j->>'subject', ''), 'Quant'),
      p_topic        => coalesce(nullif(v_j->>'topic', ''), 'General'),
      p_year         => nullif(v_j->>'year', ''),
      p_shift        => nullif(v_j->>'shift', ''),
      p_reason       => coalesce(nullif(v_j->>'reason', ''), 'Visual / math glitch'),
      p_notes        => nullif(v_j->>'notes', ''),
      p_snapshot     => coalesce(v_j->'snapshot', '{}'::jsonb),
      p_reporter_key => v_reporter
    );

    v_ts := nullif(v_j->>'created_at', '')::timestamptz;
    if v_ts is not null then
      update public.question_reports
      set first_reported_at = least(first_reported_at, v_ts)
      where question_id = v_qid;
    end if;

    v_migrated := v_migrated + 1;
  end loop;

  -- Restore exact historical `last_reported_at` if legacy table stored `created_at`.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = v_legacy
      and column_name = 'created_at'
  ) then
    execute format($q$
      update public.question_reports q
      set last_reported_at = s.max_ts
      from (
        select trim(question_id) as qid, max(created_at) as max_ts
        from public.%I
        where question_id is not null and created_at is not null
        group by trim(question_id)
      ) s
      where q.question_id = s.qid
    $q$, v_legacy);
  end if;

  raise notice 'Migrated % row(s) from public.% into public.question_reports', v_migrated, v_legacy;
end;
$$;
