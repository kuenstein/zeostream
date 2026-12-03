import { CatalogItem, EpisodeInventoryItem, ServerKey } from '../types/anime';
import { extractDramaRef, fetchDramaDetail } from './dramas';

export const SERVER_LABELS: Record<ServerKey, string> = {
  vidrift: 'VidRift',
};

export const SERVER_ORDER: ServerKey[] = ['vidrift'];
export const FALLBACK_ORDER: ServerKey[] = ['vidrift'];

const APPROVED_ORIGINS = new Set([
  'https://embed.vidrift.net',
]);

function normalizeName(value: string): string {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function positiveInt(value: unknown, max = 2147483647): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : null;
}

function makeUrl(origin: string, path: string, query: Record<string, string | number | boolean> = {}): string {
  const url = new URL(path, origin);
  for (const [key, val] of Object.entries(query)) {
    url.searchParams.set(key, String(val));
  }
  if (!APPROVED_ORIGINS.has(url.origin) || url.username || url.password) {
    throw new Error('Unapproved playback origin.');
  }
  return url.href;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Metadata service returned HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function isServerEligible(item: CatalogItem, _server: ServerKey, season: number): boolean {
  if (item.category !== 'Anime') return true;
  return season === 1;
}

export function generateAttemptToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');
}

const ANILIST_RAW_CACHE_PREFIX = 'as.anilist-raw.v1.';

export async function fetchAniListRaw(
  anilistId: number,
  signal?: AbortSignal
): Promise<any | null> {
  if (!positiveInt(anilistId)) return null;
  const cacheKey = `${ANILIST_RAW_CACHE_PREFIX}${anilistId}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached?.raw && Number(cached.savedAt) > 0) {
      const ttl =
        cached.raw.status === 'FINISHED' ? 6 * 3600000 : 45 * 60000;
      if (Date.now() - Number(cached.savedAt) < ttl) {
        return cached.raw;
      }
    }
  } catch {
    // Ignore cache read failure
  }

  try {
    const raw = await getJson<any>(
      `https://animap.id/api/anilist/${anilistId}/raw`,
      signal
    );
    if (Number(raw?.id) !== anilistId || (raw?.type && raw.type !== 'ANIME')) {
      return null;
    }
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), raw }));
    } catch {
      // Ignore cache write error
    }
    return raw;
  } catch {
    return null;
  }
}

export function computeAniListAiredCount(
  raw: any,
  fallbackEpisodeCount?: number
): { airedCount: number; isPlayable: boolean } {
  if (!raw || (raw.type && raw.type !== 'ANIME')) {
    return { airedCount: 0, isPlayable: false };
  }
  const status = String(raw.status || '').toUpperCase();
  if (status === 'NOT_YET_RELEASED') {
    return { airedCount: 0, isPlayable: false };
  }

  const sd = raw.startDate;
  if (sd && Number.isSafeInteger(Number(sd.year)) && Number(sd.year) > 0) {
    const y = Number(sd.year);
    const m = Number.isSafeInteger(Number(sd.month)) && Number(sd.month) > 0 ? Number(sd.month) - 1 : 0;
    const d = Number.isSafeInteger(Number(sd.day)) && Number(sd.day) > 0 ? Number(sd.day) : 1;
    // Only reject as future when month is known (or full year is strictly ahead)
    if (y > new Date().getUTCFullYear() || (sd.month && Date.UTC(y, m, d) > Date.now())) {
      return { airedCount: 0, isPlayable: false };
    }
  }

  if (raw.nextAiringEpisode && Number.isFinite(Number(raw.nextAiringEpisode.episode))) {
    const nextEp = Math.floor(Number(raw.nextAiringEpisode.episode));
    const airedCount = Math.max(0, nextEp - 1);
    return { airedCount, isPlayable: airedCount > 0 };
  }

  const explicitEpisodes =
    positiveInt(raw.episodes, 2500) || positiveInt(fallbackEpisodeCount, 2500) || 0;

  if (status === 'CANCELLED' && explicitEpisodes <= 0) {
    return { airedCount: 0, isPlayable: false };
  }

  if (status === 'FINISHED' || status === 'RELEASING' || status === 'HIATUS' || status === 'CANCELLED') {
    return {
      airedCount: explicitEpisodes,
      isPlayable: explicitEpisodes > 0,
    };
  }

  return { airedCount: explicitEpisodes, isPlayable: explicitEpisodes > 0 };
}

