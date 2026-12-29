import { type GsChapterProgress, type GsPlanConfig, type GsPlanPace, getIstDateStr } from '@/lib/types';

export type GsSubjectId =
  | 'polity'
  | 'biology'
  | 'modern_history'
  | 'geography'
  | 'economics'
  | 'physics'
  | 'chemistry'
  | 'ancient_history'
  | 'medieval_history'
  | 'environment'
  | 'static_gk';

export type GsTier = 1 | 2 | 3 | 4; // 4 = Static GK daily drip track

export interface GsSubjectMeta {
  id: GsSubjectId;
  name: string;
  bookOrder: number; // 01..11 from Fatman 2nd Ed 2026 index
  tier: GsTier;
  tierLabel: string;
  practiceTopic: string; // exact Supabase `questions` topic (`subject='GS'`)
  accent: string;
  pageStart: number;
  pageEnd: number;
  /** Exact verified (PDF page - printed book page) offset for Parmar Fatman 2nd Ed 2026 PDF. */
  pdfOffset: number;
}

export interface GsChapterDef {
  id: string;
  subjectId: GsSubjectId;
  chapterNo: number;
  title: string;
  pageStart: number;
  pageEnd: number;
  pages: number;
}

export interface GsPaceSpec {
  id: GsPlanPace;
  label: string;
  shortLabel: string;
  corePagesPerDay: number;
  staticPagesPerDay: number;
  totalPerDay: string;
  estMins: string;
}

export const GS_PACE_SPECS: Record<GsPlanPace, GsPaceSpec> = {
  steady: {
    id: 'steady',
    label: 'Steady (~6 pp/day)',
    shortLabel: 'Steady',
    corePagesPerDay: 5,
    staticPagesPerDay: 2,
    totalPerDay: '5–7 pp',
    estMins: '18–22 min',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced (~9 pp/day)',
    shortLabel: 'Balanced',
    corePagesPerDay: 7,
    staticPagesPerDay: 2,
    totalPerDay: '7–9 pp',
    estMins: '25–30 min',
  },
  sprint: {
    id: 'sprint',
    label: 'Sprint (~13 pp/day)',
    shortLabel: 'Sprint',
    corePagesPerDay: 10,
    staticPagesPerDay: 3,
    totalPerDay: '10–13 pp',
    estMins: '35–45 min',
  },
};

export const GS_TIER_META: Record<GsTier, { title: string; badge: string; desc: string }> = {
  1: {
    title: 'Tier 1 · Highest ROI',
    badge: 'Do First',
    desc: 'Polity, Biology & Modern History — highest repeat density in SSC CGL Tier 1 & 2.',
  },
  2: {
    title: 'Tier 2 · Core Scoring',
    badge: 'High Weight',
    desc: 'Geography, Economics, Physics & Chemistry — steady factual scoring core.',
  },
  3: {
    title: 'Tier 3 · Quick Finishers',
    badge: 'Wrap Up',
    desc: 'Ancient History, Medieval History & Environment — compact high-yield chapters.',
  },
  4: {
    title: 'Static GK · Daily Drip',
    badge: 'Parallel Track',
    desc: 'Drip-fed alongside core chapters so 81 pages of dances, festivals, awards & orgs never pile up.',
  },
};

