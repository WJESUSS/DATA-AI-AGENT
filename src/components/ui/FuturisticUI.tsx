import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Database, Moon, Sun, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { ActivityItem, NavRoute } from '../../types/platform';
import { formatRelativeTime } from '../../utils/formatters';

/* ---------- FuturisticCard ---------- */
export type FuturisticAccent = 'cyan' | 'blue' | 'violet' | 'success' | 'amber' | 'neutral';

const ACCENT_TOP_LINE: Record<FuturisticAccent, string> = {
  cyan: 'from-brand-cyan/90 via-brand-blue/40 to-transparent',
  blue: 'from-brand-blue/90 via-brand-purple/40 to-transparent',
  violet: 'from-brand-purple/90 via-brand-blue/40 to-transparent',
  success: 'from-status-success/90 via-brand-cyan/40 to-transparent',
  amber: 'from-amber-400/90 via-orange-400/35 to-transparent',
  neutral: 'from-line-strong/40 via-line to-transparent',
};

const ACCENT_CORNER_GLOW: Record<FuturisticAccent, string> = {
  cyan: 'bg-brand-cyan/18',
  blue: 'bg-brand-blue/18',
  violet: 'bg-brand-purple/18',
  success: 'bg-status-success/16',
  amber: 'bg-amber-400/16',
  neutral: 'bg-transparent',
};

const ACCENT_GLOW_CLASS: Record<FuturisticAccent, string> = {
  cyan: 'kpi-glow-cyan',
  blue: 'kpi-glow-blue',
  violet: 'kpi-glow-violet',
  success: 'kpi-glow-success',
  amber: 'kpi-glow-amber',
  neutral: '',
};

export const FuturisticCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  accent?: FuturisticAccent;
  interactive?: boolean;
  glowBorder?: boolean;
}> = ({ children, className = '', accent = 'cyan', interactive = false, glowBorder = false }) => (
  <div
    className={`futuristic-card rounded-2xl overflow-hidden ${
      glowBorder ? ACCENT_GLOW_CLASS[accent] : ''
    } ${interactive ? 'hover:-translate-y-0.5' : ''} ${className}`}
  >
    <div
      className={`pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r ${ACCENT_TOP_LINE[accent]}`}
      aria-hidden="true"
    />
    {accent !== 'neutral' && (
      <div
        className={`pointer-events-none absolute -top-12 -right-12 w-32 h-32 rounded-full blur-2xl opacity-80 ${ACCENT_CORNER_GLOW[accent]}`}
        aria-hidden="true"
      />
    )}
    <div className="relative z-10 h-full">{children}</div>
  </div>
);

/* ---------- GlassCard ---------- */
export const GlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}> = ({ children, className = '', interactive = false }) => (
  <div
    className={`glass-card rounded-2xl ${
      interactive ? 'glass-panel-hover' : ''
    } ${className}`}
  >
    {children}
  </div>
);

/* ---------- NeonButton ---------- */
interface ActionBtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

const BTN_SIZES: Record<NonNullable<ActionBtnProps['size']>, string> = {
  sm: 'px-3.5 py-1.5 text-xs min-h-[34px]',
  md: 'px-4 py-2 text-sm min-h-[40px]',
  lg: 'px-5 py-2.5 text-sm min-h-[44px]',
};

export const NeonButton: React.FC<ActionBtnProps> = ({
  size = 'md',
  loading = false,
  className = '',
  disabled,
  children,
  ...props
}) => (
  <button
    disabled={disabled || loading}
    className={`neon-btn inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-[color,background-color,border-color,box-shadow,transform] duration-200 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan/60 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] ${BTN_SIZES[size]} ${className}`}
    {...props}
  >
    {loading && (
      <span
        className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
        aria-hidden="true"
      />
    )}
    {children}
  </button>
);

/* ---------- GradientButton ---------- */
export const GradientButton: React.FC<ActionBtnProps> = ({
  size = 'md',
  loading = false,
  className = '',
  disabled,
  children,
  ...props
}) => (
  <button
    disabled={disabled || loading}
    className={`gradient-btn inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-[color,background-color,border-color,box-shadow,transform] duration-200 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple/60 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] ${BTN_SIZES[size]} ${className}`}
    {...props}
  >
    {loading && (
      <span
        className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
        aria-hidden="true"
      />
    )}
    {children}
  </button>
);

