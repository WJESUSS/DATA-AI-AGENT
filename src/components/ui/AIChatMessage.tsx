import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import robotAvatar from '../../assets/images/ai_robot_avatar_1798025440147.jpg';

interface AIChatMessageProps {
  role: 'user' | 'assistant';
  authorLabel?: string;
  avatarUrl?: string;
  avatarInitials?: string;
  providerBadge?: string;
  datasetName?: string;
  durationLabel?: string;
  timestampLabel: string;
  copyText?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const AIChatMessage: React.FC<AIChatMessageProps> = ({
  role,
  authorLabel,
  avatarUrl,
  avatarInitials = 'WS',
  providerBadge,
  datasetName,
  durationLabel,
  timestampLabel,
  copyText,
  children,
  footer,
}) => {
  const [copied, setCopied] = useState(false);
  const [imgErr, setImgErr] = useState(false);

  const handleCopy = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard indisponível
    }
  };

  if (role === 'user') {
    return (
      <div className="flex justify-end items-start gap-2.5">
        <div className="max-w-[84%] sm:max-w-[74%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed bg-[#1D4ED8] text-white border border-blue-400/45 shadow-[0_10px_26px_-12px_rgba(52,120,246,0.55)] dark:bg-gradient-to-br dark:from-[#163B8A] dark:to-[#1E3A8A] dark:border-brand-blue/55">
          <div className="flex items-center justify-between gap-3 mb-1 text-[11px] text-blue-100/80">
            <span className="font-semibold text-white">{authorLabel || 'Você'}</span>
            <span className="tabular-nums">{timestampLabel}</span>
          </div>
          {children}
        </div>
        <div className="w-8 h-8 rounded-full shrink-0 mt-0.5 overflow-hidden border border-brand-cyan/50 shadow-[0_0_12px_-4px_var(--brand-cyan-glow)] bg-brand-blue-soft flex items-center justify-center text-[11px] font-bold text-ink">
          {avatarUrl && !imgErr ? (
            <img
              src={avatarUrl}
              alt={authorLabel || 'Usuário'}
              width={32}
              height={32}
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            avatarInitials
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start items-start gap-3">
      <div className="w-8 h-8 rounded-xl overflow-hidden border border-[#00D9FF]/50 shrink-0 mt-0.5 shadow-[0_0_16px_-4px_rgba(0,217,255,0.6)]">
        <img
          src={robotAvatar}
          alt=""
          width={32}
          height={32}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
      <div className="flex-1 min-w-0 max-w-[94%] rounded-2xl rounded-tl-sm px-4 py-3.5 text-sm leading-relaxed bg-card border border-line text-ink shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
            <span className="font-semibold text-ink">{authorLabel || 'DATA AI AGENT'}</span>
            {providerBadge && (
              <span className="font-mono text-brand-cyan truncate">· {providerBadge}</span>
            )}
            {datasetName && (
              <span className="text-ink-muted truncate">· {datasetName}</span>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-ink-subtle tabular-nums">
              {durationLabel ? `${durationLabel} · ` : ''}
              {timestampLabel}
            </span>
            {copyText && (
              <button
                type="button"
                onClick={handleCopy}
                title="Copiar resposta"
                aria-label={copied ? 'Resposta copiada' : 'Copiar resposta'}
                className="inline-flex items-center gap-1 text-[11px] text-ink-subtle hover:text-brand-cyan transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-status-success" aria-hidden="true" />
                    <span className="hidden sm:inline text-status-success" aria-live="polite">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Copiar</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
        {children}
        {footer && <div className="mt-3 pt-2.5 border-t border-line">{footer}</div>}
      </div>
    </div>
  );
};
