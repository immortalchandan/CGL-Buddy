-- ============================================================================
-- CGL-Buddy: Closed-App Web Push Subscriptions (`public.push_subscriptions`)
-- Stores per-device Web Push endpoints & notification preferences (safe RLS:
-- each user manages strictly their own rows). Edge Function `send-push` uses
-- service_role to deliver daily reminders, streak guard alerts, and friend
-- invites/nudges even when the app/PWA is completely closed.
-- ============================================================================

create table if not exists public.push_subscriptions (
  endpoint              text primary key,
  user_id               uuid not null references auth.users(id) on delete cascade,
  p256dh                text not null,
  auth                  text not null,
  daily_reminder        boolean not null default true,
  reminder_time         text not null default '19:30' check (reminder_time ~ '^\d{2}:\d{2}$'),
  streak_guard          boolean not null default true,
  friend_alerts         boolean not null default true,
  last_daily_sent_date  text,
  last_streak_sent_date text,
  user_agent            text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions(user_id);

create index if not exists idx_push_subscriptions_reminders
  on public.push_subscriptions(daily_reminder, reminder_time)
  where daily_reminder = true;

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users read own push subscriptions" on public.push_subscriptions;
create policy "Users read own push subscriptions"
  on public.push_subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own push subscriptions" on public.push_subscriptions;
create policy "Users insert own push subscriptions"
  on public.push_subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own push subscriptions" on public.push_subscriptions;
create policy "Users update own push subscriptions"
  on public.push_subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own push subscriptions" on public.push_subscriptions;
create policy "Users delete own push subscriptions"
  on public.push_subscriptions for delete
  using (auth.uid() = user_id);
