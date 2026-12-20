import React, { useEffect, useState } from 'react';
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
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]/60 disabled:opacity-50 disabled:cursor-not-allowed';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[#00E5FF] text-[#0A0B10] hover:bg-[#33EAFF] active:scale-[0.99] font-semibold',
    secondary:
      'bg-[#161925] text-white border border-white/[0.1] hover:bg-[#1E2232] hover:border-white/[0.18]',
    ghost:
      'bg-transparent text-[#A0A5B0] hover:text-white hover:bg-white/[0.06]',
    danger:
      'bg-rose-500/12 text-rose-300 border border-rose-500/25 hover:bg-rose-500/20',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs min-h-[32px]',
    md: 'px-4 py-2 text-sm min-h-[38px]',
    lg: 'px-5 py-2.5 text-sm min-h-[42px]',
  };

  return (
    <button
      disabled={disabled || loading}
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

/* ---------- Panel / Card ---------- */
export const Panel: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`bg-[#11131C] border border-white/[0.08] rounded-xl ${className}`}
  >
    {children}
  </div>
);

/* ---------- SectionHeader ---------- */
export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
    <div className="min-w-0">
      <h1 className="text-2xl sm:text-[26px] font-semibold text-white tracking-tight text-balance">
        {title}
      </h1>
      {description && (
        <p className="mt-1 text-sm text-[#A0A5B0] max-w-2xl leading-relaxed">
          {description}
        </p>
      )}
    </div>
    {action && <div className="flex items-center gap-2.5 shrink-0">{action}</div>}
  </div>
);

/* ---------- StatCard ---------- */
export const StatCard: React.FC<{
  label: string;
  value: string;
  meta?: string;
  delta?: string;
  accent?: 'cyan' | 'violet' | 'neutral';
  icon?: React.ReactNode;
}> = ({ label, value, meta, delta, accent = 'neutral', icon }) => {
  const iconAccent =
    accent === 'cyan'
      ? 'text-[#00E5FF]'
      : accent === 'violet'
      ? 'text-[#7C5CFF]'
      : 'text-[#A0A5B0]';

  return (
    <Panel className="p-5 hover:border-white/[0.15] transition-colors">
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] text-[#A0A5B0] font-medium">{label}</span>
        {icon && <span className={`${iconAccent} shrink-0`}>{icon}</span>}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <span className="font-display text-2xl sm:text-[28px] font-semibold text-white tabular-nums tracking-tight">
          {value}
        </span>
        {delta && (
          <span className="text-xs font-medium text-[#00E5FF] tabular-nums whitespace-nowrap">
            {delta}
          </span>
        )}
      </div>
      {meta && <p className="mt-2 text-xs text-[#6E7484]">{meta}</p>}
    </Panel>
  );
};

/* ---------- Modal (strictly proportioned, never full-screen unnecessarily) ---------- */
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
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const widthMap: Record<NonNullable<ModalProps['size']>, string> = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-3xl',
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-[#050609]/75 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 w-full ${widthMap[size]} bg-[#12151F] border border-white/[0.12] rounded-xl shadow-2xl shadow-black/60 flex flex-col max-h-[85vh] overflow-hidden`}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.08] shrink-0">
              <div className="min-w-0">
                <h2 id="modal-title" className="text-lg font-semibold text-white">
                  {title}
                </h2>
                {description && (
                  <p className="mt-0.5 text-xs text-[#A0A5B0] leading-relaxed">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar janela"
                className="p-1.5 rounded-lg text-[#A0A5B0] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
            {footer && (
              <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-white/[0.08] bg-[#0D0F17] shrink-0">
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
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-white/[0.1] rounded-xl bg-[#0E1018]">
    <div className="w-11 h-11 rounded-xl bg-[#161925] border border-white/[0.08] flex items-center justify-center text-[#A0A5B0] mb-4">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-white">{title}</h3>
    <p className="mt-1.5 text-sm text-[#A0A5B0] max-w-md leading-relaxed">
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
    className="flex items-start gap-3 p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-200 text-sm"
  >
    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
    <div className="flex-1 min-w-0">
      <p className="leading-relaxed">{message}</p>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="text-xs font-medium text-rose-200 underline hover:text-white cursor-pointer"
        >
          Tentar novamente
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar erro"
          className="text-rose-300/80 hover:text-white cursor-pointer"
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
    <div className="rounded-lg border border-white/[0.08] bg-[#090A0F] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.06] bg-[#0E1017]">
        <span className="text-xs text-[#A0A5B0] font-medium">
          {title || language.toUpperCase()}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#A0A5B0] hover:text-white transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#00E5FF]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-[#E4E7EE]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

/* ---------- Skeleton ---------- */
export const SkeletonLine: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`animate-pulse rounded bg-white/[0.06] ${className}`} />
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
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.18 }}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl bg-[#161925] border border-white/[0.12] shadow-xl shadow-black/50"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-[#00E5FF] shrink-0 mt-0.5" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          {toast.type === 'info' && (
            <Info className="w-4 h-4 text-[#7C5CFF] shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white">{toast.title}</p>
            {toast.message && (
              <p className="mt-0.5 text-xs text-[#A0A5B0] leading-relaxed">
                {toast.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Fechar notificação"
            className="text-[#6E7484] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      ))}
    </AnimatePresence>
  </div>
);
