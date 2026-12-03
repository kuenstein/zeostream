import { spawn } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
  YouTubeFormatOption,
  YouTubeFormatsResponse,
  YouTubeMediaItem,
  YouTubeResolveResponse,
  YouTubeSearchMode,
  YouTubeSearchResponse,
} from '../src/types/youtube.ts';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const RESOLVE_CACHE_TTL_MS = 45 * 60 * 1000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

interface ExtractedFormat {
  itag: number;
  url: string;
  mimeType: string;
  bitrate: number;
  qualityLabel?: string;
  hasAudio: boolean;
  hasVideo: boolean;
  contentLength?: number;
}

interface ResolvedStreamBundle {
  videoId: string;
  title: string;
  artistOrChannel: string;
  thumbnail: string;
  durationSec?: number;
  audioFormats: ExtractedFormat[];
  videoFormats: ExtractedFormat[];
  muxedFormats: ExtractedFormat[];
  botCheckRequired: boolean;
  errorReason?: string;
}

const searchCache = new Map<string, CacheEntry<YouTubeSearchResponse>>();
const resolvedCache = new Map<string, CacheEntry<ResolvedStreamBundle>>();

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

function sanitizeQuery(raw: string): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function sanitizeFilename(raw: string, fallback = 'zeostream_media'): string {
  const cleaned = String(raw || fallback)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return cleaned || fallback;
}

function extractVideoIdFromInput(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return VIDEO_ID_RE.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && VIDEO_ID_RE.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(parts[0] || '') && VIDEO_ID_RE.test(parts[1] || '')) {
        return parts[1];
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

function extractText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  if (typeof node.simpleText === 'string') return node.simpleText.trim();
  if (typeof node.content === 'string') return node.content.trim();
  if (Array.isArray(node.runs)) {
    return node.runs
      .map((r: any) => String(r?.text || ''))
      .join('')
      .trim();
  }
  return '';
}

function parseDurationToSeconds(label: string | undefined): number | undefined {
  if (!label) return undefined;
  const parts = String(label)
    .trim()
    .split(':')
    .map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

function parseIsoDurationToSeconds(iso: string | undefined): number | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return undefined;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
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

function extractBalancedJson(html: string, marker: string): unknown | null {
  const markerIdx = html.indexOf(marker);
  if (markerIdx < 0) return null;
  const start = html.indexOf('{', markerIdx + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function upgradeMusicThumb(url: string, videoId: string): string {
  const clean = String(url || '').trim();
  if (!clean) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  if (clean.includes('yt3.googleusercontent.com') || clean.includes('lh3.googleusercontent.com')) {
    return clean.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
  }
  return clean;
}

function getCache<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function setCache<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number, max = 180): void {
  if (cache.size >= max) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

async function fetchOEmbedMeta(videoId: string): Promise<YouTubeMediaItem | null> {
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    if (!data?.title) return null;
    return {
      videoId,
      title: String(data.title).trim(),
      artistOrChannel: String(data.author_name || 'YouTube').trim(),
      thumbnail: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      source: 'video',
    };
  } catch {
    return null;
  }
}

async function searchYouTubeMusicInnertube(query: string, limit = 24): Promise<YouTubeMediaItem[]> {
  try {
    const resp = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: AbortSignal.timeout(9000),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20241120.01.00',
            hl: 'en',
            gl: 'US',
          },
        },
        query,
        params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
      }),
    });
    if (!resp.ok) return [];
    const data = await resp.json();

    const items: YouTubeMediaItem[] = [];
    const seen = new Set<string>();
    const stack: unknown[] = [data];

    while (stack.length > 0 && items.length < limit) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object') continue;
      if (Array.isArray(cur)) {
        for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
        continue;
      }
      const obj = cur as Record<string, any>;
      if (obj.musicResponsiveListItemRenderer) {
        const r = obj.musicResponsiveListItemRenderer;
        const videoId = String(
          r?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
            r?.playlistItemData?.videoId ||
            ''
        ).trim();
        if (!VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;

        const cols = Array.isArray(r.flexColumns) ? r.flexColumns : [];
        const title = extractText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
        const metaRaw = extractText(cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
        if (!title) continue;

        const parts = metaRaw
          .split('•')
          .map((s) => s.trim())
          .filter(Boolean);
        // Often ["Song", "Artist", "Album", "3:20"] or ["Artist", "Album", "3:20"]
        const cleanedParts =
          parts.length > 1 && /^(song|video|single)$/i.test(parts[0]) ? parts.slice(1) : parts;
        const lastPart = cleanedParts[cleanedParts.length - 1] || '';
        const durationSec = /^\d{1,2}:\d{2}(?::\d{2})?$/.test(lastPart)
          ? parseDurationToSeconds(lastPart)
          : undefined;
        const duration = durationSec ? lastPart : undefined;
        const textParts = duration ? cleanedParts.slice(0, -1) : cleanedParts;
        const artistOrChannel = textParts[0] || 'YouTube Music';
        const album = textParts.length > 1 ? textParts[1] : undefined;

        const thumbs = r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
        const rawThumb =
          Array.isArray(thumbs) && thumbs.length > 0
            ? String(thumbs[thumbs.length - 1]?.url || '')
            : '';

        seen.add(videoId);
        items.push({
          videoId,
          title,
          artistOrChannel,
          ...(album ? { album } : {}),
          thumbnail: upgradeMusicThumb(rawThumb, videoId),
          ...(duration ? { duration } : {}),
          ...(durationSec ? { durationSec } : {}),
          source: 'music',
        });
        continue;
      }

      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') stack.push(val);
      }
    }

    return items;
  } catch {
    return [];
  }
}

