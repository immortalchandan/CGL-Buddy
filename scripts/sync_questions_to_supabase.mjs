#!/usr/bin/env node
/**
 * Chunked Question Bank Sync -> Supabase public.questions
 * Reads all JSON arrays in ./question_bank/*.json, deduplicates against existing rows,
 * and uploads in safe 50-row chunks via Supabase REST API (no SQL Editor timeouts).
 */
import fs from 'node:fs';
import path from 'node:path';

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://oqkqwszcmvvjcpbgqdsk.supabase.co').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CHUNK_SIZE = Number(process.env.CHUNK_SIZE || 50);
const DRY_RUN = process.argv.includes('--dry-run');

function loadLocalQuestions() {
  const dir = path.resolve('question_bank');
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  const out = [];
  const seen = new Set();
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw.questions) ? raw.questions : []);
    for (const item of list) {
      const qText = String(item.q || item.stem || '').trim();
      if (!qText || seen.has(qText) || !Array.isArray(item.opts) || item.opts.length < 2) continue;
      seen.add(qText);
      out.push({
        subject: String(item.subject || 'GS'),
        topic: String(item.topic || 'General'),
        pattern: String(item.pattern || item.topic || 'General'),
        pattern_id: String(item.pattern_id || item.patternId || 'gh_auto'),
        year: Number(item.year) || 2027,
        tier: String(item.tier || 'Tier-1'),
        shift: String(item.shift || file.replace(/\.json$/, '')),
        q: qText,
        opts: item.opts,
        ans: Number(item.ans) || 0,
        sol: String(item.sol || item.exp || '')
      });
    }
  }
  return out;
}

async function fetchExistingQuestionTexts() {
  const existing = new Set();
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/questions?select=q&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`
      }
    });
    if (!res.ok) throw new Error(`Failed reading existing questions (${res.status}): ${await res.text()}`);
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const r of batch) {
      if (r && r.q) existing.add(String(r.q).trim());
    }
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return existing;
}

async function insertChunk(chunk, idx, totalChunks) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/questions`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify(chunk)
  });
  if (!res.ok) {
    throw new Error(`Chunk ${idx}/${totalChunks} failed (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  const localQs = loadLocalQuestions();
  console.log(`Loaded ${localQs.length} unique questions from question_bank/*.json`);
  if (localQs.length === 0) {
    console.log('No JSON question files found in question_bank/. Nothing to upload.');
    return;
  }
  if (DRY_RUN) {
    const chunks = Math.ceil(localQs.length / CHUNK_SIZE);
    console.log(`[DRY RUN] Would upload ${localQs.length} questions in ${chunks} chunks of ${CHUNK_SIZE} to ${SUPABASE_URL}`);
    return;
  }
  if (!SERVICE_KEY) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY secret in GitHub Actions.');
  }

  const existing = await fetchExistingQuestionTexts();
  console.log(`Found ${existing.size} existing questions in Supabase public.questions`);
  const toInsert = localQs.filter(r => !existing.has(r.q));
  console.log(`New questions to upload: ${toInsert.length} (skipped ${localQs.length - toInsert.length} duplicates)`);

  if (toInsert.length === 0) {
    console.log('Database is already up to date.');
    return;
  }

  const totalChunks = Math.ceil(toInsert.length / CHUNK_SIZE);
  for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
    const chunkIdx = Math.floor(i / CHUNK_SIZE) + 1;
    const chunk = toInsert.slice(i, i + CHUNK_SIZE);
    await insertChunk(chunk, chunkIdx, totalChunks);
    console.log(`Uploaded chunk ${chunkIdx}/${totalChunks} (${chunk.length} rows)`);
    await new Promise(r => setTimeout(r, 200));
  }
  console.log(`Done! Successfully uploaded ${toInsert.length} new questions in ${totalChunks} chunks.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
