import React, { Suspense, useEffect } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import { AuthProvider } from './context/AuthContext';
import { AmbientBackdrop } from './components/layout/AmbientBackdrop';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { NewAnalysisModal } from './components/modals/NewAnalysisModal';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Panel, SkeletonLine, ToastContainer } from './components/ui/Primitives';
import { lazyWithRetry } from './utils/lazyWithRetry';

const OverviewView = lazyWithRetry(() =>
  import('./components/views/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const AnalysisWorkspaceView = lazyWithRetry(() =>
  import('./components/views/AnalysisWorkspaceView').then((m) => ({ default: m.AnalysisWorkspaceView }))
);
const ImportDataView = lazyWithRetry(() =>
  import('./components/views/ImportDataView').then((m) => ({ default: m.ImportDataView }))
);
const DataExplorerView = lazyWithRetry(() =>
  import('./components/views/DataExplorerView').then((m) => ({ default: m.DataExplorerView }))
);
const DatabaseView = lazyWithRetry(() =>
  import('./components/views/DatabaseView').then((m) => ({ default: m.DatabaseView }))
);
const ChatView = lazyWithRetry(() =>
  import('./components/views/ChatView').then((m) => ({ default: m.ChatView }))
);
const AnalysisProcessView = lazyWithRetry(() =>
  import('./components/views/AnalysisProcessView').then((m) => ({ default: m.AnalysisProcessView }))
);
const SqlView = lazyWithRetry(() =>
  import('./components/views/SqlView').then((m) => ({ default: m.SqlView }))
);
const PythonView = lazyWithRetry(() =>
  import('./components/views/PythonView').then((m) => ({ default: m.PythonView }))
);
const DashboardsView = lazyWithRetry(() =>
  import('./components/views/DashboardsView').then((m) => ({ default: m.DashboardsView }))
);
const ReportsView = lazyWithRetry(() =>
  import('./components/views/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const HistoryView = lazyWithRetry(() =>
  import('./components/views/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AICenterView = lazyWithRetry(() =>
  import('./components/views/AICenterView').then((m) => ({ default: m.AICenterView }))
);
const AIConfigView = lazyWithRetry(() =>
  import('./components/views/AIConfigView').then((m) => ({ default: m.AIConfigView }))
);

const ViewFallback: React.FC = () => (
  <div className="space-y-4">
    <div className="space-y-2 pb-4 border-b border-line">
      <SkeletonLine className="h-7 w-56" />
      <SkeletonLine className="h-4 w-96 max-w-full" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <Panel key={i} className="p-5 space-y-3">
          <SkeletonLine className="h-4 w-28" />
          <SkeletonLine className="h-8 w-20" />
          <SkeletonLine className="h-3 w-36" />
        </Panel>
      ))}
    </div>
  </div>
);

const WorkspaceContent: React.FC = () => {
  const { activeRoute, toasts, dismissToast } = usePlatform();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeRoute]);

  const renderView = () => {
    switch (activeRoute) {
      case 'overview':
        return <OverviewView />;
      case 'analysis':
        return <AnalysisWorkspaceView />;
      case 'import':
        return <ImportDataView />;
      case 'explorer':
        return <DataExplorerView />;
      case 'database':
        return <DatabaseView />;
      case 'chat':
        return <ChatView />;
      case 'process':
        return <AnalysisProcessView />;
      case 'sql':
        return <SqlView />;
      case 'python':
        return <PythonView />;
      case 'dashboards':
        return <DashboardsView />;
      case 'reports':
        return <ReportsView />;
      case 'history':
        return <HistoryView />;
      case 'multi_ai':
      case 'ai_center':
        return <AICenterView />;
      case 'ai_config':
        return <AIConfigView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <OverviewView />;
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-canvas text-ink flex overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-card focus:text-ink focus:border focus:border-brand-cyan/60 focus:shadow-xl focus:text-sm focus:font-medium"
      >
        Pular para o conteúdo
      </a>
      <AmbientBackdrop />
      <Sidebar />
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <Header />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto focus:outline-none"
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={activeRoute === 'multi_ai' ? 'ai_center' : activeRoute}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <ErrorBoundary
                key={activeRoute === 'multi_ai' ? 'ai_center' : activeRoute}
                variant="inline"
              >
                <Suspense fallback={<ViewFallback />}>{renderView()}</Suspense>
              </ErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <NewAnalysisModal />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <PlatformProvider>
          <AuthProvider>
            <WorkspaceContent />
          </AuthProvider>
        </PlatformProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