async function searchYouTubeApiV3(query: string, limit = 24): Promise<YouTubeMediaItem[] | null> {
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('videoEmbeddable', 'true');
    searchUrl.searchParams.set('maxResults', String(Math.min(25, limit)));
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('key', apiKey);

    const sr = await fetch(searchUrl.toString(), { signal: AbortSignal.timeout(8000) });
    if (!sr.ok) return null;
    const sj = (await sr.json()) as { items?: any[] };
    const rawItems = Array.isArray(sj.items) ? sj.items : [];
    const ids = rawItems.map((x) => String(x?.id?.videoId || '')).filter((id) => VIDEO_ID_RE.test(id));
    if (ids.length === 0) return [];

    const detailsMap = new Map<string, { durationSec?: number; viewsLabel?: string }>();
    try {
      const vu = new URL('https://www.googleapis.com/youtube/v3/videos');
      vu.searchParams.set('part', 'contentDetails,statistics');
      vu.searchParams.set('id', ids.join(','));
      vu.searchParams.set('key', apiKey);
      const vr = await fetch(vu.toString(), { signal: AbortSignal.timeout(6000) });
      if (vr.ok) {
        const vj = (await vr.json()) as { items?: any[] };
        for (const v of vj.items || []) {
          if (!v?.id) continue;
          const durationSec = parseIsoDurationToSeconds(v.contentDetails?.duration);
          const viewsNum = Number(v.statistics?.viewCount || 0);
          const viewsLabel =
            viewsNum >= 1_000_000
              ? `${(viewsNum / 1_000_000).toFixed(1)}M views`
              : viewsNum >= 1_000
                ? `${Math.round(viewsNum / 1_000)}K views`
                : viewsNum > 0
                  ? `${viewsNum} views`
                  : undefined;
          detailsMap.set(v.id, { durationSec, viewsLabel });
        }
      }
    } catch {
      // Optional enrichment
    }

    return rawItems
      .map((entry): YouTubeMediaItem | null => {
        const videoId = String(entry?.id?.videoId || '').trim();
        if (!VIDEO_ID_RE.test(videoId)) return null;
        const det = detailsMap.get(videoId);
        return {
          videoId,
          title: String(entry?.snippet?.title || 'YouTube Video').trim(),
          artistOrChannel: String(entry?.snippet?.channelTitle || 'YouTube').trim(),
          thumbnail:
            entry?.snippet?.thumbnails?.high?.url ||
            entry?.snippet?.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          duration: formatDuration(det?.durationSec),
          durationSec: det?.durationSec,
          viewsLabel: det?.viewsLabel,
          source: 'video',
        };
      })
      .filter((x): x is YouTubeMediaItem => Boolean(x));
  } catch {
    return null;
  }
}

