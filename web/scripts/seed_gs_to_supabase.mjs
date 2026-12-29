#!/usr/bin/env node
/**
 * CGL-Buddy GS Batch Seeder (Supabase)
 * Usage:
 *   SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY" \
 *   node seed_gs_to_supabase.mjs gs_v2_polity_batch1_ch1_to_5.json
 */

import fs from "node:fs";
import path from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const files = process.argv.slice(2);

if (!SUPABASE_URL || !SERVICE_KEY || files.length === 0) {
  console.error("Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node seed_gs_to_supabase.mjs <batch1.json> [batch2.json ...]");
  process.exit(1);
}

async function upsert(table, rows) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    },
    body: JSON.stringify(rows)
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Upsert ${table} failed (${res.status}): ${errText}`);
  }
}

for (const file of files) {
  const abs = path.resolve(file);
  const data = JSON.parse(fs.readFileSync(abs, "utf8"));
  const chapterRows = [];
  const episodeRows = [];

  for (const ch of data.chapters) {
    chapterRows.push({
      id: ch.id,
      subject_slug: ch.subject_slug,
      chapter_no: ch.chapter_no,
      title: ch.title,
      pages: ch.pages,
      page_start: ch.page_start,
      page_end: ch.page_end,
      cheat_sheet: ch.cheat_sheet,
      is_published: true
    });

    ch.episodes.forEach((ep, idx) => {
      episodeRows.push({
        id: ep.id,
        chapter_id: ch.id,
        episode_no: idx + 1,
        short_title: ep.short_title,
        takeaway: ep.takeaway,
        cards: ep.cards
      });
    });
  }

  await upsert("gs_chapters", chapterRows);
  await upsert("gs_episodes", episodeRows);
  console.log(`Seeded ${path.basename(file)}: ${chapterRows.length} chapters, ${episodeRows.length} episodes.`);
}
