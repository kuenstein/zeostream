import type { ServerKey } from '../types/anime';
import { SERVER_ORDER } from './playback';
import {
  ADULT_SORT_OPTIONS,
  type AdultFilmCategory,
  type AdultSearchResponse,
  type AdultSortOrder,
  type AdultVideoItem,
} from '../types/adult';

const EPORNER_DIRECT_URL = 'https://www.eporner.com/api/v2/video/search/';
const ALLOWED_SORT_SET = new Set<string>(ADULT_SORT_OPTIONS.map((o) => o.value));

const ALLOWED_IMAGE_HOSTS = [
  'images.metahub.space',
  'live.metahub.space',
  'm.media-amazon.com',
  'image.tmdb.org',
  'eporner.com',
];

export function sanitizeEpornerHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    if (parsed.hostname !== 'eporner.com' && !parsed.hostname.endsWith('.eporner.com')) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeAdultImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    const ok = ALLOWED_IMAGE_HOSTS.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return ok ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function sanitizeAdultEmbedUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/embed/v/') && !/[\s"'<>]/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    if (
      parsed.hostname === 'eporner.com' ||
      parsed.hostname.endsWith('.eporner.com')
    ) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function isHentaiEntry(title: string, keywords: string, queryHint = ''): boolean {
  if (queryHint.toLowerCase().includes('hentai')) return true;
  return /\bhentai\b/i.test(title) || /\bhentai\b/i.test(keywords);
}

function normalizeVideoList(rawVideos: unknown, queryHint = ''): AdultVideoItem[] {
  if (!Array.isArray(rawVideos)) return [];
  const items: AdultVideoItem[] = [];

  for (const raw of rawVideos) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const title = typeof entry.title === 'string' ? entry.title.trim() : '';
    if (!id || !title) continue;

    const mediaKind = entry.mediaKind === 'film' ? 'film' : 'clip';
    const keywords = typeof entry.keywords === 'string' ? entry.keywords : '';
    const thumbObj =
      entry.default_thumb && typeof entry.default_thumb === 'object'
        ? (entry.default_thumb as Record<string, unknown>)
        : {};

    const viewsNum = Number(entry.views);
    const secNum = Number(entry.length_sec);

    if (mediaKind === 'film') {
      const tmdbIdRaw = Number(entry.tmdbId);
      const tmdbId =
        Number.isSafeInteger(tmdbIdRaw) && tmdbIdRaw > 0 ? tmdbIdRaw : undefined;
      const imdbId =
        typeof entry.imdbId === 'string' && /^tt\d{5,}$/.test(entry.imdbId.trim())
          ? entry.imdbId.trim()
          : undefined;
      const poster =
        sanitizeAdultImageUrl(entry.poster) || sanitizeAdultImageUrl(thumbObj.src);
      const backdrop = sanitizeAdultImageUrl(entry.backdrop) || poster;
      const embed = sanitizeAdultEmbedUrl(entry.embed);
      if (!embed && !tmdbId) continue;

      items.push({
        id,
        title,
        keywords,
        views: 0,
        rate: typeof entry.rate === 'string' ? entry.rate : String(entry.rate ?? '18+'),
        url: typeof entry.url === 'string' ? entry.url : '',
        added: typeof entry.added === 'string' ? entry.added : undefined,
        length_sec: Number.isFinite(secNum) && secNum >= 0 ? secNum : 5400,
        length_min:
          typeof entry.length_min === 'string' && entry.length_min.trim()
            ? entry.length_min.trim()
            : 'Feature Film',
        embed,
        default_thumb: {
          size: 'big',
          src: poster,
        },
        isHentai: false,
        mediaKind: 'film',
        tmdbId,
        imdbId,
        year: typeof entry.year === 'string' ? entry.year : undefined,
        genres: typeof entry.genres === 'string' ? entry.genres : undefined,
        synopsis: typeof entry.synopsis === 'string' ? entry.synopsis : undefined,
        cast: typeof entry.cast === 'string' ? entry.cast : undefined,
        studio: typeof entry.studio === 'string' ? entry.studio : undefined,
        badgeLabel:
          typeof entry.badgeLabel === 'string' && entry.badgeLabel.trim()
            ? entry.badgeLabel.trim()
            : '18+ FILM',
        poster,
        backdrop,
      });
      continue;
    }

    const embed =
      sanitizeEpornerHttpsUrl(entry.embed) ||
      `https://www.eporner.com/embed/${encodeURIComponent(id)}/`;
    const thumbSrc = sanitizeEpornerHttpsUrl(thumbObj.src);

    items.push({
      id,
      title,
      keywords,
      views: Number.isFinite(viewsNum) && viewsNum >= 0 ? viewsNum : 0,
      rate: typeof entry.rate === 'string' ? entry.rate : String(entry.rate ?? '0.00'),
      url: sanitizeEpornerHttpsUrl(entry.url),
      added: typeof entry.added === 'string' ? entry.added : undefined,
      length_sec: Number.isFinite(secNum) && secNum >= 0 ? secNum : 0,
      length_min:
        typeof entry.length_min === 'string' && entry.length_min.trim()
          ? entry.length_min.trim()
          : '0:00',
      embed,
      default_thumb: {
        size: typeof thumbObj.size === 'string' ? thumbObj.size : 'big',
        width: typeof thumbObj.width === 'number' ? thumbObj.width : undefined,
        height: typeof thumbObj.height === 'number' ? thumbObj.height : undefined,
        src: thumbSrc,
      },
      isHentai: Boolean(entry.isHentai) || isHentaiEntry(title, keywords, queryHint),
      mediaKind: 'clip',
      badgeLabel:
        typeof entry.badgeLabel === 'string' && entry.badgeLabel.trim()
          ? entry.badgeLabel.trim()
          : undefined,
    });
  }

  return items;
}