async function searchYouTubeWebScrape(
  query: string,
  mode: YouTubeSearchMode,
  limit = 24
): Promise<YouTubeMediaItem[]> {
  try {
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        signal: AbortSignal.timeout(10000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }
    );
    if (!resp.ok) return [];
    const html = await resp.text();
    const initialData =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =') ||
      extractBalancedJson(html, 'ytInitialData =');
    if (!initialData) return [];

    const items: YouTubeMediaItem[] = [];
    const seen = new Set<string>();
    const stack: unknown[] = [initialData];

    while (stack.length > 0 && items.length < limit) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object') continue;
      if (Array.isArray(cur)) {
        for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
        continue;
      }
      const obj = cur as Record<string, any>;
      if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
        const v = obj.videoRenderer;
        const videoId = String(v.videoId || '').trim();
        const title = extractText(v.title);
        if (!VIDEO_ID_RE.test(videoId) || !title || seen.has(videoId)) continue;

        const durationText = extractText(v.lengthText);
        // Skip livestreams with no fixed duration in music mode
        const durationSec = parseDurationToSeconds(durationText);
        if (mode === 'music' && durationSec !== undefined && durationSec < 45) continue;

        const artistOrChannel =
          extractText(v.ownerText) || extractText(v.longBylineText) || 'YouTube';
        const viewsLabel =
          extractText(v.shortViewCountText) || extractText(v.viewCountText) || undefined;
        const publishedLabel = extractText(v.publishedTimeText) || undefined;
        const thumbs = v?.thumbnail?.thumbnails;
        const thumbUrl =
          Array.isArray(thumbs) && thumbs.length > 0
            ? String(thumbs[thumbs.length - 1]?.url || '')
            : '';

        seen.add(videoId);
        items.push({
          videoId,
          title,
          artistOrChannel,
          thumbnail: thumbUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          ...(durationText ? { duration: durationText } : {}),
          ...(durationSec ? { durationSec } : {}),
          ...(viewsLabel ? { viewsLabel } : {}),
          ...(publishedLabel ? { publishedLabel } : {}),
          source: mode,
        });
        continue;
      }

      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') stack.push(val);
      }
    }

    return items;
  } catch {
    return [];
  }
}

