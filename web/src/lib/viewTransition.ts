/** Runs a state/route update inside View Transitions API when supported & motion allowed. */
export function runViewTransition(cb: () => void): void {
  if (typeof document === 'undefined') {
    cb();
    return;
  }
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const doc = document as Document & {
    startViewTransition?: (update: () => void) => { finished?: Promise<void> };
  };
  if (reduced || typeof doc.startViewTransition !== 'function') {
    cb();
    return;
  }
  try {
    doc.startViewTransition(cb);
  } catch {
    cb();
  }
}
