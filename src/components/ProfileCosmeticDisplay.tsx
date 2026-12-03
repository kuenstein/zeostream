import React from 'react';
import {
  Award,
  Bot,
  Clock,
  Crown,
  Feather,
  Flame,
  FlaskConical,
  Gamepad2,
  Gem,
  Heart,
  Moon,
  Shield,
  Snowflake,
  Sparkles,
  Star,
  Swords,
  Tv,
  Zap,
} from 'lucide-react';
import { getCosmeticById } from '../services/profileCosmetics';
import { ProfileCosmetics } from '../types/anime';

// ============================================================================
// 1. NAME COLORS
// ============================================================================

const NAME_COLOR_STYLES: Record<string, { backgroundImage: string; textShadow?: string }> = {
  'holo-chrome': {
    backgroundImage:
      'linear-gradient(95deg, #a7f3d0 0%, #93c5fd 24%, #e9d5ff 48%, #fbcfe8 72%, #fde68a 100%)',
  },
  'rainbow-prism': {
    backgroundImage:
      'linear-gradient(90deg, #38bdf8 0%, #818cf8 22%, #e879f9 45%, #fb7185 68%, #fbbf24 85%, #34d399 100%)',
  },
  'golden-hour': {
    backgroundImage:
      'linear-gradient(90deg, #f59e0b 0%, #fef08a 38%, #fbbf24 65%, #d97706 100%)',
  },
  galaxy: {
    backgroundImage: 'linear-gradient(90deg, #60a5fa 0%, #a78bfa 50%, #f472b6 100%)',
  },
  'neon-pulse': {
    backgroundImage: 'linear-gradient(90deg, #22d3ee 0%, #818cf8 50%, #22d3ee 100%)',
    textShadow: '0 0 14px rgba(56, 189, 248, 0.55)',
  },
  aurora: {
    backgroundImage: 'linear-gradient(90deg, #34d399 0%, #22d3ee 48%, #a78bfa 100%)',
  },
  twilight: {
    backgroundImage: 'linear-gradient(90deg, #818cf8 0%, #c084fc 52%, #f472b6 100%)',
  },
  'blood-orange': {
    backgroundImage: 'linear-gradient(90deg, #ef4444 0%, #f97316 55%, #fbbf24 100%)',
  },
  'crimson-eclipse': {
    backgroundImage: 'linear-gradient(90deg, #fda4af 0%, #f43f5e 45%, #be123c 100%)',
    textShadow: '0 0 12px rgba(244, 63, 94, 0.45)',
  },
  'emerald-pulse': {
    backgroundImage: 'linear-gradient(90deg, #6ee7b7 0%, #10b981 50%, #2dd4bf 100%)',
  },
  'sunrise-ember': {
    backgroundImage: 'linear-gradient(90deg, #fb923c 0%, #f472b6 55%, #fde047 100%)',
  },
  'azure-tide': {
    backgroundImage: 'linear-gradient(90deg, #38bdf8 0%, #2563eb 55%, #67e8f9 100%)',
  },
  'jade-sovereign': {
    backgroundImage: 'linear-gradient(90deg, #34d399 0%, #059669 50%, #a7f3d0 100%)',
  },
  'amethyst-royal': {
    backgroundImage: 'linear-gradient(90deg, #c084fc 0%, #9333ea 50%, #f0abfc 100%)',
    textShadow: '0 0 12px rgba(192, 132, 252, 0.45)',
  },
  'eternal-supernova': {
    backgroundImage:
      'linear-gradient(90deg, #fef08a 0%, #f472b6 28%, #818cf8 56%, #22d3ee 82%, #fef08a 100%)',
    textShadow: '0 0 14px rgba(253, 224, 71, 0.5)',
  },
  'sakura-blossom': {
    backgroundImage: 'linear-gradient(90deg, #f9a8d4 0%, #fbcfe8 48%, #fff1f2 100%)',
    textShadow: '0 0 10px rgba(249, 168, 212, 0.45)',
  },
  'mint-matcha': {
    backgroundImage: 'linear-gradient(90deg, #6ee7b7 0%, #a7f3d0 50%, #5eead4 100%)',
  },
  'ocean-foam': {
    backgroundImage: 'linear-gradient(90deg, #22d3ee 0%, #67e8f9 50%, #e0f2fe 100%)',
  },
  frostbite: {
    backgroundImage: 'linear-gradient(90deg, #38bdf8 0%, #e0f2fe 50%, #60a5fa 100%)',
    textShadow: '0 0 12px rgba(125, 211, 252, 0.5)',
  },
  'cyber-magenta': {
    backgroundImage: 'linear-gradient(90deg, #f472b6 0%, #e879f9 50%, #a855f7 100%)',
    textShadow: '0 0 14px rgba(232, 121, 249, 0.55)',
  },
  'electric-lime': {
    backgroundImage: 'linear-gradient(90deg, #a3e635 0%, #4ade80 50%, #22d3ee 100%)',
    textShadow: '0 0 12px rgba(163, 230, 53, 0.45)',
  },
  'cherry-cola': {
    backgroundImage: 'linear-gradient(90deg, #fb7185 0%, #ef4444 50%, #fbbf24 100%)',
  },
  'solar-flare': {
    backgroundImage: 'linear-gradient(90deg, #fef08a 0%, #fb923c 45%, #ef4444 85%, #fde047 100%)',
    textShadow: '0 0 14px rgba(251, 146, 60, 0.55)',
  },
  'void-violet': {
    backgroundImage: 'linear-gradient(90deg, #a855f7 0%, #6366f1 50%, #e879f9 100%)',
    textShadow: '0 0 12px rgba(168, 85, 247, 0.5)',
  },
  'rose-gold': {
    backgroundImage: 'linear-gradient(90deg, #fecdd3 0%, #fda4af 35%, #fde68a 70%, #f9a8d4 100%)',
    textShadow: '0 0 12px rgba(253, 164, 175, 0.45)',
  },
  'xmas-holly-gold': {
    backgroundImage:
      'linear-gradient(95deg, #F5C451 0%, #FAF6EE 34%, #E11D48 68%, #F5C451 100%)',
    textShadow: '0 0 14px rgba(245, 196, 81, 0.48)',
  },
};

export function CosmeticDisplayName({
  name,
  nameColorId,
  className = '',
}: {
  name: string;
  nameColorId?: string;
  className?: string;
}) {
  const styleCfg = nameColorId ? NAME_COLOR_STYLES[nameColorId] : undefined;
  if (!styleCfg) {
    return <span className={className}>{name}</span>;
  }
  return (
    <span
      className={`cosmetic-gradient-text inline-block ${className}`}
      style={{
        backgroundImage: styleCfg.backgroundImage,
        filter: styleCfg.textShadow ? `drop-shadow(${styleCfg.textShadow.replace(/^0 0 /, '0 0 ')})` : undefined,
      }}
    >
      {name}
    </span>
  );
}

// ============================================================================
// 2. AVATAR FRAMES
// ============================================================================

const AVATAR_SIZE_PX = {
  xs: 26,
  sm: 36,
  md: 46,
  lg: 68,
  xl: 84,
} as const;

const FRAME_AURA_STYLES: Record<string, { glow: string; sweep: string; sweepSpeed?: string }> = {
  'zeostream-pikachu': {
    glow: 'radial-gradient(circle, rgba(250,204,21,0.72) 0%, rgba(245,158,11,0.34) 48%, rgba(56,189,248,0.22) 68%, transparent 82%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 70deg, #FACC15 140deg, #FFFFFF 175deg, #38BDF8 215deg, transparent 255deg 295deg, #FEF08A 335deg, transparent 360deg)',
    sweepSpeed: '1.65s',
  },
  'xmas-wreath-frame': {
    glow: 'radial-gradient(circle, rgba(245,196,81,0.52) 0%, rgba(20,83,60,0.34) 54%, rgba(200,30,58,0.22) 72%, transparent 82%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 170deg, #F5C451 235deg, #FAF6EE 275deg, #C81E3A 320deg, transparent 360deg)',
    sweepSpeed: '3.6s',
  },
  'crown-of-gold': {
    glow: 'radial-gradient(circle, rgba(251,191,36,0.55) 0%, rgba(245,158,11,0.18) 60%, transparent 75%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 220deg, #FEF08A 285deg, #FFFFFF 315deg, #F59E0B 345deg, transparent 360deg)',
  },
  'void-flame': {
    glow: 'radial-gradient(circle, rgba(249,115,22,0.6) 0%, rgba(220,38,38,0.22) 62%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 190deg, #F97316 260deg, #FEF08A 310deg, #EF4444 350deg, transparent 360deg)',
  },
  bloodweb: {
    glow: 'radial-gradient(circle, rgba(220,38,38,0.58) 0%, rgba(153,27,27,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #EF4444 270deg, #FCA5A5 315deg, #B91C1C 350deg, transparent 360deg)',
  },
  'the-entity': {
    glow: 'radial-gradient(circle, rgba(234,88,12,0.5) 0%, rgba(124,45,18,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #EA580C 275deg, #FDE047 315deg, #9A3412 350deg, transparent 360deg)',
  },
  darkmoon: {
    glow: 'radial-gradient(circle, rgba(148,163,184,0.45) 0%, rgba(56,189,248,0.15) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 220deg, #CBD5E1 285deg, #FFFFFF 320deg, #64748B 350deg, transparent 360deg)',
  },
  'web-weaver': {
    glow: 'radial-gradient(circle, rgba(226,232,240,0.42) 0%, rgba(148,163,184,0.16) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 220deg, #E2E8F0 285deg, #FFFFFF 320deg, #94A3B8 350deg, transparent 360deg)',
  },
  'crescent-dreams': {
    glow: 'radial-gradient(circle, rgba(147,197,253,0.55) 0%, rgba(196,181,253,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #93C5FD 275deg, #FFFFFF 315deg, #FDE68A 350deg, transparent 360deg)',
  },
  'sky-nimbus': {
    glow: 'radial-gradient(circle, rgba(244,114,182,0.5) 0%, rgba(56,189,248,0.25) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, #93C5FD, #F9A8D4, #FDE68A, #6EE7B7, #93C5FD)',
  },
  'cyber-circuit': {
    glow: 'radial-gradient(circle, rgba(34,211,238,0.6) 0%, rgba(232,121,249,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 140deg, #22D3EE 210deg, #FFFFFF 245deg, #E879F9 310deg, transparent 360deg)',
    sweepSpeed: '2.2s',
  },
  'sakura-halo': {
    glow: 'radial-gradient(circle, rgba(249,168,212,0.55) 0%, rgba(244,114,182,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #F9A8D4 275deg, #FFF1F2 315deg, #F472B6 350deg, transparent 360deg)',
  },
  'bronze-crest': {
    glow: 'radial-gradient(circle, rgba(251,146,60,0.48) 0%, rgba(180,83,9,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 220deg, #FDBA74 285deg, #FEF3C7 320deg, #D97706 350deg, transparent 360deg)',
  },
  'silver-laurel': {
    glow: 'radial-gradient(circle, rgba(226,232,240,0.52) 0%, rgba(148,163,184,0.22) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 220deg, #CBD5E1 285deg, #FFFFFF 320deg, #94A3B8 350deg, transparent 360deg)',
  },
  'jade-lotus': {
    glow: 'radial-gradient(circle, rgba(52,211,153,0.55) 0%, rgba(16,185,129,0.22) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #34D399 275deg, #D1FAE5 315deg, #059669 350deg, transparent 360deg)',
  },
  'amethyst-eclipse': {
    glow: 'radial-gradient(circle, rgba(192,132,252,0.58) 0%, rgba(126,34,206,0.25) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 200deg, #C084FC 270deg, #FAE8FF 315deg, #9333EA 350deg, transparent 360deg)',
  },
  'eternal-crown': {
    glow: 'radial-gradient(circle, rgba(254,240,138,0.58) 0%, rgba(56,189,248,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, #FEF08A, #38BDF8, #F472B6, #FEF08A)',
  },
  'mecha-visor': {
    glow: 'radial-gradient(circle, rgba(56,189,248,0.58) 0%, rgba(14,165,233,0.22) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 170deg, #22D3EE 250deg, #E0F2FE 300deg, #0284C7 345deg, transparent 360deg)',
    sweepSpeed: '2.5s',
  },
  'frost-crystal': {
    glow: 'radial-gradient(circle, rgba(125,211,252,0.58) 0%, rgba(56,189,248,0.22) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 200deg, #BAE6FD 270deg, #FFFFFF 315deg, #38BDF8 350deg, transparent 360deg)',
  },
  'katana-cross': {
    glow: 'radial-gradient(circle, rgba(248,250,252,0.45) 0%, rgba(239,68,68,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #F8FAFC 280deg, #FFFFFF 315deg, #EF4444 350deg, transparent 360deg)',
  },
  'angel-wings': {
    glow: 'radial-gradient(circle, rgba(254,240,138,0.55) 0%, rgba(245,158,11,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #FEF08A 275deg, #FFFFFF 315deg, #F59E0B 350deg, transparent 360deg)',
  },
  'cyber-cat': {
    glow: 'radial-gradient(circle, rgba(232,121,249,0.58) 0%, rgba(34,211,238,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 160deg, #22D3EE 235deg, #FFFFFF 280deg, #E879F9 335deg, transparent 360deg)',
    sweepSpeed: '2.4s',
  },
  'lotus-bloom': {
    glow: 'radial-gradient(circle, rgba(244,114,182,0.55) 0%, rgba(253,230,138,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 200deg, #F472B6 270deg, #FDE68A 315deg, #EC4899 350deg, transparent 360deg)',
  },
  'lightning-coil': {
    glow: 'radial-gradient(circle, rgba(56,189,248,0.65) 0%, rgba(250,204,21,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 130deg, #38BDF8 205deg, #FEF08A 265deg, #FFFFFF 300deg, transparent 360deg)',
    sweepSpeed: '1.9s',
  },
  'crimson-fangs': {
    glow: 'radial-gradient(circle, rgba(225,29,72,0.58) 0%, rgba(159,18,57,0.24) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 200deg, #FB7185 270deg, #FFF1F2 315deg, #E11D48 350deg, transparent 360deg)',
  },
  'star-compass': {
    glow: 'radial-gradient(circle, rgba(251,191,36,0.52) 0%, rgba(217,119,6,0.2) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 210deg, #FBBF24 275deg, #FEF9C3 315deg, #D97706 350deg, transparent 360deg)',
  },
  'pixel-heart-frame': {
    glow: 'radial-gradient(circle, rgba(74,222,128,0.5) 0%, rgba(251,113,133,0.24) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 190deg, #4ADE80 260deg, #FACC15 310deg, #FB7185 350deg, transparent 360deg)',
  },
  'neon-kitty': {
    glow: 'radial-gradient(circle, rgba(56,189,248,0.62) 0%, rgba(244,114,182,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 150deg, #38BDF8 230deg, #FFFFFF 285deg, #F472B6 335deg, transparent 360deg)',
    sweepSpeed: '2.5s',
  },
  'ribbit-frog': {
    glow: 'radial-gradient(circle, rgba(74,222,128,0.56) 0%, rgba(22,163,74,0.22) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 200deg, #86EFAC 270deg, #FEF9C3 315deg, #22C55E 350deg, transparent 360deg)',
  },
  'cupid-neko': {
    glow: 'radial-gradient(circle, rgba(244,114,182,0.6) 0%, rgba(125,211,252,0.25) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 185deg, #F472B6 255deg, #FFFFFF 300deg, #7DD3FC 345deg, transparent 360deg)',
  },
  'kitsune-fur': {
    glow: 'radial-gradient(circle, rgba(249,115,22,0.56) 0%, rgba(56,189,248,0.24) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 195deg, #FB923C 265deg, #FFF7ED 310deg, #38BDF8 345deg, transparent 360deg)',
  },
  'seraph-heart': {
    glow: 'radial-gradient(circle, rgba(165,180,252,0.6) 0%, rgba(103,232,249,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 180deg, #A5B4FC 250deg, #FFFFFF 300deg, #67E8F9 345deg, transparent 360deg)',
  },
  'witch-broom': {
    glow: 'radial-gradient(circle, rgba(192,132,252,0.58) 0%, rgba(99,102,241,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 190deg, #C084FC 260deg, #67E8F9 310deg, #FDE047 345deg, transparent 360deg)',
  },
  'midnight-neko': {
    glow: 'radial-gradient(circle, rgba(103,232,249,0.58) 0%, rgba(192,132,252,0.3) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 145deg, #22D3EE 220deg, #C084FC 285deg, #F43F5E 340deg, transparent 360deg)',
    sweepSpeed: '2.2s',
  },
  'royal-valkyrie': {
    glow: 'radial-gradient(circle, rgba(56,189,248,0.62) 0%, rgba(219,39,119,0.3) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, #38BDF8, #FFFFFF, #F472B6, #FBBF24, #38BDF8)',
    sweepSpeed: '2.8s',
  },
  'morpho-butterfly': {
    glow: 'radial-gradient(circle, rgba(103,232,249,0.6) 0%, rgba(126,34,206,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 175deg, #67E8F9 245deg, #A5B4FC 295deg, #C084FC 345deg, transparent 360deg)',
  },
  'floral-vine': {
    glow: 'radial-gradient(circle, rgba(167,243,208,0.5) 0%, rgba(217,70,239,0.24) 60%, transparent 76%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 195deg, #4ADE80 265deg, #E879F9 315deg, #BAE6FD 350deg, transparent 360deg)',
  },
  'starlight-rainbow': {
    glow: 'radial-gradient(circle, rgba(251,191,36,0.52) 0%, rgba(165,180,252,0.3) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, #EF4444, #FACC15, #4ADE80, #38BDF8, #C084FC, #EF4444)',
  },
  'oni-horns': {
    glow: 'radial-gradient(circle, rgba(168,85,247,0.62) 0%, rgba(88,28,135,0.32) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 175deg, #A855F7 250deg, #E0E7FF 305deg, #7E22CE 345deg, transparent 360deg)',
  },
  'bunny-headset': {
    glow: 'radial-gradient(circle, rgba(244,114,182,0.58) 0%, rgba(251,113,133,0.24) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 180deg, #F472B6 250deg, #FFFFFF 300deg, #EC4899 345deg, transparent 360deg)',
    sweepSpeed: '2.6s',
  },
  'alchemist-witch': {
    glow: 'radial-gradient(circle, rgba(14,165,233,0.56) 0%, rgba(244,63,94,0.26) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 170deg, #22D3EE 245deg, #FDE047 295deg, #F43F5E 345deg, transparent 360deg)',
  },
  'royal-ribbon': {
    glow: 'radial-gradient(circle, rgba(251,191,36,0.58) 0%, rgba(219,39,119,0.28) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 180deg, #FEF08A 250deg, #FFFFFF 295deg, #EC4899 345deg, transparent 360deg)',
  },
  'foxy-ember': {
    glow: 'radial-gradient(circle, rgba(249,115,22,0.6) 0%, rgba(250,204,21,0.24) 60%, transparent 78%)',
    sweep: 'conic-gradient(from 0deg, transparent 0deg 190deg, #FACC15 260deg, #FFFBEB 305deg, #EA580C 345deg, transparent 360deg)',
  },
};