/** High-ROI SSC CGL order over all 11 Fatman 2nd Ed 2026 subjects (509 numbered pages). */
export const GS_SUBJECTS: ReadonlyArray<GsSubjectMeta> = [
  { id: 'polity', name: 'Polity', bookOrder: 5, tier: 1, tierLabel: 'Tier 1', practiceTopic: 'Polity & Economy', accent: '#6366f1', pageStart: 187, pageEnd: 247, pdfOffset: 15 },
  { id: 'biology', name: 'Biology', bookOrder: 9, tier: 1, tierLabel: 'Tier 1', practiceTopic: 'General Science', accent: '#10b981', pageStart: 359, pageEnd: 415, pdfOffset: 24 },
  { id: 'modern_history', name: 'Modern History', bookOrder: 4, tier: 1, tierLabel: 'Tier 1', practiceTopic: 'History & Geography', accent: '#f59e0b', pageStart: 155, pageEnd: 186, pdfOffset: 12 },
  { id: 'geography', name: 'Geography', bookOrder: 1, tier: 2, tierLabel: 'Tier 2', practiceTopic: 'History & Geography', accent: '#0ea5e9', pageStart: 1, pageEnd: 89, pdfOffset: 6 },
  { id: 'economics', name: 'Economics', bookOrder: 6, tier: 2, tierLabel: 'Tier 2', practiceTopic: 'Polity & Economy', accent: '#eab308', pageStart: 248, pageEnd: 294, pdfOffset: 17 },
  { id: 'physics', name: 'Physics', bookOrder: 7, tier: 2, tierLabel: 'Tier 2', practiceTopic: 'General Science', accent: '#3b82f6', pageStart: 295, pageEnd: 324, pdfOffset: 19 },
  { id: 'chemistry', name: 'Chemistry', bookOrder: 8, tier: 2, tierLabel: 'Tier 2', practiceTopic: 'General Science', accent: '#ec4899', pageStart: 325, pageEnd: 358, pdfOffset: 21 },
  { id: 'ancient_history', name: 'Ancient History', bookOrder: 2, tier: 3, tierLabel: 'Tier 3', practiceTopic: 'History & Geography', accent: '#f97316', pageStart: 90, pageEnd: 130, pdfOffset: 8 },
  { id: 'medieval_history', name: 'Medieval History', bookOrder: 3, tier: 3, tierLabel: 'Tier 3', practiceTopic: 'History & Geography', accent: '#a855f7', pageStart: 131, pageEnd: 154, pdfOffset: 10 },
  { id: 'environment', name: 'Environment', bookOrder: 10, tier: 3, tierLabel: 'Tier 3', practiceTopic: 'Geography & Environment', accent: '#14b8a6', pageStart: 416, pageEnd: 428, pdfOffset: 26 },
  { id: 'static_gk', name: 'Static GK', bookOrder: 11, tier: 4, tierLabel: 'Drip', practiceTopic: 'Economics & Static GK', accent: '#8b5cf6', pageStart: 429, pageEnd: 509, pdfOffset: 29 },
];

/** Converts a printed Fatman 2nd Ed 2026 book page (1..509) to the exact 1-indexed PDF page (7..538). */
export function bookPageToPdfPage(bookPage: number): number {
  const bp = Math.max(1, Math.min(509, Math.round(bookPage)));
  const subj = GS_SUBJECTS.find((s) => bp >= s.pageStart && bp <= s.pageEnd);
  return bp + (subj?.pdfOffset ?? 6);
}

/** Converts a 1-indexed PDF page back to approximate printed book page label. */
export function pdfPageToBookPage(pdfPage: number): number | null {
  for (const s of GS_SUBJECTS) {
    const startPdf = s.pageStart + s.pdfOffset;
    const endPdf = s.pageEnd + s.pdfOffset;
    if (pdfPage >= startPdf && pdfPage <= endPdf) return pdfPage - s.pdfOffset;
  }
  return null;
}

export const GS_SUBJECT_BY_ID: Record<GsSubjectId, GsSubjectMeta> = Object.fromEntries(
  GS_SUBJECTS.map((s) => [s.id, s])
) as Record<GsSubjectId, GsSubjectMeta>;

