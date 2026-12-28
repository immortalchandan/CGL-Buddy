import { Suspense, lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Layout } from '@/components/Layout';
import { AuthModal } from '@/components/AuthModal';
import { FriendInviteHost } from '@/components/FriendInviteHost';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ToastHost } from '@/components/ToastHost';
import { Dashboard } from '@/pages/Dashboard';

const Mocks = lazy(() => import('@/pages/Mocks').then((m) => ({ default: m.Mocks })));
const PracticePage = lazy(() => import('@/pages/Practice').then((m) => ({ default: m.PracticePage })));
const SpeedPage = lazy(() => import('@/pages/Speed').then((m) => ({ default: m.SpeedPage })));
const VaultPage = lazy(() => import('@/pages/Vault').then((m) => ({ default: m.VaultPage })));
const MistakesPage = lazy(() => import('@/pages/Mistakes').then((m) => ({ default: m.MistakesPage })));
const OwsPage = lazy(() => import('@/pages/Ows').then((m) => ({ default: m.OwsPage })));
const QuantPlanPage = lazy(() => import('@/pages/QuantPlan').then((m) => ({ default: m.QuantPlanPage })));
const WhiteboardPage = lazy(() => import('@/pages/Whiteboard').then((m) => ({ default: m.WhiteboardPage })));

function RouteFallback() {
  return (
    <div className="space-y-4 py-2" aria-busy="true" aria-label="Loading view">
      <div className="skeleton h-10 w-56" />
      <div className="skeleton h-32 w-full" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <HashRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="board" element={<Suspense fallback={<RouteFallback />}><WhiteboardPage /></Suspense>} />
              <Route element={<Layout />}>
                <Route index element={<Dashboard />} />
                <Route path="practice" element={<Suspense fallback={<RouteFallback />}><PracticePage /></Suspense>} />
                <Route path="mocks" element={<Suspense fallback={<RouteFallback />}><Mocks /></Suspense>} />
                <Route path="speed" element={<Suspense fallback={<RouteFallback />}><SpeedPage /></Suspense>} />
                <Route path="vault" element={<Suspense fallback={<RouteFallback />}><VaultPage /></Suspense>} />
                <Route path="mistakes" element={<Suspense fallback={<RouteFallback />}><MistakesPage /></Suspense>} />
                <Route path="ows" element={<Suspense fallback={<RouteFallback />}><OwsPage /></Suspense>} />
                <Route path="quant-plan" element={<Suspense fallback={<RouteFallback />}><QuantPlanPage /></Suspense>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
          <AuthModal />
          <FriendInviteHost />
          <UpdateBanner />
          <ToastHost />
        </HashRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