export function CosmeticAvatar({
  avatarUrl,
  displayName,
  avatarFrameId,
  size = 'md',
  className = '',
}: {
  avatarUrl?: string;
  displayName: string;
  avatarFrameId?: string;
  size?: keyof typeof AVATAR_SIZE_PX;
  className?: string;
}) {
  const px = AVATAR_SIZE_PX[size];
  const framePad = avatarFrameId ? Math.max(4, Math.round(px * 0.14)) : 0;
  const total = px + framePad * 2;
  const initial = (displayName?.trim()[0] || 'A').toUpperCase();
  const aura = avatarFrameId ? FRAME_AURA_STYLES[avatarFrameId] : undefined;

  const textSizeClass =
    size === 'xs'
      ? 'text-[10px]'
      : size === 'sm'
        ? 'text-xs'
        : size === 'md'
          ? 'text-sm'
          : size === 'lg'
            ? 'text-xl'
            : 'text-2xl';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: total, height: total }}
    >
      {/* Breathing Neon / Radiant Aura Behind Border */}
      {avatarFrameId && (
        <span
          aria-hidden="true"
          className="cosmetic-aura-breath pointer-events-none absolute rounded-full z-0"
          style={{
            inset: -Math.max(2, Math.round(framePad * 0.45)),
            filter: `blur(${Math.max(3, Math.round(px * 0.1))}px)`,
            background:
              aura?.glow ||
              'radial-gradient(circle, rgba(167,139,250,0.45) 0%, transparent 72%)',
          }}
        />
      )}

      {/* Rotating Conic Energy Light-Sweep Ring */}
      {avatarFrameId && (
        <span
          aria-hidden="true"
          className="cosmetic-sweep-spin pointer-events-none absolute rounded-full z-[15]"
          style={{
            inset: Math.max(1, Math.round(framePad * 0.2)),
            background:
              aura?.sweep ||
              'conic-gradient(from 0deg, transparent 0deg 220deg, #A78BFA 290deg, #FFFFFF 325deg, transparent 360deg)',
            animationDuration: aura?.sweepSpeed || '3.2s',
            WebkitMask:
              'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.4px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.4px))',
            opacity: 0.92,
          }}
        />
      )}

      {/* Frame Overlay SVG */}
      {avatarFrameId && <AvatarFrameArt frameId={avatarFrameId} size={total} />}

      {/* Inner Avatar Circle */}
      <div
        className="relative rounded-full bg-elevated border border-strong flex items-center justify-center overflow-hidden z-10"
        style={{ width: px, height: px }}
      >
        {avatarUrl ? (
          <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
        ) : (
          <span className={`font-display font-bold text-accent ${textSizeClass}`}>
            {initial}
          </span>
        )}
      </div>
    </div>
  );
}

