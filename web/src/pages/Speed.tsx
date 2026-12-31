import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { renderMathText } from '@/lib/mathFormat';

type DrillMode =
  | 'mix'
  | 'squares'
  | 'cubes'
  | 'tables'
  | 'fractions'
  | 'roots'
  | 'pctOf'
  | 'successive'
  | 'triplets'
  | 'unitDigit'
  | 'approx'
  | 'identities';

const PCT_OF_BANK: ReadonlyArray<[string, number, number]> = [
  ['16.67%', 486, 81], ['16.67%', 372, 62], ['14.28%', 420, 60], ['14.28%', 343, 49],
  ['12.5%', 648, 81], ['37.5%', 240, 90], ['37.5%', 320, 120], ['62.5%', 160, 100],
  ['62.5%', 248, 155], ['87.5%', 160, 140], ['11.11%', 459, 51], ['9.09%', 484, 44],
  ['8.33%', 360, 30], ['33.33%', 543, 181], ['66.67%', 276, 184], ['28.56%', 210, 60],
  ['42.84%', 140, 60], ['83.33%', 240, 200], ['41.67%', 144, 60], ['44.44%', 189, 84],
];

const TRIPLETS_BASE: ReadonlyArray<[number, number, number]> = [
  [3, 4, 5], [5, 12, 13], [7, 24, 25], [8, 15, 17], [9, 40, 41],
  [11, 60, 61], [12, 35, 37], [20, 21, 29],
];

const UNIT_DIGIT_MCQS: ReadonlyArray<{ prompt: string; opts: string[]; ans: number; hint: string }> = [
  { prompt: 'Unit digit of 7²³', opts: ['1', '3', '7', '9'], ans: 1, hint: '23 mod 4 = 3 ⇒ 7³ ends in 3' },
  { prompt: 'Unit digit of 3⁴⁶', opts: ['1', '3', '7', '9'], ans: 3, hint: '46 mod 4 = 2 ⇒ 3² = 9' },
  { prompt: 'Unit digit of 8³²', opts: ['2', '4', '6', '8'], ans: 2, hint: '32 mod 4 = 0 ⇒ 8⁴ ends in 6' },
  { prompt: 'Unit digit of 4⁹⁹ + 9⁹⁸', opts: ['3', '5', '7', '9'], ans: 1, hint: '4^odd=4, 9^even=1 ⇒ 4+1=5' },
  { prompt: 'Unit digit of 34 × 68 × 93', opts: ['2', '4', '6', '8'], ans: 2, hint: '4×8=32→2, 2×3=6' },
  { prompt: 'Unit digit of 257⁴⁵ × 248⁷³', opts: ['2', '4', '6', '8'], ans: 2, hint: '7¹×8¹ = 56 → 6' },
  { prompt: 'Unit digit of 13²⁴ − 17¹⁸', opts: ['2', '4', '6', '8'], ans: 0, hint: '3⁴=1, 7²=9 ⇒ 11−9=2' },
  { prompt: 'Unit digit of 6¹⁰⁰ + 5⁵⁰', opts: ['1', '3', '5', '9'], ans: 0, hint: '6+5=11 → 1' },
  { prompt: 'Digital sum pick: 248 × 37 = ?', opts: ['9176', '9186', '9166', '9196'], ans: 0, hint: 'Unit digit 8×7=56→6; DS 5×1=5 → 9176' },
  { prompt: 'Digital sum pick: 643 × 52 = ?', opts: ['33426', '33436', '33446', '33456'], ans: 1, hint: 'DS: 4×7=28→1; 33436 DS=1' },
  { prompt: 'Unit digit of 1! + 2! + 3! + ... + 99!', opts: ['1', '3', '5', '7'], ans: 1, hint: '≥5! end in 0 ⇒ 1+2+6+24=33 → 3' },
  { prompt: 'Unit digit of 2⁹⁹ × 5⁹⁸', opts: ['0', '2', '4', '5'], ans: 0, hint: 'Contains 10⁹⁸ ⇒ ends in 0' },
];

