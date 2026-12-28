import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import robotAvatar from '../../assets/images/orange_robot_avatar_1798486773249.webp';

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
        <div className="max-w-[84%] sm:max-w-[74%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed bg-[#1F1F1F] text-[#F5F5F5] border border-[#FF8A00]/28 shadow-[0_8px_22px_-14px_rgba(0,0,0,0.45)] dark:bg-gradient-to-br dark:from-[#262626] dark:to-[#1A1A1A] dark:border-[#FF8A00]/32">
          <div className="flex items-center justify-between gap-3 mb-1 text-[11px] text-[#A3A3A3]">
            <span className="font-semibold text-[#F5F5F5]">{authorLabel || 'Você'}</span>
            <span className="tabular-nums">{timestampLabel}</span>
          </div>
          {children}
        </div>
        <div className="w-8 h-8 rounded-full shrink-0 mt-0.5 overflow-hidden border border-brand-orange/45 bg-surface-elevated flex items-center justify-center text-[11px] font-bold text-ink">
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
      <div className="w-8 h-8 rounded-xl overflow-hidden border border-[#FF8A00]/45 shrink-0 mt-0.5 bg-[#0D0D0D] shadow-[0_4px_14px_-6px_rgba(255,138,0,0.45)]">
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
