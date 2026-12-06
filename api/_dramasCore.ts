import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPSTREAM_WS_URL = 'wss://api.anichin.bio/ws';
const UPSTREAM_HTTP_BASE = 'https://api.anichin.bio';
const MINIAPP_ORIGIN = 'https://miniapp.anichin.bio';
const MINIAPP_API_BASE = `${MINIAPP_ORIGIN}/api`;
const INITIAL_UPSTREAM_TOKEN = process.env.ANICHIN_API_KEY || 'TRIAL-ANICHIN-2026';
const APP_OWNER_EMAIL = 'kuenstein@gmail.com';
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);

function loadFirebaseApiKey(): string {
  if (process.env.FIREBASE_API_KEY) return process.env.FIREBASE_API_KEY;
  if (process.env.VITE_FIREBASE_API_KEY) return process.env.VITE_FIREBASE_API_KEY;
  const candidates = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.join(__dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as { apiKey?: string };
        if (parsed.apiKey) return parsed.apiKey;
      } catch {
        // continue
      }
    }
  }
  return '';
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

const INTERNAL_CATALOGS = [
  'dramabox',
  'reelshort',
  'dramawave',
  'netshort',
  'shortmax',
  'goodshort',
  'flickreels',
  'freereels',
  'stardusttv',
  'idrama',
  'dramanova',
  'starshort',
  'dramabite',
  'melolo',
  'moboreels',
  'flareflow',
];

export interface CollectionConfig {
  id: string;
  label: string;
  paginated?: boolean;
}

export const PUBLIC_COLLECTIONS: CollectionConfig[] = [
  { id: 'trending', label: 'Trending Now' },
  { id: 'foryou', label: 'For You', paginated: true },
  { id: 'top-ranked', label: 'Top Ranked' },
  { id: 'recommended', label: 'Recommended' },
  { id: 'new-releases', label: 'New Releases', paginated: true },
  { id: 'romance', label: 'Romance', paginated: true },
];

const longIdRegistry = new Map<string, { src: string; rawId: string }>();

function encodeSeriesId(src: string, rawId: string): string {
  const idx = INTERNAL_CATALOGS.indexOf(src);
  const prefix = idx >= 0 ? String(idx) : src;
  const b64 = Buffer.from(`${prefix}:${rawId}`, 'utf8').toString('base64url');
  const candidate = `zs_${b64}`;
  if (candidate.length <= 120) {
    return candidate;
  }
  const shortKey = `zs_ref_${Buffer.from(`${prefix}:${rawId}`).toString('hex').slice(0, 24)}`;
  longIdRegistry.set(shortKey, { src, rawId });
  return shortKey;
}

function decodeSeriesId(opaqueId: string): { src: string; rawId: string } | null {
  if (!opaqueId) return null;
  if (longIdRegistry.has(opaqueId)) {
    return longIdRegistry.get(opaqueId)!;
  }
  if (opaqueId.startsWith('zs_')) {
    try {
      const raw = Buffer.from(opaqueId.slice(3), 'base64url').toString('utf8');
      const sep = raw.indexOf(':');
      if (sep < 0) return null;
      const prefix = raw.slice(0, sep);
      const rawId = raw.slice(sep + 1);
      const idx = Number(prefix);
      const src = !Number.isNaN(idx) && INTERNAL_CATALOGS[idx] ? INTERNAL_CATALOGS[idx] : prefix;
      if (!INTERNAL_CATALOGS.includes(src) || !rawId) return null;
      return { src, rawId };
    } catch {
      return null;
    }
  }
  return null;
}

interface CacheEntry {
  expiresAt: number;
  value: unknown;
}

const responseCache = new Map<string, CacheEntry>();

const staleCache = new Map<string, unknown>();

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function getStaleCached<T>(key: string): T | null {
  return (staleCache.get(key) as T | undefined) ?? null;
}

function setCached(key: string, value: unknown, ttlMs = 45000): void {
  if (responseCache.size > 1500) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  if (staleCache.size > 1500) {
    const firstKey = staleCache.keys().next().value;
    if (firstKey) staleCache.delete(firstKey);
  }
  responseCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  staleCache.set(key, value);
}

function getProxySecret(): Buffer {
  const seed = String(process.env.PROXY_SECRET || process.env.ANICHIN_API_KEY || INITIAL_UPSTREAM_TOKEN).trim();
  if (!seed) return EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHmac('sha256', 'zeostream-anichin-proxy-v1').update(seed).digest();
}

interface ProxyPayload {
  url: string;
  headers?: Record<string, string>;
  exp: number;
}

function createProxyToken(url: string, headers?: Record<string, string>, ttlMs = 4 * 3600 * 1000): string {
  const payload: ProxyPayload = {
    url,
    headers: headers && Object.keys(headers).length > 0 ? headers : undefined,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const mac = crypto.createHmac('sha256', getProxySecret()).update(encoded).digest('base64url');
  return `${encoded}.${mac}`;
}

function verifyProxyToken(token: string): ProxyPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, mac] = parts;
  if (!encoded || !mac) return null;
  const expected = crypto.createHmac('sha256', getProxySecret()).update(encoded).digest('base64url');
  const macBuf = Buffer.from(mac);
  const expBuf = Buffer.from(expected);
  if (macBuf.length !== expBuf.length || !crypto.timingSafeEqual(macBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ProxyPayload;
    if (!parsed?.url || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]'
  ) {
    return true;
  }
  const cleanIp = h.replace(/^\[|\]$/g, '');
  const ipVer = net.isIP(cleanIp);
  if (ipVer === 4) {
    const [a, b] = cleanIp.split('.').map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  } else if (ipVer === 6) {
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd') || cleanIp.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

function isValidExternalMediaUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (isBlockedHostname(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isOwner: boolean;
}

const verifiedTokenCache = new Map<string, { user: VerifiedUser; expiresAt: number }>();

async function verifyFirebaseAuthHeader(authHeader: string | undefined): Promise<VerifiedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !FIREBASE_API_KEY) return null;

  const cached = verifiedTokenCache.get(idToken);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.user;
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    const email = (u.email || '').toLowerCase();
    const emailVerified = Boolean(u.emailVerified);
    const verifiedUser: VerifiedUser = {
      uid: u.localId,
      email,
      emailVerified,
      isOwner: email === APP_OWNER_EMAIL && emailVerified,
    };
    if (verifiedTokenCache.size > 300) {
      const first = verifiedTokenCache.keys().next().value;
      if (first) verifiedTokenCache.delete(first);
    }
    verifiedTokenCache.set(idToken, {
      user: verifiedUser,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return verifiedUser;
  } catch {
    return null;
  }
}

interface PendingReq {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let currentTrialToken = INITIAL_UPSTREAM_TOKEN;

async function refreshPublicTrialToken(): Promise<string | null> {
  try {
    const res = await fetch(`${UPSTREAM_HTTP_BASE}/docs`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/id=["']trialToken["'][^>]*>([^<]+)</i);
    const nextToken = match?.[1]?.trim();
    if (nextToken && nextToken !== currentTrialToken) {
      currentTrialToken = nextToken;
      return nextToken;
    }
    return nextToken || null;
  } catch {
    return null;
  }
}

class UpstreamBridge {
  private ws: WebSocket | null = null;
  private isAuthed = false;
  private connectingPromise: Promise<void> | null = null;
  private reqCounter = 0;
  private pending = new Map<string, PendingReq>();

  private connectWithToken(token: string, allowTrialRefresh: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      try {
        const socket = new WebSocket(UPSTREAM_WS_URL);
        this.ws = socket;
        this.isAuthed = false;

        const connectTimeout = setTimeout(() => {
          if (this.ws !== socket) return;
          this.connectingPromise = null;
          try {
            socket.close();
          } catch {
            // ignore
          }
          reject(new Error('Catalog service connection timed out'));
        }, 10000);

        socket.addEventListener('open', () => {
          if (this.ws !== socket) return;
          socket.send(JSON.stringify({ type: 'auth', token }));
        });

        socket.addEventListener('message', async (event) => {
          try {
            const msg = JSON.parse(String(event.data));
            if (msg.type === 'auth') {
              clearTimeout(connectTimeout);
              if (msg.error) {
                if (this.ws === socket) {
                  this.isAuthed = false;
                  this.ws = null;
                }
                try {
                  socket.close();
                } catch {
                  // ignore
                }
                if (allowTrialRefresh && token.startsWith('TRIAL-')) {
                  const refreshed = await refreshPublicTrialToken();
                  if (refreshed && refreshed !== token) {
                    this.connectWithToken(refreshed, false).then(resolve, reject);
                    return;
                  }
                }
                this.connectingPromise = null;
                reject(new Error('Catalog authentication failed'));
                return;
              }
              if (this.ws === socket) {
                this.isAuthed = true;
                this.connectingPromise = null;
              }
              resolve();
              return;
            }
            if (msg.type === 'ratelimit') {
              if (
                msg.id &&
                this.pending.has(msg.id) &&
                (msg.status === 429 || msg.error)
              ) {
                const p = this.pending.get(msg.id)!;
                clearTimeout(p.timer);
                this.pending.delete(msg.id);
                p.reject(new Error('Catalog rate limit reached, please retry shortly.'));
              }
              return;
            }
            if (msg.id && this.pending.has(msg.id)) {
              const p = this.pending.get(msg.id)!;
              clearTimeout(p.timer);
              this.pending.delete(msg.id);
              p.resolve(msg);
            }
          } catch {
            // ignore parse failure
          }
        });

        socket.addEventListener('close', () => {
          clearTimeout(connectTimeout);
          if (this.ws !== socket) return;
          this.isAuthed = false;
          this.ws = null;
          this.connectingPromise = null;
          for (const [id, p] of this.pending.entries()) {
            clearTimeout(p.timer);
            p.reject(new Error('Catalog connection closed'));
            this.pending.delete(id);
          }
        });

        socket.addEventListener('error', () => {
          clearTimeout(connectTimeout);
          if (this.ws !== socket) return;
          this.isAuthed = false;
          this.connectingPromise = null;
          reject(new Error('Catalog connection error'));
        });
      } catch (err) {
        this.connectingPromise = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.isAuthed) {
      return Promise.resolve();
    }
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    const activeToken = process.env.ANICHIN_API_KEY || currentTrialToken;
    const isTrialMode = !process.env.ANICHIN_API_KEY || process.env.ANICHIN_API_KEY.startsWith('TRIAL-');
    this.connectingPromise = this.connectWithToken(activeToken, isTrialMode);
    return this.connectingPromise;
  }

  private resetSocket() {
    this.isAuthed = false;
    this.connectingPromise = null;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      p.reject(new Error('Catalog connection reset'));
      this.pending.delete(id);
    }
  }

  private consecutiveTimeouts = 0;

  async execute(
    source: string,
    apiPath: string,
    params: Record<string, string> = {},
    allowRetry = true,
    timeoutMs = 12000
  ): Promise<any> {
    await this.ensureConnected();
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Catalog service unavailable');
    }

    const id = `req_${++this.reqCounter}`;
    try {
      const result = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          this.consecutiveTimeouts += 1;
          if (this.consecutiveTimeouts >= 6) {
            this.consecutiveTimeouts = 0;
            this.resetSocket();
          }
          reject(new Error('Catalog request timed out'));
        }, timeoutMs);

        this.pending.set(id, { resolve, reject, timer });
        this.ws!.send(
          JSON.stringify({
            id,
            action: 'execute',
            source,
            path: apiPath,
            params,
          })
        );
      });
      this.consecutiveTimeouts = 0;
      return result;
    } catch (err) {
      if (allowRetry) {
        this.resetSocket();
        return this.execute(source, apiPath, params, false, timeoutMs);
      }
      throw err;
    }
  }
}

