import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Megaphone,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  doesAdMatchRoute,
  isExternalHttpUrl,
  isValidHexColor,
  sanitizeAdImageUrl,
  sanitizeAdTargetUrl,
  SIDE_AD_SLOTS_LEFT,
  SIDE_AD_SLOTS_RIGHT,
} from '../services/customAds';
import {
  CustomAd,
  CustomAdSideSlot,
  CustomAdThemeTone,
} from '../types/anime';

const DISMISSED_ADS_KEY = 'as.dismissed-ads.v1';

function readDismissedAdIds(): string[] {
  try {
    const raw = sessionStorage.getItem(DISMISSED_ADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedAdIds(ids: string[]): void {
  try {
    sessionStorage.setItem(DISMISSED_ADS_KEY, JSON.stringify(ids.slice(-50)));
  } catch {
    // Ignore storage quota errors
  }
}

function getToneClasses(tone: CustomAdThemeTone): {
  shell: string;
  title: string;
  body: string;
  meta: string;
} {
  switch (tone) {
    case 'warm':
      return {
        shell: 'bg-[#1D1510]/95 border-[#593A22] text-[#FFF3E6]',
        title: 'text-[#FFF7ED]',
        body: 'text-[#F5D6B8]',
        meta: 'text-[#FDBA74]',
      };
    case 'emerald':
      return {
        shell: 'bg-[#0F1E1A]/95 border-[#255947] text-[#ECFDF5]',
        title: 'text-[#ECFDF5]',
        body: 'text-[#B5E5D1]',
        meta: 'text-[#6EE7B7]',
      };
    case 'slate':
      return {
        shell: 'bg-[#0E131D]/95 border-[#2A3447] text-[#F1F5F9]',
        title: 'text-[#F8FAFC]',
        body: 'text-[#B8C4D9]',
        meta: 'text-[#94A3B8]',
      };
    case 'accent':
    default:
      return {
        shell: 'bg-surface/95 border-strong text-primary',
        title: 'text-primary',
        body: 'text-secondary',
        meta: 'text-accent',
      };
  }
}

/**
 * Wraps the entire clickable ad body in a semantic link (external <a> or internal <Link>)
 * so clicking the product image, title, copy, or CTA redirects the user to the product.
 * Control buttons (close/minimize/carousel) stay outside this wrapper to avoid nested links.
 */
function ClickableAdWrapper({
  ad,
  className,
  children,
}: {
  ad: CustomAd;
  className?: string;
  children: ReactNode;
}) {
  const safeHref = sanitizeAdTargetUrl(ad.targetUrl);
  if (!safeHref) {
    return <div className={className}>{children}</div>;
  }

  if (isExternalHttpUrl(safeHref)) {
    return (
      <a
        href={safeHref}
        target={ad.openInNewTab ? '_blank' : undefined}
        rel={ad.openInNewTab ? 'noopener noreferrer nofollow sponsored' : 'nofollow sponsored'}
        aria-label={`${ad.title} — Open product page`}
        className={`block cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className || ''}`}
      >
        {children}
      </a>
    );
  }

  return (
    <Link
      to={safeHref}
      aria-label={`${ad.title} — Open link`}
      className={`block cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className || ''}`}
    >
      {children}
    </Link>
  );
}

function AdCtaPill({
  ad,
  compact = false,
}: {
  ad: CustomAd;
  compact?: boolean;
}) {
  const safeHref = sanitizeAdTargetUrl(ad.targetUrl);
  if (!safeHref) return null;

  const label = ad.ctaLabel.trim() || 'View Product';
  const accentBg = isValidHexColor(ad.accentColor) ? ad.accentColor : undefined;
  const baseClasses = `inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-opacity group-hover:opacity-90 whitespace-nowrap shrink-0 ${
    compact ? 'min-h-[30px] px-3 text-[11px]' : 'min-h-[36px] px-4 text-xs'
  }`;

  const inlineStyle = accentBg
    ? { backgroundColor: accentBg, color: '#FFFFFF' }
    : undefined;
  const fallbackClass = accentBg ? '' : 'bg-accent text-accent-contrast';

  return (
    <span style={inlineStyle} className={`${baseClasses} ${fallbackClass}`}>
      <span>{label}</span>
      {isExternalHttpUrl(safeHref) && ad.openInNewTab && (
        <ExternalLink className="w-3 h-3 shrink-0" />
      )}
    </span>
  );
}

function AdCreativeImage({
  ad,
  className,
  fallbackCompact = false,
  lazy = false,
}: {
  ad: CustomAd;
  className: string;
  fallbackCompact?: boolean;
  lazy?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeAdImageUrl(ad.imageUrl);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (!safeSrc) return null;

  if (failed) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center bg-elevated/80 border border-subtle text-muted p-2 text-center`}
      >
        <Megaphone className={fallbackCompact ? 'w-4 h-4 text-accent' : 'w-5 h-5 text-accent mb-1'} />
        {!fallbackCompact && (
          <span className="text-[11px] font-medium text-secondary line-clamp-1">
            {ad.title}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={ad.title}
      loading={lazy ? 'lazy' : undefined}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function SideFloatingAdCard({
  ad,
  onDismiss,
  isPreview = false,
}: {
  ad: CustomAd;
  onDismiss?: (adId: string) => void;
  isPreview?: boolean;
}) {
  const tone = getToneClasses(ad.themeTone);
  const accentBg = isValidHexColor(ad.accentColor) ? ad.accentColor : '#7C5CFF';
  const safeSrc = sanitizeAdImageUrl(ad.imageUrl);
  const cleanUrl = sanitizeAdTargetUrl(ad.targetUrl);
  const httpHref = isExternalHttpUrl(cleanUrl) ? cleanUrl : '';

  const innerContent = (
    <>
      {safeSrc ? (
        <AdCreativeImage
          ad={ad}
          lazy={!isPreview}
          fallbackCompact
          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : (
        <div
          className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-elevated/90"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 25%, ${accentBg}26, transparent 70%)`,
          }}
        >
          <Megaphone className="w-5 h-5 text-accent mb-1.5 shrink-0" />
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2.5 pt-7 pb-2">
        <p className="font-display text-[11px] font-semibold text-white leading-tight line-clamp-2 drop-shadow-sm">
          {ad.title || 'Sponsored Ad'}
        </p>
      </div>
    </>
  );

  return (
    <div
      className={`relative w-full h-full rounded-xl border overflow-hidden shadow-lg ${tone.shell}`}
    >
      {/* Top-left subtle Ad label */}
      <span className="pointer-events-none absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs text-[10px] font-semibold leading-none text-white/95">
        Ad
      </span>

      {/* Top-right close button (outside clickable link) */}
      {isPreview ? (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 z-10 h-5 w-5 rounded-md bg-black/65 text-white/90 flex items-center justify-center"
        >
          <X className="w-3 h-3" />
        </span>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDismiss?.(ad.adId);
          }}
          aria-label={`Close ad: ${ad.title}`}
          className="absolute top-1.5 right-1.5 z-10 h-5 w-5 rounded-md bg-black/65 hover:bg-black/85 text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      {httpHref ? (
        <a
          href={httpHref}
          target="_blank"
          rel="noopener noreferrer sponsored"
          aria-label={`${ad.title} — Open sponsored link`}
          className="relative block w-full h-full group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        >
          {innerContent}
        </a>
      ) : (
        <div className="relative w-full h-full">{innerContent}</div>
      )}
    </div>
  );
}

