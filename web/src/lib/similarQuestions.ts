import { type BuiltMockPaper, type MockQuestion, loadCuratedPaper, loadMockIndex } from '@/lib/mockBuilder';
import type { PracticeSubject } from '@/lib/banks';

/** Maps mock subject names to Topic Practice subjects. */
export function mapMockSubjectToPractice(subject: string): PracticeSubject {
  const s = subject.trim().toLowerCase();
  if (s === 'ga' || s === 'gs' || s.includes('general awareness')) return 'GS';
  if (s.includes('reason')) return 'Reasoning';
  if (s.includes('eng')) return 'English';
  if (s.includes('comp')) return 'Computer';
  return 'Quant';
}

/** Maps mock topic labels to the exact Topic Practice chapter name (26 Quant chapters, etc.). */
export function mapMockTopicToChapter(subject: string, topic: string): string {
  const subj = mapMockSubjectToPractice(subject);
  const t = `${topic}`.toLowerCase();
  if (subj !== 'Quant') return topic;
  if (t.includes('percent')) return 'Percentage';
  if (t.includes('discount')) return 'Discount';
  if (t.includes('profit') || t.includes('loss')) return 'Profit & Loss';
  if (t.includes('compound')) return 'Compound Interest';
  if (t.includes('simple interest') || t === 'si') return 'Simple Interest';
  if (t.includes('proportion')) return 'Proportion';
  if (t.includes('age')) return 'Age';
  if (t.includes('partner')) return 'Partnership';
  if (t.includes('mixture') || t.includes('alligation') || t.includes('replacement')) return 'Mixture & Alligation';
  if (t.includes('average')) return 'Average';
  if (t.includes('pipe') || t.includes('cistern')) return 'Pipe & Cistern';
  if (t.includes('time and work') || t.includes('time & work')) return 'Time & Work';
  if (t.includes('boat') || t.includes('stream')) return 'Boat & Stream';
  if (t.includes('train')) return 'Train';
  if (t.includes('race') || t.includes('circular')) return 'Race & Circular Motion';
  if (t.includes('speed') || t.includes('distance')) return 'Time & Distance';
  if (t.includes('lcm') || t.includes('hcf')) return 'LCM & HCF';
  if (t.includes('simplif') || t.includes('surd') || t.includes('indic')) return 'Simplification';
  if (t.includes('number system')) return 'Number System';
  if (t.includes('algebra')) return 'Algebra';
  if (t.includes('height')) return 'Height & Distance';
  if (t.includes('trig')) return 'Trigonometry';
  if (t.includes('coord')) return 'Co-ordinate Geometry';
  if (t.includes('geom')) return 'Geometry';
  if (t.includes('mensur')) return 'Mensuration 2D & 3D';
  if (t.includes('ratio')) return 'Ratio';
  return 'Number System';
}

function normTokens(raw?: string): string[] {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^(?:and|the|for|with|from|type|basic|questions|conceptual)$/.test(w));
}

function topicSimilarity(target: MockQuestion, cand: MockQuestion): number {
  let score = 0;
  const tTopic = target.topic.trim().toLowerCase();
  const cTopic = cand.topic.trim().toLowerCase();
  const tSub = (target.subTopic ?? '').trim().toLowerCase();
  const cSub = (cand.subTopic ?? '').trim().toLowerCase();

  if (tSub && cSub && tSub === cSub) score += 100;
  else if (tSub && cSub) {
    const tSet = new Set(normTokens(tSub));
    const overlap = normTokens(cSub).filter((w) => tSet.has(w)).length;
    score += overlap * 18;
  }

  if (tTopic === cTopic) score += 45;
  else {
    const tSet = new Set(normTokens(tTopic));
    const overlap = normTokens(cTopic).filter((w) => tSet.has(w)).length;
    score += overlap * 14;
  }

  // Boost matching chapter family (e.g. "Profit, Loss and Discount" vs "Discount")
  if (mapMockTopicToChapter(target.subject, target.topic) === mapMockTopicToChapter(cand.subject, cand.topic)) {
    score += 20;
  }
  return score;
}

/**
 * Finds up to `limit` similar-type practice questions from the uploaded 2027 mock/daily bank
 * (100% offline, instant, prioritizes exact sub-topic match first, then same topic/chapter).
 */
