import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BrainCircuit,
  ChevronDown,
  ChevronRight,
  Code2,
  Crown,
  Database,
  FileBarChart2,
  History,
  Home,
  LayoutGrid,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  SlidersHorizontal,
  TableProperties,
  TerminalSquare,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { NavRoute } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';

export interface NavItemConfig {
  id: NavRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'principal' | 'ferramentas';
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Dashboard', icon: Home, group: 'principal' },
  { id: 'chat', label: 'Chat com IA', icon: MessageSquare, group: 'principal' },
  { id: 'analysis', label: 'Análise de Dados', icon: BarChart3, group: 'principal' },
  { id: 'sql', label: 'SQL Studio', icon: TerminalSquare, group: 'principal' },
  { id: 'python', label: 'Python Lab', icon: Code2, group: 'principal' },
  { id: 'explorer', label: 'Data Explorer', icon: TableProperties, group: 'principal' },
  { id: 'reports', label: 'Relatórios', icon: FileBarChart2, group: 'principal' },
  { id: 'settings', label: 'Configurações', icon: Settings, group: 'principal' },
  // Módulos complementares preservados
  { id: 'import', label: 'Importar Dados', icon: Upload, group: 'ferramentas' },
  { id: 'database', label: 'Banco de Dados', icon: Database, group: 'ferramentas' },
  { id: 'dashboards', label: 'BI Inteligente', icon: LayoutGrid, group: 'ferramentas' },
  { id: 'ai_center', label: 'Central de IA', icon: BrainCircuit, group: 'ferramentas' },
  { id: 'process', label: 'Processo da Análise', icon: Workflow, group: 'ferramentas' },
  { id: 'history', label: 'Histórico', icon: History, group: 'ferramentas' },
  { id: 'ai_config', label: 'Configuração de IA', icon: SlidersHorizontal, group: 'ferramentas' },
];

export const BrandLogo: React.FC<{ compact?: boolean; stacked?: boolean }> = ({
  compact = false,
  stacked = false,
}) => (
  <div className={`flex items-center ${stacked ? 'flex-col text-center gap-1.5' : 'gap-2.5'} min-w-0`}>
    <div
      className={`${
        stacked ? 'w-11 h-11' : 'w-8 h-8'
      } rounded-xl bg-gradient-to-br from-[#FF8A00]/16 via-[#FFB02E]/10 to-[#FFC247]/8 border border-[#FF8A00]/32 flex items-center justify-center shrink-0`}
    >
      <svg
        width={stacked ? '24' : '17'}
        height={stacked ? '24' : '17'}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="logoTriGrad" x1="4" y1="26" x2="28" y2="6" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF8A00" />
            <stop offset="55%" stopColor="#FFB02E" />
            <stop offset="100%" stopColor="#FFC247" />
          </linearGradient>
        </defs>
        <path
          d="M16 4L28 26H21.8L16 14.8L10.2 26H4L16 4Z"
          fill="url(#logoTriGrad)"
        />
        <path
          d="M11.5 22.5L20.5 18.5"
          stroke="#0E0E0E"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
    {!compact && (
      <div className="min-w-0 leading-none">
        <span className={`font-display font-extrabold tracking-tight text-ink whitespace-nowrap block ${stacked ? 'text-[19px]' : 'text-[15px]'}`}>
          DATA AI{' '}
          {!stacked && (
            <span className="text-brand-cyan">AGENT</span>
          )}
        </span>
        {stacked && (
          <>
            <span className="font-display font-extrabold tracking-tight text-[19px] text-brand-cyan block mt-0.5">
              AGENT
            </span>
            <span className="block text-[10.5px] text-ink-muted mt-1 tracking-wide">
              Inteligência que Analisa
            </span>
          </>
        )}
      </div>
    )}
  </div>
);

