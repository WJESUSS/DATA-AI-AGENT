import React from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import { AmbientBackdrop } from './components/layout/AmbientBackdrop';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { NewAnalysisModal } from './components/modals/NewAnalysisModal';
import { ToastContainer } from './components/ui/Primitives';

import { OverviewView } from './components/views/OverviewView';
import { AnalysisWorkspaceView } from './components/views/AnalysisWorkspaceView';
import { ImportDataView } from './components/views/ImportDataView';
import { DataExplorerView } from './components/views/DataExplorerView';
import { DatabaseView } from './components/views/DatabaseView';
import { ChatView } from './components/views/ChatView';
import { AnalysisProcessView } from './components/views/AnalysisProcessView';
import { SqlView } from './components/views/SqlView';
import { PythonView } from './components/views/PythonView';
import { DashboardsView } from './components/views/DashboardsView';
import { ReportsView } from './components/views/ReportsView';
import { MultiAiView } from './components/views/MultiAiView';
import { HistoryView } from './components/views/HistoryView';
import { SettingsView } from './components/views/SettingsView';
import { AICenterView } from './components/views/AICenterView';
import { AIConfigView } from './components/views/AIConfigView';

const WorkspaceContent: React.FC = () => {
  const { activeRoute, toasts, dismissToast } = usePlatform();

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
      case 'multi_ai':
        return <MultiAiView />;
      case 'history':
        return <HistoryView />;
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
      <AmbientBackdrop />
      <Sidebar />
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <Header />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeRoute}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {renderView()}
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
    <MotionConfig reducedMotion="user">
      <PlatformProvider>
        <WorkspaceContent />
      </PlatformProvider>
    </MotionConfig>
  );
}
