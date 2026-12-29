import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './state/ThemeContext';
import { ApiProvider } from './state/ApiContext';
import { ToastProvider } from './components/ui/Toast';
import { AppShell } from './components/shell/AppShell';
import { OverviewView } from './views/OverviewView';
import { HousesView } from './views/HousesView';
import { KnowledgeExplorerView } from './views/KnowledgeExplorerView';
import { ClientsView } from './views/ClientsView';
import { AgentsView } from './views/AgentsView';
import { ActivityView } from './views/ActivityView';
import { AccessView } from './views/AccessView';
import { SettingsView } from './views/SettingsView';
import { OnboardingView } from './views/OnboardingView';
import { LoginView } from './views/LoginView';
import { DeviceApprovalView } from './views/DeviceApprovalView';

const defaultQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to="/overview" replace />} />
        <Route path="/overview" element={<OverviewView />} />
        <Route path="/houses" element={<HousesView />} />
        <Route path="/houses/:houseAlias" element={<KnowledgeExplorerView />} />
        <Route
          path="/houses/:houseAlias/stacks/:stackAlias"
          element={<KnowledgeExplorerView />}
        />
        <Route
          path="/houses/:houseAlias/stacks/:stackAlias/chips/:chipAlias"
          element={<KnowledgeExplorerView />}
        />
        <Route
          path="/houses/:houseAlias/stacks/:stackAlias/chips/:chipAlias/revisions"
          element={<KnowledgeExplorerView initialTab="revisions" />}
        />
        <Route path="/clients" element={<ClientsView />} />
        <Route path="/agents" element={<AgentsView />} />
        <Route path="/activity" element={<ActivityView />} />
        <Route path="/access" element={<AccessView />} />
        <Route path="/settings" element={<SettingsView />} />
        <Route path="/onboarding" element={<OnboardingView />} />
        <Route path="/login" element={<LoginView />} />
        <Route path="/device" element={<DeviceApprovalView />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={defaultQueryClient}>
      <ThemeProvider>
        <ApiProvider>
          <ToastProvider>
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </ApiProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