async function performSearch(query: string, mode: YouTubeSearchMode): Promise<YouTubeSearchResponse> {
  const cleanQuery = sanitizeQuery(query) || (mode === 'music' ? 'top hits official audio' : 'trending videos');
  const cacheKey = `${mode}:${cleanQuery.toLowerCase()}`;
  const cached = getCache(searchCache, cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  // Direct URL / videoId lookup support
  const directVideoId = extractVideoIdFromInput(cleanQuery);
  if (directVideoId) {
    const oembed = await fetchOEmbedMeta(directVideoId);
    const items = oembed
      ? [{ ...oembed, source: mode }]
      : [
          {
            videoId: directVideoId,
            title: `YouTube Track (${directVideoId})`,
            artistOrChannel: 'YouTube',
            thumbnail: `https://i.ytimg.com/vi/${directVideoId}/hqdefault.jpg`,
            source: mode,
          },
        ];
    const response: YouTubeSearchResponse = { ok: true, mode, query: cleanQuery, items };
    setCache(searchCache, cacheKey, response, SEARCH_CACHE_TTL_MS);
    return response;
  }

  let items: YouTubeMediaItem[] = [];
  if (mode === 'music') {
    items = await searchYouTubeMusicInnertube(cleanQuery, 24);
    if (items.length < 6) {
      const supplemental = await searchYouTubeWebScrape(`${cleanQuery} official audio`, 'music', 20);
      const seen = new Set(items.map((x) => x.videoId));
      for (const s of supplemental) {
        if (!seen.has(s.videoId)) {
          seen.add(s.videoId);
          items.push(s);
        }
      }
    }
  } else {
    const apiResults = await searchYouTubeApiV3(cleanQuery, 24);
    items = apiResults && apiResults.length > 0
      ? apiResults
      : await searchYouTubeWebScrape(cleanQuery, 'video', 24);
  }

  const response: YouTubeSearchResponse = {
    ok: true,
    mode,
    query: cleanQuery,
    items,
  };
  if (items.length > 0) {
    setCache(searchCache, cacheKey, response, SEARCH_CACHE_TTL_MS);
  }
  return response;
}

function getCobaltBaseUrl(): string {
  const raw = (process.env.COBALT_API_URL || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

async function resolveViaCobalt(
  videoId: string,
  mode: 'audio' | 'video',
  quality: string,
  ext: string
): Promise<{ url: string; filename?: string } | null> {
  const cobaltBase = getCobaltBaseUrl();
  if (!cobaltBase) return null;

  try {
    const resp = await fetch(`${cobaltBase}/`, {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: `https://www.youtube.com/watch?v=${videoId}`,
        downloadMode: mode === 'audio' ? 'audio' : 'auto',
        audioFormat: ext === 'm4a' ? 'ogg' : 'mp3',
        audioBitrate: '192',
        videoQuality: quality || '720',
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { status?: string; url?: string; filename?: string };
    if (!data?.url) return null;
    return { url: data.url, filename: data.filename };
  } catch {
    return null;
  }
}

async function resolveVideoFormats(videoId: string): Promise<ResolvedStreamBundle> {
  const cached = getCache(resolvedCache, videoId);
  if (cached) return cached;

  const oembed = await fetchOEmbedMeta(videoId);
  const cookies = (process.env.YOUTUBE_COOKIES || '').trim();

  const clients: Array<{
    name: string;
    ctx: Record<string, unknown>;
    ua: string;
  }> = [
    {
      name: 'ANDROID_VR',
      ctx: {
        clientName: 'ANDROID_VR',
        clientVersion: '1.60.19',
        deviceMake: 'Oculus',
        deviceModel: 'Quest 3',
        osName: 'Android',
        osVersion: '12L',
        androidSdkVersion: 32,
        hl: 'en',
        gl: 'US',
      },
      ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    },
    {
      name: 'ANDROID_CREATOR',
      ctx: {
        clientName: 'ANDROID_CREATOR',
        clientVersion: '24.44.100',
        androidSdkVersion: 33,
        hl: 'en',
        gl: 'US',
      },
      ua: 'com.google.android.apps.youtube.creator/24.44.100 (Linux; U; Android 13)',
    },
  ];

  let botCheckRequired = false;
  let errorReason = '';
  let title = oembed?.title || `YouTube (${videoId})`;
  let artistOrChannel = oembed?.artistOrChannel || 'YouTube';
  let thumbnail = oembed?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let durationSec: number | undefined;

  for (const client of clients) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': client.ua,
      };
      if (cookies) headers.Cookie = cookies;

      const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        signal: AbortSignal.timeout(9000),
        headers,
        body: JSON.stringify({
          context: { client: client.ctx },
          videoId,
        }),
      });
      if (!resp.ok) continue;
      const p = (await resp.json()) as any;
      if (p?.videoDetails?.title) title = String(p.videoDetails.title).trim();
      if (p?.videoDetails?.author) artistOrChannel = String(p.videoDetails.author).trim();
      if (p?.videoDetails?.lengthSeconds) {
        const d = Number(p.videoDetails.lengthSeconds);
        if (Number.isFinite(d) && d > 0) durationSec = d;
      }

      const status = String(p?.playabilityStatus?.status || '');
      if (status === 'LOGIN_REQUIRED') {
        botCheckRequired = true;
        errorReason = String(p?.playabilityStatus?.reason || 'YouTube verification required on server.');
        continue;
      }

      const rawMuxed: any[] = Array.isArray(p?.streamingData?.formats) ? p.streamingData.formats : [];
      const rawAdaptive: any[] = Array.isArray(p?.streamingData?.adaptiveFormats)
        ? p.streamingData.adaptiveFormats
        : [];

      const mapFmt = (f: any): ExtractedFormat | null => {
        const url = String(f?.url || '').trim();
        const mimeType = String(f?.mimeType || '');
        if (!url || !mimeType) return null;
        return {
          itag: Number(f.itag) || 0,
          url,
          mimeType,
          bitrate: Number(f.bitrate) || 0,
          qualityLabel: f.qualityLabel ? String(f.qualityLabel) : undefined,
          hasAudio: mimeType.startsWith('audio/') || Boolean(f.audioQuality),
          hasVideo: mimeType.startsWith('video/'),
          contentLength: f.contentLength ? Number(f.contentLength) : undefined,
        };
      };

      const muxedFormats = rawMuxed.map(mapFmt).filter((x): x is ExtractedFormat => Boolean(x));
      const allAdaptive = rawAdaptive.map(mapFmt).filter((x): x is ExtractedFormat => Boolean(x));
      const audioFormats = allAdaptive
        .filter((f) => f.mimeType.startsWith('audio/'))
        .sort((a, b) => b.bitrate - a.bitrate);
      const videoFormats = allAdaptive
        .filter((f) => f.mimeType.startsWith('video/mp4'))
        .sort((a, b) => b.bitrate - a.bitrate);

      if (audioFormats.length > 0 || muxedFormats.length > 0) {
        const bundle: ResolvedStreamBundle = {
          videoId,
          title,
          artistOrChannel,
          thumbnail,
          durationSec,
          audioFormats,
          videoFormats,
          muxedFormats,
          botCheckRequired: false,
        };
        setCache(resolvedCache, videoId, bundle, RESOLVE_CACHE_TTL_MS);
        return bundle;
      }
    } catch (err) {
      errorReason = err instanceof Error ? err.message : 'Player resolve failed.';
    }
  }

  return {
    videoId,
    title,
    artistOrChannel,
    thumbnail,
    durationSec,
    audioFormats: [],
    videoFormats: [],
    muxedFormats: [],
    botCheckRequired,
    errorReason: errorReason || 'Stream formats unavailable on server.',
  };
}