function AvatarFrameArt({ frameId, size }: { frameId: string; size: number }) {
  const uid = React.useId().replace(/:/g, '');
  switch (frameId) {
    case 'xmas-wreath-frame':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`xmasPine-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1B6B4D" />
              <stop offset="50%" stopColor="#0E4430" />
              <stop offset="100%" stopColor="#155E43" />
            </linearGradient>
            <linearGradient id={`xmasGold-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F5C451" />
              <stop offset="50%" stopColor="#FAF6EE" />
              <stop offset="100%" stopColor="#D99A2B" />
            </linearGradient>
          </defs>
          {/* Deep evergreen wreath base */}
          <circle cx="50" cy="50" r="45.5" fill="none" stroke="#08241A" strokeWidth="7.5" />
          <circle cx="50" cy="50" r="45" fill="none" stroke={`url(#xmasPine-${uid})`} strokeWidth="5.4" />
          {/* Delicate gold garland wire */}
          <circle
            cx="50"
            cy="50"
            r="46.6"
            fill="none"
            stroke={`url(#xmasGold-${uid})`}
            strokeWidth="1.2"
            strokeDasharray="6 5"
            strokeOpacity="0.82"
          />
          {/* Subtle holly berry & fairy light dots around wreath */}
          {[
            { cx: 50, cy: 4.5, r: 2.3, fill: '#F5C451' },
            { cx: 81, cy: 17, r: 2.1, fill: '#E11D48' },
            { cx: 95, cy: 50, r: 2.2, fill: '#F5C451' },
            { cx: 82, cy: 82, r: 2.1, fill: '#E11D48' },
            { cx: 18, cy: 82, r: 2.1, fill: '#E11D48' },
            { cx: 5, cy: 50, r: 2.2, fill: '#F5C451' },
            { cx: 19, cy: 17, r: 2.1, fill: '#E11D48' },
          ].map((dot, idx) => (
            <circle
              key={idx}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={dot.fill}
              className="xmas-bulb-twinkle"
              style={{ animationDelay: `${idx * 0.35}s` }}
            />
          ))}
          {/* Crimson velvet ribbon bow at bottom */}
          <g transform="translate(50, 92)">
            <path d="M-2 0 L-13 -6 C-16 -2 -14 5 -9 6 Z" fill="#C81E3A" stroke="#881337" strokeWidth="0.9" />
            <path d="M2 0 L13 -6 C16 -2 14 5 9 6 Z" fill="#E11D48" stroke="#881337" strokeWidth="0.9" />
            <path d="M-2 2 L-8 11 L-3 9 Z" fill="#9F1239" />
            <path d="M2 2 L8 11 L3 9 Z" fill="#BE123C" />
            <circle cx="0" cy="0.5" r="3" fill="#F5C451" stroke="#92400E" strokeWidth="0.8" />
          </g>
        </svg>
      );

    case 'zeostream-pikachu':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`zeoPikaGold-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF9C3" />
              <stop offset="40%" stopColor="#FACC15" />
              <stop offset="78%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
            <linearGradient id={`zeoPikaCyan-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="50%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#FACC15" />
            </linearGradient>
            <filter id={`zeoBoltGlow-${uid}`} x="-35%" y="-35%" width="170%" height="170%">
              <feDropShadow dx="0" dy="0" stdDeviation="1.6" floodColor="#FACC15" floodOpacity="0.95" />
            </filter>
          </defs>

          {/* Primary High-Voltage Gold Ring + Dark Outer Bevel */}
          <circle cx="50" cy="50" r="46" fill="none" stroke="#181204" strokeWidth="7.5" />
          <circle cx="50" cy="50" r="44.5" fill="none" stroke={`url(#zeoPikaGold-${uid})`} strokeWidth="5" />
          <circle cx="50" cy="50" r="41.4" fill="none" stroke="#FEF08A" strokeOpacity="0.7" strokeWidth="1" />

          {/* Counter-Rotating Crackling Electric Arcs */}
          <circle
            cx="50"
            cy="50"
            r="48.5"
            fill="none"
            stroke={`url(#zeoPikaCyan-${uid})`}
            strokeWidth="1.7"
            strokeDasharray="11 7 4 9"
            strokeLinecap="round"
            className="cosmetic-orbit-fast"
          />
          <circle
            cx="50"
            cy="50"
            r="42.5"
            fill="none"
            stroke="#38BDF8"
            strokeOpacity="0.78"
            strokeWidth="1.2"
            strokeDasharray="6 11"
            strokeLinecap="round"
            className="cosmetic-orbit-ccw"
          />

          {/* Four Snapping Anime Lightning Strikes Around the Border */}
          <g filter={`url(#zeoBoltGlow-${uid})`}>
            {/* Top-Left Strike */}
            <g className="cosmetic-lightning-strike">
              <path
                d="M11 22 L19 14 L16 20 L23 16 L15 26 L17 21 Z"
                fill="#FEF08A"
                stroke="#F59E0B"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <path d="M5 14 L12 18 L9 22" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Top-Right Strike */}
            <g className="cosmetic-lightning-strike" style={{ animationDelay: '-0.48s' }}>
              <path
                d="M89 22 L81 14 L84 20 L77 16 L85 26 L83 21 Z"
                fill="#FEF08A"
                stroke="#F59E0B"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <path d="M95 14 L88 18 L91 22" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Bottom-Left Strike */}
            <g className="cosmetic-lightning-strike" style={{ animationDelay: '-0.92s' }}>
              <path
                d="M10 78 L18 86 L15 80 L23 84 L14 73 L17 79 Z"
                fill="#FEF9C3"
                stroke="#EA580C"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <path d="M4 84 L12 81 L9 76" fill="none" stroke="#38BDF8" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Bottom-Right Strike */}
            <g className="cosmetic-lightning-strike" style={{ animationDelay: '-1.24s' }}>
              <path
                d="M90 78 L82 86 L85 80 L77 84 L86 73 L83 79 Z"
                fill="#FEF9C3"
                stroke="#EA580C"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <path d="M96 84 L88 81 L91 76" fill="none" stroke="#38BDF8" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </g>

          {/* ZeoStream Top Volt Crest */}
          <g className="cosmetic-frame-pulse">
            <path
              d="M36 7 L43 -1 L50 2 L57 -1 L64 7 L59 13 L41 13 Z"
              fill="#11131B"
              stroke={`url(#zeoPikaGold-${uid})`}
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {/* Glowing Zeo Z-Bolt Insignia */}
            <path
              d="M45 3.2 H55 L48.5 7.4 H54.2 L46.2 11.4 L49.4 7.9 H45.2 Z"
              fill="#FACC15"
              stroke="#FEF9C3"
              strokeWidth="0.5"
              strokeLinejoin="round"
            />
            <circle cx="38.5" cy="7.5" r="1.4" fill="#EF4444" />
            <circle cx="61.5" cy="7.5" r="1.4" fill="#38BDF8" />
          </g>

          {/* Running Pikachu & Electric Volt Tackle Orbit */}
          <g className="cosmetic-pika-orbit">
            {/* Chasing Electric Speed Trails Behind Pikachu */}
            <path
              d="M20 14 Q 31 5 44 6"
              fill="none"
              stroke="#FACC15"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.92"
            />
            <path
              d="M15 19 Q 27 8 42 8.5"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="4 3"
              opacity="0.9"
            />
            <path
              d="M27 9 L31 6 L30 9.5 L35 7"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Running Pikachu Character at Rim (Head Facing Forward Clockwise) */}
            <g className="cosmetic-pika-stride">
              {/* Electric Auric Halo Behind Pikachu */}
              <circle cx="51" cy="5.5" r="9.5" fill="#FACC15" fillOpacity="0.22" />

              {/* Signature Jagged Lightning Tail */}
              <path
                d="M41.5 6.8 L37 3.8 L39.2 1.2 L33.5 -2.2 L36.6 -3.8 L31.2 -7 L35.2 -6 L38.8 -2.8 L36.5 -0.8 L41 2.2 L39.4 4.4 L43 6 Z"
                fill="#FACC15"
                stroke="#92400E"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <path d="M40.8 6.4 L43 5.9 L42.2 4.7 L40 5.4 Z" fill="#92400E" />

              {/* Sprinting Torso & Paws */}
              <ellipse cx="48.2" cy="6.6" rx="5.3" ry="3.8" fill="#FACC15" stroke="#B45309" strokeWidth="0.75" />
              {/* Brown Dorsal Stripes */}
              <path d="M44.8 4.4 L46.2 6.8 M47 3.8 L48.3 6.2" stroke="#92400E" strokeWidth="1.15" strokeLinecap="round" />
              {/* Running Front & Hind Paws */}
              <ellipse cx="44.2" cy="9.8" rx="2.1" ry="1.1" transform="rotate(-18 44.2 9.8)" fill="#FACC15" stroke="#B45309" strokeWidth="0.65" />
              <ellipse cx="52.4" cy="9.6" rx="1.9" ry="1.1" transform="rotate(22 52.4 9.6)" fill="#FACC15" stroke="#B45309" strokeWidth="0.65" />

              {/* Swept-Back Pointed Ears with Black Tips */}
              <path d="M51 2.8 L46.5 -4.2 L52.5 0.6 Z" fill="#FACC15" stroke="#B45309" strokeWidth="0.65" strokeLinejoin="round" />
              <path d="M46.5 -4.2 L48.9 -0.5 L50.4 -1.4 Z" fill="#18181B" />
              <path d="M54.2 2.4 L52.6 -5.2 L56.8 1.2 Z" fill="#FACC15" stroke="#B45309" strokeWidth="0.65" strokeLinejoin="round" />
              <path d="M52.6 -5.2 L53.4 -1.2 L55.1 -1.8 Z" fill="#18181B" />

              {/* Pikachu Head */}
              <circle cx="54" cy="5.2" r="4.3" fill="#FACC15" stroke="#B45309" strokeWidth="0.75" />
              {/* Expressive Eye + Shine */}
              <circle cx="55.8" cy="4.4" r="0.95" fill="#111827" />
              <circle cx="56.1" cy="4.1" r="0.32" fill="#FFFFFF" />
              {/* Tiny Nose & Smile */}
              <circle cx="57.9" cy="5.2" r="0.45" fill="#111827" />
              <path d="M56.2 6.5 Q 57.1 7.1 57.8 6.4" fill="none" stroke="#92400E" strokeWidth="0.55" strokeLinecap="round" />
              {/* Sparking Crimson Electric Cheek */}
              <circle cx="54.2" cy="6.6" r="1.35" fill="#EF4444" />
              <path d="M53.2 7.8 L51.4 9.4 L53.5 9.2" fill="none" stroke="#FEF08A" strokeWidth="0.9" strokeLinecap="round" />
            </g>

            {/* Opposite-Side Electric Volt Orb & Mini Thunderbolt Trail */}
            <g>
              <path
                d="M78 86 Q 66 95 52 94"
                fill="none"
                stroke="#FACC15"
                strokeWidth="2.1"
                strokeLinecap="round"
                opacity="0.88"
              />
              <path
                d="M82 81 Q 70 92 55 92.2"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeDasharray="3 3"
              />
              <circle cx="50" cy="94" r="3.4" fill="#FEF08A" stroke="#F59E0B" strokeWidth="0.8" />
              <path d="M48.5 94 L50.8 91.2 L50.2 93.6 L52.5 93.2 L49.6 96.8 L50.3 94.3 Z" fill="#EF4444" />
            </g>
          </g>

          {/* Rising Static Electric Sparks */}
          <path d="M16 48 L19 44 L18 47 L21 47 L17 51" fill="#FEF08A" className="cosmetic-frame-rise" />
          <path d="M84 46 L87 42 L86 45 L89 45 L85 49" fill="#38BDF8" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
          <circle cx="24" cy="30" r="1.4" fill="#FACC15" className="cosmetic-frame-twinkle" />
          <circle cx="77" cy="31" r="1.4" fill="#FFFFFF" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.8s' }} />
        </svg>
      );

    case 'crown-of-gold':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="45%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#gold-${uid})`} strokeWidth="6" />
          <circle cx="50" cy="50" r="48.5" fill="none" stroke="#FDE68A" strokeOpacity="0.65" strokeWidth="1.2" strokeDasharray="10 8" className="cosmetic-orbit-cw" />
          <g className="cosmetic-orbit-cw">
            <circle cx="94.5" cy="50" r="2.2" fill="#FFFFFF" />
            <circle cx="5.5" cy="50" r="2.2" fill="#FEF08A" />
          </g>
          <g className="cosmetic-frame-pulse">
            <path d="M34 11 L38 -2 L45 5 L50 -5 L55 5 L62 -2 L66 11 Z" fill={`url(#gold-${uid})`} stroke="#78350F" strokeWidth="1.2" strokeLinejoin="round" />
            <circle cx="50" cy="4" r="2" fill="#EF4444" />
            <circle cx="40" cy="6" r="1.6" fill="#38BDF8" />
            <circle cx="60" cy="6" r="1.6" fill="#38BDF8" />
          </g>
        </svg>
      );

    case 'void-flame':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`flame-${uid}`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#EA580C" />
              <stop offset="50%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#FDE047" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#flame-${uid})`} strokeWidth="5" />
          <g className="cosmetic-orbit-fast">
            <circle cx="50" cy="4.5" r="5" fill="#F97316" stroke="#FEF08A" strokeWidth="1.3" />
            <circle cx="88" cy="70" r="4.5" fill="#EA580C" stroke="#FDE047" strokeWidth="1.3" />
            <circle cx="12" cy="70" r="4.5" fill="#EA580C" stroke="#FDE047" strokeWidth="1.3" />
          </g>
          <circle cx="24" cy="18" r="2" fill="#FEF08A" className="cosmetic-frame-rise" />
          <circle cx="78" cy="24" r="1.8" fill="#FB923C" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
        </svg>
      );

    case 'bloodweb':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#DC2626" strokeWidth="4.5" strokeOpacity="0.92" />
          <g className="cosmetic-frame-pulse">
            <path d="M50 2 L54 11 L62 6 M94 35 L86 42 L97 49 M84 85 L77 78 L72 93 M16 84 L22 77 L11 71 M7 36 L14 42 L3 49" fill="none" stroke="#F87171" strokeWidth="2.4" strokeLinecap="round" />
          </g>
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="4" r="2.5" fill="#FCA5A5" />
            <circle cx="93" cy="50" r="2.2" fill="#EF4444" />
            <circle cx="7" cy="50" r="2.2" fill="#FCA5A5" />
          </g>
        </svg>
      );

    case 'the-entity':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="43" fill="none" stroke="#F97316" strokeOpacity="0.68" strokeWidth="2.8" />
          <g className="cosmetic-frame-sway">
            <path d="M12 68 C0 44, 4 20, 26 6 C14 22, 10 42, 16 62 Z" fill="#1F1209" stroke="#EA580C" strokeWidth="1.5" />
            <path d="M88 68 C100 44, 96 20, 74 6 C86 22, 90 42, 84 62 Z" fill="#1F1209" stroke="#EA580C" strokeWidth="1.5" />
          </g>
          <path d="M22 88 C36 97, 64 97, 78 88" fill="none" stroke="#FB923C" strokeWidth="3" strokeLinecap="round" />
          <g className="cosmetic-orbit-ccw">
            <circle cx="50" cy="5" r="2.3" fill="#FB923C" />
            <circle cx="50" cy="95" r="2.3" fill="#FDE047" />
          </g>
        </svg>
      );

    case 'darkmoon':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#CBD5E1" strokeWidth="4" strokeDasharray="190 40" strokeLinecap="round" className="cosmetic-orbit-cw" />
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#475569" strokeWidth="2.5" strokeDasharray="90 50" strokeLinecap="round" className="cosmetic-orbit-ccw" />
          <circle cx="84" cy="22" r="2.4" fill="#F8FAFC" className="cosmetic-frame-twinkle" />
          <circle cx="18" cy="79" r="2" fill="#94A3B8" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
        </svg>
      );

    case 'web-weaver':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#E2E8F0" strokeWidth="3" strokeOpacity="0.92" />
          <path d="M50 3 L50 14 M83 17 L76 24 M97 50 L86 50 M83 83 L76 76 M50 97 L50 86 M17 83 L24 76 M3 50 L14 50 M17 17 L24 24" stroke="#F8FAFC" strokeWidth="1.6" strokeOpacity="0.9" className="cosmetic-orbit-cw" />
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="10 6" className="cosmetic-orbit-ccw" />
        </svg>
      );

    case 'crescent-dreams':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`moon-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#93C5FD" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#moon-${uid})`} strokeWidth="4.5" />
          <g className="cosmetic-frame-float">
            <ellipse cx="30" cy="88" rx="14" ry="7" fill="#E2E8F0" fillOpacity="0.92" />
            <ellipse cx="70" cy="88" rx="14" ry="7" fill="#CBD5E1" fillOpacity="0.92" />
            <ellipse cx="50" cy="91" rx="18" ry="8" fill="#F8FAFC" fillOpacity="0.95" />
          </g>
          <circle cx="16" cy="22" r="2.4" fill="#FDE68A" className="cosmetic-frame-twinkle" />
          <circle cx="84" cy="20" r="2" fill="#E0F2FE" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="5.5" r="2" fill="#FFFFFF" />
          </g>
        </svg>
      );

    case 'sky-nimbus':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`nimbus-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#93C5FD" />
              <stop offset="35%" stopColor="#F9A8D4" />
              <stop offset="70%" stopColor="#FDE68A" />
              <stop offset="100%" stopColor="#6EE7B7" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44.5" fill="none" stroke={`url(#nimbus-${uid})`} strokeWidth="5.5" className="cosmetic-orbit-cw" />
          <g className="cosmetic-frame-float">
            <ellipse cx="50" cy="8" rx="20" ry="7" fill="#E0F2FE" />
            <ellipse cx="38" cy="10" rx="10" ry="6" fill="#FFFFFF" />
            <ellipse cx="62" cy="10" rx="10" ry="6" fill="#FFFFFF" />
            <ellipse cx="34" cy="90" rx="12" ry="6" fill="#F8FAFC" />
            <ellipse cx="66" cy="90" rx="12" ry="6" fill="#F8FAFC" />
          </g>
          <circle cx="14" cy="30" r="2" fill="#FDE047" className="cosmetic-frame-twinkle" />
          <circle cx="86" cy="70" r="2" fill="#A5F3FC" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
        </svg>
      );

    case 'cyber-circuit':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`cyber-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#22D3EE" />
              <stop offset="100%" stopColor="#E879F9" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#cyber-${uid})`} strokeWidth="3.8" />
          <circle cx="50" cy="50" r="48.5" fill="none" stroke="#22D3EE" strokeWidth="1.8" strokeDasharray="14 8" className="cosmetic-orbit-fast" />
          <g className="cosmetic-orbit-ccw">
            <circle cx="50" cy="2" r="2.6" fill="#E879F9" />
            <circle cx="50" cy="98" r="2.6" fill="#22D3EE" />
          </g>
        </svg>
      );

    case 'sakura-halo':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#F9A8D4" strokeWidth="4.2" strokeOpacity="0.92" />
          <g className="cosmetic-orbit-cw">
            {[
              [18, 18],
              [82, 22],
              [80, 82],
              [16, 78],
            ].map(([cx, cy], i) => (
              <g key={i} transform={`translate(${cx}, ${cy})`}>
                <circle cx="0" cy="-3.5" r="3" fill="#FBCFE8" />
                <circle cx="3.3" cy="1.2" r="3" fill="#F9A8D4" />
                <circle cx="-3.3" cy="1.2" r="3" fill="#F9A8D4" />
                <circle cx="0" cy="0" r="1.4" fill="#FDE047" />
              </g>
            ))}
          </g>
          <circle cx="12" cy="48" r="1.8" fill="#FBCFE8" className="cosmetic-frame-rise" />
          <circle cx="88" cy="52" r="1.8" fill="#F9A8D4" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
        </svg>
      );

    case 'bronze-crest':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`bronze-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDBA74" />
              <stop offset="50%" stopColor="#D97706" />
              <stop offset="100%" stopColor="#9A3412" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#bronze-${uid})`} strokeWidth="4.5" />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="6" r="3.2" fill="#FDBA74" stroke="#FFFBEB" strokeWidth="0.8" />
            <circle cx="50" cy="94" r="3.2" fill="#D97706" stroke="#FEF3C7" strokeWidth="0.8" />
          </g>
        </svg>
      );

    case 'silver-laurel':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`silver-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="50%" stopColor="#94A3B8" />
              <stop offset="100%" stopColor="#E2E8F0" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#silver-${uid})`} strokeWidth="4.5" />
          <path d="M18 74 Q8 50 20 24 M82 74 Q92 50 80 24" fill="none" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="4 4" className="cosmetic-frame-pulse" />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="6" r="2.2" fill="#FFFFFF" />
          </g>
        </svg>
      );

    case 'jade-lotus':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#10B981" strokeWidth="4.5" />
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#6EE7B7" strokeWidth="1.4" strokeDasharray="10 6" className="cosmetic-orbit-cw" />
          <g className="cosmetic-frame-pulse">
            <path d="M44 8 Q50 -2 56 8 Z" fill="#34D399" />
            <path d="M44 92 Q50 102 56 92 Z" fill="#34D399" />
          </g>
        </svg>
      );

    case 'amethyst-eclipse':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`amethyst-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F0ABFC" />
              <stop offset="50%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#4C1D95" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44.5" fill="none" stroke={`url(#amethyst-${uid})`} strokeWidth="5" />
          <g className="cosmetic-orbit-cw">
            <circle cx="82" cy="20" r="3.6" fill="#F0ABFC" />
            <circle cx="18" cy="80" r="3" fill="#C084FC" />
          </g>
          <circle cx="16" cy="24" r="1.8" fill="#FAE8FF" className="cosmetic-frame-twinkle" />
        </svg>
      );

    case 'eternal-crown':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`eternal-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="35%" stopColor="#38BDF8" />
              <stop offset="70%" stopColor="#F472B6" />
              <stop offset="100%" stopColor="#FEF08A" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44.5" fill="none" stroke={`url(#eternal-${uid})`} strokeWidth="5.5" />
          <circle cx="50" cy="50" r="49" fill="none" stroke="#FEF08A" strokeWidth="1.6" strokeDasharray="12 8" className="cosmetic-orbit-cw" />
          <g className="cosmetic-orbit-ccw">
            <circle cx="50" cy="1" r="2.5" fill="#38BDF8" />
            <circle cx="50" cy="99" r="2.5" fill="#F472B6" />
          </g>
          <polygon points="50,-4 54,6 46,6" fill="#FEF08A" className="cosmetic-frame-pulse" />
        </svg>
      );

    case 'mecha-visor':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#38BDF8" strokeWidth="4" strokeDasharray="34 10" className="cosmetic-orbit-cw" />
          <path d="M12 24 L24 12 M88 24 L76 12 M12 76 L24 88 M88 76 L76 88" stroke="#22D3EE" strokeWidth="3.5" strokeLinecap="round" className="cosmetic-zap-flash" />
          <rect x="44" y="2" width="12" height="5" rx="1.5" fill="#22D3EE" className="cosmetic-frame-pulse" />
          <rect x="44" y="93" width="12" height="5" rx="1.5" fill="#0284C7" className="cosmetic-frame-pulse" style={{ animationDelay: '-1s' }} />
        </svg>
      );

    case 'frost-crystal':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`frost-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E0F2FE" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#BAE6FD" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#frost-${uid})`} strokeWidth="4.5" />
          <g className="cosmetic-orbit-cw">
            <polygon points="50,0 54,7 50,12 46,7" fill="#E0F2FE" />
            <polygon points="50,100 54,93 50,88 46,93" fill="#7DD3FC" />
            <polygon points="0,50 7,46 12,50 7,54" fill="#BAE6FD" />
            <polygon points="100,50 93,46 88,50 93,54" fill="#BAE6FD" />
          </g>
          <circle cx="18" cy="18" r="2" fill="#FFFFFF" className="cosmetic-frame-twinkle" />
          <circle cx="82" cy="82" r="2" fill="#7DD3FC" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
        </svg>
      );

    case 'katana-cross':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#CBD5E1" strokeWidth="4" />
          <line x1="10" y1="90" x2="90" y2="10" stroke="#F8FAFC" strokeWidth="3.2" strokeLinecap="round" className="cosmetic-zap-flash" />
          <line x1="90" y1="90" x2="10" y2="10" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="17" cy="83" r="3.6" fill="#EF4444" stroke="#FDE68A" strokeWidth="1.2" className="cosmetic-frame-pulse" />
          <circle cx="83" cy="83" r="3.6" fill="#EF4444" stroke="#FDE68A" strokeWidth="1.2" className="cosmetic-frame-pulse" style={{ animationDelay: '-1s' }} />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="6" r="2" fill="#FFFFFF" />
          </g>
        </svg>
      );

    case 'angel-wings':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`wing-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF9C3" />
              <stop offset="100%" stopColor="#FBBF24" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="none" stroke={`url(#wing-${uid})`} strokeWidth="4" />
          <g className="cosmetic-frame-wing">
            <path d="M12 66 C-2 46, 0 22, 18 14 C10 28, 12 48, 18 62 Z" fill="#FFFBEB" stroke="#F59E0B" strokeWidth="1.3" />
            <path d="M88 66 C102 46, 100 22, 82 14 C90 28, 88 48, 82 62 Z" fill="#FFFBEB" stroke="#F59E0B" strokeWidth="1.3" />
          </g>
          <ellipse cx="50" cy="5" rx="14" ry="3.2" fill="none" stroke="#FEF08A" strokeWidth="2.4" className="cosmetic-frame-float" />
          <circle cx="24" cy="86" r="1.8" fill="#FEF08A" className="cosmetic-frame-twinkle" />
          <circle cx="76" cy="86" r="1.8" fill="#FEF08A" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
        </svg>
      );

    case 'cyber-cat':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#E879F9" strokeWidth="4" />
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#22D3EE" strokeWidth="1.5" strokeDasharray="16 10" className="cosmetic-orbit-fast" />
          <polygon points="16,26 12,3 34,14" fill="#1E1B4B" stroke="#22D3EE" strokeWidth="2.4" strokeLinejoin="round" className="cosmetic-zap-flash" />
          <polygon points="84,26 88,3 66,14" fill="#1E1B4B" stroke="#22D3EE" strokeWidth="2.4" strokeLinejoin="round" className="cosmetic-zap-flash" style={{ animationDelay: '-0.9s' }} />
          <circle cx="50" cy="94" r="3.4" fill="#22D3EE" className="cosmetic-frame-pulse" />
        </svg>
      );

    case 'lotus-bloom':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#F472B6" strokeWidth="4" />
          <circle cx="50" cy="50" r="48" fill="none" stroke="#FDE68A" strokeWidth="1.4" strokeDasharray="12 8" className="cosmetic-orbit-cw" />
          <g className="cosmetic-frame-pulse">
            <path d="M40 8 Q50 -3 60 8 Q50 14 40 8 Z" fill="#FBCFE8" stroke="#EC4899" strokeWidth="1" />
            <path d="M40 92 Q50 103 60 92 Q50 86 40 92 Z" fill="#FBCFE8" stroke="#EC4899" strokeWidth="1" />
          </g>
        </svg>
      );

    case 'lightning-coil':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#38BDF8" strokeWidth="4.2" />
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#FEF08A" strokeWidth="1.6" strokeDasharray="8 12" className="cosmetic-orbit-fast" />
          <polyline points="48,1 55,8 46,12 52,20" fill="none" stroke="#FEF08A" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="cosmetic-zap-flash" />
          <polyline points="98,48 91,54 95,60 87,64" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="cosmetic-zap-flash" style={{ animationDelay: '-0.6s' }} />
          <polyline points="2,52 9,46 5,40 13,36" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="cosmetic-zap-flash" style={{ animationDelay: '-1.2s' }} />
        </svg>
      );

    case 'crimson-fangs':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#E11D48" strokeWidth="4" />
          <g className="cosmetic-frame-pulse">
            <polygon points="36,92 40,81 44,93" fill="#F8FAFC" stroke="#9F1239" strokeWidth="0.8" />
            <polygon points="56,93 60,81 64,92" fill="#F8FAFC" stroke="#9F1239" strokeWidth="0.8" />
            <circle cx="50" cy="6" r="3.4" fill="#FB7185" />
          </g>
          <g className="cosmetic-orbit-cw">
            <circle cx="94" cy="50" r="2.2" fill="#FB7185" />
            <circle cx="6" cy="50" r="2.2" fill="#E11D48" />
          </g>
        </svg>
      );

    case 'star-compass':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#FBBF24" strokeWidth="3.5" />
          <g className="cosmetic-orbit-cw">
            <polygon points="50,-1 53,9 47,9" fill="#FEF08A" />
            <polygon points="50,101 53,91 47,91" fill="#F59E0B" />
            <polygon points="-1,50 9,47 9,53" fill="#F59E0B" />
            <polygon points="101,50 91,47 91,53" fill="#F59E0B" />
          </g>
        </svg>
      );

    case 'pixel-heart-frame':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="#4ADE80" strokeWidth="4" strokeDasharray="8 4" className="cosmetic-orbit-cw" />
          <path d="M44 4 h4 v4 h4 v-4 h4 v6 h-2 v2 h-2 v2 h-4 v-2 h-2 v-2 h-2 Z" fill="#FB7185" className="cosmetic-frame-pulse" />
          <rect x="46" y="92" width="8" height="4" fill="#FACC15" className="cosmetic-frame-pulse" style={{ animationDelay: '-1s' }} />
        </svg>
      );

    case 'neon-kitty':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`nk-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#E0F2FE" />
              <stop offset="100%" stopColor="#FBCFE8" />
            </linearGradient>
          </defs>
          {/* Orbiting Neon Spark Ring */}
          <circle cx="50" cy="50" r="47" fill="none" stroke="#38BDF8" strokeOpacity="0.55" strokeWidth="1.6" strokeDasharray="16 10" className="cosmetic-orbit-fast" />
          <g className="cosmetic-orbit-fast">
            <circle cx="50" cy="3" r="2.4" fill="#67E8F9" />
            <circle cx="50" cy="97" r="2.2" fill="#F472B6" />
          </g>
          {/* Swishing neon tail */}
          <g className="cosmetic-frame-sway">
            <path d="M84 72 C99 58, 102 26, 94 6" fill="none" stroke="#38BDF8" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M84 72 C99 58, 102 26, 94 6" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M97 40 C99 27, 98 16, 94 6" fill="none" stroke="#F472B6" strokeWidth="2.4" strokeLinecap="round" />
          </g>
          {/* Cat ears */}
          <polygon points="15,32 10,5 35,17" fill="#F8FAFC" stroke="#38BDF8" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="17,27 14,11 29,18" fill="#F472B6" className="cosmetic-frame-pulse" />
          <polygon points="85,32 90,5 65,17" fill="#F8FAFC" stroke="#38BDF8" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="83,27 86,11 71,18" fill="#F472B6" className="cosmetic-frame-pulse" />
          {/* Main Frost Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#nk-${uid})`} strokeWidth="5.5" />
          <circle cx="50" cy="50" r="41" fill="none" stroke="#38BDF8" strokeWidth="1.2" strokeOpacity="0.85" />
          {/* Cheek fur & whisker marks */}
          <path d="M6 52 L14 55 L5 58 M94 52 L86 55 L95 58" stroke="#FB7185" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="14" cy="56" rx="4.5" ry="2.2" fill="#F43F5E" className="cosmetic-frame-pulse" />
          <ellipse cx="86" cy="56" rx="4.5" ry="2.2" fill="#F43F5E" className="cosmetic-frame-pulse" />
          {/* Purple Collar & Chiming Bell */}
          <path d="M22 86 Q50 99 78 86" fill="none" stroke="#7E22CE" strokeWidth="5.2" strokeLinecap="round" />
          <g className="cosmetic-frame-sway">
            <circle cx="50" cy="94" r="4.6" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.2" />
            <circle cx="50" cy="95.5" r="1.2" fill="#78350F" />
          </g>
        </svg>
      );

    case 'ribbit-frog':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`frog-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4ADE80" />
              <stop offset="55%" stopColor="#16A34A" />
              <stop offset="100%" stopColor="#15803D" />
            </linearGradient>
          </defs>
          {/* Orbiting Pond Firefly */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2" r="2.6" fill="#FEF08A" />
            <circle cx="50" cy="98" r="2.2" fill="#86EFAC" />
          </g>
          {/* Frog legs & webbed feet */}
          <g className="cosmetic-frame-sway">
            <path d="M16 74 C4 74, 4 56, 11 46" fill="none" stroke="#16A34A" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M84 74 C96 74, 96 56, 89 46" fill="none" stroke="#16A34A" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M26 88 L15 99 M26 88 L22 101 M26 88 L31 99" stroke="#22C55E" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M74 88 L85 99 M74 88 L78 101 M74 88 L69 99" stroke="#22C55E" strokeWidth="2.6" strokeLinecap="round" />
          </g>
          {/* Main emerald ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#frog-${uid})`} strokeWidth="6" />
          <circle cx="50" cy="50" r="46" fill="none" stroke="#86EFAC" strokeOpacity="0.5" strokeWidth="1.2" />
          {/* Frog Eye Bumps */}
          <circle cx="24" cy="14" r="8.5" fill="#16A34A" stroke="#86EFAC" strokeWidth="1.3" />
          <circle cx="76" cy="14" r="8.5" fill="#16A34A" stroke="#86EFAC" strokeWidth="1.3" />
          <circle cx="24" cy="14" r="5.5" fill="#FEF9C3" />
          <circle cx="76" cy="14" r="5.5" fill="#FEF9C3" />
          <circle cx="25.5" cy="14.2" r="2.7" fill="#0F172A" />
          <circle cx="74.5" cy="14.2" r="2.7" fill="#0F172A" />
          <circle cx="26.5" cy="13" r="1.2" fill="#FFFFFF" className="cosmetic-frame-twinkle" />
          <circle cx="75.5" cy="13" r="1.2" fill="#FFFFFF" className="cosmetic-frame-twinkle" />
          {/* Rising Pond Dew Bubbles */}
          <circle cx="8" cy="34" r="2.2" fill="#A7F3D0" className="cosmetic-frame-rise" />
          <circle cx="92" cy="32" r="2" fill="#6EE7B7" className="cosmetic-frame-rise" style={{ animationDelay: '-1.2s' }} />
        </svg>
      );

    case 'cupid-neko':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`cn-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F9A8D4" />
              <stop offset="50%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#F472B6" />
            </linearGradient>
          </defs>
          {/* Orbiting Cupid Sparkles */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3.5" r="2.3" fill="#FFF1F2" />
            <circle cx="96.5" cy="50" r="2.3" fill="#7DD3FC" />
          </g>
          {/* Breathing Wings */}
          <g className="cosmetic-frame-wing">
            <path d="M40 87 C22 88, 6 77, 1 65 C13 71, 24 72, 34 78 Z" fill="#FFF1F2" stroke="#F9A8D4" strokeWidth="1.4" />
            <path d="M60 87 C78 88, 94 77, 99 65 C87 71, 76 72, 66 78 Z" fill="#FFF1F2" stroke="#F9A8D4" strokeWidth="1.4" />
          </g>
          {/* Cat Ears */}
          <polygon points="22,22 21,5 38,14" fill="#EC4899" stroke="#FBCFE8" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="24,18 24,9 34,14" fill="#38BDF8" />
          <polygon points="78,22 79,5 62,14" fill="#EC4899" stroke="#FBCFE8" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="76,18 76,9 66,14" fill="#38BDF8" />
          {/* Ring + cyan inner neon line */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#cn-${uid})`} strokeWidth="5.8" />
          <circle cx="50" cy="50" r="40.5" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeOpacity="0.92" />
          {/* Rising Pink Micro-Heart */}
          <path d="M36 80 C33 77, 33 74, 35.5 74 C36.5 74, 37 75, 37 75 C37 75, 37.5 74, 38.5 74 C41 74, 41 77, 38 80 Z" fill="#FBCFE8" className="cosmetic-frame-rise" />
          <path d="M62 80 C59 77, 59 74, 61.5 74 C62.5 74, 63 75, 63 75 C63 75, 63.5 74, 64.5 74 C67 74, 67 77, 64 80 Z" fill="#7DD3FC" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
          {/* Pulsing Crystal Heart */}
          <g className="cosmetic-frame-pulse">
            <path d="M50 98 C40 91, 39 82, 46 82 C48.5 82, 50 84.5, 50 84.5 C50 84.5, 51.5 82, 54 82 C61 82, 60 91, 50 98 Z" fill="#7DD3FC" stroke="#F472B6" strokeWidth="1.8" />
          </g>
        </svg>
      );

    case 'kitsune-fur':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`kf-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EA580C" />
              <stop offset="45%" stopColor="#F97316" />
              <stop offset="65%" stopColor="#FFF1F2" />
              <stop offset="100%" stopColor="#FDE2E4" />
            </linearGradient>
          </defs>
          {/* Orbiting Foxfire Spirit Orbs */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2" r="2.8" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.9" />
            <circle cx="50" cy="98" r="2.8" fill="#FDBA74" stroke="#FFF7ED" strokeWidth="0.9" />
          </g>
          {/* Tall Fox Ears */}
          <polygon points="14,32 14,2 37,17" fill="#EA580C" stroke="#FED7AA" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="18,26 17,9 31,18" fill="#FFF7ED" />
          <polygon points="86,32 86,2 63,17" fill="#EA580C" stroke="#FED7AA" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="82,26 83,9 69,18" fill="#FFF7ED" />
          {/* Fluffy Cheek Fur Tufts */}
          <path d="M8 52 L1 60 L9 64 L3 71 L15 73" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1.3" strokeLinejoin="round" className="cosmetic-frame-sway" />
          <path d="M92 52 L99 60 L91 64 L97 71 L85 73" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1.3" strokeLinejoin="round" className="cosmetic-frame-sway" />
          {/* Fox Collar Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#kf-${uid})`} strokeWidth="6" />
          <circle cx="50" cy="50" r="40.2" fill="none" stroke="#38BDF8" strokeWidth="1.3" strokeOpacity="0.88" />
          {/* Pulsing Spirit Jewel Nodes */}
          <circle cx="50" cy="6.5" r="2.5" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.8" className="cosmetic-frame-pulse" />
          <circle cx="38" cy="8.5" r="1.7" fill="#7DD3FC" className="cosmetic-frame-pulse" style={{ animationDelay: '-0.6s' }} />
          <circle cx="62" cy="8.5" r="1.7" fill="#7DD3FC" className="cosmetic-frame-pulse" style={{ animationDelay: '-0.6s' }} />
          <circle cx="50" cy="93.5" r="2.5" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.8" className="cosmetic-frame-pulse" />
          <circle cx="39" cy="91.5" r="1.7" fill="#7DD3FC" className="cosmetic-frame-pulse" style={{ animationDelay: '-1.2s' }} />
          <circle cx="61" cy="91.5" r="1.7" fill="#7DD3FC" className="cosmetic-frame-pulse" style={{ animationDelay: '-1.2s' }} />
        </svg>
      );

    case 'seraph-heart':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`sh-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#A5B4FC" />
              <stop offset="50%" stopColor="#818CF8" />
              <stop offset="100%" stopColor="#C4B5FD" />
            </linearGradient>
          </defs>
          {/* Orbiting Celestial Sparkles */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3" r="2.4" fill="#FFFFFF" />
            <circle cx="97" cy="50" r="2.2" fill="#67E8F9" />
          </g>
          {/* Feathered Wings */}
          <g className="cosmetic-frame-wing">
            <path d="M40 87 C18 89, 4 76, -2 61 C12 69, 25 71, 35 79 Z" fill="#F8FAFC" stroke="#A5B4FC" strokeWidth="1.5" />
            <path d="M60 87 C82 89, 96 76, 102 61 C88 69, 75 71, 65 79 Z" fill="#F8FAFC" stroke="#A5B4FC" strokeWidth="1.5" />
          </g>
          {/* Mini Winglet Ears */}
          <polygon points="20,23 19,6 35,14" fill="#818CF8" stroke="#E0E7FF" strokeWidth="1.2" />
          <polygon points="80,23 81,6 65,14" fill="#818CF8" stroke="#E0E7FF" strokeWidth="1.2" />
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#sh-${uid})`} strokeWidth="5.8" />
          <circle cx="50" cy="50" r="40.5" fill="none" stroke="#E0E7FF" strokeWidth="1.1" strokeOpacity="0.85" />
          {/* Rising Micro-Hearts */}
          <path d="M43 80 C40 77, 40 74, 42.5 74 C43.5 74, 44 75, 44 75 C44 75, 44.5 74, 45.5 74 C48 74, 48 77, 45 80 Z" fill="#67E8F9" className="cosmetic-frame-rise" />
          <path d="M55 78 C52 75, 52 72, 54.5 72 C55.5 72, 56 73, 56 73 C56 73, 56.5 72, 57.5 72 C60 72, 60 75, 57 78 Z" fill="#A5F3FC" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
          {/* Crystal Heart Emblem */}
          <path d="M50 98 C39 90, 38 80, 46 80 C48.5 80, 50 83, 50 83 C50 83, 51.5 80, 54 80 C62 80, 61 90, 50 98 Z" fill="#67E8F9" stroke="#A5B4FC" strokeWidth="1.8" className="cosmetic-frame-pulse" />
        </svg>
      );

    case 'witch-broom':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`wb-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#C084FC" />
              <stop offset="50%" stopColor="#6366F1" />
              <stop offset="100%" stopColor="#4338CA" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#wb-${uid})`} strokeWidth="5.2" />
          {/* Rotating Arcane Circle */}
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#E879F9" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="12 8" className="cosmetic-orbit-ccw" />
          {/* Broomstick on right */}
          <g className="cosmetic-frame-sway">
            <line x1="93" y1="30" x2="73" y2="85" stroke="#9A3412" strokeWidth="3.2" strokeLinecap="round" />
            <polygon points="73,82 63,99 81,96" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" strokeLinejoin="round" />
            <line x1="69" y1="81" x2="78" y2="85" stroke="#B45309" strokeWidth="2.2" />
          </g>
          {/* Witch Hat tilted top-left */}
          <g transform="rotate(-16 36 14)">
            <ellipse cx="36" cy="20" rx="28" ry="6.5" fill="#3B1D5E" stroke="#C084FC" strokeWidth="1.3" />
            <path d="M21 19 L33 -6 L46 4 L51 19 Z" fill="#4C1D95" stroke="#A855F7" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M23 16 Q37 19 49 16" fill="none" stroke="#F0ABFC" strokeWidth="3.5" />
            {/* Glowing Crescent Moon */}
            <path d="M37 12 A4 4 0 1 0 42 17 A3 3 0 1 1 37 12 Z" fill="#67E8F9" className="cosmetic-frame-pulse" />
          </g>
          {/* Twinkling Stardust & Orbiting Spark */}
          <circle cx="16" cy="28" r="2" fill="#FDE047" className="cosmetic-frame-twinkle" />
          <circle cx="54" cy="11" r="1.8" fill="#A5F3FC" className="cosmetic-frame-twinkle" style={{ animationDelay: '-0.9s' }} />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2.5" r="2.2" fill="#FDE047" />
          </g>
        </svg>
      );

    case 'midnight-neko':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          {/* Orbiting Neon Spark */}
          <g className="cosmetic-orbit-fast">
            <circle cx="50" cy="2" r="2.6" fill="#22D3EE" />
            <circle cx="50" cy="98" r="2.4" fill="#E879F9" />
          </g>
          {/* Glowing Neon Tail */}
          <g className="cosmetic-frame-sway">
            <path d="M84 72 C99 58, 102 26, 94 6" fill="none" stroke="#1E1B4B" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M84 72 C99 58, 102 26, 94 6" fill="none" stroke="#22D3EE" strokeWidth="2.4" strokeLinecap="round" />
          </g>
          {/* Dark Cat Ears */}
          <polygon points="15,32 10,5 35,17" fill="#1E1B4B" stroke="#6366F1" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="17,27 14,11 29,18" fill="#4F46E5" />
          <polygon points="85,32 90,5 65,17" fill="#1E1B4B" stroke="#6366F1" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="83,27 86,11 71,18" fill="#4F46E5" />
          {/* Dark Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke="#1E1B4B" strokeWidth="6.2" />
          <circle cx="50" cy="50" r="46.2" fill="none" stroke="#22D3EE" strokeWidth="1.2" strokeOpacity="0.7" />
          {/* Chasing Marquee Stud Lights */}
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            const cx = 50 + 43.5 * Math.cos(rad);
            const cy = 50 + 43.5 * Math.sin(rad);
            return (
              <circle
                key={deg}
                cx={cx}
                cy={cy}
                r="2.2"
                fill={idx % 2 === 0 ? '#67E8F9' : '#E879F9'}
                className="cosmetic-frame-pulse"
                style={{ animationDelay: `${-((idx % 3) * 0.6)}s` }}
              />
            );
          })}
          {/* Crimson Whiskers & Bell */}
          <ellipse cx="14" cy="56" rx="4.5" ry="2.2" fill="#E11D48" className="cosmetic-frame-pulse" />
          <ellipse cx="86" cy="56" rx="4.5" ry="2.2" fill="#E11D48" className="cosmetic-frame-pulse" />
          <path d="M22 86 Q50 99 78 86" fill="none" stroke="#B91C1C" strokeWidth="4.8" strokeLinecap="round" />
          <circle cx="50" cy="94" r="4.4" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.2" className="cosmetic-frame-sway" />
        </svg>
      );

    case 'royal-valkyrie':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`rv-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          {/* Orbiting Ice-Cyan Star Shards */}
          <g className="cosmetic-orbit-fast">
            <circle cx="50" cy="2" r="2.6" fill="#FFFFFF" />
            <circle cx="50" cy="98" r="2.4" fill="#38BDF8" />
          </g>
          {/* Neon Feathered Side Wings */}
          <g className="cosmetic-frame-wing">
            <path d="M12 72 C-4 60, -8 34, 4 18 C6 36, 10 52, 17 65 Z" fill="#FFF1F2" stroke="#38BDF8" strokeWidth="1.8" />
            <path d="M88 72 C104 60, 108 34, 96 18 C94 36, 90 52, 83 65 Z" fill="#FFF1F2" stroke="#38BDF8" strokeWidth="1.8" />
          </g>
          {/* Glowing Cyan Horns */}
          <path d="M22 22 C16 12, 18 4, 24 0 C25 8, 27 14, 30 18 Z" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="1" />
          <path d="M78 22 C84 12, 82 4, 76 0 C75 8, 73 14, 70 18 Z" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="1" />
          {/* Ice-Cyan Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#rv-${uid})`} strokeWidth="6" />
          {/* Magenta Plume Crest */}
          <path d="M10 28 C28 12, 68 8, 86 24 C66 28, 34 30, 12 36 Z" fill="#DB2777" stroke="#F472B6" strokeWidth="1.2" />
          {/* Jeweled Gold Crown */}
          <g className="cosmetic-frame-pulse">
            <path d="M35 12 L38 -2 L45 4 L50 -5 L55 4 L62 -2 L65 12 Z" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.3" strokeLinejoin="round" />
            <circle cx="50" cy="4.5" r="2.3" fill="#38BDF8" />
            <circle cx="41" cy="6.5" r="1.5" fill="#67E8F9" />
            <circle cx="59" cy="6.5" r="1.5" fill="#67E8F9" />
          </g>
        </svg>
      );

    case 'morpho-butterfly':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`mb-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#67E8F9" />
              <stop offset="50%" stopColor="#6366F1" />
              <stop offset="100%" stopColor="#7E22CE" />
            </linearGradient>
          </defs>
          {/* Orbiting Sapphire Dust */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3" r="2.3" fill="#A5F3FC" />
            <circle cx="50" cy="97" r="2.3" fill="#C084FC" />
          </g>
          {/* Fluttering Butterfly Wings */}
          <g className="cosmetic-frame-wing">
            <path d="M16 58 C-8 46, -12 16, -2 6 C12 14, 24 28, 22 44 Z" fill={`url(#mb-${uid})`} stroke="#A5F3FC" strokeWidth="1.3" />
            <path d="M84 58 C108 46, 112 16, 102 6 C88 14, 76 28, 78 44 Z" fill={`url(#mb-${uid})`} stroke="#A5F3FC" strokeWidth="1.3" />
            <path d="M22 76 C8 84, 10 98, 24 98 C30 92, 34 86, 36 80 Z" fill="#6366F1" stroke="#A5B4FC" strokeWidth="1.2" />
            <path d="M78 76 C92 84, 90 98, 76 98 C70 92, 66 86, 64 80 Z" fill="#6366F1" stroke="#A5B4FC" strokeWidth="1.2" />
            <ellipse cx="8" cy="24" rx="2.5" ry="4" fill="#1E1B4B" stroke="#38BDF8" strokeWidth="1" />
            <ellipse cx="92" cy="24" rx="2.5" ry="4" fill="#1E1B4B" stroke="#38BDF8" strokeWidth="1" />
          </g>
          {/* Curled Antennae */}
          <path d="M44 8 C38 -4, 30 -4, 31 2" fill="none" stroke="#60A5FA" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M56 8 C62 -4, 70 -4, 69 2" fill="none" stroke="#60A5FA" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#mb-${uid})`} strokeWidth="5.5" />
          <circle cx="50" cy="6.5" r="3" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="1" className="cosmetic-frame-pulse" />
        </svg>
      );

    case 'floral-vine':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`fv-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="50%" stopColor="#A7F3D0" />
              <stop offset="100%" stopColor="#7DD3FC" />
            </linearGradient>
          </defs>
          {/* Orbiting Pollen Sparkles */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3" r="2.2" fill="#FDE047" />
            <circle cx="97" cy="50" r="2" fill="#E879F9" />
          </g>
          {/* Frosted Glass Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#fv-${uid})`} strokeWidth="5.5" />
          {/* Wrapping Emerald Vines */}
          <path d="M10 38 C4 58, 14 82, 42 93 M90 38 C96 60, 86 82, 58 93 M24 12 C42 3, 62 4, 78 14" fill="none" stroke="#16A34A" strokeWidth="2.4" strokeLinecap="round" />
          {/* Leaves */}
          <ellipse cx="20" cy="18" rx="4.5" ry="2.2" transform="rotate(-35 20 18)" fill="#22C55E" />
          <ellipse cx="82" cy="22" rx="4.5" ry="2.2" transform="rotate(35 82 22)" fill="#4ADE80" />
          <ellipse cx="48" cy="94" rx="4.5" ry="2.2" fill="#22C55E" />
          {/* Swaying Orchid Blooms */}
          {[
            [11, 46, 1],
            [86, 34, 1.05],
            [70, 88, 0.85],
            [26, 86, 0.8],
          ].map(([cx, cy, s], idx) => (
            <g key={idx} transform={`translate(${cx}, ${cy}) scale(${s})`}>
              <g className="cosmetic-frame-sway" style={{ animationDelay: `${idx * -0.7}s` }}>
                <circle cx="0" cy="-4.5" r="3.4" fill="#D946EF" />
                <circle cx="4.2" cy="1.2" r="3.4" fill="#C026D3" />
                <circle cx="-4.2" cy="1.2" r="3.4" fill="#E879F9" />
                <circle cx="0" cy="4.2" r="3" fill="#C026D3" />
                <circle cx="0" cy="0" r="1.8" fill="#FDE047" />
              </g>
            </g>
          ))}
        </svg>
      );

    case 'starlight-rainbow':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="43.5" fill="none" stroke="#A5B4FC" strokeWidth="5.4" />
          {/* Orbiting Prism Star */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3" r="2.4" fill="#FDE047" />
            <circle cx="50" cy="97" r="2.2" fill="#38BDF8" />
          </g>
          {/* Side Ribbon Tails */}
          <g className="cosmetic-frame-sway">
            <path d="M5 48 L12 62 L6 74" fill="none" stroke="#C084FC" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M95 48 L88 62 L94 74" fill="none" stroke="#C084FC" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {/* Floating Clouds */}
          <g className="cosmetic-frame-float">
            <ellipse cx="30" cy="12" rx="11" ry="5.5" fill="#F8FAFC" />
            <ellipse cx="22" cy="15" rx="7" ry="4.5" fill="#E2E8F0" />
            <ellipse cx="78" cy="20" rx="9" ry="4.8" fill="#F8FAFC" />
          </g>
          {/* Rainbow Arc at Bottom */}
          <path d="M54 95 Q72 80 86 92" fill="none" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M56 97 Q72 83 84 94" fill="none" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M58 99 Q72 86 82 96" fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
          {/* Twinkling Gold Stars */}
          <polygon points="15,12 17,17 22,17 18,20 19,25 15,22 11,25 12,20 8,17 13,17" fill="#FBBF24" className="cosmetic-frame-twinkle" />
          <polygon points="84,12 85.5,15.5 89,15.5 86.5,17.8 87.5,21 84,19 80.5,21 81.5,17.8 79,15.5 82.5,15.5" fill="#FDE047" className="cosmetic-frame-twinkle" style={{ animationDelay: '-1s' }} />
        </svg>
      );

    case 'oni-horns':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`oni-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6D28D9" />
              <stop offset="50%" stopColor="#3B0764" />
              <stop offset="100%" stopColor="#581C87" />
            </linearGradient>
          </defs>
          {/* Rotating Dark Spirit Ring */}
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#A855F7" strokeOpacity="0.6" strokeWidth="1.8" strokeDasharray="14 8" className="cosmetic-orbit-ccw" />
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2" r="2.6" fill="#E0E7FF" />
            <circle cx="50" cy="98" r="2.6" fill="#C084FC" />
          </g>
          {/* Flowing Spirit Sashes */}
          <g className="cosmetic-frame-sway">
            <path d="M12 36 C4 54, 4 74, 2 92 L13 94 C15 76, 15 58, 18 42 Z" fill="#E0E7FF" fillOpacity="0.92" stroke="#818CF8" strokeWidth="1" />
            <path d="M88 36 C96 54, 96 74, 98 92 L87 94 C85 76, 85 58, 82 42 Z" fill="#C7D2FE" fillOpacity="0.92" stroke="#818CF8" strokeWidth="1" />
            <path d="M22 14 Q50 22 78 14" fill="none" stroke="#E0E7FF" strokeWidth="4.5" strokeLinecap="round" />
          </g>
          {/* Main Amethyst Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#oni-${uid})`} strokeWidth="6" />
          {/* Ridged Oni Horns */}
          <path d="M22 22 C10 14, 8 -2, 16 -6 C21 2, 24 10, 31 15 Z" fill="#581C87" stroke="#A855F7" strokeWidth="1.5" />
          <path d="M78 22 C90 14, 92 -2, 84 -6 C79 2, 76 10, 69 15 Z" fill="#581C87" stroke="#A855F7" strokeWidth="1.5" />
        </svg>
      );

    case 'bunny-headset':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          {/* Orbiting Neon Beat Pulse */}
          <circle cx="50" cy="50" r="47.5" fill="none" stroke="#F472B6" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="12 10" className="cosmetic-orbit-fast" />
          {/* Bunny Ears (left tall, right playfully bent) */}
          <g className="cosmetic-frame-sway">
            <path d="M26 16 C18 2, 16 -9, 24 -8 C31 -7, 34 4, 34 12 Z" fill="#FDF2F8" stroke="#F472B6" strokeWidth="1.5" />
            <path d="M26 12 C22 2, 21 -4, 24 -4 C28 -3, 29 4, 29 10 Z" fill="#FB7185" />
            <path d="M68 12 C72 0, 82 -8, 86 -2 L90 12 L81 6 C78 6, 75 11, 74 16 Z" fill="#FDF2F8" stroke="#F472B6" strokeWidth="1.5" strokeLinejoin="round" />
          </g>
          {/* Headset Band */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke="#FCE7F3" strokeWidth="5.4" />
          <circle cx="50" cy="50" r="40.5" fill="none" stroke="#F472B6" strokeWidth="1.2" />
          {/* Plush Earcups with Neon Audio Pulse */}
          <rect x="2" y="42" width="12" height="24" rx="5" fill="#FDF2F8" stroke="#F472B6" strokeWidth="1.6" />
          <rect x="86" y="42" width="12" height="24" rx="5" fill="#FDF2F8" stroke="#F472B6" strokeWidth="1.6" />
          <rect x="4" y="47" width="4" height="14" rx="2" fill="#EC4899" className="cosmetic-frame-pulse" />
          <rect x="92" y="47" width="4" height="14" rx="2" fill="#EC4899" className="cosmetic-frame-pulse" style={{ animationDelay: '-1s' }} />
          {/* Mic Boom */}
          <path d="M88 66 C82 82, 68 88, 56 89" fill="none" stroke="#F9A8D4" strokeWidth="2.8" strokeLinecap="round" />
          <ellipse cx="53" cy="89" rx="4.4" ry="2.5" fill="#EC4899" className="cosmetic-frame-pulse" />
        </svg>
      );

    case 'alchemist-witch':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <circle cx="50" cy="50" r="43.5" fill="none" stroke="#6366F1" strokeWidth="5.5" />
          {/* Orbiting Arcane Rune Spark */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="3" r="2.4" fill="#22D3EE" />
            <circle cx="50" cy="97" r="2.4" fill="#F43F5E" />
          </g>
          {/* Witch Hat with Gold Buckle */}
          <g transform="rotate(14 54 12)">
            <ellipse cx="54" cy="18" rx="27" ry="6" fill="#4338CA" stroke="#818CF8" strokeWidth="1.3" />
            <path d="M39 17 L52 -7 L66 17 Z" fill="#4F46E5" stroke="#A5B4FC" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M40 14 Q53 17 65 14" fill="none" stroke="#F59E0B" strokeWidth="3.5" />
            <circle cx="52" cy="14" r="3" fill="#22D3EE" stroke="#FDE047" strokeWidth="1.2" className="cosmetic-frame-pulse" />
          </g>
          {/* Pulsing Crystal Orb Bottom-Left */}
          <g className="cosmetic-frame-pulse">
            <circle cx="14" cy="82" r="10.5" fill="#0EA5E9" stroke="#BAE6FD" strokeWidth="1.6" />
            <ellipse cx="11" cy="78" rx="3.2" ry="2" fill="#E0F2FE" fillOpacity="0.85" transform="rotate(-25 11 78)" />
            <rect x="7" y="91" width="14" height="4" rx="1.5" fill="#D97706" />
          </g>
          {/* Bubbling Elixir Potion Bottom-Right */}
          <path d="M84 68 L88 68 L88 74 L95 88 C96 91, 93 94, 89 94 L83 94 C79 94, 76 91, 77 88 L84 74 Z" fill="#F43F5E" stroke="#FBCFE8" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="83" y="65" width="6" height="3" rx="1" fill="#F59E0B" />
          <circle cx="86" cy="60" r="2.1" fill="#F9A8D4" className="cosmetic-frame-rise" />
          <circle cx="90" cy="57" r="1.6" fill="#A5F3FC" className="cosmetic-frame-rise" style={{ animationDelay: '-1.1s' }} />
        </svg>
      );

    case 'royal-ribbon':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`rr-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          {/* Orbiting Royal Gold Sparkles */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2.5" r="2.4" fill="#FEF08A" />
            <circle cx="50" cy="97.5" r="2.4" fill="#F472B6" />
          </g>
          {/* Flowing Crimson-Magenta Satin Ribbons */}
          <g className="cosmetic-frame-sway">
            <path d="M10 34 C0 48, 2 68, 12 84 M90 34 C100 48, 98 68, 88 84" fill="none" stroke="#DB2777" strokeWidth="4.2" strokeLinecap="round" />
            <path d="M24 88 L16 102 L27 96 L32 103 L35 90 Z" fill="#EC4899" stroke="#F9A8D4" strokeWidth="1" />
            <path d="M76 88 L84 102 L73 96 L68 103 L65 90 Z" fill="#EC4899" stroke="#F9A8D4" strokeWidth="1" />
          </g>
          {/* 24k Gold Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#rr-${uid})`} strokeWidth="5.8" />
          {/* Grand Bow Loops */}
          <path d="M50 14 C34 0, 22 4, 24 18 C32 22, 42 18, 50 14 Z" fill="#DB2777" stroke="#F472B6" strokeWidth="1.2" />
          <path d="M50 14 C66 0, 78 4, 76 18 C68 22, 58 18, 50 14 Z" fill="#DB2777" stroke="#F472B6" strokeWidth="1.2" />
          {/* Sparkling Tiara Crown */}
          <g className="cosmetic-frame-pulse">
            <path d="M40 12 L42 -1 L47 4 L50 -5 L53 4 L58 -1 L60 12 Z" fill="#FBBF24" stroke="#FEF08A" strokeWidth="1.2" strokeLinejoin="round" />
            <circle cx="50" cy="4" r="2" fill="#FFFFFF" />
          </g>
        </svg>
      );

    case 'foxy-ember':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`fe-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FACC15" />
              <stop offset="50%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          {/* Orbiting Foxfire Ember */}
          <g className="cosmetic-orbit-cw">
            <circle cx="50" cy="2.5" r="2.4" fill="#FDE047" />
            <circle cx="50" cy="97.5" r="2.4" fill="#FB923C" />
          </g>
          {/* Fox Ears */}
          <polygon points="15,32 13,5 36,16" fill="#F97316" stroke="#FDE047" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="18,27 17,11 31,18" fill="#FEF08A" />
          <polygon points="85,32 87,5 64,16" fill="#F97316" stroke="#FDE047" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="82,27 83,11 69,18" fill="#FEF08A" />
          {/* Sunlit Fox Ring */}
          <circle cx="50" cy="50" r="43.5" fill="none" stroke={`url(#fe-${uid})`} strokeWidth="5.8" />
          {/* Swaying Plush Fox Tail Across Bottom */}
          <g className="cosmetic-frame-sway">
            <path d="M78 82 C62 96, 30 98, 12 87 C18 82, 34 80, 52 82 C64 83, 72 79, 80 75 Z" fill="#F97316" stroke="#FDBA74" strokeWidth="1.3" strokeLinejoin="round" />
            <path d="M12 87 C16 83, 24 81, 31 82 C26 87, 22 91, 12 87 Z" fill="#FFFBEB" />
          </g>
          {/* Rising Warm Embers */}
          <circle cx="14" cy="70" r="2" fill="#FDE047" className="cosmetic-frame-rise" />
          <circle cx="88" cy="68" r="2" fill="#FDBA74" className="cosmetic-frame-rise" style={{ animationDelay: '-1s' }} />
        </svg>
      );

    default:
      return (
        <div
          className="absolute inset-0 rounded-full border-2 border-accent/70 pointer-events-none"
          style={{ width: size, height: size }}
        />
      );
  }
}

