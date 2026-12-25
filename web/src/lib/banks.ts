import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

export type PracticeSubject = 'Quant' | 'Reasoning' | 'English' | 'GS' | 'Computer';

export interface PracticeQuestion {
  id: string;
  subject: PracticeSubject;
  topic: string;
  ch?: number;
  qNum?: number;
  year?: number | string;
  shift?: string;
  q: string;
  opts: string[];
  ans: number;
  sol: string;
  shortcut?: string;
}

export interface ChapterMeta {
  ch?: number;
  topic: string;
  count: number;
}

export interface PinnacleBank {
  chapters: ChapterMeta[];
  questions: Array<{
    id: string;
    ch: number;
    topic: string;
    qNum: number;
    year: number;
    shift: string;
    q: string;
    opts: string[];
    ans: number;
    sol: string;
    shortcut?: string;
  }>;
}

let cachedPinnacle: PinnacleBank | null = null;

export async function loadPinnacleBank(): Promise<PinnacleBank> {
  if (cachedPinnacle) return cachedPinnacle;
  const res = await fetch('./data/pinnacle.json');
  if (!res.ok) throw new Error(`Failed to load Pinnacle bank (${res.status})`);
  cachedPinnacle = (await res.json()) as PinnacleBank;
  return cachedPinnacle;
}

export interface RemoteQuestionRow {
  id: string;
  subject: string;
  topic: string;
  pattern?: string;
  q: string;
  opts: string[];
  ans: number;
  sol?: string;
  shift?: string;
  year?: number | string;
}

export async function fetchSubjectQuestions(
  subject: PracticeSubject,
  limit = 60
): Promise<PracticeQuestion[]> {
  const url = `${SUPABASE_URL}/rest/v1/questions?select=id,subject,topic,pattern,q,opts,ans,sol,shift,year&subject=eq.${encodeURIComponent(
    subject
  )}&limit=${limit}`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });
  if (!res.ok) throw new Error(`Could not fetch ${subject} questions (${res.status})`);
  const rows = (await res.json()) as RemoteQuestionRow[];
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && r.q && Array.isArray(r.opts) && r.opts.length >= 2)
    .map((r) => ({
      id: String(r.id),
      subject,
      topic: String(r.topic || r.pattern || subject),
      year: r.year ?? '',
      shift: r.shift ?? '',
      q: String(r.q),
      opts: r.opts.map(String),
      ans: Number(r.ans) || 0,
      sol: String(r.sol || ''),
    }));
}
