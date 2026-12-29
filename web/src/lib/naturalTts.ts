// ============================================================================
// Natural Voice TTS Engine (Web Speech API — Neural/Enhanced Voice Selector)
// Ranks Edge "Online (Natural)", Apple "Premium/Enhanced/Siri", and Chrome
// "Google" voices far ahead of robotic SAPI/Desktop/Compact fallbacks.
// Handles chunking (avoids Chrome's 15s cutoff), SSC abbreviation expansion,
// live speaking state, and persisted user preference.
// ============================================================================

export type TtsLang = 'en' | 'hi';

export interface RankedVoice {
  voice: SpeechSynthesisVoice;
  label: string;
  tier: 'neural' | 'enhanced' | 'standard';
  score: number;
  langTag: string;
}

const PREF_VOICE_KEY = 'cgl_tts_voice_uri_v1';
const PREF_RATE_KEY = 'cgl_tts_rate_v1';

const listeners = new Set<() => void>();
let voicesCache: SpeechSynthesisVoice[] = [];
let activeKey: string | null = null;
let isSpeakingNow = false;
let queue: string[] = [];
let currentRunId = 0;
let initialized = false;

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeTts(fn: () => void): () => void {
  listeners.add(fn);
  ensureInit();
  return () => {
    listeners.delete(fn);
  };
}

export function getTtsState(): { speaking: boolean; activeKey: string | null } {
  return { speaking: isSpeakingNow, activeKey };
}

export function getSavedVoiceUri(): string {
  try {
    return localStorage.getItem(PREF_VOICE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveVoiceUri(uri: string) {
  try {
    if (uri) localStorage.setItem(PREF_VOICE_KEY, uri);
    else localStorage.removeItem(PREF_VOICE_KEY);
  } catch {
    // ignore storage failures
  }
  emit();
}

export function getSavedRate(): number {
  try {
    const n = Number(localStorage.getItem(PREF_RATE_KEY));
    if (Number.isFinite(n) && n >= 0.7 && n <= 1.35) return n;
  } catch {
    // ignore
  }
  return 0.94;
}

export function saveRate(rate: number) {
  try {
    localStorage.setItem(PREF_RATE_KEY, String(rate));
  } catch {
    // ignore
  }
  emit();
}

export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function loadVoices(): SpeechSynthesisVoice[] {
  if (!isTtsSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) voicesCache = list;
  } catch {
    // ignore
  }
  return voicesCache;
}

function ensureInit() {
  if (initialized || !isTtsSupported()) return;
  initialized = true;
  loadVoices();
  try {
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      loadVoices();
      emit();
    });
  } catch {
    // Safari fallback
    window.speechSynthesis.onvoiceschanged = () => {
      loadVoices();
      emit();
    };
  }
}

function cleanVoiceLabel(v: SpeechSynthesisVoice): string {
  let name = v.name
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s*-\s*English.*$/i, '')
    .replace(/\s*-\s*Hindi.*$/i, '')
    .replace(/\s*\(United States\)/i, '')
    .replace(/\s*\(United Kingdom\)/i, '')
    .replace(/\s*\(India\)/i, '')
    .replace(/\s*Online\s*\(Natural\)/i, ' · Natural')
    .replace(/\s*\(Premium\)/i, ' · Premium')
    .replace(/\s*\(Enhanced\)/i, ' · Enhanced')
    .replace(/\s*Desktop/i, '')
    .trim();
  if (!name) name = v.name;
  const tag = v.lang.replace('_', '-');
  return `${name} (${tag})`;
}