function cleanEpisodeText(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/([A-Za-z0-9])`([A-Za-z])/g, "$1'$2")
    .replace(/`/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHttpsUrl(value: unknown): string | undefined {
  const raw = String(value || '').trim();
  if (!raw) return undefined;
  const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
  try {
    const u = new URL(normalized);
    if (u.protocol === 'https:') return u.href;
    if (
      u.protocol === 'http:' &&
      /(?:thetvdb\.com|tmdb\.org|metahub\.space|ytimg\.com|kitsu\.io|anilist\.co)$/i.test(
        u.hostname
      )
    ) {
      u.protocol = 'https:';
      return u.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function isGenericEpisodeTitle(title: unknown, epNum: number): boolean {
  const t = cleanEpisodeText(title);
  if (!t) return true;
  if (t.toLowerCase() === `episode ${epNum}`) return true;
  return /^(?:episode|ep\.?)\s*#?\s*\d+$/i.test(t);
}

function pickBetterTitle(epNum: number, ...candidates: Array<unknown>): string {
  for (const candidate of candidates) {
    const clean = cleanEpisodeText(candidate);
    if (clean && !isGenericEpisodeTitle(clean, epNum)) {
      return clean;
    }
  }
  for (const candidate of candidates) {
    const clean = cleanEpisodeText(candidate);
    if (clean) return clean;
  }
  return `Episode ${epNum}`;
}

export function extractPlayableSeriesEpisodes(videos: any[]): EpisodeInventoryItem[] {
  if (!Array.isArray(videos) || videos.length === 0) return [];
  const hasAnyDatedVideo = videos.some((v) =>
    Number.isFinite(Date.parse(String(v?.released || v?.firstAired || '')))
  );
  const now = Date.now();
  const unique = new Map<string, EpisodeInventoryItem>();

  for (const video of videos) {
    if (!video || video.available === false || video.pending === true) continue;
    const season = positiveInt(video.season, 999);
    const episode = positiveInt(video.episode, 10000);
    if (!season || !episode) continue;

    const airdateRaw = String(video.released || video.firstAired || '');
    const released = Date.parse(airdateRaw);
    if (Number.isFinite(released)) {
      if (released > now) continue;
    } else if (hasAnyDatedVideo) {
      // Series tracks air dates and this entry has no release date (TBA / unaired episode)
      continue;
    }

    const airdate = /^\d{4}-\d{2}-\d{2}/.test(airdateRaw) ? airdateRaw.slice(0, 10) : undefined;
    const description = cleanEpisodeText(video.overview || video.description) || undefined;
    const thumbnail = sanitizeHttpsUrl(video.thumbnail);
    unique.set(`${season}:${episode}`, {
      season,
      episode,
      name: pickBetterTitle(episode, video.title, video.name),
      ...(description ? { description } : {}),
      airdate,
      ...(thumbnail ? { thumbnail } : {}),
    });
  }

  return [...unique.values()].sort(
    (a, b) => a.season - b.season || a.episode - b.episode
  );
}

const ANIZIP_CACHE_PREFIX = 'as.anizip.v1.';
const JIKAN_EPS_CACHE_PREFIX = 'as.jikan-eps.v1.';

interface EpisodeMetaPatch {
  name?: string;
  description?: string;
  thumbnail?: string;
  airdate?: string;
  durationLabel?: string;
}

async function fetchAniZipEpisodes(
  anilistId: number,
  isFinished: boolean,
  signal?: AbortSignal
): Promise<Map<number, EpisodeMetaPatch>> {
  const map = new Map<number, EpisodeMetaPatch>();
  if (!positiveInt(anilistId)) return map;

  const cacheKey = `${ANIZIP_CACHE_PREFIX}${anilistId}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as {
      savedAt?: number;
      items?: Array<[number, EpisodeMetaPatch]>;
    } | null;
    const ttl = isFinished ? 6 * 3600000 : 45 * 60000;
    if (cached?.items && Number(cached.savedAt) > Date.now() - ttl) {
      for (const [k, v] of cached.items) {
        map.set(k, v);
      }
      return map;
    }
  } catch {
    // Ignore cache read error
  }

  try {
    const res = await getJson<{ episodes?: Record<string, any> }>(
      `https://api.ani.zip/mappings?anilist_id=${encodeURIComponent(String(anilistId))}`,
      signal
    );
    const episodesObj = res?.episodes;
    if (!episodesObj || typeof episodesObj !== 'object') return map;

    for (const [key, ep] of Object.entries(episodesObj)) {
      if (!ep || typeof ep !== 'object') continue;
      // Skip specials (seasonNumber === 0 or non-numeric keys like 'S1')
      if (Number(ep.seasonNumber) === 0 || !/^\d+$/.test(key)) continue;
      const epNum = positiveInt(key, 5000) || positiveInt(ep.episodeNumber ?? ep.episode, 5000);
      if (!epNum) continue;

      const titleObj = ep.title && typeof ep.title === 'object' ? ep.title : null;
      const rawName = titleObj
        ? titleObj.en || titleObj['x-jat'] || titleObj.romaji || titleObj.ja
        : ep.title;
      const name = cleanEpisodeText(rawName) || undefined;
      const description = cleanEpisodeText(ep.overview || ep.summary) || undefined;
      const thumbnail = sanitizeHttpsUrl(ep.image);
      const airdateRaw = String(ep.airDate || ep.airdate || '').trim();
      const airdate = /^\d{4}-\d{2}-\d{2}/.test(airdateRaw) ? airdateRaw.slice(0, 10) : undefined;
      const mins = positiveInt(ep.runtime ?? ep.length, 600);
      const durationLabel = mins ? `${mins}m` : undefined;

      map.set(epNum, {
        ...(name ? { name } : {}),
        ...(description ? { description } : {}),
        ...(thumbnail ? { thumbnail } : {}),
        ...(airdate ? { airdate } : {}),
        ...(durationLabel ? { durationLabel } : {}),
      });
    }

    if (map.size > 0) {
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ savedAt: Date.now(), items: [...map.entries()] })
        );
      } catch {
        // Ignore cache write error
      }
    }
  } catch {
    // AniZip optional enrichment failure is non-fatal
  }

  return map;
}