const SidebarNavItem: React.FC<{
  item: NavItemConfig;
  isActive: boolean;
  collapsed: boolean;
  variant: 'primary' | 'secondary';
  onSelect: (id: NavRoute) => void;
}> = ({ item, isActive, collapsed, variant, onSelect }) => {
  const Icon = item.icon;
  const isPrimary = variant === 'primary';
  const activeClass = isPrimary
    ? 'bg-gradient-to-r from-[#FF8A00]/14 via-[#FF8A00]/8 to-transparent text-[#9A4A00] font-semibold border border-[#C96200]/28 dark:from-[#FF8A00]/15 dark:via-[#FF8A00]/6 dark:to-transparent dark:text-ink dark:border-[#FF8A00]/32'
    : 'bg-[#FF8A00]/10 text-[#9A4A00] font-medium border border-[#C96200]/22 dark:bg-[#FF8A00]/12 dark:text-ink dark:border-[#FF8A00]/26';
  const activeIconClass = isPrimary
    ? 'text-[#C96200] dark:text-[#FF8A00]'
    : 'text-[#C96200] dark:text-[#FFB02E]';

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(item.id)}
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        className={`group relative w-full flex items-center gap-3 rounded-xl transition-[background-color,border-color,color,box-shadow] duration-200 cursor-pointer whitespace-nowrap ${
          isPrimary ? 'text-[13.5px] min-h-[44px] lg:min-h-[40px]' : 'text-[13px] min-h-[44px] lg:min-h-[36px]'
        } ${collapsed ? 'justify-center px-2' : 'px-3.5'} ${
          isActive
            ? activeClass
            : 'text-ink-muted hover:text-ink hover:bg-fill-hover border border-transparent'
        }`}
      >
        {isActive && !collapsed && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-[#C96200] dark:bg-[#FF8A00]"
          />
        )}
        <Icon
          aria-hidden="true"
          className={`${
            isPrimary ? 'w-[17px] h-[17px]' : 'w-[16px] h-[16px]'
          } shrink-0 transition-colors ${
            isActive ? activeIconClass : 'text-ink-subtle group-hover:text-brand-cyan'
          }`}
        />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </button>
    </li>
  );
};

