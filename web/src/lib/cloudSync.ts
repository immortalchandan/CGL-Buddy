import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabase';
import { getIstDateStr, type LegacyCompatibleState } from './types';
import { computeTrueTodaySolved, mergeStates, useAppStore } from '@/store/useAppStore';

let initialPullDone = false;
let lastKnownRemoteSolved = 0;
let lastPullAtMs = 0;
let pushInFlight = false;
let pullInFlight = false;
let pendingPushAfterPull = false;
let pendingPushAfterPush = false;

function hasGsProgress(state: Partial<LegacyCompatibleState>): boolean {
  return (
    Object.keys(state.gsPlan?.chapters ?? {}).length > 0 ||
    Object.keys(state.gsV2?.episodes ?? {}).length > 0 ||
    Object.keys(state.gsV2?.cardSrs ?? {}).length > 0 ||
    Object.keys(state.gsV2?.revengeQueue ?? {}).length > 0 ||
    (state.gsV2?.xp ?? 0) > 0 ||
    (state.gsV2?.reports?.length ?? 0) > 0
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = canonicalize(v);
    }
    return out;
  }
  return value;
}

function stableGsSnapshot(state: Partial<LegacyCompatibleState>): string {
  return JSON.stringify(
    canonicalize({
      gsResetEpoch: state.gsResetEpoch ?? '',
      gsPlan: state.gsPlan
        ? {
            startDate: state.gsPlan.startDate,
            pace: state.gsPlan.pace,
            chapters: state.gsPlan.chapters ?? {},
          }
        : null,
      gsV2: state.gsV2
        ? {
            lang: state.gsV2.lang,
            xp: state.gsV2.xp ?? 0,
            dailyCardsDate: state.gsV2.dailyCardsDate ?? '',
            dailyCardsCount: state.gsV2.dailyCardsCount ?? 0,
            trapsClearedToday: state.gsV2.trapsClearedToday ?? 0,
            episodes: state.gsV2.episodes ?? {},
            cardSrs: state.gsV2.cardSrs ?? {},
            revengeQueue: state.gsV2.revengeQueue ?? {},
            revengeClearedAt: state.gsV2.revengeClearedAt ?? {},
            reports: (state.gsV2.reports ?? []).map((r) => r.id).sort(),
          }
        : null,
    })
  );
}

async function fetchSyncWithTimeout(url: string, init: RequestInit, timeoutMs = 12_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function getAuthHeaders(): Promise<{ token: string; userId: string } | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const userId = data.session?.user?.id;
  if (!token || !userId) return null;
  return { token, userId };
}

