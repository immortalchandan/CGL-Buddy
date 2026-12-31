import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Layers } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export function AlgebraRevisionPage() {
  const navigate = useNavigate();
  const theme = useAppStore((s) => s.theme);
  const iframeTheme = theme === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    document.title = 'Algebra Revision — CGL-Buddy';
  }, []);

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <header
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="btn-subtle inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold tracking-tight">Algebra Revision</h1>
            <p className="hidden truncate text-[10.5px] sm:block" style={{ color: 'var(--text-muted)' }}>
              14 Chapters · Rishtedaar Calculator · 20 Flashcards · 10-Q Drill
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate('/practice?subject=Quant&topic=Algebra&book=pyq2526')}
            className="btn-cta inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Practice Qs</span>
          </button>
          <a
            href={`./algebra-revision.html#theme=${iframeTheme}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Algebra Revision in new tab"
            title="Open standalone tab"
            className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </header>

      <iframe
        title="Complete Algebra Revision — 14 Chapters"
        src={`./algebra-revision.html#theme=${iframeTheme}`}
        className="w-full flex-1 border-0"
      />
    </div>
  );
}
