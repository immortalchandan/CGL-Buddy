interface PlaceholderProps {
  title: string;
  phase: string;
  summary: string;
  items: string[];
}

function PhasePage({ title, phase, summary, items }: PlaceholderProps) {
  return (
    <div className="page-enter space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {summary}
        </p>
      </div>
      <section className="studio-card space-y-3 p-5 sm:p-6">
        <span
          className="inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)', backgroundColor: 'var(--accent-bg)' }}
        >
          {phase}
        </span>
        <ul className="space-y-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {items.map((it) => (
            <li key={it} className="flex items-start gap-2">
              <span style={{ color: 'var(--accent)' }}>•</span>
              <span>{it}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function PracticePage() {
  return (
    <PhasePage
      title="Topic Practice"
      phase="Phase 2 — Lazy JSON Question Banks"
      summary="Ultra-clean chapter practice with zero clutter, instant above-the-fold options, and an end-of-session summary card."
      items={[
        'Extract Aditya Ranjan Quant (26 chapters) & Pinnacle (1,190 Variety Qs) intact as lazy-loaded JSON',
        'Single calm question card: stem + 4 full-width options + optional Hint/Star',
        'End-of-session summary card with accuracy, avg pace, and 1-tap Retry Wrong Qs',
      ]}
    />
  );
}

export function SpeedPage() {
  return (
    <PhasePage
      title="Speed & Skills"
      phase="Phase 4 — Drills"
      summary="Focused 60-second calc blitz, DEST typing audit, and Tier-2 Computer drills."
      items={[
        'Single-focus Speed Math blitz with live combo meter',
        'Official SSC DEST typing accuracy & WPM grader',
        'RC, Cloze, PQRS & MS Excel 365 rapid sprints',
      ]}
    />
  );
}

export function VaultPage() {
  return (
    <PhasePage
      title="PYQs & Formulas"
      phase="Phase 4 — Reference Vault"
      summary="Fast searchable PYQ bank with subject color accents, clean formula cards, and live GS news."
      items={[
        'Virtualized PYQ list with instant keyword, year, tier & subject filters',
        'Clean Formula Sheet cards with high-contrast Drill Pattern CTAs',
        'Unified GS News switcher (Current Affairs Feed | Static GK Deck)',
      ]}
    />
  );
}

export function MistakesPage() {
  return (
    <PhasePage
      title="Mistake Vault"
      phase="Phase 4 — Spaced Revision"
      summary="Automatic spaced repetition for wrong answers and starred PYQs."
      items={[
        'Calm Zero-Debt empty state when caught up',
        'Sub-tabs: Mistakes | Starred PYQs',
        '1-tap re-attempt queue synced to Supabase',
      ]}
    />
  );
}

export function OwsPage() {
  return (
    <PhasePage
      title="Blackbook OWS"
      phase="Phase 4 — Active Recall"
      summary="One focused vocabulary quiz engine at a time with Box 1–5 Leitner repetition."
      items={[
        'Lazy-loaded BLACKBOOK_OWS_2026 deck (2,033 entries)',
        'Crisp flashcard reveal, pronunciation audio & keyboard shortcuts',
        'Clean sub-tabs: Daily Study | Vocab Vault | Word Bank | Prepositions',
      ]}
    />
  );
}
