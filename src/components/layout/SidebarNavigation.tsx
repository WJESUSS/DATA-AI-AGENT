import React, { useEffect, useState } from 'react';
import {
  BrainCircuit,
  Code2,
  Database,
  FileBarChart2,
  History,
  LayoutDashboard,
  LayoutGrid,
  MessageSquare,
  Settings,
  SlidersHorizontal,
  Sparkles,
  TableProperties,
  TerminalSquare,
  Upload,
  Workflow,
} from 'lucide-react';
import { NavRoute } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
import { PLATFORM_CONFIG } from '../../services/config';

export interface NavItemConfig {
  id: NavRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'principal' | 'ferramentas' | 'sistema';
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, group: 'principal' },
  { id: 'chat', label: 'Chat com IA', icon: MessageSquare, group: 'principal' },
  { id: 'dashboards', label: 'Análise de Dados', icon: LayoutGrid, group: 'principal' },
  { id: 'sql', label: 'SQL Studio', icon: TerminalSquare, group: 'principal' },
  { id: 'python', label: 'Python Lab', icon: Code2, group: 'principal' },
  { id: 'explorer', label: 'Data Explorer', icon: TableProperties, group: 'principal' },
  { id: 'reports', label: 'Relatórios', icon: FileBarChart2, group: 'principal' },
  { id: 'analysis', label: 'Nova análise', icon: Sparkles, group: 'ferramentas' },
  { id: 'import', label: 'Importar dados', icon: Upload, group: 'ferramentas' },
  { id: 'database', label: 'Banco de dados', icon: Database, group: 'ferramentas' },
  { id: 'ai_center', label: 'Central de IA', icon: BrainCircuit, group: 'ferramentas' },
  { id: 'process', label: 'Processo da IA', icon: Workflow, group: 'ferramentas' },
  { id: 'history', label: 'Histórico', icon: History, group: 'sistema' },
  { id: 'ai_config', label: 'Config. de IA', icon: SlidersHorizontal, group: 'sistema' },
  { id: 'settings', label: 'Configurações', icon: Settings, group: 'sistema' },
];

/* Logotipo geométrico "A" ciano → azul */
export const BrandLogoMark: React.FC<{ size?: number }> = ({ size = 24 }) => {
  const id = React.useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`logoGrad_${id}`} x1="6" y1="30" x2="28" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00D9FF" />
          <stop offset="55%" stopColor="#3478F6" />
          <stop offset="100%" stopColor="#8855FF" />
        </linearGradient>
      </defs>
      <path
        d="M18 4L31 29H24.2L18 16.5L11.8 29H5L18 4Z"
        fill={`url(#logoGrad_${id})`}
      />
      <path
        d="M13.5 23.5H22.5L20 18.8H16L13.5 23.5Z"
        fill="var(--bg-canvas)"
        fillOpacity="0.6"
      />
      <path
        d="M15.4 26L18 20.8L20.6 26H15.4Z"
        fill="#00D9FF"
      />
    </svg>
  );
};

