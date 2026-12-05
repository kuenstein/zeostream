import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { CatalogCategory, CatalogItem, DramaRegion } from '../types/anime';
import {
  computeAniListAiredCount,
  extractPlayableSeriesEpisodes,
  fetchAniListRaw,
  fetchSeriesMeta,
} from './playback';
import {
  extractDramaRef,
  fetchDramaDetail,
  filterPlayableDramas,
  isDramaUnplayable,
  searchDramas,
  verifyDramaPlayable,
} from './dramas';
import {
  extractSlugSearchHints,
  getCandidateSlugs,
  isRawTitleId,
  isValidSlugFormat,
  registerTitleSlug,
  resolveLocalSlug,
  setResolvedSlugMapping,
  slugifyTitleName,
} from '../utils/watchSlug';

export const BRAND_LOGO_URL = '/assets/aistudio/zeostream_635152bf.png';
export const BRAND_EMBLEM_URL = '/zeo-emblem.svg';
export const QR_PH_URL =
  'https://08b10fdfedb98123ebbc4a77e2d88a7e.cdn.bubble.io/f1791693166573x259190022820507300/Screenshot%202026-10-11%20003047.png';

export const SCREEN_GENRE_OPTIONS = [
  'Any genre',
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Sport',
  'Thriller',
  'War',
  'Western',
] as const;

export const ANIME_GENRE_OPTIONS = [
  'Any genre',
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Horror',
  'Isekai',
  'Kids',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Science Fiction',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller',
] as const;

export const GENRE_OPTIONS = SCREEN_GENRE_OPTIONS;

export function getGenresForCategory(category: '' | CatalogCategory): readonly string[] {
  if (category === 'Anime') return ANIME_GENRE_OPTIONS;
  return SCREEN_GENRE_OPTIONS;
}

export const YEAR_OPTIONS = [
  'Any year',
  ...Array.from({ length: new Date().getFullYear() - 1959 }, (_, i) =>
    String(new Date().getFullYear() - i)
  ),
];

export type SortOption = 'Recommended' | 'Newest first' | 'A–Z';

export const REGIONAL_DRAMA_OPTIONS: Array<{
  value: DramaRegion;
  label: string;
  shortLabel: string;
  adjectival: string;
}> = [
  { value: '', label: 'All Regions', shortLabel: 'All 2026', adjectival: '' },
  { value: 'kr', label: 'Korean Drama', shortLabel: 'Korean', adjectival: 'Korean' },
  { value: 'th', label: 'Thai Drama', shortLabel: 'Thai', adjectival: 'Thai' },
  { value: 'cn', label: 'Chinese Drama', shortLabel: 'Chinese', adjectival: 'Chinese' },
];

const KITSU_BASE = 'https://kitsu.io/api/edge';
const ANIMAP_BASE = 'https://animap.id/api';
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const KITSU_MAP_CACHE_PREFIX = 'as.kitsu-map.v1.';
const TRENDING_CACHE_KEY = 'as.trending.v4.anime';
const SCREEN_CACHE_PREFIX = 'as.screen.v3.';
const REGIONAL_CACHE_PREFIX = 'as.regional.v1.';
const HOME_CACHE_PREFIX = 'as.home.v4.';
const TITLE_CACHE_PREFIX = 'as.title-cache.v3.';