function buildStandardFormatOptions(bundle: ResolvedStreamBundle): YouTubeFormatOption[] {
  const options: YouTubeFormatOption[] = [
    { id: 'audio-mp3', kind: 'audio', ext: 'mp3', label: 'Audio · MP3 (192 kbps)', quality: '192' },
    { id: 'audio-m4a', kind: 'audio', ext: 'm4a', label: 'Audio · M4A (AAC)', quality: 'best' },
  ];

  const availableVideoHeights = new Set<string>();
  for (const v of [...bundle.videoFormats, ...bundle.muxedFormats]) {
    if (v.qualityLabel) {
      const m = v.qualityLabel.match(/^(\d{3,4})p/);
      if (m) availableVideoHeights.add(m[1]);
    }
  }

  if (availableVideoHeights.has('1080')) {
    options.push({ id: 'video-1080', kind: 'video', ext: 'mp4', label: 'Video · MP4 1080p HD', quality: '1080' });
  }
  if (availableVideoHeights.has('720') || availableVideoHeights.size === 0) {
    options.push({ id: 'video-720', kind: 'video', ext: 'mp4', label: 'Video · MP4 720p HD', quality: '720' });
  }
  options.push({ id: 'video-360', kind: 'video', ext: 'mp4', label: 'Video · MP4 360p (Fast)', quality: '360' });
  return options;
}

async function handleStreamAudio(videoId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  let bundle = await resolveVideoFormats(videoId);
  let preferredAudio =
    bundle.audioFormats.find((f) => f.mimeType.includes('audio/mp4')) ||
    bundle.audioFormats[0] ||
    bundle.muxedFormats[0];

  if (!preferredAudio?.url) {
    sendJson(res, 422, {
      ok: false,
      code: bundle.botCheckRequired ? 'BOT_CHECK_REQUIRED' : 'UNAVAILABLE',
      message: bundle.errorReason || 'Audio stream unavailable.',
    });
    return;
  }

  // Clamp open-ended Range requests to <=1.5MB chunks so serverless deployments stay well under payload/timeout caps
  const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
  let outboundRange = rawRange;
  const openRangeMatch = rawRange.match(/^bytes=(\d+)-$/i);
  if (openRangeMatch) {
    const startByte = Number(openRangeMatch[1]);
    const chunkEnd = startByte + 1_572_863;
    const totalLen = preferredAudio.contentLength;
    const clampedEnd = totalLen && totalLen > 0 ? Math.min(chunkEnd, totalLen - 1) : chunkEnd;
    outboundRange = `bytes=${startByte}-${clampedEnd}`;
  } else if (!rawRange && preferredAudio.contentLength && preferredAudio.contentLength > 2_000_000) {
    outboundRange = `bytes=0-${Math.min(1_572_863, preferredAudio.contentLength - 1)}`;
  }

  const fetchUpstream = async (url: string) => {
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    };
    if (outboundRange) headers.Range = outboundRange;
    return fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  };

  let upstream = await fetchUpstream(preferredAudio.url);
  if (upstream.status === 403) {
    resolvedCache.delete(videoId);
    bundle = await resolveVideoFormats(videoId);
    preferredAudio =
      bundle.audioFormats.find((f) => f.mimeType.includes('audio/mp4')) ||
      bundle.audioFormats[0] ||
      bundle.muxedFormats[0];
    if (preferredAudio?.url) {
      upstream = await fetchUpstream(preferredAudio.url);
    }
  }

  if (!upstream.ok && upstream.status !== 206) {
    sendJson(res, 502, { ok: false, message: 'Upstream audio stream error.' });
    return;
  }

  res.statusCode = upstream.status;
  res.setHeader('Content-Type', preferredAudio.mimeType.split(';')[0] || 'audio/mp4');
  const acceptRanges = upstream.headers.get('accept-ranges');
  const contentRange = upstream.headers.get('content-range');
  const contentLength = upstream.headers.get('content-length');
  if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
  if (contentRange) res.setHeader('Content-Range', contentRange);
  if (contentLength) res.setHeader('Content-Length', contentLength);
  res.setHeader('Cache-Control', 'no-store');

  if (!upstream.body) {
    res.end();
    return;
  }
  const reader = upstream.body.getReader();
  req.on('close', () => {
    void reader.cancel().catch(() => {});
  });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) res.write(value);
    }
    res.end();
  } catch {
    res.end();
  }
}