export async function findSimilarQuestions(
  target: MockQuestion,
  limit = 6
): Promise<MockQuestion[]> {
  const index = await loadMockIndex();
  const normSubj = target.subject === 'GS' ? 'GA' : target.subject;

  // Prefer matching subject sprint papers first so lookup is fast & focused
  const prioritized = [
    ...index.filter(
      (p) =>
        (normSubj === 'Quant' && p.patternGroup === 'QUANT-SPRINT') ||
        (normSubj === 'Reasoning' && p.patternGroup === 'REA-SPRINT') ||
        ((normSubj === 'English' || normSubj === 'GA') && p.patternGroup === '2027-FULL')
    ),
    ...index.filter(
      (p) =>
        !(
          (normSubj === 'Quant' && p.patternGroup === 'QUANT-SPRINT') ||
          (normSubj === 'Reasoning' && p.patternGroup === 'REA-SPRINT') ||
          ((normSubj === 'English' || normSubj === 'GA') && p.patternGroup === '2027-FULL')
        )
    ),
  ];

  const scored: Array<{ q: MockQuestion; score: number }> = [];
  const seenStems = new Set<string>([target.q.trim().toLowerCase()]);

  // Cap scan at 28 papers once we already have strong exact sub-topic matches
  let scanned = 0;
  let exactHits = 0;
  for (const entry of prioritized) {
    if (scanned >= 28 && exactHits >= limit) break;
    scanned++;
    try {
      const paper = await loadCuratedPaper(entry);
      for (const sec of paper.sections) {
        const sKey = sec.subject === 'GS' ? 'GA' : sec.subject;
        if (sKey !== normSubj) continue;
        for (const q of sec.questions) {
          if (q.id === target.id) continue;
          const stemKey = q.q.trim().toLowerCase();
          if (seenStems.has(stemKey)) continue;
          const sc = topicSimilarity(target, q);
          if (sc >= 20) {
            seenStems.add(stemKey);
            scored.push({ q, score: sc });
            if (sc >= 100) exactHits++;
          }
        }
      }
    } catch {
      // skip offline/unreadable paper
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.q);
}

/**
 * Builds an instant 15-Q targeted recovery drill matching the weakest sub-topics
 * and topics from a finished Mock / Daily paper (excludes the exact source Qs).
 */
export async function buildWeakTopicsRecoveryPaper(
  targets: MockQuestion[],
  limit = 15
): Promise<BuiltMockPaper> {
  const index = await loadMockIndex();
  const excludeIds = new Set(targets.map((t) => t.id));
  const excludeStems = new Set(targets.map((t) => t.q.trim().toLowerCase()));
  const uniqueTargets = targets.slice(0, 6);

  const buckets: MockQuestion[][] = [];
  for (const t of uniqueTargets) {
    const matches = await findSimilarQuestions(t, Math.max(4, Math.ceil(limit / Math.max(1, uniqueTargets.length)) + 2));
    buckets.push(
      matches.filter((q) => !excludeIds.has(q.id) && !excludeStems.has(q.q.trim().toLowerCase()))
    );
  }

  // Round-robin pick across weak topics so every weak micro-topic is represented
  const chosen: MockQuestion[] = [];
  const usedIds = new Set<string>();
  let round = 0;
  while (chosen.length < limit && round < 8) {
    let added = false;
    for (const b of buckets) {
      const q = b[round];
      if (q && !usedIds.has(q.id)) {
        usedIds.add(q.id);
        chosen.push(q);
        added = true;
        if (chosen.length >= limit) break;
      }
    }
    if (!added) break;
    round++;
  }

  // Fallback top-up from mock index if fewer than `limit`
  if (chosen.length < Math.min(limit, 5) && index.length > 0) {
    const first = await loadCuratedPaper(index[0]);
    for (const sec of first.sections) {
      for (const q of sec.questions) {
        if (chosen.length >= limit) break;
        if (!excludeIds.has(q.id) && !usedIds.has(q.id)) {
          usedIds.add(q.id);
          chosen.push(q);
        }
      }
    }
  }

  const labelTopics = Array.from(new Set(uniqueTargets.map((t) => t.topic))).slice(0, 3).join(', ');
  const mins = Math.max(5, Math.ceil(chosen.length * 0.75));
  return {
    id: `RECOVERY-${Date.now()}`,
    title: `Weak-Topic Recovery (${labelTopics || 'Mixed'})`,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: chosen.length * 2,
    sections: [
      {
        name: `Recovery Drill · ${chosen.length} Qs`,
        subject: uniqueTargets[0]?.subject || 'Quant',
        mins,
        questions: chosen,
      },
    ],
  };
}