function cleanText(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/\|\|\|/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function upgradeImageUrl(value: unknown): string {
  const url = String(value || '').trim();
  if (!url) return '';
  if (url.startsWith('/api/dramas/')) return url;
  const normalized = url.startsWith('//') ? `https:${url}` : url;
  if (!/^https:\/\//i.test(normalized)) return '';

  // Upgrade Cinemeta Metahub thumbnails (small/medium -> large high-res)
  if (/^https:\/\/images\.metahub\.space\/poster\/(small|medium)\//i.test(normalized)) {
    return normalized.replace(/\/poster\/(small|medium)\//i, '/poster/large/');
  }
  if (/^https:\/\/images\.metahub\.space\/background\/(small|medium)\//i.test(normalized)) {
    return normalized.replace(/\/background\/(small|medium)\//i, '/background/large/');
  }

  // Upgrade AniList cover URLs (small/medium -> large, which is AniList's extraLarge asset)
  if (/^https:\/\/[^/]*anilist\.co\/file\/anilistcdn\/media\/anime\/cover\/(small|medium)\//i.test(normalized)) {
    return normalized.replace(/\/cover\/(small|medium)\//i, '/cover/large/');
  }

  return normalized;
}

export function safeImageUrl(value: unknown): string {
  return upgradeImageUrl(value);
}

export function makeTitleId(category: CatalogCategory, externalId: number): string {
  const prefix = category === 'Anime' ? 'anime' : category === 'Movies' ? 'movie' : 'series';
  return `${prefix}_${externalId}`;
}

export function parseTitleId(titleId: string): { category: CatalogCategory; externalId: number } | null {
  const match = String(titleId || '').match(/^(anime|movie|series)_(\d+)$/);
  if (!match) return null;
  const externalId = Number(match[2]);
  if (!Number.isSafeInteger(externalId) || externalId <= 0) return null;
  const category: CatalogCategory =
    match[1] === 'anime' ? 'Anime' : match[1] === 'movie' ? 'Movies' : 'TV Series';
  return { category, externalId };
}

export function buildVidriftBase(category: CatalogCategory, externalId: number): string {
  const pathKind = category === 'Anime' ? 'anilist' : category === 'Movies' ? 'movie' : 'tv';
  return `https://embed.vidrift.net/embed/${pathKind}/${externalId}`;
}

function readStorage<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  accept = 'application/json',
  signal?: AbortSignal,
  timeoutMs = 14000
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: accept },
      });
      if ((response.status === 429 || response.status >= 500) && attempt === 0) {
        const retrySec = Number(response.headers.get('Retry-After') || 1);
        await new Promise((r) => setTimeout(r, Math.min(4000, Math.max(700, retrySec * 1000))));
        continue;
      }
      if (!response.ok) throw new Error(`Catalog returned HTTP ${response.status}`);
      const data = (await response.json()) as T & { errors?: unknown };
      if (data && typeof data === 'object' && 'errors' in data && data.errors) {
        throw new Error('Provider rejected catalog request');
      }
      return data;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Catalog service unavailable');
}

function classifyKitsuStatus(statusRaw: string, startDate: string): 'released' | 'upcoming' {
  const status = String(statusRaw || '').toLowerCase();
  const ms = Date.parse(startDate || '');
  if (status === 'upcoming' || status === 'tba' || status === 'unreleased') return 'upcoming';
  if (Number.isFinite(ms) && ms > Date.now()) return 'upcoming';
  return 'released';
}

function formatDateLabel(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return 'Date TBA';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 'Date TBA';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

interface KitsuResource {
  id: string;
  type: string;
  attributes?: Record<string, any>;
  relationships?: Record<string, { data?: Array<{ type: string; id: string }> }>;
}

interface KitsuResponse {
  data?: KitsuResource[];
  included?: KitsuResource[];
  links?: { next?: string };
}

export async function resolveAnilistIdFromKitsu(kitsuId: number | string, signal?: AbortSignal): Promise<number | null> {
  const cacheKey = `${KITSU_MAP_CACHE_PREFIX}${kitsuId}`;
  const cached = readStorage<{ savedAt: number; anilistId: number | null }>(cacheKey);
  if (cached && Date.now() - cached.savedAt < 7 * 86400000) {
    return cached.anilistId;
  }
  try {
    const data = await fetchJsonWithTimeout<{ sources?: string[] }>(
      `${ANIMAP_BASE}/v1/map/kitsu/${encodeURIComponent(String(kitsuId))}`,
      'application/json',
      signal,
      10000
    );
    const ids = [
      ...new Set(
        (data.sources || [])
          .map((u) => String(u).match(/^https:\/\/anilist\.co\/anime\/(\d+)(?:\/|$)/))
          .filter((m): m is RegExpMatchArray => Boolean(m))
          .map((m) => Number(m[1]))
          .filter((n) => Number.isSafeInteger(n) && n > 0)
      ),
    ];
    const anilistId = ids.length === 1 ? ids[0] : ids[0] || null;
    writeStorage(cacheKey, { savedAt: Date.now(), anilistId });
    return anilistId;
  } catch {
    return null;
  }
}

function normalizeKitsuItems(
  data: KitsuResponse,
  options: { requireReleased?: boolean; filterYear?: string; filterUpcoming?: boolean } = {}
): CatalogItem[] {
  const included = new Map<string, KitsuResource>(
    (data.included || []).map((x) => [`${x.type}:${x.id}`, x])
  );
  const related = (item: KitsuResource, name: string) =>
    (item.relationships?.[name]?.data || [])
      .map((ref) => included.get(`${ref.type}:${ref.id}`))
      .filter((x): x is KitsuResource => Boolean(x));

  const items: CatalogItem[] = [];

  for (const item of data.data || []) {
    const a = item.attributes || {};
    if (item.type !== 'anime' || !/^\d+$/.test(String(item.id))) continue;
    if (a.nsfw || a.ageRating === 'R18' || String(a.subtype || '').toLowerCase() === 'music') continue;

    const date = String(a.startDate || '');
    const status = String(a.status || '').toLowerCase();
    const releaseStatus = classifyKitsuStatus(status, date);

    if (options.requireReleased && releaseStatus !== 'released') continue;
    if (options.filterUpcoming && releaseStatus !== 'upcoming') continue;
    if (options.filterYear && (date.slice(0, 4) !== options.filterYear || releaseStatus !== 'released')) continue;

    const epCount = Number(a.episodeCount);
    if (!options.filterUpcoming) {
      if (!date) continue;
      if (status !== 'current' && (!Number.isSafeInteger(epCount) || epCount <= 0)) continue;
      if (Number.isSafeInteger(epCount) && epCount === 0) continue;
    }

    const title = cleanText(a.titles?.en || a.canonicalTitle || a.titles?.en_jp);
    if (!title) continue;

    const mappedAnilist = [
      ...new Set(
        related(item, 'mappings')
          .filter((m) => m.attributes?.externalSite === 'anilist/anime')
          .map((m) => Number(m.attributes?.externalId))
          .filter((n) => Number.isSafeInteger(n) && n > 0)
      ),
    ];

    const kitsuId = Number(item.id);
    // Keep externalId = 0 until verified against AniList (never send raw Kitsu IDs to AniList-based players)
    const externalId = mappedAnilist.length === 1 ? mappedAnilist[0] : options.filterUpcoming ? kitsuId : 0;
    const poster = safeImageUrl(
      a.posterImage?.original || a.posterImage?.large || a.posterImage?.medium
    );
    if (!poster) continue;

    const backdrop =
      safeImageUrl(a.coverImage?.original || a.coverImage?.large) || poster;
    const year = date.slice(0, 4) || (releaseStatus === 'upcoming' ? 'TBA' : '');
    const subtype = String(a.subtype || 'ANIME').toUpperCase();
    const genres = cleanText(
      related(item, 'categories')
        .map((c) => c.attributes?.title || c.attributes?.slug)
        .filter(Boolean)
        .join(', ')
    );
    const ratingNum = Number(a.averageRating);
    const rating =
      Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 100
        ? `${(ratingNum / 10).toFixed(1)}/10`
        : 'Not yet rated';
    const releaseDateLabel = formatDateLabel(date);
    const label =
      releaseStatus === 'upcoming'
        ? `Upcoming · ${releaseDateLabel}`
        : `${subtype} · ${year || 'TBA'} · ${status === 'current' ? 'Airing' : 'Released'}`;

    items.push({
      titleId: makeTitleId('Anime', externalId || kitsuId),
      category: 'Anime',
      externalId,
      kitsuId,
      name: title.slice(0, 250),
      poster,
      backdrop,
      year,
      synopsis: cleanText(a.synopsis || a.description || 'No synopsis available yet.').slice(0, 4000),
      genres,
      embedBase: buildVidriftBase('Anime', externalId || kitsuId),
      rating,
      releaseStatus,
      releaseDate: date,
      releaseDateLabel,
      subtype,
      label,
      episodes: Number.isSafeInteger(epCount) && epCount > 0 ? epCount : undefined,
      trailerYoutubeId: cleanText(a.youtubeVideoId || '').slice(0, 32) || undefined,
    });
  }

  return items;
}

async function resolveAndVerifyPlayableAnime(
  items: CatalogItem[],
  options: { maxResolve?: number; verifyAnilist?: boolean; signal?: AbortSignal } = {}
): Promise<CatalogItem[]> {
  const maxResolve = options.maxResolve ?? 260;
  const verifyAnilist = options.verifyAnilist ?? true;
  const result = [...items];
  const needsMap = result
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.kitsuId && item.externalId <= 0)
    .slice(0, maxResolve);

  let mapCursor = 0;
  const mapWorker = async () => {
    while (mapCursor < needsMap.length) {
      if (options.signal?.aborted) return;
      const target = needsMap[mapCursor++];
      if (!target?.item.kitsuId) continue;
      const mapped = await resolveAnilistIdFromKitsu(target.item.kitsuId, options.signal);
      if (mapped && mapped > 0) {
        result[target.idx] = {
          ...target.item,
          externalId: mapped,
          titleId: makeTitleId('Anime', mapped),
          embedBase: buildVidriftBase('Anime', mapped),
        };
      }
    }
  };

  if (needsMap.length > 0) {
    await Promise.all(Array.from({ length: 8 }, () => mapWorker()));
  }

  // Drop any anime that could not be mapped to a confirmed AniList ID
  const mappedOnly = dedupeItems(
    result.filter((item) => item.externalId > 0 && item.releaseStatus !== 'upcoming')
  );

  if (!verifyAnilist || mappedOnly.length === 0) {
    return mappedOnly.filter((item) => (item.episodes || 0) > 0);
  }

  const verified: Array<CatalogItem | null> = new Array(mappedOnly.length).fill(null);
  let verifyCursor = 0;
  const verifyWorker = async () => {
    while (verifyCursor < mappedOnly.length) {
      if (options.signal?.aborted) return;
      const idx = verifyCursor++;
      const item = mappedOnly[idx];
      if (!item) continue;

      const raw = await fetchAniListRaw(item.externalId, options.signal);
      if (raw) {
        const check = computeAniListAiredCount(raw, item.episodes);
        if (!check.isPlayable || check.airedCount <= 0) {
          continue;
        }
        const yt =
          String(raw.trailer?.site || '').toLowerCase() === 'youtube' && raw.trailer?.id
            ? String(raw.trailer.id)
            : item.trailerYoutubeId;
        const nextPoster =
          safeImageUrl(raw.coverImage?.extraLarge || raw.coverImage?.large) || item.poster;
        if (!nextPoster) continue;
        verified[idx] = {
          ...item,
          name: cleanText(raw.title?.english || raw.title?.romaji || item.name) || item.name,
          poster: nextPoster,
          backdrop: safeImageUrl(raw.bannerImage) || item.backdrop || nextPoster,
          year: item.year || (raw.seasonYear ? String(raw.seasonYear) : ''),
          genres: Array.isArray(raw.genres) && raw.genres.length ? raw.genres.join(', ') : item.genres,
          episodes: check.airedCount,
          seasons: 1,
          releaseStatus: 'released',
          verifiedPlayable: true,
          trailerYoutubeId: yt,
        };
      } else {
        // Fallback when AniList raw temporarily fails: require already-released date & positive episode count
        const relMs = item.releaseDate ? Date.parse(item.releaseDate) : NaN;
        if (item.poster && Number.isFinite(relMs) && relMs <= Date.now() && (item.episodes || 0) > 0) {
          verified[idx] = { ...item, verifiedPlayable: true };
        }
      }
    }
  };

  await Promise.all(Array.from({ length: 10 }, () => verifyWorker()));
  return dedupeItems(verified.filter((x): x is CatalogItem => Boolean(x && x.poster)));
}

export function dedupeItems(items: CatalogItem[]): CatalogItem[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  return items.filter((item) => {
    const idKey = `${item.category}:${item.externalId}`;
    const cleanName = item.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || item.titleId;
    const nameKey = `${item.category}:${cleanName}:${item.year}`;
    if (!item.externalId || !item.name || seenIds.has(idKey) || seenNames.has(nameKey)) {
      return false;
    }
    seenIds.add(idKey);
    seenNames.add(nameKey);
    return true;
  });
}

// ---------------- CINEMETA MOVIES & TV SERIES ----------------

const UNRELEASED_MOVIE_STATUSES = new Set([
  'rumored',
  'planned',
  'in production',
  'post production',
  'canceled',
  'cancelled',
  'unreleased',
  'tba',
]);

function normalizeCinemetaMeta(
  meta: any,
  kind: 'movie' | 'series',
  fallbackGenre = '',
  options: { requireMovieReleaseDate?: boolean } = {}
): CatalogItem | null {
  if (!meta || !meta.id || !meta.name || meta.adult) return null;
  const externalId = Number(meta.moviedb_id || meta.tmdb_id || meta.tmdbId);
  if (!Number.isSafeInteger(externalId) || externalId <= 0) return null;

  const rawReleaseInfo = String(meta.releaseInfo || meta.year || '').trim();
  const yearMatch = rawReleaseInfo.match(/\d{4}/);
  let year = yearMatch ? yearMatch[0] : '';
  const currentYear = new Date().getFullYear();

  if (!year && meta.released) {
    const ms = Date.parse(String(meta.released));
    if (Number.isFinite(ms)) {
      year = String(new Date(ms).getUTCFullYear());
    }
  }
  if (year && Number(year) > currentYear) return null;

  const rawStatus = String(meta.status || '').trim().toLowerCase();
  if (rawStatus && UNRELEASED_MOVIE_STATUSES.has(rawStatus)) return null;

  if (kind === 'movie') {
    if (meta.released) {
      const ms = Date.parse(String(meta.released));
      if (!Number.isFinite(ms) || ms > Date.now()) return null;
    } else if (options.requireMovieReleaseDate !== false) {
      // Only require explicit release date for current-year or undated movies so older catalog entries aren't dropped
      if (!year || Number(year) >= currentYear) return null;
    }
  } else if (meta.released) {
    const ms = Date.parse(String(meta.released));
    if (Number.isFinite(ms) && ms > Date.now()) return null;
  }

  const category: CatalogCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  const poster = safeImageUrl(meta.poster);
  if (!poster) return null;
  const backdrop = safeImageUrl(meta.background) || poster;
  const rawGenres = meta.genres || meta.genre;
  const genreTokens = Array.isArray(rawGenres)
    ? rawGenres.map((g) => cleanText(g)).filter(Boolean)
    : cleanText(rawGenres || '')
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
  if (fallbackGenre) {
    const fbLow = fallbackGenre.toLowerCase();
    const hasMatch = genreTokens.some((g) => {
      const gl = g.toLowerCase();
      if (gl === fbLow) return true;
      if ((fbLow === 'science fiction' || fbLow === 'sci-fi') && (gl === 'science fiction' || gl === 'sci-fi')) {
        return true;
      }
      return false;
    });
    if (!hasMatch) genreTokens.push(fallbackGenre);
  }
  const genres = cleanText(genreTokens.join(', '));
  const imdbRating = Number(meta.imdbRating);
  const rating =
    Number.isFinite(imdbRating) && imdbRating > 0 && imdbRating <= 10
      ? `${imdbRating.toFixed(1)}/10`
      : 'Not yet rated';

  const trailers = [...(meta.trailers || []), ...(meta.trailerStreams || [])];
  let trailerYoutubeId: string | undefined;
  for (const t of trailers) {
    const candidate = extractYoutubeId(String(t?.ytId || t?.source || ''));
    if (candidate) {
      trailerYoutubeId = candidate;
      break;
    }
  }

  const imdbId = /^tt\d+$/.test(String(meta.id)) ? String(meta.id) : undefined;

  return {
    titleId: makeTitleId(category, externalId),
    category,
    externalId,
    imdbId,
    verifiedPlayable: kind === 'movie',
    name: cleanText(meta.name).slice(0, 250),
    poster,
    backdrop,
    year,
    yearSpan: kind === 'series' ? rawReleaseInfo : undefined,
    synopsis: cleanText(meta.description || 'No synopsis available yet.').slice(0, 4000),
    genres,
    embedBase: buildVidriftBase(category, externalId),
    rating,
    releaseStatus: 'released',
    trailerYoutubeId,
  };
}

async function verifyPlayableSeriesItems(
  items: CatalogItem[],
  options: { targetCount?: number; signal?: AbortSignal } = {}
): Promise<CatalogItem[]> {
  if (items.length === 0) return [];
  const targetCount = options.targetCount ?? items.length;
  const verified: Array<CatalogItem | null> = new Array(items.length).fill(null);
  let verifiedTotal = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < items.length) {
      if (options.signal?.aborted || verifiedTotal >= targetCount) return;
      const idx = cursor++;
      const item = items[idx];
      if (!item) continue;

      const imdb =
        item.imdbId || String(item.poster || '').match(/\/(tt\d+)\//)?.[1] || '';
      if (!imdb) continue;

      const meta = await fetchSeriesMeta(imdb, options.signal);
      if (!meta || !Array.isArray(meta.videos)) continue;
      const aired = extractPlayableSeriesEpisodes(meta.videos);
      if (aired.length === 0) continue;

      const seasonsCount = new Set(aired.map((v) => v.season)).size;
      verified[idx] = {
        ...item,
        imdbId: imdb,
        seasons: seasonsCount || 1,
        episodes: aired.length,
        verifiedPlayable: true,
      };
      verifiedTotal++;
    }
  };

  await Promise.all(Array.from({ length: 10 }, () => worker()));
  return dedupeItems(verified.filter((x): x is CatalogItem => Boolean(x)));
}