function scoreVoice(v: SpeechSynthesisVoice, preferLang: TtsLang): { score: number; tier: 'neural' | 'enhanced' | 'standard' } {
  const name = v.name.toLowerCase();
  const lang = v.lang.toLowerCase().replace('_', '-');
  let score = 0;
  let tier: 'neural' | 'enhanced' | 'standard' = 'standard';

  // Language relevance
  const isHindi = lang.startsWith('hi');
  const isEnIn = lang.startsWith('en-in');
  const isEnGb = lang.startsWith('en-gb');
  const isEnUs = lang.startsWith('en-us');
  const isEn = lang.startsWith('en');

  if (preferLang === 'hi') {
    if (isHindi) score += 120;
    else if (isEnIn) score += 95; // Indian English handles Hinglish cleanly!
    else if (isEn) score += 45;
    else return { score: -999, tier: 'standard' };
  } else {
    if (isEnIn) score += 96;
    else if (isEnGb) score += 92;
    else if (isEnUs) score += 90;
    else if (isEn) score += 75;
    else return { score: -999, tier: 'standard' };
  }

  // Quality tier boosts (Neural / Natural / Premium / Enhanced / Google)
  if (name.includes('online (natural)') || name.includes('natural')) {
    score += 110;
    tier = 'neural';
  } else if (name.includes('premium') || name.includes('neural')) {
    score += 105;
    tier = 'neural';
  } else if (name.includes('enhanced') || name.includes('siri')) {
    score += 90;
    tier = 'enhanced';
  } else if (name.startsWith('google ')) {
    score += 82;
    tier = 'enhanced';
  } else if (name.includes('aria') || name.includes('jenny') || name.includes('sonia') || name.includes('libby') || name.includes('neerja') || name.includes('prabhat') || name.includes('swara')) {
    score += 75;
    tier = 'neural';
  } else if (/\b(ava|allison|samantha|daniel|karen|moira|tessa|oliver|serena|lekha|veena|rishi)\b/.test(name)) {
    score += 42;
    tier = 'enhanced';
  }

  // Preferred clear narrators
  if (name.includes('neerja') || name.includes('aria') || name.includes('sonia') || name.includes('google uk english female') || name.includes('google us english')) {
    score += 16;
  }
  if (name.includes('swara') || name.includes('google हिन्दी')) {
    score += preferLang === 'hi' ? 18 : 0;
  }

  // Penalize robotic legacy voices strongly
  if (name.includes('espeak') || name.includes('festival') || name.includes('compact') || name.includes(' eloquence') || name.includes('reed') || name.includes('fred') || name.includes('albert') || name.includes('zarvox') || name.includes('trinity')) {
    score -= 120;
    tier = 'standard';
  } else if (name.includes('david') || name.includes('mark') || name.includes('ravi') || name.includes('heera')) {
    score -= 35;
    tier = 'standard';
  } else if (name.includes('desktop') && !name.includes('online')) {
    score -= 15;
  }

  if (!v.localService && tier === 'neural') score += 8;
  return { score, tier };
}

export function getRankedVoices(preferLang: TtsLang = 'en'): RankedVoice[] {
  ensureInit();
  const list = loadVoices();
  const ranked: RankedVoice[] = [];
  for (const v of list) {
    const { score, tier } = scoreVoice(v, preferLang);
    if (score < 0) continue;
    ranked.push({
      voice: v,
      label: cleanVoiceLabel(v),
      tier,
      score,
      langTag: v.lang.replace('_', '-'),
    });
  }
  ranked.sort((a, b) => b.score - a.score);
  // Deduplicate by voiceURI while keeping top 12 clean options
  const seen = new Set<string>();
  return ranked.filter((r) => {
    if (seen.has(r.voice.voiceURI)) return false;
    seen.add(r.voice.voiceURI);
    return true;
  }).slice(0, 12);
}

export function pickBestVoice(preferLang: TtsLang = 'en'): RankedVoice | null {
  const ranked = getRankedVoices(preferLang);
  if (ranked.length === 0) return null;
  const savedUri = getSavedVoiceUri();
  if (savedUri) {
    const savedMatch = ranked.find((r) => r.voice.voiceURI === savedUri);
    if (savedMatch) return savedMatch;
  }
  return ranked[0];
}

export function hasHighQualityVoice(preferLang: TtsLang = 'en'): boolean {
  const best = pickBestVoice(preferLang);
  return Boolean(best && (best.tier === 'neural' || best.tier === 'enhanced'));
}

