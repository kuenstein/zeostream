import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
  KaraokeGenreId,
  KaraokeSearchResponse,
  KaraokeTrack,
} from '../src/types/karaoke.ts';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes short-lived cache for quota efficiency & policy compliance
const MAX_CACHE_ENTRIES = 250;
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 30;

const KARAOKE_GENRES: ReadonlyArray<{
  id: KaraokeGenreId;
  defaultQuery: string;
  relevanceLanguage?: string;
}> = [
  { id: 'opm', defaultQuery: 'OPM Tagalog karaoke with lyrics', relevanceLanguage: 'tl' },
  { id: 'english-pop', defaultQuery: 'pop songs karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'rock', defaultQuery: 'rock karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'kpop', defaultQuery: 'K-pop karaoke romanized lyrics instrumental', relevanceLanguage: 'ko' },
  { id: 'jpop-anime', defaultQuery: 'anime opening J-pop karaoke romaji lyrics', relevanceLanguage: 'ja' },
  { id: 'love-songs', defaultQuery: 'love songs karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'rnb-soul', defaultQuery: 'R&B soul karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'hiphop', defaultQuery: 'hip hop rap karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'country', defaultQuery: 'country songs karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'jazz-blues', defaultQuery: 'jazz blues standards karaoke with lyrics instrumental', relevanceLanguage: 'en' },
  { id: 'duets', defaultQuery: 'duet karaoke with lyrics male female', relevanceLanguage: 'en' },
  { id: 'classics-80s-90s', defaultQuery: '80s 90s classic hits karaoke with lyrics', relevanceLanguage: 'en' },
  { id: 'acoustic-ballads', defaultQuery: 'acoustic karaoke guitar piano with lyrics', relevanceLanguage: 'en' },
  { id: 'trending', defaultQuery: 'popular trending songs karaoke with lyrics 2025 2026', relevanceLanguage: 'en' },
];

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const responseCache = new Map<string, CacheEntry<KaraokeSearchResponse>>();
const inFlightRequests = new Map<string, Promise<KaraokeSearchResponse>>();
const ipRateBuckets = new Map<string, number[]>();
let quotaExhaustedUntilMs = 0;

const ALLOWED_GENRE_IDS = new Set<string>(KARAOKE_GENRES.map((g) => g.id));
const ALLOWED_LANGUAGES = new Set(['en', 'tl', 'ko', 'ja', 'es', 'zh']);

const POSITIVE_KARAOKE_TOKENS = [
  'karaoke',
  'videoke',
  'minus one',
  'minus 1',
  'instrumental',
  'backing track',
  'sing along',
  'sing-along',
  'with lyrics',
  'lyrics on screen',
  'female key',
  'male key',
  'lower key',
  'higher key',
  'acoustic karaoke',
  'piano karaoke',
  'duet karaoke',
  'karafun',
  'sing king',
  'coversph',
  'atomic karaoke',
  'karaokeytv',
  'karaoke version',
  'stings karaoke',
  'cc karaoke',
];

const NEGATIVE_NOISE_PATTERNS = [
  /\bofficial\s+(music\s+)?video\b/i,
  /\bofficial\s+m\/?v\b/i,
  /\bofficial\s+audio\b/i,
  /\breaction\b/i,
  /\breacting\s+to\b/i,
  /\b(guitar|piano|vocal|singing|dance)\s+(tutorial|lesson|coach|tips)\b/i,
  /\bhow\s+to\s+(sing|play)\b/i,
  /\bpodcast\b/i,
  /\binterview\b/i,
  /\bbehind\s+the\s+scenes\b/i,
  /\b(\d+)\s*hours?\s+(loop|mix|nonstop|compilation)\b/i,
  /\bfull\s+album\b/i,
  /\bslowed\s*\+\s*reverb\b/i,
  /\bnightcore\b/i,
  /\b8d\s+audio\b/i,
];

function getYoutubeApiKey(): string {
  return (process.env.YOUTUBE_API_KEY || '').trim();
}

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