// ============================================================================
// 3. BADGES
// ============================================================================

const BADGE_STYLES: Record<
  string,
  {
    bg: string;
    border: string;
    text: string;
    iconBg: string;
    renderIcon: () => React.ReactNode;
  }
> = {
  diamond: {
    bg: 'bg-[#0F2631]',
    border: 'border-[#38BDF8]/65',
    text: 'text-[#BBE9FF]',
    iconBg: 'text-[#38BDF8]',
    renderIcon: () => <Gem className="w-3.5 h-3.5" />,
  },
  royalty: {
    bg: 'bg-[#2B200B]',
    border: 'border-[#FBBF24]/70',
    text: 'text-[#FDE68A]',
    iconBg: 'text-[#FBBF24]',
    renderIcon: () => <Crown className="w-3.5 h-3.5" />,
  },
  'dragon-tamer': {
    bg: 'bg-[#0D2922]',
    border: 'border-[#10B981]/65',
    text: 'text-[#A7F3D0]',
    iconBg: 'text-[#34D399]',
    renderIcon: () => <Flame className="w-3.5 h-3.5" />,
  },
  'moon-prism': {
    bg: 'bg-[#261E0D]',
    border: 'border-[#F59E0B]/65',
    text: 'text-[#FDE68A]',
    iconBg: 'text-[#FBBF24]',
    renderIcon: () => <Moon className="w-3.5 h-3.5" />,
  },
  oni: {
    bg: 'bg-[#2D1219]',
    border: 'border-[#F43F5E]/65',
    text: 'text-[#FECDD3]',
    iconBg: 'text-[#FB7185]',
    renderIcon: () => <Flame className="w-3.5 h-3.5" />,
  },
  wizard: {
    bg: 'bg-[#121E36]',
    border: 'border-[#60A5FA]/65',
    text: 'text-[#BFDBFE]',
    iconBg: 'text-[#60A5FA]',
    renderIcon: () => <Sparkles className="w-3.5 h-3.5" />,
  },
  'shrine-keeper': {
    bg: 'bg-[#2B1416]',
    border: 'border-[#EF4444]/65',
    text: 'text-[#FCA5A5]',
    iconBg: 'text-[#F87171]',
    renderIcon: () => (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current" aria-hidden="true">
        <path d="M1 3h14v2H1zm2 3h10v1.5H3zm1.5 1.5h1.8V14H4.5zm5.2 0h1.8V14H9.7z" />
      </svg>
    ),
  },
  duelist: {
    bg: 'bg-[#1F2430]',
    border: 'border-[#94A3B8]/60',
    text: 'text-[#E2E8F0]',
    iconBg: 'text-[#CBD5E1]',
    renderIcon: () => <Swords className="w-3.5 h-3.5" />,
  },
  shinobi: {
    bg: 'bg-[#1B192E]',
    border: 'border-[#A78BFA]/65',
    text: 'text-[#DDD6FE]',
    iconBg: 'text-[#A78BFA]',
    renderIcon: () => <Shield className="w-3.5 h-3.5" />,
  },
  'cyber-runner': {
    bg: 'bg-[#0F2430]',
    border: 'border-[#22D3EE]/70',
    text: 'text-[#A5F3FC]',
    iconBg: 'text-[#22D3EE]',
    renderIcon: () => <Zap className="w-3.5 h-3.5" />,
  },
  premium: {
    bg: 'bg-[#261D09]',
    border: 'border-[#FBBF24]/75',
    text: 'text-[#FEF3C7]',
    iconBg: 'text-[#FBBF24]',
    renderIcon: () => <Crown className="w-3.5 h-3.5" />,
  },
  'active-7d': {
    bg: 'bg-[#281A10]',
    border: 'border-[#FB923C]/65',
    text: 'text-[#FFEDD5]',
    iconBg: 'text-[#FB923C]',
    renderIcon: () => <Clock className="w-3.5 h-3.5" />,
  },
  'active-30d': {
    bg: 'bg-[#102236]',
    border: 'border-[#60A5FA]/65',
    text: 'text-[#DBEAFE]',
    iconBg: 'text-[#60A5FA]',
    renderIcon: () => <Shield className="w-3.5 h-3.5" />,
  },
  'active-90d': {
    bg: 'bg-[#0E2920]',
    border: 'border-[#34D399]/65',
    text: 'text-[#D1FAE5]',
    iconBg: 'text-[#34D399]',
    renderIcon: () => <Award className="w-3.5 h-3.5" />,
  },
  'active-180d': {
    bg: 'bg-[#231436]',
    border: 'border-[#C084FC]/70',
    text: 'text-[#F3E8FF]',
    iconBg: 'text-[#C084FC]',
    renderIcon: () => <Star className="w-3.5 h-3.5" />,
  },
  'active-365d': {
    bg: 'bg-[#291C0B]',
    border: 'border-[#FDE047]/80',
    text: 'text-[#FEF9C3]',
    iconBg: 'text-[#FDE047]',
    renderIcon: () => <Gem className="w-3.5 h-3.5" />,
  },
  'mecha-pilot': {
    bg: 'bg-[#0F2333]',
    border: 'border-[#38BDF8]/70',
    text: 'text-[#BAE6FD]',
    iconBg: 'text-[#38BDF8]',
    renderIcon: () => <Bot className="w-3.5 h-3.5" />,
  },
  'phantom-thief': {
    bg: 'bg-[#290F1A]',
    border: 'border-[#FB7185]/70',
    text: 'text-[#FFE4E6]',
    iconBg: 'text-[#F43F5E]',
    renderIcon: () => <Sparkles className="w-3.5 h-3.5" />,
  },
  alchemist: {
    bg: 'bg-[#281E0B]',
    border: 'border-[#F59E0B]/70',
    text: 'text-[#FDE68A]',
    iconBg: 'text-[#FBBF24]',
    renderIcon: () => <FlaskConical className="w-3.5 h-3.5" />,
  },
  'star-idol': {
    bg: 'bg-[#2E1328]',
    border: 'border-[#F472B6]/70',
    text: 'text-[#FCE7F3]',
    iconBg: 'text-[#F472B6]',
    renderIcon: () => <Heart className="w-3.5 h-3.5" />,
  },
  'ice-mage': {
    bg: 'bg-[#0D2532]',
    border: 'border-[#7DD3FC]/70',
    text: 'text-[#E0F2FE]',
    iconBg: 'text-[#38BDF8]',
    renderIcon: () => <Snowflake className="w-3.5 h-3.5" />,
  },
  'thunder-god': {
    bg: 'bg-[#221D0B]',
    border: 'border-[#FACC15]/75',
    text: 'text-[#FEF08A]',
    iconBg: 'text-[#FDE047]',
    renderIcon: () => <Zap className="w-3.5 h-3.5" />,
  },
  'binge-monarch': {
    bg: 'bg-[#1D1633]',
    border: 'border-[#A78BFA]/70',
    text: 'text-[#EDE9FE]',
    iconBg: 'text-[#C4B5FD]',
    renderIcon: () => <Tv className="w-3.5 h-3.5" />,
  },
  kitsune: {
    bg: 'bg-[#2B1418]',
    border: 'border-[#FB923C]/70',
    text: 'text-[#FFEDD5]',
    iconBg: 'text-[#FB923C]',
    renderIcon: () => <Flame className="w-3.5 h-3.5" />,
  },
  'arcade-champ': {
    bg: 'bg-[#122719]',
    border: 'border-[#4ADE80]/70',
    text: 'text-[#DCFCE7]',
    iconBg: 'text-[#4ADE80]',
    renderIcon: () => <Gamepad2 className="w-3.5 h-3.5" />,
  },
  phoenix: {
    bg: 'bg-[#2C150C]',
    border: 'border-[#F97316]/75',
    text: 'text-[#FED7AA]',
    iconBg: 'text-[#FB923C]',
    renderIcon: () => <Feather className="w-3.5 h-3.5" />,
  },
  'xmas-santa-star': {
    bg: 'bg-gradient-to-r from-[#2A0E17] via-[#122B21] to-[#2A0E17]',
    border: 'border-[#F5C451]/60',
    text: 'text-[#FAF6EE]',
    iconBg: 'text-[#F5C451]',
    renderIcon: () => <Star className="w-3.5 h-3.5 fill-current" />,
  },
};

