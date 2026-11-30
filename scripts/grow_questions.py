#!/usr/bin/env python3
"""
ARISE // CGL SYSTEM v3 — All-Topics Automated Question Growth Worker
Every run grows ALL SSC CGL subjects & rotates through every sub-topic:
  - Quant (Arithmetic + Advance Maths)
  - Reasoning (Verbal, Analytical & Visual)
  - English (Grammar, Vocabulary, Voice/Narration, Idioms)
  - GS (Live Current Affairs with Google Search + Polity/History/Geography/Science/Static GK)
  - Computer (Tier-2 MS Office, Excel, Networking, Cybersecurity)
Uses Python standard library only (zero pip dependencies).
"""

import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
SUBJECT_FOCUS = os.environ.get("SUBJECT_FOCUS", "all").strip()

# Each subject pillar rotates cleanly across its sub-topics on every run
TOPIC_PILLARS = [
    [
        ("Quant", "Arithmetic", "Dishonest Shopkeeper, Profit & Loss, Percentage", False),
        ("Quant", "Arithmetic", "Time & Work, Pipes, Boat & Stream, Trains", False),
        ("Quant", "Arithmetic", "CI & SI, Ratio & Mixture, Average", False),
    ],
    [
        ("Quant", "Advance Maths", "Algebraic Identities & Quadratic Equations", False),
        ("Quant", "Advance Maths", "Geometry: Circles, Triangles & Polygons", False),
        ("Quant", "Advance Maths", "Trigonometry & 3D Mensuration", False),
    ],
    [
        ("Reasoning", "Verbal & Analytical", "Number Series, Analogy & Coding-Decoding", False),
        ("Reasoning", "Verbal & Analytical", "Syllogisms, Blood Relations & Seating", False),
        ("Reasoning", "Verbal & Analytical", "BODMAS Symbol Swap, Clocks, Ranking & Direction", False),
    ],
    [
        ("English", "Grammar", "Conditional Sentences, SVA & Error Spotting", False),
        ("English", "Vocabulary", "High-Yield SSC Synonyms, Antonyms & Idioms", False),
        ("English", "Grammar", "Active-Passive Voice, Narration & Fixed Prepositions", False),
    ],
    [
        ("GS", "Current Affairs", "Live India & SSC CGL Current Affairs", True),
        ("GS", "Polity", "Indian Constitution Articles, Amendments & Bodies", False),
        ("GS", "History", "Modern, Ancient & Medieval Indian History", False),
        ("GS", "Geography", "Indian Rivers, Passes, Dams & National Parks", False),
        ("GS", "General Science", "Physics SI Units, Chemistry Formulas & Biology", False),
    ],
    [
        ("Computer", "MS Office & Basics", "Tier-2 MS Excel Formulas, Word & Shortcuts", False),
        ("Computer", "Networking & Security", "OSI Model, Protocols, Ports & Cybersecurity", False),
        ("Computer", "Hardware & OS", "Memory Hierarchy, CPU & Operating Systems", False),
    ],
]


