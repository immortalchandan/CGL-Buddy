import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/** Calm floating back-to-top pill shown only after scrolling deep down long lists. */
export function ScrollTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 560);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Scroll back to top"
      title="Back to top"
      className="no-print reveal-pop topbar-glass fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold shadow-lg transition-transform hover:-translate-y-0.5 lg:bottom-5 lg:right-5"
      style={{
        borderColor: 'var(--border-strong)',
        color: 'var(--text)',
        boxShadow: 'var(--shadow-hover)',
      }}
    >
      <ArrowUp className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
      <span className="hidden sm:inline">Top</span>
    </button>
  );
}