export async function fetchTrendingScreenPicks(
  kind: 'movie' | 'series'
): Promise<CatalogItem[]> {
  return fetchFeatured2026Screen(kind, 90);
}

export async function fetchFeatured2026Screen(
  kind: 'movie' | 'series',
  minCount = 90
): Promise<CatalogItem[]> {
  const cacheKey = `${SCREEN_CACHE_PREFIX}2026.${kind}.${minCount}`;
  const cached = readStorage<{ savedAt: number; items: CatalogItem[] }>(cacheKey);
  if (cached?.items && cached.items.length >= minCount && Date.now() - cached.savedAt < 6 * 3600000) {
    return cached.items;
  }

  let collected: CatalogItem[] = [];
  const yearSkips = kind === 'movie' ? [0, 49, 98, 147, 196, 245, 294, 343] : [0, 49, 98, 147, 196];
  const topSkips = [0, 50, 100, 150, 200, 250, 300];
  const candidateUrls = [
    ...yearSkips.map((s) =>
      `${CINEMETA_BASE}/catalog/${kind}/year/genre=2026${s ? `&skip=${s}` : ''}.json`
    ),
    ...topSkips.map((s) =>
      `${CINEMETA_BASE}/catalog/${kind}/top${s ? `/skip=${s}` : ''}.json`
    ),
  ];

  try {
    // Fetch catalog pages in parallel batches of 4
    for (let i = 0; i < candidateUrls.length; i += 4) {
      if (collected.length >= minCount) break;
      const chunk = candidateUrls.slice(i, i + 4);
      const responses = await Promise.allSettled(
        chunk.map((url) => fetchJsonWithTimeout<{ metas?: any[] }>(url, 'application/json'))
      );

      let rawCandidates: CatalogItem[] = [];
      for (const res of responses) {
        if (res.status !== 'fulfilled') continue;
        const batch = (res.value.metas || [])
          .map((m) => normalizeCinemetaMeta(m, kind, '', { requireMovieReleaseDate: true }))
          .filter((x): x is CatalogItem => Boolean(x && x.year === '2026'));
        rawCandidates = dedupeItems([...rawCandidates, ...batch]);
      }

      if (kind === 'series') {
        const remaining = Math.max(0, minCount - collected.length);
        const existingIds = new Set(collected.map((c) => c.externalId));
        const unseen = rawCandidates.filter((c) => !existingIds.has(c.externalId));
        const verifiedSeries = await verifyPlayableSeriesItems(unseen, {
          targetCount: remaining + 12,
        });
        collected = dedupeItems([...collected, ...verifiedSeries]);
      } else {
        collected = dedupeItems([...collected, ...rawCandidates]);
      }
    }

    if (collected.length) {
      writeStorage(cacheKey, { savedAt: Date.now(), items: collected });
    }
    return collected;
  } catch (error) {
    if (cached?.items?.length) return cached.items;
    throw error;
  }
}

function matchesYearRange(item: CatalogItem, targetYear: string): boolean {
  if (!targetYear || targetYear === 'Any year') return true;
  const targetNum = Number(targetYear);
  if (!Number.isSafeInteger(targetNum)) return item.year === targetYear;
  if (item.year === targetYear) return true;
  if (item.category === 'TV Series' && item.yearSpan) {
    const m = item.yearSpan.match(/^(\d{4})\s*[–-]\s*(\d{4})?$/);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : new Date().getFullYear();
      if (targetNum >= start && targetNum <= end) return true;
    }
  }
  return false;
}

function matchesGenreFilter(genresText: string, genre: string): boolean {
  if (!genre || genre === 'Any genre') return true;
  const target = genre.toLowerCase();
  const haystack = String(genresText || '').toLowerCase();
  if (target === 'science fiction' || target === 'sci-fi') {
    return haystack.includes('science fiction') || haystack.includes('sci-fi');
  }
  if (target === 'sport' || target === 'sports') {
    return haystack.includes('sport');
  }
  if (target === 'family' || target === 'kids') {
    return haystack.includes('family') || haystack.includes('kids');
  }
  return haystack.includes(target);
}

export async function browseRegionalScreen(
  kind: 'movie' | 'series',
  region: Exclude<DramaRegion, ''>,
  genre = 'Any genre',
  year = 'Any year',
  sort: SortOption = 'Recommended',
  page = 1,
  signal?: AbortSignal
): Promise<{ items: CatalogItem[]; hasMore: boolean }> {
  const cleanYear = year && year !== 'Any year' ? year : 'Any year';
  const cleanGenre = genre && genre !== 'Any genre' ? genre : 'Any genre';
  const cacheKey = `${REGIONAL_CACHE_PREFIX}${kind}:${region}:${cleanGenre}:${cleanYear}:${sort}:p${page}`;
  const cached = readStorage<{ savedAt: number; items: CatalogItem[]; hasMore: boolean }>(cacheKey);
  if (cached?.items?.length && Date.now() - cached.savedAt < 3 * 3600000) {
    return { items: cached.items, hasMore: cached.hasMore };
  }

  const qs = new URLSearchParams({
    kind,
    region,
    genre: cleanGenre,
    year: cleanYear,
    sort,
    page: String(page),
  });

  try {
    const data = await fetchJsonWithTimeout<{
      success?: boolean;
      items?: CatalogItem[];
      hasMore?: boolean;
    }>(`/api/regional/browse?${qs.toString()}`, 'application/json', signal, 18000);
    const items = dedupeItems(Array.isArray(data?.items) ? data.items : []);
    const hasMore = Boolean(data?.hasMore);
    if (items.length > 0) {
      writeStorage(cacheKey, { savedAt: Date.now(), items, hasMore });
    }
    return { items, hasMore };
  } catch (error) {
    if (cached?.items?.length) {
      return { items: cached.items, hasMore: cached.hasMore };
    }
    throw error;
  }
}

export async function searchRegionalScreen(
  kind: 'movie' | 'series',
  region: Exclude<DramaRegion, ''>,
  query: string,
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const q = cleanText(query);
  if (q.length < 2) return [];
  const qs = new URLSearchParams({ kind, region, q });
  const data = await fetchJsonWithTimeout<{
    success?: boolean;
    items?: CatalogItem[];
  }>(`/api/regional/search?${qs.toString()}`, 'application/json', signal, 14000);
  return dedupeItems(Array.isArray(data?.items) ? data.items : []);
}