const RAW_CHAPTERS: ReadonlyArray<[GsSubjectId, number, string, number, number]> = [
  // 05 POLITY (19 ch, pp. 187-247)
  ['polity', 1, 'Making of Constitution', 187, 189],
  ['polity', 2, 'Salient Features of the Constitution', 190, 191],
  ['polity', 3, 'Preamble', 192, 193],
  ['polity', 4, 'Part 1 and Part 2 of the Constitution', 194, 197],
  ['polity', 5, 'Fundamental Rights', 198, 202],
  ['polity', 6, 'DPSP and Fundamental Duties', 203, 205],
  ['polity', 7, 'President and Vice President of India', 206, 209],
  ['polity', 8, 'Prime Minister and Council of Ministers', 210, 211],
  ['polity', 9, 'Parliament', 212, 219],
  ['polity', 10, 'State Legislature', 220, 223],
  ['polity', 11, 'Centre-State Relations', 224, 225],
  ['polity', 12, 'Emergency & Constitutional Amendment', 226, 228],
  ['polity', 13, 'Supreme Court and High Court', 229, 233],
  ['polity', 14, 'Local Government', 234, 236],
  ['polity', 15, 'Constitutional & Non-Constitutional Bodies', 237, 240],
  ['polity', 16, 'New Criminal Laws 2023', 241, 242],
  ['polity', 17, 'Important Acts', 243, 245],
  ['polity', 18, 'Sources of the Indian Constitution', 246, 246],
  ['polity', 19, 'Noteworthy Points', 247, 247],

  // 09 BIOLOGY (11 ch, pp. 359-415)
  ['biology', 1, 'Cell', 359, 366],
  ['biology', 2, 'Plant Tissue and Animal Tissue', 367, 373],
  ['biology', 3, 'Plant and Animal Kingdom', 374, 382],
  ['biology', 4, 'Nervous System', 383, 385],
  ['biology', 5, 'Hormones and Plant Movement', 386, 388],
  ['biology', 6, 'Reproduction', 389, 393],
  ['biology', 7, 'Digestion and Respiration', 394, 397],
  ['biology', 8, 'Circulatory & Excretory System', 398, 401],
  ['biology', 9, 'Diseases', 402, 407],
  ['biology', 10, 'Nutrients', 408, 411],
  ['biology', 11, 'Heredity and Evolution', 412, 415],

  // 04 MODERN HISTORY (9 ch, pp. 155-186)
  ['modern_history', 1, 'Advent of Europeans', 155, 158],
  ['modern_history', 2, 'Socio Religious Reforms', 159, 161],
  ['modern_history', 3, 'Revolt of 1857', 162, 166],
  ['modern_history', 4, 'Indian National Congress', 167, 168],
  ['modern_history', 5, 'Bengal Partition', 169, 172],
  ['modern_history', 6, 'Gandhian Era', 173, 175],
  ['modern_history', 7, 'CDM and Simon Commission', 176, 179],
  ['modern_history', 8, 'Quit India Movement', 180, 184],
  ['modern_history', 9, 'Governor-General and Viceroy', 185, 186],

  // 01 GEOGRAPHY (23 ch, pp. 1-89)
  ['geography', 1, 'Solar System', 1, 5],
  ['geography', 2, 'Longitude and Latitude', 6, 9],
  ['geography', 3, "Earth's Interior and Plate Tectonics", 10, 12],
  ['geography', 4, 'Rocks, Continents, and Oceans', 13, 16],
  ['geography', 5, 'Geomorphology', 17, 18],
  ['geography', 6, 'Landforms', 19, 24],
  ['geography', 7, 'Atmosphere', 25, 28],
  ['geography', 8, 'Wind, Ocean Current, and Cyclone', 29, 32],
  ['geography', 9, 'India and its Location', 33, 36],
  ['geography', 10, 'Himalayas', 37, 40],
  ['geography', 11, 'Peninsular Plateau', 41, 43],
  ['geography', 12, 'Northern Plains and Islands', 44, 47],
  ['geography', 13, 'Himalayan River System', 48, 51],
  ['geography', 14, 'Peninsular Rivers', 52, 53],
  ['geography', 15, 'Dams, Lakes and Waterfall', 54, 57],
  ['geography', 16, 'Monsoon', 58, 60],
  ['geography', 17, 'Forest and Grassland', 61, 63],
  ['geography', 18, 'Soil', 64, 66],
  ['geography', 19, 'Agriculture', 67, 70],
  ['geography', 20, 'Minerals', 71, 75],
  ['geography', 21, 'World Map', 76, 83],
  ['geography', 22, 'Human Geography', 84, 86],
  ['geography', 23, 'Transport', 87, 89],

  // 06 ECONOMICS (11 ch, pp. 248-294)
  ['economics', 1, 'Basics of Economy', 248, 250],
  ['economics', 2, 'Microeconomics', 251, 256],
  ['economics', 3, 'National Income', 257, 260],
  ['economics', 4, 'Budget and Taxation', 261, 265],
  ['economics', 5, 'Inflation and Unemployment', 266, 269],
  ['economics', 6, 'Banking: Part 1', 270, 273],
  ['economics', 7, 'Monetary Policy', 274, 275],
  ['economics', 8, 'Banking: Part 2', 276, 279],
  ['economics', 9, 'Poverty and Balance of Payment', 280, 285],
  ['economics', 10, 'Five Year Plan & Industrial Policy', 286, 291],
  ['economics', 11, 'Indices, Reports & Int. Institutions', 292, 294],

  // 07 PHYSICS (8 ch, pp. 295-324)
  ['physics', 1, 'Motion', 295, 297],
  ['physics', 2, 'Force and Laws of Motion', 298, 300],
  ['physics', 3, 'Gravitation and Work Done', 301, 304],
  ['physics', 4, 'Sound', 305, 307],
  ['physics', 5, 'Reflection and Refraction', 308, 313],
  ['physics', 6, 'Human Eye and Vision', 314, 317],
  ['physics', 7, 'Electricity', 318, 321],
  ['physics', 8, 'Magnetic Effect of Electric Current', 322, 324],

  // 08 CHEMISTRY (7 ch, pp. 325-358)
  ['chemistry', 1, 'Matter', 325, 330],
  ['chemistry', 2, 'Atom and its Structure', 331, 335],
  ['chemistry', 3, 'Periodic Table', 336, 340],
  ['chemistry', 4, 'Chemical Reactions', 341, 343],
  ['chemistry', 5, 'Metals and Non-Metals', 344, 348],
  ['chemistry', 6, 'Acid, Base and Salt', 349, 352],
  ['chemistry', 7, 'Carbon and its Compounds', 353, 358],

  // 02 ANCIENT HISTORY (11 ch, pp. 90-130)
  ['ancient_history', 1, 'Stone Age', 90, 91],
  ['ancient_history', 2, 'Indus Valley Civilization', 92, 95],
  ['ancient_history', 3, 'Vedic Age', 96, 99],
  ['ancient_history', 4, 'Sangam Age', 100, 101],
  ['ancient_history', 5, 'Jainism and Buddhism', 102, 106],
  ['ancient_history', 6, 'Mahajanapadas', 107, 108],
  ['ancient_history', 7, 'Maurya Dynasty', 109, 112],
  ['ancient_history', 8, 'Post-Maurya Dynasties', 113, 115],
  ['ancient_history', 9, 'Gupta Dynasty', 116, 118],
  ['ancient_history', 10, 'Post-Gupta Dynasties', 119, 124],
  ['ancient_history', 11, 'Tripartite Struggle and Cholas', 125, 130],

  // 03 MEDIEVAL HISTORY (5 ch, pp. 131-154)
  ['medieval_history', 1, 'Delhi Sultanate', 131, 137],
  ['medieval_history', 2, 'Vijayanagara and Bahmani Kingdom', 138, 141],
  ['medieval_history', 3, 'The Mughal Empire', 142, 148],
  ['medieval_history', 4, 'Marathas', 149, 151],
  ['medieval_history', 5, 'Bhakti and Sufi Movements', 152, 154],

  // 10 ENVIRONMENT (6 ch, pp. 416-428)
  ['environment', 1, 'Basics of Environmental Sciences', 416, 417],
  ['environment', 2, 'Ecosystem', 418, 420],
  ['environment', 3, 'Trophic Dynamics & Energy Transfer', 421, 422],
  ['environment', 4, 'Biogeochemical Cycles', 423, 423],
  ['environment', 5, 'Environmental Conventions', 424, 424],
  ['environment', 6, 'National Parks', 425, 428],

  // 11 STATIC GK (11 ch, pp. 429-509) — daily parallel drip track!
  ['static_gk', 1, 'Music and Paintings', 429, 439],
  ['static_gk', 2, 'Classical Dance', 440, 443],
  ['static_gk', 3, 'Folk Dances of India', 444, 458],
  ['static_gk', 4, 'Festivals of India', 459, 473],
  ['static_gk', 5, 'Census', 474, 476],
  ['static_gk', 6, 'Important Days', 477, 479],
  ['static_gk', 7, 'Books and Authors', 480, 487],
  ['static_gk', 8, 'Sports', 488, 497],
  ['static_gk', 9, 'International Organisations', 498, 502],
  ['static_gk', 10, 'National Organisations', 503, 504],
  ['static_gk', 11, 'Awards and Honours', 505, 509],
];

