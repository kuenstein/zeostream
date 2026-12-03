import type { IncomingMessage, ServerResponse } from 'node:http';

const EPORNER_SEARCH_ENDPOINT = 'https://www.eporner.com/api/v2/video/search/';
const WIKI_VMX_ENDPOINT =
  'https://en.wikipedia.org/w/api.php?action=parse&page=List_of_VMX_original_programming&prop=wikitext&format=json';
const IMDB_SUGGEST_BASE = 'https://v3.sg.media-imdb.com/suggestion';
const CINEMETA_MOVIE_BASE = 'https://v3-cinemeta.strem.io/meta/movie';
const CINEMETA_SEARCH_URL = 'https://v3-cinemeta.strem.io/catalog/movie/top/search=';
const TMDB_API_BASE = 'https://api.themoviedb.org/3';

const CACHE_TTL_MS = 5 * 60 * 1000;
const FILM_INDEX_TTL_MS = 6 * 60 * 60 * 1000;
const FILM_META_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 160;
const MAX_FILM_META_ENTRIES = 800;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const FETCH_TIMEOUT_MS = 10_000;
const FILM_FETCH_TIMEOUT_MS = 6_500;

const ALLOWED_ORDERS = new Set([
  'top-weekly',
  'most-popular',
  'latest',
  'top-rated',
  'longest',
]);

const ALLOWED_THUMBSIZES = new Set(['small', 'medium', 'big']);
const ALLOWED_FILM_CATEGORIES = new Set(['vivamax', 'erotic', 'all']);

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'images.metahub.space',
  'live.metahub.space',
  'm.media-amazon.com',
  'image.tmdb.org',
  'eporner.com',
];

const ALLOWED_FILM_EMBED_HOSTS = new Set([
  'embed.vidrift.net',
]);

interface SanitizedAdultVideo {
  id: string;
  title: string;
  keywords: string;
  views: number;
  rate: string;
  url: string;
  added?: string;
  length_sec: number;
  length_min: string;
  embed: string;
  default_thumb: {
    size?: string;
    width?: number;
    height?: number;
    src: string;
  };
  isHentai?: boolean;
  mediaKind?: 'clip' | 'film';
  tmdbId?: number;
  imdbId?: string;
  year?: string;
  genres?: string;
  synopsis?: string;
  cast?: string;
  studio?: string;
  badgeLabel?: string;
  poster?: string;
  backdrop?: string;
}

interface AdultSearchPayload {
  ok: boolean;
  count: number;
  total_count: number;
  total_pages: number;
  page: number;
  per_page: number;
  videos: SanitizedAdultVideo[];
  cached?: boolean;
  message?: string;
  source?: string;
}

interface CacheEntry {
  expiresAt: number;
  value: AdultSearchPayload;
}

interface FilmSeedEntry {
  title: string;
  year: string;
  studio: string;
  cast: string;
  badgeLabel: string;
  genres?: string;
  imdbId?: string;
  tmdbId?: number;
  poster?: string;
  backdrop?: string;
  synopsis?: string;
  rate?: string;
  runtime?: string;
}

interface ResolvedFilmCacheEntry {
  expiresAt: number;
  item: SanitizedAdultVideo | null;
}

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<AdultSearchPayload>>();
const ipRateBuckets = new Map<string, number[]>();
const filmMetaCache = new Map<string, ResolvedFilmCacheEntry>();

let vmxIndexCache: { expiresAt: number; items: FilmSeedEntry[] } | null = null;
let vmxIndexInFlight: Promise<FilmSeedEntry[]> | null = null;

// Curated Vivamax/VMX theatrical features confirmed to have playable movie embed streams
const VERIFIED_VMX_FEATURE_SEEDS: ReadonlyArray<FilmSeedEntry> = [
  { title: 'Scorpio Nights 3', year: '2022', studio: 'Vivamax', cast: 'Mark Anthony Fernandez, Christine Bermas, Gold Aceron', badgeLabel: 'VMX', imdbId: 'tt21293676', tmdbId: 990485 },
  { title: 'Virgin Forest', year: '2022', studio: 'Vivamax', cast: 'Angeli Khang, Sid Lucero, Katrina Dovey', badgeLabel: 'VMX', imdbId: 'tt21078728', tmdbId: 985932 },
  { title: 'Pamasahe', year: '2022', studio: 'Vivamax', cast: 'Azi Acosta, Mark Anthony Fernandez, Julio Diaz', badgeLabel: 'VMX', imdbId: 'tt23862640', tmdbId: 1041898 },
  { title: "Selina's Gold", year: '2022', studio: 'Vivamax', cast: 'Angeli Khang, Gold Aceron, Jay Manalo', badgeLabel: 'VMX', imdbId: 'tt23118976', tmdbId: 1029446 },
  { title: 'Belyas', year: '2025', studio: 'Vivamax', cast: 'Azi Acosta, Audrey Avila, Dani Yoshida', badgeLabel: 'VMX', imdbId: 'tt35544307', tmdbId: 1414272 },
  { title: 'Scorpio Nights', year: '1985', studio: 'Regal Films', cast: 'Daniel Fernando, Anna Marie Gutierrez, Orestes Ojeda', badgeLabel: 'PINOY R-18', imdbId: 'tt0117568', tmdbId: 179917 },
  { title: 'Scorpio Nights 2', year: '1999', studio: 'Viva Films', cast: 'Albert Martinez, Joyce Jimenez', badgeLabel: 'VIVA R-18', imdbId: 'tt0292223', tmdbId: 111653 },
];