const upstreamBridge = new UpstreamBridge();

let wsRateLimitedUntil = 0;

async function fetchUpstream(
  source: string,
  apiPath: string,
  params: Record<string, string> = {},
  ttlMs = 120000,
  opts?: { timeoutMs?: number; allowRetry?: boolean; skipCache?: boolean; skipStale?: boolean }
): Promise<any> {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  const cacheKey = `${source}/${apiPath}?${qs}`;
  if (!opts?.skipCache) {
    const cached = getCached<any>(cacheKey);
    if (cached) return cached;
  }

  const customKey = process.env.ANICHIN_API_KEY;
  if (customKey && !customKey.startsWith('TRIAL-')) {
    try {
      const url = `${UPSTREAM_HTTP_BASE}/${source}/${apiPath}${qs ? `?${qs}` : ''}`;
      const res = await fetch(url, {
        headers: {
          'X-API-Key': customKey,
          'User-Agent': 'Mozilla/5.0',
        },
        signal: AbortSignal.timeout(opts?.timeoutMs ?? 15000),
      });
      if (res.ok) {
        const json = await res.json();
        setCached(cacheKey, json, ttlMs);
        return json;
      }
    } catch {
      // Fallback to miniapp HTTP / WS bridge
    }
  }

  let miniappHttpStatus = 0;
  try {
    const miniappUrl = `${MINIAPP_API_BASE}/${source}/${apiPath}${qs ? `?${qs}` : ''}`;
    const res = await fetch(miniappUrl, {
      headers: {
        Accept: 'application/json',
        Origin: MINIAPP_ORIGIN,
        Referer: `${MINIAPP_ORIGIN}/`,
        'User-Agent': 'Mozilla/5.0',
      },
      signal: AbortSignal.timeout(opts?.timeoutMs ?? 12000),
    });
    miniappHttpStatus = res.status;
    if (res.ok) {
      const json = (await res.json()) as { error?: unknown; code?: unknown } | null;
      const codeNum = json?.code !== undefined ? Number(json.code) : 200;
      if (json && !json.error && (Number.isNaN(codeNum) || codeNum < 400)) {
        setCached(cacheKey, json, ttlMs);
        return json;
      }
    }
  } catch {
    // Fallback to WS bridge
  }

  if (Date.now() < wsRateLimitedUntil) {
    const err = new Error('Requested content is currently unavailable') as Error & {
      statusCode?: number;
      status?: number;
    };
    err.statusCode = miniappHttpStatus || 502;
    err.status = miniappHttpStatus || 502;
    throw err;
  }

  const maxAttempts = opts?.allowRetry === false ? 1 : 2;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const msg = await upstreamBridge.execute(
        source,
        apiPath,
        params,
        attempt === 0 && (opts?.allowRetry ?? true),
        opts?.timeoutMs ?? 12000
      );
      const status = Number(msg.status || 0);
      if (msg.error || status >= 400) {
        if (status === 429) {
          wsRateLimitedUntil = Date.now() + 60 * 1000;
        }
        const isTransient = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
        if (isTransient && attempt + 1 < maxAttempts) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        const message =
          status === 429
            ? 'AI Dramas catalog is temporarily rate-limited by the upstream provider. Configure a dedicated ANICHIN_API_KEY or retry shortly.'
            : 'Requested content is currently unavailable';
        const err = new Error(message) as Error & {
          statusCode?: number;
          status?: number;
          code?: string;
        };
        err.statusCode = status || 502;
        err.status = status || 502;
        if (status === 429) err.code = 'UPSTREAM_RATE_LIMIT';
        throw err;
      }

      const payload = msg.data ?? msg;
      setCached(cacheKey, payload, ttlMs);
      return payload;
    } catch (err) {
      lastError = err;
      const errStatus = Number((err as { status?: number; statusCode?: number })?.status || (err as { statusCode?: number })?.statusCode || 0);
      if (attempt + 1 < maxAttempts && (errStatus === 0 || errStatus >= 500 || errStatus === 429)) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      break;
    }
  }

  if (!opts?.skipCache && !opts?.skipStale) {
    const stale = getStaleCached<any>(cacheKey);
    if (stale) return stale;
  }
  throw lastError instanceof Error ? lastError : new Error('Requested content is currently unavailable');
}

function asString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  return fallback;
}

function asNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseInt(val, 10);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function resolveMediaUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('//')) return `https:${rawUrl}`;
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) return rawUrl;
  if (rawUrl.startsWith('/api/')) return `${MINIAPP_ORIGIN}${rawUrl}`;
  if (rawUrl.startsWith('/')) return `${UPSTREAM_HTTP_BASE}${rawUrl}`;
  return rawUrl;
}

function sanitizeImageUrl(rawUrl: unknown): string {
  const resolved = resolveMediaUrl(asString(rawUrl));
  if (!resolved) return '';
  try {
    const u = new URL(resolved);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (isBlockedHostname(u.hostname)) return '';
    if (u.protocol === 'http:' || u.origin === UPSTREAM_HTTP_BASE || u.origin === MINIAPP_ORIGIN) {
      return `/api/dramas/proxy?t=${encodeURIComponent(createProxyToken(u.href))}`;
    }
    return u.href;
  } catch {
    return '';
  }
}

const NON_PLAYLIST_EXT_RE =
  /\.(?:ts|m4s|m4a|m4v|mp4|webm|mkv|aac|mp3|ogg|key|bin|jpg|jpeg|png|webp|gif|svg|ico|woff2?|vtt|srt|ass)$/i;