function extractAniListStreamingMap(raw: any): Map<number, EpisodeMetaPatch> {
  const map = new Map<number, EpisodeMetaPatch>();
  if (!raw || !Array.isArray(raw.streamingEpisodes)) return map;

  for (const item of raw.streamingEpisodes) {
    if (!item || typeof item !== 'object') continue;
    const rawTitle = String(item.title || '').trim();
    const m = rawTitle.match(/^(?:Episode\s*)?(\d{1,4})(?:\s*[-–:.]\s*(.+))?$/i);
    if (!m) continue;
    const epNum = positiveInt(m[1], 5000);
    if (!epNum) continue;
    const epTitle = cleanEpisodeText(m[2] || '') || undefined;
    const thumbnail = sanitizeHttpsUrl(item.thumbnail);
    if (epTitle || thumbnail) {
      map.set(epNum, {
        ...(epTitle ? { name: epTitle } : {}),
        ...(thumbnail ? { thumbnail } : {}),
      });
    }
  }

  return map;
}

async function fetchJikanEpisodes(
  malId: number,
  signal?: AbortSignal
): Promise<Map<number, EpisodeMetaPatch>> {
  const map = new Map<number, EpisodeMetaPatch>();
  if (!positiveInt(malId)) return map;

  const cacheKey = `${JIKAN_EPS_CACHE_PREFIX}${malId}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as {
      savedAt?: number;
      items?: Array<[number, EpisodeMetaPatch]>;
    } | null;
    if (cached?.items && Number(cached.savedAt) > Date.now() - 6 * 3600000) {
      for (const [k, v] of cached.items) {
        map.set(k, v);
      }
      return map;
    }
  } catch {
    // Ignore cache read error
  }

  try {
    const res = await getJson<{ data?: any[] }>(
      `https://api.jikan.moe/v4/anime/${encodeURIComponent(String(malId))}/episodes?page=1`,
      signal
    );
    for (const ep of res?.data || []) {
      const epNum = positiveInt(ep?.mal_id, 5000);
      if (!epNum) continue;
      const name = cleanEpisodeText(ep?.title || ep?.title_romanji) || undefined;
      const airdateRaw = String(ep?.aired || '').trim();
      const airdate = /^\d{4}-\d{2}-\d{2}/.test(airdateRaw) ? airdateRaw.slice(0, 10) : undefined;
      if (name || airdate) {
        map.set(epNum, {
          ...(name ? { name } : {}),
          ...(airdate ? { airdate } : {}),
        });
      }
    }
    if (map.size > 0) {
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ savedAt: Date.now(), items: [...map.entries()] })
        );
      } catch {
        // Ignore cache write error
      }
    }
  } catch {
    // Optional enrichment fallback
  }

  return map;
}

