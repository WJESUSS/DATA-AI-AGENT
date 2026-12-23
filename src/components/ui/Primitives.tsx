import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { ToastItem } from '../../types/platform';
import {
  DatabaseStatus,
  FuturisticAccent,
  FuturisticCard,
  GlassCard,
  GradientButton,
  MetricCard,
  NeonButton,
  NotificationPanel,
  ThemeSwitcher,
} from './FuturisticUI';

export {
  DatabaseStatus,
  FuturisticCard,
  GlassCard,
  GradientButton,
  MetricCard,
  NeonButton,
  NotificationPanel,
  ThemeSwitcher,
};
export type { FuturisticAccent };

/* ---------- Button ---------- */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  children,
  ...props
}) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-[color,background-color,border-color,box-shadow,transform] duration-200 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/50 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.985]';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'neon-btn font-semibold',
    secondary:
      'bg-card text-ink border border-line hover:bg-surface-hover hover:border-line-strong hover:shadow-[0_6px_18px_-10px_rgba(52,120,246,0.45)] backdrop-blur-md',
    ghost:
      'bg-transparent text-ink-muted hover:text-ink hover:bg-fill-subtle',
    danger:
      'bg-rose-500/12 text-status-danger border border-rose-500/30 hover:bg-rose-500/20 hover:border-rose-500/45',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs min-h-[32px]',
    md: 'px-4 py-2 text-sm min-h-[38px]',
    lg: 'px-5 py-2.5 text-sm min-h-[42px]',
  };

  return (
    <button
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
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
};

/* ---------- Panel / Glass Card ---------- */
export const Panel: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean }
> = ({ children, className = '', interactive = false, ...rest }) => (
  <div
    className={`glass-panel rounded-xl ${interactive ? 'glass-panel-hover' : ''} ${className}`}
    {...rest}
  >
    {children}
  </div>
);

/* ---------- SectionHeader ---------- */
const HEADER_ICON_TONE: Record<FuturisticAccent, string> = {
  cyan: 'text-brand-cyan bg-brand-cyan-soft border-brand-cyan/30',
  blue: 'text-brand-blue bg-brand-blue-soft border-brand-blue/30',
  violet: 'text-brand-purple bg-brand-purple-soft border-brand-purple/30',
  success: 'text-status-success bg-emerald-500/12 border-emerald-500/30',
  amber: 'text-status-warning bg-amber-500/12 border-amber-500/30',
  neutral: 'text-ink-muted bg-fill-subtle border-line',
};

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: FuturisticAccent;
}> = ({ title, description, action, icon, accent = 'blue' }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
    <div className="flex items-start gap-3.5 min-w-0">
      {icon && (
        <span
          aria-hidden="true"
          className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 backdrop-blur-md ${HEADER_ICON_TONE[accent]}`}
        >
          {icon}
        </span>
      )}
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-[28px] font-bold text-ink tracking-tight text-balance">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-sm text-ink-muted max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
    </div>
    {action && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{action}</div>}
  </div>
);

/* ---------- StatCard ---------- */
export const StatCard: React.FC<{
  label: string;
  value: string;
  meta?: string;
  delta?: string;
  accent?: 'cyan' | 'violet' | 'blue' | 'neutral' | 'green' | 'amber';
  icon?: React.ReactNode;
}> = ({ label, value, meta, delta, accent = 'neutral', icon }) => {
  const iconAccent =
    accent === 'cyan'
      ? 'text-brand-cyan'
      : accent === 'blue'
      ? 'text-brand-blue'
      : accent === 'violet'
      ? 'text-brand-purple'
      : accent === 'green'
      ? 'text-status-success'
      : accent === 'amber'
      ? 'text-status-warning'
      : 'text-ink-muted';

  const topLine =
    accent === 'cyan'
      ? 'from-brand-cyan/70 via-brand-cyan/25 to-transparent'
      : accent === 'blue'
      ? 'from-brand-blue/65 via-brand-blue/20 to-transparent'
      : accent === 'violet'
      ? 'from-brand-purple/65 via-brand-purple/20 to-transparent'
      : accent === 'green'
      ? 'from-status-success/65 via-status-success/20 to-transparent'
      : accent === 'amber'
      ? 'from-status-warning/65 via-status-warning/20 to-transparent'
      : 'from-line to-transparent';

  return (
    <Panel interactive className="relative p-5 overflow-hidden">
      <div
        className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${topLine}`}
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] text-ink-muted font-medium">{label}</span>
        {icon && <span className={`${iconAccent} shrink-0 opacity-90`}>{icon}</span>}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <span className="font-display text-2xl sm:text-[30px] font-bold text-ink tabular-nums tracking-tight">
          {value}
        </span>
        {delta && (
          <span className="text-xs font-medium text-brand-blue tabular-nums whitespace-nowrap">
            {delta}
          </span>
        )}
      </div>
      {meta && <p className="mt-2 text-xs text-ink-subtle">{meta}</p>}
    </Panel>
  );
};

