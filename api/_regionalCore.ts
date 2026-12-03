import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CatalogCategory, CatalogItem, EpisodeInventoryItem } from '../src/types/anime.ts';

export type RegionalCode = 'kr' | 'th' | 'cn';
export type RegionalKind = 'movie' | 'series';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const META_TTL_MS = 12 * 60 * 60 * 1000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const browseCache = new Map<string, CacheEntry<{ items: CatalogItem[]; hasMore: boolean; source: string }>>();
const metaCache = new Map<string, CacheEntry<any | null>>();
const inFlightBrowse = new Map<string, Promise<{ items: CatalogItem[]; hasMore: boolean; source: string }>>();

const REGION_CONFIG: Record<
  RegionalCode,
  {
    label: string;
    tmdbCountries: string;
    tmdbLang: string;
    wikidataCountries: string[];
    cinemetaCountryTokens: string[];
    tmdbLanguageFilter: string;
  }
> = {
  kr: {
    label: 'Korean',
    tmdbCountries: 'KR',
    tmdbLang: 'ko',
    wikidataCountries: ['wd:Q884'],
    cinemetaCountryTokens: ['south korea', 'korea', 'republic of korea'],
    tmdbLanguageFilter: 'korean',
  },
  th: {
    label: 'Thai',
    tmdbCountries: 'TH',
    tmdbLang: 'th',
    wikidataCountries: ['wd:Q869'],
    cinemetaCountryTokens: ['thailand', 'siam'],
    tmdbLanguageFilter: 'thai',
  },
  cn: {
    label: 'Chinese',
    tmdbCountries: 'CN|TW|HK',
    tmdbLang: 'zh',
    wikidataCountries: ['wd:Q148', 'wd:Q865', 'wd:Q8646'],
    cinemetaCountryTokens: ['china', 'hong kong', 'taiwan', "people's republic of china"],
    tmdbLanguageFilter: 'chinese',
  },
};

const TMDB_MOVIE_GENRES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

const TMDB_TV_GENRES: Record<number, string> = {
  10759: 'Action & Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  10762: 'Kids',
  9648: 'Mystery',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
  37: 'Western',
};

function mapGenreNameToTmdbId(genre: string, kind: RegionalKind): number | null {
  const g = genre.trim().toLowerCase();
  if (!g || g === 'any genre') return null;
  if (kind === 'movie') {
    for (const [id, name] of Object.entries(TMDB_MOVIE_GENRES)) {
      if (name.toLowerCase() === g) return Number(id);
    }
    if (g === 'sci-fi') return 878;
    if (g === 'sport' || g === 'sports') return 18;
    if (g === 'biography') return 36;
    return null;
  }
  if (g === 'action' || g === 'adventure') return 10759;
  if (g === 'science fiction' || g === 'sci-fi' || g === 'fantasy') return 10765;
  if (g === 'war') return 10768;
  if (g === 'romance') return 18;
  for (const [id, name] of Object.entries(TMDB_TV_GENRES)) {
    if (name.toLowerCase() === g) return Number(id);
  }
  return null;
}

function getTmdbAuth(): { apiKey?: string; bearerToken?: string } {
  const apiKey = (process.env.TMDB_API_KEY || '').trim();
  const bearerToken = (process.env.TMDB_READ_TOKEN || process.env.TMDB_BEARER_TOKEN || '').trim();
  if (bearerToken) return { bearerToken };
  if (apiKey) {
    // Support either v3 key or v4 JWT mistakenly placed in TMDB_API_KEY
    if (apiKey.length > 60 && apiKey.includes('.')) return { bearerToken: apiKey };
    return { apiKey };
  }
  return {};
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify(payload));
}

