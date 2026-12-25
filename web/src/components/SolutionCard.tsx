import { renderMathText } from '@/lib/mathFormat';

const LABEL_MAP: ReadonlyArray<{ prefix: string; label: string; color: string }> = [
  { prefix: 'Concept:', label: 'Concept', color: 'var(--accent)' },
  { prefix: 'Step-by-Step:', label: 'Step-by-Step', color: 'var(--text)' },
  { prefix: 'Exam Shortcut:', label: 'Shortcut', color: 'var(--success)' },
  { prefix: 'Shortcut:', label: 'Shortcut', color: 'var(--success)' },
  { prefix: 'Common Trap:', label: 'Common Trap', color: 'var(--warning)' },
];

/** Renders structured beginner-friendly solutions cleanly (Concept → Step-by-Step → Shortcut → Common Trap). */
export function SolutionCard({ sol, shortcut }: { sol?: string; shortcut?: string }) {
  const cleanSol = String(sol ?? '').trim();
  if (!cleanSol && !shortcut) return null;

  const lines = cleanSol
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const structuredBlocks: Array<{ label?: string; color?: string; body: string }> = [];
  for (const line of lines) {
    const match = LABEL_MAP.find((m) => line.startsWith(m.prefix));
    if (match) {
      structuredBlocks.push({
        label: match.label,
        color: match.color,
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
      className="mt-2 space-y-2 rounded-lg border p-3 text-[12.5px] leading-relaxed"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
    >
      {structuredBlocks.map((blk, i) => (
        <div key={i} className="whitespace-pre-line">
          {blk.label ? (
            <>
              <span className="font-bold" style={{ color: blk.color }}>
                {blk.label}:{' '}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>{renderMathText(blk.body)}</span>
            </>
          ) : (
            <span style={{ color: 'var(--text-secondary)' }}>{renderMathText(blk.body)}</span>
          )}
        </div>
      ))}
      {shortcut && !cleanSol.includes('Shortcut:') && (
        <div>
          <span className="font-bold" style={{ color: 'var(--success)' }}>
            Shortcut:{' '}
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>{renderMathText(shortcut)}</span>
        </div>
      )}
    </div>
  );
}