export const BrandLogo: React.FC<{ compact?: boolean; stacked?: boolean }> = ({
  compact = false,
  stacked = false,
}) => {
  if (stacked && !compact) {
    return (
      <div className="flex flex-col items-center text-center select-none">
        <div className="relative flex items-center justify-center">
          <div
            className="absolute w-14 h-14 rounded-full bg-brand-cyan/25 blur-xl pointer-events-none"
            aria-hidden="true"
          />
          <BrandLogoMark size={48} />
        </div>
        <div className="mt-1.5 leading-none">
          <span className="block font-display font-extrabold text-[19px] tracking-[0.02em] text-ink">
            DATA AI
          </span>
          <span className="block mt-0.5 font-display font-extrabold text-[16px] tracking-[0.14em] text-brand-cyan">
            AGENT
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-cyan/20 via-brand-blue/18 to-brand-purple/22 border border-brand-cyan/40 flex items-center justify-center shrink-0 shadow-[0_6px_20px_-8px_var(--brand-cyan-glow)]">
        <BrandLogoMark size={22} />
      </div>
      {!compact && (
        <div className="leading-none min-w-0">
          <span className="block font-display font-extrabold text-[15px] tracking-tight text-ink whitespace-nowrap">
            DATA AI <span className="text-brand-cyan">AGENT</span>
          </span>
          <span className="block mt-1 text-[10px] font-medium tracking-[0.14em] uppercase text-ink-subtle">
            Analytics Suite
          </span>
        </div>
      )}
    </div>
  );
};

export const SidebarNavigation: React.FC<{
  collapsed?: boolean;
  onNavigate?: () => void;
}> = ({ collapsed = false, onNavigate }) => {
  const { activeRoute, setActiveRoute, settings } = usePlatform();
  const { user } = useAuth();
  const [avatarError, setAvatarError] = useState(false);

  const avatarUrl =
    settings.userAvatarUrl ||
    settings.avatarUrl ||
    user?.photoURL ||
    PLATFORM_CONFIG.defaultUser.avatarUrl;

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  const initials = settings.userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const groups: { key: NavItemConfig['group']; title: string }[] = [
    { key: 'principal', title: 'Plataforma' },
    { key: 'ferramentas', title: 'Dados & IA' },
    { key: 'sistema', title: 'Sistema' },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5" aria-label="Navegação principal">
        {groups.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group.key);
          return (
            <div key={group.key}>
              {!collapsed && (
                <p className="px-3 mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-subtle/75">
                  {group.title}
                </p>
              )}
              <ul className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeRoute === item.id ||
                    (item.id === 'ai_center' && activeRoute === 'multi_ai');
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRoute(item.id);
                          onNavigate?.();
                        }}
                        title={collapsed ? item.label : undefined}
                        className={`group relative w-full flex items-center gap-3 rounded-xl text-[13.5px] transition-[background-color,border-color,color,box-shadow] duration-200 cursor-pointer whitespace-nowrap min-h-[40px] ${
                          collapsed ? 'justify-center px-2' : 'px-3'
                        } ${
                          isActive
                            ? 'bg-gradient-to-r from-[#E0EEFF] via-[#EAF3FF] to-[#F3F8FF] text-[#1D4ED8] font-semibold border border-[#3478F6]/35 shadow-[0_6px_18px_-10px_rgba(52,120,246,0.35)] dark:from-[#00A8D6]/35 dark:via-[#3478F6]/28 dark:to-[#3478F6]/10 dark:text-white dark:border-brand-cyan/50 dark:shadow-[0_0_24px_-10px_var(--brand-cyan-glow)]'
                            : 'text-ink-muted hover:text-ink hover:bg-fill-subtle border border-transparent'
                        }`}
                      >
                        <Icon
                          className={`w-[17px] h-[17px] shrink-0 transition-colors ${
                            isActive
                              ? 'text-[#2563EB] dark:text-brand-cyan'
                              : 'text-ink-subtle group-hover:text-brand-cyan'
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

      {/* Rodapé com perfil real do usuário */}
      <div className="p-3 border-t border-line shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveRoute('settings');
            onNavigate?.();
          }}
          title={collapsed ? `${settings.userName} · ${settings.userRole}` : 'Perfil e configurações'}
          className={`w-full flex items-center gap-2.5 p-2 rounded-xl bg-surface-elevated/80 border border-line hover:border-line-strong transition-colors cursor-pointer text-left ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          <div className="relative w-8 h-8 rounded-full shrink-0">
            {!avatarError ? (
              <img
                src={avatarUrl}
                alt={settings.userName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-8 h-8 rounded-full object-cover border border-brand-cyan/40"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-brand-blue-soft border border-brand-cyan/40 flex items-center justify-center text-[11px] font-bold text-ink">
                {initials}
              </div>
            )}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-card ${
                user ? 'bg-status-success' : 'bg-brand-cyan'
              }`}
              aria-hidden="true"
            />
          </div>
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-semibold text-ink truncate">{settings.userName}</p>
              <p className="text-[11px] text-ink-subtle truncate">{settings.userRole}</p>
            </div>
          )}
        </button>
      </div>
    </div>
  );
};