export async function browseScreenByGenre(
  kind: 'movie' | 'series',
  genre: string,
  skip = 0,
  signal?: AbortSignal,
  year = 'Any year',
  sort: SortOption = 'Recommended',
  region: DramaRegion = '',
  page = 1
): Promise<{ items: CatalogItem[]; hasMore: boolean }> {
  if (region === 'kr' || region === 'th' || region === 'cn') {
    return browseRegionalScreen(kind, region, genre, year, sort, page, signal);
  }
  const cleanYear = year && year !== 'Any year' ? year : 'Any year';
  const cleanGenre = genre && genre !== 'Any genre' ? genre : 'Any genre';
  const cacheKey = `${SCREEN_CACHE_PREFIX}v4.${kind}:${cleanGenre}:${cleanYear}:${sort}:${skip}`;
  const cached = readStorage<{ savedAt: number; items: CatalogItem[]; hasMore: boolean }>(cacheKey);
  if (cached?.items?.length && Date.now() - cached.savedAt < 6 * 3600000) {
    return { items: cached.items, hasMore: cached.hasMore };
  }

  const buildTopUrl = (pageSkip: number) => {
    const extras: string[] = [];
    if (cleanGenre !== 'Any genre') {
      extras.push(`genre=${encodeURIComponent(cleanGenre === 'Science Fiction' ? 'Sci-Fi' : cleanGenre)}`);
    }
    if (pageSkip > 0) extras.push(`skip=${pageSkip}`);
    return `${CINEMETA_BASE}/catalog/${kind}/top${extras.length ? '/' + extras.join('&') : ''}.json`;
  };

  const buildYearUrl = (targetYear: string, pageSkip: number) =>
    `${CINEMETA_BASE}/catalog/${kind}/year/genre=${encodeURIComponent(targetYear)}${
      pageSkip > 0 ? `&skip=${pageSkip}` : ''
    }.json`;

  let candidateItems: CatalogItem[] = [];
  let hasMore = false;

  if (cleanYear !== 'Any year' && cleanGenre === 'Any genre') {
    const [p1Res, p2Res] = await Promise.allSettled([
      fetchJsonWithTimeout<{ metas?: any[] }>(buildYearUrl(cleanYear, skip), 'application/json', signal),
      fetchJsonWithTimeout<{ metas?: any[] }>(buildYearUrl(cleanYear, skip + 49), 'application/json', signal),
    ]);
    if (p1Res.status === 'rejected' && p2Res.status === 'rejected') {
      throw p1Res.reason;
    }
    const s1 = p1Res.status === 'fulfilled' ? p1Res.value.metas || [] : [];
    const s2 = p2Res.status === 'fulfilled' ? p2Res.value.metas || [] : [];
    candidateItems = dedupeItems(
      [...s1, ...s2]
        .map((m) => normalizeCinemetaMeta(m, kind, '', { requireMovieReleaseDate: true }))
        .filter((x): x is CatalogItem => Boolean(x && matchesYearRange(x, cleanYear)))
    );
    hasMore = s1.length >= 40 && s2.length >= 40;
  } else if (cleanYear !== 'Any year' && cleanGenre !== 'Any genre') {
    // Query BOTH year catalog (3 pages) and genre top catalog (2 pages) so intersecting them yields real matches
    const yearStepBase = Math.floor(skip / 100) * 147;
    const urls = [
      buildYearUrl(cleanYear, yearStepBase),
      buildYearUrl(cleanYear, yearStepBase + 49),
      buildYearUrl(cleanYear, yearStepBase + 98),
      buildTopUrl(skip),
      buildTopUrl(skip + 50),
    ];
    const settled = await Promise.allSettled(
      urls.map((u) => fetchJsonWithTimeout<{ metas?: any[] }>(u, 'application/json', signal))
    );
    if (settled.every((r) => r.status === 'rejected')) {
      throw (settled[0] as PromiseRejectedResult).reason;
    }
    const fromYear: CatalogItem[] = [];
    for (let i = 0; i < 3; i++) {
      const r = settled[i];
      if (r?.status === 'fulfilled') {
        for (const m of r.value.metas || []) {
          const norm = normalizeCinemetaMeta(m, kind, '', { requireMovieReleaseDate: true });
          if (norm && matchesYearRange(norm, cleanYear) && matchesGenreFilter(norm.genres, cleanGenre)) {
            fromYear.push(norm);
          }
        }
      }
    }
    const fromTop: CatalogItem[] = [];
    for (let i = 3; i < 5; i++) {
      const r = settled[i];
      if (r?.status === 'fulfilled') {
        for (const m of r.value.metas || []) {
          const norm = normalizeCinemetaMeta(m, kind, cleanGenre, { requireMovieReleaseDate: true });
          if (norm && matchesYearRange(norm, cleanYear)) {
            fromTop.push(norm);
          }
        }
      }
    }
    candidateItems = dedupeItems([...fromYear, ...fromTop]);
    const yearMore = settled.slice(0, 3).some((r) => r.status === 'fulfilled' && (r.value.metas?.length || 0) >= 45);
    const topMore = settled.slice(3, 5).some((r) => r.status === 'fulfilled' && (r.value.metas?.length || 0) >= 45);
    hasMore = yearMore || topMore;
  } else {
    const requests: Array<Promise<{ metas?: any[] }>> = [
      fetchJsonWithTimeout<{ metas?: any[] }>(buildTopUrl(skip), 'application/json', signal),
      fetchJsonWithTimeout<{ metas?: any[] }>(buildTopUrl(skip + 50), 'application/json', signal),
    ];
    // When sorting Newest first with Any year on page 1, also pull current & previous year releases
    const currentYear = String(new Date().getFullYear());
    const prevYear = String(new Date().getFullYear() - 1);
    if (sort === 'Newest first' && skip === 0) {
      requests.push(fetchJsonWithTimeout<{ metas?: any[] }>(buildYearUrl(currentYear, 0), 'application/json', signal));
      requests.push(fetchJsonWithTimeout<{ metas?: any[] }>(buildYearUrl(prevYear, 0), 'application/json', signal));
    }

    const settled = await Promise.allSettled(requests);
    const p1Res = settled[0];
    const p2Res = settled[1];
    if (p1Res.status === 'rejected' && p2Res.status === 'rejected') {
      throw p1Res.reason;
    }
    const s1 = p1Res.status === 'fulfilled' ? p1Res.value.metas || [] : [];
    const s2 = p2Res.status === 'fulfilled' ? p2Res.value.metas || [] : [];
    const recentMetas = settled
      .slice(2)
      .flatMap((r) => (r.status === 'fulfilled' ? r.value.metas || [] : []));

    const fb = cleanGenre === 'Any genre' ? '' : cleanGenre;
    const fromTop = [...s1, ...s2]
      .map((m) => normalizeCinemetaMeta(m, kind, fb, { requireMovieReleaseDate: true }))
      .filter((x): x is CatalogItem => Boolean(x));
    const fromRecent = recentMetas
      .map((m) => normalizeCinemetaMeta(m, kind, '', { requireMovieReleaseDate: true }))
      .filter((x): x is CatalogItem => Boolean(x && matchesGenreFilter(x.genres, cleanGenre)));

    candidateItems = dedupeItems([...fromTop, ...fromRecent]);
    hasMore = s1.length >= 45 && s2.length >= 45;
  }

  const items =
    kind === 'series'
      ? await verifyPlayableSeriesItems(candidateItems, { signal })
      : candidateItems;

  if (items.length) {
    writeStorage(cacheKey, { savedAt: Date.now(), items, hasMore });
  }
  return { items, hasMore };
}

async function searchCinemetaKind(
  kind: 'movie' | 'series',
  query: string,
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const url = `${CINEMETA_BASE}/catalog/${kind}/top/search=${encodeURIComponent(query)}.json`;
  const data = await fetchJsonWithTimeout<{ metas?: any[] }>(url, 'application/json', signal);
  const rawMetas = (data.metas || []).filter((m) => m && m.id && m.name && !m.adult).slice(0, 36);

  const resolved: CatalogItem[] = [];
  const needsMeta: any[] = [];

  for (const m of rawMetas) {
    const direct = normalizeCinemetaMeta(m, kind, '', { requireMovieReleaseDate: true });
    if (direct) resolved.push(direct);
    else if (/^tt\d+$/.test(String(m.id))) needsMeta.push(m);
  }

  // Cinemeta search entries often omit moviedb_id and released; hydrate via /meta/
  if (needsMeta.length > 0) {
    const hydrated = await Promise.allSettled(
      needsMeta.slice(0, 30).map((m) =>
        fetchJsonWithTimeout<{ meta?: any }>(
          `${CINEMETA_BASE}/meta/${kind}/${encodeURIComponent(String(m.id))}.json`,
          'application/json',
          signal,
          9000
        )
      )
    );
    for (const res of hydrated) {
      if (res.status === 'fulfilled' && res.value?.meta) {
        const item = normalizeCinemetaMeta(res.value.meta, kind, '', {
          requireMovieReleaseDate: true,
        });
        if (item) resolved.push(item);
      }
    }
  }

  const deduped = dedupeItems(resolved);
  if (kind === 'series') {
    return verifyPlayableSeriesItems(deduped, { signal });
  }
  return deduped;
}

// ---------------- ANIME CATALOG ----------------

interface AniListPageMedia {
  id?: number;
  type?: string;
  format?: string;
  status?: string;
  episodes?: number | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  title?: { english?: string | null; romaji?: string | null } | null;
  description?: string | null;
  genres?: string[] | null;
  averageScore?: number | null;
  coverImage?: { extraLarge?: string | null; large?: string | null } | null;
  bannerImage?: string | null;
  trailer?: { id?: string | null; site?: string | null } | null;
  nextAiringEpisode?: { episode?: number | null; airingAt?: number | null } | null;
}