export const GS_CHAPTERS: ReadonlyArray<GsChapterDef> = RAW_CHAPTERS.map(
  ([subjectId, chapterNo, title, pageStart, pageEnd]) => ({
    id: `${subjectId}_${chapterNo}`,
    subjectId,
    chapterNo,
    title,
    pageStart,
    pageEnd,
    pages: pageEnd - pageStart + 1,
  })
);

export const GS_TOTAL_PAGES = GS_CHAPTERS.reduce((sum, ch) => sum + ch.pages, 0); // 509
export const GS_TOTAL_CHAPTERS = GS_CHAPTERS.length; // 121

/** 5-box spaced-recall intervals in days (Box 1 -> tomorrow, Box 5 -> +45 days). */
export const GS_SRS_INTERVALS: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 21,
  5: 45,
};

export function addDaysIst(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatGsShortDate(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mo = months[Math.max(0, Math.min(11, (m || 1) - 1))];
  return `${String(d).padStart(2, '0')} ${mo}${y > 2027 ? ` ${y}` : ''}`;
}

export function defaultGsPlanConfig(): GsPlanConfig {
  return {
    startDate: getIstDateStr(),
    pace: 'balanced',
    chapters: {},
  };
}

/** Splits remaining chapters in a track into bite-sized daily page windows matching pace. */
function packRemainingTrack(
  chapters: ReadonlyArray<GsChapterDef>,
  progress: Record<string, GsChapterProgress>,
  targetPagesPerDay: number
): GsChapterDef[][] {
  const pending = chapters.filter((ch) => !progress[ch.id]?.done);
  const days: GsChapterDef[][] = [];
  let cur: GsChapterDef[] = [];
  let curPages = 0;

  for (const ch of pending) {
    if (cur.length > 0 && curPages + ch.pages > targetPagesPerDay + 2) {
      days.push(cur);
      cur = [];
      curPages = 0;
    }
    cur.push(ch);
    curPages += ch.pages;
    if (curPages >= targetPagesPerDay) {
      days.push(cur);
      cur = [];
      curPages = 0;
    }
  }
  if (cur.length > 0) days.push(cur);
  return days;
}

export interface GsStaticSlice {
  chapter: GsChapterDef;
  partNo: number;
  totalParts: number;
  pageStart: number;
  pageEnd: number;
  pages: number;
  nextPagesRead: number;
  isFinalPart: boolean;
}

export interface GsComputedPlan {
  config: GsPlanConfig;
  spec: GsPaceSpec;
  donePages: number;
  remainingPages: number;
  doneCount: number;
  totalChapters: number;
  totalPages: number;
  pct: number;
  todayCoreBites: GsChapterDef[];
  todayStaticBite: GsStaticSlice | null;
  todayTotalPages: number;
  dueReviews: Array<{ chapter: GsChapterDef; progress: GsChapterProgress }>;
  redZoneChapters: Array<{ chapter: GsChapterDef; progress: GsChapterProgress }>;
  etaDate: string;
  daysLeft: number;
  coreDaysRemaining: number;
  staticDaysRemaining: number;
  notesCount: number;
  streakReady: boolean;
}

export function computeGsPlan(rawConfig?: GsPlanConfig, todayStr = getIstDateStr()): GsComputedPlan {
  const config: GsPlanConfig = {
    startDate: rawConfig?.startDate || todayStr,
    pace: rawConfig?.pace && rawConfig.pace in GS_PACE_SPECS ? rawConfig.pace : 'balanced',
    chapters: rawConfig?.chapters ?? {},
  };
  const spec = GS_PACE_SPECS[config.pace];
  const progress = config.chapters;

  let donePages = 0;
  let doneCount = 0;
  let notesCount = 0;
  const dueReviews: Array<{ chapter: GsChapterDef; progress: GsChapterProgress }> = [];
  const redZoneChapters: Array<{ chapter: GsChapterDef; progress: GsChapterProgress }> = [];

  for (const ch of GS_CHAPTERS) {
    const p = progress[ch.id];
    if (p?.note && p.note.trim()) notesCount++;
    if (p?.done) {
      donePages += ch.pages;
      doneCount++;
      const box = p.box ?? 1;
      const due = p.dueDate ?? addDaysIst(todayStr, 1);
      if (due <= todayStr) {
        dueReviews.push({ chapter: ch, progress: p });
      }
      if (box <= 2 && due <= todayStr) {
        redZoneChapters.push({ chapter: ch, progress: p });
      }
    } else if (p?.pagesRead && p.pagesRead > 0) {
      donePages += Math.min(ch.pages - 1, p.pagesRead);
    }
  }

  dueReviews.sort((a, b) => {
    const dCmp = (a.progress.dueDate ?? '').localeCompare(b.progress.dueDate ?? '');
    if (dCmp !== 0) return dCmp;
    return (a.progress.box ?? 1) - (b.progress.box ?? 1);
  });

  const coreChapters = GS_CHAPTERS.filter((c) => c.subjectId !== 'static_gk');
  const staticChapters = GS_CHAPTERS.filter((c) => c.subjectId === 'static_gk');

  const coreDays = packRemainingTrack(coreChapters, progress, spec.corePagesPerDay);

  // Slice big Static GK chapters (e.g. 15pp Folk Dances) into crisp daily micro-bites (2-3pp/day)
  const sliceSize = spec.staticPagesPerDay;
  let staticRemainingPages = 0;
  let todayStaticBite: GsStaticSlice | null = null;
  for (const ch of staticChapters) {
    const p = progress[ch.id];
    if (p?.done) continue;
    const readAlready = Math.max(0, Math.min(ch.pages - 1, p?.pagesRead ?? 0));
    const rem = ch.pages - readAlready;
    staticRemainingPages += rem;
    if (!todayStaticBite) {
      const take = Math.min(rem, sliceSize);
      const partNo = Math.floor(readAlready / sliceSize) + 1;
      const totalParts = Math.ceil(ch.pages / sliceSize);
      const pStart = ch.pageStart + readAlready;
      const pEnd = pStart + take - 1;
      todayStaticBite = {
        chapter: ch,
        partNo,
        totalParts,
        pageStart: pStart,
        pageEnd: pEnd,
        pages: take,
        nextPagesRead: readAlready + take,
        isFinalPart: readAlready + take >= ch.pages,
      };
    }
  }

  const todayCoreBites = coreDays[0] ?? [];
  const todayTotalPages =
    todayCoreBites.reduce((s, c) => s + c.pages, 0) + (todayStaticBite?.pages ?? 0);

  const coreDaysRemaining = coreDays.length;
  const staticDaysRemaining = Math.ceil(staticRemainingPages / Math.max(1, sliceSize));
  const daysLeft = Math.max(coreDaysRemaining, staticDaysRemaining);
  const baseDate = config.startDate > todayStr ? config.startDate : todayStr;
  const etaDate = daysLeft > 0 ? addDaysIst(baseDate, daysLeft - 1) : todayStr;

  const remainingPages = Math.max(0, GS_TOTAL_PAGES - donePages);
  const pct = Math.round((donePages / Math.max(1, GS_TOTAL_PAGES)) * 100);

  return {
    config,
    spec,
    donePages,
    remainingPages,
    doneCount,
    totalChapters: GS_TOTAL_CHAPTERS,
    totalPages: GS_TOTAL_PAGES,
    pct,
    todayCoreBites,
    todayStaticBite,
    todayTotalPages,
    dueReviews,
    redZoneChapters,
    etaDate,
    daysLeft,
    coreDaysRemaining,
    staticDaysRemaining,
    notesCount,
    streakReady: dueReviews.length === 0 && (todayCoreBites.length === 0 || doneCount > 0),
  };
}