def select_batches():
    slot = datetime.datetime.utcnow().timetuple().tm_yday * 4 + (datetime.datetime.utcnow().hour // 6)
    selected = []
    for pillar in TOPIC_PILLARS:
        item = pillar[slot % len(pillar)]
        if SUBJECT_FOCUS.lower() in ("all", "auto", "") or item[0].lower() == SUBJECT_FOCUS.lower():
            selected.append(item)
    return selected


def call_gemini(subject, topic, pattern, use_search=False, count=10):
    today = datetime.date.today().isoformat()
    prompt = f"""You are an expert SSC CGL Tier-1 & Tier-2 exam setter.
Today's date is {today}.
Generate {count} strictly original, factually accurate, exam-grade SSC CGL multiple-choice questions for:
- Subject: {subject}
- Topic: {topic}
- Pattern: {pattern}

Rules:
1. Every question must be 100% factually and mathematically accurate for SSC CGL 2026 Tier-1 / Tier-2.
2. Provide exactly 4 distinct answer choices in `opts`, with the correct option at index `ans` (0, 1, 2, or 3).
3. Include a crisp 1-2 sentence shortcut or explanation in `sol`.
4. Return ONLY a valid JSON array — no markdown fences, no commentary.

JSON schema per item:
{{
  "year": 2026,
  "tier": "Tier-1" or "Tier-2",
  "shift": "Auto {today}",
  "subject": "{subject}",
  "topic": "{topic}",
  "pattern": "{pattern}",
  "q": "Question text...",
  "opts": ["Option A", "Option B", "Option C", "Option D"],
  "ans": 0,
  "sol": "Concise explanation..."
}}"""

    # Primary model: gemini-4-hydrogen; automatic fallback on temporary HTTP 503/429 overload
    model_chain = [
        ("gemini-4-hydrogen", True),
        ("gemini-3.8-flash", False),
        ("gemini-3.5-flash-lite", False),
    ]
    data = None
    last_err = None
    for model_id, is_hydrogen in model_chain:
        body = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {}
        }
        if is_hydrogen:
            body["generationConfig"]["thinkingConfig"] = {"thinkingLevel": "MEDIUM"}
        if use_search:
            body["tools"] = [{"google_search": {}}]
        else:
            body["generationConfig"]["responseMimeType"] = "application/json"

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={GEMINI_API_KEY}"
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    url,
                    data=json.dumps(body).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=60) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                if model_id != "gemini-4-hydrogen":
                    print(f"  -> Succeeded via fallback model: {model_id}")
                break
            except urllib.error.HTTPError as e:
                last_err = f"HTTP {e.code} on {model_id}"
                if e.code in (429, 500, 503, 504) and attempt < 2:
                    wait_s = 4 * (attempt + 1)
                    print(f"  -> {model_id} returned HTTP {e.code}, retrying in {wait_s}s...")
                    time.sleep(wait_s)
                    continue
                break
        if data is not None:
            break
    if data is None:
        raise RuntimeError(f"All models busy/unavailable ({last_err})")

    parts = data["candidates"][0]["content"]["parts"]
    raw_text = "".join(p.get("text", "") for p in parts).strip()
    raw_text = re.sub(r"^```(?:json)?\s*", "", raw_text)
    raw_text = re.sub(r"\s*```$", "", raw_text)
    match = re.search(r"\[[\s\S]*\]", raw_text)
    if not match:
        raise ValueError("Gemini response did not contain a JSON array.")
    return json.loads(match.group(0))


def sanitize_rows(items, fallback_subj, fallback_topic, fallback_pat):
    clean = []
    for x in items:
        if not isinstance(x, dict):
            continue
        q = str(x.get("q", "")).strip()
        opts = x.get("opts", [])
        if not q or not isinstance(opts, list) or len(opts) != 4:
            continue
        opts = [str(o).strip() for o in opts]
        if len(set(opts)) < 4:
            continue
        try:
            ans = int(x.get("ans", 0))
        except (TypeError, ValueError):
            ans = 0
        if ans < 0 or ans > 3:
            continue
        subj = str(x.get("subject", fallback_subj)).strip() or fallback_subj
        pat = str(x.get("pattern", fallback_pat)).strip() or fallback_pat
        pid = "db_" + subj.lower() + "_" + re.sub(r"[^a-z0-9]+", "_", pat.lower()).strip("_")
        clean.append({
            "year": int(x.get("year", 2026)),
            "tier": str(x.get("tier", "Tier-1")),
            "shift": str(x.get("shift", f"Auto {datetime.date.today().isoformat()}")),
            "subject": subj,
            "topic": str(x.get("topic", fallback_topic)),
            "pattern": pat,
            "pattern_id": pid,
            "q": q,
            "opts": opts,
            "ans": ans,
            "sol": str(x.get("sol", "")).strip(),
        })
    return clean


def upload_to_supabase(rows):
    url = f"{SUPABASE_URL}/rest/v1/questions"
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Content-Type": "application/json",
        "Prefer": "resolution=ignore-duplicates,return=minimal",
    }
    # Legacy service_role JWTs use Bearer; new sb_secret_ keys authenticate via apikey header alone
    if not SUPABASE_SERVICE_KEY.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    req = urllib.request.Request(
        url,
        data=json.dumps(rows).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.status


def main():
    if not GEMINI_API_KEY or not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        print("ERROR: Missing GEMINI_API_KEY, SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY secret.", file=sys.stderr)
        sys.exit(1)

    batches = select_batches()
    total_sent = 0
    for idx, (subject, topic, pattern, use_search) in enumerate(batches):
        try:
            print(f"[{idx+1}/{len(batches)}] Generating 10 Qs -> {subject} / {topic} ({pattern}) | Search={use_search}")
            raw_items = call_gemini(subject, topic, pattern, use_search=use_search, count=10)
            rows = sanitize_rows(raw_items, subject, topic, pattern)
            if rows:
                status = upload_to_supabase(rows)
                total_sent += len(rows)
                print(f"  -> Uploaded {len(rows)} rows (HTTP {status})")
        except Exception as exc:
            print(f"  -> Batch skipped due to error: {exc}", file=sys.stderr)
        if idx + 1 < len(batches):
            time.sleep(2)

    print(f"All-topics run complete! Total fresh questions sent: {total_sent} (duplicates auto-skipped by md5(q) index).")
    if total_sent == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