function normalizeAniListMediaItem(m: AniListPageMedia, expectedYear?: number): CatalogItem | null {
  const id = Number(m?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const format = String(m?.format || '').toUpperCase();
  if (format === 'MUSIC') return null;

  const title = cleanText(m?.title?.english || m?.title?.romaji);
  if (!title) return null;

  const check = computeAniListAiredCount({ ...m, type: 'ANIME' }, m?.episodes ?? undefined);
  if (!check.isPlayable || check.airedCount <= 0) return null;

  const poster = safeImageUrl(m?.coverImage?.extraLarge || m?.coverImage?.large);
  if (!poster) return null;

  const backdrop = safeImageUrl(m?.bannerImage) || poster;
  const sd = m?.startDate;
  const sy = Number(sd?.year);
  const sm = Number(sd?.month);
  const sday = Number(sd?.day);
  const releaseDate =
    Number.isSafeInteger(sy) && sy > 0 && Number.isSafeInteger(sm) && sm > 0 && Number.isSafeInteger(sday) && sday > 0
      ? `${String(sy).padStart(4, '0')}-${String(sm).padStart(2, '0')}-${String(sday).padStart(2, '0')}`
      : '';
  const yearNum = Number(m?.seasonYear || sy || expectedYear || 0);
  const year = yearNum > 0 ? String(yearNum) : '';
  const status = String(m?.status || '').toUpperCase();
  const subtype = format || 'ANIME';
  const score = Number(m?.averageScore);
  const rating = Number.isFinite(score) && score > 0 && score <= 100 ? `${(score / 10).toFixed(1)}/10` : 'Not yet rated';
  const releaseDateLabel = formatDateLabel(releaseDate);
  const trailerYoutubeId =
    String(m?.trailer?.site || '').toLowerCase() === 'youtube' && m?.trailer?.id
      ? cleanText(m.trailer.id).slice(0, 32)
      : undefined;

  return {
    titleId: makeTitleId('Anime', id),
    category: 'Anime',
    externalId: id,
    name: title.slice(0, 250),
    poster,
    backdrop,
    year,
    synopsis: cleanText(m?.description || 'No synopsis available yet.').slice(0, 4000),
    genres: Array.isArray(m?.genres) ? m.genres.map((g) => cleanText(g)).filter(Boolean).join(', ') : '',
    embedBase: buildVidriftBase('Anime', id),
    rating,
    releaseStatus: 'released',
    releaseDate: releaseDate || undefined,
    releaseDateLabel,
    subtype,
    label: `${subtype} · ${year || 'TBA'} · ${status === 'RELEASING' ? 'Airing' : 'Released'}`,
    episodes: check.airedCount,
    seasons: 1,
    verifiedPlayable: true,
    trailerYoutubeId,
  };
}

async function fetchAniListFeaturedAnime(
  seasonYear: number,
  minCount: number,
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const mediaFields = `
    id
    type
    format
    status
    episodes
    seasonYear
    startDate { year month day }
    title { english romaji }
    description(asHtml: false)
    genres
    averageScore
    coverImage { extraLarge large }
    bannerImage
    trailer { id site }
    nextAiringEpisode { episode airingAt }
  `;

  const runBatch = async (pages: number[]) => {
    const query = `query ($seasonYear: Int) {
      ${pages
        .map(
          (p) => `p${p}: Page(page: ${p}, perPage: 50) {
            pageInfo { hasNextPage }
            media(
              type: ANIME
              seasonYear: $seasonYear
              status_in: [RELEASING, FINISHED]
              format_not_in: [MUSIC]
              sort: POPULARITY_DESC
              isAdult: false
            ) { ${mediaFields} }
          }`
        )
        .join('\n')}
    }`;

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(ANILIST_GRAPHQL_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables: { seasonYear } }),
      });
      if (!res.ok) throw new Error(`AniList returned HTTP ${res.status}`);
      const json = (await res.json()) as {
        data?: Record<string, { pageInfo?: { hasNextPage?: boolean }; media?: AniListPageMedia[] }>;
        errors?: unknown;
      };
      if (!json?.data) throw new Error('AniList response missing data');
      return json.data;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  let collected: CatalogItem[] = [];
  const batch1 = await runBatch([1, 2, 3]);
  let hasMore = false;
  for (const key of ['p1', 'p2', 'p3']) {
    const pageData = batch1[key];
    if (!pageData) continue;
    if (key === 'p3') hasMore = Boolean(pageData.pageInfo?.hasNextPage);
    for (const m of pageData.media || []) {
      const norm = normalizeAniListMediaItem(m, seasonYear);
      if (norm) collected.push(norm);
    }
  }
  collected = dedupeItems(collected);

  if (collected.length < minCount && hasMore) {
    const batch2 = await runBatch([4, 5]).catch(() => null);
    if (batch2) {
      for (const key of ['p4', 'p5']) {
        for (const m of batch2[key]?.media || []) {
          const norm = normalizeAniListMediaItem(m, seasonYear);
          if (norm) collected.push(norm);
        }
      }
      collected = dedupeItems(collected);
    }
  }

  return collected;
}

export async function fetchFeatured2026Anime(minCount = 90): Promise<CatalogItem[]> {
  const cacheKey = `${TRENDING_CACHE_KEY}.2026.${minCount}`;
  const cached = readStorage<{ savedAt: number; items: CatalogItem[] }>(cacheKey);
  if (cached?.items && cached.items.length >= minCount && Date.now() - cached.savedAt < 6 * 3600000) {
    return cached.items;
  }

  try {
    let verifiedPool: CatalogItem[] = [];
    try {
      verifiedPool = await fetchAniListFeaturedAnime(2026, minCount);
    } catch {
      verifiedPool = [];
    }

    if (verifiedPool.length < Math.min(minCount, 30)) {
      const batchSize = 4;
      let exhausted = false;

      for (let page = 0; page < 14 && verifiedPool.length < minCount && !exhausted; page += batchSize) {
        const offsets = Array.from({ length: Math.min(batchSize, 14 - page) }, (_, k) => (page + k) * 20);
        const responses = await Promise.allSettled(
          offsets.map((offset) => {
            const params = new URLSearchParams({
              'filter[year]': '2026',
              'page[limit]': '20',
              'page[offset]': String(offset),
              include: 'categories,mappings',
              sort: 'popularityRank',
            });
            return fetchJsonWithTimeout<KitsuResponse>(
              `${KITSU_BASE}/anime?${params.toString()}`,
              'application/vnd.api+json'
            );
          })
        );

        let batchRaw: CatalogItem[] = [];
        let anyHasNext = false;
        for (const res of responses) {
          if (res.status !== 'fulfilled') continue;
          const data = res.value;
          if (data.links?.next && (data.data?.length || 0) > 0) anyHasNext = true;
          batchRaw = batchRaw.concat(normalizeKitsuItems(data, { filterYear: '2026' }));
        }
        if (!anyHasNext) exhausted = true;

        const batchVerified = await resolveAndVerifyPlayableAnime(batchRaw, {
          maxResolve: batchRaw.length,
          verifyAnilist: true,
        });
        verifiedPool = dedupeItems([...verifiedPool, ...batchVerified]);
      }
    }

    if (verifiedPool.length) {
      writeStorage(cacheKey, { savedAt: Date.now(), items: verifiedPool });
    }
    return verifiedPool;
  } catch (error) {
    if (cached?.items?.length) return cached.items;
    throw error;
  }
}

export async function fetchTrendingAnime(): Promise<CatalogItem[]> {
  return fetchFeatured2026Anime(90);
}

export interface HomeCollectionResult {
  items: CatalogItem[];
  nextOffset: number;
  nextPhase: number;
  hasMore: boolean;
  stale: boolean;
}

export async function fetchHomeCollection(
  key: '2026' | '2025' | 'upcoming',
  offset = 0,
  phase = 0
): Promise<HomeCollectionResult> {
  const cacheKey = `${HOME_CACHE_PREFIX}${key}_${offset}_${phase}`;
  const ttl = key === 'upcoming' ? 3600000 : 6 * 3600000;
  const cached = readStorage<{ savedAt: number; result: HomeCollectionResult }>(cacheKey);
  if (cached?.result && Date.now() - cached.savedAt < ttl) {
    return cached.result;
  }

  const statuses = ['upcoming', 'tba', 'unreleased'];
  const params = new URLSearchParams({
    'page[limit]': '20',
    'page[offset]': String(offset),
    include: 'categories,mappings',
    sort: 'popularityRank',
  });

  if (key === 'upcoming') {
    params.set('filter[status]', statuses[Math.min(phase, statuses.length - 1)]);
  } else {
    params.set('filter[year]', key);
  }

  try {
    const data = await fetchJsonWithTimeout<KitsuResponse>(
      `${KITSU_BASE}/anime?${params.toString()}`,
      'application/vnd.api+json'
    );
    const items = normalizeKitsuItems(
      data,
      key === 'upcoming' ? { filterUpcoming: true } : { filterYear: key }
    );
    const resolved =
      key === 'upcoming'
        ? dedupeItems(items)
        : await resolveAndVerifyPlayableAnime(items, { maxResolve: 20, verifyAnilist: true });

    let nextOffset = offset;
    let nextPhase = phase;
    let hasMore = false;
    if (data.links?.next && (data.data?.length || 0) > 0) {
      nextOffset = offset + 20;
      hasMore = true;
    } else if (key === 'upcoming' && phase < statuses.length - 1) {
      nextPhase = phase + 1;
      nextOffset = 0;
      hasMore = true;
    }

    const result: HomeCollectionResult = {
      items: resolved,
      nextOffset,
      nextPhase,
      hasMore,
      stale: false,
    };
    if (resolved.length > 0) {
      writeStorage(cacheKey, { savedAt: Date.now(), result });
    }
    return result;
  } catch (error) {
    if (cached?.result) {
      return { ...cached.result, stale: true };
    }
    throw error;
  }
}

