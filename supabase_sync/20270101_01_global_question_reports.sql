-- ============================================================================
-- CGL-Buddy: Global Common Question Reports (`public.question_reports`)
-- Single shared row per `question_id` across ALL users (no per-user rows).
-- Multiple users flagging the same question increment `report_count`, merge
-- `reason_counts`, and append anonymized notes inside one central row.
--
-- Privacy: `reporter_ids` stays strictly private inside `public.question_reports`
-- (used only to dedupe repeat flags from the same user). The public read view
-- `public.open_question_reports` exposes ONLY non-PII columns.
-- ============================================================================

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
  reporter_ids      text[] not null default '{}'::text[],      -- private dedupe list (never returned publicly)
  notes_list        jsonb not null default '[]'::jsonb,        -- last 15 notes: [{ by, reason, note, at }]
  status            text not null default 'open' check (status in ('open', 'fixed', 'dismissed')),
  first_reported_at timestamptz not null default now(),
  last_reported_at  timestamptz not null default now()
);

create index if not exists idx_question_reports_queue
  on public.question_reports(status, report_count desc, last_reported_at desc);
create index if not exists idx_question_reports_subject
  on public.question_reports(subject, topic);

-- RLS: block all direct table reads/writes from clients.
-- Writes go through `submit_question_report(...)`; public non-PII reads go
-- through `get_global_open_reports()` / `open_question_reports`.
alter table public.question_reports enable row level security;

drop policy if exists "Anyone can submit question reports" on public.question_reports;
drop policy if exists "Users read own question reports" on public.question_reports;
drop policy if exists "Users read reported questions they flagged" on public.question_reports;

-- Atomic upsert RPC: 1 central shared row per `question_id`.
-- Repeat flags from the SAME user/device do NOT inflate `report_count`.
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
      'by', case when auth.uid() is not null then 'user' else 'guest' end,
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

    select kv.key into v_top
    from jsonb_each_text(v_counts) as kv(key, value)
    order by kv.value::int desc, kv.key asc
    limit 1;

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

-- Global public read function (exposes ONLY non-PII columns; hides `reporter_ids`)
create or replace function public.get_global_open_reports()
returns table (
  question_id       text,
  report_count      integer,
  top_reason        text,
  reason_counts     jsonb,
  subject           text,
  topic             text,
  book              text,
  year              text,
  shift             text,
  notes_list        jsonb,
  snapshot          jsonb,
  first_reported_at timestamptz,
  last_reported_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    q.question_id,
    q.report_count,
    q.top_reason,
    q.reason_counts,
    q.subject,
    q.topic,
    q.book,
    q.year,
    q.shift,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'by', case when (elem->>'by') = 'guest' then 'guest' else 'user' end,
            'reason', elem->>'reason',
            'note', elem->>'note',
            'at', elem->>'at'
          )
        )
        from jsonb_array_elements(coalesce(q.notes_list, '[]'::jsonb)) as elem
      ),
      '[]'::jsonb
    ) as notes_list,
    q.snapshot,
    q.first_reported_at,
    q.last_reported_at
  from public.question_reports q
  where q.status = 'open'
  order by q.report_count desc, q.last_reported_at desc;
$$;

revoke all on function public.get_global_open_reports() from public;
grant execute on function public.get_global_open_reports() to anon, authenticated;

-- Drop old security_invoker view and expose common non-PII global view
drop view if exists public.open_question_reports;
create view public.open_question_reports as
  select * from public.get_global_open_reports();

grant select on public.open_question_reports to anon, authenticated;

-- Migrate all existing per-user `quantReports` from `public.hunter_saves`
-- into the single global `public.question_reports` table, then remove the
-- per-user `quantReports` copies from `hunter_saves.state`.
do $$
declare
  v_user_row record;
  v_rep      jsonb;
  v_qid      text;
  v_opts     jsonb;
  v_migrated integer := 0;
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'hunter_saves'
  ) then
    return;
  end if;

  for v_user_row in
    select user_id, state
    from public.hunter_saves
    where jsonb_typeof(state->'quantReports') = 'array'
      and jsonb_array_length(state->'quantReports') > 0
  loop
    for v_rep in
      select elem from jsonb_array_elements(v_user_row.state->'quantReports') as elem
    loop
      v_qid := nullif(trim(coalesce(v_rep->>'questionId', '')), '');
      if v_qid is null then
        continue;
      end if;
      v_opts := case when jsonb_typeof(v_rep->'opts') = 'array' then v_rep->'opts' else '[]'::jsonb end;

      perform public.submit_question_report(
        p_question_id  => v_qid,
        p_book         => nullif(v_rep->>'book', ''),
        p_subject      => coalesce(nullif(v_rep->>'subject', ''), 'Quant'),
        p_topic        => coalesce(nullif(v_rep->>'topic', ''), 'General'),
        p_year         => nullif(v_rep->>'year', ''),
        p_shift        => nullif(v_rep->>'shift', ''),
        p_reason       => coalesce(nullif(v_rep->>'reason', ''), 'Visual / math glitch'),
        p_notes        => nullif(v_rep->>'notes', ''),
        p_snapshot     => jsonb_build_object(
          'q',   coalesce(v_rep->>'q', ''),
          'img', v_rep->'img',
          'opts', v_opts,
          'ans', coalesce((v_rep->>'ans')::int, 0),
          'sol', coalesce(v_rep->>'sol', '')
        ),
        p_reporter_key => coalesce(v_user_row.user_id::text, 'migrated')
      );
      v_migrated := v_migrated + 1;
    end loop;
  end loop;

  update public.hunter_saves
  set state = state - 'quantReports'
  where state ? 'quantReports';

  raise notice 'Consolidated % per-user report(s) from hunter_saves into global public.question_reports', v_migrated;
end;
$$;
