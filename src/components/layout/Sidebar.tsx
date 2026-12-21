import React from 'react';
import {
  BrainCircuit,
  Database,
  FileBarChart2,
  History,
  LayoutDashboard,
  LayoutGrid,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  SlidersHorizontal,
  Sparkles,
  TableProperties,
  TerminalSquare,
  Upload,
  Workflow,
  X,
  Code2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { NavRoute } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';

export interface NavItemConfig {
  id: NavRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'principal' | 'ferramentas' | 'sistema';
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard, group: 'principal' },
  { id: 'analysis', label: 'Nova análise', icon: Sparkles, group: 'principal' },
  { id: 'import', label: 'Importar dados', icon: Upload, group: 'principal' },
  { id: 'explorer', label: 'Explorador de dados', icon: TableProperties, group: 'principal' },
  { id: 'database', label: 'Banco de dados', icon: Database, group: 'principal' },
  { id: 'chat', label: 'Chat com IA', icon: MessageSquare, group: 'ferramentas' },
  { id: 'ai_center', label: 'Central de IA', icon: BrainCircuit, group: 'ferramentas' },
  { id: 'process', label: 'Processo da análise', icon: Workflow, group: 'ferramentas' },
  { id: 'sql', label: 'Consultas SQL', icon: TerminalSquare, group: 'ferramentas' },
  { id: 'python', label: 'Laboratório Python', icon: Code2, group: 'ferramentas' },
  { id: 'dashboards', label: 'Dashboard Inteligente', icon: LayoutGrid, group: 'ferramentas' },
  { id: 'reports', label: 'Relatórios', icon: FileBarChart2, group: 'sistema' },
  { id: 'history', label: 'Histórico', icon: History, group: 'sistema' },
  { id: 'ai_config', label: 'Configuração de IA', icon: SlidersHorizontal, group: 'sistema' },
  { id: 'settings', label: 'Configurações', icon: Settings, group: 'sistema' },
];

export const BrandLogo: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div className="flex items-center gap-2.5 min-w-0">
    <div className="w-8 h-8 rounded-lg bg-[#11131C] border border-[#00E5FF]/35 flex items-center justify-center shrink-0">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 17L9 7L14 13L20 5"
          stroke="#00E5FF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="9" cy="7" r="2" fill="#7C5CFF" />
        <circle cx="14" cy="13" r="2" fill="#00E5FF" />
        <circle cx="20" cy="5" r="2" fill="#FFFFFF" />
        <path
          d="M4 20H20"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
    {!compact && (
      <span className="font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap shrink-0">
        DATA AI <span className="text-[#00E5FF]">AGENT</span>
      </span>
    )}
  </div>
);

const NavList: React.FC<{
  collapsed?: boolean;
  onNavigate?: () => void;
}> = ({ collapsed = false, onNavigate }) => {
  const { activeRoute, setActiveRoute } = usePlatform();

  const groups: { key: NavItemConfig['group']; title: string }[] = [
    { key: 'principal', title: 'Workspace' },
    { key: 'ferramentas', title: 'Inteligência & Código' },
    { key: 'sistema', title: 'Entrega & Gestão' },
  ];

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navegação principal">
      {groups.map((group) => {
        const items = NAV_ITEMS.filter((i) => i.group === group.key);
        return (
          <div key={group.key}>
            {!collapsed && (
              <p className="px-2.5 mb-2 text-[11px] font-medium text-[#6E7484]">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeRoute === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRoute(item.id);
                        onNavigate?.();
                      }}
                      title={collapsed ? item.label : undefined}
                      className={`w-full flex items-center gap-3 rounded-lg text-sm transition-colors duration-150 cursor-pointer whitespace-nowrap min-h-[38px] ${
                        collapsed ? 'justify-center px-2' : 'px-2.5'
                      } ${
                        isActive
                          ? 'bg-[#00E5FF]/[0.1] text-white font-medium border border-[#00E5FF]/25'
                          : 'text-[#A0A5B0] hover:text-white hover:bg-white/[0.05] border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-[17px] h-[17px] shrink-0 ${
                          isActive ? 'text-[#00E5FF]' : 'text-[#7C8292]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
};

export const Sidebar: React.FC = () => {
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = usePlatform();

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 h-screen sticky top-0 bg-[#0D0F16] border-r border-white/[0.08] transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        <div
          className={`h-16 flex items-center border-b border-white/[0.08] shrink-0 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <BrandLogo compact={sidebarCollapsed} />
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Recolher barra lateral"
              className="p-1.5 rounded-lg text-[#6E7484] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <NavList collapsed={sidebarCollapsed} />

        <div className="p-3 border-t border-white/[0.08] shrink-0">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expandir barra lateral"
              className="w-full flex items-center justify-center p-2 rounded-lg text-[#A0A5B0] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          ) : (
            <div className="px-2.5 py-2 rounded-lg bg-[#11131C] border border-white/[0.06]">
              <p className="text-xs font-medium text-white">Plataforma integrada</p>
              <p className="mt-0.5 text-[11px] text-[#6E7484]">
                Multi-IA, SQL, Python e BI ativos
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-[#050609]/80 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[264px] max-w-[85vw] h-full bg-[#0D0F16] border-r border-white/[0.1] flex flex-col"
            >
              <div className="h-16 flex items-center justify-between px-4 border-b border-white/[0.08]">
                <BrandLogo />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fechar menu"
                  className="p-2 rounded-lg text-[#A0A5B0] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <NavList onNavigate={() => setMobileMenuOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