const APPROX_MCQS: ReadonlyArray<{ prompt: string; opts: string[]; ans: number; hint: string }> = [
  { prompt: '49.8% of 802 ≈ ?', opts: ['360', '400', '420', '440'], ans: 1, hint: '≈ 50% of 800 = 400' },
  { prompt: '3987 ÷ 199 ≈ ?', opts: ['15', '18', '20', '24'], ans: 2, hint: '≈ 4000 ÷ 200 = 20' },
  { prompt: '19.9% of 651 + 10.1% of 300 ≈ ?', opts: ['140', '160', '180', '200'], ans: 1, hint: '≈ 130 + 30 = 160' },
  { prompt: '√624 + √197 ≈ ?', opts: ['35', '39', '43', '47'], ans: 1, hint: '≈ 25 + 14 = 39' },
  { prompt: '24.8% of 399 ≈ ?', opts: ['85', '100', '115', '125'], ans: 1, hint: '≈ ¼ of 400 = 100' },
  { prompt: '798 ÷ 24.9 × 3.01 ≈ ?', opts: ['84', '96', '108', '120'], ans: 1, hint: '≈ 800÷25×3 = 96' },
  { prompt: '149.9% of 220 ≈ ?', opts: ['300', '330', '360', '390'], ans: 1, hint: '≈ 1.5 × 220 = 330' },
  { prompt: '11.9² + 8.1² ≈ ?', opts: ['190', '208', '224', '240'], ans: 1, hint: '≈ 144 + 64 = 208' },
  { prompt: '1250 ÷ 4.98 − 49.9 ≈ ?', opts: ['180', '200', '220', '250'], ans: 1, hint: '≈ 250 − 50 = 200' },
  { prompt: '33.2% of 903 ≈ ?', opts: ['270', '300', '330', '360'], ans: 1, hint: '≈ ⅓ of 900 = 300' },
];

const IDENTITY_MCQS: ReadonlyArray<{ prompt: string; opts: string[]; ans: number; hint: string }> = [
  { prompt: 'x + 1/x = 4 ⇒ x² + 1/x² = ?', opts: ['12', '14', '16', '18'], ans: 1, hint: 'k² − 2 = 16 − 2 = 14' },
  { prompt: 'x + 1/x = 3 ⇒ x³ + 1/x³ = ?', opts: ['18', '21', '24', '27'], ans: 0, hint: 'k³ − 3k = 27 − 9 = 18' },
  { prompt: 'x − 1/x = 5 ⇒ x² + 1/x² = ?', opts: ['23', '25', '27', '29'], ans: 2, hint: 'k² + 2 = 25 + 2 = 27' },
  { prompt: 'x − 1/x = 3 ⇒ x³ − 1/x³ = ?', opts: ['18', '27', '30', '36'], ans: 3, hint: 'k³ + 3k = 27 + 9 = 36' },
  { prompt: 'x + 1/x = 1 ⇒ x³ = ?', opts: ['−1', '0', '1', '2'], ans: 0, hint: 'x² − x + 1 = 0 ⇒ x³ = −1' },
  { prompt: 'x + 1/x = √3 ⇒ x⁶ = ?', opts: ['−1', '0', '1', '3'], ans: 0, hint: 'Key SSC identity: x⁶ = −1' },
  { prompt: 'sin²37° + sin²53° = ?', opts: ['0', '½', '1', '√3/2'], ans: 2, hint: 'Complementary pair = 1' },
  { prompt: 'tan 15° · tan 75° = ?', opts: ['0', '½', '1', '√3'], ans: 2, hint: 'tan A · tan(90°−A) = 1' },
  { prompt: 'sin 60° = ?', opts: ['½', '1/√2', '√3/2', '1'], ans: 2, hint: '√3/2 ≈ 0.866' },
  { prompt: 'Max value of 3 sinθ + 4 cosθ', opts: ['4', '5', '7', '12'], ans: 1, hint: '√(3² + 4²) = 5' },
  { prompt: '2-yr CI−SI ratio to SI at R%', opts: ['R/100', 'R/200', '2R/100', 'R²/100'], ans: 1, hint: '(CI−SI)/SI = R/200' },
  { prompt: 'CP : MP when profit = P%, disc = D%', opts: ['(100+P):(100−D)', '(100−D):(100+P)', '100:(100+P−D)', '(100−P):(100+D)'], ans: 1, hint: 'CP/MP = (100−D)/(100+P)' },
];

interface CalcQuestion {
  prompt: string;
  answer: number;
  tolerance?: number;
  hint?: string;
  opts?: string[];
}

