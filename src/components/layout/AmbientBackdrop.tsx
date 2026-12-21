import React, { useEffect, useRef } from 'react';
import { usePlatform } from '../../context/PlatformContext';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  hue: 'blue' | 'purple';
}

const COLOR_MAP: Record<Particle['hue'], string> = {
  blue: '65, 105, 255',
  purple: '155, 92, 255',
};

/**
 * Fundo tecnológico sutil com grade fina, halos radiais e partículas discretas em canvas.
 * Adapta automaticamente a opacidade e a base cromática para Dark Mode e Light Mode.
 */
export const AmbientBackdrop: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme } = usePlatform();
  const isDark = theme === 'dark';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(32, Math.max(14, Math.floor((width * height) / 52000)));
      const hues: Particle['hue'][] = ['blue', 'purple'];
      particles = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.2,
        vy: (Math.random() - 0.5) * 0.2,
        r: 1 + Math.random() * 1.4,
        alpha: (isDark ? 0.18 : 0.12) + Math.random() * (isDark ? 0.22 : 0.14),
        hue: hues[i % hues.length],
      }));
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!prefersReduced) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          if (p.y < -10) p.y = height + 10;
          if (p.y > height + 10) p.y = -10;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${COLOR_MAP[p.hue]}, ${p.alpha})`;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130) {
            const baseOpacity = isDark ? 0.08 : 0.05;
            const opacity = (1 - dist / 130) * baseOpacity;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(65, 105, 255, ${opacity})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }
      }

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    resize();
    drawFrame();
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isDark]);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true">
      <div className="absolute inset-0 bg-canvas" />
      <div
        className="absolute -top-[18%] -left-[12%] w-[52vw] h-[52vw] max-w-[760px] max-h-[760px] rounded-full blur-[115px] animate-ambient-float"
        style={{
          opacity: isDark ? 0.17 : 0.11,
          background: 'radial-gradient(circle, #4169FF 0%, rgba(65,105,255,0) 70%)',
        }}
      />
      <div
        className="absolute top-[16%] -right-[14%] w-[46vw] h-[46vw] max-w-[700px] max-h-[700px] rounded-full blur-[125px] animate-ambient-float"
        style={{
          opacity: isDark ? 0.17 : 0.1,
          background: 'radial-gradient(circle, #9B5CFF 0%, rgba(155,92,255,0) 70%)',
          animationDelay: '-4s',
        }}
      />
      <div
        className="absolute -bottom-[22%] left-[25%] w-[48vw] h-[48vw] max-w-[720px] max-h-[720px] rounded-full blur-[120px]"
        style={{
          opacity: isDark ? 0.11 : 0.08,
          background: 'radial-gradient(circle, #4169FF 0%, rgba(65,105,255,0) 70%)',
        }}
      />
      <div className="ambient-grid absolute inset-0 opacity-85" />
      <canvas ref={canvasRef} className="absolute inset-0 opacity-80" />
    </div>
  );
};
