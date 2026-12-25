import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Layout } from '@/components/Layout';
import { AuthModal } from '@/components/AuthModal';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ToastHost } from '@/components/ToastHost';
import { Dashboard } from '@/pages/Dashboard';
import { Mocks } from '@/pages/Mocks';
import { PracticePage } from '@/pages/Practice';
import { MistakesPage } from '@/pages/Mistakes';
import { OwsPage } from '@/pages/Ows';
import { SpeedPage } from '@/pages/Speed';
import { VaultPage } from '@/pages/Vault';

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
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="practice" element={<PracticePage />} />
              <Route path="mocks" element={<Mocks />} />
              <Route path="speed" element={<SpeedPage />} />
              <Route path="vault" element={<VaultPage />} />
              <Route path="mistakes" element={<MistakesPage />} />
              <Route path="ows" element={<OwsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <AuthModal />
          <UpdateBanner />
          <ToastHost />
        </HashRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