export function AdPreviewCard({
  ad,
  mode,
}: {
  ad: CustomAd;
  mode: 'floating' | 'banner' | 'side_floating';
}) {
  const tone = getToneClasses(ad.themeTone);
  const accentBg = isValidHexColor(ad.accentColor) ? ad.accentColor : '#7C5CFF';
  const hasImage = Boolean(sanitizeAdImageUrl(ad.imageUrl));

  if (mode === 'side_floating') {
    return (
      <div className="w-[158px] h-[163px] shrink-0">
        <SideFloatingAdCard ad={ad} isPreview />
      </div>
    );
  }

  if (mode === 'floating') {
    return (
      <div
        className={`relative w-full max-w-[310px] rounded-xl border backdrop-blur-md shadow-2xl overflow-hidden ${tone.shell}`}
      >
        <div className="h-1 w-full" style={{ backgroundColor: accentBg }} />
        {ad.dismissible && (
          <span
            aria-hidden="true"
            className="absolute top-2.5 right-2.5 z-10 h-6 w-6 rounded-md bg-canvas/80 border border-subtle flex items-center justify-center text-secondary"
          >
            <X className="w-3.5 h-3.5" />
          </span>
        )}
        <ClickableAdWrapper ad={ad}>
          {hasImage && (
            <div className="relative aspect-[16/9] w-full bg-canvas overflow-hidden">
              <AdCreativeImage
                ad={ad}
                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
            </div>
          )}
          <div className="p-3.5 space-y-2">
            <div className="min-w-0 pr-6">
              {ad.sponsorLabel && (
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${tone.meta}`}
                  style={ad.themeTone === 'accent' ? { color: accentBg } : undefined}
                >
                  {ad.sponsorLabel}
                </p>
              )}
              <h4 className={`font-display text-sm font-bold leading-snug group-hover:underline ${tone.title}`}>
                {ad.title || 'Product Ad Headline'}
              </h4>
            </div>
            {ad.body && (
              <p className={`text-xs leading-relaxed line-clamp-3 ${tone.body}`}>{ad.body}</p>
            )}
            <div className="pt-0.5 flex items-center justify-between gap-2">
              <AdCtaPill ad={ad} compact />
            </div>
          </div>
        </ClickableAdWrapper>
      </div>
    );
  }

  return (
    <div className={`w-full rounded-xl border overflow-hidden ${tone.shell}`}>
      <div className="h-1 w-full" style={{ backgroundColor: accentBg }} />
      <ClickableAdWrapper
        ad={ad}
        className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          {hasImage && (
            <AdCreativeImage
              ad={ad}
              fallbackCompact
              className="w-20 h-14 sm:w-28 sm:h-16 rounded-lg object-cover shrink-0 bg-canvas border border-subtle"
            />
          )}
          <div className="min-w-0 space-y-0.5">
            {ad.sponsorLabel && (
              <p
                className={`text-[10px] font-semibold uppercase tracking-wider ${tone.meta}`}
                style={ad.themeTone === 'accent' ? { color: accentBg } : undefined}
              >
                {ad.sponsorLabel}
              </p>
            )}
            <p className={`font-display text-sm sm:text-base font-bold truncate group-hover:underline ${tone.title}`}>
              {ad.title || 'Product Banner Headline'}
            </p>
            {ad.body && (
              <p className={`text-xs line-clamp-2 ${tone.body}`}>{ad.body}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <AdCtaPill ad={ad} compact />
        </div>
      </ClickableAdWrapper>
    </div>
  );
}

function useEligibleAds() {
  const { activeCustomAds } = useBranding();
  const { isAdmin } = useAuth();
  const location = useLocation();
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => readDismissedAdIds());

  useEffect(() => {
    const sync = () => setDismissedIds(readDismissedAdIds());
    window.addEventListener('zeo:ads-dismissed', sync);
    return () => window.removeEventListener('zeo:ads-dismissed', sync);
  }, []);

  const isSubscriber = Boolean(isAdmin);

  const dismissAd = (adId: string) => {
    const current = readDismissedAdIds();
    const next = current.includes(adId) ? current : [...current, adId];
    if (next !== current) {
      saveDismissedAdIds(next);
    }
    setDismissedIds(next);
    if (next !== current) {
      window.dispatchEvent(new Event('zeo:ads-dismissed'));
    }
  };

  const eligibleAds = useMemo(() => {
    return activeCustomAds.filter((ad) => {
      if (!ad.enabled) return false;
      if (ad.hideForSubscribers && isSubscriber) return false;
      if (
        (ad.placement === 'side_floating' || ad.dismissible) &&
        dismissedIds.includes(ad.adId)
      ) {
        return false;
      }
      return doesAdMatchRoute(ad, location.pathname);
    });
  }, [activeCustomAds, isSubscriber, dismissedIds, location.pathname]);

  return { eligibleAds, dismissAd };
}

function FloatingCornerGroup({
  position,
  ads,
  onDismiss,
}: {
  position: 'bottom_right' | 'bottom_left' | 'top_right';
  ads: CustomAd[];
  onDismiss: (adId: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (index >= ads.length) setIndex(0);
  }, [ads.length, index]);

  if (ads.length === 0) return null;
  const activeAd = ads[index % ads.length];
  if (!activeAd) return null;

  const tone = getToneClasses(activeAd.themeTone);
  const accentBg = isValidHexColor(activeAd.accentColor) ? activeAd.accentColor : '#7C5CFF';
  const hasImage = Boolean(sanitizeAdImageUrl(activeAd.imageUrl));

  const positionClass =
    position === 'bottom_left'
      ? 'bottom-[60px] md:bottom-5 left-3 sm:left-5'
      : position === 'top_right'
        ? 'top-[62px] md:top-[76px] right-3 sm:right-5'
        : 'bottom-[60px] md:bottom-5 right-3 sm:right-5';

  if (minimized) {
    return (
      <div className={`fixed ${positionClass} z-40`}>
        <div
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 shadow-xl backdrop-blur-md ${tone.shell}`}
        >
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="inline-flex items-center gap-1.5 min-h-[28px] text-xs font-semibold cursor-pointer whitespace-nowrap"
            aria-label={`Expand ${activeAd.title}`}
          >
            <span
              className="w-2 h-2 rounded-sm shrink-0"
              style={{ backgroundColor: accentBg }}
              aria-hidden="true"
            />
            <span className="max-w-[140px] truncate">{activeAd.sponsorLabel || activeAd.title}</span>
            <Maximize2 className="w-3 h-3 opacity-80" />
          </button>
          {activeAd.dismissible && (
            <button
              type="button"
              onClick={() => onDismiss(activeAd.adId)}
              aria-label={`Close ${activeAd.title}`}
              className="h-6 w-6 flex items-center justify-center rounded-md hover:bg-canvas/50 text-secondary hover:text-primary cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label={activeAd.sponsorLabel ? `${activeAd.sponsorLabel}: ${activeAd.title}` : activeAd.title}
      className={`fixed ${positionClass} z-40 w-[calc(100vw-24px)] max-w-[310px] transition-transform duration-200`}
    >
      <div
        className={`relative rounded-xl border backdrop-blur-md shadow-2xl overflow-hidden ${tone.shell}`}
      >
        <div className="h-1 w-full" style={{ backgroundColor: accentBg }} />

        {/* Controls live outside the clickable product link */}
        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="Minimize ad"
            className="h-7 w-7 flex items-center justify-center rounded-lg bg-canvas/85 border border-subtle text-primary hover:border-strong cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          {activeAd.dismissible && (
            <button
              type="button"
              onClick={() => onDismiss(activeAd.adId)}
              aria-label="Close ad"
              className="h-7 w-7 flex items-center justify-center rounded-lg bg-canvas/85 border border-subtle text-primary hover:border-strong cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <ClickableAdWrapper ad={activeAd}>
          {hasImage && (
            <div className="relative aspect-[16/9] max-h-[132px] sm:max-h-[156px] w-full bg-canvas overflow-hidden">
              <AdCreativeImage
                ad={activeAd}
                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
            </div>
          )}

          <div className="p-3 sm:p-3.5 space-y-1.5">
            <div className={hasImage ? 'min-w-0' : 'min-w-0 pr-14'}>
              {activeAd.sponsorLabel && (
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${tone.meta}`}
                  style={activeAd.themeTone === 'accent' ? { color: accentBg } : undefined}
                >
                  {activeAd.sponsorLabel}
                </p>
              )}
              <h3 className={`font-display text-sm font-bold leading-snug line-clamp-2 group-hover:underline ${tone.title}`}>
                {activeAd.title}
              </h3>
            </div>

            {activeAd.body && (
              <p className={`text-xs leading-relaxed line-clamp-2 ${tone.body}`}>
                {activeAd.body}
              </p>
            )}

            <div className="pt-1 flex items-center justify-between gap-2">
              <AdCtaPill ad={activeAd} compact />
            </div>
          </div>
        </ClickableAdWrapper>

        {ads.length > 1 && (
          <div className="px-3 pb-2.5 flex items-center justify-end gap-1 text-[11px] font-mono tabular-nums text-secondary">
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + ads.length) % ads.length)}
              aria-label="Previous floating ad"
              className="h-6 w-6 flex items-center justify-center rounded-md border border-subtle hover:border-strong cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span>
              {(index % ads.length) + 1}/{ads.length}
            </span>
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % ads.length)}
              aria-label="Next floating ad"
              className="h-6 w-6 flex items-center justify-center rounded-md border border-subtle hover:border-strong cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

const SIDE_GUTTER_CONTENT_WIDTH = 1280; // Matches Tailwind max-w-7xl
const SIDE_GUTTER_MIN_WIDTH = 120;
const SIDE_CARD_BASE_W = 158;
const SIDE_CARD_BASE_H = 163;
const SIDE_CARD_BASE_GAP = 15;
const SIDE_CARD_BASE_TOP = 193;

function readFullscreenState(): boolean {
  if (typeof document === 'undefined') return false;
  const docAny = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement || docAny.webkitFullscreenElement);
}

function SideFloatingAdsLayer({
  ads,
  onDismiss,
}: {
  ads: CustomAd[];
  onDismiss: (adId: string) => void;
}) {
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 0, h: 0 }
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => readFullscreenState());

  useEffect(() => {
    const updateViewport = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const updateFullscreen = () => {
      setIsFullscreen(readFullscreenState());
    };
    updateViewport();
    updateFullscreen();
    window.addEventListener('resize', updateViewport, { passive: true });
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange', updateFullscreen);
    return () => {
      window.removeEventListener('resize', updateViewport);
      document.removeEventListener('fullscreenchange', updateFullscreen);
      document.removeEventListener('webkitfullscreenchange', updateFullscreen);
    };
  }, []);

  const slotAdMap = useMemo(() => {
    const map: Partial<Record<CustomAdSideSlot, CustomAd>> = {};
    for (const ad of ads) {
      const pos = ad.floatingPosition;
      if (
        pos === 'left_1' ||
        pos === 'left_2' ||
        pos === 'left_3' ||
        pos === 'right_1' ||
        pos === 'right_2' ||
        pos === 'right_3'
      ) {
        if (!map[pos]) {
          map[pos] = ad;
        }
      }
    }
    return map;
  }, [ads]);

  if (ads.length === 0 || isFullscreen) return null;

  const gutterWidth = Math.max(0, (viewport.w - SIDE_GUTTER_CONTENT_WIDTH) / 2);
  if (gutterWidth < SIDE_GUTTER_MIN_WIDTH) return null;

  const topOffset =
    viewport.h < 720
      ? Math.max(120, Math.round(SIDE_CARD_BASE_TOP * (viewport.h / 720)))
      : SIDE_CARD_BASE_TOP;
  const availStackH = Math.max(180, viewport.h - topOffset - 16);
  const widthScale = Math.min(1, (gutterWidth - 12) / SIDE_CARD_BASE_W);
  const heightScale = Math.min(
    1,
    (availStackH - 2 * SIDE_CARD_BASE_GAP) / (3 * SIDE_CARD_BASE_H)
  );
  const scale = Math.max(0.5, Math.min(widthScale, heightScale));

  const cardW = Math.round(SIDE_CARD_BASE_W * scale);
  const cardH = Math.round(SIDE_CARD_BASE_H * scale);
  const gap = Math.round(SIDE_CARD_BASE_GAP * Math.max(0.75, scale));
  const sideOffset = Math.max(6, Math.round((gutterWidth - cardW) / 2));

  return (
    <>
      {SIDE_AD_SLOTS_LEFT.map((slot, idx) => {
        const ad = slotAdMap[slot];
        if (!ad) return null;
        return (
          <aside
            key={slot}
            data-side-ad-slot={slot}
            aria-label={`Sponsored Ad: ${ad.title}`}
            style={{
              top: `${topOffset + idx * (cardH + gap)}px`,
              left: `${sideOffset}px`,
              width: `${cardW}px`,
              height: `${cardH}px`,
            }}
            className="fixed z-20"
          >
            <SideFloatingAdCard ad={ad} onDismiss={onDismiss} />
          </aside>
        );
      })}

      {SIDE_AD_SLOTS_RIGHT.map((slot, idx) => {
        const ad = slotAdMap[slot];
        if (!ad) return null;
        return (
          <aside
            key={slot}
            data-side-ad-slot={slot}
            aria-label={`Sponsored Ad: ${ad.title}`}
            style={{
              top: `${topOffset + idx * (cardH + gap)}px`,
              right: `${sideOffset}px`,
              width: `${cardW}px`,
              height: `${cardH}px`,
            }}
            className="fixed z-20"
          >
            <SideFloatingAdCard ad={ad} onDismiss={onDismiss} />
          </aside>
        );
      })}
    </>
  );
}

export function FloatingAdOverlay() {
  const { eligibleAds, dismissAd } = useEligibleAds();

  const cornerAds = useMemo(
    () => eligibleAds.filter((ad) => ad.placement === 'floating_corner'),
    [eligibleAds]
  );

  const sideAds = useMemo(
    () => eligibleAds.filter((ad) => ad.placement === 'side_floating'),
    [eligibleAds]
  );

  const byCornerPosition = useMemo(() => {
    const groups: Record<'bottom_right' | 'bottom_left' | 'top_right', CustomAd[]> = {
      bottom_right: [],
      bottom_left: [],
      top_right: [],
    };
    cornerAds.forEach((ad) => {
      if (
        ad.floatingPosition === 'bottom_right' ||
        ad.floatingPosition === 'bottom_left' ||
        ad.floatingPosition === 'top_right'
      ) {
        groups[ad.floatingPosition].push(ad);
      }
    });
    return groups;
  }, [cornerAds]);

  if (cornerAds.length === 0 && sideAds.length === 0) return null;

  return (
    <>
      <SideFloatingAdsLayer ads={sideAds} onDismiss={dismissAd} />
      <FloatingCornerGroup
        position="bottom_right"
        ads={byCornerPosition.bottom_right}
        onDismiss={dismissAd}
      />
      <FloatingCornerGroup
        position="bottom_left"
        ads={byCornerPosition.bottom_left}
        onDismiss={dismissAd}
      />
      <FloatingCornerGroup
        position="top_right"
        ads={byCornerPosition.top_right}
        onDismiss={dismissAd}
      />
    </>
  );
}

export function AdPlacementSlot({
  placement,
  className = '',
}: {
  placement: 'top_banner' | 'home_inline' | 'watch_sidebar' | 'footer_banner';
  className?: string;
}) {
  const { eligibleAds, dismissAd } = useEligibleAds();

  const matching = useMemo(
    () => eligibleAds.filter((ad) => ad.placement === placement),
    [eligibleAds, placement]
  );

  if (matching.length === 0) return null;

  const visible = placement === 'top_banner' ? matching.slice(0, 1) : matching.slice(0, 2);

  return (
    <div className={className}>
      <div className="space-y-3">
        {visible.map((ad) => {
          const tone = getToneClasses(ad.themeTone);
          const accentBg = isValidHexColor(ad.accentColor) ? ad.accentColor : '#7C5CFF';
          const hasImage = Boolean(sanitizeAdImageUrl(ad.imageUrl));

          if (placement === 'top_banner') {
            return (
              <div
                key={ad.adId}
                role="region"
                aria-label={ad.sponsorLabel ? `${ad.sponsorLabel}: ${ad.title}` : ad.title}
                className={`w-full border-b ${tone.shell}`}
              >
                <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-2 flex items-center justify-between gap-2 sm:gap-3">
                  <ClickableAdWrapper
                    ad={ad}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {hasImage && (
                        <AdCreativeImage
                          ad={ad}
                          fallbackCompact
                          className="w-12 h-8 sm:w-16 sm:h-9 rounded-md object-cover shrink-0 bg-canvas border border-subtle"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {ad.sponsorLabel && (
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider shrink-0 ${tone.meta}`}
                              style={ad.themeTone === 'accent' ? { color: accentBg } : undefined}
                            >
                              {ad.sponsorLabel}
                            </span>
                          )}
                          <span className={`text-xs sm:text-sm font-bold truncate group-hover:underline ${tone.title}`}>
                            {ad.title}
                          </span>
                          {ad.body && (
                            <span className={`hidden md:inline text-xs truncate ${tone.body}`}>
                              — {ad.body}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <AdCtaPill ad={ad} compact />
                    </div>
                  </ClickableAdWrapper>

                  {ad.dismissible && (
                    <button
                      type="button"
                      onClick={() => dismissAd(ad.adId)}
                      aria-label={`Dismiss ${ad.title}`}
                      className="h-7 w-7 flex items-center justify-center rounded-lg bg-canvas/50 border border-subtle text-secondary hover:text-primary cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          }

          return (
            <section
              key={ad.adId}
              aria-label={ad.sponsorLabel ? `${ad.sponsorLabel}: ${ad.title}` : ad.title}
              className={`relative rounded-xl border overflow-hidden ${tone.shell}`}
            >
              <div className="h-1 w-full" style={{ backgroundColor: accentBg }} />
              {ad.dismissible && (
                <button
                  type="button"
                  onClick={() => dismissAd(ad.adId)}
                  aria-label={`Dismiss ${ad.title}`}
                  className="absolute top-3 right-3 z-10 h-8 w-8 flex items-center justify-center rounded-lg bg-canvas/70 border border-subtle text-secondary hover:text-primary cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <ClickableAdWrapper
                ad={ad}
                className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {hasImage && (
                    <AdCreativeImage
                      ad={ad}
                      fallbackCompact
                      className="w-24 h-16 sm:w-36 sm:h-20 rounded-lg object-cover shrink-0 bg-canvas border border-subtle"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    {ad.sponsorLabel && (
                      <p
                        className={`text-[10px] font-semibold uppercase tracking-wider ${tone.meta}`}
                        style={ad.themeTone === 'accent' ? { color: accentBg } : undefined}
                      >
                        {ad.sponsorLabel}
                      </p>
                    )}
                    <h3 className={`font-display text-sm sm:text-base font-bold leading-snug group-hover:underline ${tone.title}`}>
                      {ad.title}
                    </h3>
                    {ad.body && (
                      <p className={`text-xs sm:text-sm leading-relaxed line-clamp-2 ${tone.body}`}>
                        {ad.body}
                      </p>
                    )}
                  </div>
                </div>

                <div className={`flex items-center gap-2 shrink-0 self-start sm:self-center ${ad.dismissible ? 'sm:pr-9' : ''}`}>
                  <AdCtaPill ad={ad} />
                </div>
              </ClickableAdWrapper>
            </section>
          );
        })}
      </div>
    </div>
  );
}