export function CosmeticBadgeChip({
  badgeId,
  compact = false,
}: {
  badgeId?: string;
  compact?: boolean;
}) {
  if (!badgeId) return null;
  const item = getCosmeticById(badgeId);
  const style = BADGE_STYLES[badgeId];
  if (!item || !style) return null;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold whitespace-nowrap ${style.bg} ${style.border} ${style.text} ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <span className={style.iconBg}>{style.renderIcon()}</span>
      <span>{item.name}</span>
    </span>
  );
}

// ============================================================================
// 4. TITLES
// ============================================================================

const TITLE_COLORS: Record<string, string> = {
  'god-of-anime': 'text-[#FBBF24]',
  'immortal-ascended': 'text-[#FDE047]',
  grandmaster: 'text-[#F59E0B]',
  'shadow-monarch': 'text-[#C084FC]',
  shogun: 'text-[#FBBF24]',
  'demon-lord': 'text-[#FB7185]',
  'peak-fiction': 'text-[#A78BFA]',
  'final-boss': 'text-[#C4B5FD]',
  'phantom-ace': 'text-[#38BDF8]',
  'first-seat': 'text-[#34D399]',
  'weekly-regular': 'text-[#FB923C]',
  'monthly-faithful': 'text-[#60A5FA]',
  'season-devotee': 'text-[#34D399]',
  'halfyear-pillar': 'text-[#C084FC]',
  'year-one-myth': 'text-[#FDE047]',
  'blade-hashira': 'text-[#34D399]',
  'starlight-idol': 'text-[#F472B6]',
  'crimson-emperor': 'text-[#FB7185]',
  'cyber-legend': 'text-[#22D3EE]',
  'frost-sovereign': 'text-[#7DD3FC]',
  'mecha-ace': 'text-[#60A5FA]',
  'spirit-medium': 'text-[#C084FC]',
  'arcade-wizard': 'text-[#4ADE80]',
  'celestial-oracle': 'text-[#FDE047]',
  'midnight-binge': 'text-[#A78BFA]',
  'xmas-winter-royalty': 'text-[#F5C451]',
};