const NavList: React.FC<{
  collapsed?: boolean;
  onNavigate?: () => void;
}> = ({ collapsed = false, onNavigate }) => {
  const { activeRoute, setActiveRoute } = usePlatform();
  const [moreOpen, setMoreOpen] = useState(() =>
    NAV_ITEMS.some((i) => i.group === 'ferramentas' && i.id === activeRoute)
  );

  const primaryItems = NAV_ITEMS.filter((i) => i.group === 'principal');
  const secondaryItems = NAV_ITEMS.filter((i) => i.group === 'ferramentas');
  const hasActiveSecondary = secondaryItems.some((i) => i.id === activeRoute);

  const handleSelect = (id: NavRoute) => {
    setActiveRoute(id);
    onNavigate?.();
  };

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4" aria-label="Navegação principal">
      <ul className="space-y-1">
        {primaryItems.map((item) => (
          <SidebarNavItem
            key={item.id}
            item={item}
            isActive={activeRoute === item.id}
            collapsed={collapsed}
            variant="primary"
            onSelect={handleSelect}
          />
        ))}
      </ul>

      <div className="pt-2 border-t border-line">
        {!collapsed && (
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen || hasActiveSecondary}
            aria-controls="sidebar-more-modules"
            className={`w-full min-h-[44px] lg:min-h-0 flex items-center justify-between px-3 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
              hasActiveSecondary ? 'text-brand-cyan' : 'text-ink-subtle hover:text-ink-muted'
            }`}
          >
            <span>Mais módulos</span>
            <ChevronDown
              aria-hidden="true"
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                moreOpen || hasActiveSecondary ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        {(collapsed || moreOpen || hasActiveSecondary) && (
          <ul id="sidebar-more-modules" className="mt-1 space-y-0.5">
            {secondaryItems.map((item) => (
              <SidebarNavItem
                key={item.id}
                item={item}
                isActive={activeRoute === item.id}
                collapsed={collapsed}
                variant="secondary"
                onSelect={handleSelect}
              />
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
};

export const Sidebar: React.FC = () => {
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    settings,
    setActiveRoute,
  } = usePlatform();
  const drawerRef = useRef<HTMLElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    drawerCloseRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [mobileMenuOpen, setMobileMenuOpen]);

  const initials = settings.userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 h-screen sticky top-0 z-20 bg-sidebar backdrop-blur-2xl border-r border-line transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[74px]' : 'w-[244px]'
        }`}
      >

        <div
          className={`flex flex-col items-center border-b border-line shrink-0 relative ${
            sidebarCollapsed ? 'py-4 px-2 justify-center' : 'pt-5 pb-4 px-4'
          }`}
        >
          <BrandLogo compact={sidebarCollapsed} stacked={!sidebarCollapsed} />
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Recolher barra lateral"
              title="Recolher menu"
              className="absolute top-3 right-3 p-1.5 rounded-lg text-ink-subtle hover:text-brand-cyan hover:bg-fill-subtle transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <NavList collapsed={sidebarCollapsed} />

        <div className="p-3 space-y-2.5 border-t border-line shrink-0">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expandir barra lateral"
              className="w-full flex items-center justify-center p-2 rounded-lg text-ink-muted hover:text-brand-cyan hover:bg-fill-subtle transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          ) : (
            <>
              {/* Card de Plano / Recursos Pro */}
              <div className="relative overflow-hidden rounded-2xl p-3.5 text-center border border-line bg-surface-elevated/90 dark:bg-gradient-to-b dark:from-[#222222] dark:to-[#151515] dark:border-[#FF8A00]/22">
                <Crown className="relative w-5 h-5 mx-auto text-[#C96200] dark:text-[#FFC247]" aria-hidden="true" />
                <p className="relative mt-1.5 text-xs font-bold text-ink">
                  Plano Pro
                </p>
                <p className="relative mt-0.5 text-[11px] text-ink-muted leading-snug">
                  Multi-IA, SQL, Python e BI integrados
                </p>
                <button
                  type="button"
                  onClick={() => setActiveRoute('ai_config')}
                  className="neon-btn relative mt-2.5 w-full h-8 rounded-xl text-[11.5px] font-bold text-[#0B0B0B] transition-[background,box-shadow] cursor-pointer"
                >
                  Configurar IA
                </button>
              </div>

              {/* Perfil do usuário */}
              <button
                type="button"
                onClick={() => setActiveRoute('settings')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-surface-elevated/80 border border-line hover:border-brand-cyan/45 transition-colors text-left cursor-pointer group"
              >
                <span className="relative shrink-0">
                  {settings.userAvatarUrl || settings.avatarUrl ? (
                    <img
                      src={settings.userAvatarUrl || settings.avatarUrl}
                      alt={settings.userName}
                      width={36}
                      height={36}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-brand-cyan/50"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-brand-blue-soft border border-brand-cyan/40 flex items-center justify-center text-xs font-bold text-ink">
                      {initials}
                    </span>
                  )}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-status-success border-2 border-card"
                    aria-hidden="true"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-ink truncate">
                    {settings.userName}
                  </span>
                  <span className="block text-[11px] text-ink-muted truncate">
                    {settings.userRole}
                  </span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-ink-subtle group-hover:text-brand-cyan transition-colors shrink-0" />
              </button>
            </>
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
              className="absolute inset-0 bg-overlay backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              ref={drawerRef}
              id="mobile-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Menu de navegação"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[264px] max-w-[85vw] h-full bg-card backdrop-blur-xl border-r border-line flex flex-col shadow-2xl overscroll-contain"
            >
              <div className="h-16 flex items-center justify-between px-4 border-b border-line">
                <BrandLogo />
                <button
                  ref={drawerCloseRef}
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fechar menu"
                  className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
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