export async function fetchAdultFilms(params: {
  category?: AdultFilmCategory;
  query?: string;
  page?: number;
  perPage?: number;
  order?: AdultSortOrder;
  signal?: AbortSignal;
}): Promise<AdultSearchResponse> {
  const category = params.category || 'vivamax';
  const query = (params.query || '').trim();
  const page = Math.max(1, Math.floor(params.page || 1));
  const perPage = Math.min(24, Math.max(6, Math.floor(params.perPage || 18)));
  const order: AdultSortOrder =
    params.order && ALLOWED_SORT_SET.has(params.order) ? params.order : 'top-weekly';

  const searchParams = new URLSearchParams({
    category,
    per_page: String(perPage),
    page: String(page),
    order,
  });
  if (query) {
    searchParams.set('query', query);
  }

  const resp = await fetch(`/api/adult/films?${searchParams.toString()}`, {
    headers: { Accept: 'application/json' },
    signal: params.signal,
  });

  const data = (await resp.json().catch(() => null)) as AdultSearchResponse | null;
  if (!resp.ok || !data || !data.ok) {
    return {
      ok: false,
      count: 0,
      total_count: 0,
      total_pages: 0,
      page,
      per_page: perPage,
      videos: [],
      message: data?.message || `Unable to load 18+ films (HTTP ${resp.status}).`,
    };
  }

  return {
    ...data,
    videos: normalizeVideoList(data.videos, query),
  };
}