export function CosmeticTitleTag({
  titleId,
  className = '',
}: {
  titleId?: string;
  className?: string;
}) {
  if (!titleId) return null;
  const item = getCosmeticById(titleId);
  if (!item) return null;
  const label = item.titleLabel || `« ${item.name} »`;
  const color = TITLE_COLORS[titleId] || 'text-accent';

  return (
    <span className={`font-semibold tracking-wide ${color} ${className}`}>
      {label}
    </span>
  );
}

// ============================================================================
// 5. PROFILE EFFECTS (CANVAS PARTICLES OVERLAY)
// ============================================================================

const KANJI_STREAM = [
  { char: '空', left: '10%', delay: '0s', dur: '4.4s' },
  { char: '力', left: '24%', delay: '-1.6s', dur: '3.9s' },
  { char: '魂', left: '38%', delay: '-2.8s', dur: '4.8s' },
  { char: '炎', left: '54%', delay: '-0.8s', dur: '4.1s' },
  { char: '夢', left: '68%', delay: '-2.1s', dur: '4.6s' },
  { char: '光', left: '82%', delay: '-1.1s', dur: '3.7s' },
  { char: '剣', left: '91%', delay: '-3.1s', dur: '4.5s' },
];

const RAIN_DROPS = [
  { left: '8%', delay: '0s', dur: '1.15s' },
  { left: '19%', delay: '-0.4s', dur: '1.05s' },
  { left: '31%', delay: '-0.8s', dur: '1.25s' },
  { left: '43%', delay: '-0.2s', dur: '1.0s' },
  { left: '57%', delay: '-0.65s', dur: '1.2s' },
  { left: '70%', delay: '-0.35s', dur: '1.1s' },
  { left: '82%', delay: '-0.9s', dur: '1.18s' },
  { left: '93%', delay: '-0.5s', dur: '1.08s' },
];

const NEON_COLORS = ['#22D3EE', '#E879F9', '#34D399', '#FBBF24', '#60A5FA', '#FB7185', '#A78BFA', '#2DD4BF'];

