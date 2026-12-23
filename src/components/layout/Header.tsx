import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Database, Loader2, LogIn, Menu, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
import { NotificationPanel, ThemeSwitcher } from '../ui/Primitives';
import { BrandLogo, NAV_ITEMS } from './Sidebar';

export const Header: React.FC = () => {
  const {
    setActiveRoute,
    setMobileMenuOpen,
    activities,
    theme,
    toggleTheme,
  } = usePlatform();
  const { user, authLoading, signInWithGoogle } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const items = NAV_ITEMS.map((item) => ({ id: item.id, label: item.label, icon: item.icon }));
    return q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items.slice(0, 8);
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

  return (
    <header className="h-16 sticky top-0 z-30 bg-header backdrop-blur-2xl border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
      {/* Esquerda: menu mobile + pesquisa global */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menu de navegação"
          className="lg:hidden p-2 -ml-2 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle cursor-pointer transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="lg:hidden shrink-0">
          <BrandLogo />
        </div>

        {/* Barra de pesquisa global (Ctrl + K) */}
        <div className="relative hidden md:block flex-1 max-w-lg">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted pointer-events-none" />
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
            placeholder="Pesquisar dados, comandos ou perguntas..."
            aria-label="Pesquisar dados, comandos ou perguntas"
            className="w-full h-10 pl-10 pr-20 rounded-xl bg-card/75 dark:bg-[#08152B]/80 border border-line hover:border-brand-cyan/35 focus:border-brand-cyan/60 focus:ring-2 focus:ring-brand-cyan/20 text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none backdrop-blur-md transition-all"
          />
          <kbd className="absolute right-3 top-1/2 -translate-y-1/2 text-[10.5px] font-medium text-ink-muted border border-line rounded-md px-1.5 py-0.5 bg-surface-inset/80 whitespace-nowrap">
            Ctrl + K
          </kbd>
          <AnimatePresence>
            {searchOpen && (
              <motion.ul
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                className="absolute z-50 mt-2 w-full max-h-72 overflow-y-auto rounded-xl border border-line bg-card/98 backdrop-blur-xl shadow-2xl py-1.5"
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
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs text-ink-muted hover:bg-fill-hover hover:text-ink transition-colors cursor-pointer"
                        >
                          <Icon className="w-4 h-4 text-brand-cyan shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      </li>
                    );
                  })
                ) : (
                  <li className="px-3.5 py-2.5 text-xs text-ink-subtle">
                    Nenhum módulo encontrado para “{searchQuery}”.
                  </li>
                )}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Direita: Tema, Notificações, Entrar (se deslogado), Conectar Banco */}
      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <ThemeSwitcher theme={theme} onToggle={toggleTheme} compact />

        <NotificationPanel items={activities} onNavigate={setActiveRoute} />

        {!user && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authLoading}
            title="Entrar com Google para sincronizar na nuvem"
            className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-card/80 border border-line hover:border-brand-cyan/45 text-ink-muted hover:text-ink transition-all duration-200 cursor-pointer shrink-0 disabled:opacity-60"
          >
            {authLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-cyan" />
            ) : (
              <LogIn className="w-3.5 h-3.5 text-brand-cyan" />
            )}
            <span className="text-xs font-medium whitespace-nowrap">Entrar</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveRoute('database')}
          className="gradient-btn inline-flex items-center justify-center gap-2 h-9 px-3.5 sm:px-4 rounded-xl text-xs font-semibold text-white transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>Conectar Banco</span>
        </button>
      </div>
    </header>
  );
};