async function streamFfmpegToAttachment(
  ffArgs: string[],
  res: ServerResponse,
  contentType: string,
  outFile: string,
  fallbackHint: string
): Promise<void> {
  await new Promise<void>((resolvePromise) => {
    const proc = spawn('ffmpeg', ffArgs);
    let headersSent = false;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolvePromise();
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      if (!headersSent) {
        headersSent = true;
        res.statusCode = 200;
        res.setHeader('Content-Type', contentType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${outFile}"; filename*=UTF-8''${encodeURIComponent(outFile)}`
        );
      }
      if (!res.writableEnded) {
        res.write(chunk);
      }
    });

    proc.on('close', (code) => {
      if (!headersSent) {
        sendJson(res, 422, {
          ok: false,
          code: 'FFMPEG_UNAVAILABLE',
          message:
            code === 0
              ? 'No media output produced for this stream.'
              : fallbackHint,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
      finish();
    });

    proc.on('error', () => {
      if (!headersSent) {
        sendJson(res, 422, {
          ok: false,
          code: 'FFMPEG_UNAVAILABLE',
          message: fallbackHint,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
      finish();
    });

    res.on('close', () => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore kill error
      }
      finish();
    });
  });
}

async function handleDownloadMedia(
  videoId: string,
  mode: 'audio' | 'video',
  ext: string,
  quality: string,
  res: ServerResponse
): Promise<void> {
  const bundle = await resolveVideoFormats(videoId);
  const safeBaseName = sanitizeFilename(bundle.title, `ZeoStream_${videoId}`);
  const finalExt = mode === 'audio' ? (ext === 'm4a' ? 'm4a' : 'mp3') : 'mp4';

  // 1) Try optional server-side Cobalt resolver first if configured
  const cobaltRes = await resolveViaCobalt(videoId, mode, quality, finalExt);
  if (cobaltRes?.url) {
    const upstream = await fetch(cobaltRes.url, { signal: AbortSignal.timeout(30000) });
    if (upstream.ok && upstream.body) {
      const outName = sanitizeFilename(cobaltRes.filename || `${safeBaseName}.${finalExt}`);
      const contentType = finalExt === 'mp3' ? 'audio/mpeg' : finalExt === 'm4a' ? 'audio/mp4' : 'video/mp4';
      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${outName}"; filename*=UTF-8''${encodeURIComponent(outName)}`
      );
      const cl = upstream.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);

      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
      return;
    }
  }

  // 2) Check direct Innertube streams + ffmpeg muxing/transcoding
  const bestM4aAudio =
    bundle.audioFormats.find((f) => f.mimeType.includes('audio/mp4')) || bundle.audioFormats[0];

  if (mode === 'audio') {
    const audioSource = bestM4aAudio || bundle.muxedFormats[0];
    if (!audioSource?.url) {
      sendJson(res, 422, {
        ok: false,
        code: bundle.botCheckRequired ? 'BOT_CHECK_REQUIRED' : 'DOWNLOAD_UNAVAILABLE',
        message: bundle.botCheckRequired
          ? 'YouTube blocked direct cloud server extraction on this video. Configure COBALT_API_URL or YOUTUBE_COOKIES on the server to unlock all downloads.'
          : 'No downloadable audio stream found for this video.',
      });
      return;
    }

    const outFile = `${safeBaseName}.${finalExt}`;

    if (finalExt === 'm4a' && audioSource.mimeType.includes('audio/mp4')) {
      const upstream = await fetch(audioSource.url, { signal: AbortSignal.timeout(30000) });
      if (upstream.ok && upstream.body) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/mp4');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${outFile}"; filename*=UTF-8''${encodeURIComponent(outFile)}`
        );
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        const reader = upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(value);
        }
        res.end();
        return;
      }
    }

    const ffArgs =
      finalExt === 'mp3'
        ? ['-hide_banner', '-loglevel', 'error', '-i', audioSource.url, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1']
        : ['-hide_banner', '-loglevel', 'error', '-i', audioSource.url, '-vn', '-c:a', 'aac', '-b:a', '192k', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'];

    await streamFfmpegToAttachment(
      ffArgs,
      res,
      finalExt === 'mp3' ? 'audio/mpeg' : 'audio/mp4',
      outFile,
      'Server ffmpeg is unavailable for MP3 transcoding here. Choose Audio M4A instead or configure COBALT_API_URL.'
    );
    return;
  }

  // Video MP4 mode
  const targetHeight = Number(quality) || 720;
  const matchingAdaptiveVideo =
    bundle.videoFormats.find((v) => v.qualityLabel?.startsWith(`${targetHeight}p`)) ||
    bundle.videoFormats.find((v) => {
      const m = v.qualityLabel?.match(/^(\d{3,4})p/);
      return m ? Number(m[1]) <= targetHeight : false;
    }) ||
    bundle.videoFormats[0];

  const matchingMuxed =
    bundle.muxedFormats.find((v) => v.qualityLabel?.startsWith(`${targetHeight}p`)) ||
    bundle.muxedFormats[0];

  if (!matchingAdaptiveVideo && !matchingMuxed) {
    sendJson(res, 422, {
      ok: false,
      code: bundle.botCheckRequired ? 'BOT_CHECK_REQUIRED' : 'DOWNLOAD_UNAVAILABLE',
      message: bundle.botCheckRequired
        ? 'YouTube blocked direct cloud server extraction on this video. Configure COBALT_API_URL or YOUTUBE_COOKIES on the server to unlock all downloads.'
        : 'No downloadable video stream found for this video.',
    });
    return;
  }

  const outFile = `${safeBaseName}_${targetHeight}p.mp4`;

  // If 360p muxed requested or no separate audio stream, stream muxed directly
  if ((targetHeight <= 360 && matchingMuxed) || !matchingAdaptiveVideo || !bestM4aAudio) {
    const src = matchingMuxed || matchingAdaptiveVideo!;
    const upstream = await fetch(src.url, { signal: AbortSignal.timeout(45000) });
    if (upstream.ok && upstream.body) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${outFile}"; filename*=UTF-8''${encodeURIComponent(outFile)}`
      );
      const cl = upstream.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
      return;
    }
  }

  // Mux HD adaptive video + AAC audio on the fly using ffmpeg
  const ffArgs = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    matchingAdaptiveVideo!.url,
    '-i',
    bestM4aAudio!.url,
    '-c:v',
    'copy',
    '-c:a',
    'copy',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
    'pipe:1',
  ];

  await streamFfmpegToAttachment(
    ffArgs,
    res,
    'video/mp4',
    outFile,
    'Server ffmpeg is unavailable for HD MP4 muxing here. Choose 360p MP4 instead or configure COBALT_API_URL.'
  );
}

