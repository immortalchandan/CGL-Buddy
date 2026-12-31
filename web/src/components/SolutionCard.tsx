import { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { copyTextSafe } from '@/lib/appRefresh';
import { renderMathText } from '@/lib/mathFormat';

const LABEL_MAP: ReadonlyArray<{ prefix: string; label: string; color: string; tint: string }> = [
  { prefix: 'Concept:', label: 'Concept', color: 'var(--accent)', tint: 'var(--accent-bg)' },
  { prefix: 'Approach:', label: 'Approach', color: 'var(--accent)', tint: 'var(--accent-bg)' },
  { prefix: 'Formula:', label: 'Formula', color: 'var(--accent)', tint: 'var(--accent-bg)' },
  { prefix: 'Method:', label: 'Method', color: 'var(--text)', tint: 'transparent' },
  { prefix: 'Given:', label: 'Given', color: 'var(--text-secondary)', tint: 'transparent' },
  { prefix: 'Step-by-Step:', label: 'Step-by-step', color: 'var(--text)', tint: 'transparent' },
  { prefix: 'Exam Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'var(--success-bg)' },
  { prefix: 'Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'var(--success-bg)' },
  { prefix: 'Common Trap:', label: 'Common trap', color: 'var(--warning)', tint: 'var(--warning-bg)' },
  { prefix: 'Note:', label: 'Note', color: 'var(--warning)', tint: 'var(--warning-bg)' },
];

type Block = {
  label?: string;
  stepNum?: string;
  color?: string;
  tint?: string;
  body: string;
};

/** Editorial explanation card with left-accented sections, circular step markers, theme-safe tints, and header copy button. */
export function SolutionCard({ sol, shortcut }: { sol?: string; shortcut?: string }) {
  const [copied, setCopied] = useState(false);
  const cleanSol = String(sol ?? '').trim();
  if (!cleanSol && !shortcut) return null;

  const hasEmbeddedShortcut = /(?:Exam\s+)?Shortcut:/i.test(cleanSol);
  const showStandaloneShortcut = Boolean(shortcut) && !hasEmbeddedShortcut;

  const lines = cleanSol
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const structuredBlocks: Block[] = [];
  for (const line of lines) {
    const stepMatch = /^Step\s+(\d+)\s*[:.)-]?\s*(.*)$/i.exec(line);
    if (stepMatch) {
      structuredBlocks.push({
        stepNum: stepMatch[1],
        body: stepMatch[2].trim(),
      });
      continue;
    }
    const match = LABEL_MAP.find((m) => line.startsWith(m.prefix));
    if (match) {
      structuredBlocks.push({
        label: match.label,
        color: match.color,
        tint: match.tint,
        body: line.slice(match.prefix.length).trim(),
      });
    } else if (structuredBlocks.length > 0) {
      structuredBlocks[structuredBlocks.length - 1].body += `\n${line}`;
    } else {
      structuredBlocks.push({ body: line });
    }
  }

  const handleCopy = async () => {
    const parts: string[] = [];
    if (cleanSol) parts.push(cleanSol);
    if (showStandaloneShortcut && shortcut) parts.push(`Shortcut: ${shortcut}`);
    const payload = parts.join('\n\n').trim();
    if (!payload) return;
    if (await copyTextSafe(payload)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div
      className="solution-reveal mt-3 w-full overflow-hidden rounded-[12px] border"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
    >
      {/* Slim editorial header */}
      <div
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2 sm:px-4"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            Explanation
          </span>
          {(hasEmbeddedShortcut || showStandaloneShortcut) && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Shortcut included
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? 'Solution copied' : 'Copy solution'}
          title={copied ? 'Copied!' : 'Copy solution'}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors"
          style={{
            borderColor: copied ? 'var(--success-border)' : 'var(--border)',
            backgroundColor: copied ? 'var(--success-bg)' : 'var(--surface-2)',
            color: copied ? 'var(--success)' : 'var(--text-secondary)',
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Editorial body */}
      <div className="editorial-measure space-y-2.5 p-3.5 text-[14px] leading-[1.72] sm:p-4">
        {structuredBlocks.map((blk, i) => {
          if (blk.stepNum) {
            return (
              <div key={i} className="flex items-start gap-2.5 whitespace-pre-line py-0.5">
                <span
                  className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums"
                  style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                >
                  {blk.stepNum}
                </span>
                <span className="min-w-0 flex-1" style={{ color: 'var(--text-secondary)' }}>
                  {renderMathText(blk.body)}
                </span>
              </div>
            );
          }

          const isShortcut = blk.label === 'Shortcut';
          const isTrap = blk.label === 'Common trap' || blk.label === 'Note';
          const hasTint = Boolean(blk.tint && blk.tint !== 'transparent');

          return (
            <div
              key={i}
              className="whitespace-pre-line rounded-[9px] px-3 py-2"
              style={{
                backgroundColor: hasTint ? blk.tint : 'transparent',
                borderLeft: blk.color ? `2.5px solid ${blk.color}` : undefined,
              }}
            >
              {blk.label ? (
                <div className="space-y-0.5">
                  <div
                    className="text-[11.5px] font-semibold"
                    style={{ color: blk.color ?? 'var(--text)' }}
                  >
                    {blk.label}
                  </div>
                  <div style={{ color: isShortcut || isTrap ? 'var(--text)' : 'var(--text-secondary)' }}>
                    {renderMathText(blk.body)}
                  </div>
                </div>
              ) : (
                <span style={{ color: 'var(--text-secondary)' }}>{renderMathText(blk.body)}</span>
              )}
            </div>
          );
        })}

        {showStandaloneShortcut && shortcut && (
          <div
            className="whitespace-pre-line rounded-[9px] px-3 py-2"
            style={{
              backgroundColor: 'var(--success-bg)',
              borderLeft: '2.5px solid var(--success)',
            }}
          >
            <div className="space-y-0.5">
              <div className="text-[11.5px] font-semibold" style={{ color: 'var(--success)' }}>
                Shortcut
              </div>
              <div style={{ color: 'var(--text)' }}>{renderMathText(shortcut)}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
