import { CatalogCategory, CatalogItem } from '../types/anime';
import { registerTitleSlug } from './watchSlug';

export const PRIMARY_SITE_ORIGIN = 'https://zeoz.me';
export const DEFAULT_BRAND_NAME = 'ZeoStream';
export const DEFAULT_SEO_TITLE = 'ZeoStream — Stream Movies, TV, Anime & AI Dramas';
export const DEFAULT_SEO_DESCRIPTION =
  'Watch movies, TV series, anime & AI dramas on ZeoStream. Enjoy multi-server streaming, episode tracking, custom watchlists & live community discussions.';

export function decodeBasicHtmlEntities(value: string): string {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncateSeoText(text: string, maxLength: number): string {
  const clean = decodeBasicHtmlEntities(text);
  if (clean.length <= maxLength) return clean;
  const sliced = clean.slice(0, Math.max(10, maxLength - 1));
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > maxLength * 0.55 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[.,;:\-\s]+$/, '')}…`;
}

export function resolveSiteOrigin(): string {
  if (typeof window === 'undefined') return PRIMARY_SITE_ORIGIN;
  const host = window.location.hostname.toLowerCase();
  if (host === 'zeoz.me' || host === 'www.zeoz.me') {
    return `${window.location.protocol}//${window.location.host}`;
  }
  return PRIMARY_SITE_ORIGIN;
}

export function getCategoryRoutePrefix(category: CatalogCategory): string {
  if (category === 'Anime') return 'anime';
  if (category === 'Movies') return 'movies';
  if (category === 'TV Series') return 'series';
  return 'dramas';
}

export function buildIndexableTitlePath(item: CatalogItem): string {
  const slug = registerTitleSlug(item) || item.titleId;
  return `/${getCategoryRoutePrefix(item.category)}/${encodeURIComponent(slug)}`;
}

function setMetaTag(selector: string, content: string): void {
  if (typeof document === 'undefined' || !content) return;
  const el = document.querySelector(selector) as HTMLMetaElement | null;
  if (el && el.getAttribute('content') !== content) {
    el.setAttribute('content', content);
  }
}

function setCanonicalHref(href: string): void {
  if (typeof document === 'undefined' || !href) return;
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}

function setRouteJsonLd(schema: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('zeo-route-schema');
  if (!schema) {
    existing?.remove();
    return;
  }
  const el = existing || document.createElement('script');
  el.id = 'zeo-route-schema';
  el.setAttribute('type', 'application/ld+json');
  el.textContent = JSON.stringify(schema);
  if (!existing) {
    document.head.appendChild(el);
  }
}

export interface RouteSeoOptions {
  title: string;
  description: string;
  canonicalPath?: string;
  ogType?: 'website' | 'video.movie' | 'video.tv_show' | 'article';
  imageUrl?: string;
  siteName?: string;
  jsonLd?: Record<string, unknown> | null;
  robots?: string;
}

export function applyRouteSeoMeta(options: RouteSeoOptions): void {
  if (typeof document === 'undefined') return;
  const origin = resolveSiteOrigin();
  const cleanTitle = decodeBasicHtmlEntities(options.title);
  const cleanDescription = truncateSeoText(options.description || DEFAULT_SEO_DESCRIPTION, 160);
  const canonicalPath = options.canonicalPath
    ? options.canonicalPath.startsWith('/')
      ? options.canonicalPath
      : `/${options.canonicalPath}`
    : window.location.pathname || '/';
  const canonicalUrl = `${origin}${canonicalPath}`;
  const ogImage =
    options.imageUrl && /^https?:\/\//i.test(options.imageUrl)
      ? options.imageUrl
      : `${origin}/pwa-512x512.png`;
  const siteName = decodeBasicHtmlEntities(options.siteName || DEFAULT_BRAND_NAME);

  if (document.title !== cleanTitle) {
    document.title = cleanTitle;
  }

  setCanonicalHref(canonicalUrl);
  setMetaTag('meta[name="description"]', cleanDescription);
  setMetaTag('meta[name="robots"]', options.robots || 'index, follow');
  setMetaTag('meta[property="og:type"]', options.ogType || 'website');
  setMetaTag('meta[property="og:title"]', cleanTitle);
  setMetaTag('meta[property="og:description"]', cleanDescription);
  setMetaTag('meta[property="og:url"]', canonicalUrl);
  setMetaTag('meta[property="og:image"]', ogImage);
  setMetaTag('meta[property="og:site_name"]', siteName);
  setMetaTag('meta[name="twitter:title"]', cleanTitle);
  setMetaTag('meta[name="twitter:description"]', cleanDescription);
  setMetaTag('meta[name="twitter:image"]', ogImage);
  setRouteJsonLd(options.jsonLd ?? null);
}

