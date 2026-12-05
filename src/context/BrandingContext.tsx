import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BRAND_EMBLEM_URL, BRAND_LOGO_URL } from '../services/catalog';
import { subscribeActiveCustomAds } from '../services/customAds';
import {
  AppBrandingConfig,
  CatalogCategory,
  CategoryVisibilityConfig,
  CustomAd,
  FontPreset,
  GlobalBrandOwnership,
  SeasonalThemeConfig,
  ServerKey,
  WelcomeBannerConfig,
  WelcomeBannerTone,
} from '../types/anime';
import { useAuth } from './AuthContext';

const BRANDING_CACHE_KEY = 'zeo.branding.v3';
const LEGACY_BRANDING_CACHE_KEY = 'as.branding.v2';
const CATEGORY_VISIBILITY_CACHE_KEY = 'as.category-visibility.v1';
const WELCOME_BANNER_CACHE_KEY = 'as.welcome-banner.v2';
const SEASONAL_THEME_CACHE_KEY = 'zeo.seasonal.v2';
const LEGACY_SEASONAL_THEME_CACHE_KEY = 'zeo.seasonal.v1';
const ZEOSTREAM_BRAND_SEEDED_KEY = 'zeo.global-brand-seeded.v1';

export const DEFAULT_SEASONAL_CONFIG: SeasonalThemeConfig = {
  configId: 'seasonal',
  christmasEnabled: false,
  snowfallEnabled: true,
  countdownEnabled: true,
  updatedBy: 'system',
  updatedAtMs: 0,
};

export const DEFAULT_WELCOME_BANNER: WelcomeBannerConfig = {
  configId: 'banner',
  enabled: true,
  badgeText: 'Welcome',
  title: 'Welcome to ZeoStream!',
  subtitle:
    'Discover and stream anime, movies, TV series, and more—with multi-server playback, watch history, and community discussions.',
  tone: 'accent',
  updatedBy: 'system',
};

export const DEFAULT_CATEGORY_VISIBILITY: CategoryVisibilityConfig = {
  configId: 'categories',
  moviesEnabled: true,
  tvSeriesEnabled: true,
  animeEnabled: true,
  aiDramasEnabled: true,
  karaokeEnabled: true,
  adultEnabled: false,
  publicStreamingEnabled: true,
  updatedBy: 'system',
};

export const ALL_CATALOG_CATEGORIES: CatalogCategory[] = [
  'Anime',
  'Movies',
  'TV Series',
  'AI Dramas',
];

export const FONT_PRESETS: Record<
  FontPreset,
  { label: string; description: string; display: string; sans: string }