function isHlsStreamUrl(rawUrl: string): boolean {
  const low = String(rawUrl || '').toLowerCase();
  let pathname = low;
  try {
    pathname = new URL(rawUrl).pathname.toLowerCase();
  } catch {
    pathname = low.split(/[?#]/)[0] || low;
  }
  if (pathname.endsWith('.m3u8') || pathname.endsWith('.m3u')) return true;
  if (NON_PLAYLIST_EXT_RE.test(pathname)) return false;
  return low.includes('mpegurl') || /\/hls\/?$/i.test(pathname);
}

function normalizeDramaItem(raw: any, internalSource: string) {
  const rawId = asString(raw.dramaId || raw.id || raw.bookId || raw.shortPlayId || raw.seriesId);
  const title = asString(raw.title || raw.name || raw.bookName || raw.shortPlayName, 'Untitled Series');
  const rawCover = asString(raw.cover || raw.posterImg || raw.coverWap || raw.verticalCover || raw.image || raw.thumb);
  const cover = sanitizeImageUrl(rawCover) || rawCover;
  const description = asString(raw.description || raw.synopsis || raw.intro || raw.summary);
  const totalEpisodes = asNumber(
    raw.totalEpisodes ??
      raw.total_episodes ??
      raw.episodesCount ??
      raw.episode_count ??
      raw.chapterCount ??
      raw.chapter_count ??
      (Array.isArray(raw.episodes) ? raw.episodes.length : raw.episodes),
    0
  );
  const completedRaw = raw.isCompleted ?? raw.completed ?? raw.status;
  const isCompleted = completedRaw === '1' || completedRaw === 1 || completedRaw === true || completedRaw === 'completed';
  const language = asString(raw.defaultLanguage || raw.language || raw.lang || 'en');
  const categories = Array.isArray(raw.categoryNames)
    ? raw.categoryNames.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
    : Array.isArray(raw.tags)
      ? raw.tags.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      : Array.isArray(raw.genres)
        ? raw.genres.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];

  return {
    id: rawId ? encodeSeriesId(internalSource, rawId) : '',
    platform: 'anichin',
    source: internalSource,
    title,
    cover,
    description,
    synopsis: description,
    totalEpisodes,
    isCompleted,
    language,
    categories,
    genres: categories,
    views: asString(raw.views || raw.playCount || raw.viewCount || ''),
    verifiedPlayable: false,
  };
}

function extractItemsArray(payload: any): { items: any[]; hasMore: boolean } {
  if (!payload) return { items: [], hasMore: false };
  if (Array.isArray(payload)) return { items: payload, hasMore: false };
  if (Array.isArray(payload.items)) {
    return { items: payload.items, hasMore: Boolean(payload.hasMore) };
  }
  if (payload.data) {
    if (Array.isArray(payload.data)) return { items: payload.data, hasMore: Boolean(payload.hasMore) };
    if (Array.isArray(payload.data.items)) {
      return { items: payload.data.items, hasMore: Boolean(payload.data.hasMore ?? payload.hasMore) };
    }
    if (Array.isArray(payload.data.list)) {
      return { items: payload.data.list, hasMore: Boolean(payload.data.hasMore ?? payload.hasMore) };
    }
  }
  if (Array.isArray(payload.list)) {
    return { items: payload.list, hasMore: Boolean(payload.hasMore) };
  }
  return { items: [], hasMore: false };
}

function affirmativePlaybackFlag(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === 0) return false;
  if (typeof value === 'string' && ['', 'false', '0', 'none', 'no', 'off'].includes(value.trim().toLowerCase())) return false;
  return true;
}

function episodeIsLocked(value: any): boolean {
  // Providers may send contradictory fields. A false field must not mask a
  // separate affirmative payment/VIP restriction.
  return [value?.locked, value?.isLocked, value?.vip, value?.needPay].some(affirmativePlaybackFlag) ||
    value?.isFree === false || value?.isFree === 0 || value?.isFree === '0' ||
    (typeof value?.isFree === 'string' && value.isFree.trim().toLowerCase() === 'false');
}

function normalizeEpisodePlayback(payload: any, fallbackEp: number) {
  const root = payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data : payload;
  const number = asNumber(root?.episodeNumber ?? root?.number ?? root?.ep, fallbackEp);
  const hasDrmFlag = affirmativePlaybackFlag;
  const rootHasDrm = hasDrmFlag(root?.drm);
  const locked = episodeIsLocked(root);
  const primaryUrl = rootHasDrm
    ? ''
    : resolveMediaUrl(
        asString(root?.videoUrl || root?.playUrl || root?.url || root?.streamUrl || root?.hlsUrl || root?.mp4Url)
      );

  const qualities: { label: string; url: string; isDefault?: boolean }[] = [];
  const rawQualityArr = Array.isArray(root?.qualityList)
    ? root.qualityList
    : Array.isArray(root?.qualities)
      ? root.qualities
      : null;

  if (rawQualityArr && !rootHasDrm) {
    for (const q of rawQualityArr) {
      if (hasDrmFlag(q?.drm)) continue;
      const qUrl = resolveMediaUrl(asString(q?.url || q?.videoUrl || q?.playUrl));
      const qLabel = asString(q?.quality || q?.label || q?.resolution || q?.name, 'HD');
      if (qUrl && isValidExternalMediaUrl(qUrl)) {
        qualities.push({ label: qLabel, url: qUrl, isDefault: Boolean(q?.isDefault) });
      }
    }
  } else if (root?.qualities && typeof root.qualities === 'object' && !rootHasDrm) {
    for (const [k, v] of Object.entries(root.qualities)) {
      if (typeof v === 'string') {
        const resolved = resolveMediaUrl(v);
        if (resolved && isValidExternalMediaUrl(resolved)) {
          qualities.push({ label: k.toUpperCase(), url: resolved });
        }
      }
    }
  }

  if (primaryUrl && isValidExternalMediaUrl(primaryUrl) && !qualities.some((q) => q.url === primaryUrl)) {
    qualities.unshift({ label: 'Auto', url: primaryUrl });
  }

  const qualityRank = (label: string): number => {
    const m = label.match(/(\d{3,4})p/i);
    if (m) return Number(m[1]);
    if (/auto/i.test(label)) return 9999;
    return 0;
  };
  const defaultQuality = qualities.find((q) => q.isDefault) || qualities[0];
  const restSorted = qualities
    .filter((q) => !defaultQuality || q.url !== defaultQuality.url)
    .sort((a, b) => qualityRank(b.label) - qualityRank(a.label));
  const orderedQualities = defaultQuality ? [defaultQuality, ...restSorted] : qualities;

  const streams = orderedQualities.map((q) => {
    const token = createProxyToken(q.url);
    return {
      quality: q.label,
      resolution: q.label,
      url: q.url,
      proxyUrl: `/api/dramas/proxy?t=${encodeURIComponent(token)}`,
      format: isHlsStreamUrl(q.url) ? ('hls' as const) : ('mp4' as const),
    };
  });

  const subtitles: {
    lang: string;
    language: string;
    label: string;
    format: string;
    url: string;
    proxyUrl: string;
  }[] = [];
  const rawSubs = root?.subtitles || root?.tracks || root?.captions;
  if (Array.isArray(rawSubs)) {
    for (const s of rawSubs) {
      const sUrl = resolveMediaUrl(asString(s?.url || s?.src || s?.file));
      const sLang = asString(s?.lang || s?.language || s?.srclang || 'en');
      const sLabel = asString(s?.label || s?.name || sLang.toUpperCase());
      if (sUrl && isValidExternalMediaUrl(sUrl)) {
        subtitles.push({
          lang: sLang,
          language: sLang,
          label: sLabel,
          format: 'vtt',
          url: sUrl,
          proxyUrl: `/api/dramas/subtitle?url=${encodeURIComponent(sUrl)}`,
        });
      }
    }
  }

  return {
    title: asString(root?.title, `Episode ${number}`),
    number,
    episodeIndex: number,
    totalEpisodes: asNumber(root?.totalEpisodes ?? root?.total_episodes, 0),
    nextVideoId: null,
    prevVideoId: null,
    locked,
    videoUrl: defaultQuality?.url || primaryUrl || '',
    qualities: orderedQualities.map(({ label, url }) => ({ label, url })),
    streams,
    subtitles,
    playable: !locked && streams.length > 0,
  };
}

function interleaveArrays<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (i < list.length) out.push(list[i]);
    }
  }
  return out;
}

