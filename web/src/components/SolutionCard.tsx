import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { renderMathText } from '@/lib/mathFormat';

const LABEL_MAP: ReadonlyArray<{ prefix: string; label: string; color: string; tint: string }> = [
  { prefix: 'Concept:', label: 'Concept', color: 'var(--accent)', tint: 'var(--accent-bg)' },
  { prefix: 'Step-by-Step:', label: 'Step-by-step', color: 'var(--text)', tint: 'transparent' },
  { prefix: 'Exam Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'var(--success-bg)' },
  { prefix: 'Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'var(--success-bg)' },
  { prefix: 'Common Trap:', label: 'Common trap', color: 'var(--warning)', tint: 'var(--warning-bg)' },
];

/** Renders structured beginner-friendly solutions cleanly with theme-tuned tints, left accent bars, and 1-tap copy. */
export function SolutionCard({ sol, shortcut }: { sol?: string; shortcut?: string }) {
  const [copied, setCopied] = useState(false);
  const cleanSol = String(sol ?? '').trim();
  if (!cleanSol && !shortcut) return null;

  const lines = cleanSol
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const structuredBlocks: Array<{ label?: string; color?: string; tint?: string; body: string }> = [];
  for (const line of lines) {
    const match = LABEL_MAP.find((m) => line.startsWith(m.prefix));
    if (match) {
      structuredBlocks.push({
        label: match.label,
        color: match.color,
        tint: match.tint,
        body: line.slice(match.prefix.length).trim(),
      });
    } else if (structuredBlocks.length > 0 && !/^Step\s+\d+:/i.test(line)) {
      structuredBlocks[structuredBlocks.length - 1].body += `\n${line}`;
    } else {
      structuredBlocks.push({ body: line });
    }
  }

  const handleCopy = async () => {
    const parts: string[] = [];
    if (cleanSol) parts.push(cleanSol);
    if (shortcut && !cleanSol.includes('Shortcut:')) parts.push(`Shortcut: ${shortcut}`);
    const payload = parts.join('\n\n').trim();
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="relative mt-2.5 w-full space-y-2 rounded-[12px] border p-3.5 pr-10 text-[13.5px] leading-[2.05] sm:p-4 sm:pr-11 sm:leading-[1.92]"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
    >
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? 'Solution copied' : 'Copy solution'}
        title={copied ? 'Copied!' : 'Copy solution'}
        className="btn-ghost absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-lg border"
        style={{
          borderColor: copied ? 'var(--success-border)' : 'var(--border)',
          backgroundColor: copied ? 'var(--success-bg)' : 'var(--surface-2)',
          color: copied ? 'var(--success)' : 'var(--text-muted)',
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
      {structuredBlocks.map((blk, i) => {
        const isShortcut = blk.label === 'Shortcut';
        const isTrap = blk.label === 'Common trap';
        return (
          <div
            key={i}
            className={`whitespace-pre-line rounded-[8px] px-3 py-2 ${isShortcut || isTrap ? 'border' : ''}`}
            style={{
              backgroundColor: blk.tint && blk.tint !== 'transparent' ? blk.tint : 'transparent',
              borderColor: isShortcut
                ? 'var(--success-border)'
                : isTrap
                  ? 'var(--warning-border)'
                  : 'transparent',
              boxShadow: blk.color ? `inset 2.5px 0 0 ${blk.color}` : 'none',
            }}
          >
            {blk.label ? (
              <>
                <span
                  className={isShortcut ? 'mr-1 inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide' : 'font-semibold'}
                  style={{
                    color: blk.color,
                    backgroundColor: isShortcut ? 'rgba(16,185,129,0.12)' : undefined,
                  }}
                >
                  {isShortcut ? blk.label : `${blk.label}: `}
                </span>
                <span style={{ color: isShortcut ? 'var(--text)' : 'var(--text-secondary)' }}>
                  {renderMathText(blk.body)}
                </span>
              </>
            ) : (
              <span style={{ color: 'var(--text-secondary)' }}>{renderMathText(blk.body)}</span>
            )}
          </div>
        );
      })}
      {shortcut && !cleanSol.includes('Shortcut:') && (
        <div
          className="rounded-[8px] border px-3 py-2"
          style={{
            backgroundColor: 'var(--success-bg)',
            borderColor: 'var(--success-border)',
            boxShadow: 'inset 2.5px 0 0 var(--success)',
          }}
        >
          <span
            className="mr-1.5 inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide"
            style={{ color: 'var(--success)', backgroundColor: 'rgba(16,185,129,0.12)' }}
          >
            Shortcut
          </span>
          <span style={{ color: 'var(--text)' }}>{renderMathText(shortcut)}</span>
        </div>
      )}
    </div>
  );
}