> = {
  modern: {
    label: 'Modern Stream',
    description: 'Outfit display with Plus Jakarta Sans UI',
    display: '"Outfit", ui-sans-serif, system-ui, sans-serif',
    sans: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  editorial: {
    label: 'Editorial Cinema',
    description: 'Playfair Display serif headlines with Inter body',
    display: '"Playfair Display", ui-serif, Georgia, serif',
    sans: '"Inter", ui-sans-serif, system-ui, sans-serif',
  },
  cinematic: {
    label: 'Bold Studio',
    description: 'Syne expressive headers with Manrope UI',
    display: '"Syne", ui-sans-serif, system-ui, sans-serif',
    sans: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  },
  geometric: {
    label: 'Geometric Tech',
    description: 'Space Grotesk titles with DM Sans body',
    display: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
    sans: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  },
  mono: {
    label: 'Mono Terminal',
    description: 'JetBrains Mono headings with Space Grotesk UI',
    display: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    sans: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
  },
  poster: {
    label: 'Cinema Poster',
    description: 'Bebas Neue condensed titles with Work Sans body',
    display: '"Bebas Neue", ui-sans-serif, system-ui, sans-serif',
    sans: '"Work Sans", ui-sans-serif, system-ui, sans-serif',
  },
  mythic: {
    label: 'Mythic Serif',
    description: 'Cinzel sculpted serif headings with Lato body',
    display: '"Cinzel", ui-serif, Georgia, serif',
    sans: '"Lato", ui-sans-serif, system-ui, sans-serif',
  },
  futura: {
    label: 'Neo Futura',
    description: 'Sora geometric display with Plus Jakarta Sans UI',
    display: '"Sora", ui-sans-serif, system-ui, sans-serif',
    sans: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  studiopop: {
    label: 'Studio Pop',
    description: 'Bricolage Grotesque headlines with DM Sans body',
    display: '"Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif',
    sans: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  },
  novel: {
    label: 'Light Novel',
    description: 'Cormorant Garamond literary serif with Manrope UI',
    display: '"Cormorant Garamond", ui-serif, Georgia, serif',
    sans: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  },
  arcade: {
    label: 'Arcade Rounded',
    description: 'Righteous retro display with Nunito friendly UI',
    display: '"Righteous", ui-sans-serif, system-ui, sans-serif',
    sans: '"Nunito", ui-sans-serif, system-ui, sans-serif',
  },
  magazine: {
    label: 'Indie Zine',
    description: 'Fraunces soft serif display with Work Sans body',
    display: '"Fraunces", ui-serif, Georgia, serif',
    sans: '"Work Sans", ui-sans-serif, system-ui, sans-serif',
  },
};

const FONT_PRESET_GOOGLE_QUERY: Partial<Record<FontPreset, string>> = {
  editorial: 'family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@600;700;800',
  cinematic: 'family=Manrope:wght@400;500;600;700&family=Syne:wght@600;700;800',
  geometric: 'family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700',
  mono: 'family=Space+Grotesk:wght@500;600;700',
  poster: 'family=Bebas+Neue&family=Work+Sans:wght@400;500;600;700',
  mythic: 'family=Cinzel:wght@600;700;800&family=Lato:wght@400;700',
  futura: 'family=Sora:wght@500;600;700;800',
  studiopop: 'family=Bricolage+Grotesque:wght@600;700;800&family=DM+Sans:wght@400;500;600;700',
  novel: 'family=Cormorant+Garamond:wght@600;700&family=Manrope:wght@400;500;600;700',
  arcade: 'family=Nunito:wght@500;600;700&family=Righteous',
  magazine: 'family=Fraunces:wght@600;700;800&family=Work+Sans:wght@400;500;600;700',
};

let lastLoadedFontPreset: FontPreset | null = null;
function ensureFontPresetLoaded(preset: FontPreset): void {
  if (typeof document === 'undefined' || preset === 'modern') return;
  if (lastLoadedFontPreset === preset) return;
  const query = FONT_PRESET_GOOGLE_QUERY[preset];
  if (!query) return;
  lastLoadedFontPreset = preset;
  const id = 'zeo-dynamic-font-css';
  let link = document.getElementById(id) as HTMLLinkElement | null;
  const href = `https://fonts.googleapis.com/css2?${query}&display=swap`;
  if (!link) {
    link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }
  if (link.href !== href) {
    link.href = href;
  }
}

export interface ThemePreset {
  id: string;
  name: string;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  accentPrimary: string;
  accentCta: string;
  borderColor: string;
  textPrimary: string;
}

export const CHRISTMAS_THEME_PRESET: ThemePreset = {
  id: 'christmas-midnight-pine',
  name: 'Midnight Pine Christmas (Holiday)',
  bgCanvas: '#06110D',
  bgSurface: '#0C1C16',
  bgElevated: '#132B22',
  accentPrimary: '#F5C451',
  accentCta: '#C81E3A',
  borderColor: '#1E3D31',
  textPrimary: '#FAF6EE',
};

export const THEME_PRESETS: ThemePreset[] = [
  CHRISTMAS_THEME_PRESET,
  {
    id: 'zeostream-gold',
    name: 'ZeoStream Amber Gold (Default)',
    bgCanvas: '#0B0A08',
    bgSurface: '#15130F',
    bgElevated: '#211D16',
    accentPrimary: '#FFB020',
    accentCta: '#D9314F',
    borderColor: '#2E281E',
    textPrimary: '#FFFBEB',
  },
  {
    id: 'obsidian-crimson',
    name: 'Obsidian Crimson',
    bgCanvas: '#09090B',
    bgSurface: '#121216',
    bgElevated: '#1C1922',
    accentPrimary: '#FB7185',
    accentCta: '#E11D48',
    borderColor: '#272730',
    textPrimary: '#FAFAFA',
  },
  {
    id: 'deep-ocean',
    name: 'Deep Ocean Cyan',
    bgCanvas: '#060D16',
    bgSurface: '#0C1726',
    bgElevated: '#132338',
    accentPrimary: '#38BDF8',
    accentCta: '#0284C7',
    borderColor: '#1E314A',
    textPrimary: '#F0F9FF',
  },
  {
    id: 'emerald-noir',
    name: 'Emerald Studio',
    bgCanvas: '#07100D',
    bgSurface: '#0E1A16',
    bgElevated: '#152822',
    accentPrimary: '#34D399',
    accentCta: '#059669',
    borderColor: '#1E382F',
    textPrimary: '#ECFDF5',
  },
  {
    id: 'royal-gold',
    name: 'Royal Amber Bright',
    bgCanvas: '#0B0A08',
    bgSurface: '#15130F',
    bgElevated: '#211D16',
    accentPrimary: '#FBBF24',
    accentCta: '#D97706',
    borderColor: '#2E281E',
    textPrimary: '#FFFBEB',
  },
  {
    id: 'sakura-night',
    name: 'Sakura Night',
    bgCanvas: '#0E090D',
    bgSurface: '#181017',
    bgElevated: '#241723',
    accentPrimary: '#F472B6',
    accentCta: '#EC4899',
    borderColor: '#362033',
    textPrimary: '#FDF2F8',
  },
  {
    id: 'cyber-neon',
    name: 'Cyberpunk Neon',
    bgCanvas: '#070612',
    bgSurface: '#100E24',
    bgElevated: '#181636',
    accentPrimary: '#22D3EE',
    accentCta: '#F43F5E',
    borderColor: '#272452',
    textPrimary: '#ECFEFF',
  },
  {
    id: 'midnight-indigo',
    name: 'Midnight Indigo',
    bgCanvas: '#080B16',
    bgSurface: '#10162B',
    bgElevated: '#182140',
    accentPrimary: '#818CF8',
    accentCta: '#4F46E5',
    borderColor: '#25325C',
    textPrimary: '#EEF2FF',
  },
  {
    id: 'sunset-ember',
    name: 'Volcanic Ember',
    bgCanvas: '#100908',
    bgSurface: '#1B100E',
    bgElevated: '#291714',
    accentPrimary: '#FB923C',
    accentCta: '#EA580C',
    borderColor: '#3D231E',
    textPrimary: '#FFF7ED',
  },
  {
    id: 'matcha-zen',
    name: 'Matcha Zen',
    bgCanvas: '#080E0B',
    bgSurface: '#101B16',
    bgElevated: '#182921',
    accentPrimary: '#A3E635',
    accentCta: '#16A34A',
    borderColor: '#263D32',
    textPrimary: '#F7FEE7',
  },
  {
    id: 'arctic-nord',
    name: 'Arctic Frost',
    bgCanvas: '#0B1118',
    bgSurface: '#121C27',
    bgElevated: '#1B2938',
    accentPrimary: '#60A5FA',
    accentCta: '#2563EB',
    borderColor: '#2A3E54',
    textPrimary: '#F1F5F9',
  },
  {
    id: 'plum-velvet',
    name: 'Velvet Plum',
    bgCanvas: '#0F0814',
    bgSurface: '#190E22',
    bgElevated: '#251533',
    accentPrimary: '#E879F9',
    accentCta: '#C026D3',
    borderColor: '#38214A',
    textPrimary: '#FAF5FF',
  },
  {
    id: 'monochrome-noir',
    name: 'Monochrome Noir',
    bgCanvas: '#08080A',
    bgSurface: '#111115',
    bgElevated: '#1B1B22',
    accentPrimary: '#E4E4E7',
    accentCta: '#D9314F',
    borderColor: '#2C2C36',
    textPrimary: '#FAFAFA',
  },
  {
    id: 'clean-daylight',
    name: 'Daylight Slate',
    bgCanvas: '#F4F6FA',
    bgSurface: '#FFFFFF',
    bgElevated: '#E8ECF4',
    accentPrimary: '#5B46E8',
    accentCta: '#D9314F',
    borderColor: '#D5DCE8',
    textPrimary: '#111827',
  },
  {
    id: 'warm-ivory',
    name: 'Warm Paper Editorial',
    bgCanvas: '#FAF7F2',
    bgSurface: '#FFFFFF',
    bgElevated: '#F0EBE1',
    accentPrimary: '#B45309',
    accentCta: '#DC2626',
    borderColor: '#E2D9C8',
    textPrimary: '#1C1917',
  },
  {
    id: 'sakura-daylight',
    name: 'Sakura Daylight',
    bgCanvas: '#FDF7FA',
    bgSurface: '#FFFFFF',
    bgElevated: '#F7EBF1',
    accentPrimary: '#DB2777',
    accentCta: '#BE185D',
    borderColor: '#EBD2DF',
    textPrimary: '#1F1219',
  },
];

export const DEFAULT_BRANDING: AppBrandingConfig = {
  configId: 'branding',
  appName: 'ZeoStream',
  tagline: 'Discover, track, and stream movies, TV series, anime & AI dramas.',
  logoMode: 'image',
  logoUrl: BRAND_LOGO_URL,
  emblemUrl: BRAND_EMBLEM_URL,
  fontPreset: 'modern',
  bgCanvas: '#0B0A08',
  bgSurface: '#15130F',
  bgElevated: '#211D16',
  accentPrimary: '#FFB020',
  accentCta: '#D9314F',
  borderColor: '#2E281E',
  textPrimary: '#FFFBEB',
  enabledServers: ['vidrift'],
  defaultServer: 'vidrift',
  serverLabels: {
    vidrift: 'zeoz.me',
  },
  heroBadgeText: '2026 Featured',
  showHeroCarousel: true,
  showSupportSection: false,
  announcementEnabled: true,
  announcementTitle: 'A quick update before you watch.',
  announcementBody:
    'Welcome to ZeoStream. Discover 2026 movies, TV series, anime, and AI dramas and pick up where you left off.',
  footerNote: '',
  updatedBy: 'system',
};

const VALID_SERVERS: ServerKey[] = ['vidrift'];
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return 0;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = HEX_RE.test(hex) ? hex : '#0C0C11';
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const toHex = (n: number) =>
    Math.round(n)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1 * (1 - w) + r2 * w)}${toHex(g1 * (1 - w) + g2 * w)}${toHex(b1 * (1 - w) + b2 * w)}`;
}

function contrastText(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.42 ? '#11131A' : '#FFFFFF';
}

function sanitizeHex(val: unknown, fallback: string): string {
  const s = String(val || '').trim();
  return HEX_RE.test(s) ? s.toUpperCase() : fallback;
}

const SEASONAL_FOOTER_MARKER_RE = /\s*\[xmas:([01]),([01]),([01])(?::(\d+))?\]\s*$/;

function extractSeasonalFromFooterNote(
  rawFooterNote: unknown,
  updatedBy = 'system',
  docUpdatedAtMs = 0
): { cleanFooterNote: string; seasonal: SeasonalThemeConfig | null } {
  const raw = String(rawFooterNote ?? '').trim();
  const match = raw.match(SEASONAL_FOOTER_MARKER_RE);
  if (!match) {
    return {
      cleanFooterNote: raw.slice(0, 165),
      seasonal: null,
    };
  }
  const cleanFooterNote = raw.replace(SEASONAL_FOOTER_MARKER_RE, '').trim().slice(0, 165);
  const embeddedTs = match[4] ? Number(match[4]) : 0;
  const safeEmbeddedTs = Number.isFinite(embeddedTs) && embeddedTs > 0 ? embeddedTs : 0;
  return {
    cleanFooterNote,
    seasonal: {
      configId: 'seasonal',
      christmasEnabled: match[1] === '1',
      snowfallEnabled: match[2] === '1',
      countdownEnabled: match[3] === '1',
      updatedBy: String(updatedBy || 'system').slice(0, 128),
      updatedAtMs: Math.max(safeEmbeddedTs, docUpdatedAtMs || 0),
    },
  };
}

function embedSeasonalInFooterNote(
  cleanFooterNote: string,
  seasonal: Pick<
    SeasonalThemeConfig,
    'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled' | 'updatedAtMs'
  >
): string {
  const stripped = String(cleanFooterNote ?? '')
    .replace(SEASONAL_FOOTER_MARKER_RE, '')
    .trim();
  const ts = Math.max(0, Math.floor(seasonal.updatedAtMs || Date.now()));
  const marker = `[xmas:${seasonal.christmasEnabled ? 1 : 0},${seasonal.snowfallEnabled ? 1 : 0},${seasonal.countdownEnabled ? 1 : 0}:${ts}]`;
  const maxTextLen = Math.max(0, 200 - marker.length - 1);
  const safeText = stripped.slice(0, maxTextLen).trim();
  return safeText ? `${safeText} ${marker}` : marker;
}

export function normalizeBranding(raw: Partial<AppBrandingConfig> | null | undefined): AppBrandingConfig {
  const d = DEFAULT_BRANDING;
  const src = raw || {};
  const enabledRaw = Array.isArray(src.enabledServers)
    ? src.enabledServers.filter((s): s is ServerKey => VALID_SERVERS.includes(s as ServerKey))
    : [];
  const enabledServers: ServerKey[] = enabledRaw.length > 0 ? [...new Set(enabledRaw)] : [...d.enabledServers];
  const defaultServer: ServerKey = enabledServers.includes(src.defaultServer as ServerKey)
    ? (src.defaultServer as ServerKey)
    : enabledServers[0];

  const rawLabels = (src.serverLabels || {}) as Record<string, unknown>;
  const rawServerLabel = String(rawLabels.vidrift || '').trim().slice(0, 30);
  const serverLabels: Record<ServerKey, string> = {
    vidrift:
      !rawServerLabel || rawServerLabel.toLowerCase() === 'vidrift'
        ? d.serverLabels.vidrift
        : rawServerLabel,
  };

  const fontPreset: FontPreset =
    src.fontPreset && src.fontPreset in FONT_PRESETS ? src.fontPreset : d.fontPreset;
  const rawAppName = String(src.appName || '').trim().slice(0, 40);
  const isLegacyDefaultAppName = !rawAppName || rawAppName === 'Anime Stream' || rawAppName === 'Zeostream';
  const rawLogoUrl = String(src.logoUrl ?? '').trim().slice(0, 100000);
  const rawEmblemUrl = String(src.emblemUrl ?? '').trim().slice(0, 100000);
  const hasLegacyLogo = /Neon%20Anime%20Stream/i.test(rawLogoUrl);
  const hasLegacyEmblem = /Neon%20Anime%20Stream/i.test(rawEmblemUrl);
  const hasLegacyPurplePalette =
    String(src.accentPrimary || '').trim().toUpperCase() === '#A78BFA';
  const rawAnnouncementBody = String(src.announcementBody ?? d.announcementBody).trim().slice(0, 300);
  const { cleanFooterNote } = extractSeasonalFromFooterNote(src.footerNote ?? d.footerNote);

  return {
    configId: 'branding',
    appName: isLegacyDefaultAppName ? d.appName : rawAppName,
    tagline: String(src.tagline ?? d.tagline).trim().slice(0, 120),
    logoMode:
      hasLegacyLogo
        ? 'image'
        : src.logoMode === 'image' || src.logoMode === 'wordmark'
          ? src.logoMode
          : d.logoMode,
    logoUrl: hasLegacyLogo || !rawLogoUrl ? d.logoUrl : rawLogoUrl,
    emblemUrl: hasLegacyEmblem || !rawEmblemUrl ? d.emblemUrl : rawEmblemUrl,
    fontPreset,
    bgCanvas:
      hasLegacyPurplePalette && String(src.bgCanvas || '').trim().toUpperCase() === '#0C0C11'
        ? d.bgCanvas
        : sanitizeHex(src.bgCanvas, d.bgCanvas),
    bgSurface:
      hasLegacyPurplePalette && String(src.bgSurface || '').trim().toUpperCase() === '#111117'
        ? d.bgSurface
        : sanitizeHex(src.bgSurface, d.bgSurface),
    bgElevated:
      hasLegacyPurplePalette && String(src.bgElevated || '').trim().toUpperCase() === '#171C29'
        ? d.bgElevated
        : sanitizeHex(src.bgElevated, d.bgElevated),
    accentPrimary: hasLegacyPurplePalette ? d.accentPrimary : sanitizeHex(src.accentPrimary, d.accentPrimary),
    accentCta: sanitizeHex(src.accentCta, d.accentCta),
    borderColor:
      hasLegacyPurplePalette && String(src.borderColor || '').trim().toUpperCase() === '#23232E'
        ? d.borderColor
        : sanitizeHex(src.borderColor, d.borderColor),
    textPrimary:
      hasLegacyPurplePalette && String(src.textPrimary || '').trim().toUpperCase() === '#F7F8FC'
        ? d.textPrimary
        : sanitizeHex(src.textPrimary, d.textPrimary),
    enabledServers,
    defaultServer,
    serverLabels,
    heroBadgeText: String(src.heroBadgeText ?? d.heroBadgeText).trim().slice(0, 40),
    showHeroCarousel: typeof src.showHeroCarousel === 'boolean' ? src.showHeroCarousel : d.showHeroCarousel,
    showSupportSection:
      typeof src.showSupportSection === 'boolean' ? src.showSupportSection : d.showSupportSection,
    announcementEnabled:
      typeof src.announcementEnabled === 'boolean' ? src.announcementEnabled : d.announcementEnabled,
    announcementTitle: String(src.announcementTitle ?? d.announcementTitle).trim().slice(0, 80),
    announcementBody: rawAnnouncementBody.replace(/Welcome to Anime Stream\b/g, 'Welcome to ZeoStream'),
    footerNote: cleanFooterNote,
    updatedBy: String(src.updatedBy || 'system').slice(0, 128),
  };
}

function buildBrandingPayload(
  clean: AppBrandingConfig,
  configId: 'branding' | 'baseline',
  uid: string,
  seasonalToEmbed?: SeasonalThemeConfig | null
) {
  const persistedFooterNote = seasonalToEmbed
    ? embedSeasonalInFooterNote(clean.footerNote, seasonalToEmbed)
    : clean.footerNote;
  return {
    configId,
    appName: clean.appName,
    tagline: clean.tagline,
    logoMode: clean.logoMode,
    logoUrl: clean.logoUrl,
    emblemUrl: clean.emblemUrl,
    fontPreset: clean.fontPreset,
    bgCanvas: clean.bgCanvas,
    bgSurface: clean.bgSurface,
    bgElevated: clean.bgElevated,
    accentPrimary: clean.accentPrimary,
    accentCta: clean.accentCta,
    borderColor: clean.borderColor,
    textPrimary: clean.textPrimary,
    enabledServers: clean.enabledServers,
    defaultServer: clean.defaultServer,
    serverLabels: clean.serverLabels,
    heroBadgeText: clean.heroBadgeText,
    showHeroCarousel: clean.showHeroCarousel,
    showSupportSection: clean.showSupportSection,
    announcementEnabled: clean.announcementEnabled,
    announcementTitle: clean.announcementTitle,
    announcementBody: clean.announcementBody,
    footerNote: persistedFooterNote,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

export function applyBrandingToDom(
  config: AppBrandingConfig,
  options?: { christmasEnabled?: boolean }
): void {
  if (typeof document === 'undefined') return;
  ensureFontPresetLoaded(config.fontPreset);
  const root = document.documentElement;
  const fonts = FONT_PRESETS[config.fontPreset] || FONT_PRESETS.modern;
  const lightCanvas = relativeLuminance(config.bgCanvas) > 0.45;

  const setBrandColor = (cssVar: string, hexValue: string) => {
    root.style.setProperty(cssVar, hexValue);
    const [r, g, b] = parseHexRgb(hexValue);
    root.style.setProperty(`${cssVar}-rgb`, `${r}, ${g}, ${b}`);
  };

  const borderStrongHex = mixHex(config.borderColor, config.textPrimary, lightCanvas ? 0.18 : 0.14);
  const accentHoverHex = mixHex(config.accentPrimary, lightCanvas ? '#000000' : '#FFFFFF', 0.22);
  const accentContrastHex = contrastText(config.accentPrimary);
  const ctaHoverHex = mixHex(config.accentCta, lightCanvas ? '#000000' : '#FFFFFF', 0.16);
  const ctaContrastHex = contrastText(config.accentCta);
  const textSecondaryHex = mixHex(config.textPrimary, config.bgCanvas, 0.28);
  const textMutedHex = mixHex(config.textPrimary, config.bgCanvas, 0.48);

  root.style.setProperty('--brand-font-display', fonts.display);
  root.style.setProperty('--brand-font-sans', fonts.sans);
  setBrandColor('--brand-canvas', config.bgCanvas);
  setBrandColor('--brand-surface', config.bgSurface);
  setBrandColor('--brand-elevated', config.bgElevated);
  setBrandColor('--brand-border', config.borderColor);
  setBrandColor('--brand-border-strong', borderStrongHex);
  setBrandColor('--brand-accent', config.accentPrimary);
  setBrandColor('--brand-accent-hover', accentHoverHex);
  setBrandColor('--brand-accent-contrast', accentContrastHex);
  setBrandColor('--brand-cta', config.accentCta);
  setBrandColor('--brand-cta-hover', ctaHoverHex);
  setBrandColor('--brand-cta-contrast', ctaContrastHex);
  setBrandColor('--brand-text', config.textPrimary);
  setBrandColor('--brand-text-secondary', textSecondaryHex);
  setBrandColor('--brand-text-muted', textMutedHex);
  root.classList.toggle('dark', !lightCanvas);
  if (typeof options?.christmasEnabled === 'boolean') {
    root.setAttribute('data-christmas', options.christmasEnabled ? 'true' : 'false');
  }

  const isHomeRoute =
    typeof window === 'undefined' ||
    window.location.pathname === '/' ||
    window.location.pathname === '';

  if (isHomeRoute) {
    const cleanAppName = String(config.appName || 'ZeoStream').replace(/&amp;/gi, '&').trim();
    const cleanTagline = String(config.tagline || '').replace(/&amp;/gi, '&').trim();
    const isDefaultBrand = cleanAppName.toLowerCase() === 'zeostream';
    const fullTitle = isDefaultBrand
      ? 'ZeoStream — Stream Movies, TV, Anime & AI Dramas'
      : cleanTagline
        ? `${cleanAppName} — ${cleanTagline}`.slice(0, 60).trim()
        : `${cleanAppName} — Stream Movies, TV, Anime & AI Dramas`;
    if (document.title !== fullTitle) {
      document.title = fullTitle;
    }

    const setMeta = (selector: string, content: string) => {
      if (!content) return;
      const el = document.querySelector(selector) as HTMLMetaElement | null;
      if (el && el.getAttribute('content') !== content) {
        el.setAttribute('content', content);
      }
    };
    const defaultDescription =
      'Watch movies, TV series, anime & AI dramas on ZeoStream. Enjoy multi-server streaming, episode tracking, custom watchlists & live community discussions.';
    const description =
      isDefaultBrand || !cleanTagline || cleanTagline.length < 95
        ? defaultDescription
        : cleanTagline.slice(0, 160);
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', fullTitle);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:site_name"]', cleanAppName);
    setMeta('meta[name="twitter:title"]', fullTitle);
    setMeta('meta[name="twitter:description"]', description);
  }

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && themeMeta.getAttribute('content') !== config.bgCanvas) {
    themeMeta.setAttribute('content', config.bgCanvas);
  }

  const iconEl = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (iconEl && config.emblemUrl && iconEl.getAttribute('href') !== config.emblemUrl) {
    iconEl.href = config.emblemUrl;
  }
}

export async function compressBrandImageFile(
  file: File,
  maxWidth = 512,
  maxHeight = 256
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Select a valid image file (PNG, JPG, WebP, or SVG).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxWidth / (img.width || maxWidth), maxHeight / (img.height || maxHeight));
    const width = Math.max(1, Math.round((img.width || maxWidth) * scale));
    const height = Math.max(1, Math.round((img.height || maxHeight) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    const png = canvas.toDataURL('image/png');
    if (png.length <= 92000) return png;
    const webp = canvas.toDataURL('image/webp', 0.85);
    if (webp.length <= 92000) return webp;
    const jpg = canvas.toDataURL('image/jpeg', 0.78);
    if (jpg.length > 98000) {
      throw new Error('Image is still too large after compression. Try a smaller file or HTTPS URL.');
    }
    return jpg;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface BrandingContextValue {
  branding: AppBrandingConfig;
  globalBranding: AppBrandingConfig;
  personalBranding: AppBrandingConfig | null;
  brandingLoaded: boolean;
  ownershipLoaded: boolean;
  brandingScope: 'global' | 'personal';
  globalOwnership: GlobalBrandOwnership | null;
  isGlobalOwnershipActive: boolean;
  ownsActiveGlobalBrand: boolean;
  categoryVisibility: CategoryVisibilityConfig;
  categoryVisibilityLoaded: boolean;
  isCategoryPubliclyEnabled: (category: CatalogCategory) => boolean;
  isCategoryEnabled: (category: CatalogCategory) => boolean;
  enabledCategories: CatalogCategory[];
  isKaraokePubliclyEnabled: boolean;
  isKaraokeEnabled: boolean;
  isAdultPubliclyEnabled: boolean;
  isAdultEnabled: boolean;
  isPublicStreamingEnabled: boolean;
  saveCategoryVisibility: (
    next: Partial<
      Pick<
        CategoryVisibilityConfig,
        | 'moviesEnabled'
        | 'tvSeriesEnabled'
        | 'animeEnabled'
        | 'aiDramasEnabled'
        | 'karaokeEnabled'
        | 'adultEnabled'
        | 'publicStreamingEnabled'
      >
    >
  ) => Promise<void>;
  welcomeBanner: WelcomeBannerConfig;
  welcomeBannerLoaded: boolean;
  saveWelcomeBanner: (
    next: Partial<Pick<WelcomeBannerConfig, 'enabled' | 'badgeText' | 'title' | 'subtitle' | 'tone'>>
  ) => Promise<void>;
  seasonalConfig: SeasonalThemeConfig;
  seasonalConfigLoaded: boolean;
  isChristmasEnabled: boolean;
  isSnowfallEnabled: boolean;
  isCountdownEnabled: boolean;
  saveSeasonalConfig: (
    next: Partial<
      Pick<SeasonalThemeConfig, 'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled'>
    >
  ) => Promise<void>;
  activeCustomAds: CustomAd[];
  customAdsLoaded: boolean;
  savePersonalBranding: (next: AppBrandingConfig) => Promise<void>;
  resetPersonalBranding: () => Promise<void>;
  saveGlobalBranding: (next: AppBrandingConfig) => Promise<void>;
  resetGlobalBranding: () => Promise<void>;
  saveBranding: (next: AppBrandingConfig) => Promise<void>;
  resetBranding: () => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

function normalizeCategoryVisibility(
  raw: Partial<CategoryVisibilityConfig> | null | undefined
): CategoryVisibilityConfig {
  const src = raw || {};
  const d = DEFAULT_CATEGORY_VISIBILITY;
  return {
    configId: 'categories',
    moviesEnabled:
      typeof src.moviesEnabled === 'boolean' ? src.moviesEnabled : d.moviesEnabled,
    tvSeriesEnabled:
      typeof src.tvSeriesEnabled === 'boolean' ? src.tvSeriesEnabled : d.tvSeriesEnabled,
    animeEnabled:
      typeof src.animeEnabled === 'boolean' ? src.animeEnabled : d.animeEnabled,
    aiDramasEnabled:
      typeof src.aiDramasEnabled === 'boolean' ? src.aiDramasEnabled : d.aiDramasEnabled,
    karaokeEnabled:
      typeof src.karaokeEnabled === 'boolean' ? src.karaokeEnabled : d.karaokeEnabled,
    adultEnabled:
      typeof src.adultEnabled === 'boolean' ? src.adultEnabled : d.adultEnabled,
    publicStreamingEnabled:
      typeof src.publicStreamingEnabled === 'boolean'
        ? src.publicStreamingEnabled
        : d.publicStreamingEnabled,
    updatedBy: String(src.updatedBy || d.updatedBy).slice(0, 128),
    updatedAtMs: toMillis(src.updatedAtMs),
  };
}

function normalizeWelcomeBanner(
  raw: Partial<WelcomeBannerConfig> | null | undefined
): WelcomeBannerConfig {
  const src = raw || {};
  const d = DEFAULT_WELCOME_BANNER;
  const rawTitle = typeof src.title === 'string' ? src.title.trim().slice(0, 100) : '';
  const tone: WelcomeBannerTone =
    src.tone === 'info' || src.tone === 'warning' || src.tone === 'accent' ? src.tone : d.tone;
  return {
    configId: 'banner',
    enabled: typeof src.enabled === 'boolean' ? src.enabled : d.enabled,
    badgeText:
      typeof src.badgeText === 'string'
        ? src.badgeText.trim().slice(0, 32)
        : d.badgeText,
    title: rawTitle || d.title,
    subtitle:
      typeof src.subtitle === 'string'
        ? src.subtitle.trim().slice(0, 300)
        : d.subtitle,
    tone,
    updatedBy: String(src.updatedBy || d.updatedBy).slice(0, 128),
    updatedAtMs: toMillis(src.updatedAtMs),
  };
}

function readCachedWelcomeBanner(): WelcomeBannerConfig {
  try {
    const raw = localStorage.getItem(WELCOME_BANNER_CACHE_KEY);
    if (!raw) return DEFAULT_WELCOME_BANNER;
    return normalizeWelcomeBanner(JSON.parse(raw));
  } catch {
    return DEFAULT_WELCOME_BANNER;
  }
}

function readCachedCategoryVisibility(): CategoryVisibilityConfig {
  try {
    const raw = localStorage.getItem(CATEGORY_VISIBILITY_CACHE_KEY);
    if (!raw) return DEFAULT_CATEGORY_VISIBILITY;
    // Never trust localStorage to unlock 18+ client-side; wait for live Firestore or verified owner session.
    return {
      ...normalizeCategoryVisibility(JSON.parse(raw)),
      adultEnabled: false,
    };
  } catch {
    return DEFAULT_CATEGORY_VISIBILITY;
  }
}

function normalizeSeasonalConfig(
  raw: Partial<SeasonalThemeConfig> | null | undefined
): SeasonalThemeConfig {
  const src = raw || {};
  const d = DEFAULT_SEASONAL_CONFIG;
  return {
    configId: 'seasonal',
    christmasEnabled:
      typeof src.christmasEnabled === 'boolean' ? src.christmasEnabled : d.christmasEnabled,
    snowfallEnabled:
      typeof src.snowfallEnabled === 'boolean' ? src.snowfallEnabled : d.snowfallEnabled,
    countdownEnabled:
      typeof src.countdownEnabled === 'boolean' ? src.countdownEnabled : d.countdownEnabled,
    updatedBy: String(src.updatedBy || d.updatedBy).slice(0, 128),
    updatedAtMs: toMillis(src.updatedAtMs),
  };
}

function readCachedSeasonalConfig(): SeasonalThemeConfig {
  try {
    localStorage.removeItem(LEGACY_SEASONAL_THEME_CACHE_KEY);
    const raw = localStorage.getItem(SEASONAL_THEME_CACHE_KEY);
    if (!raw) return DEFAULT_SEASONAL_CONFIG;
    return normalizeSeasonalConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_SEASONAL_CONFIG;
  }
}

function applySeasonalPaletteOverlay(
  base: AppBrandingConfig,
  christmasEnabled: boolean
): AppBrandingConfig {
  if (!christmasEnabled) return base;
  return {
    ...base,
    bgCanvas: CHRISTMAS_THEME_PRESET.bgCanvas,
    bgSurface: CHRISTMAS_THEME_PRESET.bgSurface,
    bgElevated: CHRISTMAS_THEME_PRESET.bgElevated,
    accentPrimary: CHRISTMAS_THEME_PRESET.accentPrimary,
    accentCta: CHRISTMAS_THEME_PRESET.accentCta,
    borderColor: CHRISTMAS_THEME_PRESET.borderColor,
    textPrimary: CHRISTMAS_THEME_PRESET.textPrimary,
  };
}

function readCachedBranding(): AppBrandingConfig {
  try {
    localStorage.removeItem(LEGACY_BRANDING_CACHE_KEY);
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    return normalizeBranding(JSON.parse(raw));
  } catch {
    return DEFAULT_BRANDING;
  }
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady, accountLoaded, userAccount, isSuperAdmin } = useAuth();
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalThemeConfig>(() =>
    readCachedSeasonalConfig()
  );
  const [seasonalConfigLoaded, setSeasonalConfigLoaded] = useState(false);
  const [globalBrandingDoc, setGlobalBrandingDoc] = useState<AppBrandingConfig>(() => {
    const initial = readCachedBranding();
    const initialSeasonal = readCachedSeasonalConfig();
    applyBrandingToDom(
      applySeasonalPaletteOverlay(initial, initialSeasonal.christmasEnabled),
      { christmasEnabled: initialSeasonal.christmasEnabled }
    );
    return initial;
  });
  const personalBranding: AppBrandingConfig | null = null;
  const globalOwnership: GlobalBrandOwnership | null = null;
  const [brandingLoaded, setBrandingLoaded] = useState(false);
  const ownershipLoaded = true;
  const [categoryVisibility, setCategoryVisibility] = useState<CategoryVisibilityConfig>(() =>
    readCachedCategoryVisibility()
  );
  const [categoryVisibilityLoaded, setCategoryVisibilityLoaded] = useState(false);
  const [welcomeBanner, setWelcomeBanner] = useState<WelcomeBannerConfig>(() =>
    readCachedWelcomeBanner()
  );
  const [welcomeBannerLoaded, setWelcomeBannerLoaded] = useState(false);
  const [activeCustomAds, setActiveCustomAds] = useState<CustomAd[]>([]);
  const [customAdsLoaded, setCustomAdsLoaded] = useState(false);

  const isGlobalOwnershipActive = false;
  const isChristmasEnabled = Boolean(seasonalConfig.christmasEnabled);
  const isSnowfallEnabled = Boolean(
    seasonalConfig.christmasEnabled && seasonalConfig.snowfallEnabled
  );
  const isCountdownEnabled = Boolean(
    seasonalConfig.christmasEnabled && seasonalConfig.countdownEnabled
  );
  const effectiveGlobalBranding = globalBrandingDoc;
  const brandingScope: 'global' | 'personal' = 'global';
  const branding = useMemo(
    () => applySeasonalPaletteOverlay(effectiveGlobalBranding, isChristmasEnabled),
    [effectiveGlobalBranding, isChristmasEnabled]
  );
  const ownsActiveGlobalBrand = Boolean(isSuperAdmin);

  useEffect(() => {
    applyBrandingToDom(branding, { christmasEnabled: isChristmasEnabled });
  }, [branding, isChristmasEnabled]);

  const brandSeedAttemptedRef = useRef(false);
  const globalBrandingRef = useRef<AppBrandingConfig>(globalBrandingDoc);
  const seasonalConfigRef = useRef<SeasonalThemeConfig>(seasonalConfig);
  const brandingSeasonalRef = useRef<SeasonalThemeConfig | null>(null);
  const dedicatedSeasonalRef = useRef<SeasonalThemeConfig | null>(null);
  const brandingSnapshotSettledRef = useRef(false);
  const dedicatedSeasonalSettledRef = useRef(false);

  useEffect(() => {
    globalBrandingRef.current = globalBrandingDoc;
  }, [globalBrandingDoc]);

  useEffect(() => {
    seasonalConfigRef.current = seasonalConfig;
  }, [seasonalConfig]);

  const reconcileSeasonalFromSources = useCallback(() => {
    const fromBranding = brandingSeasonalRef.current;
    const fromDedicated = dedicatedSeasonalRef.current;

    let resolved: SeasonalThemeConfig | null = null;
    if (fromBranding && fromDedicated) {
      resolved =
        (fromDedicated.updatedAtMs || 0) > (fromBranding.updatedAtMs || 0)
          ? fromDedicated
          : fromBranding;
    } else if (fromBranding) {
      resolved = fromBranding;
    } else if (fromDedicated) {
      resolved = fromDedicated;
    } else if (brandingSnapshotSettledRef.current && dedicatedSeasonalSettledRef.current) {
      resolved = DEFAULT_SEASONAL_CONFIG;
    }

    if (resolved) {
      seasonalConfigRef.current = resolved;
      setSeasonalConfig(resolved);
      try {
        localStorage.setItem(SEASONAL_THEME_CACHE_KEY, JSON.stringify(resolved));
      } catch {
        // Ignore cache write errors
      }
      setSeasonalConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    const ref = doc(db, 'appConfig', 'branding');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        brandingSnapshotSettledRef.current = true;
        if (snap.exists()) {
          const rawData = snap.data() as Partial<AppBrandingConfig> & { updatedAt?: unknown };
          const docUpdatedAtMs = toMillis(rawData.updatedAt);
          const { seasonal: embeddedSeasonal } = extractSeasonalFromFooterNote(
            rawData.footerNote,
            String(rawData.updatedBy || 'system'),
            docUpdatedAtMs
          );
          brandingSeasonalRef.current = embeddedSeasonal;

          const normalized = normalizeBranding(rawData);
          globalBrandingRef.current = normalized;
          setGlobalBrandingDoc(normalized);
          try {
            localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(normalized));
          } catch {
            // Ignore cache write errors
          }

          reconcileSeasonalFromSources();

          const needsOwnerMigration =
            !rawData.appName ||
            rawData.appName === 'Anime Stream' ||
            rawData.appName === 'Zeostream' ||
            String(rawData.accentPrimary || '').trim().toUpperCase() === '#A78BFA' ||
            /Neon%20Anime%20Stream/i.test(String(rawData.logoUrl || '')) ||
            rawData.defaultServer !== 'vidrift' ||
            (Array.isArray(rawData.enabledServers) && rawData.enabledServers.some((s) => s !== 'vidrift'));
          if (
            needsOwnerMigration &&
            isSuperAdmin &&
            user?.emailVerified &&
            !brandSeedAttemptedRef.current
          ) {
            brandSeedAttemptedRef.current = true;
            const currentUser = auth.currentUser;
            if (currentUser && currentUser.emailVerified) {
              const preserveSeasonal = embeddedSeasonal || dedicatedSeasonalRef.current;
              const batch = writeBatch(db);
              batch.set(
                ref,
                buildBrandingPayload(normalized, 'branding', currentUser.uid, preserveSeasonal)
              );
              batch.set(
                doc(db, 'appConfig', 'baseline'),
                buildBrandingPayload(normalized, 'baseline', currentUser.uid, preserveSeasonal)
              );
              batch
                .commit()
                .then(() => {
                  try {
                    localStorage.setItem(ZEOSTREAM_BRAND_SEEDED_KEY, '1');
                  } catch {
                    // Ignore
                  }
                })
                .catch((err) => {
                  console.warn('Could not migrate appConfig/branding to ZeoStream:', err);
                });
            }
          }
        } else {
          brandingSeasonalRef.current = null;
          globalBrandingRef.current = DEFAULT_BRANDING;
          setGlobalBrandingDoc(DEFAULT_BRANDING);
          try {
            localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(DEFAULT_BRANDING));
          } catch {
            // Ignore cache write errors
          }
          reconcileSeasonalFromSources();

          if (isSuperAdmin && user?.emailVerified && !brandSeedAttemptedRef.current) {
            let alreadySeeded = false;
            try {
              alreadySeeded = localStorage.getItem(ZEOSTREAM_BRAND_SEEDED_KEY) === '1';
            } catch {
              alreadySeeded = false;
            }
            if (!alreadySeeded) {
              brandSeedAttemptedRef.current = true;
              const currentUser = auth.currentUser;
              if (currentUser && currentUser.emailVerified) {
                const preserveSeasonal = dedicatedSeasonalRef.current || DEFAULT_SEASONAL_CONFIG;
                const batch = writeBatch(db);
                batch.set(
                  ref,
                  buildBrandingPayload(DEFAULT_BRANDING, 'branding', currentUser.uid, preserveSeasonal)
                );
                batch.set(
                  doc(db, 'appConfig', 'baseline'),
                  buildBrandingPayload(DEFAULT_BRANDING, 'baseline', currentUser.uid, preserveSeasonal)
                );
                batch
                  .commit()
                  .then(() => {
                    try {
                      localStorage.setItem(ZEOSTREAM_BRAND_SEEDED_KEY, '1');
                    } catch {
                      // Ignore
                    }
                  })
                  .catch((err) => {
                    console.warn('Could not seed ZeoStream appConfig/branding:', err);
                  });
              }
            }
          }
        }
        setBrandingLoaded(true);
      },
      (err) => {
        brandingSnapshotSettledRef.current = true;
        reconcileSeasonalFromSources();
        setBrandingLoaded(true);
        console.warn('Could not subscribe to appConfig/branding:', err);
      }
    );
    return () => unsub();
  }, [isSuperAdmin, user?.uid, user?.emailVerified, reconcileSeasonalFromSources]);

  // baseline doc no longer needed client-side without leases

  // Account-locked rebranding and Global Brand Leases are disabled; rebranding is Owner-only.

  useEffect(() => {
    const ref = doc(db, 'appConfig', 'categories');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const normalized = normalizeCategoryVisibility({
            configId: 'categories',
            moviesEnabled: d.moviesEnabled,
            tvSeriesEnabled: d.tvSeriesEnabled,
            animeEnabled: d.animeEnabled,
            aiDramasEnabled: d.aiDramasEnabled,
            karaokeEnabled: d.karaokeEnabled,
            adultEnabled: d.adultEnabled,
            publicStreamingEnabled: d.publicStreamingEnabled,
            updatedBy: d.updatedBy,
            updatedAtMs: toMillis(d.updatedAt),
          });
          setCategoryVisibility(normalized);
          try {
            localStorage.setItem(CATEGORY_VISIBILITY_CACHE_KEY, JSON.stringify(normalized));
          } catch {
            // Ignore cache write errors
          }
        } else {
          setCategoryVisibility(DEFAULT_CATEGORY_VISIBILITY);
          try {
            localStorage.setItem(
              CATEGORY_VISIBILITY_CACHE_KEY,
              JSON.stringify(DEFAULT_CATEGORY_VISIBILITY)
            );
          } catch {
            // Ignore cache write errors
          }
        }
        setCategoryVisibilityLoaded(true);
      },
      (err) => {
        setCategoryVisibilityLoaded(true);
        console.warn('Could not subscribe to appConfig/categories:', err);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const ref = doc(db, 'appConfig', 'banner');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const normalized = normalizeWelcomeBanner({
            configId: 'banner',
            enabled: d.enabled,
            badgeText: d.badgeText,
            title: d.title,
            subtitle: d.subtitle,
            tone: d.tone,
            updatedBy: d.updatedBy,
            updatedAtMs: toMillis(d.updatedAt),
          });
          setWelcomeBanner(normalized);
          try {
            localStorage.setItem(WELCOME_BANNER_CACHE_KEY, JSON.stringify(normalized));
          } catch {
            // Ignore cache write errors
          }
        } else {
          setWelcomeBanner(DEFAULT_WELCOME_BANNER);
          try {
            localStorage.setItem(
              WELCOME_BANNER_CACHE_KEY,
              JSON.stringify(DEFAULT_WELCOME_BANNER)
            );
          } catch {
            // Ignore cache write errors
          }
        }
        setWelcomeBannerLoaded(true);
      },
      (err) => {
        setWelcomeBannerLoaded(true);
        console.warn('Could not subscribe to appConfig/banner:', err);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const ref = doc(db, 'appConfig', 'seasonal');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        dedicatedSeasonalSettledRef.current = true;
        if (snap.exists()) {
          const d = snap.data();
          const normalized = normalizeSeasonalConfig({
            configId: 'seasonal',
            christmasEnabled: d.christmasEnabled,
            snowfallEnabled: d.snowfallEnabled,
            countdownEnabled: d.countdownEnabled,
            updatedBy: d.updatedBy,
            updatedAtMs: toMillis(d.updatedAt),
          });
          dedicatedSeasonalRef.current = normalized;
        } else {
          dedicatedSeasonalRef.current = null;
        }
        reconcileSeasonalFromSources();
      },
      (err) => {
        dedicatedSeasonalSettledRef.current = true;
        dedicatedSeasonalRef.current = null;
        reconcileSeasonalFromSources();
        console.warn('Could not subscribe to appConfig/seasonal (using branding config fallback):', err);
      }
    );
    return () => unsub();
  }, [reconcileSeasonalFromSources]);

  useEffect(() => {
    return subscribeActiveCustomAds(
      (ads) => {
        setActiveCustomAds(ads);
      },
      () => {
        setCustomAdsLoaded(true);
      }
    );
  }, []);

  const isCategoryPubliclyEnabled = useCallback(
    (category: CatalogCategory): boolean => {
      if (category === 'Movies') return categoryVisibility.moviesEnabled;
      if (category === 'TV Series') return categoryVisibility.tvSeriesEnabled;
      if (category === 'Anime') return categoryVisibility.animeEnabled;
      if (category === 'AI Dramas') return categoryVisibility.aiDramasEnabled;
      return true;
    },
    [categoryVisibility]
  );

  // Admin retains access even when a category (e.g. AI Dramas) is OFF for all other users
  const isCategoryEnabled = useCallback(
    (category: CatalogCategory): boolean => {
      if (isSuperAdmin) return true;
      return isCategoryPubliclyEnabled(category);
    },
    [isSuperAdmin, isCategoryPubliclyEnabled]
  );

  const enabledCategories = React.useMemo(
    () => ALL_CATALOG_CATEGORIES.filter((cat) => isCategoryEnabled(cat)),
    [isCategoryEnabled]
  );

  const isKaraokePubliclyEnabled = Boolean(categoryVisibility.karaokeEnabled);
  const isKaraokeEnabled = Boolean(isSuperAdmin || isKaraokePubliclyEnabled);

  const isVerifiedUser = Boolean(user && user.emailVerified);
  // 18+ is never globally enabled for all users; it is strictly per user account (App Owner retains access)
  const isAdultPubliclyEnabled = false;
  const isAdultEnabled = Boolean(
    authReady &&
      accountLoaded &&
      isVerifiedUser &&
      (isSuperAdmin || userAccount?.adultContentEnabled === true)
  );
  const isPublicStreamingEnabled = Boolean(categoryVisibility.publicStreamingEnabled);

  const saveCategoryVisibility = useCallback(
    async (
      next: Partial<
        Pick<
          CategoryVisibilityConfig,
          | 'moviesEnabled'
          | 'tvSeriesEnabled'
          | 'animeEnabled'
          | 'aiDramasEnabled'
          | 'karaokeEnabled'
          | 'adultEnabled'
          | 'publicStreamingEnabled'
        >
      >
    ) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !isSuperAdmin) {
        throw new Error('Only a verified Admin can update category access.');
      }
      const merged = normalizeCategoryVisibility({
        ...categoryVisibility,
        ...next,
        adultEnabled: false,
        updatedBy: currentUser.uid,
      });
      const payload = {
        configId: 'categories' as const,
        moviesEnabled: merged.moviesEnabled,
        tvSeriesEnabled: merged.tvSeriesEnabled,
        animeEnabled: merged.animeEnabled,
        aiDramasEnabled: merged.aiDramasEnabled,
        karaokeEnabled: merged.karaokeEnabled,
        adultEnabled: false,
        publicStreamingEnabled: merged.publicStreamingEnabled,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'appConfig', 'categories'), payload);
        setCategoryVisibility({ ...merged, updatedAtMs: Date.now() });
        try {
          localStorage.setItem(CATEGORY_VISIBILITY_CACHE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore cache write errors
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'appConfig/categories');
      }
    },
    [categoryVisibility, isSuperAdmin]
  );

  const saveWelcomeBanner = useCallback(
    async (
      next: Partial<
        Pick<WelcomeBannerConfig, 'enabled' | 'badgeText' | 'title' | 'subtitle' | 'tone'>
      >
    ) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !isSuperAdmin) {
        throw new Error('Only a verified Admin can update the welcome banner.');
      }
      const nextTitle =
        typeof next.title === 'string' ? next.title.trim().slice(0, 100) : welcomeBanner.title;
      if (!nextTitle) {
        throw new Error('Banner title is required.');
      }
      const merged = normalizeWelcomeBanner({
        ...welcomeBanner,
        ...next,
        title: nextTitle,
        updatedBy: currentUser.uid,
      });
      const payload = {
        configId: 'banner' as const,
        enabled: merged.enabled,
        badgeText: merged.badgeText,
        title: merged.title,
        subtitle: merged.subtitle,
        tone: merged.tone,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'appConfig', 'banner'), payload);
        const withNow = { ...merged, updatedAtMs: Date.now() };
        setWelcomeBanner(withNow);
        try {
          localStorage.setItem(WELCOME_BANNER_CACHE_KEY, JSON.stringify(withNow));
        } catch {
          // Ignore cache write errors
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'appConfig/banner');
      }
    },
    [welcomeBanner, isSuperAdmin]
  );

  const saveSeasonalConfig = useCallback(
    async (
      next: Partial<
        Pick<SeasonalThemeConfig, 'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled'>
      >
    ) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !isSuperAdmin) {
        throw new Error('Only a verified Admin can update the seasonal theme.');
      }
      const nowMs =
        Math.max(
          Date.now(),
          seasonalConfigRef.current.updatedAtMs || 0,
          brandingSeasonalRef.current?.updatedAtMs || 0,
          dedicatedSeasonalRef.current?.updatedAtMs || 0
        ) + 1;
      const merged = normalizeSeasonalConfig({
        ...seasonalConfigRef.current,
        ...next,
        updatedBy: currentUser.uid,
        updatedAtMs: nowMs,
      });

      const baseBrand = normalizeBranding({
        ...globalBrandingRef.current,
        updatedBy: currentUser.uid,
      });
      const brandingPayload = buildBrandingPayload(baseBrand, 'branding', currentUser.uid, merged);
      const baselinePayload = buildBrandingPayload(baseBrand, 'baseline', currentUser.uid, merged);
      const seasonalPayload = {
        configId: 'seasonal' as const,
        christmasEnabled: merged.christmasEnabled,
        snowfallEnabled: merged.snowfallEnabled,
        countdownEnabled: merged.countdownEnabled,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      };

      let brandingSaved = false;
      let seasonalSaved = false;
      let primaryError: unknown = null;

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'appConfig', 'branding'), brandingPayload);
        batch.set(doc(db, 'appConfig', 'baseline'), baselinePayload);
        await batch.commit();
        brandingSaved = true;
      } catch (err) {
        primaryError = err;
        try {
          await setDoc(doc(db, 'appConfig', 'branding'), brandingPayload);
          brandingSaved = true;
          primaryError = null;
        } catch (singleErr) {
          primaryError = singleErr;
        }
      }

      try {
        await setDoc(doc(db, 'appConfig', 'seasonal'), seasonalPayload);
        seasonalSaved = true;
      } catch (seasonalErr) {
        if (!brandingSaved) {
          primaryError = primaryError || seasonalErr;
        } else {
          console.warn(
            'appConfig/seasonal mirror skipped (persisted safely via appConfig/branding):',
            seasonalErr
          );
        }
      }

      if (!brandingSaved && !seasonalSaved) {
        handleFirestoreError(primaryError, OperationType.WRITE, 'appConfig/branding');
      }

      if (brandingSaved) {
        brandingSeasonalRef.current = merged;
      }
      if (seasonalSaved) {
        dedicatedSeasonalRef.current = merged;
      }
      seasonalConfigRef.current = merged;
      setSeasonalConfig(merged);
      try {
        localStorage.setItem(SEASONAL_THEME_CACHE_KEY, JSON.stringify(merged));
        localStorage.removeItem(LEGACY_SEASONAL_THEME_CACHE_KEY);
      } catch {
        // Ignore cache write errors
      }
    },
    [isSuperAdmin]
  );

  const savePersonalBranding = useCallback(async (_next: AppBrandingConfig) => {
    throw new Error('Account-locked rebranding is disabled. Only the App Owner can customize branding.');
  }, []);

  const resetPersonalBranding = useCallback(async () => {
    // Account-locked rebranding is disabled.
  }, []);

  const saveGlobalBranding = useCallback(
    async (next: AppBrandingConfig) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !isSuperAdmin) {
        throw new Error('Only a verified Admin can publish global rebranding.');
      }
      const clean = normalizeBranding({ ...next, updatedBy: currentUser.uid });
      const activeSeasonal = normalizeSeasonalConfig({
        ...seasonalConfigRef.current,
        updatedBy: currentUser.uid,
        updatedAtMs:
          Math.max(
            Date.now(),
            seasonalConfigRef.current.updatedAtMs || 0,
            brandingSeasonalRef.current?.updatedAtMs || 0,
            dedicatedSeasonalRef.current?.updatedAtMs || 0
          ) + 1,
      });
      const brandingPayload = buildBrandingPayload(clean, 'branding', currentUser.uid, activeSeasonal);
      const baselinePayload = buildBrandingPayload(clean, 'baseline', currentUser.uid, activeSeasonal);

      try {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'appConfig', 'branding'), brandingPayload);
          batch.set(doc(db, 'appConfig', 'baseline'), baselinePayload);
          await batch.commit();
        } catch {
          await setDoc(doc(db, 'appConfig', 'branding'), brandingPayload);
        }
        brandingSeasonalRef.current = activeSeasonal;
        globalBrandingRef.current = clean;
        setGlobalBrandingDoc(clean);
        try {
          localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(clean));
        } catch {
          // Ignore storage write error
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'appConfig/branding');
      }
    },
    [isSuperAdmin]
  );

  const resetGlobalBranding = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified || !isSuperAdmin) {
      throw new Error('Only a verified Admin can reset global branding.');
    }
    const nowMs =
      Math.max(
        Date.now(),
        seasonalConfigRef.current.updatedAtMs || 0,
        brandingSeasonalRef.current?.updatedAtMs || 0,
        dedicatedSeasonalRef.current?.updatedAtMs || 0
      ) + 1;
    const resetSeasonal = normalizeSeasonalConfig({
      ...DEFAULT_SEASONAL_CONFIG,
      updatedBy: currentUser.uid,
      updatedAtMs: nowMs,
    });
    const clean = normalizeBranding({ ...DEFAULT_BRANDING, updatedBy: currentUser.uid });
    const brandingPayload = buildBrandingPayload(clean, 'branding', currentUser.uid, resetSeasonal);
    const baselinePayload = buildBrandingPayload(clean, 'baseline', currentUser.uid, resetSeasonal);

    try {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'appConfig', 'branding'), brandingPayload);
        batch.set(doc(db, 'appConfig', 'baseline'), baselinePayload);
        await batch.commit();
      } catch {
        await setDoc(doc(db, 'appConfig', 'branding'), brandingPayload);
      }
      brandingSeasonalRef.current = resetSeasonal;
      globalBrandingRef.current = clean;
      seasonalConfigRef.current = resetSeasonal;
      setGlobalBrandingDoc(clean);
      setSeasonalConfig(resetSeasonal);
      try {
        localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(clean));
        localStorage.setItem(SEASONAL_THEME_CACHE_KEY, JSON.stringify(resetSeasonal));
      } catch {
        // Ignore storage write error
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'appConfig/branding');
    }

    // Best-effort sync reset to appConfig/seasonal as well
    try {
      await setDoc(doc(db, 'appConfig', 'seasonal'), {
        configId: 'seasonal' as const,
        christmasEnabled: resetSeasonal.christmasEnabled,
        snowfallEnabled: resetSeasonal.snowfallEnabled,
        countdownEnabled: resetSeasonal.countdownEnabled,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      dedicatedSeasonalRef.current = resetSeasonal;
    } catch (seasonalErr) {
      console.warn('Could not mirror reset to appConfig/seasonal (reset persisted via branding):', seasonalErr);
    }
  }, [isSuperAdmin]);

  const saveBranding = saveGlobalBranding;
  const resetBranding = resetGlobalBranding;

  const contextValue = useMemo<BrandingContextValue>(
    () => ({
      branding,
      globalBranding: effectiveGlobalBranding,
      personalBranding,
      brandingLoaded,
      ownershipLoaded,
      brandingScope,
      globalOwnership,
      isGlobalOwnershipActive,
      ownsActiveGlobalBrand,
      categoryVisibility,
      categoryVisibilityLoaded,
      isCategoryPubliclyEnabled,
      isCategoryEnabled,
      enabledCategories,
      isKaraokePubliclyEnabled,
      isKaraokeEnabled,
      isAdultPubliclyEnabled,
      isAdultEnabled,
      isPublicStreamingEnabled,
      saveCategoryVisibility,
      welcomeBanner,
      welcomeBannerLoaded,
      saveWelcomeBanner,
      seasonalConfig,
      seasonalConfigLoaded,
      isChristmasEnabled,
      isSnowfallEnabled,
      isCountdownEnabled,
      saveSeasonalConfig,
      activeCustomAds,
      customAdsLoaded,
      savePersonalBranding,
      resetPersonalBranding,
      saveGlobalBranding,
      resetGlobalBranding,
      saveBranding,
      resetBranding,
    }),
    [
      branding,
      effectiveGlobalBranding,
      personalBranding,
      brandingLoaded,
      ownershipLoaded,
      brandingScope,
      globalOwnership,
      isGlobalOwnershipActive,
      ownsActiveGlobalBrand,
      categoryVisibility,
      categoryVisibilityLoaded,
      isCategoryPubliclyEnabled,
      isCategoryEnabled,
      enabledCategories,
      isKaraokePubliclyEnabled,
      isKaraokeEnabled,
      isAdultPubliclyEnabled,
      isAdultEnabled,
      isPublicStreamingEnabled,
      saveCategoryVisibility,
      welcomeBanner,
      welcomeBannerLoaded,
      saveWelcomeBanner,
      seasonalConfig,
      seasonalConfigLoaded,
      isChristmasEnabled,
      isSnowfallEnabled,
      isCountdownEnabled,
      saveSeasonalConfig,
      activeCustomAds,
      customAdsLoaded,
      savePersonalBranding,
      resetPersonalBranding,
      saveGlobalBranding,
      resetGlobalBranding,
      saveBranding,
      resetBranding,
    ]
  );

  return <BrandingContext.Provider value={contextValue}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error('useBranding must be used inside BrandingProvider');
  return ctx;
}
