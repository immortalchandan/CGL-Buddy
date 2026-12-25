import { renderMathText } from '@/lib/mathFormat';

const LABEL_MAP: ReadonlyArray<{ prefix: string; label: string; color: string; tint: string }> = [
  { prefix: 'Concept:', label: 'Concept', color: 'var(--accent)', tint: 'rgba(129, 140, 248, 0.08)' },
  { prefix: 'Step-by-Step:', label: 'Step-by-step', color: 'var(--text)', tint: 'transparent' },
  { prefix: 'Exam Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'rgba(16, 185, 129, 0.10)' },
  { prefix: 'Shortcut:', label: 'Shortcut', color: 'var(--success)', tint: 'rgba(16, 185, 129, 0.10)' },
  { prefix: 'Common Trap:', label: 'Common trap', color: 'var(--warning)', tint: 'rgba(245, 158, 11, 0.09)' },
];

/** Renders structured beginner-friendly solutions cleanly with scannable left accents and lifted Shortcut callout. */
export function SolutionCard({ sol, shortcut }: { sol?: string; shortcut?: string }) {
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

  return (
    <div
      className="mt-2.5 max-w-[74ch] space-y-2 rounded-[12px] border p-3.5 text-[13px] leading-[1.65]"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
    >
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
                ? 'rgba(16, 185, 129, 0.24)'
                : isTrap
                  ? 'rgba(245, 158, 11, 0.22)'
                  : 'transparent',
              boxShadow: blk.color ? `inset 2.5px 0 0 ${blk.color}` : 'none',
            }}
          >
            {blk.label ? (
              <>
                <span className="font-semibold" style={{ color: blk.color }}>
                  {blk.label}:{' '}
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
            backgroundColor: 'rgba(16, 185, 129, 0.10)',
            borderColor: 'rgba(16, 185, 129, 0.24)',
            boxShadow: 'inset 2.5px 0 0 var(--success)',
          }}
        >
          <span className="font-semibold" style={{ color: 'var(--success)' }}>
            Shortcut:{' '}
          </span>
          <span style={{ color: 'var(--text)' }}>{renderMathText(shortcut)}</span>
        </div>
      )}
    </div>
  );
}
