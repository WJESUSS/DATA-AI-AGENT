import React, { useEffect, useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { PLATFORM_CONFIG } from '../../services/config';
import { Button } from '../ui/Primitives';
import { BrandLogo, NAV_ITEMS } from './Sidebar';

export const Header: React.FC = () => {
  const {
    activeRoute,
    setMobileMenuOpen,
    setNewAnalysisModalOpen,
    settings,
    systemStatus,
  } = usePlatform();
  const [avatarError, setAvatarError] = useState(false);
  const avatarUrl = settings.avatarUrl || PLATFORM_CONFIG.defaultUser.avatarUrl;

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  const currentNav = NAV_ITEMS.find((i) => i.id === activeRoute);

  const statusLabel =
    systemStatus === 'processing'
      ? 'Processando'
      : systemStatus === 'error'
      ? 'Atenção'
      : 'Operacional';

  const statusTone =
    systemStatus === 'processing'
      ? 'text-[#7C5CFF]'
      : systemStatus === 'error'
      ? 'text-rose-400'
      : 'text-[#00E5FF]';

  const initials = settings.userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <header className="h-16 sticky top-0 z-30 bg-[#0A0B10]/90 backdrop-blur-md border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
      {/* Esquerda: botão mobile + marca mobile / contexto desktop */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menu de navegação"
          className="lg:hidden p-2 -ml-2 rounded-lg text-[#A0A5B0] hover:text-white hover:bg-white/[0.06] cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="lg:hidden">
          <BrandLogo />
        </div>

        <div className="hidden lg:flex items-center gap-2.5 text-sm min-w-0">
          <span className="font-display font-semibold text-white whitespace-nowrap shrink-0">
            DATA AI AGENT
          </span>
          <span className="text-[#6E7484]" aria-hidden="true">
            /
          </span>
          <span className="text-[#A0A5B0] truncate">{currentNav?.label ?? 'Visão geral'}</span>
        </div>
      </div>

      {/* Direita: status do sistema + ação principal + usuário */}
      <div className="flex items-center gap-4 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-xs text-[#A0A5B0] whitespace-nowrap">
          <span>Status:</span>
          <span className={`font-medium ${statusTone}`}>{statusLabel}</span>
          <span className="text-[#6E7484]" aria-hidden="true">
            ·
          </span>
          <span className="text-[#6E7484]">
            {settings.apiMode === 'local' ? 'Modo local' : 'Backend ativo'}
          </span>
        </div>

        <Button
          size="sm"
          onClick={() => setNewAnalysisModalOpen(true)}
          className="px-3.5"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Nova análise</span>
        </Button>

        <div className="hidden sm:flex items-center gap-2.5 pl-3 border-l border-white/[0.08]">
          {!avatarError ? (
            <img
              src={avatarUrl}
              alt={settings.userName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-8 h-8 rounded-full object-cover border border-white/[0.12] shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[#161925] border border-white/[0.12] flex items-center justify-center text-xs font-semibold text-white shrink-0">
              {initials}
            </div>
          )}
          <div className="hidden xl:block leading-tight min-w-0">
            <p className="text-xs font-medium text-white truncate max-w-[140px]">
              {settings.userName}
            </p>
            <p className="text-[11px] text-[#6E7484] truncate max-w-[140px]">
              {settings.userRole}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
};
