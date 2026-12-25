import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

/** Graceful app-level error boundary with themed recovery actions. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected UI error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CGL-Buddy runtime boundary:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        className="flex min-h-[100dvh] items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
      >
        <div className="studio-card hero-surface w-full max-w-md space-y-4 p-6 text-center">
          <h1 className="text-lg font-bold tracking-tight">Something interrupted this view</h1>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Your saved progress and mocks are safe in local storage. Reload or return to the Dashboard.
          </p>
          {this.state.message && (
            <pre
              className="max-h-24 overflow-auto rounded-lg border p-2.5 text-left text-[11px]"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--input-bg)', color: 'var(--text-muted)' }}
            >
              {this.state.message}
            </pre>
          )}
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.hash = '#/';
              }}
              className="btn-subtle px-3.5 py-2 text-xs font-semibold"
            >
              Go to Dashboard
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-cta px-4 py-2 text-xs font-semibold"
            >
              Reload app
            </button>
          </div>
        </div>
      </div>
    );
  }
}