/** Expands SSC exam shorthand & symbols so neural voices read smoothly, never robotic. */
export function prepareSpeechText(raw: string, mode: 'word' | 'prose' = 'prose'): string {
  if (!raw) return '';
  if (mode === 'word') return raw.replace(/\s+/g, ' ').trim();
  return raw
    .replace(/\u2014|\u2013/g, ', ')
    .replace(/\s*\|\s*/g, '. ')
    .replace(/\s*→\s*/g, ', then ')
    .replace(/\s*⇒\s*/g, ', which gives ')
    .replace(/\s*=\s*/g, ' means ')
    .replace(/\s*\×\s*/g, ' times ')
    .replace(/\s*\+\s*/g, ' and ')
    .replace(/\^(-)(\d+)/g, ' to the power minus $2')
    .replace(/\^(\d+)/g, ' to the power $1')
    .replace(/\bArt\.\s*/g, 'Article ')
    .replace(/\bArts\.\s*/g, 'Articles ')
    .replace(/\bCh\.\s*/g, 'Chapter ')
    .replace(/\bpp\.\s*/g, 'pages ')
    .replace(/\be\.g\.\s*/gi, 'for example, ')
    .replace(/\bi\.e\.\s*/gi, 'that is, ')
    .replace(/\bvs\.?\s+/gi, 'versus ')
    .replace(/\bGovt\.?\b/g, 'Government')
    .replace(/\bConst\.?\b/g, 'Constitution')
    .replace(/\bTN\b/g, 'Tamil Nadu')
    .replace(/\bUP\b/g, 'Uttar Pradesh')
    .replace(/\bMP\b/g, 'Madhya Pradesh')
    .replace(/\bAP\b/g, 'Andhra Pradesh')
    .replace(/\bJ&K\b/g, 'Jammu and Kashmir')
    .replace(/\(\d+\)\s*/g, '. ')
    .replace(/\s*;\s*/g, ', ')
    .replace(/[*_`#]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Splits long prose into ~180-char natural sentence chunks so Chrome never cuts off mid-read. */
function chunkSentences(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= 190) return [clean];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if ((buf + ' ' + s).trim().length <= 195) {
      buf = (buf + ' ' + s).trim();
    } else {
      if (buf) chunks.push(buf);
      buf = s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export function stopSpeech() {
  currentRunId += 1;
  queue = [];
  isSpeakingNow = false;
  activeKey = null;
  if (isTtsSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  emit();
}

export interface SpeakOptions {
  key?: string;
  lang?: TtsLang;
  mode?: 'word' | 'prose';
  rate?: number;
  forceVoiceUri?: string;
}

export function speakText(rawText: string, opts: SpeakOptions = {}) {
  if (!isTtsSupported()) return;
  ensureInit();

  const key = opts.key ?? null;
  // Toggle off if user clicks the currently speaking button
  if (key && isSpeakingNow && activeKey === key) {
    stopSpeech();
    return;
  }

  stopSpeech();

  const text = prepareSpeechText(rawText, opts.mode ?? 'prose');
  if (!text) return;

  const lang: TtsLang = opts.lang ?? 'en';
  const ranked = getRankedVoices(lang);
  const selected =
    (opts.forceVoiceUri ? ranked.find((r) => r.voice.voiceURI === opts.forceVoiceUri) : undefined) ??
    pickBestVoice(lang);

  const baseRate = opts.rate ?? (opts.mode === 'word' ? Math.min(0.92, getSavedRate()) : getSavedRate());
  queue = opts.mode === 'word' ? [text] : chunkSentences(text);
  const runId = ++currentRunId;
  isSpeakingNow = true;
  activeKey = key;
  emit();

  const playNext = () => {
    if (runId !== currentRunId) return;
    const part = queue.shift();
    if (!part) {
      isSpeakingNow = false;
      activeKey = null;
      emit();
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(part);
      if (selected) {
        u.voice = selected.voice;
        u.lang = selected.voice.lang;
      } else {
        u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      }
      u.rate = baseRate;
      u.pitch = 1.0;
      u.onend = () => {
        if (runId !== currentRunId) return;
        // Slight breath pause between chunks for natural pacing
        window.setTimeout(playNext, 75);
      };
      u.onerror = () => {
        if (runId !== currentRunId) return;
        isSpeakingNow = false;
        activeKey = null;
        emit();
      };
      window.speechSynthesis.speak(u);
    } catch {
      isSpeakingNow = false;
      activeKey = null;
      emit();
    }
  };

  playNext();
}
