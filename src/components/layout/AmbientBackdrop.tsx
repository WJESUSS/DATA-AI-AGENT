import React, { useState } from 'react';
import { usePlatform } from '../../context/PlatformContext';
import darkBackdrop from '../../assets/images/orange_dark_backdrop_1798485733526.jpg';
import lightBackdrop from '../../assets/images/elegant_light_backdrop_1797944087808.webp';

/**
 * Fundo executivo obsidiana com iluminação âmbar discreta no Dark Mode
 * e superfícies foscas quentes no Light Mode.
 */
export const AmbientBackdrop: React.FC = () => {
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const [failedTheme, setFailedTheme] = useState<Record<string, boolean>>({});
  const activeBackdrop = isDark ? darkBackdrop : lightBackdrop;

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
      aria-hidden="true"
    >
      <div className="absolute inset-0 bg-canvas transition-colors duration-300" />

      {!failedTheme[theme] && (
        <img
          key={theme}
          src={activeBackdrop}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedTheme((prev) => ({ ...prev, [theme]: true }))}
          className={`absolute inset-0 w-full h-full object-cover object-center scale-[1.02] ${
            isDark ? 'opacity-35' : 'opacity-72'
          }`}
        />
      )}

      {/* Halos quentes ultra-sutis para profundidade silenciosa */}
      {isDark && (
        <>
          <div
            className="absolute -top-[22%] left-[8%] w-[46vw] h-[46vw] max-w-[700px] max-h-[700px] rounded-full blur-[150px] opacity-[0.13]"
            style={{
              background: 'radial-gradient(circle, #FF8A00 0%, rgba(255,138,0,0) 70%)',
            }}
          />
          <div
            className="absolute top-[10%] right-[0%] w-[42vw] h-[42vw] max-w-[640px] max-h-[640px] rounded-full blur-[155px] opacity-[0.09]"
            style={{
              background: 'radial-gradient(circle, #FFC247 0%, rgba(255,194,71,0) 70%)',
            }}
          />
        </>
      )}

      {/* Scrim calibrado para máxima nitidez */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 95% 88% at 50% 8%, rgba(16,16,16,0.44) 0%, rgba(8,8,8,0.82) 70%, rgba(8,8,8,0.96) 100%)'
            : 'radial-gradient(ellipse 95% 88% at 50% 8%, rgba(255,255,255,0.48) 0%, rgba(246,246,244,0.74) 68%, rgba(240,240,236,0.86) 100%)',
        }}
      />

      <div className="ambient-grid absolute inset-0 opacity-45" />
    </div>
  );
};