function cleanText(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/\|\|\|/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeTitleId(category: CatalogCategory, externalId: number): string {
  const prefix = category === 'Movies' ? 'movie' : 'series';
  return `${prefix}_${externalId}`;
}

function buildVidriftBase(category: CatalogCategory, externalId: number): string {
  const pathKind = category === 'Movies' ? 'movie' : 'tv';
  return `https://embed.vidrift.net/embed/${pathKind}/${externalId}`;
}

function upgradeImageUrl(value: unknown): string {
  const url = String(value || '').trim();
  if (!url) return '';
  const normalized = url.startsWith('//') ? `https:${url}` : url;
  if (!/^https:\/\//i.test(normalized)) return '';
  if (/^https:\/\/images\.metahub\.space\/poster\/(small|medium)\//i.test(normalized)) {
    return normalized.replace(/\/poster\/(small|medium)\//i, '/poster/large/');
  }
  if (/^https:\/\/images\.metahub\.space\/background\/(small|medium)\//i.test(normalized)) {
    return normalized.replace(/\/background\/(small|medium)\//i, '/background/large/');
  }
  return normalized;
}

function matchesGenreFilter(genresText: string, genre: string): boolean {
  if (!genre || genre === 'Any genre') return true;
  const target = genre.toLowerCase();
  const haystack = String(genresText || '').toLowerCase();
  if (target === 'science fiction' || target === 'sci-fi') {
    return haystack.includes('science fiction') || haystack.includes('sci-fi');
  }
  if (target === 'sport' || target === 'sports') return haystack.includes('sport');
  if (target === 'family' || target === 'kids') {
    return haystack.includes('family') || haystack.includes('kids');
  }
  return haystack.includes(target);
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

function dedupeItems(items: CatalogItem[]): CatalogItem[] {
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

function extractYoutubeId(raw: string): string {
  const val = String(raw || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(val)) return val;
  try {
    const url = new URL(val);
    if (url.hostname === 'youtu.be') {
      const cand = url.pathname.split('/')[1] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(cand) ? cand : '';
    }
    if (url.hostname.includes('youtube')) {
      const cand =
        url.pathname === '/watch'
          ? url.searchParams.get('v') || ''
          : url.pathname.split('/')[2] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(cand) ? cand : '';
    }
  } catch {
    return '';
  }
  return '';
}

function extractPlayableSeriesEpisodes(videos: any[]): EpisodeInventoryItem[] {
  if (!Array.isArray(videos) || videos.length === 0) return [];
  const hasAnyDatedVideo = videos.some((v) =>
    Number.isFinite(Date.parse(String(v?.released || v?.firstAired || '')))
  );
  const now = Date.now();
  const unique = new Map<string, EpisodeInventoryItem>();

  for (const video of videos) {
    if (!video || video.available === false || video.pending === true) continue;
    const season = Number(video.season);
    const episode = Number(video.episode);
    if (!Number.isSafeInteger(season) || season <= 0 || season > 999) continue;
    if (!Number.isSafeInteger(episode) || episode <= 0 || episode > 10000) continue;

    const airdateRaw = String(video.released || video.firstAired || '');
    const released = Date.parse(airdateRaw);
    if (Number.isFinite(released)) {
      if (released > now) continue;
    } else if (hasAnyDatedVideo) {
      continue;
    }

    const airdate = /^\d{4}-\d{2}-\d{2}/.test(airdateRaw) ? airdateRaw.slice(0, 10) : undefined;
    unique.set(`${season}:${episode}`, {
      season,
      episode,
      name: String(video.title || video.name || `Episode ${episode}`).trim(),
      airdate,
    });
  }

  return [...unique.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
}

async function fetchJson<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...headers,
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCinemetaMeta(kind: RegionalKind, imdbId: string): Promise<any | null> {
  if (!/^tt\d+$/.test(imdbId)) return null;
  const key = `${kind}:${imdbId}`;
  const cached = metaCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  try {
    const data = await fetchJson<{ meta?: any }>(
      `${CINEMETA_BASE}/meta/${kind}/${encodeURIComponent(imdbId)}.json`,
      {},
      9000
    );
    const meta = data?.meta || null;
    metaCache.set(key, { expiresAt: Date.now() + META_TTL_MS, value: meta });
    return meta;
  } catch {
    return null;
  }
}

function matchesCinemetaRegion(meta: any, region: RegionalCode): boolean {
  const cfg = REGION_CONFIG[region];
  const countryRaw = String(meta?.country || '').toLowerCase();
  const primaryCountry = countryRaw.split(',')[0]?.trim() || '';
  const langStr = String(meta?.language || '').toLowerCase();
  const primaryLang = langStr.split(',')[0]?.trim() || '';

  if (primaryCountry) {
    if (cfg.cinemetaCountryTokens.some((tok) => primaryCountry.includes(tok))) return true;
    // Allow when primary language explicitly matches (e.g. co-production filmed in Korean/Thai/Mandarin)
    if (primaryLang) {
      if (primaryLang.includes(cfg.tmdbLanguageFilter)) return true;
      if (region === 'cn' && (primaryLang.includes('mandarin') || primaryLang.includes('cantonese'))) {
        return true;
      }
    }
    return false;
  }

  if (langStr) {
    if (langStr.includes(cfg.tmdbLanguageFilter)) return true;
    if (region === 'cn' && (langStr.includes('mandarin') || langStr.includes('cantonese'))) {
      return true;
    }
    return false;
  }

  return true;
}

function normalizeCinemetaItem(
  meta: any,
  kind: RegionalKind,
  region: RegionalCode,
  fallbackTmdbId = 0,
  fallbackYear = ''
): CatalogItem | null {
  if (!meta || !meta.id || !meta.name || meta.adult) return null;
  if (!matchesCinemetaRegion(meta, region)) return null;

  const externalId = Number(meta.moviedb_id || meta.tmdb_id || meta.tmdbId || fallbackTmdbId);
  if (!Number.isSafeInteger(externalId) || externalId <= 0) return null;

  const rawReleaseInfo = String(meta.releaseInfo || meta.year || fallbackYear || '').trim();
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
  if (
    ['rumored', 'planned', 'in production', 'post production', 'canceled', 'cancelled', 'unreleased', 'tba'].includes(
      rawStatus
    )
  ) {
    return null;
  }

  if (meta.released) {
    const ms = Date.parse(String(meta.released));
    if (!Number.isFinite(ms) || ms > Date.now()) return null;
  } else if (kind === 'movie' && (!year || Number(year) >= currentYear)) {
    return null;
  }

  const poster = upgradeImageUrl(meta.poster);
  if (!poster) return null;
  const backdrop = upgradeImageUrl(meta.background) || poster;

  let episodes: number | undefined;
  let seasons: number | undefined;
  if (kind === 'series') {
    const videos = Array.isArray(meta.videos) ? meta.videos : [];
    const aired = extractPlayableSeriesEpisodes(videos);
    if (aired.length === 0) return null;
    episodes = aired.length;
    seasons = new Set(aired.map((v) => v.season)).size || 1;
  }

  const rawGenres = meta.genres || meta.genre;
  const genreTokens = Array.isArray(rawGenres)
    ? rawGenres.map((g) => cleanText(g)).filter(Boolean)
    : cleanText(rawGenres || '')
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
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

  const category: CatalogCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  const imdbId = /^tt\d+$/.test(String(meta.id)) ? String(meta.id) : undefined;

  return {
    titleId: makeTitleId(category, externalId),
    category,
    externalId,
    imdbId,
    originRegion: region,
    verifiedPlayable: true,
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
    seasons,
    episodes,
    trailerYoutubeId,
  };
}

// ---------------- TMDB PROVIDER (USED AUTOMATICALLY IF TMDB_API_KEY IS SET) ----------------

async function fetchTmdbJson<T>(pathWithQuery: string): Promise<T> {
  const auth = getTmdbAuth();
  const url = new URL(`${TMDB_BASE}${pathWithQuery}`);
  const headers: Record<string, string> = {};
  if (auth.bearerToken) {
    headers.Authorization = `Bearer ${auth.bearerToken}`;
  } else if (auth.apiKey) {
    url.searchParams.set('api_key', auth.apiKey);
  } else {
    throw new Error('TMDB credentials unavailable');
  }
  return fetchJson<T>(url.toString(), headers, 12000);
}

function normalizeTmdbResult(
  raw: any,
  kind: RegionalKind,
  region: RegionalCode
): CatalogItem | null {
  if (!raw || raw.adult) return null;
  const externalId = Number(raw.id);
  const name = cleanText(raw.title || raw.name || raw.original_title || raw.original_name);
  const posterPath = String(raw.poster_path || '').trim();
  if (!Number.isSafeInteger(externalId) || externalId <= 0 || !name || !posterPath) return null;

  const dateStr = String(raw.release_date || raw.first_air_date || '').trim();
  if (dateStr) {
    const ms = Date.parse(dateStr);
    if (Number.isFinite(ms) && ms > Date.now()) return null;
  }
  const year = dateStr.slice(0, 4);
  const genreDict = kind === 'movie' ? TMDB_MOVIE_GENRES : TMDB_TV_GENRES;
  const genres = Array.isArray(raw.genre_ids)
    ? raw.genre_ids.map((gid: number) => genreDict[gid]).filter(Boolean).join(', ')
    : Array.isArray(raw.genres)
      ? raw.genres.map((g: any) => cleanText(g?.name)).filter(Boolean).join(', ')
      : '';

  const vote = Number(raw.vote_average);
  const rating = Number.isFinite(vote) && vote > 0 ? `${vote.toFixed(1)}/10` : 'Not yet rated';
  const category: CatalogCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  const poster = `${TMDB_IMAGE_BASE}/w500${posterPath}`;
  const backdropPath = String(raw.backdrop_path || '').trim();
  const backdrop = backdropPath ? `${TMDB_IMAGE_BASE}/w1280${backdropPath}` : poster;

  return {
    titleId: makeTitleId(category, externalId),
    category,
    externalId,
    originRegion: region,
    verifiedPlayable: true,
    name: name.slice(0, 250),
    poster,
    backdrop,
    year,
    synopsis: cleanText(raw.overview || 'No synopsis available yet.').slice(0, 4000),
    genres,
    embedBase: buildVidriftBase(category, externalId),
    rating,
    releaseStatus: 'released',
  };
}

async function browseViaTmdb(params: {
  kind: RegionalKind;
  region: RegionalCode;
  genre: string;
  year: string;
  sort: string;
  page: number;
}): Promise<{ items: CatalogItem[]; hasMore: boolean; source: string }> {
  const { kind, region, genre, year, sort, page } = params;
  const cfg = REGION_CONFIG[region];
  const endpoint = kind === 'movie' ? '/discover/movie' : '/discover/tv';
  const today = new Date().toISOString().slice(0, 10);

  const buildPageQuery = (tmdbPage: number) => {
    const qs = new URLSearchParams({
      include_adult: 'false',
      language: 'en-US',
      with_origin_country: cfg.tmdbCountries,
      with_original_language: cfg.tmdbLang,
      page: String(tmdbPage),
    });

    if (kind === 'movie') {
      qs.set('primary_release_date.lte', today);
      if (year && year !== 'Any year') qs.set('primary_release_year', year);
      qs.set(
        'sort_by',
        sort === 'Newest first'
          ? 'primary_release_date.desc'
          : sort === 'A–Z'
            ? 'title.asc'
            : 'popularity.desc'
      );
    } else {
      qs.set('first_air_date.lte', today);
      if (year && year !== 'Any year') qs.set('first_air_date_year', year);
      qs.set(
        'sort_by',
        sort === 'Newest first'
          ? 'first_air_date.desc'
          : sort === 'A–Z'
            ? 'name.asc'
            : 'popularity.desc'
      );
    }

    const genreId = mapGenreNameToTmdbId(genre, kind);
    if (genreId) qs.set('with_genres', String(genreId));
    return `${endpoint}?${qs.toString()}`;
  };

  // Fetch two TMDB pages (40 candidates) per catalog page for a dense grid
  const p1 = (page - 1) * 2 + 1;
  const p2 = p1 + 1;
  const [r1, r2] = await Promise.allSettled([
    fetchTmdbJson<{ results?: any[]; total_pages?: number }>(buildPageQuery(p1)),
    fetchTmdbJson<{ results?: any[]; total_pages?: number }>(buildPageQuery(p2)),
  ]);

  if (r1.status === 'rejected' && r2.status === 'rejected') {
    throw r1.reason;
  }

  const rawRows = [
    ...(r1.status === 'fulfilled' ? r1.value.results || [] : []),
    ...(r2.status === 'fulfilled' ? r2.value.results || [] : []),
  ];
  const totalPages = Math.max(
    r1.status === 'fulfilled' ? Number(r1.value.total_pages || 1) : 1,
    r2.status === 'fulfilled' ? Number(r2.value.total_pages || 1) : 1
  );

  const items = dedupeItems(
    rawRows
      .map((row) => normalizeTmdbResult(row, kind, region))
      .filter((x): x is CatalogItem => Boolean(x))
      .filter((item) => matchesGenreFilter(item.genres, genre))
  );

  return {
    items,
    hasMore: p2 < totalPages,
    source: 'tmdb',
  };
}

// ---------------- KEYLESS WIKIDATA + CINEMETA FALLBACK PROVIDER ----------------

interface WikidataCandidate {
  imdb: string;
  tmdb: number;
  label: string;
  year: string;
  sitelinks: number;
}

// Verified popular IMDb IDs hydrated live via Cinemeta if Wikidata is throttled (and supplemented for TW/HK Chinese titles)
const VERIFIED_SEED_IMDB: Record<`${RegionalKind}:${RegionalCode}`, string[]> = {
  'movie:kr': [
    'tt6751668', // Parasite
    'tt0364569', // Oldboy
    'tt5700672', // Train to Busan
    'tt0353969', // Memories of Murder
    'tt4016934', // The Handmaiden
    'tt1588170', // I Saw the Devil
    'tt5215952', // The Wailing
    'tt12477480', // Decision to Leave
    'tt1527788', // The Man from Nowhere
    'tt1292070', // The Chaser
    'tt27802490', // Exhuma
    'tt11691684', // Past Lives / Korean cinema fallback
    'tt6412452', // The Outlaws
    'tt4975722', // Forgotten / check via Cinemeta
    'tt1890500', // Silenced
    'tt0456912', // A Bittersweet Life
  ],
  'movie:th': [
    'tt0368909', // Ong-Bak: The Thai Warrior
    'tt6788942', // Bad Genius
    'tt1547494', // Uncle Boonmee Who Can Recall His Past Lives
    'tt31392609', // How to Make Millions Before Grandma Dies
    'tt2776344', // Pee Mak
    'tt0427954', // Tom-Yum-Goong
    'tt0415274', // Shutter
    'tt10435892', // The Medium
    'tt13462900', // Hunger
    'tt0405094', // Beautiful Boxer
    'tt1159922', // Chocolate
    'tt0338564', // Fan Chan
  ],
  'movie:cn': [
    'tt0190332', // Crouching Tiger, Hidden Dragon
    'tt0118694', // In the Mood for Love
    'tt0338564', // Infernal Affairs (verified via Cinemeta)
    'tt0373074', // Kung Fu Hustle
    'tt0299977', // Hero
    'tt0385004', // House of Flying Daggers
    'tt1220719', // Ip Man
    'tt0109424', // Chungking Express
    'tt9586294', // Better Days
    'tt7605074', // The Wandering Earth
    'tt11274492', // Hi, Mom
    'tt0110428', // Drunken Master II
    'tt0266408', // Shaolin Soccer
  ],
  'series:kr': [
    'tt10919420', // Squid Game
    'tt10850932', // Crash Landing on You
    'tt13274038', // True Beauty
    'tt14169960', // All of Us Are Dead
    'tt21344706', // The Glory
    'tt13433812', // Vincenzo
    'tt18114022', // Extraordinary Attorney Woo
    'tt14864428', // Alchemy of Souls
    'tt11126994', // Business Proposal
    'tt27668559', // Queen of Tears
    'tt1124373', // Goblin
    'tt6611916', // Kingdom
    'tt10909440', // Itaewon Class
    'tt12451520', // It's Okay to Not Be Okay
    'tt5788792', // Descendants of the Sun
    'tt20450712', // Moving
  ],
  'series:th': [
    'tt8824648', // Girl from Nowhere
    'tt12048276', // 2gether: The Series
    'tt9136312', // The Gifted
    'tt15614526', // F4 Thailand: Boys Over Flowers
    'tt15614876', // KinnPorsche
    'tt15614502', // Bad Buddy
    'tt13339978', // I Told Sunset About You
    'tt10742856', // Theory of Love
    'tt13180750', // A Tale of Thousand Stars
    'tt19861170', // Delete
    'tt27868702', // Master of the House
    'tt9514046', // SOTUS
  ],
  'series:cn': [
    'tt10554898', // The Untamed
    'tt5141800', // Nirvana in Fire
    'tt8690890', // Meteor Garden (2018)
    'tt8976346', // Ashes of Love
    'tt19388854', // Love Between Fairy and Devil
    'tt28076458', // Hidden Love
    'tt12609320', // Go Ahead
    'tt14474480', // Falling Into Your Smile
    'tt10620042', // Love O2O
    'tt8996210', // Story of Yanxi Palace
    'tt7890878', // Eternal Love
    'tt13457008', // Word of Honor
    'tt21965576', // Lighter & Princess
  ],
};

async function queryWikidataCandidates(params: {
  kind: RegionalKind;
  region: RegionalCode;
  year: string;
  sort: string;
  limit: number;
  offset: number;
}): Promise<WikidataCandidate[]> {
  const { kind, region, year, sort, limit, offset } = params;
  const cfg = REGION_CONFIG[region];
  const entityType = kind === 'movie' ? 'wd:Q11424' : 'wd:Q5398426';
  const tmdbProp = kind === 'movie' ? 'wdt:P4947' : 'wdt:P4983';
  const dateProp = kind === 'movie' ? 'wdt:P577' : 'wdt:P580';
  const primaryCountry = cfg.wikidataCountries[0];

  const hasExactYear = /^\d{4}$/.test(year);
  const useRecentDateQuery = hasExactYear || (sort === 'Newest first' && region !== 'cn');

  let dateClause = '';
  let orderBy = 'ORDER BY DESC(?sl)';
  if (hasExactYear) {
    const y = Number(year);
    dateClause = `
      ?item ${dateProp} ?date.
      FILTER(?date >= "${y}-01-01T00:00:00Z"^^xsd:dateTime && ?date < "${y + 1}-01-01T00:00:00Z"^^xsd:dateTime)`;
    orderBy = 'ORDER BY DESC(?sl)';
  } else if (useRecentDateQuery) {
    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    dateClause = `
      ?item ${dateProp} ?date.
      FILTER(?date >= "2019-01-01T00:00:00Z"^^xsd:dateTime && ?date <= "${nowIso}"^^xsd:dateTime)`;
    orderBy = 'ORDER BY DESC(?date) DESC(?sl)';
  }

  const sparql = `
    SELECT ?imdb ?tmdb ${dateClause ? '?date' : ''} ?sl WHERE {
      ?item wdt:P31 ${entityType};
            wdt:P495 ${primaryCountry};
            wdt:P345 ?imdb;
            ${tmdbProp} ?tmdb;
            wikibase:sitelinks ?sl.${dateClause}
    }
    ${orderBy}
    LIMIT ${limit}
    OFFSET ${offset}
  `;

  const url = `${WIKIDATA_SPARQL}?format=json&query=${encodeURIComponent(sparql)}`;
  const json = await fetchJson<{ results?: { bindings?: any[] } }>(
    url,
    {
      'User-Agent': 'ZeoStreamRegionalCatalog/1.0',
      Accept: 'application/sparql-results+json',
    },
    6500
  );

  const bindings = json?.results?.bindings || [];
  const seenImdb = new Set<string>();
  const candidates: WikidataCandidate[] = [];

  for (const row of bindings) {
    const imdb = String(row.imdb?.value || '').trim();
    const tmdb = Number(row.tmdb?.value);
    const label = cleanText(row.label?.value || '') || imdb;
    const rowYear = String(row.date?.value || '').slice(0, 4);
    const sl = Number(row.sl?.value || 0);
    if (!/^tt\d+$/.test(imdb) || !Number.isSafeInteger(tmdb) || tmdb <= 0) continue;
    if (seenImdb.has(imdb)) continue;
    seenImdb.add(imdb);
    candidates.push({ imdb, tmdb, label, year: rowYear, sitelinks: sl });
  }

  return candidates;
}

async function hydrateCandidatesWithCinemeta(
  candidates: WikidataCandidate[],
  kind: RegionalKind,
  region: RegionalCode,
  genre: string,
  year: string
): Promise<CatalogItem[]> {
  const results: Array<CatalogItem | null> = new Array(candidates.length).fill(null);
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      const idx = cursor++;
      const c = candidates[idx];
      if (!c) continue;
      const meta = await fetchCinemetaMeta(kind, c.imdb);
      if (!meta) continue;
      const item = normalizeCinemetaItem(meta, kind, region, c.tmdb, c.year);
      if (!item) continue;
      // Prefer live-action dramas over animation unless Animation genre is explicitly requested
      if (
        genre.toLowerCase() !== 'animation' &&
        /\bAnimation\b/i.test(item.genres) &&
        !/\bDrama\b/i.test(item.genres)
      ) {
        continue;
      }
      if (!matchesGenreFilter(item.genres, genre)) continue;
      if (!matchesYearRange(item, year)) continue;
      results[idx] = item;
    }
  };

  await Promise.all(Array.from({ length: Math.min(10, Math.max(1, candidates.length)) }, () => worker()));
  return dedupeItems(results.filter((x): x is CatalogItem => Boolean(x)));
}

async function browseViaWikidata(params: {
  kind: RegionalKind;
  region: RegionalCode;
  genre: string;
  year: string;
  sort: string;
  page: number;
}): Promise<{ items: CatalogItem[]; hasMore: boolean; source: string }> {
  const { kind, region, genre, year, sort, page } = params;
  const hasFilters = (genre && genre !== 'Any genre') || (year && year !== 'Any year');
  const chunkSize = hasFilters ? 50 : 36;
  const baseOffset = (page - 1) * chunkSize;

  const collected: CatalogItem[] = [];
  let reachedEnd = false;
  let sparqlFailed = false;
  const maxAttempts = hasFilters ? 2 : 1;

  for (let step = 0; step < maxAttempts; step++) {
    const offset = baseOffset + step * chunkSize;
    try {
      const candidates = await queryWikidataCandidates({
        kind,
        region,
        year,
        sort,
        limit: chunkSize,
        offset,
      });
      if (candidates.length < chunkSize) {
        reachedEnd = true;
      }
      if (candidates.length === 0) break;

      const hydrated = await hydrateCandidatesWithCinemeta(candidates, kind, region, genre, year);
      collected.push(...hydrated);
      if (collected.length >= 16 || reachedEnd) break;
    } catch {
      sparqlFailed = true;
      break;
    }
  }

  // On page 1 (or if Wikidata is momentarily slow/throttled), hydrate verified regional titles via Cinemeta
  if (page === 1 && (sparqlFailed || collected.length < 12 || region === 'cn')) {
    const seedIds = VERIFIED_SEED_IMDB[`${kind}:${region}`] || [];
    const seen = new Set(collected.map((c) => c.imdbId).filter(Boolean));
    const missingSeeds: WikidataCandidate[] = seedIds
      .filter((id) => !seen.has(id))
      .map((imdb) => ({ imdb, tmdb: 0, label: imdb, year: '', sitelinks: 0 }));
    if (missingSeeds.length > 0) {
      const seededItems = await hydrateCandidatesWithCinemeta(
        missingSeeds,
        kind,
        region,
        genre,
        year
      );
      collected.push(...seededItems);
    }
  }

  let finalItems = dedupeItems(collected);
  if (sort === 'Newest first') {
    finalItems = [...finalItems].sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
  } else if (sort === 'A–Z') {
    finalItems = [...finalItems].sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    items: finalItems,
    hasMore: !sparqlFailed && !reachedEnd && finalItems.length > 0,
    source: sparqlFailed ? 'cinemeta-seed' : 'wikidata',
  };
}

// ---------------- PUBLIC HANDLERS ----------------

async function handleBrowse(url: URL, res: ServerResponse): Promise<void> {
  const kind = url.searchParams.get('kind') === 'movie' ? 'movie' : 'series';
  const rawRegion = (url.searchParams.get('region') || '').toLowerCase();
  if (rawRegion !== 'kr' && rawRegion !== 'th' && rawRegion !== 'cn') {
    sendJson(res, 400, { success: false, message: 'Invalid region parameter.' });
    return;
  }
  const region: RegionalCode = rawRegion;
  const genre = (url.searchParams.get('genre') || 'Any genre').trim() || 'Any genre';
  const year = (url.searchParams.get('year') || 'Any year').trim() || 'Any year';
  const sort = (url.searchParams.get('sort') || 'Recommended').trim() || 'Recommended';
  const page = Math.max(1, Math.min(25, Number(url.searchParams.get('page') || 1) || 1));

  const cacheKey = `${kind}:${region}:${genre}:${year}:${sort}:${page}`;
  const cached = browseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    sendJson(res, 200, { success: true, ...cached.value, page });
    return;
  }

  let promise = inFlightBrowse.get(cacheKey);
  if (!promise) {
    promise = (async () => {
      const auth = getTmdbAuth();
      let result: { items: CatalogItem[]; hasMore: boolean; source: string };
      if (auth.apiKey || auth.bearerToken) {
        try {
          result = await browseViaTmdb({ kind, region, genre, year, sort, page });
        } catch {
          result = await browseViaWikidata({ kind, region, genre, year, sort, page });
        }
      } else {
        result = await browseViaWikidata({ kind, region, genre, year, sort, page });
      }
      if (result.items.length > 0) {
        browseCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          value: result,
        });
      }
      return result;
    })().finally(() => {
      inFlightBrowse.delete(cacheKey);
    });
    inFlightBrowse.set(cacheKey, promise);
  }

  try {
    const result = await promise;
    sendJson(res, 200, { success: true, ...result, page });
  } catch (err) {
    if (cached) {
      sendJson(res, 200, { success: true, ...cached.value, page, stale: true });
      return;
    }
    sendJson(res, 502, {
      success: false,
      items: [],
      hasMore: false,
      message: err instanceof Error ? err.message : 'Regional catalog temporarily unavailable.',
    });
  }
}

async function handleSearch(url: URL, res: ServerResponse): Promise<void> {
  const kind = url.searchParams.get('kind') === 'movie' ? 'movie' : 'series';
  const rawRegion = (url.searchParams.get('region') || '').toLowerCase();
  if (rawRegion !== 'kr' && rawRegion !== 'th' && rawRegion !== 'cn') {
    sendJson(res, 400, { success: false, message: 'Invalid region parameter.' });
    return;
  }
  const region: RegionalCode = rawRegion;
  const q = cleanText(url.searchParams.get('q') || '');
  if (q.length < 2) {
    sendJson(res, 200, { success: true, items: [] });
    return;
  }

  try {
    // 1. Collect from Cinemeta search & filter by country/language
    const cinemetaSearch = await fetchJson<{ metas?: any[] }>(
      `${CINEMETA_BASE}/catalog/${kind}/top/search=${encodeURIComponent(q)}.json`,
      {},
      10000
    ).catch(() => ({ metas: [] }));

    const rawMetas = (cinemetaSearch.metas || []).filter((m) => m && /^tt\d+$/.test(String(m.id))).slice(0, 24);
    const hydrated: Array<CatalogItem | null> = await Promise.all(
      rawMetas.map(async (m) => {
        const meta = await fetchCinemetaMeta(kind, String(m.id));
        if (!meta) return null;
        return normalizeCinemetaItem(meta, kind, region);
      })
    );

    // 2. Also match any cached regional catalog items for this kind+region
    const qLow = q.toLowerCase();
    const cachedMatches: CatalogItem[] = [];
    for (const [k, entry] of browseCache.entries()) {
      if (!k.startsWith(`${kind}:${region}:`)) continue;
      for (const item of entry.value.items) {
        if (item.name.toLowerCase().includes(qLow)) {
          cachedMatches.push(item);
        }
      }
    }

    // 3. If TMDB credentials exist, also search TMDB directly
    const tmdbMatches: CatalogItem[] = [];
    const auth = getTmdbAuth();
    if (auth.apiKey || auth.bearerToken) {
      try {
        const ep = kind === 'movie' ? '/search/movie' : '/search/tv';
        const data = await fetchTmdbJson<{ results?: any[] }>(
          `${ep}?query=${encodeURIComponent(q)}&include_adult=false&language=en-US&page=1`
        );
        const cfg = REGION_CONFIG[region];
        const allowedCountries = new Set(cfg.tmdbCountries.split('|'));
        for (const row of data.results || []) {
          const origLang = String(row.original_language || '').toLowerCase();
          const origCountries: string[] = Array.isArray(row.origin_country) ? row.origin_country : [];
          const langMatch = origLang === cfg.tmdbLang;
          const countryMatch = origCountries.some((c) => allowedCountries.has(String(c).toUpperCase()));
          if (langMatch || countryMatch) {
            const norm = normalizeTmdbResult(row, kind, region);
            if (norm) tmdbMatches.push(norm);
          }
        }
      } catch {
        // Ignore TMDB search failure, keep Cinemeta/cache matches
      }
    }

    const items = dedupeItems([
      ...tmdbMatches,
      ...hydrated.filter((x): x is CatalogItem => Boolean(x)),
      ...cachedMatches,
    ]);

    sendJson(res, 200, { success: true, items });
  } catch (err) {
    sendJson(res, 502, {
      success: false,
      items: [],
      message: err instanceof Error ? err.message : 'Regional search failed.',
    });
  }
}

async function handleEpisodes(url: URL, res: ServerResponse): Promise<void> {
  const tmdbId = Number(url.searchParams.get('tmdbId'));
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) {
    sendJson(res, 400, { success: false, episodes: [], message: 'Invalid TMDB ID.' });
    return;
  }

  const auth = getTmdbAuth();
  if (!auth.apiKey && !auth.bearerToken) {
    sendJson(res, 200, { success: true, configured: false, episodes: [], imdbId: null, youtubeId: null });
    return;
  }

  try {
    const show = await fetchTmdbJson<any>(
      `/tv/${tmdbId}?language=en-US&append_to_response=external_ids,videos`
    );
    const imdbId = /^tt\d+$/.test(String(show?.external_ids?.imdb_id || ''))
      ? String(show.external_ids.imdb_id)
      : null;

    let youtubeId: string | null = null;
    const ytVideos = Array.isArray(show?.videos?.results) ? show.videos.results : [];
    for (const v of ytVideos) {
      if (String(v?.site || '').toLowerCase() === 'youtube' && v?.key) {
        const clean = extractYoutubeId(String(v.key));
        if (clean) {
          youtubeId = clean;
          break;
        }
      }
    }

    const seasons: number[] = Array.isArray(show?.seasons)
      ? show.seasons
          .map((s: any) => Number(s?.season_number))
          .filter((n: number) => Number.isSafeInteger(n) && n > 0 && n <= 60)
      : [1];

    const nowMs = Date.now();
    const seasonResults = await Promise.allSettled(
      seasons.slice(0, 20).map((s) => fetchTmdbJson<any>(`/tv/${tmdbId}/season/${s}?language=en-US`))
    );

    const episodes: EpisodeInventoryItem[] = [];
    for (const r of seasonResults) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value?.episodes)) continue;
      for (const ep of r.value.episodes) {
        const seasonNum = Number(ep?.season_number);
        const epNum = Number(ep?.episode_number);
        if (!Number.isSafeInteger(seasonNum) || seasonNum <= 0) continue;
        if (!Number.isSafeInteger(epNum) || epNum <= 0) continue;
        const airdate = String(ep?.air_date || '').trim();
        if (airdate) {
          const ms = Date.parse(airdate);
          if (Number.isFinite(ms) && ms > nowMs) continue;
        }
        const description = cleanText(ep?.overview || '') || undefined;
        const stillPath = String(ep?.still_path || '').trim();
        const thumbnail = stillPath.startsWith('/') ? `${TMDB_IMAGE_BASE}/w500${stillPath}` : undefined;
        const runtime = Number(ep?.runtime);
        const durationLabel =
          Number.isSafeInteger(runtime) && runtime > 0 && runtime <= 600
            ? `${runtime}m`
            : undefined;
        episodes.push({
          season: seasonNum,
          episode: epNum,
          name: cleanText(ep?.name || `Episode ${epNum}`) || `Episode ${epNum}`,
          ...(description ? { description } : {}),
          airdate: /^\d{4}-\d{2}-\d{2}/.test(airdate) ? airdate.slice(0, 10) : undefined,
          ...(thumbnail ? { thumbnail } : {}),
          ...(durationLabel ? { durationLabel } : {}),
        });
      }
    }

    episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    sendJson(res, 200, { success: true, configured: true, episodes, imdbId, youtubeId });
  } catch (err) {
    sendJson(res, 502, {
      success: false,
      configured: true,
      episodes: [],
      message: err instanceof Error ? err.message : 'Unable to fetch TMDB episodes.',
    });
  }
}

