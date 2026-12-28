import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Database, Loader2, LogIn, Menu, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
import { NotificationPanel, ThemeSwitcher } from '../ui/Primitives';
import { BrandLogo, NAV_ITEMS } from './Sidebar';
import { NavRoute } from '../../types/platform';

export const Header: React.FC = () => {
  const {
    setActiveRoute,
    setMobileMenuOpen,
    mobileMenuOpen,
    activities,
    theme,
    toggleTheme,
  } = usePlatform();
  const { user, authLoading, signInWithGoogle } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const items = NAV_ITEMS.map((item) => ({ id: item.id, label: item.label, icon: item.icon }));
    return q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items.slice(0, 8);
  }, [searchQuery]);

  const closeSearch = () => {
    setSearchOpen(false);
    setActiveSearchIndex(-1);
    setSearchQuery('');
  };

  const selectSearchResult = (id: NavRoute) => {
    setActiveRoute(id);
    closeSearch();
    searchInputRef.current?.blur();
  };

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
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav-drawer"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 -ml-2 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle cursor-pointer transition-colors"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="hidden sm:block md:hidden shrink-0">
          <BrandLogo />
        </div>

        {/* Barra de pesquisa global (Ctrl + K) */}
        <div className="relative hidden md:block flex-1 max-w-lg">
          <Search
            className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setActiveSearchIndex(-1);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const target = searchResults[activeSearchIndex] ?? searchResults[0];
                if (target) {
                  e.preventDefault();
                  selectSearchResult(target.id);
                }
              } else if (e.key === 'ArrowDown' && searchOpen) {
                e.preventDefault();
                setActiveSearchIndex((i) => Math.min(i + 1, searchResults.length - 1));
              } else if (e.key === 'ArrowUp' && searchOpen) {
                e.preventDefault();
                setActiveSearchIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
                setActiveSearchIndex(-1);
                e.currentTarget.blur();
              }
            }}
            placeholder="Pesquisar dados, comandos ou perguntas…"
            aria-label="Pesquisar dados, comandos ou perguntas"
            aria-expanded={searchOpen}
            aria-controls="global-search-results"
            aria-activedescendant={
              activeSearchIndex >= 0 ? `search-option-${searchResults[activeSearchIndex]?.id}` : undefined
            }
            role="combobox"
            aria-autocomplete="list"
            className="w-full h-10 pl-10 pr-20 rounded-xl bg-card/85 dark:bg-surface-inset/90 border border-line hover:border-brand-cyan/35 focus:border-brand-cyan/55 focus:ring-2 focus:ring-brand-cyan/15 text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none backdrop-blur-md transition-[border-color,background-color,box-shadow]"
          />
          <kbd
            aria-hidden="true"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[10.5px] font-medium text-ink-muted border border-line rounded-md px-1.5 py-0.5 bg-surface-inset/80 whitespace-nowrap"
          >
            {'Ctrl\u00A0+\u00A0K'}
          </kbd>
          <AnimatePresence>
            {searchOpen && (
              <motion.ul
                id="global-search-results"
                role="listbox"
                aria-label="Resultados da pesquisa"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                className="absolute z-50 mt-2 w-full max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card/98 backdrop-blur-xl shadow-2xl py-1.5"
              >
                {searchResults.length > 0 ? (
                  searchResults.map((item, idx) => {
                    const Icon = item.icon;
                    const isActive = idx === activeSearchIndex;
                    return (
                      <li
                        key={item.id}
                        id={`search-option-${item.id}`}
                        role="option"
                        aria-selected={isActive}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActiveSearchIndex(idx)}
                        onClick={() => selectSearchResult(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                          isActive ? 'bg-fill-hover text-ink' : 'text-ink-muted'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-brand-cyan shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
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
            aria-busy={authLoading}
            title="Entrar com Google para sincronizar na nuvem"
            className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-card/80 border border-line hover:border-brand-cyan/45 text-ink-muted hover:text-ink transition-colors duration-200 cursor-pointer shrink-0 disabled:opacity-60"
          >
            {authLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-cyan" aria-hidden="true" />
            ) : (
              <LogIn className="w-3.5 h-3.5 text-brand-cyan" aria-hidden="true" />
            )}
            <span className="text-xs font-medium whitespace-nowrap">Entrar</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveRoute('database')}
          className="gradient-btn inline-flex items-center justify-center gap-2 h-11 px-3 sm:h-9 sm:px-4 rounded-xl text-xs font-bold text-[#0B0B0B] transition-[background,box-shadow] duration-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Conectar Banco</span>
        </button>
      </div>
    </header>
  );
};