/* ---------- MetricCard ---------- */
const METRIC_ICON_BG: Record<FuturisticAccent, string> = {
  cyan: 'bg-brand-cyan/15 border-brand-cyan/45 text-brand-cyan shadow-[0_0_16px_-6px_var(--brand-cyan-glow)]',
  blue: 'bg-brand-blue/15 border-brand-blue/45 text-brand-blue shadow-[0_0_16px_-6px_var(--brand-blue-glow)]',
  violet: 'bg-brand-purple/15 border-brand-purple/45 text-brand-purple shadow-[0_0_16px_-6px_var(--brand-purple-glow)]',
  success: 'bg-emerald-500/15 border-status-success/45 text-status-success shadow-[0_0_16px_-6px_rgba(32,214,160,0.4)]',
  amber: 'bg-amber-500/15 border-amber-400/45 text-status-warning shadow-[0_0_16px_-6px_rgba(251,191,36,0.38)]',
  neutral: 'bg-fill-subtle border-line text-ink-muted',
};

const METRIC_DELTA_TONE: Record<FuturisticAccent, string> = {
  cyan: 'text-brand-cyan',
  blue: 'text-brand-blue',
  violet: 'text-brand-purple',
  success: 'text-status-success',
  amber: 'text-status-warning',
  neutral: 'text-ink-muted',
};