const DEST_PASSAGES: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Digital Public Infrastructure',
    text: "India's digital public infrastructure has transformed how citizens access banking, identity verification, and public welfare services. Through interoperable payment rails and consent-based data sharing, millions of small merchants participate in the formal economy with instant settlement and minimal transaction cost. As adoption deepens across semi-urban and rural districts, cybersecurity awareness and reliable last-mile connectivity remain central to sustaining trust.",
  },
  {
    title: 'Fiscal Discipline & Infrastructure',
    text: 'Sustained capital expenditure on highways, freight corridors, and renewable energy grids continues to drive private investment across manufacturing hubs. By prioritizing transparent procurement and timely project execution, public agencies reduce logistics costs and strengthen export competitiveness. Balanced revenue mobilization alongside targeted welfare transfers remains essential for long-term macroeconomic stability.',
  },
  {
    title: 'Environmental Conservation',
    text: 'Restoring degraded wetlands and expanding urban tree cover play a vital role in moderating extreme summer temperatures and protecting groundwater recharge. Local municipalities increasingly partner with citizen groups to separate solid waste at the source and promote decentralized composting. Practical environmental stewardship depends on measurable local action rather than abstract policy announcements alone.',
  },
  {
    title: 'Space Research & Science',
    text: 'Low-cost satellite launch systems have enabled emerging nations to monitor monsoon patterns, map agricultural yields, and track coastal erosion with remarkable precision. Collaborative orbital missions also encourage university laboratories to design compact instruments and telemetry payloads. Reliable scientific data directly strengthens disaster preparedness for vulnerable communities.',
  },
  {
    title: 'Public Education & Skills',
    text: 'Bridging foundational literacy gaps requires consistent teacher mentoring, structured reading materials, and regular diagnostic assessments in primary classrooms. Vocational training modules aligned with modern electronics, healthcare, and green energy industries help young graduates transition smoothly into productive careers. Equitable access to digital libraries further widens learning opportunities beyond metropolitan centers.',
  },
];

const FRACTION_PCTS: ReadonlyArray<[string, number]> = [
  ['1/2', 50], ['1/3', 33.33], ['1/4', 25], ['1/5', 20], ['1/6', 16.67],
  ['1/7', 14.29], ['1/8', 12.5], ['1/9', 11.11], ['1/11', 9.09], ['1/12', 8.33],
  ['2/3', 66.67], ['3/4', 75], ['3/8', 37.5], ['5/8', 62.5], ['7/8', 87.5],
  ['2/7', 28.57], ['3/7', 42.86], ['5/6', 83.33], ['4/9', 44.44], ['5/12', 41.67],
];