export async function handleYoutubeApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, message: 'Method not allowed.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathSegments = parsedUrl.pathname.replace(/^\/+|\/+$/g, '').split('/');
  const action = (pathSegments[pathSegments.length - 1] || 'search').toLowerCase();

  try {
    if (action === 'search') {
      const mode: YouTubeSearchMode = parsedUrl.searchParams.get('mode') === 'music' ? 'music' : 'video';
      const q = parsedUrl.searchParams.get('q') || '';
      const result = await performSearch(q, mode);
      sendJson(res, 200, result, 'public, max-age=180');
      return;
    }

    if (action === 'related') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      const title = sanitizeQuery(parsedUrl.searchParams.get('title') || '');
      const artist = sanitizeQuery(parsedUrl.searchParams.get('artist') || '');
      const mode: YouTubeSearchMode = parsedUrl.searchParams.get('mode') === 'video' ? 'video' : 'music';

      const cleanTitle = title
        .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
        .replace(/\b(official|music video|audio|lyrics|lyric|hd|4k|mv|remastered)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const query =
        [artist, cleanTitle].filter(Boolean).join(' ') ||
        (mode === 'music' ? 'top hits music' : 'recommended videos');
      const result = await performSearch(query, mode);
      const filtered = result.items.filter((it) => it.videoId !== videoId);
      sendJson(res, 200, { ...result, items: filtered }, 'public, max-age=180');
      return;
    }

    if (action === 'resolve') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      if (!VIDEO_ID_RE.test(videoId)) {
        sendJson(res, 400, { ok: false, message: 'Invalid YouTube video ID.' });
        return;
      }
      const bundle = await resolveVideoFormats(videoId);
      const hasAudio = bundle.audioFormats.length > 0 || bundle.muxedFormats.length > 0;
      const cobaltConfigured = Boolean(getCobaltBaseUrl());
      const payload: YouTubeResolveResponse = {
        ok: true,
        videoId,
        directStreamAvailable: hasAudio,
        ...(hasAudio
          ? { audioProxyUrl: `/api/youtube/stream?videoId=${encodeURIComponent(videoId)}` }
          : { fallbackReason: cobaltConfigured ? 'COBALT_ONLY' : bundle.botCheckRequired ? 'BOT_CHECK' : 'EMBED_ONLY' }),
        title: bundle.title,
        artistOrChannel: bundle.artistOrChannel,
        thumbnail: bundle.thumbnail,
        durationSec: bundle.durationSec,
      };
      sendJson(res, 200, payload, 'no-store');
      return;
    }

    if (action === 'formats') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      if (!VIDEO_ID_RE.test(videoId)) {
        sendJson(res, 400, { ok: false, message: 'Invalid YouTube video ID.' });
        return;
      }
      const bundle = await resolveVideoFormats(videoId);
      const cobaltAvailable = Boolean(getCobaltBaseUrl());
      const hasDirectStreams =
        bundle.audioFormats.length > 0 ||
        bundle.muxedFormats.length > 0 ||
        bundle.videoFormats.length > 0;
      const payload: YouTubeFormatsResponse = {
        ok: true,
        videoId,
        title: bundle.title,
        artistOrChannel: bundle.artistOrChannel,
        thumbnail: bundle.thumbnail,
        durationSec: bundle.durationSec,
        downloadAvailable: hasDirectStreams || cobaltAvailable,
        botCheckRequired: !hasDirectStreams && !cobaltAvailable && bundle.botCheckRequired,
        message:
          !hasDirectStreams && !cobaltAvailable && bundle.botCheckRequired
            ? 'YouTube bot verification blocked direct server download on this cloud IP. Configure COBALT_API_URL or YOUTUBE_COOKIES on the server to enable direct MP3/MP4 downloads.'
            : undefined,
        formats: buildStandardFormatOptions(bundle),
      };
      sendJson(res, 200, payload, 'no-store');
      return;
    }

    if (action === 'stream') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      if (!VIDEO_ID_RE.test(videoId)) {
        sendJson(res, 400, { ok: false, message: 'Invalid YouTube video ID.' });
        return;
      }
      await handleStreamAudio(videoId, req, res);
      return;
    }

    if (action === 'download') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      if (!VIDEO_ID_RE.test(videoId)) {
        sendJson(res, 400, { ok: false, message: 'Invalid YouTube video ID.' });
        return;
      }
      const mode = parsedUrl.searchParams.get('mode') === 'video' ? 'video' : 'audio';
      const ext = String(parsedUrl.searchParams.get('ext') || (mode === 'audio' ? 'mp3' : 'mp4')).toLowerCase();
      const quality = String(parsedUrl.searchParams.get('quality') || (mode === 'audio' ? '192' : '720'));
      await handleDownloadMedia(videoId, mode, ext, quality, res);
      return;
    }

    sendJson(res, 404, { ok: false, message: 'Unknown YouTube API route.' });
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      message: err instanceof Error ? err.message : 'YouTube media service error.',
    });
  }
}
