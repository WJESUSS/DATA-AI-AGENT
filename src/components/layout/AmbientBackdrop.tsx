import React, { useState } from 'react';
import { usePlatform } from '../../context/PlatformContext';
import darkBackdrop from '../../assets/images/elegant_dark_backdrop_1797944086251.jpg';
import lightBackdrop from '../../assets/images/elegant_light_backdrop_1797944087808.jpg';

/**
 * Fundo futurista azul-marinho profundo com halos ciano/azul/violeta
 * no Dark Mode e fitas foscas claras no Light Mode.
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
      <div className="absolute inset-0 bg-canvas transition-colors duration-300" />

      {!darkFailed && (
        <img
          src={darkBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setDarkFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ease-out scale-[1.02] ${
            isDark ? 'opacity-55' : 'opacity-0'
          }`}
        />
      )}

      {!lightFailed && (
        <img
          src={lightBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setLightFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ease-out scale-[1.02] ${
            isDark ? 'opacity-0' : 'opacity-90'
          }`}
        />
      )}

      {/* Halos neon fiéis à referência no tema escuro */}
      {isDark && (
        <>
          <div
            className="absolute -top-[18%] left-[12%] w-[48vw] h-[48vw] max-w-[740px] max-h-[740px] rounded-full blur-[130px] opacity-30"
            style={{
              background: 'radial-gradient(circle, #087BFF 0%, rgba(8,123,255,0) 70%)',
            }}
          />
          <div
            className="absolute top-[8%] right-[4%] w-[44vw] h-[44vw] max-w-[680px] max-h-[680px] rounded-full blur-[135px] opacity-28"
            style={{
              background: 'radial-gradient(circle, #8B35FF 0%, rgba(139,53,255,0) 70%)',
            }}
          />
          <div
            className="absolute -bottom-[22%] left-[28%] w-[52vw] h-[52vw] max-w-[780px] max-h-[780px] rounded-full blur-[140px] opacity-22"
            style={{
              background: 'radial-gradient(circle, #00D9FF 0%, rgba(0,217,255,0) 70%)',
            }}
          />
        </>
      )}

      {/* Scrim calibrado para máxima nitidez */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 95% 88% at 50% 10%, rgba(6,17,38,0.34) 0%, rgba(2,8,23,0.72) 72%, rgba(2,8,23,0.92) 100%)'
            : 'radial-gradient(ellipse 95% 88% at 50% 10%, rgba(255,255,255,0.30) 0%, rgba(243,246,253,0.55) 68%, rgba(233,240,252,0.74) 100%)',
        }}
      />

      <div className="ambient-grid absolute inset-0 opacity-60" />
    </div>
  );
};
