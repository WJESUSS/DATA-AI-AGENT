import React, { useState } from 'react';
import { usePlatform } from '../../context/PlatformContext';
import darkBackdrop from '../../assets/images/elegant_dark_backdrop_1797944086251.jpg';
import lightBackdrop from '../../assets/images/elegant_light_backdrop_1797944087808.jpg';

/**
 * Fundo arquitetônico de alto padrão com imagens silk-glass dedicadas
 * para Dark Mode e Light Mode, com scrim calibrado para legibilidade AA+.
 */
export const AmbientBackdrop: React.FC = () => {
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const [darkFailed, setDarkFailed] = useState(false);
  const [lightFailed, setLightFailed] = useState(false);

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Base cromática de fallback */}
      <div className="absolute inset-0 bg-canvas transition-colors duration-300" />

      {/* Imagem de fundo Dark Mode — ondas de vidro obsidiana */}
      {!darkFailed && (
        <img
          src={darkBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setDarkFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ease-out scale-[1.02] ${
            isDark ? 'opacity-90' : 'opacity-0'
          }`}
        />
      )}

      {/* Imagem de fundo Light Mode — fitas foscas de vidro pérola */}
      {!lightFailed && (
        <img
          src={lightBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setLightFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ease-out scale-[1.02] ${
            isDark ? 'opacity-0' : 'opacity-95'
          }`}
        />
      )}

      {/* Vinheta suave + véu atmosférico para contraste confortável */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 95% 85% at 50% 10%, rgba(8,13,25,0.22) 0%, rgba(8,13,25,0.58) 70%, rgba(6,10,20,0.82) 100%)'
            : 'radial-gradient(ellipse 95% 85% at 50% 10%, rgba(255,255,255,0.28) 0%, rgba(244,247,252,0.48) 68%, rgba(235,241,250,0.68) 100%)',
        }}
      />

      {/* Luz de topo sutil para dar profundidade editorial */}
      <div
        className="absolute inset-x-0 top-0 h-[42vh]"
        style={{
          background: isDark
            ? 'linear-gradient(180deg, rgba(52,120,246,0.08) 0%, rgba(8,13,25,0) 100%)'
            : 'linear-gradient(180deg, rgba(255,255,255,0.55) 0%, rgba(244,247,252,0) 100%)',
        }}
      />
    </div>
  );
};