async function fetchCollectionFeed(collectionId: string, page: number, lang: string) {
  const feedCacheKey = `anichin_feed:${collectionId}:${page}:${lang}`;
  const cachedFeed = getCached<{ items: ReturnType<typeof normalizeDramaItem>[]; hasMore: boolean }>(feedCacheKey);
  if (cachedFeed && cachedFeed.items.length > 0) {
    return cachedFeed;
  }

  const paramsBase: Record<string, string> = {};
  if (lang) paramsBase.lang = lang;

  let targets: { src: string; path: string; paginated?: boolean }[] = [];
  if (collectionId === 'trending') {
    targets = [
      { src: 'dramabox', path: 'trending' },
      { src: 'reelshort', path: 'trending' },
      { src: 'shortmax', path: 'trending' },
      { src: 'netshort', path: 'trending' },
      { src: 'goodshort', path: 'trending' },
      { src: 'dramawave', path: 'trending' },
      { src: 'flickreels', path: 'trending' },
      { src: 'freereels', path: 'trending' },
      { src: 'idrama', path: 'trending' },
      { src: 'dramanova', path: 'hot' },
      { src: 'starshort', path: 'trending' },
      { src: 'dramabite', path: 'trending' },
    ];
  } else if (collectionId === 'foryou') {
    targets = [
      { src: 'dramabox', path: 'foryou', paginated: true },
      { src: 'reelshort', path: 'foryou', paginated: true },
      { src: 'shortmax', path: 'foryou', paginated: true },
      { src: 'netshort', path: 'foryou', paginated: true },
      { src: 'dramawave', path: 'foryou', paginated: true },
      { src: 'flickreels', path: 'foryou', paginated: true },
      { src: 'idrama', path: 'foryou', paginated: true },
      { src: 'starshort', path: 'foryou', paginated: true },
      { src: 'dramabite', path: 'foryou', paginated: true },
    ];
  } else if (collectionId === 'top-ranked') {
    targets = [
      { src: 'dramabox', path: 'hotrank' },
      { src: 'flickreels', path: 'hotrank' },
      { src: 'freereels', path: 'hotrank' },
      { src: 'dramabite', path: 'hotrank' },
      { src: 'shortmax', path: 'trending' },
      { src: 'netshort', path: 'trending' },
      { src: 'idrama', path: 'trending' },
      { src: 'reelshort', path: 'trending' },
      { src: 'goodshort', path: 'trending' },
      { src: 'dramanova', path: 'hot' },
    ];
  } else if (collectionId === 'recommended') {
    targets = [
      { src: 'dramabox', path: 'recommended' },
      { src: 'dramawave', path: 'homepage' },
      { src: 'reelshort', path: 'homepage' },
      { src: 'shortmax', path: 'homepage' },
      { src: 'netshort', path: 'homepage' },
      { src: 'goodshort', path: 'homepage' },
      { src: 'flickreels', path: 'homepage' },
      { src: 'freereels', path: 'homepage' },
      { src: 'idrama', path: 'homepage' },
      { src: 'dramabite', path: 'homepage' },
      { src: 'starshort', path: 'trending' },
    ];
  } else if (collectionId === 'new-releases') {
    targets = [
      { src: 'dramabox', path: 'latest', paginated: true },
      { src: 'reelshort', path: 'latest', paginated: true },
      { src: 'shortmax', path: 'latest', paginated: true },
      { src: 'netshort', path: 'latest', paginated: true },
      { src: 'dramawave', path: 'latest', paginated: true },
      { src: 'flickreels', path: 'latest', paginated: true },
      { src: 'idrama', path: 'latest', paginated: true },
      { src: 'dramabite', path: 'latest', paginated: true },
      { src: 'starshort', path: 'latest', paginated: true },
    ];
  } else if (collectionId === 'romance') {
    targets = [
      { src: 'dramabox', path: 'foryou', paginated: true },
      { src: 'reelshort', path: 'homepage' },
      { src: 'netshort', path: 'trending' },
      { src: 'dramawave', path: 'homepage' },
      { src: 'idrama', path: 'trending' },
      { src: 'goodshort', path: 'homepage' },
      { src: 'starshort', path: 'foryou', paginated: true },
      { src: 'dramabite', path: 'foryou', paginated: true },
      { src: 'flickreels', path: 'trending' },
      { src: 'shortmax', path: 'trending' },
    ];
  } else {
    targets = [
      { src: 'dramabox', path: 'trending' },
      { src: 'reelshort', path: 'trending' },
      { src: 'shortmax', path: 'trending' },
      { src: 'netshort', path: 'trending' },
      { src: 'dramawave', path: 'trending' },
      { src: 'flickreels', path: 'trending' },
      { src: 'idrama', path: 'trending' },
      { src: 'starshort', path: 'trending' },
      { src: 'dramabite', path: 'trending' },
    ];
  }

  const results = await Promise.allSettled(
    targets.map(async (t) => {
      const params = { ...paramsBase };
      if (t.paginated || page > 1) params.page = String(page);
      const raw = await fetchUpstream(t.src, t.path, params, 180000, {
        timeoutMs: 4200,
        allowRetry: false,
      });
      const { items, hasMore } = extractItemsArray(raw);
      return {
        hasMore,
        items: items.map((item) => normalizeDramaItem(item, t.src)).filter((d) => d.id && d.title && d.cover),
      };
    })
  );

  const lists: ReturnType<typeof normalizeDramaItem>[][] = [];
  let anyHasMore = false;
  let rateLimitError: (Error & { status?: number; statusCode?: number }) | null = null;
  let firstError: unknown = null;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.items.length > 0) {
        lists.push(r.value.items);
        if (r.value.hasMore) anyHasMore = true;
      }
    } else {
      if (!firstError) firstError = r.reason;
      const reasonStatus = Number(
        (r.reason as { status?: number; statusCode?: number })?.status ||
          (r.reason as { statusCode?: number })?.statusCode ||
          0
      );
      if (reasonStatus === 429 && !rateLimitError) {
        rateLimitError = r.reason as Error & { status?: number; statusCode?: number };
      }
    }
  }

  const merged = interleaveArrays(lists);
  const seenTitles = new Set<string>();
  const deduped = merged.filter((item) => {
    const key = item.title.toLowerCase();
    if (seenTitles.has(key)) return false;
    seenTitles.add(key);
    return true;
  });

  if (deduped.length === 0) {
    const staleFeed = getStaleCached<{ items: ReturnType<typeof normalizeDramaItem>[]; hasMore: boolean }>(feedCacheKey);
    if (staleFeed && staleFeed.items.length > 0) {
      return staleFeed;
    }
    if (lists.length === 0 && (rateLimitError || firstError)) {
      throw rateLimitError || firstError;
    }
  }

  const result = {
    items: deduped,
    hasMore: anyHasMore || collectionId === 'foryou' || collectionId === 'new-releases' || collectionId === 'romance',
  };
  if (result.items.length > 0) {
    setCached(feedCacheKey, result, 3 * 60 * 1000);
  }
  return result;
}