/** Pulls user progress from Supabase `hunter_saves` (shared table with legacy v143b) and merges safely. */
export async function pullCloudProgress(opts?: { minGapMs?: number }): Promise<boolean> {
  if (pullInFlight) return false;
  if (opts?.minGapMs && Date.now() - lastPullAtMs < opts.minGapMs) return false;
  const auth = await getAuthHeaders();
  if (!auth) return false;

  pullInFlight = true;
  useAppStore.getState().setSyncMeta('syncing');
  try {
    const res = await fetchSyncWithTimeout(
      `${SUPABASE_URL}/rest/v1/hunter_saves?user_id=eq.${encodeURIComponent(auth.userId)}&select=state,updated_at`,
      {
        cache: 'no-store',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${auth.token}`,
        },
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as Array<{ state?: Partial<LegacyCompatibleState> }>;
    initialPullDone = true;
    lastPullAtMs = Date.now();

    if (Array.isArray(rows) && rows.length > 0 && rows[0].state) {
      const remote = rows[0].state;
      const remoteCount =
        Object.keys(remote.solvedById ?? {}).length +
        Object.keys(remote.owsProgress ?? {}).length +
        Object.keys(remote.gsV2?.episodes ?? {}).length +
        Object.keys(remote.gsV2?.cardSrs ?? {}).length +
        Object.keys(remote.gsPlan?.chapters ?? {}).length +
        (Number(remote.totalSolved) || 0);
      lastKnownRemoteSolved = Math.max(lastKnownRemoteSolved, remoteCount);

      const local = useAppStore.getState().getSerializableState();
      const localCount =
        Object.keys(local.solvedById ?? {}).length +
        Object.keys(local.owsProgress ?? {}).length +
        Object.keys(local.gsV2?.episodes ?? {}).length +
        Object.keys(local.gsV2?.cardSrs ?? {}).length +
        Object.keys(local.gsPlan?.chapters ?? {}).length +
        (Number(local.totalSolved) || 0);

      const merged = mergeStates(local, remote);
      useAppStore.getState().applyMergedState(merged);

      // Push merged union back if ANY merged collection contains items missing/newer on remote
      // (catches laptop + phone editing disjoint questions/GS cards/friends simultaneously).
      const mergedSolvedCount = Object.keys(merged.solvedById ?? {}).length;
      const remoteSolvedCount = Object.keys(remote.solvedById ?? {}).length;
      const mergedOwsCount = Object.keys(merged.owsProgress ?? {}).length;
      const remoteOwsCount = Object.keys(remote.owsProgress ?? {}).length;
      const todayStr = getIstDateStr();
      const mergedToday = computeTrueTodaySolved(merged, todayStr);
      const remoteToday =
        remote.todaySolvedDate === todayStr ? Math.max(0, Number(remote.todaySolvedCount) || 0) : 0;
      const remoteActivityToday = Math.max(0, Number(remote.dailyActivity?.[todayStr]) || 0);
      const todayCountCorrected =
        mergedSolvedCount > 0 && (mergedToday !== remoteToday || mergedToday !== remoteActivityToday);
      const gsDiffers = stableGsSnapshot(merged) !== stableGsSnapshot(remote);
      const localHasMoreData =
        localCount > remoteCount ||
        mergedSolvedCount > remoteSolvedCount ||
        mergedOwsCount > remoteOwsCount ||
        mergedToday > remoteToday ||
        mergedToday > remoteActivityToday ||
        todayCountCorrected ||
        (merged.mockHistory?.length ?? 0) > (remote.mockHistory?.length ?? 0) ||
        Object.keys(merged.mockReports ?? {}).length > Object.keys(remote.mockReports ?? {}).length ||
        Object.keys(merged.speedBests ?? {}).length > Object.keys(remote.speedBests ?? {}).length ||
        Object.keys(merged.customRotation?.qLastSeen ?? {}).length > Object.keys(remote.customRotation?.qLastSeen ?? {}).length ||
        Object.keys(merged.customRotation?.typeLastSeen ?? {}).length > Object.keys(remote.customRotation?.typeLastSeen ?? {}).length ||
        Object.keys(merged.typeSrs ?? {}).length > Object.keys(remote.typeSrs ?? {}).length ||
        gsDiffers ||
        (merged.favoriteFriends?.length ?? 0) > (remote.favoriteFriends?.length ?? 0) ||
        (local.quantReports?.length ?? 0) > (remote.quantReports?.length ?? 0) ||
        (merged.quantReports?.length ?? 0) > (remote.quantReports?.length ?? 0) ||
        (local.favoriteFriends?.length ?? 0) !== (remote.favoriteFriends?.length ?? 0) ||
        Object.keys(merged.removedFriends ?? {}).length > Object.keys(remote.removedFriends ?? {}).length ||
        (merged.pinnedFormulas?.length ?? 0) > (remote.pinnedFormulas?.length ?? 0) ||
        (merged.shadows?.length ?? 0) > (remote.shadows?.length ?? 0) ||
        Object.keys(merged.questionNotes ?? {}).length > Object.keys(remote.questionNotes ?? {}).length ||
        (local._updatedAt ?? 0) > (remote._updatedAt ?? 0);
      if (localHasMoreData) {
        await pushCloudProgress(true);
      }
    } else {
      // No cloud save row yet — seed remote with current local progress (including GS-only accounts)
      const local = useAppStore.getState().getSerializableState();
      if (
        local.totalSolved > 0 ||
        Object.keys(local.solvedById ?? {}).length > 0 ||
        Object.keys(local.owsProgress ?? {}).length > 0 ||
        (local.mockHistory?.length ?? 0) > 0 ||
        hasGsProgress(local)
      ) {
        await pushCloudProgress(true);
      }
    }
    useAppStore.getState().setSyncMeta('synced', Date.now());
    return true;
  } catch {
    useAppStore.getState().setSyncMeta('error');
    return false;
  } finally {
    pullInFlight = false;
    if (pendingPushAfterPull) {
      pendingPushAfterPull = false;
      void pushCloudProgress(true);
    }
  }
}

/** Pushes local state safely to Supabase `hunter_saves`. Blocks empty-state overwrites. */
export async function pushCloudProgress(silent = true, opts?: { keepalive?: boolean }): Promise<boolean> {
  if (pullInFlight) {
    pendingPushAfterPull = true;
    return false;
  }
  if (pushInFlight) {
    pendingPushAfterPush = true;
    return false;
  }
  const auth = await getAuthHeaders();
  if (!auth) return false;
  if (silent && !initialPullDone) {
    pendingPushAfterPull = true;
    return pullCloudProgress();
  }

  const state = useAppStore.getState().getSerializableState();
  const localSolved =
    Math.max(
      state.totalSolved,
      Object.keys(state.solvedById ?? {}).length,
      Object.keys(state.owsProgress ?? {}).length
    ) +
    Object.keys(state.gsV2?.episodes ?? {}).length +
    Object.keys(state.gsV2?.cardSrs ?? {}).length +
    Object.keys(state.gsPlan?.chapters ?? {}).length;
  if (
    localSolved === 0 &&
    !hasGsProgress(state) &&
    (state.starredIds?.length ?? 0) === 0 &&
    (state.quantReports?.length ?? 0) === 0 &&
    (state.mockHistory?.length ?? 0) === 0 &&
    Object.keys(state.mockReports ?? {}).length === 0 &&
    Object.keys(state.speedBests ?? {}).length === 0 &&
    lastKnownRemoteSolved > 0
  ) {
    return pullCloudProgress();
  }

  const body = JSON.stringify({
    user_id: auth.userId,
    state,
    updated_at: new Date().toISOString(),
  });
  const canKeepalive = Boolean(opts?.keepalive && body.length < 55_000);

  pushInFlight = true;
  useAppStore.getState().setSyncMeta('syncing');
  try {
    const res = await fetchSyncWithTimeout(`${SUPABASE_URL}/rest/v1/hunter_saves`, {
      method: 'POST',
      keepalive: canKeepalive,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    lastKnownRemoteSolved = Math.max(lastKnownRemoteSolved, localSolved);
    useAppStore.getState().setSyncMeta('synced', Date.now());
    return true;
  } catch {
    useAppStore.getState().setSyncMeta('error');
    return false;
  } finally {
    pushInFlight = false;
    if (pendingPushAfterPush) {
      pendingPushAfterPush = false;
      void pushCloudProgress(true);
    }
  }
}

export function resetCloudSyncGuard() {
  initialPullDone = false;
  lastKnownRemoteSolved = 0;
  lastPullAtMs = 0;
}