export async function fetchSeriesMeta(
  imdb: string,
  signal?: AbortSignal
): Promise<any | null> {
  if (!/^tt\d+$/.test(String(imdb || ''))) return null;
  const cacheKey = `as.meta.series.${imdb}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached?.meta && Number(cached.savedAt) > Date.now() - 6 * 3600000) {
      return cached.meta;
    }
  } catch {
    // Ignore cache read failure
  }

  try {
    const data = await getJson<{ meta?: any }>(
      `https://v3-cinemeta.strem.io/meta/series/${encodeURIComponent(imdb)}.json`,
      signal
    );
    if (data?.meta) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), meta: data.meta }));
      } catch {
        // Ignore cache write error
      }
      return data.meta;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchAnimeMalId(anilistId: number, signal?: AbortSignal): Promise<number> {
  const data = await fetchAniListRaw(anilistId, signal);
  const malId = positiveInt(data?.idMal);
  if (!data || Number(data?.id) !== anilistId || (data.type && data.type !== 'ANIME') || !malId) {
    throw new Error('Not available yet.');
  }
  return malId;
}

export async function resolveSeriesImdbId(item: CatalogItem, signal?: AbortSignal): Promise<string> {
  if (item.imdbId && /^tt\d+$/.test(item.imdbId)) return item.imdbId;
  const fromPoster = String(item.poster || '').match(/\/(tt\d+)\//)?.[1];
  if (fromPoster) return fromPoster;

  const data = await getJson<{ metas?: any[] }>(
    `https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(item.name)}.json`,
    signal
  );
  const matches = (data.metas || []).filter(
    (m) => normalizeName(m.name) === normalizeName(item.name) && /^tt\d+$/.test(String(m.id || ''))
  );
  const withYear = /^\d{4}$/.test(String(item.year))
    ? matches.filter((m) => String(m.releaseInfo || m.year || '').startsWith(String(item.year)))
    : matches;

  const picked = withYear.length === 1 ? withYear[0] : matches.length === 1 ? matches[0] : null;
  if (!picked?.id) throw new Error('Not available yet.');
  return String(picked.id);
}

export async function fetchEpisodeInventory(
  item: CatalogItem,
  signal?: AbortSignal
): Promise<{ inventory: EpisodeInventoryItem[]; ready: boolean; notice: string }> {
  if (item.category === 'Movies') {
    return { inventory: [], ready: true, notice: 'Movie selected' };
  }

  if (item.category === 'AI Dramas') {
    let chapters = item.dramaChapters || [];
    if (chapters.length === 0) {
      const ref = extractDramaRef(item);
      if (ref) {
        try {
          const detail = await fetchDramaDetail(ref.dramaId, 'en', signal);
          if (detail?.dramaChapters?.length) {
            chapters = detail.dramaChapters;
          }
        } catch {
          // Fall back to item.episodes count below
        }
      }
    }
    if (chapters.length > 0) {
      return {
        inventory: chapters.map((ch, idx) => ({
          season: 1,
          episode: ch.index || idx + 1,
          name: ch.title || `Episode ${ch.index || idx + 1}`,
          ...(ch.description ? { description: ch.description } : {}),
          ...(ch.thumbnail ? { thumbnail: ch.thumbnail } : {}),
          ...(ch.durationLabel ? { durationLabel: ch.durationLabel } : {}),
        })),
        ready: true,
        notice: '',
      };
    }
    if (item.episodes && item.episodes > 0) {
      return {
        inventory: Array.from({ length: Math.min(item.episodes, 500) }, (_, i) => ({
          season: 1,
          episode: i + 1,
          name: `Episode ${i + 1}`,
        })),
        ready: true,
        notice: '',
      };
    }
    return {
      inventory: [{ season: 1, episode: 1, name: 'Episode 1' }],
      ready: true,
      notice: '',
    };
  }

  if (item.category === 'Anime') {
    const anilistRaw = await fetchAniListRaw(item.externalId, signal);
    let anilistCheck: { airedCount: number; isPlayable: boolean } | null = null;
    if (anilistRaw) {
      anilistCheck = computeAniListAiredCount(anilistRaw, item.episodes);
      if (!anilistCheck.isPlayable || anilistCheck.airedCount <= 0) {
        return {
          inventory: [],
          ready: true,
          notice: 'No aired playable episodes are available for this anime yet.',
        };
      }
    }

    const isFinished = anilistRaw?.status === 'FINISHED';
    const aniZipMap = await fetchAniZipEpisodes(item.externalId, isFinished, signal);
    const streamingMap = extractAniListStreamingMap(anilistRaw);
    const defaultDuration = positiveInt(anilistRaw?.duration, 600);
    const defaultDurationLabel = defaultDuration ? `${defaultDuration}m` : undefined;

    const fallbackAired =
      anilistCheck?.airedCount ?? (positiveInt(item.episodes, 2500) || aniZipMap.size || 0);
    const capAired = Math.min(fallbackAired, 2500);

    // Check how well AniZip + streamingEpisodes already cover titles, descriptions, and thumbnails
    let cinemetaByEp = new Map<number, EpisodeInventoryItem>();
    const hasRichAniZip =
      capAired > 0 &&
      aniZipMap.size >= Math.ceil(capAired * 0.5) &&
      [...aniZipMap.values()].some((v) => v.name && (v.description || v.thumbnail));

    if (!hasRichAniZip) {
      try {
        const imdb = await resolveSeriesImdbId(item, signal);
        const meta = await fetchSeriesMeta(imdb, signal);
        if (meta && Array.isArray(meta.videos)) {
          let cinEps = extractPlayableSeriesEpisodes(meta.videos).filter(
            (v) => v.season === 1 && (capAired <= 0 || v.episode <= capAired)
          );
          if (capAired > 0 && cinEps.length < Math.ceil(capAired * 0.75)) {
            cinEps = [];
          }
          for (const ep of cinEps) {
            cinemetaByEp.set(ep.episode, ep);
          }
        }
      } catch {
        // Optional Cinemeta fallback
      }
    }

    // If titles are still mostly generic and we have a MAL ID, supplement with Jikan episode titles
    let jikanMap = new Map<number, EpisodeMetaPatch>();
    const malId = positiveInt(anilistRaw?.idMal);
    const checkCount = capAired > 0 ? Math.min(capAired, 25) : 0;
    let titledCount = 0;
    for (let ep = 1; ep <= checkCount; ep++) {
      const z = aniZipMap.get(ep);
      const c = cinemetaByEp.get(ep);
      const s = streamingMap.get(ep);
      if (
        (z?.name && !isGenericEpisodeTitle(z.name, ep)) ||
        (c?.name && !isGenericEpisodeTitle(c.name, ep)) ||
        (s?.name && !isGenericEpisodeTitle(s.name, ep))
      ) {
        titledCount++;
      }
    }
    if (malId && checkCount > 0 && titledCount < Math.ceil(checkCount * 0.5)) {
      jikanMap = await fetchJikanEpisodes(malId, signal);
    }

    const totalCount =
      capAired > 0
        ? capAired
        : Math.max(cinemetaByEp.size, aniZipMap.size, streamingMap.size, jikanMap.size);

    if (totalCount > 0) {
      const cap = Math.min(totalCount, 2500);
      const inventory: EpisodeInventoryItem[] = Array.from({ length: cap }, (_, i) => {
        const epNum = i + 1;
        const z = aniZipMap.get(epNum);
        const c = cinemetaByEp.get(epNum);
        const s = streamingMap.get(epNum);
        const j = jikanMap.get(epNum);
        const name = pickBetterTitle(epNum, z?.name, c?.name, s?.name, j?.name);
        const description = z?.description || c?.description;
        const thumbnail = z?.thumbnail || s?.thumbnail || c?.thumbnail;
        const airdate = z?.airdate || c?.airdate || j?.airdate;
        const durationLabel = z?.durationLabel || defaultDurationLabel;
        return {
          season: 1,
          episode: epNum,
          name,
          ...(description ? { description } : {}),
          ...(airdate ? { airdate } : {}),
          ...(thumbnail ? { thumbnail } : {}),
          ...(durationLabel ? { durationLabel } : {}),
        };
      });
      return { inventory, ready: true, notice: '' };
    }

    if (anilistRaw) {
      return {
        inventory: [],
        ready: true,
        notice: 'No aired playable episodes are available for this anime yet.',
      };
    }

    return {
      inventory: [],
      ready: false,
      notice: 'Episode list metadata is unavailable. Use the manual season and episode controls below.',
    };
  }

  // TV Series: try Cinemeta first, then enrich/fallback with TMDB episode inventory
  let cinemetaHadVideos = false;
  let cinemetaInventory: EpisodeInventoryItem[] = [];
  try {
    const imdb = await resolveSeriesImdbId(item, signal);
    const meta = await fetchSeriesMeta(imdb, signal);
    if (meta && Array.isArray(meta.videos)) {
      cinemetaHadVideos = true;
      cinemetaInventory = extractPlayableSeriesEpisodes(meta.videos);
    }
  } catch {
    // Fall back to TMDB
  }

  const needsTmdbEnrichment =
    item.category === 'TV Series' &&
    item.externalId > 0 &&
    (cinemetaInventory.length === 0 ||
      cinemetaInventory.some(
        (ep) => !ep.thumbnail || !ep.description || isGenericEpisodeTitle(ep.name, ep.episode)
      ));

  if (needsTmdbEnrichment) {
    try {
      const tmdbRes = await getJson<{
        configured?: boolean;
        episodes?: EpisodeInventoryItem[];
      }>(`/api/regional/episodes?tmdbId=${encodeURIComponent(String(item.externalId))}`, signal);
      if (tmdbRes?.configured && Array.isArray(tmdbRes.episodes) && tmdbRes.episodes.length > 0) {
        if (cinemetaInventory.length === 0) {
          return { inventory: tmdbRes.episodes, ready: true, notice: '' };
        }
        const merged = new Map<string, EpisodeInventoryItem>();
        for (const ep of tmdbRes.episodes) {
          merged.set(`${ep.season}:${ep.episode}`, ep);
        }
        for (const ep of cinemetaInventory) {
          const key = `${ep.season}:${ep.episode}`;
          const tmdbEp = merged.get(key);
          if (!tmdbEp) {
            merged.set(key, ep);
          } else {
            merged.set(key, {
              season: ep.season,
              episode: ep.episode,
              name: pickBetterTitle(ep.episode, ep.name, tmdbEp.name),
              description: ep.description || tmdbEp.description,
              airdate: ep.airdate || tmdbEp.airdate,
              thumbnail: ep.thumbnail || tmdbEp.thumbnail,
              durationLabel: ep.durationLabel || tmdbEp.durationLabel,
            });
          }
        }
        const combined = [...merged.values()].sort(
          (a, b) => a.season - b.season || a.episode - b.episode
        );
        return { inventory: combined, ready: true, notice: '' };
      }
    } catch {
      // Fall through to Cinemeta inventory if available
    }
  }

  if (cinemetaInventory.length > 0) {
    return { inventory: cinemetaInventory, ready: true, notice: '' };
  }

  if (item.category === 'TV Series' && cinemetaHadVideos) {
    return {
      inventory: [],
      ready: true,
      notice: 'No aired playable episodes are available for this TV series yet.',
    };
  }

  return {
    inventory: [],
    ready: false,
    notice: 'Episode list metadata is unavailable. Use the manual season and episode controls below.',
  };
}

export interface VidriftSubtitleTrackMeta {
  code: string;
  label: string;
  lang: string;
  url: string;
}

export interface VidriftCue {
  start: number;
  end: number;
  text: string;
}

export interface PreparedPlaybackResult {
  url: string;
  subtitleTracks: VidriftSubtitleTrackMeta[];
  verifiedSubCode: string;
  brokenSubCodes: string[];
}

function parseVttTimestamp(value: string): number {
  const clean = value.replace(',', '.').trim();
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return NaN;
}

export function parseWebVttCues(text: string): VidriftCue[] {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const cues: VidriftCue[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('-->')) continue;
    const parts = lines[i].split('-->');
    if (parts.length < 2) continue;
    const start = parseVttTimestamp(parts[0]);
    const endRaw = parts[1].trim().split(/\s+/)[0] || '';
    const end = parseVttTimestamp(endRaw);
    const cueLines: string[] = [];
    let j = i + 1;
    while (j < lines.length && lines[j].trim()) {
      const stripped = lines[j].replace(/<[^>]+>/g, '').trim();
      if (stripped) cueLines.push(stripped);
      j++;
    }
    if (Number.isFinite(start) && Number.isFinite(end) && cueLines.length > 0) {
      cues.push({ start, end, text: cueLines.join('\n') });
    }
  }
  return cues;
}

function resolveVidriftUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl, 'https://embed.vidrift.net').href;
  } catch {
    return rawUrl;
  }
}

export async function fetchAndParseVidriftSubtitle(
  trackUrl: string,
  signal?: AbortSignal
): Promise<VidriftCue[]> {
  const resolved = resolveVidriftUrl(trackUrl);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(resolved, {
      signal: controller.signal,
      credentials: 'omit',
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseWebVttCues(text);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function hasValidSubtitleCuesFast(
  trackUrl: string,
  signal?: AbortSignal
): Promise<boolean> {
  const resolved = resolveVidriftUrl(trackUrl);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(resolved, {
      signal: controller.signal,
      credentials: 'omit',
    });
    if (!res.ok) return false;
    const reader = res.body?.getReader();
    if (!reader) {
      const full = await res.text();
      return parseWebVttCues(full).length > 0;
    }
    const decoder = new TextDecoder();
    let sample = '';
    while (sample.length < 16384) {
      const { done, value } = await reader.read();
      if (value) sample += decoder.decode(value, { stream: !done });
      if (/\d{1,2}:\d{2}(?::\d{2})?[.,]\d{2,3}\s*-->\s*\d{1,2}:\d{2}/.test(sample)) {
        void reader.cancel().catch(() => {});
        return true;
      }
      if (done) break;
    }
    void reader.cancel().catch(() => {});
    return parseWebVttCues(sample).length > 0;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function extractVidriftSubtitleTracks(html: string): VidriftSubtitleTrackMeta[] {
  const match = html.match(/subtitleTracks\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const obj = entry as Record<string, unknown>;
        const code = String(obj.code || '').trim();
        const label = String(obj.label || code).trim();
        const lang = String(obj.lang || '').trim().toLowerCase();
        const url = String(obj.url || '').trim();
        if (!code || !url) return null;
        return { code, label, lang, url: resolveVidriftUrl(url) };
      })
      .filter((x): x is VidriftSubtitleTrackMeta => Boolean(x));
  } catch {
    return [];
  }
}

export async function prepareServerPlayback(params: {
  item: CatalogItem;
  server: ServerKey;
  season: number;
  episode: number;
  attemptToken: string;
  inventory: EpisodeInventoryItem[];
  brandName?: string;
  autoplay?: boolean;
  startAtSec?: number;
  explicitStartParam?: boolean;
  allowVidriftDownload?: boolean;
  preferredSubLang?: string;
  signal?: AbortSignal;
}): Promise<PreparedPlaybackResult> {
  const {
    item,
    server,
    season,
    episode,
    brandName,
    startAtSec = 0,
    explicitStartParam = false,
    allowVidriftDownload = false,
    preferredSubLang = 'en',
    signal,
  } = params;
  const cleanBrand = String(brandName || 'ZeoStream').trim() || 'ZeoStream';
  const playerBrandHex = 'ffb020';
  const cleanStart = Math.max(0, Math.floor(Number(startAtSec) || 0));
  const includeStart = explicitStartParam || cleanStart > 0;
  const id = positiveInt(item.externalId);
  if (!id) throw new Error('Not available yet.');
  if (!positiveInt(season, 999) || !positiveInt(episode, 10000)) {
    throw new Error('Not available yet.');
  }

  const isAnime = item.category === 'Anime';
  const isMovie = item.category === 'Movies';

  if (isAnime && season !== 1) {
    throw new Error('Not available yet.');
  }

  if (server !== 'vidrift') {
    throw new Error('Unknown server.');
  }

  const path = isMovie
    ? `/embed/movie/${id}`
    : isAnime
      ? `/embed/anilist/${id}/${episode}`
      : `/embed/tv/${id}/${season}/${episode}`;
  const vidriftLogoUrl =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? new URL('/assets/aistudio/zeostream_635152bf.png', window.location.origin).href
      : '';
  const cleanSub = String(preferredSubLang || 'en').trim().toLowerCase() || 'en';
  const rawUrl = makeUrl('https://embed.vidrift.net', path, {
    title: String(item.name || '').trim() || 'Stream',
    brand: cleanBrand,
    brandColor: playerBrandHex,
    ...(vidriftLogoUrl ? { brandLogo: vidriftLogoUrl, watermark: 1 } : {}),
    hide: allowVidriftDownload
      ? 'server,next,episodes,subtitles,settings,lock,pip,cast,gradient,pausecard'
      : 'server,next,episodes,subtitles,settings,lock,pip,cast,gradient,pausecard,download',
    ...(allowVidriftDownload ? { download: 1 } : {}),
    showTitle: 1,
    uiScale: '0.85',
    font: 'Montserrat',
    sub: cleanSub,
    ...(includeStart ? { t: cleanStart } : {}),
  });
  let targetUrl = rawUrl.replace(
    /([?&]hide=)([^&]*)/,
    (_, prefix: string, value: string) => `${prefix}${value.replace(/%2C/gi, ',')}`
  );

  // VidRift returns CORS-enabled HTTP 404 (e.g. "No TMDB mapping for AniList ... yet.") when unmapped
  const probeController = new AbortController();
  const onAbort = () => probeController.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => probeController.abort(), 4500);
  let unavailable = false;
  let embedHtml = '';
  try {
    const res = await fetch(targetUrl, {
      signal: probeController.signal,
      credentials: 'omit',
    });
    if (res.status === 404 || res.status >= 500) {
      unavailable = true;
    } else if (res.ok) {
      embedHtml = await res.text();
      if (/no\s+tmdb\s+mapping|not\s+found|no\s+source|unavailable/i.test(embedHtml)) {
        unavailable = true;
      }
    }
  } catch {
    if (signal?.aborted) throw new Error('Aborted');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  if (unavailable) {
    throw new Error('Not available yet.');
  }

  const subtitleTracks = embedHtml ? extractVidriftSubtitleTracks(embedHtml) : [];
  const brokenSubCodes: string[] = [];
  let verifiedSubCode = cleanSub;

  if (cleanSub !== 'off' && subtitleTracks.length > 0 && !signal?.aborted) {
    const matchesPref = (t: VidriftSubtitleTrackMeta, p: string) =>
      t.code.toLowerCase() === p ||
      t.lang === p ||
      t.code.toLowerCase().startsWith(`${p}-`);

    const orderedCandidates = [
      ...subtitleTracks.filter((t) => matchesPref(t, cleanSub)),
      ...(cleanSub !== 'en'
        ? subtitleTracks.filter((t) => !matchesPref(t, cleanSub) && matchesPref(t, 'en'))
        : []),
    ].slice(0, 4);

    for (const candidate of orderedCandidates) {
      if (signal?.aborted) break;
      const valid = await hasValidSubtitleCuesFast(candidate.url, signal);
      if (valid) {
        verifiedSubCode = candidate.code;
        break;
      }
      brokenSubCodes.push(candidate.code);
    }

    if (verifiedSubCode && verifiedSubCode !== cleanSub) {
      try {
        const updated = new URL(targetUrl);
        updated.searchParams.set('sub', verifiedSubCode);
        targetUrl = updated.href.replace(
          /([?&]hide=)([^&]*)/,
          (_, prefix: string, value: string) => `${prefix}${value.replace(/%2C/gi, ',')}`
        );
      } catch {
        // Keep existing URL if URL rewrite fails
      }
    }
  }

  return {
    url: targetUrl,
    subtitleTracks,
    verifiedSubCode,
    brokenSubCodes,
  };
}

export async function buildServerEmbedUrl(params: {
  item: CatalogItem;
  server: ServerKey;
  season: number;
  episode: number;
  attemptToken: string;
  inventory: EpisodeInventoryItem[];
  brandName?: string;
  autoplay?: boolean;
  startAtSec?: number;
  explicitStartParam?: boolean;
  allowVidriftDownload?: boolean;
  preferredSubLang?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const prepared = await prepareServerPlayback(params);
  return prepared.url;
}