function srtToVtt(srtText: string): string {
  const normalized = srtText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (/^WEBVTT/i.test(normalized)) return normalized;
  const converted = normalized.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}\n`;
}

function rewriteM3u8Playlist(
  manifest: string,
  baseUrl: string,
  headers?: Record<string, string>
): string {
  const makeProxied = (rawRef: string) => {
    try {
      const abs = new URL(rawRef, baseUrl);
      if (abs.protocol !== 'https:' && abs.protocol !== 'http:') return rawRef;
      if (isBlockedHostname(abs.hostname)) return rawRef;
      const tok = createProxyToken(abs.href, headers);
      return `/api/dramas/proxy?t=${encodeURIComponent(tok)}`;
    } catch {
      return rawRef;
    }
  };

  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_m, uri: string) => {
          return `URI="${makeProxied(uri)}"`;
        });
      }
      return makeProxied(trimmed);
    })
    .join('\n');
}

function sanitizeFilename(input: string): string {
  return (
    input
      .replace(/[^a-zA-Z0-9 _.-]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'ZeoStream_Episode'
  );
}

function extractWrappedMediaUrl(text: string): string | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      url?: unknown;
      hlsUrl?: unknown;
      videoUrl?: unknown;
      playUrl?: unknown;
      data?: { url?: unknown; hlsUrl?: unknown; videoUrl?: unknown };
    };
    const rawCandidate = asString(
      parsed?.url ||
        parsed?.hlsUrl ||
        parsed?.videoUrl ||
        parsed?.playUrl ||
        parsed?.data?.url ||
        parsed?.data?.hlsUrl ||
        parsed?.data?.videoUrl
    );
    const resolved = resolveMediaUrl(rawCandidate);
    if (resolved && isValidExternalMediaUrl(resolved)) {
      return resolved;
    }
  } catch {
    // Not a JSON redirect wrapper
  }
  return null;
}

async function resolveHlsSegmentUrls(playlistUrl: string, depth = 0): Promise<string[]> {
  if (depth > 3 || !isValidExternalMediaUrl(playlistUrl)) {
    throw new Error('Invalid HLS playlist URL');
  }
  const res = await fetch(playlistUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('Failed to load HLS playlist');
  const text = await res.text();
  if (!/#EXTM3U/i.test(text)) {
    const unwrapped = extractWrappedMediaUrl(text);
    if (unwrapped && unwrapped !== playlistUrl) {
      return resolveHlsSegmentUrls(unwrapped, depth + 1);
    }
    throw new Error('Invalid HLS playlist content');
  }
  const effectiveBase = res.url || playlistUrl;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const streamInfIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
      streamInfIndices.push(i);
    }
  }
  if (streamInfIndices.length > 0) {
    let bestUrl = '';
    let bestBw = -1;
    for (const idx of streamInfIndices) {
      const bwMatch = lines[idx].match(/BANDWIDTH=(\d+)/);
      const bw = bwMatch ? Number(bwMatch[1]) : 0;
      const nextLine = lines[idx + 1];
      if (nextLine && !nextLine.startsWith('#') && bw >= bestBw) {
        const candidate = new URL(nextLine, effectiveBase).toString();
        if (isValidExternalMediaUrl(candidate)) {
          bestBw = bw;
          bestUrl = candidate;
        }
      }
    }
    if (bestUrl) {
      return resolveHlsSegmentUrls(bestUrl, depth + 1);
    }
  }

  const segments: string[] = [];
  for (const line of lines) {
    if (!line.startsWith('#')) {
      const segUrl = new URL(line, effectiveBase).toString();
      if (isValidExternalMediaUrl(segUrl)) {
        segments.push(segUrl);
      }
    }
  }
  return segments;
}

async function fetchSeriesDetailNormalized(
  opaqueId: string,
  lang: string,
  upstreamOpts?: { timeoutMs?: number; allowRetry?: boolean; forceRefresh?: boolean; strictEpisodeNumbers?: boolean }
) {
  const decoded = decodeSeriesId(opaqueId);
  if (!decoded) {
    const err = new Error('Invalid series identifier') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const raw = await fetchUpstream(decoded.src, 'detail', { id: decoded.rawId, lang }, 60000, {
    timeoutMs: upstreamOpts?.timeoutMs,
    allowRetry: upstreamOpts?.allowRetry,
    skipCache: Boolean(upstreamOpts?.forceRefresh),
    // Automation may reuse the current 60-second detail cache, never an
    // unbounded stale fallback when deciding whether a series is complete.
    skipStale: Boolean(upstreamOpts?.strictEpisodeNumbers),
  });
  const detailNode = raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
  const summary = normalizeDramaItem({ ...detailNode, id: decoded.rawId }, decoded.src);
  const explicitCount = detailNode?.totalEpisodes ?? detailNode?.total_episodes ??
    detailNode?.episodesCount ?? detailNode?.episode_count ?? detailNode?.chapterCount ??
    detailNode?.chapter_count ?? (Array.isArray(detailNode?.episodes) ? undefined : detailNode?.episodes);
  const authoritativeEpisodeCount = (typeof explicitCount === 'number' ||
    (typeof explicitCount === 'string' && /^[1-9][0-9]{0,4}$/.test(explicitCount))) ? Number(explicitCount) : 0;
  const episodeCountVerified = Number.isSafeInteger(authoritativeEpisodeCount) &&
    authoritativeEpisodeCount > 0 && authoritativeEpisodeCount <= 10000;

  const rawEpisodes = Array.isArray(detailNode?.episodes)
    ? detailNode.episodes
    : Array.isArray(detailNode?.chapters)
      ? detailNode.chapters
      : Array.isArray(detailNode?.list)
        ? detailNode.list
        : [];

  const sourceNumbers = rawEpisodes.map((ep: any, idx: number) =>
    Number(ep.episodeNumber ?? ep.number ?? ep.ep ?? ep.chapterIndex ?? idx + 1));
  const zeroBasedEpisodeList = episodeCountVerified && rawEpisodes.length === authoritativeEpisodeCount &&
    [...sourceNumbers].sort((a: number, b: number) => a - b).every((number: number, index: number) => number === index);
  const episodes: Array<{
    id: string;
    index: number;
    number: number;
    title: string;
    locked: boolean;
  }> = rawEpisodes.map((ep: any, idx: number) => {
    const rawNumber = ep.episodeNumber ?? ep.number ?? ep.ep ?? ep.chapterIndex ?? idx + 1;
    const num = upstreamOpts?.strictEpisodeNumbers
      ? Number(rawNumber) + (zeroBasedEpisodeList ? 1 : 0)
      : asNumber(rawNumber, idx + 1);
    const title = asString(ep.episodeTitle || ep.title || ep.name, `Episode ${num}`);
    const locked = episodeIsLocked(ep);
    return {
      id: String(num),
      index: num,
      number: num,
      title,
      locked,
    };
  });

  if (episodes.length === 0 && summary.totalEpisodes > 0) {
    // Automation only needs an explicitly verified first episode when the
    // provider omits its episode list; never expand an untrusted large count.
    const count = upstreamOpts?.strictEpisodeNumbers ? 1 : summary.totalEpisodes;
    for (let i = 1; i <= count; i++) {
      episodes.push({ id: String(i), index: i, number: i, title: `Episode ${i}`, locked: false });
    }
  }

  return {
    ...summary,
    id: opaqueId,
    totalEpisodes: summary.totalEpisodes || episodes.length,
    // Automation must not infer series completion from a synthesized or partial
    // episode list. Only an explicit provider count is authoritative.
    authoritativeEpisodeCount: episodeCountVerified ? authoritativeEpisodeCount : null,
    episodeCountVerified,
    chapters: episodes,
    episodes,
  };
}

async function fetchEpisodeStreamNormalized(
  opaqueId: string,
  ep: string,
  lang: string,
  upstreamOpts?: { timeoutMs?: number; allowRetry?: boolean; forceRefresh?: boolean }
) {
  const decoded = decodeSeriesId(opaqueId);
  if (!decoded) {
    const err = new Error('Invalid series identifier') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const epNum = Math.max(1, asNumber(ep, 1));
  const verifiedKey = `anichin_verified_ep:${decoded.src}:${decoded.rawId}:${epNum}:${lang}`;
  if (!upstreamOpts?.forceRefresh) {
    const cached = getCached<ReturnType<typeof normalizeEpisodePlayback>>(verifiedKey);
    if (cached) return cached;
  }

  const raw = await fetchUpstream(
    decoded.src,
    'episode',
    { id: decoded.rawId, ep: String(epNum), lang },
    30000,
    {
      timeoutMs: upstreamOpts?.timeoutMs ?? 12000,
      allowRetry: upstreamOpts?.allowRetry ?? true,
      skipCache: Boolean(upstreamOpts?.forceRefresh),
    }
  );
  const playback = normalizeEpisodePlayback(raw, epNum);

  if (!playback.playable) {
    if (epNum === 1) {
      setCached(`anichin_unplayable:${opaqueId}:${lang}`, true, 15 * 60 * 1000);
    }
  } else if (playback.streams.length > 0) {
    setCached(verifiedKey, playback, 5 * 60 * 1000);
  }
  return playback;
}

type NormalizedDramaItem = ReturnType<typeof normalizeDramaItem>;
type NormalizedDramaPlayback = ReturnType<typeof normalizeEpisodePlayback>;
type VerifiedDramaItem = NormalizedDramaItem & { firstVideo: NormalizedDramaPlayback };

async function verifyDramasPlayable(
  candidates: NormalizedDramaItem[],
  lang: string,
  limit: number,
  skipVerifiedCount = 0,
  budgetMs = 7500
): Promise<{ items: VerifiedDramaItem[]; hasMoreCandidates: boolean }> {
  const verified: VerifiedDramaItem[] = [];
  const deadline = Date.now() + budgetMs;
  const targetTotal = skipVerifiedCount + limit;
  const BATCH_SIZE = 10;
  let cursor = 0;

  while (cursor < candidates.length && verified.length < targetTotal && Date.now() < deadline) {
    const batch = candidates.slice(cursor, cursor + BATCH_SIZE);
    cursor += batch.length;

    const checks = await Promise.allSettled(
      batch.map(async (item): Promise<VerifiedDramaItem | null> => {
        if (!item.id || getCached<boolean>(`anichin_unplayable:${item.id}:${lang}`)) {
          return null;
        }
        try {
          const playback = await fetchEpisodeStreamNormalized(item.id, '1', lang, {
            timeoutMs: 4200,
            allowRetry: false,
          });
          if (playback && playback.playable && !playback.locked && playback.streams.length > 0) {
            return {
              ...item,
              verifiedPlayable: true,
              firstVideo: playback,
            };
          }
        } catch {
          // Mark failed / timed out episode checks unplayable briefly so feeds stay clean
        }
        setCached(`anichin_unplayable:${item.id}:${lang}`, true, 15 * 60 * 1000);
        return null;
      })
    );

    for (const r of checks) {
      if (r.status === 'fulfilled' && r.value) {
        verified.push(r.value);
      }
    }
  }

  const sliced = verified.slice(skipVerifiedCount, skipVerifiedCount + limit);
  const hasMoreVerified = verified.length > skipVerifiedCount + limit;
  return {
    items: sliced,
    hasMoreCandidates: hasMoreVerified || cursor < candidates.length,
  };
}

type AutomationCatalogMode = 'approved' | 'automatic';
interface AutomationCatalogEntry {
  approved: true;
  drama_id: string;
  source_drama_id?: string;
  title: string;
  episode: number;
  episode_count?: number;
  watch_url: string;
  description?: string;
  lang: 'en';
}

const AUTOMATION_MAX_PAGE = 10;
const AUTOMATION_MAX_LIMIT = 12;
const AUTOMATION_MAX_CANDIDATES = 24;
const AUTOMATION_CATALOG_BUDGET_MS = 24000;

function automationAuthorized(req: IncomingMessage): boolean {
  const secret = process.env.ZEOSTREAM_MEDIA_SERVICE_KEY || '';
  if (secret.length < 32 || secret.length > 4096 || !/^[\x21-\x7e]+$/.test(secret)) return false;
  const actual = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from('Bearer ' + secret);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function automationCatalogMode(): AutomationCatalogMode {
  const mode = process.env.AUTOMATION_CATALOG_MODE || 'approved';
  if (mode !== 'approved' && mode !== 'automatic') throw new Error('invalid_catalog');
  return mode;
}

function durableAutomationId(value: unknown): value is string {
  if (typeof value !== 'string' || !/^zs_(?!ref_)[A-Za-z0-9_-]{1,120}$/.test(value)) return false;
  const decoded = decodeSeriesId(value);
  if (!decoded) return false;
  // Reject permissive/noncanonical base64 decoding and instance-local aliases.
  const provider = INTERNAL_CATALOGS.indexOf(decoded.src);
  return provider >= 0 && value === `zs_${Buffer.from(`${provider}:${decoded.rawId}`, 'utf8').toString('base64url')}`;
}

function automationText(value: unknown, maximum: number): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, maximum * 4).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maximum);
}

function automationWatchUrl(sourceId: string, episode: number): string {
  // Raw zs_ IDs are supported by WatchPage and work without a browser-local
  // title-to-slug cache. Never take a watch URL from an upstream provider.
  return `https://www.zeoz.me/watch/${encodeURIComponent(sourceId)}?season=1&episode=${episode}`;
}

