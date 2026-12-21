import React, { useEffect, useState } from 'react';
import { Camera, Menu, Moon, Plus, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlatform } from '../../context/PlatformContext';
import { PLATFORM_CONFIG } from '../../services/config';
import { Button } from '../ui/Primitives';
import { BrandLogo, NAV_ITEMS } from './Sidebar';

export const Header: React.FC = () => {
  const {
    activeRoute,
    setActiveRoute,
    setMobileMenuOpen,
    setNewAnalysisModalOpen,
    settings,
    systemStatus,
    theme,
    toggleTheme,
  } = usePlatform();
  const [avatarError, setAvatarError] = useState(false);

  const avatarUrl =
    settings.userAvatarUrl ||
    settings.avatarUrl ||
    PLATFORM_CONFIG.defaultUser.avatarUrl;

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
      ? 'text-brand-purple'
      : systemStatus === 'error'
      ? 'text-status-danger'
      : 'text-brand-blue';

  const initials = settings.userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const isDark = theme === 'dark';

  return (
    <header className="h-16 sticky top-0 z-30 bg-header backdrop-blur-xl border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
      {/* Esquerda: menu mobile + contexto */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menu de navegação"
          className="lg:hidden p-2 -ml-2 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle cursor-pointer transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="lg:hidden">
          <BrandLogo />
        </div>

        <div className="hidden lg:flex items-center gap-2.5 text-sm min-w-0">
          <span className="font-display font-semibold text-ink whitespace-nowrap shrink-0">
            DATA AI AGENT
          </span>
          <span className="text-ink-subtle" aria-hidden="true">
            /
          </span>
          <span className="text-ink-muted truncate">{currentNav?.label ?? 'Visão geral'}</span>
        </div>
      </div>

      {/* Direita: status + alternador de tema claro/escuro + ação principal + perfil */}
      <div className="flex items-center gap-2 sm:gap-3.5 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-xs text-ink-muted whitespace-nowrap">
          <span className={`font-medium ${statusTone}`}>{statusLabel}</span>
          <span className="text-ink-subtle" aria-hidden="true">
            ·
          </span>
          <span className="text-ink-subtle">
            {settings.apiMode === 'local' ? 'Modo local' : 'Backend ativo'}
          </span>
        </div>

        {/* Botão de alternância entre Modo Escuro e Modo Claro */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
          title={isDark ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
          className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-xl bg-card border border-line hover:border-line-strong text-ink-muted hover:text-ink shadow-xs transition-all duration-200 cursor-pointer shrink-0"
        >
          <span className="relative w-4 h-4 flex items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              {isDark ? (
                <motion.span
                  key="moon"
                  initial={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-center justify-center text-brand-purple"
                >
                  <Moon className="w-4 h-4" />
                </motion.span>
              ) : (
                <motion.span
                  key="sun"
                  initial={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-center justify-center text-brand-blue"
                >
                  <Sun className="w-4 h-4" />
                </motion.span>
              )}
            </AnimatePresence>
          </span>
          <span className="hidden sm:inline text-xs font-medium whitespace-nowrap">
            {isDark ? 'Modo escuro' : 'Modo claro'}
          </span>
        </button>

        <Button
          size="sm"
          onClick={() => setNewAnalysisModalOpen(true)}
          className="px-3.5"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Nova análise</span>
        </Button>

        <button
          type="button"
          onClick={() => setActiveRoute('settings')}
          title="Alterar foto e perfil"
          className="group hidden sm:flex items-center gap-2.5 pl-3 border-l border-line cursor-pointer text-left"
        >
          <div className="relative w-8 h-8 rounded-full shrink-0">
            {!avatarError ? (
              <img
                src={avatarUrl}
                alt={settings.userName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-8 h-8 rounded-full object-cover border border-brand-blue/40 group-hover:border-brand-blue transition-colors"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-surface-elevated border border-brand-blue/40 flex items-center justify-center text-xs font-semibold text-ink">
                {initials}
              </div>
            )}
            <span className="opacity-0 group-hover:opacity-100 absolute inset-0 rounded-full bg-black/55 flex items-center justify-center transition-opacity">
              <Camera className="w-3.5 h-3.5 text-white" />
            </span>
          </div>
          <div className="hidden xl:block leading-tight min-w-0">
            <p className="text-xs font-medium text-ink group-hover:text-brand-blue transition-colors truncate max-w-[140px]">
              {settings.userName}
            </p>
            <p className="text-[11px] text-ink-subtle truncate max-w-[140px]">
              {settings.userRole}
            </p>
          </div>
        </button>
      </div>
    </header>
  );
};