function getCachedResponse(key: string): KaraokeSearchResponse | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedResponse(key: string, value: KaraokeSearchResponse): void {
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

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function sanitizeQuery(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function sanitizePageToken(raw: string): string {
  const cleaned = raw.trim().slice(0, 64);
  return /^[a-zA-Z0-9_\-=]+$/.test(cleaned) ? cleaned : '';
}

function parseIsoDurationToSeconds(iso: string | undefined): number | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return undefined;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function formatDuration(totalSec: number | undefined): string | undefined {
  if (totalSec === undefined || !Number.isFinite(totalSec) || totalSec <= 0) return undefined;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = Math.floor(totalSec % 60);
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function scoreKaraokeCandidate(title: string, channelTitle: string, durationSec?: number): number {
  const lowerTitle = title.toLowerCase();
  const lowerChannel = channelTitle.toLowerCase();
  const combined = `${lowerTitle} ${lowerChannel}`;

  let score = 0;

  if (lowerTitle.includes('karaoke') || lowerTitle.includes('videoke')) score += 45;
  if (lowerTitle.includes('instrumental') || lowerTitle.includes('minus one')) score += 20;
  if (lowerTitle.includes('lyrics') || lowerTitle.includes('lyric')) score += 16;
  if (lowerTitle.includes('sing along') || lowerTitle.includes('backing track')) score += 12;

  for (const token of POSITIVE_KARAOKE_TOKENS) {
    if (combined.includes(token)) score += 6;
  }

  if (lowerChannel.includes('karaoke') || lowerChannel.includes('videoke') || lowerChannel.includes('sing king') || lowerChannel.includes('karafun') || lowerChannel.includes('coversph')) {
    score += 30;
  }

  for (const pattern of NEGATIVE_NOISE_PATTERNS) {
    if (pattern.test(title)) {
      score -= 80;
    }
  }

  // Strongly prefer standard single-song karaoke durations (1m15s to 12m)
  if (durationSec !== undefined) {
    if (durationSec < 60) score -= 90; // Shorts / previews
    else if (durationSec >= 90 && durationSec <= 600) score += 15;
    else if (durationSec > 1200) score -= 55; // Long compilations / mixes
  }

  return score;
}

function buildEffectiveYoutubeQuery(rawQuery: string, genreId?: KaraokeGenreId): {
  query: string;
  relevanceLanguage?: string;
} {
  const genre = genreId ? KARAOKE_GENRES.find((g) => g.id === genreId) : undefined;
  let query = sanitizeQuery(rawQuery);

  if (!query && genre) {
    return {
      query: genre.defaultQuery,
      relevanceLanguage: genre.relevanceLanguage,
    };
  }

  if (!query) {
    return {
      query: 'popular karaoke songs with lyrics instrumental',
      relevanceLanguage: 'en',
    };
  }

  const lower = query.toLowerCase();
  const hasKaraokeKeyword =
    lower.includes('karaoke') ||
    lower.includes('videoke') ||
    lower.includes('minus one') ||
    lower.includes('instrumental') ||
    lower.includes('sing along');

  if (!hasKaraokeKeyword) {
    query = `${query} karaoke lyrics`;
  }

  return {
    query: query.slice(0, 140),
    relevanceLanguage: genre?.relevanceLanguage,
  };
}

interface YoutubeApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

interface YoutubeSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
    liveBroadcastContent?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface YoutubeVideoDetailItem {
  id?: string;
  contentDetails?: { duration?: string };
  status?: { embeddable?: boolean; privacyStatus?: string };
}

async function fetchYoutubeKaraokeSearch(params: {
  query: string;
  genreId?: KaraokeGenreId;
  language?: string;
  pageToken?: string;
  maxResults: number;
}): Promise<KaraokeSearchResponse> {
  const apiKey = getYoutubeApiKey();
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      code: 'MISSING_API_KEY',
      message:
        'YouTube Data API v3 is not configured yet. Add a server-side YOUTUBE_API_KEY environment variable to enable live karaoke search and genre discovery.',
      items: [],
      nextPageToken: null,
    };
  }

  if (Date.now() < quotaExhaustedUntilMs) {
    const retryAfterSeconds = Math.max(60, Math.ceil((quotaExhaustedUntilMs - Date.now()) / 1000));
    return {
      ok: false,
      configured: true,
      code: 'QUOTA_EXCEEDED',
      message:
        'Daily YouTube API search quota is currently exhausted. You can still play songs from your Queue, Favorites, and Recently Played history.',
      items: [],
      nextPageToken: null,
      retryAfterSeconds,
    };
  }

  const { query, relevanceLanguage: genreLang } = buildEffectiveYoutubeQuery(
    params.query,
    params.genreId
  );
  const lang = params.language && ALLOWED_LANGUAGES.has(params.language)
    ? params.language
    : genreLang;

  // Oversample slightly so filtering out non-embeddable or non-karaoke videos still yields a full page
  const fetchCount = Math.min(25, Math.max(params.maxResults + 6, 16));

  const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('videoSyndicated', 'true');
  searchUrl.searchParams.set('safeSearch', 'moderate');
  searchUrl.searchParams.set('order', 'relevance');
  searchUrl.searchParams.set('maxResults', String(fetchCount));
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('key', apiKey);
  if (lang) searchUrl.searchParams.set('relevanceLanguage', lang);
  if (params.pageToken) searchUrl.searchParams.set('pageToken', params.pageToken);

  const searchResp = await fetch(searchUrl.toString(), {
    headers: { Accept: 'application/json' },
  });

  if (!searchResp.ok) {
    const errBody = (await searchResp.json().catch(() => ({}))) as YoutubeApiErrorBody;
    const reasons = (errBody.error?.errors || []).map((e) => e.reason || '');
    const isQuota =
      searchResp.status === 403 &&
      reasons.some((r) =>
        ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded'].includes(r)
      );

    if (isQuota) {
      quotaExhaustedUntilMs = Date.now() + QUOTA_COOLDOWN_MS;
      return {
        ok: false,
        configured: true,
        code: 'QUOTA_EXCEEDED',
        message:
          'YouTube Data API daily quota has been reached. New searches are temporarily paused, but your Queue, Favorites, and History remain playable.',
        items: [],
        nextPageToken: null,
        retryAfterSeconds: Math.ceil(QUOTA_COOLDOWN_MS / 1000),
      };
    }

    const upstreamMsg = errBody.error?.message || `YouTube API error (${searchResp.status})`;
    return {
      ok: false,
      configured: true,
      code: 'UPSTREAM_ERROR',
      message: upstreamMsg.slice(0, 220),
      items: [],
      nextPageToken: null,
    };
  }

  const searchJson = (await searchResp.json()) as {
    items?: YoutubeSearchItem[];
    nextPageToken?: string;
    pageInfo?: { totalResults?: number };
  };

  const rawItems = Array.isArray(searchJson.items) ? searchJson.items : [];
  const candidateIds: string[] = [];
  const seenIds = new Set<string>();

  for (const item of rawItems) {
    const vid = item.id?.videoId;
    if (!vid || seenIds.has(vid)) continue;
    if (item.snippet?.liveBroadcastContent === 'live') continue;
    seenIds.add(vid);
    candidateIds.push(vid);
  }

  // Enrich with videos.list (costs only 1 quota unit total!) to verify embeddable status & duration
  const detailsById = new Map<string, YoutubeVideoDetailItem>();
  if (candidateIds.length > 0) {
    try {
      const videosUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
      videosUrl.searchParams.set('part', 'contentDetails,status');
      videosUrl.searchParams.set('id', candidateIds.join(','));
      videosUrl.searchParams.set('key', apiKey);

      const videosResp = await fetch(videosUrl.toString(), {
        headers: { Accept: 'application/json' },
      });
      if (videosResp.ok) {
        const videosJson = (await videosResp.json()) as { items?: YoutubeVideoDetailItem[] };
        for (const v of videosJson.items || []) {
          if (v.id) detailsById.set(v.id, v);
        }
      }
    } catch {
      // Non-fatal: continue with snippet results if details enrichment hiccups
    }
  }

  const scored: Array<{ track: KaraokeTrack; score: number }> = [];
  const dedupeResult = new Set<string>();

  for (const item of rawItems) {
    const videoId = item.id?.videoId;
    if (!videoId || dedupeResult.has(videoId)) continue;
    if (item.snippet?.liveBroadcastContent === 'live') continue;

    const detail = detailsById.get(videoId);
    if (detail) {
      if (detail.status?.embeddable === false) continue;
      if (detail.status?.privacyStatus && detail.status.privacyStatus !== 'public') continue;
    }

    const title = decodeHtmlEntities(item.snippet?.title || '').trim();
    const channelTitle = decodeHtmlEntities(item.snippet?.channelTitle || 'YouTube').trim();
    if (!title) continue;

    const durationSec = parseIsoDurationToSeconds(detail?.contentDetails?.duration);
    // Reject YouTube Shorts (< 55s)
    if (durationSec !== undefined && durationSec > 0 && durationSec < 55) continue;

    const score = scoreKaraokeCandidate(title, channelTitle, durationSec);
    // Reject obvious non-karaoke noise (reactions, official MVs, tutorials)
    if (score < -25) continue;

    const thumbnail =
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      item.snippet?.thumbnails?.default?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    dedupeResult.add(videoId);
    scored.push({
      score,
      track: {
        videoId,
        title,
        channelTitle,
        thumbnail,
        publishedAt: item.snippet?.publishedAt,
        duration: formatDuration(durationSec),
        durationSec,
        genreId: params.genreId,
      },
    });
  }

  // Sort by karaoke relevance score while keeping strong YouTube ordering for ties
  scored.sort((a, b) => b.score - a.score);

  const items = scored.slice(0, params.maxResults).map((entry) => entry.track);

  return {
    ok: true,
    configured: true,
    items,
    nextPageToken: searchJson.nextPageToken || null,
    totalResults: searchJson.pageInfo?.totalResults,
    cached: false,
  };
}

function deriveRecommendedQuery(title: string, genreId?: KaraokeGenreId): string {
  const cleaned = sanitizeQuery(
    title
      .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
      .replace(/\b(karaoke|videoke|lyrics|lyric|official|instrumental|minus one|hd|4k|hq|ver\.?|version|female|male|key)\b/gi, ' ')
      .replace(/[|•·–—\-_/]+/g, ' ')
  );
  const words = cleaned.split(' ').filter((w) => w.length >= 2).slice(0, 4);
  if (words.length >= 2) {
    return `${words.join(' ')} karaoke lyrics`;
  }
  const genre = genreId ? KARAOKE_GENRES.find((g) => g.id === genreId) : undefined;
  return genre ? genre.defaultQuery : 'popular karaoke songs with lyrics';
}

export async function handleKaraokeApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { ok: false, configured: Boolean(getYoutubeApiKey()), message: 'Method not allowed.', items: [], nextPageToken: null });
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const segments = parsedUrl.pathname
    .replace(/^\/api\/karaoke\/?/, '')
    .split('/')
    .filter(Boolean);
  const action = (segments[0] || 'status').toLowerCase();

  if (action === 'status') {
    const configured = Boolean(getYoutubeApiKey());
    sendJson(
      res,
      200,
      {
        ok: true,
        configured,
        quotaLimited: Date.now() < quotaExhaustedUntilMs,
      },
      'no-store'
    );
    return;
  }

  if (action !== 'search' && action !== 'recommended') {
    sendJson(res, 404, {
      ok: false,
      configured: Boolean(getYoutubeApiKey()),
      message: 'Unknown karaoke endpoint.',
      items: [],
      nextPageToken: null,
    });
    return;
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    sendJson(res, 429, {
      ok: false,
      configured: Boolean(getYoutubeApiKey()),
      code: 'RATE_LIMITED',
      message: `Too many karaoke search requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
      items: [],
      nextPageToken: null,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  const rawGenre = (parsedUrl.searchParams.get('genre') || '').trim().toLowerCase();
  const genreId = ALLOWED_GENRE_IDS.has(rawGenre) ? (rawGenre as KaraokeGenreId) : undefined;
  const rawLang = (parsedUrl.searchParams.get('language') || '').trim().toLowerCase();
  const language = ALLOWED_LANGUAGES.has(rawLang) ? rawLang : undefined;
  const pageToken = sanitizePageToken(parsedUrl.searchParams.get('pageToken') || '');
  const maxResults = Math.min(
    20,
    Math.max(6, Math.floor(Number(parsedUrl.searchParams.get('maxResults')) || (action === 'recommended' ? 8 : 12)))
  );

  let rawQuery = sanitizeQuery(parsedUrl.searchParams.get('q') || '');
  const excludeVideoId = sanitizeQuery(parsedUrl.searchParams.get('videoId') || '').slice(0, 24);

  if (action === 'recommended') {
    const rawTitle = sanitizeQuery(parsedUrl.searchParams.get('title') || '');
    rawQuery = deriveRecommendedQuery(rawTitle, genreId);
  }

  const cacheKey = JSON.stringify({
    action,
    q: rawQuery.toLowerCase(),
    genreId: genreId || '',
    language: language || '',
    pageToken,
    maxResults,
  });

  const cached = getCachedResponse(cacheKey);
  if (cached) {
    const filtered = excludeVideoId
      ? { ...cached, items: cached.items.filter((i) => i.videoId !== excludeVideoId), cached: true }
      : { ...cached, cached: true };
    sendJson(res, 200, filtered, 'public, max-age=180');
    return;
  }

  try {
    let pending = inFlightRequests.get(cacheKey);
    if (!pending) {
      pending = fetchYoutubeKaraokeSearch({
        query: rawQuery,
        genreId,
        language,
        pageToken: pageToken || undefined,
        maxResults,
      });
      inFlightRequests.set(cacheKey, pending);
    }

    const result = await pending;
    inFlightRequests.delete(cacheKey);

    if (result.ok) {
      setCachedResponse(cacheKey, result);
      const output = excludeVideoId
        ? { ...result, items: result.items.filter((i) => i.videoId !== excludeVideoId) }
        : result;
      sendJson(res, 200, output, 'public, max-age=180');
      return;
    }

    const status =
      result.code === 'MISSING_API_KEY'
        ? 503
        : result.code === 'QUOTA_EXCEEDED' || result.code === 'RATE_LIMITED'
          ? 429
          : 502;
    sendJson(res, status, result, 'no-store');
  } catch (error) {
    inFlightRequests.delete(cacheKey);
    const message = error instanceof Error ? error.message : 'Unexpected server error while querying YouTube.';
    sendJson(res, 502, {
      ok: false,
      configured: Boolean(getYoutubeApiKey()),
      code: 'UPSTREAM_ERROR',
      message: message.slice(0, 200),
      items: [],
      nextPageToken: null,
    });
  }
}
