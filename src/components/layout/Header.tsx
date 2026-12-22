import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Cloud, Loader2, LogIn, Menu, Moon, Plus, Search, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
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
  const { user, authLoading, cloudSyncing, signInWithGoogle } = useAuth();
  const [avatarError, setAvatarError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const items = NAV_ITEMS.map((item) => ({ id: item.id, label: item.label, icon: item.icon }));
    return q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items.slice(0, 7);
  }, [searchQuery]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const avatarUrl =
    settings.userAvatarUrl ||
    settings.avatarUrl ||
    user?.photoURL ||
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
    <header className="h-16 sticky top-0 z-30 bg-header backdrop-blur-2xl border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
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

      {/* Centro: pesquisa rápida de páginas (Ctrl+K) */}
      <div className="relative hidden md:block flex-1 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-subtle pointer-events-none" />
        <input
          ref={searchInputRef}
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
          onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && searchResults[0]) {
              setActiveRoute(searchResults[0].id);
              setSearchOpen(false);
              setSearchQuery('');
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setSearchOpen(false);
              e.currentTarget.blur();
            }
          }}
          placeholder="Pesquisar páginas, comandos ou perguntas..."
          aria-label="Pesquisar navegação"
          className="w-full h-9 pl-9 pr-16 rounded-xl bg-fill-subtle hover:bg-card/75 focus:bg-card/90 border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue/45 focus:ring-2 focus:ring-brand-blue/15 backdrop-blur-md transition-all"
        />
        <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-ink-subtle border border-line rounded-md px-1.5 py-0.5 bg-surface-inset">
          Ctrl K
        </kbd>
        <AnimatePresence>
          {searchOpen && (
            <motion.ul
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              className="absolute z-50 mt-2 w-full max-h-72 overflow-y-auto rounded-xl border border-line bg-card shadow-2xl py-1.5"
            >
              {searchResults.length > 0 ? (
                searchResults.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setActiveRoute(item.id);
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-ink-muted hover:bg-fill-subtle hover:text-ink transition-colors cursor-pointer"
                      >
                        <Icon className="w-4 h-4 text-brand-cyan shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="px-3 py-2 text-xs text-ink-subtle">Nenhuma página encontrada.</li>
              )}
            </motion.ul>
          )}
        </AnimatePresence>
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
          className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-xl bg-fill-subtle hover:bg-card/80 border border-line hover:border-line-strong text-ink-muted hover:text-ink backdrop-blur-md transition-all duration-200 cursor-pointer shrink-0"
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

        {!user && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authLoading}
            title="Entrar com Google para sincronizar na nuvem"
            className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-card border border-line hover:border-brand-blue text-ink-muted hover:text-ink transition-all duration-200 cursor-pointer shrink-0 disabled:opacity-60"
          >
            {authLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-blue" />
            ) : (
              <LogIn className="w-3.5 h-3.5 text-brand-blue" />
            )}
            <span className="hidden md:inline text-xs font-medium whitespace-nowrap">
              Entrar
            </span>
          </button>
        )}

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
          title={user ? 'Perfil e sincronização na nuvem' : 'Alterar foto e perfil'}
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
            {user && (
              <span
                title={cloudSyncing ? 'Sincronizando...' : 'Nuvem conectada'}
                className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-card border border-line flex items-center justify-center"
              >
                <Cloud
                  className={`w-2.5 h-2.5 ${
                    cloudSyncing ? 'text-brand-purple animate-pulse' : 'text-emerald-400'
                  }`}
                />
              </span>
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