export const MetricCard: React.FC<{
  label: string;
  value: string;
  meta?: string;
  delta?: string;
  accent?: FuturisticAccent;
  icon?: React.ReactNode;
}> = ({ label, value, meta, delta, accent = 'cyan', icon }) => (
  <FuturisticCard accent={accent} glowBorder interactive className="p-4 sm:p-5">
    <div className="flex items-start gap-3.5">
      {icon && (
        <div
          className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${METRIC_ICON_BG[accent]}`}
        >
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] text-ink-muted font-medium truncate">{label}</p>
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <span className="font-display text-2xl sm:text-[28px] font-extrabold text-ink tabular-nums tracking-tight leading-none">
            {value}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
          {delta && (
            <span className={`font-semibold tabular-nums whitespace-nowrap ${METRIC_DELTA_TONE[accent]}`}>
              {delta}
            </span>
          )}
          {delta && meta && (
            <span className="text-ink-subtle/60" aria-hidden="true">
              ·
            </span>
          )}
          {meta && <span className="text-ink-subtle truncate">{meta}</span>}
        </div>
      </div>
    </div>
  </FuturisticCard>
);

/* ---------- DatabaseStatus ---------- */
export const DatabaseStatus: React.FC<{
  status: 'connected' | 'processing' | 'offline' | 'error';
  label: string;
  detail?: string;
  onClick?: () => void;
}> = ({ status, label, detail, onClick }) => {
  const dotColor =
    status === 'connected'
      ? 'bg-status-success shadow-[0_0_8px_var(--status-success)]'
      : status === 'processing'
      ? 'bg-brand-cyan animate-pulse shadow-[0_0_8px_var(--brand-cyan)]'
      : status === 'error'
      ? 'bg-status-danger shadow-[0_0_8px_var(--status-danger)]'
      : 'bg-ink-subtle';

  const textColor =
    status === 'connected'
      ? 'text-status-success'
      : status === 'processing'
      ? 'text-brand-cyan'
      : status === 'error'
      ? 'text-status-danger'
      : 'text-ink-muted';

  const inner = (
    <span className="inline-flex items-center gap-2 text-xs whitespace-nowrap">
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
      <Database className="w-3.5 h-3.5 text-ink-subtle shrink-0 hidden sm:inline" />
      <span className={`font-medium ${textColor}`}>{label}</span>
      {detail && (
        <>
          <span className="text-ink-subtle/50" aria-hidden="true">
            ·
          </span>
          <span className="text-ink-subtle">{detail}</span>
        </>
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="px-2.5 py-1.5 rounded-xl bg-card/80 border border-line hover:border-line-strong transition-colors cursor-pointer"
      >
        {inner}
      </button>
    );
  }

  return <div className="inline-flex items-center">{inner}</div>;
};

/* ---------- ThemeSwitcher ---------- */
export const ThemeSwitcher: React.FC<{
  theme: 'dark' | 'light';
  onToggle: () => void;
  compact?: boolean;
}> = ({ theme, onToggle, compact = false }) => {
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={onToggle}
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
      title={isDark ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
      className={`group relative inline-flex items-center rounded-xl bg-surface-inset border border-line hover:border-line-strong transition-[color,background-color,border-color,box-shadow,transform] duration-200 cursor-pointer shrink-0 ${
        compact ? 'w-[60px] h-11 sm:h-9 p-1' : 'h-9 gap-2 px-2.5 sm:px-3'
      }`}
    >
      {compact ? (
        <span className="relative w-full h-full flex items-center justify-between px-1">
          <Sun
            aria-hidden="true"
            className={`relative z-10 w-3.5 h-3.5 transition-colors ${
              !isDark ? 'text-amber-500' : 'text-ink-subtle'
            }`}
          />
          <Moon
            aria-hidden="true"
            className={`relative z-10 w-3.5 h-3.5 transition-colors ${
              isDark ? 'text-[#00D9FF]' : 'text-ink-subtle'
            }`}
          />
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 450, damping: 32 }}
            className={`absolute top-0 bottom-0 w-7 rounded-lg shadow-sm ${
              isDark
                ? 'right-0 bg-[#087BFF]/30 border border-[#00D9FF]/50 shadow-[0_0_12px_-3px_rgba(0,217,255,0.6)]'
                : 'left-0 bg-card border border-brand-blue/30'
            }`}
          />
          <span className="sr-only">{isDark ? 'Modo escuro' : 'Modo claro'}</span>
        </span>
      ) : (
        <>
          <span className="relative w-4 h-4 flex items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              {isDark ? (
                <motion.span
                  key="moon"
                  initial={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.16 }}
                  className="text-brand-cyan"
                >
                  <Moon className="w-4 h-4" aria-hidden="true" />
                </motion.span>
              ) : (
                <motion.span
                  key="sun"
                  initial={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.16 }}
                  className="text-brand-blue"
                >
                  <Sun className="w-4 h-4" aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </span>
          <span className="hidden xl:inline text-xs font-medium text-ink-muted group-hover:text-ink whitespace-nowrap">
            {isDark ? 'Escuro' : 'Claro'}
          </span>
        </>
      )}
    </button>
  );
};

/* ---------- NotificationPanel ---------- */
const TYPE_LABEL: Record<string, string> = {
  analysis: 'Análise IA',
  import: 'Importação',
  sql: 'SQL Studio',
  python: 'Python Lab',
  report: 'Relatório',
  chat: 'Chat IA',
};

export const NotificationPanel: React.FC<{
  items: ActivityItem[];
  onNavigate: (route: NavRoute) => void;
}> = ({ items, onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [lastSeenCount, setLastSeenCount] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const unread = Math.max(0, items.length - lastSeenCount);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) setLastSeenCount(items.length);
      return next;
    });
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={`Notificações e atividades recentes${unread > 0 ? ` (${unread} não lidas)` : ''}`}
        aria-expanded={open}
        aria-controls="notifications-panel"
        className="relative w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-surface-inset border border-line hover:border-line-strong text-ink-muted hover:text-ink flex items-center justify-center transition-colors cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-md"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id="notifications-panel"
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 mt-2 w-[320px] sm:w-[360px] rounded-2xl bg-card/98 backdrop-blur-xl border border-line shadow-2xl overflow-hidden z-50"
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-ink">Notificações recentes</p>
                <p className="text-[11px] text-ink-subtle tabular-nums">
                  {items.length} registro{items.length === 1 ? '' : 's'} na sessão
                </p>
              </div>
              <div className="flex items-center gap-1">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLastSeenCount(items.length)}
                    title="Marcar todas como lidas"
                    aria-label="Marcar todas as notificações como lidas"
                    className="p-1.5 rounded-lg text-ink-subtle hover:text-brand-cyan hover:bg-fill-subtle cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar notificações"
                  className="p-1.5 rounded-lg text-ink-subtle hover:text-ink hover:bg-fill-subtle cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="max-h-[320px] overflow-y-auto overscroll-contain divide-y divide-line">
              {items.length === 0 ? (
                <p className="p-6 text-center text-xs text-ink-subtle leading-relaxed">
                  Nenhuma atividade registrada ainda nesta sessão. Suas análises, consultas SQL, scripts Python e relatórios aparecerão aqui.
                </p>
              ) : (
                items.slice(0, 8).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      onNavigate(act.route);
                      setOpen(false);
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-fill-subtle transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-brand-cyan">
                        {TYPE_LABEL[act.type] ?? act.type}
                      </span>
                      <span className="text-[10.5px] text-ink-subtle tabular-nums">
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-ink truncate">{act.title}</p>
                    <p className="mt-0.5 text-[11px] text-ink-muted truncate">{act.description}</p>
                  </button>
                ))
              )}
            </div>

            {items.length > 0 && (
              <div className="px-4 py-2.5 border-t border-line bg-surface-elevated">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('history');
                    setOpen(false);
                  }}
                  className="w-full text-center text-xs font-medium text-brand-cyan hover:text-ink transition-colors cursor-pointer"
                >
                  Ver histórico completo
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