function genMathQ(mode: DrillMode): CalcQuestion {
  const actual: DrillMode =
    mode === 'mix'
      ? (['squares', 'cubes', 'tables', 'fractions', 'roots', 'pctOf', 'successive', 'triplets', 'unitDigit', 'approx', 'identities'][
          Math.floor(Math.random() * 11)
        ] as DrillMode)
      : mode;

  if (actual === 'squares') {
    const a = 11 + Math.floor(Math.random() * 40);
    return { prompt: `${a}² = ?`, answer: a * a };
  }
  if (actual === 'cubes') {
    const a = 2 + Math.floor(Math.random() * 19);
    return { prompt: `${a}³ = ?`, answer: a * a * a };
  }
  if (actual === 'tables') {
    const a = 12 + Math.floor(Math.random() * 18);
    const b = 3 + Math.floor(Math.random() * 7);
    return { prompt: `${a} × ${b} = ?`, answer: a * b };
  }
  if (actual === 'fractions') {
    const [frac, pct] = FRACTION_PCTS[Math.floor(Math.random() * FRACTION_PCTS.length)];
    return { prompt: `${frac} = ? %`, answer: pct, tolerance: 0.25, hint: '2 decimals allowed' };
  }
  if (actual === 'pctOf') {
    const [pctStr, num, ans] = PCT_OF_BANK[Math.floor(Math.random() * PCT_OF_BANK.length)];
    return { prompt: `${pctStr} of ${num} = ?`, answer: ans, hint: 'Convert % to fraction first' };
  }
  if (actual === 'successive') {
    const pick = Math.random();
    if (pick < 0.65) {
      const vals = [-25, -20, -15, -10, 10, 12, 15, 20, 25, 30];
      const a = vals[Math.floor(Math.random() * vals.length)];
      const b = vals[Math.floor(Math.random() * vals.length)];
      const net = Math.round((a + b + (a * b) / 100) * 100) / 100;
      const sa = a > 0 ? `+${a}%` : `${a}%`;
      const sb = b > 0 ? `+${b}%` : `${b}%`;
      return { prompt: `Net %: ${sa} then ${sb}`, answer: net, tolerance: 0.05, hint: 'a + b + ab/100' };
    }
    const rates = [5, 10, 20];
    const r = rates[Math.floor(Math.random() * rates.length)];
    const p = [2000, 4000, 5000, 8000, 10000][Math.floor(Math.random() * 5)];
    return { prompt: `2-yr CI−SI at ${r}% on ₹${p}`, answer: (p * r * r) / 10000, hint: 'P(R/100)²' };
  }
  if (actual === 'triplets') {
    const base = TRIPLETS_BASE[Math.floor(Math.random() * TRIPLETS_BASE.length)];
    const k = Math.random() < 0.5 ? 1 : 2 + Math.floor(Math.random() * 3);
    const [a, b, c] = [base[0] * k, base[1] * k, base[2] * k];
    const missHyp = Math.random() < 0.65;
    if (missHyp) return { prompt: `Triplet: ${a}, ${b}, ? (hyp)`, answer: c };
    return { prompt: `Triplet: ${a}, ?, ${c} (leg)`, answer: b };
  }
  if (actual === 'unitDigit') {
    const it = UNIT_DIGIT_MCQS[Math.floor(Math.random() * UNIT_DIGIT_MCQS.length)];
    return { prompt: it.prompt, answer: it.ans, opts: [...it.opts], hint: it.hint };
  }
  if (actual === 'approx') {
    const it = APPROX_MCQS[Math.floor(Math.random() * APPROX_MCQS.length)];
    return { prompt: it.prompt, answer: it.ans, opts: [...it.opts], hint: it.hint };
  }
  if (actual === 'identities') {
    const it = IDENTITY_MCQS[Math.floor(Math.random() * IDENTITY_MCQS.length)];
    return { prompt: it.prompt, answer: it.ans, opts: [...it.opts], hint: it.hint };
  }
  // roots (perfect squares 121..1600)
  const r = 11 + Math.floor(Math.random() * 30);
  return { prompt: `√${r * r} = ?`, answer: r };
}