export function CosmeticProfileEffectLayer({ effectId }: { effectId?: string }) {
  if (!effectId) return null;

  return (
    <div
      className="absolute inset-0 pointer-events-none overflow-hidden select-none"
      aria-hidden="true"
    >
      {effectId === 'falling-kanji' && (
        <>
          {KANJI_STREAM.map((k, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-6 font-bold text-sm md:text-base text-[#4ADE80]"
              style={{
                left: k.left,
                textShadow: '0 0 10px rgba(74, 222, 128, 0.78)',
                animation: `cosmeticKanjiFall ${k.dur} linear ${k.delay} infinite`,
              }}
            >
              {k.char}
            </span>
          ))}
        </>
      )}

      {effectId === 'thunderstorm' && (
        <>
          <div
            data-cosmetic-motion="true"
            className="absolute inset-0 bg-[#E0F2FE]"
            style={{ animation: 'cosmeticLightningFlash 6s ease-in-out infinite' }}
          />
          {RAIN_DROPS.map((r, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-6 w-[1.5px] h-7 rounded-full bg-gradient-to-b from-transparent via-[#94A3B8]/80 to-[#E2E8F0]"
              style={{
                left: r.left,
                animation: `cosmeticRainDrop ${r.dur} linear ${r.delay} infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'flame-aura' && (
        <>
          {[12, 26, 40, 56, 72, 86].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute bottom-0 w-3 h-4 rounded-full"
              style={{
                left: `${left}%`,
                background: 'radial-gradient(circle at 50% 60%, #FEF08A 0%, #F97316 55%, #DC2626 100%)',
                boxShadow: '0 0 12px rgba(249, 115, 22, 0.7)',
                borderRadius: '50% 50% 50% 50% / 65% 65% 35% 35%',
                animation: `cosmeticFlameRise ${2.6 + (idx % 3) * 0.55}s ease-in ${-idx * 0.45}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'neon-rain' && (
        <>
          {RAIN_DROPS.map((r, idx) => {
            const color = NEON_COLORS[idx % NEON_COLORS.length];
            return (
              <span
                key={idx}
                data-cosmetic-motion="true"
                className="absolute -top-6 w-[2px] h-8 rounded-full"
                style={{
                  left: r.left,
                  background: `linear-gradient(to bottom, transparent, ${color})`,
                  boxShadow: `0 0 8px ${color}`,
                  animation: `cosmeticRainDrop ${r.dur} linear ${r.delay} infinite`,
                }}
              />
            );
          })}
        </>
      )}

      {effectId === 'coin-rain' && (
        <>
          {[12, 28, 45, 62, 78, 90].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-5 w-3.5 h-3.5 rounded-full border border-[#FEF08A]"
              style={{
                left: `${left}%`,
                background: 'radial-gradient(circle at 35% 35%, #FEF08A, #F59E0B)',
                boxShadow: '0 0 8px rgba(251, 191, 36, 0.6)',
                animation: `cosmeticFloatDrift ${3.6 + (idx % 3) * 0.6}s linear ${-idx * 0.7}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'shooting-stars' && (
        <>
          {[0, 1.9].map((delay, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute w-24 h-[2px] rounded-full"
              style={{
                top: idx === 0 ? '26%' : '54%',
                left: '20%',
                background: 'linear-gradient(90deg, #FFFFFF, rgba(147,197,253,0.4), transparent)',
                boxShadow: '0 0 8px rgba(255,255,255,0.75)',
                animation: `cosmeticShootingStar 3.8s ease-out ${delay}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'confetti' && (
        <>
          {[10, 22, 35, 48, 61, 74, 88].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 w-2 h-3 rounded-[2px]"
              style={{
                left: `${left}%`,
                backgroundColor: NEON_COLORS[idx % NEON_COLORS.length],
                animation: `cosmeticFloatDrift ${3.4 + (idx % 3) * 0.55}s linear ${-idx * 0.55}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'starlight' && (
        <>
          {[
            { top: '18%', left: '14%', d: '0s' },
            { top: '28%', left: '42%', d: '0.7s' },
            { top: '16%', left: '72%', d: '1.4s' },
            { top: '62%', left: '24%', d: '0.4s' },
            { top: '70%', left: '56%', d: '1.1s' },
            { top: '48%', left: '86%', d: '1.7s' },
          ].map((st, idx) => (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              data-cosmetic-motion="true"
              className="absolute w-4 h-4 text-[#FDE047]"
              style={{
                top: st.top,
                left: st.left,
                filter: 'drop-shadow(0 0 6px rgba(253, 224, 71, 0.7))',
                animation: `cosmeticTwinkle 2.6s ease-in-out ${st.d} infinite`,
              }}
            >
              <path
                fill="currentColor"
                d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4Z"
              />
            </svg>
          ))}
        </>
      )}

      {effectId === 'sakura-drift' && (
        <>
          {[12, 30, 48, 66, 84].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 w-2.5 h-3.5 bg-[#F9A8D4]/90"
              style={{
                left: `${left}%`,
                borderRadius: '70% 10% 70% 10%',
                boxShadow: '0 0 6px rgba(244, 114, 182, 0.45)',
                animation: `cosmeticFloatDrift ${4.2 + (idx % 2) * 0.8}s linear ${-idx * 0.9}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'firefly-glow' && (
        <>
          {[
            { top: '24%', left: '16%', d: '0s' },
            { top: '62%', left: '34%', d: '0.8s' },
            { top: '36%', left: '58%', d: '1.4s' },
            { top: '70%', left: '78%', d: '0.5s' },
            { top: '22%', left: '86%', d: '1.9s' },
          ].map((f, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute w-2 h-2 rounded-full bg-[#FDBA74]"
              style={{
                top: f.top,
                left: f.left,
                boxShadow: '0 0 12px rgba(251, 146, 60, 0.9)',
                animation: `cosmeticTwinkle 2.8s ease-in-out ${f.d} infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'snowfall-mist' && (
        <>
          {[10, 24, 39, 53, 68, 82, 92].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-3 w-2 h-2 rounded-full bg-white/85"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 6px rgba(226, 232, 240, 0.8)',
                animation: `cosmeticFloatDrift ${4.8 + (idx % 3) * 0.7}s linear ${-idx * 0.8}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'emerald-spores' && (
        <>
          {[15, 31, 49, 66, 83].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute bottom-0 w-2.5 h-2.5 rounded-full bg-[#34D399]/85"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 10px rgba(52, 211, 153, 0.85)',
                animation: `cosmeticFlameRise ${3.4 + (idx % 2) * 0.7}s ease-in ${-idx * 0.6}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'arcane-runes' && (
        <>
          {['✦', '◈', '✧', '❖', '✦', '◈'].map((glyph, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-5 text-sm font-bold text-[#C084FC]"
              style={{
                left: `${12 + idx * 15}%`,
                textShadow: '0 0 10px rgba(192, 132, 252, 0.8)',
                animation: `cosmeticFloatDrift ${4 + (idx % 3) * 0.6}s linear ${-idx * 0.7}s infinite`,
              }}
            >
              {glyph}
            </span>
          ))}
        </>
      )}

      {effectId === 'celestial-aurora' && (
        <>
          <div
            data-cosmetic-motion="true"
            className="cosmetic-animated-bg absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                'linear-gradient(115deg, rgba(52,211,153,0.45), rgba(56,189,248,0.45), rgba(192,132,252,0.45), rgba(253,224,71,0.35))',
            }}
          />
          {[18, 42, 68, 86].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute top-[25%] w-1.5 h-1.5 rounded-full bg-[#FEF08A]"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 10px rgba(254, 240, 138, 0.9)',
                animation: `cosmeticTwinkle 2.4s ease-in-out ${idx * 0.5}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'matrix-rain' && (
        <>
          {['01', '10', 'A7', '00', 'F9', '11', '3E'].map((code, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-6 font-mono font-bold text-xs text-[#34D399]"
              style={{
                left: `${8 + idx * 13}%`,
                textShadow: '0 0 8px rgba(52, 211, 153, 0.8)',
                animation: `cosmeticKanjiFall ${3.2 + (idx % 3) * 0.6}s linear ${-idx * 0.55}s infinite`,
              }}
            >
              {code}
            </span>
          ))}
        </>
      )}

      {effectId === 'frost-blizzard' && (
        <>
          {[8, 22, 36, 51, 66, 80, 92].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 w-2 h-2 rotate-45 bg-[#E0F2FE]"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 8px rgba(125, 211, 252, 0.9)',
                animation: `cosmeticRainDrop ${1.5 + (idx % 3) * 0.35}s linear ${-idx * 0.3}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'crimson-embers' && (
        <>
          {[14, 28, 43, 58, 74, 88].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute bottom-0 w-2 h-2 rounded-full bg-[#FB7185]"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 10px rgba(244, 63, 94, 0.9)',
                animation: `cosmeticFlameRise ${2.8 + (idx % 3) * 0.5}s ease-in ${-idx * 0.5}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'butterfly-flutter' && (
        <>
          {[
            { left: '16%', color: '#F9A8D4', dur: '4.4s', delay: '0s' },
            { left: '38%', color: '#C4B5FD', dur: '5.1s', delay: '-1.3s' },
            { left: '64%', color: '#F472B6', dur: '4.7s', delay: '-2.2s' },
            { left: '84%', color: '#A78BFA', dur: '4.2s', delay: '-0.8s' },
          ].map((b, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 text-sm"
              style={{
                left: b.left,
                color: b.color,
                textShadow: `0 0 8px ${b.color}`,
                animation: `cosmeticFloatDrift ${b.dur} linear ${b.delay} infinite`,
              }}
            >
              ✦
            </span>
          ))}
        </>
      )}

      {effectId === 'prism-bubbles' && (
        <>
          {[14, 30, 48, 66, 84].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute bottom-0 w-3 h-3 rounded-full border border-[#BAE6FD]/85 bg-[#38BDF8]/15"
              style={{
                left: `${left}%`,
                boxShadow: '0 0 8px rgba(186, 230, 253, 0.55)',
                animation: `cosmeticFlameRise ${3.6 + (idx % 2) * 0.7}s ease-in ${-idx * 0.65}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'glitch-sparks' && (
        <>
          <div
            data-cosmetic-motion="true"
            className="absolute left-0 right-0 h-5 bg-gradient-to-b from-transparent via-[#E879F9]/25 to-transparent"
            style={{ animation: 'cosmeticScanline 2.8s linear infinite' }}
          />
          {[12, 34, 56, 78, 90].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 w-3 h-1 rounded-[1px]"
              style={{
                left: `${left}%`,
                backgroundColor: idx % 2 === 0 ? '#22D3EE' : '#F472B6',
                boxShadow: `0 0 8px ${idx % 2 === 0 ? '#22D3EE' : '#F472B6'}`,
                animation: `cosmeticRainDrop ${1.1 + (idx % 2) * 0.3}s linear ${-idx * 0.25}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'golden-sparkles' && (
        <>
          {[
            { top: '20%', left: '14%', d: '0s' },
            { top: '64%', left: '28%', d: '0.5s' },
            { top: '34%', left: '52%', d: '1.1s' },
            { top: '72%', left: '70%', d: '0.3s' },
            { top: '24%', left: '86%', d: '1.5s' },
          ].map((sp, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute text-xs text-[#FDE047]"
              style={{
                top: sp.top,
                left: sp.left,
                textShadow: '0 0 8px rgba(253, 224, 71, 0.9)',
                animation: `cosmeticTwinkle 2.2s ease-in-out ${sp.d} infinite`,
              }}
            >
              ◆
            </span>
          ))}
        </>
      )}

      {effectId === 'bamboo-leaves' && (
        <>
          {[12, 32, 52, 72, 88].map((left, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute -top-4 w-1.5 h-4 bg-[#4ADE80]/85"
              style={{
                left: `${left}%`,
                borderRadius: '80% 0 80% 0',
                boxShadow: '0 0 6px rgba(74, 222, 128, 0.5)',
                animation: `cosmeticFloatDrift ${4 + (idx % 2) * 0.7}s linear ${-idx * 0.8}s infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'meteor-shower' && (
        <>
          {[
            { top: '20%', bg: 'linear-gradient(90deg, #38BDF8, transparent)', d: '0s' },
            { top: '44%', bg: 'linear-gradient(90deg, #F472B6, transparent)', d: '1.2s' },
            { top: '68%', bg: 'linear-gradient(90deg, #FEF08A, transparent)', d: '2.3s' },
          ].map((m, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute w-24 h-[2px] rounded-full"
              style={{
                top: m.top,
                left: '18%',
                background: m.bg,
                boxShadow: '0 0 10px rgba(255, 255, 255, 0.65)',
                animation: `cosmeticShootingStar 3.4s ease-out ${m.d} infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'void-orbs' && (
        <>
          {[
            { top: '28%', left: '18%', d: '0s' },
            { top: '64%', left: '40%', d: '0.9s' },
            { top: '30%', left: '66%', d: '1.6s' },
            { top: '68%', left: '84%', d: '0.4s' },
          ].map((o, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className="absolute w-3 h-3 rounded-full bg-[#A855F7]/80 border border-[#F0ABFC]"
              style={{
                top: o.top,
                left: o.left,
                boxShadow: '0 0 14px rgba(168, 85, 247, 0.9)',
                animation: `cosmeticTwinkle 3.1s ease-in-out ${o.d} infinite`,
              }}
            />
          ))}
        </>
      )}

      {effectId === 'xmas-snowfall-aura' && (
        <>
          {[
            { left: '8%', delay: '0s', dur: '5.2s', size: 11, gold: false },
            { left: '20%', delay: '-1.8s', dur: '6.0s', size: 8, gold: true },
            { left: '34%', delay: '-3.2s', dur: '5.6s', size: 12, gold: false },
            { left: '49%', delay: '-0.9s', dur: '4.9s', size: 9, gold: false },
            { left: '63%', delay: '-2.5s', dur: '5.8s', size: 11, gold: true },
            { left: '77%', delay: '-4.1s', dur: '5.4s', size: 10, gold: false },
            { left: '89%', delay: '-1.3s', dur: '6.2s', size: 9, gold: false },
          ].map((flake, idx) => (
            <span
              key={idx}
              data-cosmetic-motion="true"
              className={`xmas-snow-drift absolute -top-4 ${
                flake.gold ? 'text-[#F5C451]/75' : 'text-[#FAF6EE]/80'
              }`}
              style={{
                left: flake.left,
                animationDelay: flake.delay,
                animationDuration: flake.dur,
              }}
            >
              <Snowflake style={{ width: flake.size, height: flake.size }} />
            </span>
          ))}
        </>
      )}
    </div>
  );
}

// ============================================================================
// 6. PROFILE THEMES (CARD BORDER & BACKDROP SHELL)
// ============================================================================

const THEME_CONFIG: Record<
  string,
  {
    outerBorderStyle: React.CSSProperties;
    innerSurfaceStyle: React.CSSProperties;
    commentBorderHex: string;
    decoration?:
      | 'vaporwave'
      | 'nebula'
      | 'cyberpunk'
      | 'shonen'
      | 'ocean'
      | 'sakura'
      | 'frost'
      | 'mecha'
      | 'arcade'
      | 'zeostream-volt'
      | 'xmas-hearth';
  }
> = {
  'holo-foil': {
    outerBorderStyle: {
      background:
        'linear-gradient(120deg, #6EE7B7, #93C5FD, #E879F9, #FDE68A, #6EE7B7)',
      boxShadow: '0 0 22px rgba(147, 197, 253, 0.25)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, rgba(20, 26, 38, 0.96), rgba(14, 15, 23, 0.98))',
    },
    commentBorderHex: 'rgba(110, 231, 183, 0.5)',
  },
  'golden-throne': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #D97706, #FEF08A, #F59E0B, #B45309)',
      boxShadow: '0 0 24px rgba(245, 158, 11, 0.25)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #1A140B, #100E0C)',
    },
    commentBorderHex: 'rgba(251, 191, 36, 0.5)',
  },
  vaporwave: {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #F472B6, #A855F7, #38BDF8)',
      boxShadow: '0 0 24px rgba(192, 132, 252, 0.3)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(180deg, #1E1138 0%, #120B24 100%)',
    },
    commentBorderHex: 'rgba(244, 114, 182, 0.5)',
    decoration: 'vaporwave',
  },
  nebula: {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #6366F1, #A855F7, #38BDF8)',
      boxShadow: '0 0 20px rgba(99, 102, 241, 0.28)',
    },
    innerSurfaceStyle: {
      background:
        'radial-gradient(circle at 20% 30%, rgba(168,85,247,0.22), transparent 55%), radial-gradient(circle at 80% 70%, rgba(56,189,248,0.18), transparent 50%), #0D1021',
    },
    commentBorderHex: 'rgba(129, 140, 248, 0.5)',
    decoration: 'nebula',
  },
  inferno: {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FCA5A5, #EA580C, #991B1B)',
      boxShadow: '0 0 20px rgba(234, 88, 12, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #271212 0%, #140B0E 100%)',
    },
    commentBorderHex: 'rgba(249, 115, 22, 0.5)',
  },
  'cyberpunk-neon': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #22D3EE, #E879F9, #22D3EE)',
      boxShadow: '0 0 22px rgba(34, 211, 238, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(180deg, #0D202C 0%, #0A141E 100%)',
    },
    commentBorderHex: 'rgba(34, 211, 238, 0.5)',
    decoration: 'cyberpunk',
  },
  'shonen-ink': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FB923C, #F59E0B, #7C2D12)',
      boxShadow: '0 0 18px rgba(245, 158, 11, 0.22)',
    },
    innerSurfaceStyle: {
      background: '#111218',
    },
    commentBorderHex: 'rgba(251, 146, 60, 0.5)',
    decoration: 'shonen',
  },
  'ocean-depths': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #2DD4BF, #0284C7, #06B6D4)',
      boxShadow: '0 0 20px rgba(6, 182, 212, 0.25)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(180deg, #09202D 0%, #071520 100%)',
    },
    commentBorderHex: 'rgba(45, 212, 191, 0.5)',
    decoration: 'ocean',
  },
  'midnight-shrine': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #EF4444, #991B1B, #F87171)',
      boxShadow: '0 0 18px rgba(239, 68, 68, 0.22)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #1B0F14 0%, #100B0F 100%)',
    },
    commentBorderHex: 'rgba(239, 68, 68, 0.45)',
  },
  'twilight-horizon': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FB923C, #A855F7, #6366F1)',
      boxShadow: '0 0 18px rgba(168, 85, 247, 0.22)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #1D1429 0%, #100D1B 100%)',
    },
    commentBorderHex: 'rgba(251, 146, 60, 0.45)',
  },
  'cobalt-vault': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #38BDF8, #2563EB, #60A5FA)',
      boxShadow: '0 0 20px rgba(37, 99, 235, 0.26)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #0D192B 0%, #09101C 100%)',
    },
    commentBorderHex: 'rgba(56, 189, 248, 0.48)',
  },
  'emerald-sanctum': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #34D399, #059669, #A7F3D0)',
      boxShadow: '0 0 20px rgba(16, 185, 129, 0.25)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #0A201A 0%, #071310 100%)',
    },
    commentBorderHex: 'rgba(52, 211, 153, 0.48)',
  },
  'imperial-amethyst': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #E879F9, #9333EA, #C084FC)',
      boxShadow: '0 0 22px rgba(168, 85, 247, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #211033 0%, #12091E 100%)',
    },
    commentBorderHex: 'rgba(192, 132, 252, 0.5)',
    decoration: 'nebula',
  },
  'astral-pantheon': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FEF08A, #38BDF8, #F472B6, #FEF08A)',
      boxShadow: '0 0 26px rgba(254, 240, 138, 0.3)',
    },
    innerSurfaceStyle: {
      background:
        'radial-gradient(circle at 25% 25%, rgba(253,224,71,0.16), transparent 50%), radial-gradient(circle at 80% 70%, rgba(56,189,248,0.2), transparent 50%), #0B1022',
    },
    commentBorderHex: 'rgba(253, 224, 71, 0.55)',
    decoration: 'nebula',
  },
  'sakura-temple': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #F9A8D4, #F472B6, #FDE68A)',
      boxShadow: '0 0 22px rgba(244, 114, 182, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #271320 0%, #140B13 100%)',
    },
    commentBorderHex: 'rgba(249, 168, 212, 0.55)',
    decoration: 'sakura',
  },
  'arctic-glacier': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #BAE6FD, #38BDF8, #0284C7)',
      boxShadow: '0 0 22px rgba(56, 189, 248, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #0D1E2E 0%, #08121D 100%)',
    },
    commentBorderHex: 'rgba(125, 211, 252, 0.52)',
    decoration: 'frost',
  },
  'mecha-hangar': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #38BDF8, #64748B, #22D3EE)',
      boxShadow: '0 0 20px rgba(56, 189, 248, 0.26)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #111827 0%, #0B111C 100%)',
    },
    commentBorderHex: 'rgba(56, 189, 248, 0.5)',
    decoration: 'mecha',
  },
  'matcha-zen': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #86EFAC, #22C55E, #A7F3D0)',
      boxShadow: '0 0 18px rgba(74, 222, 128, 0.22)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #0F2217 0%, #0A150F 100%)',
    },
    commentBorderHex: 'rgba(134, 239, 172, 0.48)',
    decoration: 'shonen',
  },
  'crimson-velvet': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FB7185, #BE123C, #9F1239)',
      boxShadow: '0 0 24px rgba(225, 29, 72, 0.3)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #280E16 0%, #14080D 100%)',
    },
    commentBorderHex: 'rgba(251, 113, 133, 0.55)',
  },
  'retro-arcade': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #4ADE80, #22D3EE, #F472B6, #FACC15)',
      boxShadow: '0 0 24px rgba(74, 222, 128, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(180deg, #16112B 0%, #0C091A 100%)',
    },
    commentBorderHex: 'rgba(74, 222, 128, 0.55)',
    decoration: 'arcade',
  },
  'starlight-observatory': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #818CF8, #38BDF8, #FDE047)',
      boxShadow: '0 0 22px rgba(129, 140, 248, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'radial-gradient(circle at 25% 25%, rgba(253,224,71,0.14), transparent 55%), #0C1226',
    },
    commentBorderHex: 'rgba(129, 140, 248, 0.52)',
    decoration: 'nebula',
  },
  'emerald-cybergrid': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #4ADE80, #10B981, #22D3EE)',
      boxShadow: '0 0 22px rgba(16, 185, 129, 0.28)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(180deg, #092117 0%, #06140E 100%)',
    },
    commentBorderHex: 'rgba(52, 211, 153, 0.52)',
    decoration: 'cyberpunk',
  },
  'obsidian-gold': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FDE68A, #D97706, #FEF08A, #92400E)',
      boxShadow: '0 0 26px rgba(245, 158, 11, 0.32)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #161412 0%, #0B0A09 100%)',
    },
    commentBorderHex: 'rgba(253, 224, 71, 0.58)',
  },
  'pastel-dream': {
    outerBorderStyle: {
      background: 'linear-gradient(120deg, #FBCFE8, #C4B5FD, #A7F3D0)',
      boxShadow: '0 0 20px rgba(196, 181, 253, 0.26)',
    },
    innerSurfaceStyle: {
      background: 'linear-gradient(160deg, #1E192D 0%, #14121F 100%)',
    },
    commentBorderHex: 'rgba(196, 181, 253, 0.52)',
  },
  'zeostream-volt-theme': {
    outerBorderStyle: {
      background:
        'linear-gradient(125deg, #FEF9C3 0%, #FACC15 22%, #38BDF8 44%, #FFFFFF 56%, #F59E0B 78%, #EA580C 100%)',
      boxShadow:
        '0 0 30px rgba(250, 204, 21, 0.42), 0 0 58px rgba(56, 189, 248, 0.22), inset 0 0 12px rgba(254, 240, 138, 0.35)',
    },
    innerSurfaceStyle: {
      background:
        'radial-gradient(circle at 18% 18%, rgba(250, 204, 21, 0.22) 0%, transparent 46%), radial-gradient(circle at 86% 24%, rgba(56, 189, 248, 0.2) 0%, transparent 44%), radial-gradient(circle at 52% 95%, rgba(245, 158, 11, 0.2) 0%, transparent 55%), linear-gradient(155deg, #17120A 0%, #0C0E18 52%, #07080F 100%)',
    },
    commentBorderHex: 'rgba(250, 204, 21, 0.8)',
    decoration: 'zeostream-volt',
  },
  'xmas-midnight-hearth': {
    outerBorderStyle: {
      background:
        'linear-gradient(125deg, #1A5C42 0%, #F5C451 28%, #C81E3A 58%, #FAF6EE 78%, #14533C 100%)',
      boxShadow:
        '0 0 28px rgba(245, 196, 81, 0.28), 0 0 44px rgba(200, 30, 58, 0.18)',
    },
    innerSurfaceStyle: {
      background:
        'radial-gradient(ellipse at 50% 100%, rgba(200, 30, 58, 0.24) 0%, rgba(245, 196, 81, 0.12) 34%, transparent 64%), radial-gradient(circle at 12% 12%, rgba(250, 246, 238, 0.12) 0%, transparent 42%), linear-gradient(155deg, #0E231B 0%, #07140F 58%, #130B0E 100%)',
    },
    commentBorderHex: 'rgba(245, 196, 81, 0.65)',
    decoration: 'xmas-hearth',
  },
};

export function getProfileThemeCommentBorder(themeId?: string): string | undefined {
  if (!themeId) return undefined;
  return THEME_CONFIG[themeId]?.commentBorderHex;
}

export function CosmeticProfileCardShell({
  themeId,
  effectId,
  className = '',
  innerClassName = '',
  children,
}: {
  themeId?: string;
  effectId?: string;
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}) {
  const theme = themeId ? THEME_CONFIG[themeId] : undefined;

  if (!theme) {
    return (
      <div
        className={`relative overflow-hidden rounded-2xl bg-surface border border-subtle ${innerClassName} ${className}`}
      >
        <CosmeticProfileEffectLayer effectId={effectId} />
        <div className="relative z-10">{children}</div>
      </div>
    );
  }

  return (
    <div
      className={`cosmetic-animated-bg rounded-2xl p-[2px] ${className}`}
      style={theme.outerBorderStyle}
    >
      <div
        className={`relative overflow-hidden rounded-[14px] ${innerClassName}`}
        style={theme.innerSurfaceStyle}
      >
        {/* Theme Artwork Layer */}
        {theme.decoration === 'vaporwave' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-35"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(244,114,182,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.3) 1px, transparent 1px)',
              backgroundSize: '26px 18px',
            }}
          />
        )}
        {theme.decoration === 'shonen' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-30"
            style={{
              backgroundImage: 'radial-gradient(rgba(251, 146, 60, 0.7) 1.5px, transparent 1.5px)',
              backgroundSize: '12px 12px',
            }}
          />
        )}
        {theme.decoration === 'cyberpunk' && (
          <>
            <div
              className="absolute inset-0 pointer-events-none opacity-20"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(0deg, rgba(34,211,238,0.35) 0px, rgba(34,211,238,0.35) 1px, transparent 1px, transparent 4px)',
              }}
            />
            <div
              data-cosmetic-motion="true"
              className="absolute left-0 right-0 h-10 bg-gradient-to-b from-transparent via-[#22D3EE]/20 to-transparent pointer-events-none"
              style={{ animation: 'cosmeticScanline 4.2s linear infinite' }}
            />
          </>
        )}
        {theme.decoration === 'nebula' && (
          <div className="absolute inset-0 pointer-events-none opacity-70">
            <span className="absolute top-[22%] left-[18%] w-1 h-1 rounded-full bg-white" />
            <span className="absolute top-[36%] left-[72%] w-1.5 h-1.5 rounded-full bg-[#C4B5FD]" />
            <span className="absolute top-[68%] left-[44%] w-1 h-1 rounded-full bg-[#93C5FD]" />
            <span className="absolute top-[25%] left-[88%] w-1 h-1 rounded-full bg-white" />
          </div>
        )}
        {theme.decoration === 'ocean' && (
          <svg
            viewBox="0 0 400 40"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-8 pointer-events-none opacity-45 text-[#06B6D4]"
            data-cosmetic-motion="true"
            style={{ animation: 'cosmeticWaveShift 7s linear infinite' }}
          >
            <path
              fill="currentColor"
              d="M0 24 Q 25 10 50 24 T 100 24 T 150 24 T 200 24 T 250 24 T 300 24 T 350 24 T 400 24 L400 40 L0 40 Z"
            />
          </svg>
        )}
        {theme.decoration === 'sakura' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-45"
            style={{
              backgroundImage:
                'radial-gradient(circle at 14% 24%, rgba(249,168,212,0.22), transparent 36%), radial-gradient(circle at 86% 78%, rgba(253,230,138,0.16), transparent 40%)',
            }}
          />
        )}
        {theme.decoration === 'frost' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-30"
            style={{
              backgroundImage:
                'linear-gradient(45deg, rgba(186,230,253,0.2) 1px, transparent 1px), linear-gradient(-45deg, rgba(56,189,248,0.18) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          />
        )}
        {theme.decoration === 'mecha' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-25"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(56,189,248,0.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.22) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />
        )}
        {theme.decoration === 'arcade' && (
          <div
            className="absolute inset-0 pointer-events-none opacity-25"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(74,222,128,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,114,182,0.25) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          />
        )}
        {theme.decoration === 'zeostream-volt' && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden select-none" aria-hidden="true">
            {/* Luxury Diagonal Obsidian-Gold Filigree Lattice */}
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(135deg, rgba(250,204,21,0.22) 0px, rgba(250,204,21,0.22) 1px, transparent 1px, transparent 22px), repeating-linear-gradient(45deg, rgba(56,189,248,0.16) 0px, rgba(56,189,248,0.16) 1px, transparent 1px, transparent 22px)',
              }}
            />

            {/* Pulsing Golden Storm Aura Clouds */}
            <div
              data-cosmetic-motion="true"
              className="cosmetic-theme-storm-glow absolute -inset-4"
              style={{
                background:
                  'radial-gradient(ellipse at 20% 10%, rgba(250,204,21,0.22), transparent 45%), radial-gradient(ellipse at 82% 85%, rgba(56,189,248,0.18), transparent 48%)',
              }}
            />

            {/* Inner Gold Crown Hairline & Corner Electric Brackets */}
            <div className="absolute inset-[3px] rounded-[11px] border border-[#FEF08A]/25" />
            <span className="absolute top-1.5 left-1.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#FACC15]/85 rounded-tl-[4px]" />
            <span className="absolute top-1.5 right-1.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#38BDF8]/85 rounded-tr-[4px]" />
            <span className="absolute bottom-1.5 left-1.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#38BDF8]/85 rounded-bl-[4px]" />
            <span className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#FACC15]/85 rounded-br-[4px]" />

            {/* Diagonal High-Voltage Foil Sheen */}
            <div
              data-cosmetic-motion="true"
              className="cosmetic-theme-sheen absolute inset-y-0 left-0 w-1/3"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(254,240,138,0.14), rgba(255,255,255,0.24), rgba(56,189,248,0.12), transparent)',
              }}
            />

            {/* Snapping Multi-Branch Sky-to-Ground Lightning Strikes */}
            <svg
              viewBox="0 0 400 140"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full"
            >
              {/* Left Sky Strike */}
              <g className="cosmetic-lightning-strike">
                <path
                  d="M44 0 L34 32 L46 34 L28 74 L40 76 L20 124"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.45"
                />
                <path
                  d="M44 0 L34 32 L46 34 L28 74 L40 76 L20 124"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M34 32 L54 49 L48 64"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </g>

              {/* Center-Right Royal Strike */}
              <g className="cosmetic-lightning-strike" style={{ animationDelay: '-0.55s' }}>
                <path
                  d="M256 0 L244 28 L258 32 L238 66 L250 70 L232 114"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.45"
                />
                <path
                  d="M256 0 L244 28 L258 32 L238 66 L250 70 L232 114"
                  fill="none"
                  stroke="#FEF9C3"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M244 28 L224 44 L230 58"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                />
              </g>

              {/* Far-Right Plasma Fork Strike */}
              <g className="cosmetic-lightning-strike" style={{ animationDelay: '-1.05s' }}>
                <path
                  d="M358 0 L348 26 L362 30 L342 68 L354 72 L334 120"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.48"
                />
                <path
                  d="M358 0 L348 26 L362 30 L342 68 L354 72 L334 120"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M362 30 L380 48 L374 64"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.1"
                  strokeLinecap="round"
                />
              </g>

              {/* Bottom Electric Discharge Rail */}
              <path
                d="M0 132 L45 130 L68 134 L125 129 L172 133 L228 129 L282 134 L344 130 L400 132"
                fill="none"
                stroke="#FACC15"
                strokeWidth="1.4"
                strokeOpacity="0.6"
              />
              <path
                d="M0 134 L62 131 L115 135 L188 130 L246 135 L312 131 L400 134"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="1"
                strokeOpacity="0.55"
              />
            </svg>

            {/* Floating Faceted Golden Lightning Bolt Badges */}
            <svg
              viewBox="0 0 24 24"
              className="cosmetic-zap-flash absolute top-2 right-12 w-4 h-4 drop-shadow-[0_0_8px_rgba(250,204,21,0.9)]"
            >
              <path
                d="M13.5 1.5 L5 13 H11.5 L9.5 22.5 L19 10.5 H12.5 Z"
                fill="#FACC15"
                stroke="#FEF9C3"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            </svg>
            <svg
              viewBox="0 0 24 24"
              className="cosmetic-zap-flash absolute top-3 left-[44%] w-3.5 h-3.5 drop-shadow-[0_0_8px_rgba(56,189,248,0.9)]"
              style={{ animationDelay: '-0.85s' }}
            >
              <path
                d="M13.5 1.5 L5 13 H11.5 L9.5 22.5 L19 10.5 H12.5 Z"
                fill="#38BDF8"
                stroke="#FFFFFF"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            </svg>
            <svg
              viewBox="0 0 24 24"
              className="cosmetic-zap-flash absolute bottom-4 right-5 w-4 h-4 drop-shadow-[0_0_10px_rgba(250,204,21,0.95)]"
              style={{ animationDelay: '-0.4s' }}
            >
              <path
                d="M13.5 1.5 L5 13 H11.5 L9.5 22.5 L19 10.5 H12.5 Z"
                fill="#FEF08A"
                stroke="#F59E0B"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            </svg>

            {/* Sprinting Electric Pikachu + Blazing Volt Tackle Trail Across Bottom Rim */}
            <div
              data-cosmetic-motion="true"
              className="cosmetic-theme-pika-dash absolute bottom-0.5 w-24 h-10"
            >
              <svg viewBox="0 0 110 44" className="w-full h-full overflow-visible">
                {/* Blazing Volt Tackle Speed Streaks Behind Pikachu */}
                <path
                  d="M2 30 Q 26 24 54 27"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  opacity="0.92"
                />
                <path
                  d="M8 23 Q 30 19 56 22"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeDasharray="6 4"
                  opacity="0.9"
                />
                <path
                  d="M16 35 Q 34 31 55 32"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                {/* Trailing Spark Zippers */}
                <path
                  d="M24 25 L31 20 L29 25 L36 21"
                  fill="none"
                  stroke="#FEF08A"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="14" cy="28" r="2.2" fill="#FEF08A" opacity="0.85" />
                <circle cx="32" cy="34" r="1.6" fill="#38BDF8" opacity="0.9" />

                {/* Bounding Running Pikachu */}
                <g className="cosmetic-pika-stride">
                  {/* Electric Aura */}
                  <ellipse cx="74" cy="24" rx="18" ry="13" fill="#FACC15" fillOpacity="0.2" />

                  {/* Signature Jagged Lightning-Bolt Tail */}
                  <path
                    d="M58 26 L50 20 L54 15 L44 8 L50 5 L41 -1 L48 1 L54 7 L50 11 L58 17 L55 21 L61 24 Z"
                    fill="#FACC15"
                    stroke="#92400E"
                    strokeWidth="1.1"
                    strokeLinejoin="round"
                  />
                  <path d="M56.5 25.5 L61 24.2 L59.5 22 L55.5 23.4 Z" fill="#92400E" />

                  {/* Sprinting Body */}
                  <ellipse cx="69.5" cy="25.5" rx="9.5" ry="6.8" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
                  {/* Brown Back Stripes */}
                  <path d="M63.5 21.5 L66 26 M67.5 20.5 L70 25" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" />

                  {/* Sprinting Paws */}
                  <ellipse cx="62" cy="31.5" rx="3.8" ry="1.8" transform="rotate(-18 62 31.5)" fill="#FACC15" stroke="#B45309" strokeWidth="1.1" />
                  <ellipse cx="77" cy="31" rx="3.4" ry="1.8" transform="rotate(24 77 31)" fill="#FACC15" stroke="#B45309" strokeWidth="1.1" />

                  {/* Swept-Back Ears with Black Tips */}
                  <path d="M74 18.5 L66 6 L77 14.5 Z" fill="#FACC15" stroke="#B45309" strokeWidth="1.1" strokeLinejoin="round" />
                  <path d="M66 6 L70.4 12.6 L73.2 11 Z" fill="#18181B" />
                  <path d="M80 18 L77 4.5 L84.5 15.8 Z" fill="#FACC15" stroke="#B45309" strokeWidth="1.1" strokeLinejoin="round" />
                  <path d="M77 4.5 L78.5 11.8 L81.6 10.6 Z" fill="#18181B" />

                  {/* Pikachu Head */}
                  <circle cx="80" cy="23" r="7.6" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
                  {/* Glossy Eye */}
                  <circle cx="83.2" cy="21.4" r="1.7" fill="#111827" />
                  <circle cx="83.7" cy="20.8" r="0.6" fill="#FFFFFF" />
                  {/* Nose & Cheerful Sprint Smile */}
                  <circle cx="87" cy="23" r="0.8" fill="#111827" />
                  <path d="M83.8 25.3 Q 85.4 26.6 86.7 25.2" fill="none" stroke="#92400E" strokeWidth="1" strokeLinecap="round" />
                  {/* Sparking Red Electric Cheek */}
                  <circle cx="80.2" cy="25.5" r="2.4" fill="#EF4444" />
                  <path d="M78.5 27.8 L75.2 31 L79 30.6" fill="none" stroke="#FEF08A" strokeWidth="1.4" strokeLinecap="round" />
                  {/* Tiny Forward Lightning Aura */}
                  <path d="M90 19 L95 16 L93 20 L98 18" fill="none" stroke="#38BDF8" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </svg>
            </div>
          </div>
        )}

        {theme?.decoration === 'xmas-hearth' && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden select-none" aria-hidden="true">
            <div
              className="xmas-hearth-glow absolute -bottom-10 left-1/2 -translate-x-1/2 w-[82%] h-24 rounded-full blur-2xl"
              style={{
                background:
                  'radial-gradient(ellipse, rgba(245,196,81,0.34) 0%, rgba(200,30,58,0.22) 55%, transparent 80%)',
              }}
            />
            <div
              className="absolute inset-x-0 top-0 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent 5%, rgba(250,246,238,0.45) 35%, rgba(245,196,81,0.65) 50%, rgba(250,246,238,0.45) 65%, transparent 95%)',
              }}
            />
          </div>
        )}

        {/* Ambient Effect Particle Overlay */}
        <CosmeticProfileEffectLayer effectId={effectId} />

        {/* Foreground Content */}
        <div className="relative z-10">{children}</div>
      </div>
    </div>
  );
}

