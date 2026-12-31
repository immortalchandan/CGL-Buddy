import { Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Layout } from '@/components/Layout';
import { AuthGate } from '@/components/AuthGate';
import { useAppStore } from '@/store/useAppStore';
import { FriendInviteHost } from '@/components/FriendInviteHost';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ToastHost } from '@/components/ToastHost';
import { lazyWithRetry } from '@/lib/appRefresh';
import { Dashboard } from '@/pages/Dashboard';

const Mocks = lazyWithRetry(() => import('@/pages/Mocks').then((m) => ({ default: m.Mocks })));
const PracticePage = lazyWithRetry(() => import('@/pages/Practice').then((m) => ({ default: m.PracticePage })));
const SpeedPage = lazyWithRetry(() => import('@/pages/Speed').then((m) => ({ default: m.SpeedPage })));
const VaultPage = lazyWithRetry(() => import('@/pages/Vault').then((m) => ({ default: m.VaultPage })));
const MistakesPage = lazyWithRetry(() => import('@/pages/Mistakes').then((m) => ({ default: m.MistakesPage })));
const OwsPage = lazyWithRetry(() => import('@/pages/Ows').then((m) => ({ default: m.OwsPage })));
const QuantPlanPage = lazyWithRetry(() => import('@/pages/QuantPlan').then((m) => ({ default: m.QuantPlanPage })));
const MathsRevisionPage = lazyWithRetry(() => import('@/pages/MathsRevision').then((m) => ({ default: m.MathsRevisionPage })));
const WhiteboardPage = lazyWithRetry(() => import('@/pages/Whiteboard').then((m) => ({ default: m.WhiteboardPage })));
const LazyAuthModal = lazyWithRetry(() => import('@/components/AuthModal').then((m) => ({ default: m.AuthModal })));

function LazyAuthModalHost() {
  const open = useAppStore((st) => st.authOpen || st.usernamePromptOpen);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <LazyAuthModal />
    </Suspense>
  );
}

function RouteFallback() {
  return (
    <div className="skeleton-handoff space-y-4 py-2" aria-busy="true" aria-label="Loading view">
      <div className="skeleton h-10 w-56" />
      <div className="skeleton h-32 w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="skeleton h-24 w-full" />
        <div className="skeleton h-24 w-full" />
      </div>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function BoardRoomRedirect() {
  const { roomId } = useParams();
  return <Navigate to={roomId ? `/board?room=${encodeURIComponent(roomId)}` : '/board'} replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <HashRouter>
          <AuthGate>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="board" element={<Suspense fallback={<RouteFallback />}><WhiteboardPage /></Suspense>} />
                <Route path="board/:roomId" element={<BoardRoomRedirect />} />
                <Route element={<Layout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="maths-revision" element={<Suspense fallback={<RouteFallback />}><MathsRevisionPage /></Suspense>} />
                  <Route path="algebra-revision" element={<Suspense fallback={<RouteFallback />}><MathsRevisionPage defaultCh={16} /></Suspense>} />
                  <Route path="practice" element={<Suspense fallback={<RouteFallback />}><PracticePage /></Suspense>} />
                  <Route path="mocks" element={<Suspense fallback={<RouteFallback />}><Mocks /></Suspense>} />
                  <Route path="speed" element={<Suspense fallback={<RouteFallback />}><SpeedPage /></Suspense>} />
                  <Route path="vault" element={<Suspense fallback={<RouteFallback />}><VaultPage /></Suspense>} />
                  <Route path="mistakes" element={<Suspense fallback={<RouteFallback />}><MistakesPage /></Suspense>} />
                  <Route path="ows" element={<Suspense fallback={<RouteFallback />}><OwsPage /></Suspense>} />
                  <Route path="quant-plan" element={<Suspense fallback={<RouteFallback />}><QuantPlanPage /></Suspense>} />
                  <Route path="gs-plan" element={<Suspense fallback={<RouteFallback />}><QuantPlanPage defaultTab="gs" /></Suspense>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
            <LazyAuthModalHost />
            <FriendInviteHost />
          </AuthGate>
          <ToastHost />
          <UpdateBanner />
        </HashRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