const GLOBAL_EROTIC_FILM_SEEDS: ReadonlyArray<FilmSeedEntry> = [
  { title: 'Scorpio Nights 3', year: '2022', studio: 'Vivamax', cast: 'Mark Anthony Fernandez, Christine Bermas, Gold Aceron', badgeLabel: 'VMX', imdbId: 'tt21293676', tmdbId: 990485 },
  { title: 'Virgin Forest', year: '2022', studio: 'Vivamax', cast: 'Angeli Khang, Sid Lucero, Katrina Dovey', badgeLabel: 'VMX', imdbId: 'tt21078728', tmdbId: 985932 },
  { title: 'Pamasahe', year: '2022', studio: 'Vivamax', cast: 'Azi Acosta, Mark Anthony Fernandez, Julio Diaz', badgeLabel: 'VMX', imdbId: 'tt23862640', tmdbId: 1041898 },
  { title: "Selina's Gold", year: '2022', studio: 'Vivamax', cast: 'Angeli Khang, Gold Aceron, Jay Manalo', badgeLabel: 'VMX', imdbId: 'tt23118976', tmdbId: 1029446 },
  { title: 'Belyas', year: '2025', studio: 'Vivamax', cast: 'Azi Acosta, Audrey Avila, Dani Yoshida', badgeLabel: 'VMX', imdbId: 'tt35544307', tmdbId: 1414272 },
  { title: 'Scorpio Nights', year: '1985', studio: 'Regal Films', cast: 'Daniel Fernando, Anna Marie Gutierrez, Orestes Ojeda', badgeLabel: 'PINOY R-18', imdbId: 'tt0117568', tmdbId: 179917 },
  { title: 'Scorpio Nights 2', year: '1999', studio: 'Viva Films', cast: 'Albert Martinez, Joyce Jimenez', badgeLabel: 'VIVA R-18', imdbId: 'tt0292223', tmdbId: 111653 },
  { title: 'The Handmaiden', year: '2016', studio: 'Moho Film', cast: 'Kim Min-hee, Kim Tae-ri, Ha Jung-woo', badgeLabel: '18+ FILM' },
  { title: 'Lust, Caution', year: '2007', studio: 'Focus Features', cast: 'Tony Leung Chiu-wai, Tang Wei, Joan Chen', badgeLabel: '18+ FILM' },
  { title: 'The Concubine', year: '2012', studio: 'Hwang Ki-Sung Films', cast: 'Cho Yeo-jeong, Kim Dong-wook, Kim Min-joon', badgeLabel: '18+ FILM' },
  { title: 'Portrait of a Beauty', year: '2008', studio: 'Yedang Entertainment', cast: 'Kim Gyu-ri, Kim Young-ho, Kim Nam-gil', badgeLabel: '18+ FILM' },
  { title: 'Love', year: '2015', studio: 'Les Cinémas de la Zone', cast: 'Karl Glusman, Aomi Muyock, Klara Kristin', badgeLabel: '18+ FILM' },
  { title: 'Nymphomaniac: Vol. I', year: '2013', studio: 'Zentropa', cast: 'Charlotte Gainsbourg, Stellan Skarsgård, Stacy Martin', badgeLabel: '18+ FILM' },
  { title: 'Nymphomaniac: Vol. II', year: '2013', studio: 'Zentropa', cast: 'Charlotte Gainsbourg, Stellan Skarsgård, Jamie Bell', badgeLabel: '18+ FILM' },
  { title: '365 Days', year: '2020', studio: 'Ekipa', cast: 'Anna-Maria Sieklucka, Michele Morrone', badgeLabel: '18+ FILM' },
  { title: '365 Days: This Day', year: '2022', studio: 'Open Mind Production', cast: 'Anna-Maria Sieklucka, Michele Morrone', badgeLabel: '18+ FILM' },
  { title: 'Babygirl', year: '2024', studio: 'A24', cast: 'Nicole Kidman, Harris Dickinson, Antonio Banderas', badgeLabel: '18+ FILM' },
  { title: 'Anora', year: '2024', studio: 'FilmNation Entertainment', cast: 'Mikey Madison, Mark Eydelshteyn, Yura Borisov', badgeLabel: '18+ FILM' },
  { title: 'Pleasure', year: '2021', studio: 'Plattform Produktion', cast: 'Sofia Kappel, Revika Anne Reustle', badgeLabel: '18+ FILM' },
  { title: 'Benedetta', year: '2021', studio: 'SBS Productions', cast: 'Virginie Efira, Daphne Patakia, Charlotte Rampling', badgeLabel: '18+ FILM' },
  { title: 'Shame', year: '2011', studio: 'See-Saw Films', cast: 'Michael Fassbender, Carey Mulligan', badgeLabel: '18+ FILM' },
  { title: 'Blue Is the Warmest Colour', year: '2013', studio: 'Quat’sous Films', cast: 'Léa Seydoux, Adèle Exarchopoulos', badgeLabel: '18+ FILM' },
  { title: 'Malèna', year: '2000', studio: 'Miramax', cast: 'Monica Bellucci, Giuseppe Sulfaro', badgeLabel: '18+ FILM' },
  { title: 'Showgirls', year: '1995', studio: 'Carolco Pictures', cast: 'Elizabeth Berkley, Kyle MacLachlan, Gina Gershon', badgeLabel: '18+ FILM' },
  { title: 'Secretary', year: '2002', studio: 'Lions Gate', cast: 'Maggie Gyllenhaal, James Spader', badgeLabel: '18+ FILM' },
  { title: 'Shortbus', year: '2006', studio: 'ThinkFilm', cast: 'Sook-Yin Lee, Paul Dawson, Lindsay Beamish', badgeLabel: '18+ FILM' },
  { title: 'Nine Songs', year: '2004', studio: 'Revolution Films', cast: 'Kieran O’Brien, Margo Stilley', badgeLabel: '18+ FILM' },
  { title: 'In the Realm of the Senses', year: '1976', studio: 'Oshima Productions', cast: 'Eiko Matsuda, Tatsuya Fuji', badgeLabel: '18+ FILM' },
  { title: 'The Dreamers', year: '2003', studio: 'Recorded Picture Company', cast: 'Michael Pitt, Eva Green, Louis Garrel', badgeLabel: '18+ FILM' },
  { title: 'Young & Beautiful', year: '2013', studio: 'Mandarin Cinéma', cast: 'Marine Vacth, Géraldine Pailhas, Frédéric Pierrot', badgeLabel: '18+ FILM' },
  { title: 'Basic Instinct', year: '1992', studio: 'Carolco Pictures', cast: 'Michael Douglas, Sharon Stone', badgeLabel: '18+ FILM' },
  { title: 'Eyes Wide Shut', year: '1999', studio: 'Warner Bros.', cast: 'Tom Cruise, Nicole Kidman, Sydney Pollack', badgeLabel: '18+ FILM' },
  { title: 'Unfaithful', year: '2002', studio: '20th Century Fox', cast: 'Diane Lane, Richard Gere, Olivier Martinez', badgeLabel: '18+ FILM' },
  { title: 'Y Tu Mamá También', year: '2001', studio: 'Anhelo Producciones', cast: 'Maribel Verdú, Gael García Bernal, Diego Luna', badgeLabel: '18+ FILM' },
  { title: 'Emmanuelle', year: '1974', studio: 'Trinacra Films', cast: 'Sylvia Kristel, Alain Cuny, Marika Green', badgeLabel: '18+ FILM' },
  { title: 'Belle de Jour', year: '1967', studio: 'Paris Film Production', cast: 'Catherine Deneuve, Jean Sorel, Michel Piccoli', badgeLabel: '18+ FILM' },
  { title: 'Crash', year: '1996', studio: 'Alliance Communications', cast: 'James Spader, Holly Hunter, Elias Koteas', badgeLabel: '18+ FILM' },
  { title: 'Wild Things', year: '1998', studio: 'Mandalay Entertainment', cast: 'Kevin Bacon, Matt Dillon, Neve Campbell, Denise Richards', badgeLabel: '18+ FILM' },
  { title: 'Bound', year: '1996', studio: 'Dino De Laurentiis', cast: 'Jennifer Tilly, Gina Gershon, Joe Pantoliano', badgeLabel: '18+ FILM' },
  { title: 'Chloe', year: '2009', studio: 'StudioCanal', cast: 'Julianne Moore, Liam Neeson, Amanda Seyfried', badgeLabel: '18+ FILM' },
  { title: 'Below Her Mouth', year: '2016', studio: 'Serendipity Point Films', cast: 'Erika Linder, Natalie Krill', badgeLabel: '18+ FILM' },
  { title: 'Lie with Me', year: '2005', studio: 'Conquistador Pictures', cast: 'Lauren Lee Smith, Eric Balfour', badgeLabel: '18+ FILM' },
  { title: 'Sanctuary', year: '2022', studio: 'Neon', cast: 'Margaret Qualley, Christopher Abbott', badgeLabel: '18+ FILM' },
  { title: 'Mektoub, My Love: Canto Uno', year: '2017', studio: 'Quat’sous Films', cast: 'Shaïn Boumedine, Ophélie Bau', badgeLabel: '18+ FILM' },
];

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  cacheControl = 'no-store'
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(payload));
}

function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(xff) && xff[0]) {
    return xff[0].split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipRateBuckets.get(ip) || []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    ipRateBuckets.set(ip, recent);
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  ipRateBuckets.set(ip, recent);

  if (ipRateBuckets.size > 500) {
    for (const [key, timestamps] of ipRateBuckets.entries()) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
        ipRateBuckets.delete(key);
      }
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

function getCached(key: string): AdultSearchPayload | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key: string, value: AdultSearchPayload): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of responseCache.entries()) {
      if (v.expiresAt <= now) responseCache.delete(k);
    }
    while (responseCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = responseCache.keys().next().value;
      if (!oldestKey) break;
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value,
  });
}