export async function searchAnimeCatalog(
  query: string,
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const q = cleanText(query);
  if (q.length < 2) return [];

  const paramsP1 = new URLSearchParams({
    'filter[text]': q,
    include: 'categories,mappings',
    'page[limit]': '20',
    'page[offset]': '0',
  });
  const paramsP2 = new URLSearchParams({
    'filter[text]': q,
    include: 'categories,mappings',
    'page[limit]': '20',
    'page[offset]': '20',
  });

  const [kitsuRes1, kitsuRes2, animapRes] = await Promise.allSettled([
    fetchJsonWithTimeout<KitsuResponse>(
      `${KITSU_BASE}/anime?${paramsP1.toString()}`,
      'application/vnd.api+json',
      signal
    ),
    fetchJsonWithTimeout<KitsuResponse>(
      `${KITSU_BASE}/anime?${paramsP2.toString()}`,
      'application/vnd.api+json',
      signal
    ),
    fetchJsonWithTimeout<any>(
      `${ANIMAP_BASE}/search?q=${encodeURIComponent(q)}`,
      'application/json',
      signal
    ),
  ]);

  let items: CatalogItem[] = [];
  if (kitsuRes1.status === 'fulfilled') {
    items.push(...normalizeKitsuItems(kitsuRes1.value, { requireReleased: true }));
  }
  if (kitsuRes2.status === 'fulfilled') {
    items.push(...normalizeKitsuItems(kitsuRes2.value, { requireReleased: true }));
  }

  if (animapRes.status === 'fulfilled') {
    const rawList = Array.isArray(animapRes.value?.results)
      ? animapRes.value.results
      : Array.isArray(animapRes.value)
        ? animapRes.value
        : [];
    const currentYear = new Date().getFullYear();
    for (const entry of rawList) {
      const anilistArr = Array.isArray(entry?.anilist_id) ? entry.anilist_id : [];
      const id = Number(anilistArr[0] || entry?.anilistId || entry?.id || entry?.externalId);
      const titleFromArray = Array.isArray(entry?.titles)
        ? entry.titles.find((t: unknown) => typeof t === 'string' && /[a-zA-Z]/.test(t)) || entry.titles[0]
        : '';
      const name = cleanText(
        entry?.title?.english || entry?.title?.romaji || titleFromArray || entry?.title || entry?.name
      );
      if (!Number.isSafeInteger(id) || id <= 0 || !name) continue;
      if (String(entry?.status || '').toUpperCase() === 'NOT_YET_RELEASED') continue;
      const yearStr = String(entry?.seasonYear || entry?.year || '').match(/\d{4}/)?.[0] || '';
      if (yearStr && Number(yearStr) > currentYear) continue;
      const poster = safeImageUrl(
        entry?.coverImage?.extraLarge || entry?.coverImage?.large || entry?.poster || entry?.image || ''
      );
      const backdrop = safeImageUrl(entry?.bannerImage || entry?.backdrop || '') || poster;
      items.push({
        titleId: makeTitleId('Anime', id),
        category: 'Anime',
        externalId: id,
        name,
        poster,
        backdrop,
        year: yearStr,
        synopsis: cleanText(entry?.description || entry?.synopsis || 'No synopsis available.'),
        genres: Array.isArray(entry?.genres) ? entry.genres.join(', ') : cleanText(entry?.genres || ''),
        embedBase: buildVidriftBase('Anime', id),
        releaseStatus: 'released',
      });
    }
  }

  return resolveAndVerifyPlayableAnime(items, {
    maxResolve: 40,
    verifyAnilist: true,
    signal,
  });
}

export async function searchAllCatalog(
  query: string,
  categoryFilter: '' | CatalogCategory = '',
  signal?: AbortSignal,
  allowedCategories?: CatalogCategory[],
  options: { dramaLang?: string; region?: DramaRegion } = {}
): Promise<CatalogItem[]> {
  const q = cleanText(query);
  if (q.length < 2) return [];

  const isAllowed = (cat: CatalogCategory) =>
    !allowedCategories || allowedCategories.includes(cat);

  const reg = options.region;
  const hasRegion = reg === 'kr' || reg === 'th' || reg === 'cn';

  const jobs: Array<Promise<CatalogItem[]>> = [];
  if ((!categoryFilter || categoryFilter === 'Movies') && isAllowed('Movies')) {
    jobs.push(
      hasRegion
        ? searchRegionalScreen('movie', reg, q, signal)
        : searchCinemetaKind('movie', q, signal)
    );
  }
  if ((!categoryFilter || categoryFilter === 'TV Series') && isAllowed('TV Series')) {
    jobs.push(
      hasRegion
        ? searchRegionalScreen('series', reg, q, signal)
        : searchCinemetaKind('series', q, signal)
    );
  }
  if ((!categoryFilter || categoryFilter === 'Anime') && isAllowed('Anime')) {
    jobs.push(searchAnimeCatalog(q, signal));
  }
  if ((!categoryFilter || categoryFilter === 'AI Dramas') && isAllowed('AI Dramas')) {
    jobs.push(searchDramas(q, options.dramaLang || 'en', signal).catch(() => []));
  }

  if (jobs.length === 0) return [];

  const results = await Promise.all(
    jobs.map((j) =>
      j.then(
        (value) => ({ status: 'fulfilled' as const, value }),
        () => ({ status: 'rejected' as const })
      )
    )
  );

  const buckets = results
    .filter((r): r is { status: 'fulfilled'; value: CatalogItem[] } => r.status === 'fulfilled')
    .map((r) => r.value);

  // Interleave results cleanly when searching all categories
  const merged: CatalogItem[] = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const b of buckets) {
      if (b[i]) merged.push(b[i]);
    }
  }
  return filterPlayableDramas(dedupeItems(merged));
}

function mapGenreToKitsuSlug(genre: string): string {
  const low = genre.trim().toLowerCase();
  if (low === 'science fiction' || low === 'sci-fi') return 'science-fiction';
  if (low === 'family') return 'kids';
  if (low === 'sport') return 'sports';
  return low.replace(/\s+/g, '-');
}

export async function browseAnimeByGenre(
  genre: string,
  offset = 0,
  signal?: AbortSignal,
  year = 'Any year',
  sort: SortOption = 'Recommended'
): Promise<{ items: CatalogItem[]; hasMore: boolean }> {
  const cleanGenre = genre && genre !== 'Any genre' ? genre : 'Any genre';
  const cleanYear = year && year !== 'Any year' ? year : 'Any year';

  const buildParams = (pageOffset: number, overrideYear?: string) => {
    const params = new URLSearchParams({
      'page[limit]': '20',
      'page[offset]': String(pageOffset),
      include: 'categories,mappings',
      sort: 'popularityRank',
    });
    if (cleanGenre !== 'Any genre') {
      params.set('filter[categories]', mapGenreToKitsuSlug(cleanGenre));
    }
    if (overrideYear) {
      params.set('filter[year]', overrideYear);
    } else if (cleanYear !== 'Any year') {
      params.set('filter[year]', cleanYear);
    }
    return params;
  };

  const requests: Array<Promise<KitsuResponse>> = [
    fetchJsonWithTimeout<KitsuResponse>(
      `${KITSU_BASE}/anime?${buildParams(offset).toString()}`,
      'application/vnd.api+json',
      signal
    ),
    fetchJsonWithTimeout<KitsuResponse>(
      `${KITSU_BASE}/anime?${buildParams(offset + 20).toString()}`,
      'application/vnd.api+json',
      signal
    ),
  ];

  const currentYear = new Date().getFullYear();
  if (sort === 'Newest first' && cleanYear === 'Any year' && offset === 0) {
    requests.push(
      fetchJsonWithTimeout<KitsuResponse>(
        `${KITSU_BASE}/anime?${buildParams(0, `${currentYear},${currentYear - 1}`).toString()}`,
        'application/vnd.api+json',
        signal
      )
    );
  }

  // Fetch Kitsu pages (and recent season years when sorting Newest first) in parallel
  const settled = await Promise.allSettled(requests);
  const p1Res = settled[0];
  const p2Res = settled[1];
  const recentRes = settled[2];

  if (p1Res.status === 'rejected' && p2Res.status === 'rejected') {
    throw p1Res.reason;
  }

  const normalizeOpts =
    cleanYear !== 'Any year' ? { filterYear: cleanYear } : { requireReleased: true };

  const rawItems: CatalogItem[] = [];
  let hasMore = false;
  if (p1Res.status === 'fulfilled') {
    rawItems.push(...normalizeKitsuItems(p1Res.value, normalizeOpts));
    if (p1Res.value.links?.next && (p1Res.value.data?.length || 0) > 0) hasMore = true;
  }
  if (p2Res.status === 'fulfilled') {
    rawItems.push(...normalizeKitsuItems(p2Res.value, normalizeOpts));
    hasMore = Boolean(p2Res.value.links?.next && (p2Res.value.data?.length || 0) > 0);
  } else {
    hasMore = false;
  }
  if (recentRes?.status === 'fulfilled') {
    rawItems.push(...normalizeKitsuItems(recentRes.value, normalizeOpts));
  }

  const verified = await resolveAndVerifyPlayableAnime(rawItems, {
    maxResolve: rawItems.length,
    verifyAnilist: true,
    signal,
  });

  // Preserve Kitsu category match on genres when AniList omits a sub-tag like Isekai
  const items =
    cleanGenre === 'Any genre'
      ? verified
      : verified.map((it) => {
          if (matchesGenreFilter(it.genres, cleanGenre)) return it;
          return {
            ...it,
            genres: it.genres ? `${it.genres}, ${cleanGenre}` : cleanGenre,
          };
        });

  return { items, hasMore };
}