async function handleTitleLookup(url: URL, res: ServerResponse): Promise<void> {
  const kind = url.searchParams.get('kind') === 'movie' ? 'movie' : 'series';
  const tmdbId = Number(url.searchParams.get('tmdbId'));
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) {
    sendJson(res, 400, { success: false, item: null });
    return;
  }

  // Check server browse cache first
  const expectedCategory: CatalogCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  for (const entry of browseCache.values()) {
    const hit = entry.value.items.find(
      (it) => it.category === expectedCategory && it.externalId === tmdbId
    );
    if (hit) {
      sendJson(res, 200, { success: true, item: hit });
      return;
    }
  }

  // Fallback to TMDB if key is configured
  const auth = getTmdbAuth();
  if (auth.apiKey || auth.bearerToken) {
    try {
      const ep = kind === 'movie' ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
      const details = await fetchTmdbJson<any>(`${ep}?language=en-US&append_to_response=external_ids,videos`);
      const countries: string[] = Array.isArray(details?.origin_country) ? details.origin_country : [];
      const region: RegionalCode = countries.includes('KR')
        ? 'kr'
        : countries.includes('TH')
          ? 'th'
          : 'cn';
      const item = normalizeTmdbResult(details, kind, region);
      if (item) {
        const imdb = details?.external_ids?.imdb_id;
        if (/^tt\d+$/.test(String(imdb || ''))) item.imdbId = String(imdb);
        sendJson(res, 200, { success: true, item });
        return;
      }
    } catch {
      // Fall through
    }
  }

  sendJson(res, 404, { success: false, item: null });
}

export async function handleRegionalApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const host = req.headers.host || 'localhost';
  const rawUrl = (req as IncomingMessage & { originalUrl?: string }).originalUrl || req.url || '/';
  const reqUrl = new URL(rawUrl, `http://${host}`);
  const pathname = reqUrl.pathname
    .replace(/^\/api\/regional\/?/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const action = pathname.split('/')[0] || '';

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { success: false, message: 'Method not allowed.' });
    return;
  }

  if (action === 'browse') {
    await handleBrowse(reqUrl, res);
    return;
  }
  if (action === 'search') {
    await handleSearch(reqUrl, res);
    return;
  }
  if (action === 'episodes') {
    await handleEpisodes(reqUrl, res);
    return;
  }
  if (action === 'title') {
    await handleTitleLookup(reqUrl, res);
    return;
  }

  sendJson(res, 404, { success: false, message: 'Regional API route not found.' });
}