function sanitizeQuery(raw: string, fallback = 'all'): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

function sanitizeHttpsUrl(raw: unknown, allowedHostSuffix?: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    if (
      allowedHostSuffix &&
      parsed.hostname !== allowedHostSuffix &&
      !parsed.hostname.endsWith(`.${allowedHostSuffix}`)
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeImageHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    const ok = ALLOWED_IMAGE_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    if (!ok) return '';
    if (host === 'm.media-amazon.com' && parsed.pathname.endsWith('_V1_.jpg')) {
      parsed.pathname = parsed.pathname.replace(/_V1_\.jpg$/, '_V1_UX420_.jpg');
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeFilmEmbedUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    if (!ALLOWED_FILM_EMBED_HOSTS.has(parsed.hostname.toLowerCase())) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function isHentaiMetadata(title: string, keywords: string, queryHint: string): boolean {
  if (queryHint.toLowerCase().includes('hentai')) return true;
  return /\bhentai\b/i.test(title) || /\bhentai\b/i.test(keywords);
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ZeostreamWeb/1.0 (+https://zeostream.app)',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { status: resp.status, data: null };
    }
    const data = (await resp.json()) as T;
    return { status: resp.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Eporner Clips & Full Vivamax/Pinoy Streams ----------

async function fetchFromEporner(params: {
  query: string;
  page: number;
  perPage: number;
  thumbsize: string;
  order: string;
  gay: number;
  lq: number;
  forceHentai?: boolean;
  badgeLabel?: string;
}): Promise<AdultSearchPayload> {
  const upstreamUrl = new URL(EPORNER_SEARCH_ENDPOINT);
  upstreamUrl.searchParams.set('query', params.query);
  upstreamUrl.searchParams.set('per_page', String(params.perPage));
  upstreamUrl.searchParams.set('page', String(params.page));
  upstreamUrl.searchParams.set('thumbsize', params.thumbsize);
  upstreamUrl.searchParams.set('order', params.order);
  upstreamUrl.searchParams.set('gay', String(params.gay));
  upstreamUrl.searchParams.set('lq', String(params.lq));
  upstreamUrl.searchParams.set('format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const resp = await fetch(upstreamUrl.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ZeostreamWeb/1.0 (+https://zeostream.app)',
      },
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        ok: false,
        count: 0,
        total_count: 0,
        total_pages: 0,
        page: params.page,
        per_page: params.perPage,
        videos: [],
        message: `Upstream catalog responded with status ${resp.status}.`,
      };
    }

    const raw = (await resp.json()) as {
      count?: number;
      total_count?: number;
      total_pages?: number;
      page?: number;
      per_page?: number;
      videos?: Array<Record<string, unknown>>;
    };

    const rawVideos = Array.isArray(raw.videos) ? raw.videos : [];
    const videos: SanitizedAdultVideo[] = [];

    for (const entry of rawVideos) {
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      const title = typeof entry.title === 'string' ? entry.title.trim() : '';
      if (!id || !title) continue;

      const keywords = typeof entry.keywords === 'string' ? entry.keywords : '';
      const embedCandidate =
        sanitizeHttpsUrl(entry.embed, 'eporner.com') ||
        `https://www.eporner.com/embed/${encodeURIComponent(id)}/`;

      const thumbObj =
        entry.default_thumb && typeof entry.default_thumb === 'object'
          ? (entry.default_thumb as Record<string, unknown>)
          : {};
      const thumbSrc = sanitizeHttpsUrl(thumbObj.src, 'eporner.com');

      const rawViews = Number(entry.views);
      const rawLengthSec = Number(entry.length_sec);

      videos.push({
        id,
        title,
        keywords,
        views: Number.isFinite(rawViews) && rawViews >= 0 ? rawViews : 0,
        rate: typeof entry.rate === 'string' ? entry.rate : String(entry.rate ?? '0.00'),
        url: sanitizeHttpsUrl(entry.url, 'eporner.com'),
        added: typeof entry.added === 'string' ? entry.added : undefined,
        length_sec: Number.isFinite(rawLengthSec) && rawLengthSec >= 0 ? rawLengthSec : 0,
        length_min:
          typeof entry.length_min === 'string' && entry.length_min.trim()
            ? entry.length_min.trim()
            : '0:00',
        embed: embedCandidate,
        default_thumb: {
          size: typeof thumbObj.size === 'string' ? thumbObj.size : 'big',
          width: typeof thumbObj.width === 'number' ? thumbObj.width : undefined,
          height: typeof thumbObj.height === 'number' ? thumbObj.height : undefined,
          src: thumbSrc,
        },
        isHentai: Boolean(params.forceHentai || isHentaiMetadata(title, keywords, params.query)),
        mediaKind: 'clip',
        badgeLabel: params.badgeLabel,
      });
    }

    return {
      ok: true,
      count: videos.length,
      total_count: Number(raw.total_count) || videos.length,
      total_pages: Number(raw.total_pages) || (videos.length > 0 ? 1 : 0),
      page: Number(raw.page) || params.page,
      per_page: Number(raw.per_page) || params.perPage,
      videos,
      cached: false,
      source: 'eporner',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPlayableVivamaxStreams(params: {
  query: string;
  page: number;
  perPage: number;
  order: string;
}): Promise<{ videos: SanitizedAdultVideo[]; totalCount: number; totalPages: number }> {
  const qNorm = normalizeText(params.query);
  const isDefaultVmx = !qNorm || qNorm === 'vivamax' || qNorm === 'vmx' || qNorm === 'all';

  if (!isDefaultVmx) {
    // Live targeted Vivamax + Tagalog + general query so searches find playable streams reliably
    const [vmxRes, directRes] = await Promise.allSettled([
      fetchFromEporner({
        query: `vivamax ${params.query}`.trim(),
        page: params.page,
        perPage: Math.min(20, params.perPage),
        thumbsize: 'big',
        order: params.order,
        gay: 0,
        lq: 1,
        badgeLabel: 'VMX STREAM',
      }),
      fetchFromEporner({
        query: params.query,
        page: params.page,
        perPage: Math.min(12, params.perPage),
        thumbsize: 'big',
        order: params.order,
        gay: 0,
        lq: 1,
        badgeLabel: 'PINOY 18+',
      }),
    ]);

    const vmxList = vmxRes.status === 'fulfilled' && vmxRes.value.ok ? vmxRes.value.videos : [];
    const dirList = directRes.status === 'fulfilled' && directRes.value.ok ? directRes.value.videos : [];
    const seen = new Set<string>();
    const combined: SanitizedAdultVideo[] = [];

    for (const v of [...vmxList, ...dirList]) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      const isVmxTitle = /\b(vivamax|vmx|tagalog|pinay|pinoy)\b/i.test(`${v.title} ${v.keywords}`);
      if (!isVmxTitle && vmxList.length >= 4) continue;
      combined.push({
        ...v,
        badgeLabel: isVmxTitle ? (v.length_sec >= 1500 ? 'VMX FULL' : 'VMX') : '18+ STREAM',
      });
    }

    return {
      videos: combined.slice(0, params.perPage),
      totalCount: combined.length,
      totalPages: Math.max(
        vmxRes.status === 'fulfilled' ? vmxRes.value.total_pages : 1,
        1
      ),
    };
  }

  // Default Vivamax browse: prioritize full-length Vivamax & Pinoy 18+ streams (>= 12 min), blended cleanly
  const effectiveOrder = params.order === 'top-weekly' || params.order === 'most-popular' ? params.order : 'longest';
  const [vmxRes, pinayMovieRes, tagalogRes] = await Promise.allSettled([
    fetchFromEporner({
      query: 'vivamax',
      page: params.page,
      perPage: 24,
      thumbsize: 'big',
      order: effectiveOrder,
      gay: 0,
      lq: 1,
      badgeLabel: 'VMX',
    }),
    fetchFromEporner({
      query: 'pinay movie',
      page: params.page,
      perPage: 12,
      thumbsize: 'big',
      order: 'longest',
      gay: 0,
      lq: 1,
      badgeLabel: 'PINOY FILM',
    }),
    fetchFromEporner({
      query: 'tagalog',
      page: params.page,
      perPage: 12,
      thumbsize: 'big',
      order: 'longest',
      gay: 0,
      lq: 1,
      badgeLabel: 'TAGALOG 18+',
    }),
  ]);

  const vmxVideos = vmxRes.status === 'fulfilled' && vmxRes.value.ok ? vmxRes.value.videos : [];
  const pinayVideos =
    pinayMovieRes.status === 'fulfilled' && pinayMovieRes.value.ok ? pinayMovieRes.value.videos : [];
  const tagalogVideos =
    tagalogRes.status === 'fulfilled' && tagalogRes.value.ok ? tagalogRes.value.videos : [];

  const seen = new Set<string>();
  const combined: SanitizedAdultVideo[] = [];

  for (const v of [...vmxVideos, ...pinayVideos, ...tagalogVideos]) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    const isFull = v.length_sec >= 1500;
    combined.push({
      ...v,
      badgeLabel: isFull ? 'VMX FULL' : v.badgeLabel || 'VMX',
    });
  }

  // Prefer longer/full-movie streams first when browsing, while honoring explicit rating/date sorts
  if (params.order === 'longest') {
    combined.sort((a, b) => (b.length_sec || 0) - (a.length_sec || 0));
  } else if (params.order === 'top-rated') {
    combined.sort((a, b) => Number(b.rate || 0) - Number(a.rate || 0));
  }

  const totalCount =
    (vmxRes.status === 'fulfilled' ? vmxRes.value.total_count : 0) +
    (pinayMovieRes.status === 'fulfilled' ? pinayMovieRes.value.total_count : 0);
  const totalPages = Math.max(
    1,
    vmxRes.status === 'fulfilled' ? vmxRes.value.total_pages : 1
  );

  return {
    videos: combined.slice(0, params.perPage),
    totalCount: Math.max(totalCount, combined.length),
    totalPages,
  };
}

async function fetchAdultCatalog(params: {
  query: string;
  page: number;
  perPage: number;
  thumbsize: string;
  order: string;
  gay: number;
  lq: number;
}): Promise<AdultSearchPayload> {
  if (params.query.toLowerCase() !== 'all') {
    return fetchFromEporner(params);
  }

  // When browsing "All", fetch both general 18+ and Hentai streams in parallel and interleave cleanly.
  const hentaiPerPage = Math.max(2, Math.round(params.perPage / 3));
  const generalPerPage = Math.max(4, params.perPage - hentaiPerPage);

  const [generalSettled, hentaiSettled] = await Promise.allSettled([
    fetchFromEporner({ ...params, query: 'all', perPage: generalPerPage, forceHentai: false }),
    fetchFromEporner({ ...params, query: 'hentai', perPage: hentaiPerPage, forceHentai: true }),
  ]);

  const general =
    generalSettled.status === 'fulfilled' && generalSettled.value.ok ? generalSettled.value : null;
  const hentai =
    hentaiSettled.status === 'fulfilled' && hentaiSettled.value.ok ? hentaiSettled.value : null;

  if (!general && !hentai) {
    if (generalSettled.status === 'fulfilled') return generalSettled.value;
    if (hentaiSettled.status === 'fulfilled') return hentaiSettled.value;
    throw generalSettled.reason;
  }

  const generalList = general?.videos || [];
  const hentaiList = hentai?.videos || [];
  const seenIds = new Set<string>();
  const merged: SanitizedAdultVideo[] = [];

  let gIdx = 0;
  let hIdx = 0;
  while (
    merged.length < params.perPage &&
    (gIdx < generalList.length || hIdx < hentaiList.length)
  ) {
    for (let i = 0; i < 2 && gIdx < generalList.length && merged.length < params.perPage; i += 1) {
      const item = generalList[gIdx++];
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        merged.push(item);
      }
    }
    if (hIdx < hentaiList.length && merged.length < params.perPage) {
      const item = hentaiList[hIdx++];
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        merged.push(item);
      }
    }
  }

  return {
    ok: true,
    count: merged.length,
    total_count: (general?.total_count || 0) + (hentai?.total_count || 0) || merged.length,
    total_pages: Math.max(general?.total_pages || 0, hentai?.total_pages || 0) || (merged.length > 0 ? 1 : 0),
    page: params.page,
    per_page: params.perPage,
    videos: merged,
    cached: false,
    source: 'eporner',
  };
}

// ---------- 18+ Feature Films (Verified Playable Only) ----------

function normalizeText(value: string): string {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function titleSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (nb.startsWith(na) || na.startsWith(nb)) return 80;
  const wa = na.split(' ').filter(Boolean);
  const wb = new Set(nb.split(' ').filter(Boolean));
  if (wa.length === 0 || wb.size === 0) return 0;
  let overlap = 0;
  for (const w of wa) {
    if (wb.has(w)) overlap += 1;
  }
  return Math.round((overlap / Math.max(wa.length, wb.size)) * 60);
}

function countCastTokenMatches(seedCast: string, imdbStars: string): number {
  const starNorm = normalizeText(imdbStars);
  if (!seedCast || !starNorm) return 0;
  const cleanCast = seedCast.replace(/\([^)]*\)/g, ' ');
  const names = cleanCast
    .split(/[,;/]+/)
    .map((s) => normalizeText(s))
    .filter((s) => s.length >= 4);
  let hits = 0;
  for (const person of names) {
    const parts = person.split(' ').filter((p) => p.length >= 3);
    if (parts.length >= 2 && parts.every((p) => starNorm.includes(p))) {
      hits += 1;
    } else if (parts.length === 1 && starNorm.includes(parts[0])) {
      hits += 1;
    }
  }
  return hits;
}