/* ---------- Modal (compact, proportional, sleek glass) ---------- */
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  size = 'md',
  footer,
  children,
}) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const getFocusable = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
    getFocusable()[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panel?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel?.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  const widthMap: Record<NonNullable<ModalProps['size']>, string> = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-xl',
    xl: 'max-w-2xl',
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-overlay backdrop-blur-md"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 w-full ${widthMap[size]} bg-card border border-line rounded-2xl shadow-2xl flex flex-col max-h-[84vh] overflow-hidden focus:outline-none`}
          >
            <div
              className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand-blue/60 via-brand-purple/60 to-transparent"
              aria-hidden="true"
            />
            <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-line shrink-0">
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold text-ink">
                  {title}
                </h2>
                {description && (
                  <p className="mt-0.5 text-xs text-ink-muted leading-relaxed">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar janela"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto overscroll-contain flex-1">{children}</div>
            {footer && (
              <div className="flex items-center justify-end gap-2.5 px-5 py-3 border-t border-line bg-surface shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

/* ---------- EmptyState ---------- */
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-line rounded-2xl bg-card/75 backdrop-blur-md">
    <div className="w-11 h-11 rounded-xl bg-brand-blue-soft border border-brand-blue/25 flex items-center justify-center text-brand-blue mb-4">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-ink">{title}</h3>
    <p className="mt-1.5 text-sm text-ink-muted max-w-md leading-relaxed">
      {description}
    </p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

/* ---------- ErrorBanner ---------- */
export const ErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}> = ({ message, onRetry, onDismiss }) => (
  <div
    role="alert"
    className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-status-danger text-sm backdrop-blur-md"
  >
    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
    <div className="flex-1 min-w-0">
      <p className="leading-relaxed">{message}</p>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="text-xs font-medium underline hover:opacity-80 cursor-pointer"
        >
          Tentar novamente
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar erro"
          className="opacity-75 hover:opacity-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  </div>
);

/* ---------- CodeBlock ---------- */
export const CodeBlock: React.FC<{
  code: string;
  language: 'sql' | 'python' | 'json';
  title?: string;
}> = ({ code, language, title }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard indisponível
    }
  };

  return (
    <div className="rounded-xl border border-line bg-code-bg overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-line bg-code-header">
        <span className="text-xs text-ink-muted font-medium">
          {title || language.toUpperCase()}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-brand-blue transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-brand-blue" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
          <span aria-live="polite">{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-code-ink">
        <code>{code}</code>
      </pre>
    </div>
  );
};

/* ---------- Skeleton ---------- */
export const SkeletonLine: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`animate-pulse rounded bg-fill-hover ${className}`} />
);

/* ---------- ToastContainer ---------- */
export const ToastContainer: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => (
  <div
    className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
    aria-live="polite"
  >
    <AnimatePresence>
      {toasts.map((toast) => (
        <motion.div
          key={toast.id}
          role="status"
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl bg-card border border-line shadow-xl"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-brand-blue shrink-0 mt-0.5" aria-hidden="true" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-status-danger shrink-0 mt-0.5" aria-hidden="true" />
          )}
          {toast.type === 'info' && (
            <Info className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-ink">{toast.title}</p>
            {toast.message && (
              <p className="mt-0.5 text-xs text-ink-muted leading-relaxed">
                {toast.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Fechar notificação"
            className="text-ink-subtle hover:text-ink cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      ))}
    </AnimatePresence>
  </div>
);