// Convenience wrapper for rendering equipped profile banner summary
export function ProfileIdentityBanner({
  displayName,
  avatarUrl,
  subtitle,
  bio,
  cosmetics,
  statsRow,
  rightAction,
}: {
  displayName: string;
  avatarUrl?: string;
  subtitle?: string;
  bio?: string;
  cosmetics?: Partial<ProfileCosmetics>;
  statsRow?: React.ReactNode;
  rightAction?: React.ReactNode;
}) {
  return (
    <CosmeticProfileCardShell
      themeId={cosmetics?.profileTheme}
      effectId={cosmetics?.profileEffect}
      innerClassName="p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="sm:hidden shrink-0">
            <CosmeticAvatar
              avatarUrl={avatarUrl}
              displayName={displayName}
              avatarFrameId={cosmetics?.avatarFrame}
              size="lg"
            />
          </div>
          <div className="hidden sm:block shrink-0">
            <CosmeticAvatar
              avatarUrl={avatarUrl}
              displayName={displayName}
              avatarFrameId={cosmetics?.avatarFrame}
              size="xl"
            />
          </div>
          <div className="min-w-0 space-y-1 sm:space-y-1.5">
            {subtitle && (
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent truncate">
                {subtitle}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-primary truncate max-w-full">
                <CosmeticDisplayName
                  name={displayName}
                  nameColorId={cosmetics?.nameColor}
                />
              </h1>
              <CosmeticBadgeChip badgeId={cosmetics?.badge} />
            </div>
            {cosmetics?.title && (
              <p className="text-[11px] sm:text-xs">
                <CosmeticTitleTag titleId={cosmetics.title} />
              </p>
            )}
            {statsRow && <div className="pt-0.5">{statsRow}</div>}
          </div>
        </div>

        {rightAction && <div className="shrink-0 w-full sm:w-auto">{rightAction}</div>}
      </div>

      {bio !== undefined && (
        <div className="pt-3 sm:pt-4 border-t border-subtle/80">
          <p className="text-xs sm:text-sm text-secondary leading-relaxed whitespace-pre-wrap">
            {bio || 'No bio added yet.'}
          </p>
        </div>
      )}
    </CosmeticProfileCardShell>
  );
}