export async function fetchAdultVideos(params: {
  query?: string;
  page?: number;
  perPage?: number;
  order?: AdultSortOrder;
  signal?: AbortSignal;
}): Promise<AdultSearchResponse> {
  const query = (params.query || 'all').trim() || 'all';
  const page = Math.max(1, Math.floor(params.page || 1));
  const perPage = Math.min(30, Math.max(6, Math.floor(params.perPage || 24)));
  const order: AdultSortOrder =
    params.order && ALLOWED_SORT_SET.has(params.order) ? params.order : 'top-weekly';

  const searchParams = new URLSearchParams({
    query,
    per_page: String(perPage),
    page: String(page),
    thumbsize: 'big',
    order,
    gay: '0',
    lq: '1',
    format: 'json',
  });

  // 1. Primary path: server-side proxy (/api/adult/search) avoids browser CORS issues
  try {
    const proxyResp = await fetch(`/api/adult/search?${searchParams.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: params.signal,
    });

    if (proxyResp.ok) {
      const data = (await proxyResp.json()) as AdultSearchResponse;
      if (data && data.ok) {
        return {
          ...data,
          videos: normalizeVideoList(data.videos, query),
        };
      }
      if (proxyResp.status === 429) {
        return {
          ok: false,
          count: 0,
          total_count: 0,
          total_pages: 0,
          page,
          per_page: perPage,
          videos: [],
          message: data?.message || 'Rate limit reached. Please wait a moment and try again.',
        };
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
  }

  // 2. Clean fallback: direct browser fetch if backend proxy route is unavailable
  const fetchDirectBatch = async (batchQuery: string, batchPerPage: number) => {
    const directParams = new URLSearchParams({
      query: batchQuery,
      per_page: String(batchPerPage),
      page: String(page),
      thumbsize: 'big',
      order,
      gay: '0',
      lq: '1',
      format: 'json',
    });
    const resp = await fetch(`${EPORNER_DIRECT_URL}?${directParams.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: params.signal,
    });
    if (!resp.ok) {
      throw new Error(`Unable to load videos (HTTP ${resp.status}).`);
    }
    const json = (await resp.json()) as {
      total_count?: number;
      total_pages?: number;
      page?: number;
      per_page?: number;
      videos?: unknown;
    };
    return {
      total_count: Number(json.total_count) || 0,
      total_pages: Number(json.total_pages) || 0,
      videos: normalizeVideoList(json.videos, batchQuery),
    };
  };

  if (query.toLowerCase() === 'all') {
    const hentaiPerPage = Math.max(2, Math.round(perPage / 3));
    const generalPerPage = Math.max(4, perPage - hentaiPerPage);
    const [genRes, henRes] = await Promise.allSettled([
      fetchDirectBatch('all', generalPerPage),
      fetchDirectBatch('hentai', hentaiPerPage),
    ]);
    const gen = genRes.status === 'fulfilled' ? genRes.value : null;
    const hen = henRes.status === 'fulfilled' ? henRes.value : null;
    if (!gen && !hen) {
      if (genRes.status === 'rejected') throw genRes.reason;
      throw new Error('Unable to load videos.');
    }
    const genList = gen?.videos || [];
    const henList = hen?.videos || [];
    const seen = new Set<string>();
    const merged: AdultVideoItem[] = [];
    let gi = 0;
    let hi = 0;
    while (merged.length < perPage && (gi < genList.length || hi < henList.length)) {
      for (let i = 0; i < 2 && gi < genList.length && merged.length < perPage; i += 1) {
        const item = genList[gi++];
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
      if (hi < henList.length && merged.length < perPage) {
        const item = henList[hi++];
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
    return {
      ok: true,
      count: merged.length,
      total_count: (gen?.total_count || 0) + (hen?.total_count || 0) || merged.length,
      total_pages: Math.max(gen?.total_pages || 0, hen?.total_pages || 0) || (merged.length > 0 ? 1 : 0),
      page,
      per_page: perPage,
      videos: merged,
    };
  }

  const single = await fetchDirectBatch(query, perPage);
  return {
    ok: true,
    count: single.videos.length,
    total_count: single.total_count || single.videos.length,
    total_pages: single.total_pages || (single.videos.length > 0 ? 1 : 0),
    page,
    per_page: perPage,
    videos: single.videos,
  };
}

const FILM_SERVER_PRIORITY: ServerKey[] = ['vidrift'];

export function getAvailableAdultFilmServers(
  film: AdultVideoItem,
  enabledServers?: ServerKey[] | Record<ServerKey, boolean>
): ServerKey[] {
  const hasTmdb = Boolean(film.tmdbId && Number.isSafeInteger(film.tmdbId) && film.tmdbId > 0);
  if (!hasTmdb) return [];

  const candidateList = FILM_SERVER_PRIORITY.filter((s) => SERVER_ORDER.includes(s));
  if (!enabledServers) return candidateList;

  const filtered = Array.isArray(enabledServers)
    ? candidateList.filter((srv) => enabledServers.includes(srv))
    : candidateList.filter((srv) => enabledServers[srv] !== false);
  return filtered.length > 0 ? filtered : candidateList;
}

export async function prepareAdultFilmPlayback(params: {
  film: AdultVideoItem;
  server: ServerKey;
  brandName?: string;
  allowVidriftDownload?: boolean;
  signal?: AbortSignal;
}): Promise<string> {
  const { film, server, brandName = 'ZeoStream', allowVidriftDownload = false, signal } = params;
  const tmdbId =
    film.tmdbId && Number.isSafeInteger(film.tmdbId) && film.tmdbId > 0 ? film.tmdbId : null;
  if (!tmdbId || server !== 'vidrift') return '';

  const cleanBrand = String(brandName || 'ZeoStream').trim() || 'ZeoStream';
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch('/api/player/session', {
      method: 'POST',
      signal: controller.signal,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        kind: 'movie',
        id: tmdbId,
        title: film.title || 'Stream',
        brand: cleanBrand,
        brandColor: 'ffb020',
        brandLogo: '/assets/aistudio/zeostream_635152bf.png',
        sub: 'en',
        allowDownload: allowVidriftDownload,
        showTitle: true,
      }),
    });

    const data = (await res.json().catch(() => null)) as { ok?: boolean; embedUrl?: string } | null;
    if (!res.ok || !data?.ok || !data.embedUrl) {
      throw new Error('Not available yet.');
    }
    return sanitizeAdultEmbedUrl(data.embedUrl);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function buildAdultFilmEmbedUrl(
  film: AdultVideoItem,
  server: ServerKey
): string {
  if (server !== 'vidrift') return '';
  return sanitizeAdultEmbedUrl(film.embed);
}

export function formatAdultViews(views: number): string {
  if (!Number.isFinite(views) || views <= 0) return '0 views';
  if (views >= 1_000_000) {
    return `${(views / 1_000_000).toFixed(views >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M views`;
  }
  if (views >= 1_000) {
    return `${(views / 1_000).toFixed(views >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K views`;
  }
  return `${views.toLocaleString()} views`;
}

export function parseAdultKeywords(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (!clean || clean.length < 2 || clean.length > 42) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(clean);
    if (tags.length >= 16) break;
  }

  return tags;
}