function approvedAutomationCatalog(): AutomationCatalogEntry[] {
  const raw = process.env.AUTOMATION_APPROVED_CATALOG || '[]';
  if (raw.length > 65536) throw new Error('invalid_catalog');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > AUTOMATION_MAX_PAGE * AUTOMATION_MAX_LIMIT) {
    throw new Error('invalid_catalog');
  }
  const entries: AutomationCatalogEntry[] = [];
  const seen = new Set<string>();
  for (const candidate of parsed) {
    if (!candidate || typeof candidate !== 'object' || candidate.approved !== true) continue;
    const sourceId = candidate.source_drama_id ?? candidate.drama_id;
    const title = automationText(candidate.title, 250);
    if (!durableAutomationId(candidate.drama_id) || !durableAutomationId(sourceId) ||
        !Number.isSafeInteger(candidate.episode) || candidate.episode < 1 || candidate.episode > 10000 ||
        !title || (candidate.lang !== undefined && candidate.lang !== 'en')) {
      throw new Error('invalid_catalog');
    }
    const identity = `${sourceId}:${candidate.episode}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const description = automationText(candidate.description, 1600);
    entries.push({
      approved: true, drama_id: candidate.drama_id,
      ...(candidate.source_drama_id !== undefined ? { source_drama_id: sourceId } : {}),
      title, episode: candidate.episode, watch_url: automationWatchUrl(sourceId, candidate.episode),
      ...(description ? { description } : {}), lang: 'en',
    });
  }
  return entries;
}

function automationPositiveInteger(value: string | null, fallback: number, maximum: number): number | null {
  if (value === null) return fallback;
  if (!/^[1-9][0-9]{0,4}$/.test(value)) return null;
  const result = Number(value);
  return Number.isSafeInteger(result) && result <= maximum ? result : null;
}

async function withinAutomationDeadline<T>(work: () => Promise<T>, deadline: number, capMs: number): Promise<T> {
  const remaining = Math.min(capMs, deadline - Date.now());
  if (remaining <= 0) throw new Error('source_timeout');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('source_timeout')), remaining); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function describeAutomationSeries(
  id: string,
  deadline: number,
  fallback?: { title?: string; description?: string }
): Promise<{ entry: AutomationCatalogEntry; detail: Awaited<ReturnType<typeof fetchSeriesDetailNormalized>> } | null> {
  if (!durableAutomationId(id)) return null;
  const detail = await withinAutomationDeadline(() => fetchSeriesDetailNormalized(id, 'en', {
    timeoutMs: 3500, allowRetry: false, strictEpisodeNumbers: true,
  }), deadline, 6000);
  if (!detail.episodeCountVerified || !detail.authoritativeEpisodeCount) return null;
  const title = automationText(detail.title === 'Untitled Series' ? fallback?.title : detail.title, 250);
  if (!title || title === 'Untitled Series') return null;
  const description = automationText(detail.description || fallback?.description, 1600);
  return {
    entry: { approved: true, drama_id: id, source_drama_id: id, title, episode: 1,
      episode_count: detail.authoritativeEpisodeCount,
      watch_url: automationWatchUrl(id, 1), ...(description ? { description } : {}), lang: 'en' },
    detail,
  };
}

async function automationEpisodePlayback(
  id: string,
  episode: number,
  deadline: number,
  detail?: Awaited<ReturnType<typeof fetchSeriesDetailNormalized>>
): Promise<NormalizedDramaPlayback | null> {
  if (detail && (!detail.episodeCountVerified || !detail.authoritativeEpisodeCount ||
      episode > detail.authoritativeEpisodeCount || detail.episodes.some(item => item.number === episode && item.locked))) return null;
  // Keep the application's established 1-based upstream ep argument. A
  // zero-based chapterIndex in detail metadata does not redefine that API.
  const playback = await withinAutomationDeadline(() => fetchEpisodeStreamNormalized(id, String(episode), 'en', {
    timeoutMs: 3500, allowRetry: false, forceRefresh: true,
  }), deadline, 6000);
  if (!playback.playable || playback.locked || playback.number !== episode ||
      !playback.streams.some(stream => stream.format === 'mp4' || stream.format === 'hls')) return null;
  return playback;
}

async function automaticAutomationEntry(id: string, deadline: number, fallback?: NormalizedDramaItem) {
  const described = await describeAutomationSeries(id, deadline, fallback);
  if (!described) return null;
  // New series always begin at Episode 1. Never silently skip a locked intro
  // or jump ahead to another unlocked episode.
  const playback = await automationEpisodePlayback(id, 1, deadline, described.detail);
  return playback ? { entry: described.entry, playback } : null;
}

async function automationCatalogPage(mode: AutomationCatalogMode, page: number, limit: number) {
  if (mode === 'approved') {
    const catalog = approvedAutomationCatalog();
    const offset = (page - 1) * limit;
    const nextPage = page < AUTOMATION_MAX_PAGE && catalog.length > offset + limit ? page + 1 : null;
    const deadline = Date.now() + AUTOMATION_CATALOG_BUDGET_MS;
    const lookedUp = await Promise.allSettled(catalog.slice(offset, offset + limit).map(async entry => {
      const described = await describeAutomationSeries(entry.source_drama_id || entry.drama_id, deadline, entry);
      return described ? { ...entry, episode_count: described.entry.episode_count } : null;
    }));
    const items = lookedUp.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
    return { mode, items, page, next_page: nextPage, has_more: nextPage !== null };
  }
  const deadline = Date.now() + AUTOMATION_CATALOG_BUDGET_MS;
  const feed = await withinAutomationDeadline(() => fetchCollectionFeed('new-releases', page, 'en'), deadline, 8000);
  const candidates = feed.items.filter(item => durableAutomationId(item.id) && item.title && item.title !== 'Untitled Series')
    .slice(0, AUTOMATION_MAX_CANDIDATES);
  const items: AutomationCatalogEntry[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  for (let offset = 0; offset < candidates.length && items.length < limit && Date.now() < deadline; offset += 4) {
    const checked = await Promise.allSettled(candidates.slice(offset, offset + 4)
      .map(item => automaticAutomationEntry(item.id, deadline, item)));
    for (const result of checked) {
      if (result.status !== 'fulfilled' || !result.value || items.length >= limit) continue;
      const entry = result.value.entry;
      const titleKey = entry.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
      if (seenIds.has(entry.drama_id) || seenTitles.has(titleKey)) continue;
      seenIds.add(entry.drama_id);
      seenTitles.add(titleKey);
      items.push(entry);
    }
  }
  // Upstream feeds sometimes always claim hasMore; hard-stop at page 10.
  const nextPage = page < AUTOMATION_MAX_PAGE && feed.hasMore ? page + 1 : null;
  return { mode, items, page, next_page: nextPage, has_more: nextPage !== null };
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cacheControl = 'private, no-store'
): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(body));
}

function sendText(res: ServerResponse, status: number, contentType: string, body: string): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.end(body);
}

function handleApiError(res: ServerResponse, error: unknown): void {
  const errObj = error as Error & { status?: number; statusCode?: number; code?: string };
  const rawStatus = errObj?.status || errObj?.statusCode;
  const status = rawStatus && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 502;
  sendJson(res, status, {
    success: false,
    code: errObj?.code || 'UPSTREAM_ERROR',
    message: errObj?.message || 'Unable to reach AI Drama catalog right now.',
  });
}

export async function handleDramasApiRequest(
  req: IncomingMessage & { originalUrl?: string },
  res: ServerResponse
): Promise<void> {
  const rawUrl = req.originalUrl || req.url || '/';
  const parsedUrl = new URL(rawUrl, 'http://localhost');
  const pathname = parsedUrl.pathname.replace(/\/+$/, '');
  const searchParams = parsedUrl.searchParams;

  const actionMatch = pathname.match(/\/api\/dramas\/([^/]+)$/);
  const action = (actionMatch?.[1] || '').toLowerCase();

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { success: false, message: 'Method not allowed.' });
    return;
  }

  if (action === 'status') {
    sendJson(
      res,
      200,
      {
        success: true,
        configured: true,
        provider: 'anichin',
        collections: PUBLIC_COLLECTIONS,
      },
      'private, no-store'
    );
    return;
  }

  if (action === 'collections') {
    sendJson(
      res,
      200,
      {
        success: true,
        collections: PUBLIC_COLLECTIONS,
      },
      's-maxage=300, stale-while-revalidate=600'
    );
    return;
  }

  if (action === 'feed') {
    try {
      const collection = asString(searchParams.get('collection'), 'trending');
      const page = Math.max(1, asNumber(searchParams.get('page'), 1));
      const lang = asString(searchParams.get('lang'), 'en');
      const { items, hasMore } = await fetchCollectionFeed(collection, page, lang);
      sendJson(
        res,
        200,
        {
          success: true,
          collection,
          lang,
          page,
          hasMore,
          data: items,
          items,
        },
        items.length > 0 ? 's-maxage=45, stale-while-revalidate=120' : 'private, no-store'
      );
    } catch (error) {
      handleApiError(res, error);
    }
    return;
  }

  if (action === 'playable') {
    try {
      const requestedCollection = asString(searchParams.get('collection'), 'trending').toLowerCase();
      const collectionConfig = PUBLIC_COLLECTIONS.find((c) => c.id === requestedCollection) || PUBLIC_COLLECTIONS[0];
      const collection = collectionConfig.id;
      const page = Math.max(1, asNumber(searchParams.get('page'), 1));
      const limit = Math.min(36, Math.max(1, asNumber(searchParams.get('limit'), 24)));
      const lang = asString(searchParams.get('lang'), 'en');
      const excludeRaw = asString(searchParams.get('exclude'));
      const excludeKeys = new Set(
        excludeRaw
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );

      const isExcluded = (id: string) => {
        const low = id.toLowerCase();
        return excludeKeys.has(low) || excludeKeys.has(`anichin:${low}`);
      };

      const feedPage = collectionConfig.paginated ? page : 1;
      const feed = await fetchCollectionFeed(collection, feedPage, lang);

      const filtered = feed.items.filter((entry) => {
        if (!entry.id || !entry.title || !entry.cover) return false;
        if (isExcluded(entry.id)) return false;
        if (getCached<boolean>(`anichin_unplayable:${entry.id}:${lang}`)) return false;
        return true;
      });

      const skipCount = collectionConfig.paginated ? 0 : (page - 1) * limit;
      const verifiedResult = await verifyDramasPlayable(filtered, lang, limit, skipCount, 7500);
      const paged = verifiedResult.items;
      const hasMore = collectionConfig.paginated
        ? Boolean(feed.hasMore && paged.length > 0) || verifiedResult.hasMoreCandidates
        : verifiedResult.hasMoreCandidates;

      sendJson(
        res,
        200,
        {
          success: true,
          collection,
          platform: 'anichin',
          page,
          nextPage: page + 1,
          hasMore,
          partial: false,
          data: paged,
        },
        paged.length > 0 ? 's-maxage=90, stale-while-revalidate=240' : 'private, no-store'
      );
    } catch (error) {
      handleApiError(res, error);
    }
    return;
  }

  if (action === 'search') {
    try {
      const query = asString(searchParams.get('query') || searchParams.get('q'));
      const lang = asString(searchParams.get('lang'), 'en');
      if (!query) {
        sendJson(res, 200, { success: true, query: '', data: [], items: [], hasMore: false });
        return;
      }

      const searchCacheKey = `anichin_search_playable:${query.toLowerCase()}:${lang}`;
      const cachedSearch = getCached<VerifiedDramaItem[]>(searchCacheKey);
      if (cachedSearch) {
        sendJson(
          res,
          200,
          { success: true, query, data: cachedSearch, items: cachedSearch, hasMore: false },
          's-maxage=120, stale-while-revalidate=300'
        );
        return;
      }

      const searchTargets = [
        'dramabox',
        'reelshort',
        'shortmax',
        'netshort',
        'goodshort',
        'dramawave',
        'flickreels',
        'freereels',
        'idrama',
        'dramanova',
        'starshort',
        'dramabite',
      ];
      const results = await Promise.allSettled(
        searchTargets.map(async (src) => {
          const raw = await fetchUpstream(src, 'search', { query, lang }, 180000, {
            timeoutMs: 5500,
            allowRetry: false,
          });
          const { items } = extractItemsArray(raw);
          return items
            .map((item) => normalizeDramaItem(item, src))
            .filter((d) => d.id && d.title && d.cover);
        })
      );

      const lists: ReturnType<typeof normalizeDramaItem>[][] = [];
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.length > 0) {
          lists.push(r.value);
        }
      }

      const interleaved = interleaveArrays(lists);
      const seenIds = new Set<string>();
      const seenTitles = new Set<string>();
      const deduped = interleaved.filter((item) => {
        const key = item.title.toLowerCase().trim();
        if (seenIds.has(item.id) || seenTitles.has(key)) return false;
        if (getCached<boolean>(`anichin_unplayable:${item.id}:${lang}`)) return false;
        seenIds.add(item.id);
        seenTitles.add(key);
        return true;
      });

      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      const ranked = [...deduped].sort((a, b) => {
        const score = (title: string) => {
          const low = title.toLowerCase();
          if (low === query.toLowerCase()) return 4;
          if (low.includes(query.toLowerCase())) return 3;
          const matchedTerms = terms.filter((t) => low.includes(t)).length;
          if (matchedTerms === terms.length) return 2;
          return matchedTerms > 0 ? 1 : 0;
        };
        return score(b.title) - score(a.title);
      }).slice(0, 42);

      const verifiedSearch = await verifyDramasPlayable(ranked, lang, 24, 0, 5000);
      const finalResults =
        verifiedSearch.items.length > 0
          ? verifiedSearch.items
          : getStaleCached<VerifiedDramaItem[]>(searchCacheKey) || [];

      if (finalResults.length > 0) {
        setCached(searchCacheKey, finalResults, 2 * 60 * 1000);
      }

      sendJson(
        res,
        200,
        { success: true, query, data: finalResults, items: finalResults, hasMore: false },
        finalResults.length > 0 ? 's-maxage=120, stale-while-revalidate=300' : 'private, no-store'
      );
    } catch (error) {
      handleApiError(res, error);
    }
    return;
  }

  if (action === 'detail' || action === 'series') {
    try {
      const id = asString(searchParams.get('id'));
      const lang = asString(searchParams.get('lang'), 'en');
      if (!id) {
        sendJson(res, 400, { success: false, message: 'Missing series identifier.' });
        return;
      }
      const data = await fetchSeriesDetailNormalized(id, lang);
      sendJson(
        res,
        200,
        {
          success: true,
          platform: 'anichin',
          data,
        },
        's-maxage=60, stale-while-revalidate=300'
      );
    } catch (error) {
      handleApiError(res, error);
    }
    return;
  }

  if (action === 'video' || action === 'stream') {
    try {
      const id = asString(searchParams.get('id'));
      const ep = asString(searchParams.get('ep'), '1');
      const lang = asString(searchParams.get('lang'), 'en');
      const forceRefresh =
        searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';
      if (!id) {
        sendJson(res, 400, { success: false, message: 'Missing series identifier.' });
        return;
      }
      const playback = await fetchEpisodeStreamNormalized(id, ep, lang, { forceRefresh });
      sendJson(
        res,
        200,
        {
          success: true,
          data: playback,
        },
        'private, no-store'
      );
    } catch (error) {
      handleApiError(res, error);
    }
    return;
  }

  if (action === 'automation-source' || action === 'automation-catalog') {
    // Fixed diagnostic marker distinguishes our auth response from deployment protection.
    // Never include keys, signed media URLs, or request headers in diagnostics.
    res.setHeader('X-ZeoStream-Automation', action === 'automation-catalog' ? 'catalog-v1' : 'source-v1');
    if (!automationAuthorized(req)) {
      sendJson(res, 401, { error: 'unauthorized' }); return;
    }
    if (req.method !== 'GET') { sendJson(res, 405, { error: 'method_not_allowed' }); return; }
    try {
      const mode = automationCatalogMode();
      const id = asString(searchParams.get('id'));
      if (action === 'automation-catalog') {
        const page = automationPositiveInteger(searchParams.get('page'), 1, AUTOMATION_MAX_PAGE);
        const limit = automationPositiveInteger(searchParams.get('limit'), AUTOMATION_MAX_LIMIT, AUTOMATION_MAX_LIMIT);
        if (page === null || limit === null || (id && !durableAutomationId(id))) {
          sendJson(res, 400, { error: 'invalid_catalog_query' }); return;
        }
        if (id) {
          const approved = mode === 'approved'
            ? approvedAutomationCatalog().find(entry => (entry.source_drama_id || entry.drama_id) === id)
            : undefined;
          if (mode === 'approved' && !approved) { sendJson(res, 403, { error: 'not_approved' }); return; }
          const described = await describeAutomationSeries(id, Date.now() + 14000, approved);
          if (!described) { sendJson(res, 404, { error: 'not_playable' }); return; }
          const entry = approved ? { ...approved, episode_count: described.entry.episode_count } : described.entry;
          // An active series is described even if Episode 1 later becomes
          // unavailable. The requested next episode is checked by source.
          sendJson(res, 200, { mode, items: [entry], page: 1, next_page: null, has_more: false });
          return;
        }
        sendJson(res, 200, await automationCatalogPage(mode, page, limit));
        return;
      }
      const ep = automationPositiveInteger(searchParams.get('ep'), 0, 10000);
      if (ep === null || ep < 1 || !durableAutomationId(id)) {
        sendJson(res, 403, { error: 'not_approved' }); return;
      }
      const deadline = Date.now() + 20000;
      let playback: NormalizedDramaPlayback | null;
      if (mode === 'approved') {
        if (!approvedAutomationCatalog().some(entry => (entry.source_drama_id || entry.drama_id) === id && entry.episode === ep)) {
          sendJson(res, 403, { error: 'not_approved' }); return;
        }
        playback = await automationEpisodePlayback(id, ep, deadline);
      } else {
        const described = await describeAutomationSeries(id, deadline);
        if (!described) { sendJson(res, 404, { error: 'not_playable' }); return; }
        if (ep > described.entry.episode_count!) { sendJson(res, 403, { error: 'not_approved' }); return; }
        playback = await automationEpisodePlayback(id, ep, deadline, described.detail);
      }
      if (!playback) { sendJson(res, 404, { error: 'not_playable' }); return; }
      const stream = playback.streams.find(s => s.format === 'mp4') || playback.streams.find(s => s.format === 'hls');
      if (!stream) { sendJson(res, 422, { error: 'supported_stream_required' }); return; }
      sendJson(res, 200, { proxy_path: stream.proxyUrl, format: stream.format }, 'private, no-store');
    } catch { sendJson(res, 502, { error: action === 'automation-catalog' ? 'catalog_unavailable' : 'source_unavailable' }); }
    return;
  }

  if (action === 'download') {
    try {
      const verifiedUser = await verifyFirebaseAuthHeader(req.headers.authorization);
      if (!verifiedUser) {
        sendJson(res, 401, { success: false, error: 'Authentication required.' });
        return;
      }
      if (!verifiedUser.isOwner) {
        sendJson(res, 403, { success: false, error: 'Episode downloads are restricted to the app owner.' });
        return;
      }

      const id = asString(searchParams.get('id'));
      const ep = asString(searchParams.get('ep'), '1');
      const lang = asString(searchParams.get('lang'), 'en');
      const title = asString(searchParams.get('title'), 'ZeoStream_Series');
      const preferredUrl = asString(searchParams.get('url'));

      const decoded = decodeSeriesId(id);
      if (!decoded) {
        sendJson(res, 400, { success: false, error: 'Invalid series identifier' });
        return;
      }

      const playback = await fetchEpisodeStreamNormalized(id, ep, lang);
      const matchingQuality = playback.qualities.find((q) => q.url === preferredUrl);
      const targetUrl = matchingQuality?.url || playback.videoUrl;

      if (!targetUrl || !isValidExternalMediaUrl(targetUrl)) {
        sendJson(res, 404, { success: false, error: 'No downloadable stream found for this episode.' });
        return;
      }

      const baseName = `${sanitizeFilename(title)}_Ep_${String(Number(ep) || 1).padStart(2, '0')}`;

      if (targetUrl.includes('.m3u8') || isHlsStreamUrl(targetUrl)) {
        const segmentUrls = await resolveHlsSegmentUrls(targetUrl);
        if (segmentUrls.length === 0) {
          sendJson(res, 404, { success: false, error: 'No video segments found in stream.' });
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'video/mp2t');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.ts"`);
        res.setHeader('X-File-Ext', 'ts');

        for (const segUrl of segmentUrls) {
          const segRes = await fetch(segUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(15000),
          });
          if (!segRes.ok) continue;
          const buf = Buffer.from(await segRes.arrayBuffer());
          res.write(buf);
        }
        res.end();
        return;
      }

      const upstream = await fetch(targetUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(30000),
      });
      if (!upstream.ok || !upstream.body) {
        sendJson(res, 502, { success: false, error: 'Failed to download episode stream.' });
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.mp4"`);
      const len = upstream.headers.get('content-length');
      if (len) res.setHeader('Content-Length', len);
      res.setHeader('X-File-Ext', 'mp4');

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        sendJson(res, 502, { success: false, error: 'Episode download failed.' });
      } else {
        res.end();
      }
    }
    return;
  }

  if (action === 'subtitle') {
    try {
      const targetUrl = asString(searchParams.get('url'));
      if (!targetUrl) {
        sendText(res, 400, 'text/plain; charset=utf-8', 'Missing url');
        return;
      }
      const parsed = new URL(targetUrl);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedHostname(parsed.hostname)) {
        sendText(res, 400, 'text/plain; charset=utf-8', 'Invalid subtitle target');
        return;
      }
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(15000),
      });
      if (!upstream.ok) {
        sendText(res, upstream.status, 'text/plain; charset=utf-8', 'Subtitle unavailable');
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const buf = Buffer.from(await upstream.arrayBuffer());
      const asText = buf.toString('utf8');
      const isTextSub =
        parsed.pathname.toLowerCase().endsWith('.srt') ||
        parsed.pathname.toLowerCase().endsWith('.vtt') ||
        contentType.includes('text/') ||
        /^\d+\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(asText.trimStart());

      if (isTextSub && !asText.trimStart().startsWith('WEBVTT')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        sendText(res, 200, 'text/vtt; charset=utf-8', srtToVtt(asText));
        return;
      }

      res.statusCode = 200;
      res.setHeader(
        'Content-Type',
        parsed.pathname.toLowerCase().endsWith('.vtt') ? 'text/vtt; charset=utf-8' : contentType
      );
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(buf);
    } catch {
      sendText(res, 502, 'text/plain; charset=utf-8', 'Subtitle fetch failed');
    }
    return;
  }

  if (action === 'proxy') {
    res.setHeader('X-ZeoStream-Automation', 'proxy-v1');
    const token = asString(searchParams.get('t'));
    const verified = verifyProxyToken(token);
    if (!verified) {
      sendText(res, 403, 'text/plain; charset=utf-8', 'Invalid or expired media token.');
      return;
    }

    let target: URL;
    try {
      target = new URL(verified.url);
    } catch {
      sendText(res, 400, 'text/plain; charset=utf-8', 'Invalid target URL.');
      return;
    }
    if ((target.protocol !== 'https:' && target.protocol !== 'http:') || isBlockedHostname(target.hostname)) {
      sendText(res, 403, 'text/plain; charset=utf-8', 'Disallowed upstream target.');
      return;
    }

    const reqHeaders: Record<string, string> = {};
    if (verified.headers) {
      for (const [k, v] of Object.entries(verified.headers)) {
        if (typeof v === 'string' && v) reqHeaders[k] = v;
      }
    }
    if (!reqHeaders['User-Agent'] && !reqHeaders['user-agent']) {
      reqHeaders['User-Agent'] = 'Mozilla/5.0';
    }
    if (typeof req.headers.range === 'string' && req.headers.range) {
      reqHeaders.Range = req.headers.range;
    }
    if (typeof req.headers['if-range'] === 'string' && req.headers['if-range']) {
      reqHeaders['If-Range'] = req.headers['if-range'];
    }

    const connectController = new AbortController();
    const connectTimer = setTimeout(() => connectController.abort(), 15000);
    try {
      const upstream = await fetch(target.href, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: reqHeaders,
        signal: connectController.signal,
      });
      clearTimeout(connectTimer);
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const lowerUrl = target.pathname.toLowerCase();

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'private, max-age=300');

      const lowerContentType = contentType.toLowerCase();
      const isBinarySegmentExt = NON_PLAYLIST_EXT_RE.test(lowerUrl);
      const isM3u8 =
        !isBinarySegmentExt &&
        (lowerUrl.endsWith('.m3u8') ||
          lowerUrl.endsWith('.m3u') ||
          lowerContentType.includes('mpegurl') ||
          lowerContentType.includes('vnd.apple.mpegurl') ||
          (isHlsStreamUrl(target.href) &&
            !lowerContentType.startsWith('video/') &&
            !lowerContentType.startsWith('audio/') &&
            !lowerContentType.startsWith('image/')));

      if (isM3u8 && upstream.ok) {
        if (req.method === 'HEAD') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.end();
          return;
        }
        let manifestText = await upstream.text();
        let manifestBaseUrl = upstream.url || target.href;

        // Some upstream endpoints (e.g. FlickReels /hls) return a JSON {"url":"https://...m3u8"} wrapper
        if (!/#EXTM3U/i.test(manifestText)) {
          const unwrappedUrl = extractWrappedMediaUrl(manifestText);
          if (unwrappedUrl && unwrappedUrl !== target.href) {
            const nestedRes = await fetch(unwrappedUrl, {
              headers: { 'User-Agent': reqHeaders['User-Agent'] || 'Mozilla/5.0' },
              signal: AbortSignal.timeout(12000),
            });
            if (nestedRes.ok) {
              manifestText = await nestedRes.text();
              manifestBaseUrl = nestedRes.url || unwrappedUrl;
            }
          }
        }

        if (!/#EXTM3U/i.test(manifestText)) {
          sendText(res, 502, 'text/plain; charset=utf-8', 'Invalid HLS playlist from upstream.');
          return;
        }
        const rewritten = rewriteM3u8Playlist(manifestText, manifestBaseUrl, verified.headers);
        sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', rewritten);
        return;
      }

      const isSubtitle =
        lowerUrl.endsWith('.vtt') ||
        lowerUrl.endsWith('.srt') ||
        lowerUrl.includes('/subtitle') ||
        contentType.toLowerCase().includes('vtt') ||
        contentType.toLowerCase().includes('subrip');

      if (isSubtitle && upstream.ok) {
        const subText = await upstream.text();
        sendText(res, 200, 'text/vtt; charset=utf-8', srtToVtt(subText));
        return;
      }

      res.statusCode = upstream.status;
      res.setHeader('Content-Type', contentType);
      const acceptRanges = upstream.headers.get('accept-ranges');
      const contentRange = upstream.headers.get('content-range');
      const contentLength = upstream.headers.get('content-length');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);

      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      await new Promise<void>((resolve) => {
        nodeStream.on('error', () => {
          if (!res.headersSent) res.statusCode = 502;
          res.end();
          resolve();
        });
        res.on('close', resolve);
        res.on('finish', resolve);
        nodeStream.pipe(res);
      });
    } catch {
      clearTimeout(connectTimer);
      if (!res.headersSent) {
        sendText(res, 502, 'text/plain; charset=utf-8', 'Media stream temporarily unavailable.');
      }
    }
    return;
  }

  sendJson(res, 404, { success: false, message: 'Drama API route not found.' });
}