export function SpeedPage() {
  const { gymBestQpm = 0, setGymBestQpm, speedBests = {}, setSpeedModeBest } = useAppStore(
    useShallow((s) => ({ gymBestQpm: s.gymBestQpm, setGymBestQpm: s.setGymBestQpm, speedBests: s.speedBests, setSpeedModeBest: s.setSpeedModeBest })),
  );
  const [tab, setTab] = useState<'calc' | 'dest'>('calc');
  const [drillMode, setDrillMode] = useState<DrillMode>(() => {
    try {
      const saved = localStorage.getItem('cgl_speed_mode');
      const allowed: DrillMode[] = [
        'mix', 'squares', 'cubes', 'tables', 'fractions', 'roots',
        'pctOf', 'successive', 'triplets', 'unitDigit', 'approx', 'identities',
      ];
      if (saved && allowed.includes(saved as DrillMode)) return saved as DrillMode;
    } catch {
      // ignore storage errors
    }
    return 'mix';
  });
  useEffect(() => {
    try {
      localStorage.setItem('cgl_speed_mode', drillMode);
    } catch {
      // ignore storage errors
    }
  }, [drillMode]);
  const modeBests = speedBests;

  // 60s Calc Blitz state
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [attempted, setAttempted] = useState(0);
  const [combo, setCombo] = useState(0);
  const [curQ, setCurQ] = useState(() => genMathQ(drillMode));
  const [inp, setInp] = useState('');
  const [lastMsg, setLastMsg] = useState<string | null>(null);
  const [pulseState, setPulseState] = useState<'none' | 'ok' | 'err'>('none');
  const inputRef = useRef<HTMLInputElement>(null);
  const pulseTimerRef = useRef<number | null>(null);

  // DEST Exam Mode state
  const [passageIdx, setPassageIdx] = useState(0);
  const [examMode, setExamMode] = useState(false);
  const [destTimeLeft, setDestTimeLeft] = useState(15 * 60);
  const [destRunning, setDestRunning] = useState(false);
  const [typed, setTyped] = useState('');
  const [destStart, setDestStart] = useState<number | null>(null);
  const [destEnd, setDestEnd] = useState<number | null>(null);
  const [destFinished, setDestFinished] = useState(false);

  const passage = DEST_PASSAGES[passageIdx];

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || timeLeft > 0) return;
    setRunning(false);
    setGymBestQpm(score);
    setSpeedModeBest(drillMode, score);
  }, [running, timeLeft, score, drillMode, setGymBestQpm, setSpeedModeBest]);

  useEffect(() => {
    if (!destRunning || destFinished) return;
    const id = window.setInterval(() => {
      setDestTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [destRunning, destFinished]);

  useEffect(() => {
    if (!destRunning || destFinished || destTimeLeft > 0) return;
    setDestRunning(false);
    setDestEnd((prev) => prev ?? Date.now());
    setDestFinished(true);
  }, [destRunning, destFinished, destTimeLeft]);

  function flashPulse(kind: 'ok' | 'err') {
    setPulseState(kind);
    if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseState('none');
      pulseTimerRef.current = null;
    }, 360);
  }

  const startBestRef = useRef(0);

  function startBlitz() {
    startBestRef.current = Number(modeBests[drillMode] ?? 0);
    setScore(0);
    setAttempted(0);
    setCombo(0);
    setTimeLeft(60);
    setInp('');
    setLastMsg(null);
    setCurQ(genMathQ(drillMode));
    setRunning(true);
    setTimeout(() => inputRef.current?.focus(), 40);
  }

  function pickMcq(oi: number) {
    if (!running || !curQ.opts) return;
    setAttempted((a) => a + 1);
    if (oi === curQ.answer) {
      setScore((s) => s + 1);
      setCombo((c) => c + 1);
      setLastMsg('Correct!');
      flashPulse('ok');
    } else {
      setCombo(0);
      setLastMsg(`Missed (ans: ${curQ.opts[curQ.answer]})`);
      flashPulse('err');
    }
    setCurQ(genMathQ(drillMode));
  }

  function submitCalc(e: React.FormEvent) {
    e.preventDefault();
    if (!running) return;
    const num = Number(inp.trim());
    if (!inp.trim() || Number.isNaN(num)) return;
    setAttempted((a) => a + 1);
    const tol = curQ.tolerance ?? 0;
    if (Math.abs(num - curQ.answer) <= tol) {
      setScore((s) => s + 1);
      setCombo((c) => c + 1);
      setLastMsg('Correct!');
      flashPulse('ok');
    } else {
      setCombo(0);
      setLastMsg(`Missed (ans: ${curQ.answer})`);
      flashPulse('err');
    }
    setInp('');
    setCurQ(genMathQ(drillMode));
  }

  function resetDest(nextIdx = passageIdx) {
    setPassageIdx(nextIdx);
    setTyped('');
    setDestStart(null);
    setDestEnd(null);
    setDestTimeLeft(15 * 60);
    setDestRunning(false);
    setDestFinished(false);
  }

  // DEST metrics
  const destWords = typed.trim() ? typed.trim().split(/\s+/).length : 0;
  const rawElapsedMin = destStart ? Math.max(0.05, ((destEnd ?? Date.now()) - destStart) / 60000) : 0;
  const elapsedMin = examMode ? Math.min(15, rawElapsedMin) : rawElapsedMin;
  const wpm = elapsedMin > 0 ? Math.round(destWords / elapsedMin) : 0;
  let errors = 0;
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] !== passage.text[i]) errors++;
  }
  const hasTyped = typed.length > 0;
  const errNum = hasTyped ? (errors / typed.length) * 100 : 0;
  const errPct = hasTyped ? `${errNum.toFixed(1)}%` : '—';
  const accuracyPct = hasTyped ? `${Math.max(0, 100 - errNum).toFixed(1)}%` : '—';
  const mm = String(Math.floor(destTimeLeft / 60)).padStart(2, '0');
  const ss = String(destTimeLeft % 60).padStart(2, '0');
  const calcAcc = attempted > 0 ? Math.round((score / attempted) * 100) : 0;

  return (
    <div className="page-enter space-y-4 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Speed &amp; Skills</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            SSC calculation drills and Tier-2 DEST typing exam simulator.
          </p>
        </div>

        <SegmentedTabs
          ariaLabel="Speed and skills modes"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'calc', label: '60s Calc Blitz' },
            { value: 'dest', label: 'Typing (DEST)' },
          ]}
        />
      </div>

      {tab === 'calc' && (
        <section
          data-spotlight
          className={`tab-panel-enter studio-card hero-surface studio-spotlight mx-auto max-w-[680px] space-y-5 overflow-hidden p-4 sm:p-6 text-center transition-shadow ${
            pulseState === 'ok' ? 'flash-ok' : pulseState === 'err' ? 'flash-err' : ''
          }`}
        >
          <div className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:justify-center sm:overflow-visible sm:pb-0" role="group" aria-label="Drill category">
            {([
              ['mix', 'All Mix'],
              ['pctOf', '% of Num'],
              ['successive', 'Successive / CI−SI'],
              ['triplets', 'Triplets'],
              ['unitDigit', 'Unit Digit MCQ'],
              ['approx', 'Approx MCQ'],
              ['identities', 'Trig/Alg MCQ'],
              ['squares', 'Squares'],
              ['cubes', 'Cubes'],
              ['tables', 'Tables'],
              ['fractions', 'Frac ↔ %'],
              ['roots', 'Roots'],
            ] as const).map(([id, label]) => {
              const on = drillMode === id;
              const best = modeBests[id];
              return (
                <button
                  key={id}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setDrillMode(id);
                    setCurQ(genMathQ(id));
                  }}
                  className="min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-50 xl:min-h-[32px] xl:px-2.5"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--bg)',
                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {label}{best ? ` · ${best}` : ''}
                </button>
              );
            })}
          </div>

          {/* Sleek Single Focus HUD + Live Draining Timer Bar */}
          <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
            <div className="grid grid-cols-3 py-2.5 text-center">
              <div className="border-r" style={{ borderColor: 'var(--border)' }}>
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Time left</div>
                <div className="font-display tabular-nums mt-0.5 inline-flex items-center justify-center gap-1.5 text-lg font-semibold" style={{ color: running && timeLeft <= 10 ? 'var(--danger)' : 'var(--text)' }}>
                  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
                    <circle cx="10" cy="10" r="8" fill="none" stroke="var(--surface-2)" strokeWidth="2.4" />
                    <circle
                      cx="10"
                      cy="10"
                      r="8"
                      fill="none"
                      stroke={timeLeft <= 10 ? 'var(--danger)' : timeLeft <= 25 ? 'var(--warning)' : 'var(--accent)'}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 8}
                      strokeDashoffset={2 * Math.PI * 8 * (1 - Math.max(0, Math.min(1, timeLeft / 60)))}
                      transform="rotate(-90 10 10)"
                    />
                  </svg>
                  {timeLeft}s
                </div>
              </div>
              <div className="border-r" style={{ borderColor: 'var(--border)' }}>
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Score</div>
                <div className="font-display tabular-nums text-lg font-semibold">{score}</div>
              </div>
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Mode / Best</div>
                <div className="font-display tabular-nums text-lg font-semibold">
                  <span>{modeBests[drillMode] ?? 0}</span>
                  <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{' / '}{gymBestQpm}</span>
                </div>
              </div>
            </div>
            <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full transition-[width] duration-700 ease-linear"
                style={{
                  width: `${Math.max(0, Math.min(100, (timeLeft / 60) * 100))}%`,
                  backgroundColor: timeLeft <= 10 ? 'var(--danger)' : timeLeft <= 25 ? 'var(--warning)' : 'var(--accent)',
                }}
              />
            </div>
            {(running || attempted > 0) && (
              <div
                className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] tabular-nums"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                <span>
                  Acc:{' '}
                  <strong style={{ color: 'var(--text)' }}>
                    {attempted > 0 ? Math.round((score / attempted) * 100) : 0}%
                  </strong>{' '}
                  ({score}/{attempted})
                </span>
                <span>
                  vs Best:{' '}
                  <strong style={{ color: score > (running ? (modeBests[drillMode] ?? 0) : startBestRef.current) && score > 0 ? 'var(--success)' : 'var(--text)' }}>
                    {score > (running ? (modeBests[drillMode] ?? 0) : startBestRef.current) && score > 0
                      ? 'New PB!'
                      : `${score}/${Math.max(1, running ? (modeBests[drillMode] ?? 1) : (startBestRef.current || 1))}`}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {running ? (
            curQ.opts ? (
              <div className="space-y-4">
                <div className="tabular-nums text-2xl font-semibold tracking-tight sm:text-3xl">
                  {renderMathText(curQ.prompt)}
                </div>
                <div className="mx-auto grid max-w-md grid-cols-2 gap-2.5">
                  {curQ.opts.map((opt, oi) => (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => pickMcq(oi)}
                      className="btn-subtle rounded-xl border px-3 py-3 text-sm font-semibold tabular-nums transition-colors"
                    >
                      {renderMathText(opt)}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-center gap-3 text-xs">
                  {combo >= 2 && <span style={{ color: 'var(--warning)', fontWeight: 700 }}>{combo} streak!</span>}
                  {lastMsg && <span style={{ color: 'var(--text-secondary)' }}>{lastMsg}</span>}
                </div>
              </div>
            ) : (
              <form onSubmit={submitCalc} className="space-y-4">
                <div className="tabular-nums text-3xl font-semibold tracking-tight sm:text-4xl">
                  {renderMathText(curQ.prompt)}
                </div>
                {curQ.hint && (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{renderMathText(curQ.hint)}</div>
                )}
                <div className="mx-auto flex w-full max-w-sm items-stretch gap-2">
                  <input
                    ref={inputRef}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    enterKeyHint="go"
                    aria-label="Calculation answer"
                    value={inp}
                    onChange={(e) => setInp(e.target.value)}
                    placeholder="Type answer…"
                    className="input-studio no-spinner min-w-0 flex-1 py-3 text-center text-lg font-semibold tabular-nums"
                  />
                  <button
                    type="submit"
                    aria-label="Submit answer"
                    className="btn-cta inline-flex shrink-0 items-center justify-center rounded-xl px-5 text-sm font-semibold transition-transform active:scale-95"
                  >
                    Enter ↵
                  </button>
                </div>
                <div className="flex items-center justify-center gap-3 text-xs">
                  {combo >= 2 && <span style={{ color: 'var(--warning)', fontWeight: 700 }}>{combo} streak!</span>}
                  {lastMsg && <span style={{ color: 'var(--text-secondary)' }}>{lastMsg}</span>}
                </div>
              </form>
            )
          ) : (
            <div className="space-y-3 py-2">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                {timeLeft === 0
                  ? `Time up! ${score} / ${attempted} right (${calcAcc}% accuracy) in 60s.`
                  : '11 SSC mental-speed drills: % of number, successive % / CI−SI, triplets, unit digit, approximation, Trig/Alg identities, squares, cubes, tables & roots.'}
              </p>
              {timeLeft === 0 && attempted > 0 && (() => {
                const pb = startBestRef.current;
                if (pb <= 0) return null;
                const diff = score - pb;
                const pct = Math.round((diff / pb) * 100);
                const beat = diff >= 0;
                return (
                  <div
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums"
                    style={{
                      borderColor: beat ? 'var(--success-border)' : 'var(--border)',
                      backgroundColor: beat ? 'var(--success-bg)' : 'var(--surface-2)',
                      color: beat ? 'var(--success)' : 'var(--text-secondary)',
                    }}
                  >
                    {diff > 0 ? `+${pct}% vs PB (${pb})` : diff === 0 ? `Matched PB (${pb})` : `${pct}% vs PB (${pb})`}
                  </div>
                );
              })()}
              <div>
                <button
                  type="button"
                  onClick={startBlitz}
                  className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-6 py-2.5 text-sm font-semibold"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {timeLeft === 0 ? 'Play Again' : 'Start 60s Blitz'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'dest' && (
        <section className="tab-panel-enter studio-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="Select DEST passage"
              value={passageIdx}
              onChange={(e) => resetDest(Number(e.target.value))}
              className="input-studio px-3 py-1.5 text-xs font-medium"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface)' }}
            >
              {DEST_PASSAGES.map((p, i) => (
                <option key={p.title} value={i}>
                  Passage {i + 1}: {p.title}
                </option>
              ))}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={examMode}
                onChange={(e) => {
                  setExamMode(e.target.checked);
                  resetDest(passageIdx);
                }}
              />
              Strict 15-Min Exam Timer
            </label>
          </div>

          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] sm:grid-cols-4">
            <div className="border-b border-r border-[var(--border)] p-3.5 sm:border-b-0">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Speed</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{wpm} WPM</div>
            </div>
            <div className="border-b border-[var(--border)] p-3.5 sm:border-b-0 sm:border-r">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Error %</div>
              <div
                className="font-display tabular-nums mt-0.5 text-lg font-semibold"
                style={{
                  color: !hasTyped
                    ? 'var(--text-muted)'
                    : errNum <= 5
                      ? 'var(--success)'
                      : errNum <= 7
                        ? 'var(--warning)'
                        : 'var(--danger)',
                }}
              >
                {errPct}
              </div>
            </div>
            <div className="border-r border-[var(--border)] p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Key Depressions</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">
                {typed.length} / {examMode ? '2000' : passage.text.length}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {examMode ? 'Time Left' : 'Accuracy'}
              </div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">
                {examMode ? `${mm}:${ss}` : accuracyPct}
              </div>
            </div>
          </div>

          {(destFinished || typed.length >= passage.text.length) && typed.length > 0 && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold"
              style={{
                borderColor: errNum <= 5 ? 'var(--success)' : errNum <= 7 ? 'var(--warning)' : 'var(--danger)',
                backgroundColor: errNum <= 5 ? 'var(--success-bg)' : errNum <= 7 ? 'var(--warning-bg)' : 'var(--danger-bg)',
                color: errNum <= 5 ? 'var(--success)' : errNum <= 7 ? 'var(--warning)' : 'var(--danger)',
              }}
            >
              <span>
                Verdict: {errNum <= 5 ? 'QUALIFIED (UR ≤ 5% error threshold)' : errNum <= 7 ? 'QUALIFIED (OBC/EWS ≤ 7% error threshold)' : 'Retry needed (> 7% errors)'} · {wpm} WPM · {accuracyPct} accuracy
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--surface)',
                  color: wpm >= 35 ? 'var(--success)' : wpm >= 27 ? 'var(--warning)' : 'var(--text-muted)',
                }}
              >
                {wpm >= 35 ? 'Exam-Ready Pace' : wpm >= 27 ? 'Target 35+ WPM' : 'Warm-Up Pace'}
              </span>
            </div>
          )}

          <div
            className="rounded-xl border p-4 font-mono text-[13px] leading-relaxed"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text-muted)' }}
            aria-label="DEST reference passage with live character accuracy"
          >
            {passage.text.split('').map((ch, i) => {
              if (i < typed.length) {
                const ok = typed[i] === ch;
                return (
                  <span
                    key={i}
                    style={
                      ok
                        ? { color: 'var(--text)' }
                        : {
                            color: 'var(--danger)',
                            backgroundColor: 'var(--danger-bg)',
                            textDecoration: 'underline',
                            borderRadius: '2px',
                          }
                    }
                  >
                    {ch}
                  </span>
                );
              }
              if (i === typed.length && typed.length > 0 && !destFinished) {
                return (
                  <span
                    key={i}
                    style={{
                      color: 'var(--text)',
                      borderBottom: '2px solid var(--accent)',
                      backgroundColor: 'var(--accent-bg)',
                    }}
                  >
                    {ch}
                  </span>
                );
              }
              return ch;
            })}
          </div>

          <textarea
            rows={5}
            disabled={destFinished}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            aria-label="Type passage here"
            placeholder="Start typing the passage above to measure WPM, key depressions, and SSC error percentage…"
            value={typed}
            onChange={(e) => {
              const val = e.target.value;
              if (!destStart && val.length > 0) {
                setDestStart(Date.now());
                setDestEnd(null);
                if (examMode) setDestRunning(true);
              }
              setTyped(val);
              if (!destFinished && val.length >= passage.text.length) {
                setDestEnd(Date.now());
                setDestRunning(false);
                setDestFinished(true);
              }
            }}
            className="input-studio w-full p-3 font-mono text-[13px] leading-relaxed disabled:opacity-60"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => resetDest(passageIdx)}
              className="btn-subtle inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold xl:min-h-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Passage
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
