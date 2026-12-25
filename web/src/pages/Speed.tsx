import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

type DrillMode = 'mix' | 'squares' | 'cubes' | 'tables' | 'fractions' | 'roots';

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
  ['1/7', 14.28], ['1/8', 12.5], ['1/9', 11.11], ['1/11', 9.09], ['1/12', 8.33],
  ['2/3', 66.67], ['3/4', 75], ['3/8', 37.5], ['5/8', 62.5], ['7/8', 87.5],
  ['2/7', 28.56], ['3/7', 42.84], ['5/6', 83.33], ['4/9', 44.44], ['5/12', 41.67],
];

function genMathQ(mode: DrillMode): { prompt: string; answer: number; tolerance?: number; hint?: string } {
  const actual: DrillMode =
    mode === 'mix'
      ? (['squares', 'cubes', 'tables', 'fractions', 'roots'][Math.floor(Math.random() * 5)] as DrillMode)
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
  // roots (perfect squares 121..1600)
  const r = 11 + Math.floor(Math.random() * 30);
  return { prompt: `√${r * r} = ?`, answer: r };
}

export function SpeedPage() {
  const { gymBestQpm = 0, setGymBestQpm } = useAppStore();
  const [tab, setTab] = useState<'calc' | 'dest'>('calc');
  const [drillMode, setDrillMode] = useState<DrillMode>('mix');

  // 60s Calc Blitz state
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [attempted, setAttempted] = useState(0);
  const [combo, setCombo] = useState(0);
  const [curQ, setCurQ] = useState(() => genMathQ('mix'));
  const [inp, setInp] = useState('');
  const [lastMsg, setLastMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // DEST Exam Mode state
  const [passageIdx, setPassageIdx] = useState(0);
  const [examMode, setExamMode] = useState(false);
  const [destTimeLeft, setDestTimeLeft] = useState(15 * 60);
  const [destRunning, setDestRunning] = useState(false);
  const [typed, setTyped] = useState('');
  const [destStart, setDestStart] = useState<number | null>(null);
  const [destFinished, setDestFinished] = useState(false);

  const passage = DEST_PASSAGES[passageIdx];

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setRunning(false);
          setScore((sc) => {
            setGymBestQpm(sc);
            return sc;
          });
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, setGymBestQpm]);

  useEffect(() => {
    if (!destRunning || destFinished) return;
    const id = window.setInterval(() => {
      setDestTimeLeft((t) => {
        if (t <= 1) {
          setDestRunning(false);
          setDestFinished(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [destRunning, destFinished]);

  function startBlitz() {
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
    } else {
      setCombo(0);
      setLastMsg(`Missed (ans: ${curQ.answer})`);
    }
    setInp('');
    setCurQ(genMathQ(drillMode));
  }

  function resetDest(nextIdx = passageIdx) {
    setPassageIdx(nextIdx);
    setTyped('');
    setDestStart(null);
    setDestTimeLeft(15 * 60);
    setDestRunning(false);
    setDestFinished(false);
  }

  // DEST metrics
  const destWords = typed.trim() ? typed.trim().split(/\s+/).length : 0;
  const elapsedMin = destStart ? Math.max(0.05, (Date.now() - destStart) / 60000) : 0;
  const wpm = elapsedMin > 0 ? Math.round(destWords / elapsedMin) : 0;
  let errors = 0;
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] !== passage.text[i]) errors++;
  }
  const errNum = typed.length > 0 ? (errors / typed.length) * 100 : 0;
  const errPct = errNum.toFixed(1);
  const accuracyPct = typed.length > 0 ? Math.max(0, 100 - errNum).toFixed(1) : '100.0';
  const mm = String(Math.floor(destTimeLeft / 60)).padStart(2, '0');
  const ss = String(destTimeLeft % 60).padStart(2, '0');
  const calcAcc = attempted > 0 ? Math.round((score / attempted) * 100) : 0;

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Speed &amp; Skills</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            SSC calculation drills and Tier-2 DEST typing exam simulator.
          </p>
        </div>

        <div
          className="inline-flex gap-1 rounded-xl border p-1"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          role="tablist"
        >
          {([
            ['calc', '60s Calc Blitz'],
            ['dest', 'Typing (DEST)'],
          ] as const).map(([key, label]) => {
            const on = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(key)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: on ? 'var(--cta-bg)' : 'transparent',
                  color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'calc' && (
        <section className="studio-card mx-auto max-w-[580px] space-y-5 p-6 text-center">
          <div className="flex flex-wrap justify-center gap-1.5" role="group" aria-label="Drill category">
            {([
              ['mix', 'All Mix'],
              ['squares', 'Squares'],
              ['cubes', 'Cubes'],
              ['tables', 'Tables'],
              ['fractions', 'Frac ↔ %'],
              ['roots', 'Roots'],
            ] as const).map(([id, label]) => {
              const on = drillMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setDrillMode(id);
                    setCurQ(genMathQ(id));
                  }}
                  className="rounded-full border px-2.5 py-1 text-[11.5px] font-semibold disabled:opacity-50"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--bg)',
                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Time</div>
              <div className="tabular-nums mt-0.5 text-xl font-bold">{timeLeft}s</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Score</div>
              <div className="tabular-nums mt-0.5 text-xl font-bold">{score}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Best</div>
              <div className="tabular-nums mt-0.5 text-xl font-bold">{gymBestQpm}</div>
            </div>
          </div>

          {running ? (
            <form onSubmit={submitCalc} className="space-y-4">
              <div className="tabular-nums text-3xl font-bold tracking-tight sm:text-4xl">
                {curQ.prompt}
              </div>
              {curQ.hint && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{curQ.hint}</div>
              )}
              <input
                ref={inputRef}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Calculation answer"
                value={inp}
                onChange={(e) => setInp(e.target.value)}
                placeholder="Type answer & press Enter"
                className="input-studio mx-auto block w-full max-w-xs py-3 text-center text-lg font-bold tabular-nums"
              />
              <div className="flex items-center justify-center gap-3 text-xs">
                {combo >= 2 && <span style={{ color: 'var(--warning)', fontWeight: 700 }}>{combo} streak!</span>}
                {lastMsg && <span style={{ color: 'var(--text-secondary)' }}>{lastMsg}</span>}
              </div>
            </form>
          ) : (
            <div className="space-y-3 py-2">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                {timeLeft === 0
                  ? `Time up! ${score} / ${attempted} right (${calcAcc}% accuracy) in 60s.`
                  : 'Master squares (1–50), cubes (1–20), tables (12–29), fraction-%, and roots.'}
              </p>
              <button
                type="button"
                onClick={startBlitz}
                className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-6 py-2.5 text-sm font-semibold"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {timeLeft === 0 ? 'Play Again' : 'Start 60s Blitz'}
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'dest' && (
        <section className="studio-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="Select DEST passage"
              value={passageIdx}
              onChange={(e) => resetDest(Number(e.target.value))}
              className="input-studio px-3 py-1.5 text-xs"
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

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Speed</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{wpm} WPM</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Error %</div>
              <div
                className="tabular-nums mt-0.5 text-lg font-bold"
                style={{ color: errNum <= 5 ? 'var(--success)' : errNum <= 7 ? 'var(--warning)' : 'var(--danger)' }}
              >
                {errPct}%
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Key Depressions</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">
                {typed.length} / {examMode ? '2000' : passage.text.length}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {examMode ? 'Time Left' : 'Accuracy'}
              </div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">
                {examMode ? `${mm}:${ss}` : `${accuracyPct}%`}
              </div>
            </div>
          </div>

          {(destFinished || typed.length >= passage.text.length) && typed.length > 0 && (
            <div
              className="rounded-xl border px-4 py-2.5 text-xs font-semibold"
              style={{
                borderColor: errNum <= 5 ? 'var(--success)' : errNum <= 7 ? 'var(--warning)' : 'var(--danger)',
                backgroundColor: errNum <= 5 ? 'rgba(16,185,129,0.10)' : 'rgba(245,158,11,0.10)',
                color: errNum <= 5 ? 'var(--success)' : errNum <= 7 ? 'var(--warning)' : 'var(--danger)',
              }}
            >
              Verdict: {errNum <= 5 ? 'QUALIFIED (UR ≤ 5% error threshold)' : errNum <= 7 ? 'QUALIFIED (OBC/EWS ≤ 7% error threshold)' : 'Retry needed (> 7% errors)'} · {wpm} WPM · {accuracyPct}% accuracy
            </div>
          )}

          <div
            className="rounded-xl border p-4 font-mono text-[13px] leading-relaxed"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}
          >
            {passage.text}
          </div>

          <textarea
            rows={5}
            disabled={destFinished}
            aria-label="Type passage here"
            placeholder="Start typing the passage above to measure WPM, key depressions, and SSC error percentage…"
            value={typed}
            onChange={(e) => {
              if (!destStart) {
                setDestStart(Date.now());
                if (examMode) setDestRunning(true);
              }
              setTyped(e.target.value);
            }}
            className="input-studio w-full p-3 font-mono text-[13px] leading-relaxed disabled:opacity-60"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => resetDest(passageIdx)}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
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
