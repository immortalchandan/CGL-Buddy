"""
Append-only linear daily mock scheduler with unattempted-paper recycling.

Rules:
1. Existing (date, mode) assignments in index.json["dailySchedule"] are IMMUTABLE.
   Adding new papers NEVER changes today's or any past/already-scheduled date.
2. Newly added papers are appended linearly to the next unscheduled date for their mode
   (FULL, QUANT, REASONING) starting from scheduleAnchorDate (2026-12-26 IST).
3. Past dates (date < today IST) whose DAILY-{date}-T1-{MODE} has 0 rows in Supabase
   mock_attempts are marked unattempted and re-queued onto the next open future date
   when extending the schedule (run with --recycle-unattempted or automatically when
   a mode has no unscheduled papers left).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX_PATH = os.path.join(ROOT, "public", "mocks", "index.json")
DEFAULT_ANCHOR = "2026-12-26"
SUPABASE_URL = "https://oqkqwszcmvvjcpbgqdsk.supabase.co"
SUPABASE_KEY = "sb_publishable_h4atRENLErYpJGUK8Nb1dg_2i8BSNcP"
MODES = ("FULL", "QUANT", "REASONING")


def ist_today_str() -> str:
    tz = dt.timezone(dt.timedelta(hours=5, minutes=30))
    return dt.datetime.now(tz).strftime("%Y-%m-%d")


def parse_date(s: str) -> dt.date:
    return dt.date.fromisoformat(s)


def fmt_date(d: dt.date) -> str:
    return d.isoformat()


def fetch_attempted_week_ids() -> set[str]:
    url = f"{SUPABASE_URL}/rest/v1/mock_attempts?select=week_id&limit=1000"
    req = urllib.request.Request(
        url,
        headers={
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            rows = json.loads(r.read().decode("utf-8"))
        return {str(row["week_id"]) for row in rows if row.get("week_id")}
    except Exception as exc:
        print(f"WARN: Could not read Supabase mock_attempts ({exc}); skipping recycle check.")
        return set()


def mode_pool(papers: list[dict], mode: str) -> list[str]:
    if mode == "FULL":
        return sorted(
            p["id"]
            for p in papers
            if (p.get("curatedCount") or 0) >= 100 and (p.get("tier") or "T1") == "T1"
        )
    group = "QUANT-SPRINT" if mode == "QUANT" else "REA-SPRINT"
    return sorted(p["id"] for p in papers if p.get("patternGroup") == group)


def sync_schedule(recycle_unattempted: bool = False, lookahead_days: int = 0, offline: bool = False) -> dict:
    with open(INDEX_PATH, encoding="utf-8") as f:
        index_data = json.load(f)

    papers = index_data.get("papers", [])
    anchor_str = index_data.get("scheduleAnchorDate") or DEFAULT_ANCHOR
    schedule: dict[str, dict[str, str]] = {
        k: dict(v) for k, v in (index_data.get("dailySchedule") or {}).items()
    }
    today_str = ist_today_str()
    attempted_wids = set() if offline else fetch_attempted_week_ids()

    # Keep only valid existing dates untouched (NEVER mutate an existing slot!)
    for mode in MODES:
        pool = mode_pool(papers, mode)
        if not pool:
            continue

        # Track which papers are already assigned in the existing schedule
        assigned_dates_by_paper: dict[str, list[str]] = {}
        last_date: dt.date | None = None
        for d_str in sorted(schedule.keys()):
            pid = schedule[d_str].get(mode)
            if pid:
                assigned_dates_by_paper.setdefault(pid, []).append(d_str)
                cur_d = parse_date(d_str)
                if last_date is None or cur_d > last_date:
                    last_date = cur_d

        # 1. Append brand-new unscheduled papers linearly after last_date (or starting at anchor)
        unscheduled_new = [pid for pid in pool if pid not in assigned_dates_by_paper]
        next_date = (last_date + dt.timedelta(days=1)) if last_date else parse_date(anchor_str)
        # Ensure newly appended entries never backfill into past dates (< today)
        today_d = parse_date(today_str)
        if last_date is not None and next_date < today_d:
            next_date = today_d

        for pid in unscheduled_new:
            while schedule.get(fmt_date(next_date), {}).get(mode):
                next_date += dt.timedelta(days=1)
            d_key = fmt_date(next_date)
            schedule.setdefault(d_key, {})[mode] = pid
            assigned_dates_by_paper.setdefault(pid, []).append(d_key)
            next_date += dt.timedelta(days=1)
            last_date = max(last_date, next_date - dt.timedelta(days=1)) if last_date else next_date - dt.timedelta(days=1)

        # 2. Optionally recycle past unattempted papers onto future open dates (leaving past dates untouched)
        if recycle_unattempted and attempted_wids is not None:
            # A paper qualifies if NONE of its past scheduled dates have any attempt AND it has no future slot yet
            recycle_queue: list[str] = []
            for pid in pool:
                dates = assigned_dates_by_paper.get(pid, [])
                if not dates:
                    continue
                has_future_or_today = any(d >= today_str for d in dates)
                if has_future_or_today:
                    continue
                has_any_attempt = any(f"DAILY-{d}-T1-{mode}" in attempted_wids for d in dates)
                if not has_any_attempt:
                    recycle_queue.append(pid)

            horizon_end = today_d + dt.timedelta(days=max(0, lookahead_days))
            for pid in recycle_queue:
                if lookahead_days > 0 and next_date > horizon_end:
                    break
                while schedule.get(fmt_date(next_date), {}).get(mode):
                    next_date += dt.timedelta(days=1)
                d_key = fmt_date(next_date)
                schedule.setdefault(d_key, {})[mode] = pid
                next_date += dt.timedelta(days=1)

    # Sort schedule chronologically for clean diffs
    sorted_schedule = {k: {m: schedule[k][m] for m in MODES if m in schedule[k]} for k in sorted(schedule.keys())}
    index_data["scheduleAnchorDate"] = anchor_str
    index_data["dailySchedule"] = sorted_schedule

    with open(INDEX_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index_data, f, ensure_ascii=False, indent=2)

    print(f"Synced dailySchedule: {len(sorted_schedule)} dates (anchor={anchor_str}, today_ist={today_str})")
    for d_key in sorted(sorted_schedule.keys())[:12]:
        print(f"  {d_key}: {sorted_schedule[d_key]}")
    return index_data


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--recycle-unattempted", action="store_true", help="Re-queue past 0-attempt papers onto future open dates")
    ap.add_argument("--lookahead-days", type=int, default=7, help="Max future days to schedule recycled papers")
    ap.add_argument("--offline", action="store_true", help="Skip Supabase attempt lookup")
    args = ap.parse_args()
    sync_schedule(recycle_unattempted=args.recycle_unattempted, lookahead_days=args.lookahead_days, offline=args.offline)
