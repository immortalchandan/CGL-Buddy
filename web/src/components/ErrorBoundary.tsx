import { Component, type ErrorInfo, type ReactNode } from 'react';
import { forceRefreshApp, isChunkLoadError, tryAutoRecoverChunkError } from '@/lib/appRefresh';

interface State {
  hasError: boolean;
  message: string;
  isStaleChunk: boolean;
}

/** Graceful app-level error boundary with automatic stale-chunk recovery for iOS/Android PWAs. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '', isStaleChunk: false };

  static getDerivedStateFromError(error: Error): State {
    const stale = isChunkLoadError(error);
    return {
      hasError: true,
      message: error?.message || 'Unexpected UI error.',
      isStaleChunk: stale,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CGL-Buddy runtime boundary:', error, info.componentStack);
    if (isChunkLoadError(error)) {
      tryAutoRecoverChunkError();
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        className="flex min-h-[100dvh] items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
      >
        <div className="studio-card hero-surface w-full max-w-md space-y-4 p-6 text-center">
          <h1 className="text-lg font-semibold tracking-tight">
            {this.state.isStaleChunk ? 'Updating to latest version…' : 'Something interrupted this view'}
          </h1>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {this.state.isStaleChunk
              ? 'A new app update was deployed while this shortcut was open. Your progress is safe — tap Reload to finish updating.'
              : 'Your saved progress and mocks are safe in local storage. Reload or return to the Dashboard.'}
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
                this.setState({ hasError: false, message: '', isStaleChunk: false });
                window.location.hash = '#/';
              }}
              className="btn-subtle px-3.5 py-2 text-xs font-semibold"
            >
              Go to Dashboard
            </button>
            <button
              type="button"
              onClick={() => void forceRefreshApp()}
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
