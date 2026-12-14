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

# COMPLETE 2027 SSC CGL SYLLABUS — ALL 21 TOPICS GROWN ON EVERY RUN (8 Qs x 21 = 168 Qs/run)
ALL_SYLLABUS_TOPICS = [
    # QUANTITATIVE APTITUDE (9 Topics — Full Tier-1 + Tier-2 Coverage)
    ("Quant", "Number System", "Divisibility Rules (8/9/11/72/88), Remainders, LCM & HCF", False),
    ("Quant", "Arithmetic", "Percentage, Dishonest Shopkeeper, Profit-Loss & Successive Discounts", False),
    ("Quant", "Arithmetic", "Simple Interest, 2-Year/3-Year CI-SI Difference & Installments", False),
    ("Quant", "Arithmetic", "Time & Work (Alternate Days/Leaving), Pipes & Cisterns", False),
    ("Quant", "Arithmetic", "Time-Speed-Distance, Trains, Boat & Stream, Ratio, Mixture & Average", False),
    ("Quant", "Advance Maths", "Algebra: 3-Variable Identities, Reciprocal Powers, Surds & Linear Equations", False),
    ("Quant", "Advance Maths", "Geometry & Coordinate Geometry: Circle Chords/Tangents, Triangles & Distance", False),
    ("Quant", "Advance Maths", "Trigonometry & Mensuration 3D: Identities, Heights-Distances, Prism, Pyramid, Cone & Sphere", False),
    ("Quant", "Statistics & Probability", "Mean, Median, Mode, Standard Deviation, Variance & Simple Probability", False),

    # REASONING & GENERAL INTELLIGENCE (4 Topics)
    ("Reasoning", "Verbal & Analytical", "Number Series, Semantic/Number Analogy & Coding-Decoding", False),
    ("Reasoning", "Analytical & Data Sufficiency", "Tier-2 Data Sufficiency (Statements I & II) & Critical Thinking Inference", False),
    ("Reasoning", "Verbal & Analytical", "Syllogisms, Venn Diagrams, Statement-Conclusion & BODMAS Symbol Swap", False),
    ("Reasoning", "Verbal & Analytical", "Blood Relations, Direction Sense, Order & Ranking, Seating & Clocks", False),

    # ENGLISH LANGUAGE & COMPREHENSION (3 Topics — 135-Mark Tier-2 Core)
    ("English", "Grammar & Usage", "Error Spotting, Subject-Verb Agreement, Conditional Sentences & Fixed Prepositions", False),
    ("English", "Grammar & Usage", "Tier-2 Sentence Improvement, Active-Passive Voice & Direct-Indirect Narration", False),
    ("English", "Vocabulary", "Contextual Synonyms, Antonyms, Phrasal Verbs, Idioms & One-Word Substitution", False),

    # GENERAL AWARENESS (4 Topics — Application-Based 2027 Focus)
    ("GS", "Current Affairs", "Live 2026-2027 India & World Current Affairs, Schemes, Indices & Awards", True),
    ("GS", "Polity & Economy", "Application-Based Constitution Articles, Amendments, RBI Monetary Policy & Finance Basics", False),
    ("GS", "History & Geography", "Modern Freedom Movement, Ancient/Medieval Books, Indian Rivers, Passes & Static GK", False),
    ("GS", "General Science", "Applied Physics SI Units, Chemistry Formulas, Vitamins & Human Biology", False),

    # COMPUTER KNOWLEDGE (1 Comprehensive Tier-2 Topic — 12 Qs)
    ("Computer", "Database, MS Office & Security", "Tier-2 SQL/DBMS Keys, MS Excel Formulas/Shortcuts, OSI Layers & Cybersecurity", False),
]


def select_batches():
    if SUBJECT_FOCUS.lower() in ("all", "auto", ""):
        return ALL_SYLLABUS_TOPICS
    return [t for t in ALL_SYLLABUS_TOPICS if t[0].lower() == SUBJECT_FOCUS.lower()]


def call_gemini(subject, topic, pattern, use_search=False, count=8):
    today = datetime.date.today().isoformat()
    prompt = f"""You are an expert SSC CGL Tier-1 & Tier-2 exam setter.
Today's date is {today}.
Generate {count} strictly original, factually accurate, exam-grade SSC CGL multiple-choice questions for:
- Subject: {subject}
- Topic: {topic}
- Pattern: {pattern}

Rules:
1. Every question must match the NEW 2026-2027 SSC CGL Tier-1/Tier-2 pattern (strict sectional speed, multi-concept Quant/Stats/Coord Geo, Data Sufficiency, application-based GA, and SQL/DBMS Computer).
2. Balance difficulty across the batch: include 2 "Easy" (foundation/Tier-1), 4 "Medium" (standard exam), and 2 "Hard" (Tier-2 multi-concept trap) questions, tagging each in `difficulty`.
3. Provide exactly 4 distinct answer choices in `opts`, with the correct option at index `ans` (0, 1, 2, or 3).
4. Keep `sol` ultra-clear and readable in one glance (max 35 words): write 2-3 short steps separated by ` -> ` ending directly with the final answer.
4. Return ONLY a valid JSON array — no markdown fences, no commentary.

JSON schema per item:
{{
  "year": 2027,
  "tier": "Tier-1" or "Tier-2",
  "shift": "2027 Auto {today}",
  "subject": "{subject}",
  "topic": "{topic}",
  "pattern": "{pattern}",
  "difficulty": "Easy" or "Medium" or "Hard",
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
        bad_re = re.compile(r"\b(?:undefined|null|NaN|TODO|FIXME)\b|\[object Object\]", re.I)
        if not q or len(q) < 12 or bad_re.search(q) or not isinstance(opts, list) or len(opts) != 4:
            continue
        opts = [re.sub(r"\s+", " ", str(o)).strip() for o in opts]
        if any(not o or bad_re.search(o) for o in opts) or len(set(o.lower() for o in opts)) < 4:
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
        raw_diff = str(x.get("difficulty", "")).strip().title()
        if raw_diff not in ("Easy", "Medium", "Hard"):
            raw_diff = "Hard" if "tier-2" in str(x.get("tier", "")).lower() else "Medium"
        clean.append({
            "year": int(x.get("year", 2027)),
            "tier": str(x.get("tier", "Tier-1")),
            "shift": str(x.get("shift", f"Auto {datetime.date.today().isoformat()}")),
            "subject": subj,
            "topic": str(x.get("topic", fallback_topic)),
            "pattern": pat,
            "pattern_id": pid,
            "difficulty": raw_diff,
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
            print(f"[{idx+1}/{len(batches)}] Generating 8 Qs -> {subject} / {topic} ({pattern}) | Search={use_search}")
            raw_items = call_gemini(subject, topic, pattern, use_search=use_search, count=8)
            rows = sanitize_rows(raw_items, subject, topic, pattern)
            if rows:
                status = upload_to_supabase(rows)
                total_sent += len(rows)
                print(f"  -> Uploaded {len(rows)} rows (HTTP {status})")
        except Exception as exc:
            print(f"  -> Batch skipped due to error: {exc}", file=sys.stderr)
        if idx + 1 < len(batches):
            time.sleep(3)

    print(f"All-topics run complete! Total fresh questions sent: {total_sent} (duplicates auto-skipped by md5(q) index).")
    if total_sent == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