export async function ensureTitlePrepared(item: CatalogItem): Promise<CatalogItem> {
  let prepared = { ...item };
  if (prepared.category === 'Anime' && prepared.kitsuId && (prepared.externalId === prepared.kitsuId || prepared.externalId <= 0)) {
    const anilistId = await resolveAnilistIdFromKitsu(prepared.kitsuId);
    if (anilistId && anilistId > 0) {
      prepared = {
        ...prepared,
        externalId: anilistId,
        titleId: makeTitleId('Anime', anilistId),
        embedBase: buildVidriftBase('Anime', anilistId),
      };
    }
  }
  if (prepared.category === 'Anime' && prepared.externalId > 0) {
    const raw = await fetchAniListRaw(prepared.externalId);
    if (raw && Number(raw?.id) === prepared.externalId) {
      const check = computeAniListAiredCount(raw, prepared.episodes);
      const yt =
        String(raw.trailer?.site || '').toLowerCase() === 'youtube' && raw.trailer?.id
          ? String(raw.trailer.id)
          : prepared.trailerYoutubeId;
      prepared = {
        ...prepared,
        name: cleanText(raw.title?.english || raw.title?.romaji || prepared.name),
        poster: safeImageUrl(raw.coverImage?.extraLarge || raw.coverImage?.large) || prepared.poster,
        backdrop: safeImageUrl(raw.bannerImage) || prepared.backdrop || prepared.poster,
        year: prepared.year || (raw.seasonYear ? String(raw.seasonYear) : ''),
        synopsis: cleanText(raw.description || prepared.synopsis).slice(0, 4000),
        genres: Array.isArray(raw.genres) && raw.genres.length ? raw.genres.join(', ') : prepared.genres,
        episodes: check.airedCount > 0 ? check.airedCount : 0,
        seasons: 1,
        releaseStatus: check.isPlayable ? 'released' : 'upcoming',
        verifiedPlayable: check.isPlayable,
        trailerYoutubeId: yt,
      };
    }
  }
  if (prepared.category === 'AI Dramas') {
    if (isDramaUnplayable(prepared.titleId)) {
      return { ...prepared, verifiedPlayable: false, episodes: 0 };
    }
    const ref = extractDramaRef(prepared);
    if (!ref) {
      return { ...prepared, verifiedPlayable: false, episodes: 0 };
    }
    if (!prepared.verifiedPlayable || !prepared.dramaChapters || prepared.dramaChapters.length === 0) {
      try {
        const verified = await verifyDramaPlayable(prepared);
        if (verified) {
          prepared = {
            ...prepared,
            ...verified,
            titleId: prepared.titleId || verified.titleId,
            externalId: prepared.externalId || verified.externalId,
            poster: verified.poster || prepared.poster,
            backdrop: verified.backdrop || prepared.backdrop,
          };
        } else if (isDramaUnplayable(prepared.titleId)) {
          prepared = {
            ...prepared,
            verifiedPlayable: false,
            episodes: 0,
          };
        } else if (!prepared.dramaChapters || prepared.dramaChapters.length === 0) {
          const detail = await fetchDramaDetail(ref.dramaId);
          if (detail) {
            prepared = {
              ...prepared,
              ...detail,
              titleId: prepared.titleId || detail.titleId,
              externalId: prepared.externalId || detail.externalId,
              poster: detail.poster || prepared.poster,
              backdrop: detail.backdrop || prepared.backdrop,
            };
          }
        }
      } catch {
        // Keep partial metadata if upstream temporarily fails
      }
    }
  }
  return prepared;
}

const syncedSlugSessionMap = new Map<string, string>();

export async function persistTitleSlugToFirestore(item: CatalogItem): Promise<string> {
  const localSlug = registerTitleSlug(item);
  if (item.category === 'AI Dramas') return localSlug;
  if (!auth.currentUser || !auth.currentUser.emailVerified) return localSlug;

  const alreadySynced = syncedSlugSessionMap.get(item.titleId);
  if (alreadySynced) return alreadySynced;

  const candidates = getCandidateSlugs(item).filter((c) => isValidSlugFormat(c));
  for (const cand of candidates) {
    try {
      const slugRef = doc(db, 'titleSlugs', cand);
      const snap = await getDoc(slugRef);
      if (snap.exists()) {
        const existingTitleId = String(snap.data()?.titleId || '');
        if (existingTitleId === item.titleId) {
          setResolvedSlugMapping(cand, item);
          syncedSlugSessionMap.set(item.titleId, cand);
          return cand;
        }
        continue;
      }
      await setDoc(slugRef, {
        slug: cand,
        titleId: item.titleId,
        category: item.category,
        externalId: item.externalId,
        name: item.name.slice(0, 250),
        ...(item.year ? { year: item.year.slice(0, 16) } : {}),
        updatedAt: serverTimestamp(),
      });
      setResolvedSlugMapping(cand, item);
      syncedSlugSessionMap.set(item.titleId, cand);
      return cand;
    } catch {
      // Non-fatal if rule/network blocks speculative write; try next or fall back locally
    }
  }
  return localSlug;
}

