import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

const DEST_PASSAGE =
  "India's digital public infrastructure has transformed how citizens access banking, identity verification, and public welfare services. Through interoperable payment rails and consent-based data sharing, millions of small merchants participate in the formal economy with instant settlement and minimal transaction cost. As adoption deepens across semi-urban and rural districts, cybersecurity awareness and reliable last-mile connectivity remain central to sustaining trust.";

function genMathQ(): { prompt: string; answer: number } {
  const kind = Math.floor(Math.random() * 5);
  if (kind === 0) {
    const a = 12 + Math.floor(Math.random() * 19);
    return { prompt: `${a}² = ?`, answer: a * a };
  }
  if (kind === 1) {
    const a = 11 + Math.floor(Math.random() * 29);
    return { prompt: `${a} × 11 = ?`, answer: a * 11 };
  }
  if (kind === 2) {
    const pct = [10, 15, 20, 25, 30, 40][Math.floor(Math.random() * 6)];
    const base = (2 + Math.floor(Math.random() * 18)) * 20;
    return { prompt: `${pct}% of ${base} = ?`, answer: (pct * base) / 100 };
  }
  if (kind === 3) {
    const a = 24 + Math.floor(Math.random() * 65);
    const b = 17 + Math.floor(Math.random() * 54);
    return { prompt: `${a} + ${b} = ?`, answer: a + b };
  }
  const a = 6 + Math.floor(Math.random() * 14);
  const b = 6 + Math.floor(Math.random() * 9);
  return { prompt: `${a} × ${b} = ?`, answer: a * b };
}

export function SpeedPage() {
  const { gymBestQpm = 0, setGymBestQpm } = useAppStore();
  const [tab, setTab] = useState<'calc' | 'dest'>('calc');

  // 60s Calc Blitz state
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [curQ, setCurQ] = useState(() => genMathQ());
  const [inp, setInp] = useState('');
  const [lastMsg, setLastMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // DEST Typing state
  const [typed, setTyped] = useState('');
  const [destStart, setDestStart] = useState<number | null>(null);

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

  function startBlitz() {
    setScore(0);
    setCombo(0);
    setTimeLeft(60);
    setInp('');
    setLastMsg(null);
    setCurQ(genMathQ());
    setRunning(true);
    setTimeout(() => inputRef.current?.focus(), 40);
  }

  function submitCalc(e: React.FormEvent) {
    e.preventDefault();
    if (!running) return;
    const num = Number(inp.trim());
    if (Number.isNaN(num)) return;
    if (num === curQ.answer) {
      setScore((s) => s + 1);
      setCombo((c) => c + 1);
      setLastMsg('Correct!');
    } else {
      setCombo(0);
      setLastMsg(`Missed (ans: ${curQ.answer})`);
    }
    setInp('');
    setCurQ(genMathQ());
  }

  // DEST metrics
  const destWords = typed.trim() ? typed.trim().split(/\s+/).length : 0;
  const elapsedMin = destStart ? Math.max(0.05, (Date.now() - destStart) / 60000) : 0;
  const wpm = elapsedMin > 0 ? Math.round(destWords / elapsedMin) : 0;
  let errors = 0;
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] !== DEST_PASSAGE[i]) errors++;
  }
  const errPct = typed.length > 0 ? ((errors / typed.length) * 100).toFixed(1) : '0.0';

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Speed &amp; Skills</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Sharp calculation speed and Tier-2 qualifying typing practice.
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
        <section className="studio-card mx-auto max-w-[540px] space-y-5 p-6 text-center">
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
              <input
                ref={inputRef}
                type="number"
                inputMode="numeric"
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
                  ? `Time up! You scored ${score} correct answers in 60 seconds.`
                  : 'Squares, percentages, ×11, and fast mental arithmetic.'}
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
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Speed</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{wpm} WPM</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Error %</div>
              <div
                className="tabular-nums mt-0.5 text-lg font-bold"
                style={{ color: Number(errPct) <= 5 ? 'var(--success)' : 'var(--warning)' }}
              >
                {errPct}%
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Keystrokes</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{typed.length}</div>
            </div>
          </div>

          <div
            className="rounded-xl border p-4 font-mono text-[13px] leading-relaxed"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}
          >
            {DEST_PASSAGE}
          </div>

          <textarea
            rows={4}
            aria-label="Type passage here"
            placeholder="Start typing the passage above to measure WPM and SSC error percentage…"
            value={typed}
            onChange={(e) => {
              if (!destStart) setDestStart(Date.now());
              setTyped(e.target.value);
            }}
            className="input-studio w-full p-3 font-mono text-[13px] leading-relaxed"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { setTyped(''); setDestStart(null); }}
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