export function applyTitleWatchSeoMeta(
  item: CatalogItem,
  opts?: { season?: number; episode?: number; brandName?: string }
): void {
  const brand = decodeBasicHtmlEntities(opts?.brandName || DEFAULT_BRAND_NAME);
  const yearTag = item.year ? ` (${item.year})` : '';
  const candidateTitle = `${item.name}${yearTag} — ${brand}`;
  const title =
    candidateTitle.length <= 60
      ? candidateTitle
      : `${truncateSeoText(item.name, Math.max(20, 56 - brand.length))} — ${brand}`;

  const rawSynopsis = decodeBasicHtmlEntities(item.synopsis || '');
  const fallbackDesc = `Stream ${item.name}${yearTag} (${item.category}) on ${brand}. Multi-server HD playback, episode tracking & community discussions.`;
  const description = truncateSeoText(rawSynopsis.length >= 45 ? rawSynopsis : fallbackDesc, 158);

  const canonicalPath = buildIndexableTitlePath(item);
  const origin = resolveSiteOrigin();
  const fullUrl = `${origin}${canonicalPath}`;
  const isMovie = item.category === 'Movies';
  const genres = String(item.genres || '')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': isMovie ? 'Movie' : 'TVSeries',
    name: item.name,
    url: fullUrl,
    description,
    ...(item.poster && /^https?:\/\//i.test(item.poster) ? { image: item.poster } : {}),
    ...(item.year ? { datePublished: item.year } : {}),
    ...(genres.length > 0 ? { genre: genres } : {}),
    ...(!isMovie && item.episodes ? { numberOfEpisodes: item.episodes } : {}),
    provider: {
      '@type': 'Organization',
      name: brand,
      url: `${origin}/`,
    },
  };

  applyRouteSeoMeta({
    title,
    description,
    canonicalPath,
    ogType: isMovie ? 'video.movie' : 'video.tv_show',
    imageUrl: item.backdrop || item.poster,
    siteName: brand,
    jsonLd: schema,
  });
}

export function applyHomeSeoMeta(brandName?: string, customTagline?: string): void {
  const name = decodeBasicHtmlEntities(brandName || DEFAULT_BRAND_NAME);
  const isDefaultBrand = name.toLowerCase() === DEFAULT_BRAND_NAME.toLowerCase();
  const title = isDefaultBrand
    ? DEFAULT_SEO_TITLE
    : truncateSeoText(`${name} — ${customTagline || 'Stream Movies, TV, Anime & AI Dramas'}`, 60);
  const description = isDefaultBrand
    ? DEFAULT_SEO_DESCRIPTION
    : truncateSeoText(
        customTagline
          ? `${name}: ${customTagline} Stream movies, TV series, anime & AI dramas with episode tracking and watchlists.`
          : DEFAULT_SEO_DESCRIPTION,
        158
      );

  applyRouteSeoMeta({
    title,
    description,
    canonicalPath: '/',
    ogType: 'website',
    siteName: name,
    jsonLd: null,
  });
}
