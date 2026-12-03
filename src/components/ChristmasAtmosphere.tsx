import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useBranding } from '../context/BrandingContext';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  opacity: number;
  isStar: boolean;
}

const PLAYER_ROUTE_PREFIXES = ['/watch', '/karaoke'];

function isVideoPlayerRoute(pathname: string): boolean {
  return PLAYER_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Ambient gentle snowfall canvas that renders across browse pages
 * and automatically pauses/hides on video players, reduced motion,
 * Smart TV mode, or background tabs.
 */
export function ChristmasSnowfall() {
  const { isSnowfallEnabled } = useBranding();
  const { pathname } = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const shouldRender = isSnowfallEnabled && !isVideoPlayerRoute(pathname);

  useEffect(() => {
    if (!shouldRender) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotionQuery.matches) return;
    if (document.documentElement.getAttribute('data-smart-tv') === 'true') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let flakes: Snowflake[] = [];
    let lastTime = performance.now();
    let elapsed = 0;
    let paused = document.hidden;

    const createFlake = (randomY: boolean): Snowflake => {
      const depth = Math.random(); // 0 = far, 1 = foreground
      const radius = 1.1 + depth * 2.3;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10 - Math.random() * 40,
        radius,
        speedY: 14 + depth * 26,
        driftAmp: 10 + depth * 18,
        driftFreq: 0.4 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.22 + depth * 0.42,
        isStar: depth > 0.82,
      };
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 768 ? 18 : 32;
      if (flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, () => createFlake(true));
      } else if (flakes.length > targetCount) {
        flakes = flakes.slice(0, targetCount);
      } else if (flakes.length < targetCount) {
        while (flakes.length < targetCount) {
          flakes.push(createFlake(true));
        }
      }
    };

    resize();

    const drawCrystal = (x: number, y: number, r: number, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = `rgba(250, 246, 238, ${alpha * 0.9})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < 3; i += 1) {
        const angle = (i * Math.PI) / 3;
        const dx = Math.cos(angle) * (r * 1.45);
        const dy = Math.sin(angle) * (r * 1.45);
        ctx.moveTo(-dx, -dy);
        ctx.lineTo(dx, dy);
      }
      ctx.stroke();
      ctx.restore();
    };

    const render = (now: number) => {
      if (paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        const drawX = f.x + Math.sin(elapsed * f.driftFreq + f.phase) * f.driftAmp;

        if (f.y > height + 12) {
          flakes[i] = createFlake(false);
          continue;
        }

        const wrappedX = ((drawX % (width + 40)) + (width + 40)) % (width + 40) - 20;

        if (f.isStar) {
          drawCrystal(wrappedX, f.y, f.radius, f.opacity);
        }

        const grad = ctx.createRadialGradient(
          wrappedX,
          f.y,
          0,
          wrappedX,
          f.y,
          f.radius * 1.8
        );
        grad.addColorStop(0, `rgba(255, 250, 240, ${f.opacity})`);
        grad.addColorStop(0.55, `rgba(245, 236, 215, ${f.opacity * 0.45})`);
        grad.addColorStop(1, 'rgba(245, 236, 215, 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(wrappedX, f.y, f.radius * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    const handleVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(render);
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        paused = true;
        if (rafId) window.cancelAnimationFrame(rafId);
        ctx.clearRect(0, 0, width, height);
      } else if (!document.hidden) {
        paused = false;
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(render);
      }
    };

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    reducedMotionQuery.addEventListener?.('change', handleMotionChange);

    if (!paused) {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
      reducedMotionQuery.removeEventListener?.('change', handleMotionChange);
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="xmas-snowfall-canvas pointer-events-none fixed inset-0 z-[15]"
    />
  );
}

/**
 * Slim scalloped fairy-light garland tucked right beneath the sticky header.
 * Zero extra layout height; pointer-events-none.
 */
export function HeaderFairyLights() {
  const { isChristmasEnabled } = useBranding();
  if (!isChristmasEnabled) return null;

  const bulbs = [
    { cx: 28, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '0s' },
    { cx: 84, cy: 11.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '0.7s' },
    { cx: 140, cy: 9.5, color: '#FAF6EE', glow: 'rgba(250,246,238,0.65)', delay: '1.4s' },
    { cx: 196, cy: 11.5, color: '#34D399', glow: 'rgba(52,211,153,0.65)', delay: '0.4s' },
    { cx: 252, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '1.1s' },
    { cx: 308, cy: 11.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '1.8s' },
    { cx: 364, cy: 9.5, color: '#FAF6EE', glow: 'rgba(250,246,238,0.65)', delay: '0.2s' },
    { cx: 420, cy: 11.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '0.9s' },
    { cx: 476, cy: 9.5, color: '#34D399', glow: 'rgba(52,211,153,0.65)', delay: '1.6s' },
    { cx: 532, cy: 11.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '0.5s' },
    { cx: 588, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '1.3s' },
    { cx: 644, cy: 11.5, color: '#FAF6EE', glow: 'rgba(250,246,238,0.65)', delay: '1.9s' },
    { cx: 700, cy: 9.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '0.3s' },
    { cx: 756, cy: 11.5, color: '#34D399', glow: 'rgba(52,211,153,0.65)', delay: '1.0s' },
    { cx: 812, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '1.7s' },
    { cx: 868, cy: 11.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '0.6s' },
    { cx: 924, cy: 9.5, color: '#FAF6EE', glow: 'rgba(250,246,238,0.65)', delay: '1.2s' },
    { cx: 980, cy: 11.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '0.1s' },
    { cx: 1036, cy: 9.5, color: '#34D399', glow: 'rgba(52,211,153,0.65)', delay: '0.8s' },
    { cx: 1092, cy: 11.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '1.5s' },
    { cx: 1148, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '0.4s' },
    { cx: 1204, cy: 11.5, color: '#FAF6EE', glow: 'rgba(250,246,238,0.65)', delay: '1.1s' },
    { cx: 1260, cy: 9.5, color: '#E11D48', glow: 'rgba(225,29,72,0.7)', delay: '1.8s' },
    { cx: 1316, cy: 11.5, color: '#34D399', glow: 'rgba(52,211,153,0.65)', delay: '0.6s' },
    { cx: 1372, cy: 9.5, color: '#F5C451', glow: 'rgba(245,196,81,0.72)', delay: '1.3s' },
  ];

  return (
    <div
      aria-hidden="true"
      className="xmas-fairy-lights pointer-events-none absolute inset-x-0 -bottom-[14px] h-[16px] overflow-hidden select-none"
    >
      <svg
        viewBox="0 0 1400 18"
        preserveAspectRatio="none"
        className="h-full w-full min-w-[780px]"
      >
        <path
          d="M0 1 Q70 9 140 1 T280 1 T420 1 T560 1 T700 1 T840 1 T980 1 T1120 1 T1260 1 T1400 1"
          fill="none"
          stroke="#1F4A39"
          strokeWidth="1.25"
          strokeOpacity="0.88"
        />
        {bulbs.map((b, idx) => (
          <g
            key={idx}
            className="xmas-bulb-twinkle"
            style={{ animationDelay: b.delay }}
          >
            <rect
              x={b.cx - 1.5}
              y={b.cy - 4.5}
              width="3"
              height="2.5"
              rx="0.6"
              fill="#2B5B47"
            />
            <circle cx={b.cx} cy={b.cy} r="4.6" fill={b.glow} opacity="0.28" />
            <ellipse cx={b.cx} cy={b.cy} rx="2.3" ry="3.2" fill={b.color} />
            <circle cx={b.cx - 0.6} cy={b.cy - 1} r="0.65" fill="#FFFFFF" opacity="0.85" />
          </g>
        ))}
      </svg>
    </div>
  );
}

/**
 * Custom Santa hat SVG accent perched cleanly over the top-left of the brand logo.
 */
export function SantaHatAccent({ className = '' }: { className?: string }) {
  const { isChristmasEnabled } = useBranding();
  if (!isChristmasEnabled) return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 28"
      fill="none"
      className={`pointer-events-none select-none ${className}`}
    >
      <defs>
        <linearGradient id="xmasSantaRed" x1="4" y1="4" x2="28" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E11D48" />
          <stop offset="65%" stopColor="#B91C2C" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>
      </defs>
      {/* Velvet cone */}
      <path
        d="M5 18.5C7 9.5 14.5 3.8 24.5 5.2C27.8 5.7 30.2 8.2 31.2 11.4C28.8 10.6 25.8 11.1 24.5 12.6C23.5 14.4 23.8 17 24.2 18.5H5Z"
        fill="url(#xmasSantaRed)"
      />
      {/* Highlight sheen */}
      <path
        d="M9.5 15.8C11.2 10.4 16 6.8 22.8 7.1"
        stroke="#FDA4AF"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.45"
      />
      {/* Snow-white pom-pom */}
      <circle cx="31.5" cy="12" r="3.4" fill="#FAF6EE" />
      <circle cx="30.6" cy="11.1" r="1.1" fill="#FFFFFF" />
      {/* Fluffy brim */}
      <rect x="2.8" y="16.8" width="23.4" height="5.4" rx="2.7" fill="#FAF6EE" />
      <rect x="4.5" y="17.6" width="18" height="1.6" rx="0.8" fill="#FFFFFF" opacity="0.8" />
    </svg>
  );
}

/**
 * Evergreen holly leaves & crimson berry SVG corner accent.
 */
export function HollyCornerAccent({
  position = 'top-right',
  className = '',
}: {
  position?: 'top-left' | 'top-right';
  className?: string;
}) {
  const { isChristmasEnabled } = useBranding();
  if (!isChristmasEnabled) return null;

  const flip = position === 'top-left' ? '-scale-x-100' : '';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 52"
      fill="none"
      className={`pointer-events-none select-none ${flip} ${className}`}
    >
      {/* Upper holly leaf */}
      <path
        d="M46 14C37 6 24 4 14 10C18 14 19 19 16 23C24 22 34 22 44 19Z"
        fill="#14533C"
        stroke="#277A59"
        strokeWidth="0.9"
      />
      <path
        d="M43 16C34 14 25 13 17 14"
        stroke="#F5C451"
        strokeWidth="0.7"
        strokeOpacity="0.45"
        strokeLinecap="round"
      />
      {/* Lower holly leaf */}
      <path
        d="M48 18C55 26 57 38 51 47C47 43 42 42 38 45C39 37 40 27 44 18Z"
        fill="#0F3F2D"
        stroke="#226B4E"
        strokeWidth="0.9"
      />
      <path
        d="M46 21C47 29 48 37 48 44"
        stroke="#F5C451"
        strokeWidth="0.7"
        strokeOpacity="0.4"
        strokeLinecap="round"
      />
      {/* Three crimson holly berries */}
      <circle cx="46.5" cy="17.5" r="4.2" fill="#C81E3A" />
      <circle cx="40.5" cy="21" r="3.6" fill="#E11D48" />
      <circle cx="48.5" cy="24" r="3.5" fill="#9F1239" />
      {/* Berry specular highlights */}
      <circle cx="45.2" cy="16.2" r="1.1" fill="#FFE4E6" opacity="0.85" />
      <circle cx="39.4" cy="19.9" r="0.95" fill="#FFE4E6" opacity="0.8" />
      <circle cx="47.4" cy="22.8" r="0.9" fill="#FFE4E6" opacity="0.75" />
    </svg>
  );
}

interface CountdownState {
  isChristmasDay: boolean;
  targetYear: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function computeChristmasCountdown(now: Date): CountdownState {
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed, Dec = 11
  const date = now.getDate();

  if (month === 11 && date === 25) {
    return {
      isChristmasDay: true,
      targetYear: year,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
  }

  const targetYear = month === 11 && date > 25 ? year + 1 : year;
  const target = new Date(targetYear, 11, 25, 0, 0, 0, 0);
  const diffMs = Math.max(0, target.getTime() - now.getTime());

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    isChristmasDay: false,
    targetYear,
    days,
    hours,
    minutes,
    seconds,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Live Christmas Day countdown bar with tabular-nums, frosted snow-cap rim,
 * and automatic Dec 25 celebration + rollover to next year on Dec 26.
 */
export function ChristmasCountdownBar() {
  const { branding, isCountdownEnabled } = useBranding();
  const [countdown, setCountdown] = useState<CountdownState>(() =>
    computeChristmasCountdown(new Date())
  );

  useEffect(() => {
    if (!isCountdownEnabled) return;
    setCountdown(computeChristmasCountdown(new Date()));
    const interval = window.setInterval(() => {
      setCountdown(computeChristmasCountdown(new Date()));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isCountdownEnabled]);

  const segments = useMemo(
    () => [
      { label: 'Days', value: String(countdown.days).padStart(2, '0') },
      { label: 'Hrs', value: pad2(countdown.hours) },
      { label: 'Min', value: pad2(countdown.minutes) },
      { label: 'Sec', value: pad2(countdown.seconds) },
    ],
    [countdown.days, countdown.hours, countdown.minutes, countdown.seconds]
  );

  if (!isCountdownEnabled) return null;

  return (
    <section
      aria-label="Christmas Day Countdown"
      className="xmas-frost-rim relative overflow-hidden rounded-xl border border-[#2A5342]/80 bg-gradient-to-r from-[#0B1E17] via-[#112A20] to-[#1A1316] px-4 py-2.5 shadow-[0_10px_28px_rgba(0,0,0,0.38)]"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(245,196,81,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(200,30,58,0.12),transparent_55%)]" />
      <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#F5C451]/35 bg-[#F5C451]/12 text-[#F5C451]"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
              <path d="M10 1.5l1.95 5.45L17.5 8.9l-5.55 1.95L10 16.5l-1.95-5.65L2.5 8.9l5.55-1.95L10 1.5z" />
            </svg>
          </span>
          <div className="min-w-0">
            {countdown.isChristmasDay ? (
              <p className="font-display text-sm font-bold tracking-tight text-[#FAF6EE]">
                Merry Christmas from {branding.appName}!
              </p>
            ) : (
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <p className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#F5C451]">
                  Christmas {countdown.targetYear} Countdown
                </p>
                <span className="hidden text-xs text-[#FAF6EE]/65 md:inline">
                  Cozy winter cinema season is live
                </span>
              </div>
            )}
          </div>
        </div>

        {!countdown.isChristmasDay && (
          <div className="flex items-center gap-1.5 sm:gap-2">
            {segments.map((seg, i) => (
              <React.Fragment key={seg.label}>
                <div className="flex items-baseline gap-1 rounded-md border border-[#2C5846]/70 bg-[#06110D]/80 px-2 py-1">
                  <span className="font-display text-sm font-bold tabular-nums text-[#F5C451] sm:text-base">
                    {seg.value}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#FAF6EE]/65">
                    {seg.label}
                  </span>
                </div>
                {i < segments.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="text-xs font-bold text-[#F5C451]/45 select-none"
                  >
                    :
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Subtle pine-and-gold hairline divider with centered micro-star ornament.
 */
export function FestiveSectionDivider({ className = '' }: { className?: string }) {
  const { isChristmasEnabled } = useBranding();
  if (!isChristmasEnabled) return null;

  return (
    <div
      aria-hidden="true"
      className={`flex items-center gap-3 py-1 select-none ${className}`}
    >
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#2E5948]/80 to-[#F5C451]/45" />
      <svg
        viewBox="0 0 18 18"
        fill="none"
        className="h-3.5 w-3.5 shrink-0 text-[#F5C451]/80"
      >
        <path
          d="M9 1.5V16.5M1.5 9H16.5M3.8 3.8L14.2 14.2M14.2 3.8L3.8 14.2"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        <circle cx="9" cy="9" r="2" fill="#C81E3A" />
      </svg>
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#2E5948]/80 to-[#F5C451]/45" />
    </div>
  );
}