function cleanWikitextCell(cell: string): string {
  return cell
    .replace(/^\|\s*/, '')
    .replace(/^[^|\n]*style\s*=\s*"[^"]*"\s*\|\s*/i, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/>]*\/>/gi, '')
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTmdbAuth(): { apiKey: string; readToken: string } {
  return {
    apiKey: String(process.env.TMDB_API_KEY || '').trim(),
    readToken: String(process.env.TMDB_READ_TOKEN || '').trim(),
  };
}

async function fetchTmdbJson<T>(pathAndQuery: string): Promise<T | null> {
  const { apiKey, readToken } = getTmdbAuth();
  if (!apiKey && !readToken) return null;
  const url = new URL(`${TMDB_API_BASE}${pathAndQuery.startsWith('/') ? '' : '/'}${pathAndQuery}`);
  const headers: Record<string, string> = {};
  if (readToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else if (apiKey) {
    url.searchParams.set('api_key', apiKey);
  }
  const { data } = await fetchJsonWithTimeout<T>(url.toString(), FILM_FETCH_TIMEOUT_MS, headers);
  return data;
}

async function fetchVmxWikiSeedList(): Promise<FilmSeedEntry[]> {
  if (vmxIndexCache && vmxIndexCache.expiresAt > Date.now()) {
    return vmxIndexCache.items;
  }
  if (vmxIndexInFlight) {
    return vmxIndexInFlight;
  }

  vmxIndexInFlight = (async () => {
    const { data } = await fetchJsonWithTimeout<{
      parse?: { wikitext?: Record<string, string> };
    }>(WIKI_VMX_ENDPOINT, FETCH_TIMEOUT_MS);

    const rawWikitext = data?.parse?.wikitext?.['*'] || '';
    if (!rawWikitext) {
      return [];
    }

    const moviesSection = rawWikitext.split(/==\s*Original\s+series\s*==/i)[0] || rawWikitext;
    let currentYear = '2024';
    const byYear = new Map<string, FilmSeedEntry[]>();
    const seenKeys = new Set<string>();

    for (const block of moviesSection.split(/\n\|-/)) {
      const yearHeadingMatch = block.match(/={3,4}\s*(\d{4})\s*={3,4}/);
      const lines = block.split('\n').map((l) => l.trim());
      const cells = lines.filter(
        (l) => l.startsWith('|') && !l.startsWith('|}') && !l.startsWith('|+')
      );

      const titleIdx = cells.findIndex((c) => /^\|\s*''[^']/.test(c));
      if (titleIdx >= 0) {
        const title = cleanWikitextCell(cells[titleIdx]);
        const studio = cleanWikitextCell(cells[titleIdx + 1] || '') || 'Vivamax';
        const cast = cleanWikitextCell(cells[titleIdx + 2] || '');

        if (title && title.length >= 2) {
          const dedupeKey = `${normalizeText(title)}::${currentYear}`;
          if (!seenKeys.has(dedupeKey)) {
            seenKeys.add(dedupeKey);
            const list = byYear.get(currentYear) || [];
            const isVivaOne = /viva one/i.test(studio);
            list.push({
              title,
              year: currentYear,
              studio,
              cast,
              badgeLabel: isVivaOne ? 'VIVA' : 'VMX',
            });
            byYear.set(currentYear, list);
          }
        }
      }

      const allYearMatches = [...block.matchAll(/={3,4}\s*(\d{4})\s*={3,4}/g)];
      if (allYearMatches.length > 0) {
        currentYear = allYearMatches[allYearMatches.length - 1][1];
      } else if (yearHeadingMatch) {
        currentYear = yearHeadingMatch[1];
      }
    }

    const yearsDesc = [...byYear.keys()].sort((a, b) => Number(b) - Number(a));
    const ordered: FilmSeedEntry[] = [];
    for (const yr of yearsDesc) {
      const yearList = byYear.get(yr) || [];
      ordered.push(...yearList.slice().reverse());
    }

    if (ordered.length > 0) {
      vmxIndexCache = {
        expiresAt: Date.now() + FILM_INDEX_TTL_MS,
        items: ordered,
      };
    }
    return ordered;
  })();

  try {
    return await vmxIndexInFlight;
  } finally {
    vmxIndexInFlight = null;
  }
}

interface ImdbSuggestItem {
  id?: string;
  l?: string;
  qid?: string;
  q?: string;
  y?: number;
  s?: string;
  i?: { imageUrl?: string };
}

interface CinemetaMovieMeta {
  id?: string;
  imdb_id?: string;
  moviedb_id?: number;
  name?: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
  year?: string | number;
  imdbRating?: string;
  runtime?: string;
  genres?: string[];
  cast?: string[];
  director?: string[];
}

function parseRuntimeMinutes(rawRuntime: string | undefined): { label: string; sec: number } {
  const str = String(rawRuntime || '').trim();
  const minMatch = str.match(/(\d+)\s*min/i);
  if (minMatch) {
    const mins = Math.min(600, Math.max(1, Number(minMatch[1])));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return {
      label: hrs > 0 ? `${hrs}h ${String(rem).padStart(2, '0')}m` : `${mins}m`,
      sec: mins * 60,
    };
  }
  return { label: 'Feature Film', sec: 5400 };
}

function buildPrimaryFilmEmbedUrl(tmdbId?: number): string {
  if (tmdbId && Number.isSafeInteger(tmdbId) && tmdbId > 0) {
    return sanitizeFilmEmbedUrl(`https://embed.vidrift.net/embed/movie/${tmdbId}`);
  }
  return '';
}

async function verifyVidriftPlayable(tmdbId?: number): Promise<boolean> {
  if (!tmdbId || !Number.isSafeInteger(tmdbId) || tmdbId <= 0) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FILM_FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(`https://embed.vidrift.net/embed/movie/${tmdbId}`, {
      headers: {
        'User-Agent': 'ZeostreamWeb/1.0 (+https://zeostream.app)',
      },
      signal: controller.signal,
    });
    if (resp.status === 404 || resp.status >= 500) {
      return false;
    }
    if (resp.ok) {
      const body = await resp.text();
      if (/no\s+tmdb\s+mapping|not\s+found|no\s+source|unavailable/i.test(body)) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

function setFilmMetaCached(key: string, item: SanitizedAdultVideo | null): void {
  if (filmMetaCache.size >= MAX_FILM_META_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of filmMetaCache.entries()) {
      if (v.expiresAt <= now) filmMetaCache.delete(k);
    }
    while (filmMetaCache.size >= MAX_FILM_META_ENTRIES) {
      const oldest = filmMetaCache.keys().next().value;
      if (!oldest) break;
      filmMetaCache.delete(oldest);
    }
  }
  filmMetaCache.set(key, {
    expiresAt: Date.now() + FILM_META_TTL_MS,
    item,
  });
}

async function resolveFilmSeed(seed: FilmSeedEntry): Promise<SanitizedAdultVideo | null> {
  const cacheKey = `${normalizeText(seed.title)}::${seed.year || ''}::${seed.imdbId || ''}::${seed.tmdbId || ''}`;
  const cached = filmMetaCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.item;
  }

  let imdbId = seed.imdbId && /^tt\d{5,}$/.test(seed.imdbId) ? seed.imdbId : '';
  let tmdbId =
    seed.tmdbId && Number.isSafeInteger(seed.tmdbId) && seed.tmdbId > 0 ? seed.tmdbId : undefined;
  let imdbPoster = '';
  let imdbTitle = '';
  let imdbYear = '';
  let imdbCast = '';

  if (!imdbId && !tmdbId) {
    const firstCharMatch = seed.title.toLowerCase().match(/[a-z0-9]/);
    const firstChar = firstCharMatch ? firstCharMatch[0] : 'a';
    const suggestUrl = `${IMDB_SUGGEST_BASE}/${firstChar}/${encodeURIComponent(seed.title)}.json`;
    const { data } = await fetchJsonWithTimeout<{ d?: ImdbSuggestItem[] }>(
      suggestUrl,
      FILM_FETCH_TIMEOUT_MS
    );
    const candidates = (Array.isArray(data?.d) ? data.d : []).filter(
      (x) =>
        typeof x?.id === 'string' &&
        /^tt\d{5,}$/.test(x.id) &&
        (!x.qid || x.qid === 'movie' || x.qid === 'tvMovie')
    );

    const seedYearNum = Number(seed.year);
    let bestCandidate: ImdbSuggestItem | null = null;
    let bestScore = -1;

    for (const cand of candidates) {
      const candTitle = String(cand.l || '').trim();
      const sim = titleSimilarity(seed.title, candTitle);
      const castHits = countCastTokenMatches(seed.cast, String(cand.s || ''));
      const candYear = Number(cand.y);
      const hasYear = Number.isFinite(candYear) && candYear > 1900;
      const hasSeedYear = Number.isFinite(seedYearNum) && seedYearNum > 1900;
      const yearDiff = hasYear && hasSeedYear ? Math.abs(candYear - seedYearNum) : 0;

      if (hasYear && hasSeedYear && yearDiff > 2) continue;

      const isValidMatch =
        (castHits >= 1 && (!hasYear || !hasSeedYear || yearDiff <= 1)) ||
        (sim >= 80 && (!hasYear || !hasSeedYear || yearDiff <= 2)) ||
        (sim >= 50 && hasYear && hasSeedYear && yearDiff <= 1);

      if (!isValidMatch) continue;

      const yearBonus = hasYear && hasSeedYear ? (yearDiff === 0 ? 35 : yearDiff === 1 ? 20 : 0) : 0;
      const total = sim + castHits * 60 + yearBonus + (cand.i?.imageUrl ? 10 : 0);
      if (total > bestScore) {
        bestScore = total;
        bestCandidate = cand;
      }
    }

    if (bestCandidate?.id) {
      imdbId = bestCandidate.id;
      imdbTitle = String(bestCandidate.l || '').trim();
      imdbYear = bestCandidate.y ? String(bestCandidate.y) : '';
      imdbCast = String(bestCandidate.s || '').trim();
      imdbPoster = sanitizeImageHttpsUrl(bestCandidate.i?.imageUrl);
    }
  }

  let cinemetaMeta: CinemetaMovieMeta | null = null;
  if (imdbId) {
    const { data } = await fetchJsonWithTimeout<{ meta?: CinemetaMovieMeta }>(
      `${CINEMETA_MOVIE_BASE}/${encodeURIComponent(imdbId)}.json`,
      FILM_FETCH_TIMEOUT_MS
    );
    if (data?.meta) {
      cinemetaMeta = data.meta;
      if (!tmdbId && Number.isSafeInteger(Number(data.meta.moviedb_id)) && Number(data.meta.moviedb_id) > 0) {
        tmdbId = Number(data.meta.moviedb_id);
      }
    }
  }

  // Verify the movie actually has playable streams on VidRift before surfacing it
  const isPlayable = await verifyVidriftPlayable(tmdbId);
  if (!isPlayable) {
    setFilmMetaCached(cacheKey, null);
    return null;
  }

  const embed = buildPrimaryFilmEmbedUrl(tmdbId);
  if (!embed) {
    setFilmMetaCached(cacheKey, null);
    return null;
  }

  const poster =
    sanitizeImageHttpsUrl(seed.poster) ||
    sanitizeImageHttpsUrl(cinemetaMeta?.poster) ||
    imdbPoster ||
    (imdbId ? sanitizeImageHttpsUrl(`https://images.metahub.space/poster/medium/${imdbId}/img`) : '');

  const backdrop =
    sanitizeImageHttpsUrl(seed.backdrop) ||
    sanitizeImageHttpsUrl(cinemetaMeta?.background) ||
    poster;

  const finalTitle = seed.title || cinemetaMeta?.name || imdbTitle;
  const finalYear =
    seed.year ||
    (cinemetaMeta?.releaseInfo ? String(cinemetaMeta.releaseInfo).slice(0, 4) : '') ||
    (cinemetaMeta?.year ? String(cinemetaMeta.year).slice(0, 4) : '') ||
    imdbYear;
  const genresList = Array.isArray(cinemetaMeta?.genres)
    ? cinemetaMeta.genres.filter((g) => typeof g === 'string' && g.trim()).slice(0, 4)
    : [];
  const genres = seed.genres || genresList.join(', ') || 'Drama, 18+';
  const castFromCinemeta = Array.isArray(cinemetaMeta?.cast)
    ? cinemetaMeta.cast.filter((c) => typeof c === 'string' && c.trim()).slice(0, 6).join(', ')
    : '';
  const cast = seed.cast || castFromCinemeta || imdbCast;
  const synopsis =
    seed.synopsis ||
    (typeof cinemetaMeta?.description === 'string' ? cinemetaMeta.description.trim() : '') ||
    (cast ? `Starring ${cast}.` : '18+ feature film.');
  const rateRaw = seed.rate || (cinemetaMeta?.imdbRating ? String(cinemetaMeta.imdbRating).trim() : '');
  const rateNum = Number(rateRaw);
  const rate = Number.isFinite(rateNum) && rateNum > 0 ? rateNum.toFixed(1) : '18+';
  const runtimeInfo = parseRuntimeMinutes(seed.runtime || cinemetaMeta?.runtime);

  const keywordParts = [seed.badgeLabel, finalYear, genres, seed.studio]
    .filter(Boolean)
    .join(', ');

  const resolved: SanitizedAdultVideo = {
    id: imdbId || `tmdb-${tmdbId}`,
    title: finalTitle,
    keywords: keywordParts,
    views: 0,
    rate,
    url: imdbId ? `https://www.imdb.com/title/${imdbId}/` : '',
    added: finalYear || undefined,
    length_sec: runtimeInfo.sec,
    length_min: runtimeInfo.label,
    embed,
    default_thumb: {
      size: 'big',
      src: poster,
    },
    isHentai: false,
    mediaKind: 'film',
    tmdbId,
    imdbId: imdbId || undefined,
    year: finalYear || undefined,
    genres,
    synopsis,
    cast: cast || undefined,
    studio: seed.studio || undefined,
    badgeLabel: seed.badgeLabel,
    poster: poster || undefined,
    backdrop: backdrop || undefined,
  };

  setFilmMetaCached(cacheKey, resolved);
  return resolved;
}

async function resolveSeedsWithPool(
  seeds: FilmSeedEntry[],
  maxWanted: number,
  concurrency = 8
): Promise<SanitizedAdultVideo[]> {
  const results: Array<SanitizedAdultVideo | null> = new Array(seeds.length).fill(null);
  let cursor = 0;
  let validCount = 0;

  async function worker(): Promise<void> {
    while (cursor < seeds.length && validCount < maxWanted) {
      const idx = cursor++;
      const resolved = await resolveFilmSeed(seeds[idx]);
      if (resolved) {
        results[idx] = resolved;
        validCount += 1;
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, seeds.length) }, () => worker());
  await Promise.all(workers);

  const output: SanitizedAdultVideo[] = [];
  const seen = new Set<string>();
  for (const item of results) {
    if (!item) continue;
    const dedupe = item.imdbId || (item.tmdbId ? `tmdb-${item.tmdbId}` : item.id);
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    output.push(item);
    if (output.length >= maxWanted) break;
  }
  return output;
}

async function searchLiveFilms(query: string): Promise<FilmSeedEntry[]> {
  const seeds: FilmSeedEntry[] = [];
  const seen = new Set<string>();

  const tmdbSearch = await fetchTmdbJson<{
    results?: Array<{
      id?: number;
      title?: string;
      release_date?: string;
      poster_path?: string;
      backdrop_path?: string;
      overview?: string;
      vote_average?: number;
      adult?: boolean;
    }>;
  }>(`/search/movie?query=${encodeURIComponent(query)}&include_adult=true&language=en-US&page=1`);

  if (Array.isArray(tmdbSearch?.results)) {
    for (const r of tmdbSearch.results.slice(0, 12)) {
      if (!r?.id || !r?.title) continue;
      const yr = String(r.release_date || '').slice(0, 4);
      const key = `${normalizeText(r.title)}::${yr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      seeds.push({
        title: r.title,
        year: yr,
        studio: r.adult ? 'TMDB 18+' : 'Feature Film',
        cast: '',
        badgeLabel: r.adult ? '18+ FILM' : 'FILM',
        tmdbId: r.id,
        poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : undefined,
        backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : undefined,
        synopsis: r.overview || '',
        rate: r.vote_average ? String(r.vote_average.toFixed(1)) : undefined,
      });
    }
  }

  const firstCharMatch = query.toLowerCase().match(/[a-z0-9]/);
  const firstChar = firstCharMatch ? firstCharMatch[0] : 'a';

  const [imdbRes, cmRes] = await Promise.allSettled([
    fetchJsonWithTimeout<{ d?: ImdbSuggestItem[] }>(
      `${IMDB_SUGGEST_BASE}/${firstChar}/${encodeURIComponent(query)}.json`,
      FILM_FETCH_TIMEOUT_MS
    ),
    fetchJsonWithTimeout<{
      metas?: Array<{
        id?: string;
        name?: string;
        poster?: string;
        releaseInfo?: string;
      }>;
    }>(`${CINEMETA_SEARCH_URL}${encodeURIComponent(query)}.json`, FILM_FETCH_TIMEOUT_MS),
  ]);

  if (imdbRes.status === 'fulfilled' && Array.isArray(imdbRes.value.data?.d)) {
    for (const item of imdbRes.value.data.d) {
      if (!item?.id || !/^tt\d{5,}$/.test(item.id) || !item.l) continue;
      if (item.qid && item.qid !== 'movie' && item.qid !== 'tvMovie') continue;
      const yr = item.y ? String(item.y) : '';
      const key = `${normalizeText(item.l)}::${yr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      seeds.push({
        title: item.l,
        year: yr,
        studio: 'Feature Film',
        cast: item.s || '',
        badgeLabel: '18+ FILM',
        imdbId: item.id,
        poster: item.i?.imageUrl,
      });
    }
  }

  if (cmRes.status === 'fulfilled' && Array.isArray(cmRes.value.data?.metas)) {
    for (const meta of cmRes.value.data.metas.slice(0, 12)) {
      if (!meta?.id || !/^tt\d{5,}$/.test(meta.id) || !meta.name) continue;
      const yr = String(meta.releaseInfo || '').slice(0, 4);
      const key = `${normalizeText(meta.name)}::${yr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      seeds.push({
        title: meta.name,
        year: yr,
        studio: 'Feature Film',
        cast: '',
        badgeLabel: '18+ FILM',
        imdbId: meta.id,
        poster: meta.poster,
      });
    }
  }

  return seeds;
}

async function fetchTmdbVivamaxSeeds(page: number): Promise<FilmSeedEntry[]> {
  const data = await fetchTmdbJson<{
    results?: Array<{
      id?: number;
      title?: string;
      release_date?: string;
      poster_path?: string;
      backdrop_path?: string;
      overview?: string;
      vote_average?: number;
    }>;
  }>(`/discover/movie?with_companies=151523&include_adult=true&sort_by=release_date.desc&page=${page}`);

  if (!Array.isArray(data?.results)) return [];
  return data.results
    .filter((r) => Boolean(r?.id && r?.title))
    .map((r) => ({
      title: String(r.title),
      year: String(r.release_date || '').slice(0, 4),
      studio: 'Vivamax',
      cast: '',
      badgeLabel: 'VMX',
      tmdbId: Number(r.id),
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : undefined,
      backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : undefined,
      synopsis: r.overview || '',
      rate: r.vote_average ? String(r.vote_average.toFixed(1)) : undefined,
    }));
}

async function fetchTmdbGlobalAdultSeeds(page: number): Promise<FilmSeedEntry[]> {
  const data = await fetchTmdbJson<{
    results?: Array<{
      id?: number;
      title?: string;
      release_date?: string;
      poster_path?: string;
      backdrop_path?: string;
      overview?: string;
      vote_average?: number;
      adult?: boolean;
    }>;
  }>(
    `/discover/movie?include_adult=true&with_genres=18,10749&sort_by=popularity.desc&vote_count.gte=40&page=${page}`
  );
  if (!Array.isArray(data?.results)) return [];
  return data.results
    .filter((r) => Boolean(r?.id && r?.title && r.adult))
    .map((r) => ({
      title: String(r.title),
      year: String(r.release_date || '').slice(0, 4),
      studio: 'TMDB 18+',
      cast: '',
      badgeLabel: '18+ FILM',
      tmdbId: Number(r.id),
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : undefined,
      backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w780${r.backdrop_path}` : undefined,
      synopsis: r.overview || '',
      rate: r.vote_average ? String(r.vote_average.toFixed(1)) : undefined,
    }));
}

async function fetchAdultFilmsCatalog(params: {
  category: string;
  query: string;
  page: number;
  perPage: number;
  order: string;
}): Promise<AdultSearchPayload> {
  const qNorm = normalizeText(params.query);
  const isDefaultCategoryQuery =
    !qNorm || qNorm === 'all' || qNorm === 'vivamax' || qNorm === 'vmx' || qNorm === 'erotic';

  if (params.category === 'vivamax') {
    const vmxWikiSeeds = await fetchVmxWikiSeedList();

    // 1. Fetch verified theatrical Vivamax films (on Page 1 or when searching) + guaranteed-playable Vivamax/Pinoy full streams
    let featureCandidates: FilmSeedEntry[] = [];
    if (isDefaultCategoryQuery) {
      const tmdbVmx = params.page === 1 ? await fetchTmdbVivamaxSeeds(1) : [];
      const seenTitles = new Set<string>();
      for (const s of [...VERIFIED_VMX_FEATURE_SEEDS, ...tmdbVmx, ...vmxWikiSeeds.slice(0, 24)]) {
        const k = normalizeText(s.title);
        if (!seenTitles.has(k)) {
          seenTitles.add(k);
          featureCandidates.push(s);
        }
      }
    } else {
      const seenTitles = new Set<string>();
      for (const seed of [...VERIFIED_VMX_FEATURE_SEEDS, ...vmxWikiSeeds]) {
        const hay = normalizeText(`${seed.title} ${seed.cast} ${seed.studio} ${seed.year}`);
        if (hay.includes(qNorm)) {
          const k = normalizeText(seed.title);
          if (!seenTitles.has(k)) {
            seenTitles.add(k);
            featureCandidates.push(seed);
          }
        }
      }
      if (featureCandidates.length < 4) {
        const live = await searchLiveFilms(params.query);
        for (const s of live) {
          const k = normalizeText(s.title);
          if (!seenTitles.has(k)) {
            seenTitles.add(k);
            featureCandidates.push(s);
          }
        }
      }
    }

    const [verifiedFeatures, playableStreams] = await Promise.all([
      params.page === 1 || !isDefaultCategoryQuery
        ? resolveSeedsWithPool(featureCandidates.slice(0, 14), 8, 8)
        : Promise.resolve([]),
      fetchPlayableVivamaxStreams({
        query: isDefaultCategoryQuery ? 'vivamax' : params.query,
        page: params.page,
        perPage: params.perPage,
        order: params.order,
      }),
    ]);

    const combinedVideos = [...verifiedFeatures, ...playableStreams.videos];

    return {
      ok: true,
      count: combinedVideos.length,
      total_count: verifiedFeatures.length + playableStreams.totalCount,
      total_pages: Math.max(1, playableStreams.totalPages),
      page: params.page,
      per_page: params.perPage,
      videos: combinedVideos,
      cached: false,
      source: 'vivamax-verified+streams',
    };
  }

  // Global 18+ Movies (`category === 'erotic'` or `'all'`) — verified playable only
  const tmdbAdult = isDefaultCategoryQuery ? await fetchTmdbGlobalAdultSeeds(params.page) : [];
  const seen = new Set<string>();
  let combinedSeeds: FilmSeedEntry[] = [];

  for (const s of [...GLOBAL_EROTIC_FILM_SEEDS, ...tmdbAdult]) {
    const k = normalizeText(s.title);
    if (!seen.has(k)) {
      seen.add(k);
      combinedSeeds.push(s);
    }
  }

  if (!isDefaultCategoryQuery) {
    const vmxWikiSeeds = await fetchVmxWikiSeedList();
    const localPool = [...GLOBAL_EROTIC_FILM_SEEDS, ...vmxWikiSeeds];
    const localMatches: FilmSeedEntry[] = [];
    const seenSearch = new Set<string>();
    for (const seed of localPool) {
      const hay = normalizeText(`${seed.title} ${seed.cast} ${seed.studio} ${seed.year}`);
      if (hay.includes(qNorm)) {
        const k = `${normalizeText(seed.title)}::${seed.year}`;
        if (!seenSearch.has(k)) {
          seenSearch.add(k);
          localMatches.push(seed);
        }
      }
    }
    const liveSeeds = localMatches.length < 8 ? await searchLiveFilms(params.query) : [];
    const mergedSearch = [...localMatches];
    for (const ls of liveSeeds) {
      const k = `${normalizeText(ls.title)}::${ls.year}`;
      if (!seenSearch.has(k)) {
        seenSearch.add(k);
        mergedSearch.push(ls);
      }
    }
    combinedSeeds = mergedSearch;
  }

  if (params.order === 'latest') {
    combinedSeeds.sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
  } else if (params.order === 'top-rated') {
    combinedSeeds.sort((a, b) => Number(b.rate || 0) - Number(a.rate || 0));
  }

  const totalSeedCount = combinedSeeds.length;
  const totalPages = Math.max(1, Math.ceil(totalSeedCount / params.perPage));
  const safePage = Math.min(params.page, totalPages);
  const startIdx = (safePage - 1) * params.perPage;
  const sliceCandidates = combinedSeeds.slice(startIdx, startIdx + params.perPage + 12);

  let hydrated = await resolveSeedsWithPool(sliceCandidates, params.perPage, 8);

  if (params.order === 'top-rated') {
    hydrated = hydrated.slice().sort((a, b) => Number(b.rate || 0) - Number(a.rate || 0));
  } else if (params.order === 'longest') {
    hydrated = hydrated.slice().sort((a, b) => (b.length_sec || 0) - (a.length_sec || 0));
  }

  return {
    ok: true,
    count: hydrated.length,
    total_count: totalSeedCount,
    total_pages: totalPages,
    page: safePage,
    per_page: params.perPage,
    videos: hydrated,
    cached: false,
    source: getTmdbAuth().apiKey || getTmdbAuth().readToken ? 'tmdb+verified' : 'cinemeta+verified',
  };
}

// ---------- Request Router ----------

export async function handleAdultApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, {
      ok: false,
      count: 0,
      total_count: 0,
      total_pages: 0,
      page: 1,
      per_page: 24,
      videos: [],
      message: 'Method not allowed.',
    });
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const segments = parsedUrl.pathname
    .replace(/^\/api\/adult\/?/, '')
    .split('/')
    .filter(Boolean);
  const action = (segments[0] || 'search').toLowerCase();

  if (action !== 'search' && action !== 'films') {
    sendJson(res, 404, {
      ok: false,
      count: 0,
      total_count: 0,
      total_pages: 0,
      page: 1,
      per_page: 24,
      videos: [],
      message: 'Unknown 18+ endpoint.',
    });
    return;
  }

  const rate = checkRateLimit(getClientIp(req));
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    sendJson(res, 429, {
      ok: false,
      count: 0,
      total_count: 0,
      total_pages: 0,
      page: 1,
      per_page: 24,
      videos: [],
      message: `Too many requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
    });
    return;
  }

  const rawOrder = (parsedUrl.searchParams.get('order') || 'top-weekly').trim().toLowerCase();
  const order = ALLOWED_ORDERS.has(rawOrder) ? rawOrder : 'top-weekly';

  const parsedPage = Math.floor(Number(parsedUrl.searchParams.get('page')) || 1);
  const page = Math.min(1000, Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1));

  if (action === 'films') {
    const rawCategory = (parsedUrl.searchParams.get('category') || 'vivamax').trim().toLowerCase();
    const category = ALLOWED_FILM_CATEGORIES.has(rawCategory) ? rawCategory : 'vivamax';
    const query = sanitizeQuery(parsedUrl.searchParams.get('query') || '', '');
    const parsedPerPage = Math.floor(Number(parsedUrl.searchParams.get('per_page')) || 18);
    const perPage = Math.min(24, Math.max(6, Number.isFinite(parsedPerPage) ? parsedPerPage : 18));

    const cacheKey = JSON.stringify({
      v: 2,
      action: 'films',
      category,
      query: query.toLowerCase(),
      page,
      perPage,
      order,
    });
    const cached = getCached(cacheKey);
    if (cached) {
      sendJson(res, 200, { ...cached, cached: true }, 'public, max-age=180');
      return;
    }

    try {
      let pending = inFlightRequests.get(cacheKey);
      if (!pending) {
        pending = fetchAdultFilmsCatalog({ category, query, page, perPage, order });
        inFlightRequests.set(cacheKey, pending);
      }
      const result = await pending;
      inFlightRequests.delete(cacheKey);

      if (result.ok) {
        setCached(cacheKey, result);
        sendJson(res, 200, result, 'public, max-age=180');
        return;
      }
      sendJson(res, 502, result, 'no-store');
    } catch (err) {
      inFlightRequests.delete(cacheKey);
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request timed out while loading 18+ films.'
          : err instanceof Error
            ? err.message.slice(0, 180)
            : 'Unexpected error loading 18+ films.';
      sendJson(res, 502, {
        ok: false,
        count: 0,
        total_count: 0,
        total_pages: 0,
        page,
        per_page: perPage,
        videos: [],
        message,
      });
    }
    return;
  }

  // action === 'search' (Eporner clips & Hentai)
  const query = sanitizeQuery(parsedUrl.searchParams.get('query') || 'all', 'all');
  const rawThumb = (parsedUrl.searchParams.get('thumbsize') || 'big').trim().toLowerCase();
  const thumbsize = ALLOWED_THUMBSIZES.has(rawThumb) ? rawThumb : 'big';

  const parsedPerPage = Math.floor(Number(parsedUrl.searchParams.get('per_page')) || 24);
  const perPage = Math.min(30, Math.max(6, Number.isFinite(parsedPerPage) ? parsedPerPage : 24));

  const gay = parsedUrl.searchParams.get('gay') === '1' ? 1 : 0;
  const lq = parsedUrl.searchParams.get('lq') === '0' ? 0 : 1;

  const cacheKey = JSON.stringify({
    v: 4,
    action: 'search',
    query: query.toLowerCase(),
    page,
    perPage,
    thumbsize,
    order,
    gay,
    lq,
  });
  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(res, 200, { ...cached, cached: true }, 'public, max-age=120');
    return;
  }

  try {
    let pending = inFlightRequests.get(cacheKey);
    if (!pending) {
      pending = fetchAdultCatalog({ query, page, perPage, thumbsize, order, gay, lq });
      inFlightRequests.set(cacheKey, pending);
    }

    const result = await pending;
    inFlightRequests.delete(cacheKey);

    if (result.ok) {
      setCached(cacheKey, result);
      sendJson(res, 200, result, 'public, max-age=120');
      return;
    }

    sendJson(res, 502, result, 'no-store');
  } catch (err) {
    inFlightRequests.delete(cacheKey);
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Request timed out while contacting the video feed.'
        : err instanceof Error
          ? err.message.slice(0, 180)
          : 'Unexpected error loading 18+ video catalog.';
    sendJson(res, 502, {
      ok: false,
      count: 0,
      total_count: 0,
      total_pages: 0,
      page,
      per_page: perPage,
      videos: [],
      message,
    });
  }
}