export async function persistTitleToFirestore(item: CatalogItem): Promise<void> {
  if (item.category === 'AI Dramas') return;
  if (!auth.currentUser || !auth.currentUser.emailVerified) return;
  try {
    await setDoc(
      doc(db, 'titles', item.titleId),
      {
        titleId: item.titleId,
        category: item.category,
        externalId: item.externalId,
        name: item.name.slice(0, 250),
        poster: (item.poster || '').slice(0, 1000),
        backdrop: (item.backdrop || '').slice(0, 1000),
        year: (item.year || '').slice(0, 16),
        synopsis: (item.synopsis || '').slice(0, 5000),
        genres: (item.genres || '').slice(0, 400),
        embedBase: (item.embedBase || buildVidriftBase(item.category, item.externalId)).slice(0, 500),
        seasons: item.seasons || 1,
        episodes: item.episodes || 0,
        trailerYoutubeId: (item.trailerYoutubeId || '').slice(0, 32),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    void persistTitleSlugToFirestore(item);
  } catch (error) {
    console.warn('Could not persist title metadata:', error);
  }
}

export async function loadTitleById(titleId: string): Promise<CatalogItem | null> {
  // For AI Dramas, strictly fetch only from Anichin — never read Firestore or legacy caches
  if (titleId.startsWith('zs_')) {
    const dramaRef = extractDramaRef({ titleId });
    if (!dramaRef) return null;
    try {
      const detail = await fetchDramaDetail(dramaRef.dramaId);
      if (detail) {
        writeStorage(`${TITLE_CACHE_PREFIX}${titleId}`, detail);
        return detail;
      }
    } catch {
      // Fall through cleanly
    }
    return null;
  }

  const local = readStorage<CatalogItem>(`${TITLE_CACHE_PREFIX}${titleId}`);
  try {
    const snap = await getDoc(doc(db, 'titles', titleId));
    if (snap.exists()) {
      const d = snap.data();
      const poster = safeImageUrl(d.poster || '');
      const backdrop = safeImageUrl(d.backdrop || '') || poster;
      const loaded: CatalogItem = {
        titleId: d.titleId,
        category: d.category,
        externalId: Number(d.externalId),
        name: d.name,
        poster,
        backdrop,
        year: d.year || '',
        synopsis: d.synopsis || '',
        genres: d.genres || '',
        embedBase: d.embedBase || buildVidriftBase(d.category, Number(d.externalId)),
        seasons: d.seasons,
        episodes: d.episodes,
        trailerYoutubeId: d.trailerYoutubeId || undefined,
        releaseStatus: 'released',
      };
      writeStorage(`${TITLE_CACHE_PREFIX}${titleId}`, loaded);
      return loaded;
    }
  } catch (error) {
    if (!local) {
      try {
        handleFirestoreError(error, OperationType.GET, `titles/${titleId}`);
      } catch {
        // Fallback below
      }
    }
  }

  if (local) return local;

  const parsed = parseTitleId(titleId);
  if (!parsed) return null;

  if (parsed.category === 'Anime') {
    try {
      const raw = await fetchJsonWithTimeout<any>(
        `${ANIMAP_BASE}/anilist/${parsed.externalId}/raw`,
        'application/json'
      );
      if (Number(raw?.id) === parsed.externalId) {
        const item: CatalogItem = {
          titleId,
          category: 'Anime',
          externalId: parsed.externalId,
          name: cleanText(raw.title?.english || raw.title?.romaji || `Anime #${parsed.externalId}`),
          poster: safeImageUrl(raw.coverImage?.extraLarge || raw.coverImage?.large || ''),
          backdrop: safeImageUrl(raw.bannerImage || raw.coverImage?.extraLarge || ''),
          year: raw.seasonYear ? String(raw.seasonYear) : '',
          synopsis: cleanText(raw.description || 'No synopsis available yet.'),
          genres: Array.isArray(raw.genres) ? raw.genres.join(', ') : '',
          embedBase: buildVidriftBase('Anime', parsed.externalId),
          seasons: 1,
          episodes: Number(raw.episodes) || undefined,
          trailerYoutubeId:
            String(raw.trailer?.site || '').toLowerCase() === 'youtube' ? String(raw.trailer?.id || '') : undefined,
          releaseStatus: 'released',
        };
        writeStorage(`${TITLE_CACHE_PREFIX}${titleId}`, item);
        return item;
      }
    } catch {
      // Fall through
    }
  } else {
    // Check trending Cinemeta cache and regional API for movie or series direct URL load
    const kind = parsed.category === 'Movies' ? 'movie' : 'series';
    try {
      const trending = await fetchTrendingScreenPicks(kind);
      const match = trending.find((t) => t.externalId === parsed.externalId);
      if (match) {
        writeStorage(`${TITLE_CACHE_PREFIX}${titleId}`, match);
        return match;
      }
    } catch {
      // Fall through
    }
    try {
      const regRes = await fetchJsonWithTimeout<{ success?: boolean; item?: CatalogItem | null }>(
        `/api/regional/title?kind=${kind}&tmdbId=${encodeURIComponent(String(parsed.externalId))}`,
        'application/json'
      );
      if (regRes?.item) {
        writeStorage(`${TITLE_CACHE_PREFIX}${titleId}`, regRes.item);
        return regRes.item;
      }
    } catch {
      // Fall through
    }
  }

  return null;
}

export function cacheTitleLocally(item: CatalogItem): void {
  writeStorage(`${TITLE_CACHE_PREFIX}${item.titleId}`, item);
  registerTitleSlug(item);
}

function pickBestCandidateForSlug(
  candidates: CatalogItem[],
  hints: ReturnType<typeof extractSlugSearchHints>
): CatalogItem | null {
  if (candidates.length === 0) return null;

  // 1. Exact full slug match (including titles whose name naturally ends in a year like Blade Runner 2099)
  const exactFull = candidates.find(
    (c) =>
      slugifyTitleName(c.name) === hints.targetSlug &&
      (!hints.categoryHint || c.category === hints.categoryHint)
  );
  if (exactFull) return exactFull;

  // 2. Exact base slug match with optional year / category disambiguation
  const exactBase = candidates.find(
    (c) =>
      slugifyTitleName(c.name) === hints.baseSlug &&
      (!hints.yearHint || String(c.year || '').startsWith(hints.yearHint)) &&
      (!hints.categoryHint || c.category === hints.categoryHint)
  );
  if (exactBase) return exactBase;

  // 3. Fallback: exact base slug ignoring year if search omitted release year
  const exactNameOnly = candidates.find(
    (c) => slugifyTitleName(c.name) === hints.baseSlug
  );
  if (exactNameOnly) return exactNameOnly;

  return null;
}

export async function loadTitleBySlugOrId(
  routeParam: string,
  options?: { titleIdHint?: string }
): Promise<{ item: CatalogItem; canonicalSlug: string } | null> {
  const raw = String(routeParam || '').trim();
  if (!raw) return null;

  // 1. Legacy raw titleId (/watch/movie_1280115, /watch/series_171802, /watch/anime_21, /watch/zs_...)
  if (isRawTitleId(raw)) {
    const item = await loadTitleById(raw);
    if (!item) return null;
    const canonicalSlug = registerTitleSlug(item);
    return { item, canonicalSlug };
  }

  const normalizedSlug = raw.toLowerCase();

  // 2. Explicit titleId hint passed via React Router location state from internal links
  if (options?.titleIdHint) {
    const item = await loadTitleById(options.titleIdHint);
    if (item) {
      const canonicalSlug = isValidSlugFormat(normalizedSlug)
        ? normalizedSlug
        : registerTitleSlug(item);
      setResolvedSlugMapping(canonicalSlug, item);
      return { item, canonicalSlug };
    }
  }

  // 3. Instant local slug registry
  const localMatch = resolveLocalSlug(normalizedSlug);
  if (localMatch?.titleId) {
    const item = await loadTitleById(localMatch.titleId);
    if (item) {
      return { item, canonicalSlug: localMatch.slug };
    }
  }

  // 4. Shared Firestore slug lookup (Movies, TV Series, Anime)
  if (isValidSlugFormat(normalizedSlug)) {
    try {
      const snap = await getDoc(doc(db, 'titleSlugs', normalizedSlug));
      if (snap.exists()) {
        const targetId = String(snap.data()?.titleId || '').trim();
        if (targetId) {
          const item = await loadTitleById(targetId);
          if (item) {
            setResolvedSlugMapping(normalizedSlug, item);
            return { item, canonicalSlug: normalizedSlug };
          }
        }
      }
    } catch {
      // Fall through to live search fallback
    }
  }

  // 5. Live multi-catalog search fallback (supports incognito links & live Anichin AI Dramas)
  const hints = extractSlugSearchHints(normalizedSlug);
  const queryAttempts: string[] = [];
  if (hints.words.length >= 2) queryAttempts.push(hints.words);
  if (hints.baseWords.length >= 2 && hints.baseWords !== hints.words) {
    queryAttempts.push(hints.baseWords);
  }

  for (const q of queryAttempts) {
    try {
      const results = await searchAllCatalog(q, hints.categoryHint);
      const matched = pickBestCandidateForSlug(results, hints);
      if (matched) {
        const prepared = await ensureTitlePrepared(matched);
        const canonicalSlug = isValidSlugFormat(normalizedSlug)
          ? normalizedSlug
          : registerTitleSlug(prepared);
        setResolvedSlugMapping(canonicalSlug, prepared);
        cacheTitleLocally(prepared);
        if (prepared.category !== 'AI Dramas') {
          void persistTitleToFirestore(prepared);
        }
        return { item: prepared, canonicalSlug };
      }
    } catch {
      // Try next query variant
    }
  }

  return null;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractYoutubeId(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (YOUTUBE_ID_RE.test(val)) return val;
  try {
    const url = new URL(val);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    let candidate = '';
    if (url.hostname === 'youtu.be') {
      candidate = url.pathname.split('/')[1] || '';
    } else if (
      ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(
        url.hostname
      )
    ) {
      if (url.pathname === '/watch') candidate = url.searchParams.get('v') || '';
      else if (/^\/(embed|shorts)\//.test(url.pathname)) candidate = url.pathname.split('/')[2] || '';
    }
    return YOUTUBE_ID_RE.test(candidate) ? candidate : '';
  } catch {
    return '';
  }
}

export async function lookupTrailerYoutubeId(
  item: CatalogItem,
  signal?: AbortSignal
): Promise<{ youtubeId: string; message: string }> {
  if (item.trailerYoutubeId) {
    const valid = extractYoutubeId(item.trailerYoutubeId);
    if (valid) {
      return { youtubeId: valid, message: 'Trailer preview from YouTube. Press Play to watch.' };
    }
  }

  try {
    if (item.category === 'Anime') {
      const media = await fetchJsonWithTimeout<any>(
        `${ANIMAP_BASE}/anilist/${item.externalId}/raw`,
        'application/json',
        signal,
        15000
      );
      if (
        Number(media?.id) === item.externalId &&
        String(media?.trailer?.site || '').toLowerCase() === 'youtube'
      ) {
        const yt = extractYoutubeId(String(media.trailer?.id || ''));
        if (yt) {
          return { youtubeId: yt, message: 'Trailer preview from YouTube. Press Play to watch.' };
        }
      }
      return {
        youtubeId: '',
        message: 'No matched trailer is available for this title. You can still start watching.',
      };
    }

    const kind = item.category === 'Movies' ? 'movie' : 'series';
    const imdbFromPoster = String(item.poster || '').match(/\/(tt\d+)\//)?.[1];
    let imdb = imdbFromPoster || '';

    if (!imdb) {
      const search = await fetchJsonWithTimeout<{ metas?: any[] }>(
        `${CINEMETA_BASE}/catalog/${kind}/top/search=${encodeURIComponent(item.name)}.json`,
        'application/json',
        signal,
        15000
      );
      const norm = (s: string) =>
        String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const candidate =
        (search.metas || []).find(
          (m) => /^tt\d+$/.test(String(m?.id || '')) && Number(m?.moviedb_id) === item.externalId
        ) ||
        (search.metas || []).find(
          (m) =>
            /^tt\d+$/.test(String(m?.id || '')) &&
            norm(m?.name) === norm(item.name) &&
            (!item.year || String(m?.releaseInfo || m?.year || '').startsWith(item.year))
        );
      imdb = candidate?.id ? String(candidate.id) : '';
    }

    if (imdb) {
      const details = await fetchJsonWithTimeout<{ meta?: any }>(
        `${CINEMETA_BASE}/meta/${kind}/${encodeURIComponent(imdb)}.json`,
        'application/json',
        signal,
        15000
      );
      const trailers = [
        ...(details.meta?.trailers || []),
        ...(details.meta?.trailerStreams || []),
      ];
      for (const t of trailers) {
        if (t?.type && !/^(trailer|teaser)$/i.test(String(t.type))) continue;
        const yt = extractYoutubeId(String(t?.ytId || t?.source || ''));
        if (yt) {
          return { youtubeId: yt, message: 'Trailer preview from YouTube. Press Play to watch.' };
        }
      }
    }
    return {
      youtubeId: '',
      message: 'No matched trailer is available for this title. You can still start watching.',
    };
  } catch {
    return {
      youtubeId: '',
      message: 'Unable to look up a trailer right now. Retry the lookup or start watching.',
    };
  }
}

export function filterAndSortItems(
  items: CatalogItem[],
  filters: { genre: string; year: string; sort: SortOption }
): CatalogItem[] {
  const filtered = items.filter((item) => {
    if (filters.genre && filters.genre !== 'Any genre') {
      if (!matchesGenreFilter(item.genres, filters.genre)) return false;
    }
    if (filters.year && filters.year !== 'Any year') {
      if (!matchesYearRange(item, filters.year)) return false;
    }
    return true;
  });

  if (filters.sort === 'Newest first') {
    return [...filtered].sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
  }
  if (filters.sort === 'A–Z') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }
  return filtered;
}
