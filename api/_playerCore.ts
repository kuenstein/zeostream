import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';

const UPSTREAM_ORIGIN = 'https://embed.vidrift.net';
const UPSTREAM_HOST = 'embed.vidrift.net';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const MEDIA_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4500;

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);

function getSharedSecretSeed(): string {
  return String(
    process.env.PLAYER_TOKEN_SECRET ||
      process.env.PROXY_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.ANICHIN_API_KEY ||
      process.env.TMDB_API_KEY ||
      process.env.YOUTUBE_API_KEY ||
      ''
  ).trim();
}

function hasSharedSecret(): boolean {
  return getSharedSecretSeed().length > 0;
}

function getSigningSecret(): Buffer {
  const seed = getSharedSecretSeed();
  if (!seed) return EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHmac('sha256', 'zeoz-player-gateway-v1').update(seed).digest();
}

export type PlayerMediaKind = 'movie' | 'tv' | 'anilist';

export interface PlayerSessionPayload {
  v: 1;
  kind: PlayerMediaKind;
  id: number;
  season?: number;
  episode?: number;
  title: string;
  brand: string;
  brandColor: string;
  brandLogo: string;
  sub: string;
  start: number;
  allowDownload: boolean;
  showTitle: boolean;
  attemptToken?: string;
  exp: number;
}

interface MediaProxyPayload {
  v: 1;
  url: string;
  referer?: string;
  mediaKind?: 'playlist' | 'sub' | 'binary';
  exp: number;
}

export interface SignedSubtitleTrack {
  code: string;
  label: string;
  lang: string;
  url: string;
}

interface UpstreamStreamItem {
  name: string;
  url: string;
  type: 'hls' | 'mp4';
  subtitleListUrl?: string;
  isDub?: boolean;
}

interface UpstreamEmbedMeta {
  orionStreams?: Array<{
    index?: number;
    url?: string;
    proxyUrl?: string;
    type?: string;
    name?: string;
    subtitleListUrl?: string;
  }>;
  orionDubs?: Array<{
    index?: number;
    url?: string;
    proxyUrl?: string;
    type?: string;
    name?: string;
    label?: string;
    lang?: string;
    subtitleListUrl?: string;
  }>;
  selfhostUrl?: string | null;
  selfhostKind?: string | null;
  bigbangUrl?: string | null;
  bigbangSubtitles?: Array<{
    code?: string;
    label?: string;
    lang?: string;
    url?: string;
  }>;
}

function signToken(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const mac = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${mac}`;
}

function verifyToken<T extends { exp?: number }>(rawToken: string): T | null {
  const parts = String(rawToken || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, mac] = parts;
  if (!encoded || !mac) return null;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const macBuf = Buffer.from(mac);
  const expBuf = Buffer.from(expected);
  if (macBuf.length !== expBuf.length || !crypto.timingSafeEqual(macBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isBlockedHostname(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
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
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  } else if (ipVer === 6) {
    if (
      cleanIp === '::' ||
      cleanIp === '::1' ||
      cleanIp.startsWith('fc') ||
      cleanIp.startsWith('fd') ||
      cleanIp.startsWith('fe80')
    ) {
      return true;
    }
  }
  return false;
}

function validateExternalHttpUrl(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (isBlockedHostname(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function positiveInt(value: unknown, max = 2147483647): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function sanitizeHexColor(value: unknown, fallback = 'ffb020'): string {
  const clean = String(value ?? '').replace(/^#/, '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? clean.toLowerCase() : fallback;
}

function sanitizeBrandLogo(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '/assets/aistudio/zeostream_635152bf.png';
  if (raw.startsWith('/assets/')) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && !isBlockedHostname(parsed.hostname)) {
      if (parsed.pathname.startsWith('/assets/')) return parsed.pathname;
      return parsed.href;
    }
  } catch {
    // fallback
  }
  return '/assets/aistudio/zeostream_635152bf.png';
}

function buildUpstreamEmbedPath(
  kind: PlayerMediaKind,
  id: number,
  season?: number,
  episode?: number
): string | null {
  if (!positiveInt(id)) return null;
  if (kind === 'movie') return `/embed/movie/${id}`;
  if (kind === 'tv') {
    if (!positiveInt(season, 999) || !positiveInt(episode, 10000)) return null;
    return `/embed/tv/${id}/${season}/${episode}`;
  }
  if (kind === 'anilist') {
    if (!positiveInt(episode, 10000)) return null;
    return `/embed/anilist/${id}/${episode}`;
  }
  return null;
}

function isApprovedUpstreamHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === UPSTREAM_HOST || h.endsWith(`.${UPSTREAM_HOST}`);
}

interface UpstreamResponse {
  status: number;
  finalUrl: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function fetchNodeBuffer(
  targetUrl: string,
  headers: Record<string, string>,
  options: { timeoutMs?: number; maxHops?: number; method?: string; followOnlyUpstream?: boolean } = {}
): Promise<UpstreamResponse> {
  const { timeoutMs = FETCH_TIMEOUT_MS, maxHops = 5, method = 'GET', followOnlyUpstream = false } = options;

  return new Promise((resolve, reject) => {
    const run = (currentUrl: string, hops: number) => {
      const parsed = validateExternalHttpUrl(currentUrl);
      if (!parsed) {
        reject(new Error('Disallowed target URL'));
        return;
      }
      if (followOnlyUpstream && !isApprovedUpstreamHost(parsed.hostname)) {
        reject(new Error('Disallowed redirect host'));
        return;
      }

      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.request(
        parsed,
        {
          method,
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          const status = res.statusCode || 500;
          const loc = res.headers.location;
          if (status >= 300 && status < 400 && loc && hops < maxHops) {
            res.resume();
            try {
              const next = new URL(loc, parsed).href;
              run(next, hops + 1);
            } catch {
              reject(new Error('Invalid redirect'));
            }
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          const MAX_BYTES = 16 * 1024 * 1024;
          res.on('data', (chunk: Buffer) => {
            totalBytes += chunk.length;
            if (totalBytes > MAX_BYTES) {
              req.destroy(new Error('Response too large'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            resolve({
              status,
              finalUrl: parsed.href,
              headers: res.headers,
              body: Buffer.concat(chunks),
            });
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('Upstream timeout'));
      });
      req.on('error', reject);
      req.end();
    };

    run(targetUrl, 0);
  });
}

function getRequestOrigin(req: IncomingMessage): string {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = protoHeader === 'http' || protoHeader === 'https' ? protoHeader : 'https';
  if (hostHeader) return `${proto}://${hostHeader}`;
  return 'https://www.zeoz.me';
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(html);
}

function sendText(res: ServerResponse, status: number, contentType: string, text: string): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(text);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const existing = (req as { body?: unknown }).body;
  if (existing && typeof existing === 'object' && !Buffer.isBuffer(existing)) {
    return existing as Record<string, unknown>;
  }
  if (Buffer.isBuffer(existing)) {
    try {
      const raw = existing.toString('utf8').trim();
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  if (typeof existing === 'string') {
    try {
      const raw = existing.trim();
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > 65536) {
        return null;
      }
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function signMediaProxyUrl(
  rawTargetUrl: string,
  referer: string,
  mediaKind: 'playlist' | 'sub' | 'binary' = 'binary'
): string {
  const valid = validateExternalHttpUrl(rawTargetUrl);
  if (!valid) return '';
  const payload: MediaProxyPayload = {
    v: 1,
    url: valid.href,
    referer: referer || undefined,
    mediaKind,
    exp: Date.now() + MEDIA_TTL_MS,
  };
  return `/api/player/media?t=${encodeURIComponent(signToken(payload))}`;
}

function resolveUpstreamUrl(rawUrl: string, baseUrl = UPSTREAM_ORIGIN): string {
  try {
    return new URL(rawUrl, baseUrl).href;
  } catch {
    return '';
  }
}

function srtToVtt(raw: string): string {
  const clean = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!clean) return 'WEBVTT\n\n';
  if (/^WEBVTT/i.test(clean)) return clean;
  const converted = clean.replace(
    /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

function rewriteM3u8Playlist(manifest: string, baseUrl: string, referer: string): string {
  const rewriteUri = (rawUri: string, forceProxy = false): string => {
    const abs = resolveUpstreamUrl(rawUri, baseUrl);
    const parsed = validateExternalHttpUrl(abs);
    if (!parsed) return rawUri;

    const lowerPath = parsed.pathname.toLowerCase();
    const isPlaylist = lowerPath.endsWith('.m3u8') || lowerPath.endsWith('.m3u');
    const isUpstreamOwned = parsed.hostname.toLowerCase().endsWith('vidrift.net');
    const isInitSegment = /\/init-[^/]+$/i.test(lowerPath);

    if (forceProxy || isPlaylist || isUpstreamOwned || isInitSegment) {
      return signMediaProxyUrl(parsed.href, referer, isPlaylist ? 'playlist' : 'binary');
    }
    return parsed.href;
  };

  return manifest
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        if (/URI="([^"]+)"/i.test(trimmed)) {
          return trimmed.replace(/URI="([^"]+)"/gi, (_, uri: string) => `URI="${rewriteUri(uri, true)}"`);
        }
        return line;
      }
      return rewriteUri(trimmed, false);
    })
    .join('\n');
}

interface FetchedEmbedInfo {
  available: boolean;
  finalUrl: string;
  meta: UpstreamEmbedMeta | null;
  rawSubTracks: Array<{ code: string; label: string; lang: string; rawUrl: string }>;
}

async function fetchUpstreamEmbedInfo(
  upstreamPath: string,
  refererOrigin: string
): Promise<FetchedEmbedInfo> {
  const targetUrl = `${UPSTREAM_ORIGIN}${upstreamPath}`;
  try {
    const resp = await fetchNodeBuffer(
      targetUrl,
      {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        Referer: `${refererOrigin.replace(/\/+$/, '')}/`,
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
      },
      { timeoutMs: FETCH_TIMEOUT_MS, followOnlyUpstream: true }
    );

    if (resp.status === 404 || resp.status === 410) {
      return { available: false, finalUrl: resp.finalUrl, meta: null, rawSubTracks: [] };
    }

    const html = resp.body.toString('utf8');
    const isChallengePage =
      Boolean(resp.headers['cf-mitigated']) ||
      /cf-chl|challenge-platform|attention required|just a moment\.\.\.|enable javascript and cookies to continue/i.test(
        html
      );

    // Datacenter IPs (e.g. Vercel AWS Lambdas) frequently receive Cloudflare 403/429/503 challenges.
    // Allow session creation so /embed/v/:token can fall back to the Tier B browser shell.
    if (resp.status === 403 || resp.status === 429 || resp.status >= 500 || isChallengePage) {
      return { available: true, finalUrl: targetUrl, meta: null, rawSubTracks: [] };
    }

    const hasEmbedMeta = /embedMeta\s*=\s*\{/.test(html);
    if (
      resp.status >= 400 ||
      (!hasEmbedMeta && /no\s+tmdb\s+mapping|\bnot\s+found\b|no\s+source/i.test(html))
    ) {
      return { available: false, finalUrl: resp.finalUrl, meta: null, rawSubTracks: [] };
    }

    let meta: UpstreamEmbedMeta | null = null;
    const metaMatch = html.match(/embedMeta\s*=\s*(\{[\s\S]*?\});/);
    if (metaMatch) {
      try {
        meta = JSON.parse(metaMatch[1]) as UpstreamEmbedMeta;
      } catch {
        meta = null;
      }
    }

    const rawSubTracks: Array<{ code: string; label: string; lang: string; rawUrl: string }> = [];
    const seenSubKeys = new Set<string>();
    const addSub = (entry: { code?: unknown; label?: unknown; lang?: unknown; url?: unknown }) => {
      const code = String(entry.code || '').trim();
      const label = String(entry.label || code).trim();
      const lang = String(entry.lang || code.split('-')[0] || '').trim().toLowerCase();
      const rawUrl = resolveUpstreamUrl(String(entry.url || '').trim(), resp.finalUrl);
      if (!code || !rawUrl || !validateExternalHttpUrl(rawUrl)) return;
      const dedupeKey = `${code}::${rawUrl}`;
      if (seenSubKeys.has(dedupeKey)) return;
      seenSubKeys.add(dedupeKey);
      rawSubTracks.push({ code, label, lang, rawUrl });
    };

    const subMatch = html.match(/subtitleTracks\s*=\s*(\[[\s\S]*?\]);/);
    if (subMatch) {
      try {
        const parsedSubs = JSON.parse(subMatch[1]);
        if (Array.isArray(parsedSubs)) {
          for (const item of parsedSubs) {
            if (item && typeof item === 'object') {
              addSub(item as Record<string, unknown>);
            }
          }
        }
      } catch {
        // ignore parse error
      }
    }

    if (Array.isArray(meta?.bigbangSubtitles)) {
      for (const item of meta.bigbangSubtitles) {
        if (item && typeof item === 'object') addSub(item);
      }
    }

    // If inline subtitleTracks is empty, pull from primary Orion subtitleListUrl
    const firstOrionSubList = meta?.orionStreams?.find((s) => s?.subtitleListUrl)?.subtitleListUrl;
    if (firstOrionSubList) {
      const absListUrl = resolveUpstreamUrl(firstOrionSubList, resp.finalUrl);
      if (validateExternalHttpUrl(absListUrl)) {
        try {
          const listResp = await fetchNodeBuffer(
            absListUrl,
            {
              'User-Agent': BROWSER_UA,
              Accept: 'application/json,*/*',
              Referer: resp.finalUrl,
              Origin: UPSTREAM_ORIGIN,
              'Sec-Fetch-Dest': 'empty',
              'Sec-Fetch-Mode': 'cors',
              'Sec-Fetch-Site': 'same-origin',
            },
            { timeoutMs: 2000, followOnlyUpstream: true }
          );
          if (listResp.status >= 200 && listResp.status < 300) {
            const parsedList = JSON.parse(listResp.body.toString('utf8')) as {
              tracks?: Array<{ code?: string; label?: string; lang?: string; url?: string }>;
            };
            if (Array.isArray(parsedList?.tracks)) {
              for (const tr of parsedList.tracks) {
                if (tr && typeof tr === 'object') addSub(tr);
              }
            }
          }
        } catch {
          // Non-fatal if subtitle list fails
        }
      }
    }

    return {
      available: true,
      finalUrl: resp.finalUrl,
      meta,
      rawSubTracks,
    };
  } catch {
    return { available: true, finalUrl: targetUrl, meta: null, rawSubTracks: [] };
  }
}

export function createSignedPlayerEmbedUrl(params: {
  kind: PlayerMediaKind;
  id: number;
  season?: number;
  episode?: number;
  title?: string;
  brand?: string;
  brandColor?: string;
  brandLogo?: string;
  sub?: string;
  start?: number;
  allowDownload?: boolean;
  showTitle?: boolean;
  attemptToken?: string;
}): string {
  const upstreamPath = buildUpstreamEmbedPath(params.kind, params.id, params.season, params.episode);
  if (!upstreamPath) return '';
  const payload: PlayerSessionPayload = {
    v: 1,
    kind: params.kind,
    id: params.id,
    ...(params.season ? { season: params.season } : {}),
    ...(params.episode ? { episode: params.episode } : {}),
    title: String(params.title || 'Stream').trim().slice(0, 140) || 'Stream',
    brand: String(params.brand || 'ZeoStream').trim().slice(0, 60) || 'ZeoStream',
    brandColor: sanitizeHexColor(params.brandColor, 'ffb020'),
    brandLogo: sanitizeBrandLogo(params.brandLogo),
    sub: String(params.sub || 'en').trim().toLowerCase() || 'en',
    start: Math.max(0, Math.floor(Number(params.start) || 0)),
    allowDownload: Boolean(params.allowDownload),
    showTitle: params.showTitle !== false,
    attemptToken:
      typeof params.attemptToken === 'string' ? params.attemptToken.slice(0, 64) : undefined,
    exp: Date.now() + SESSION_TTL_MS,
  };
  return `/embed/v/${signToken(payload)}`;
}

export async function verifyUpstreamPlayable(
  kind: PlayerMediaKind,
  id: number,
  season?: number,
  episode?: number
): Promise<boolean> {
  const upstreamPath = buildUpstreamEmbedPath(kind, id, season, episode);
  if (!upstreamPath) return false;
  const info = await fetchUpstreamEmbedInfo(upstreamPath, 'https://www.zeoz.me');
  return info.available;
}

async function probeSubtitleHasCues(rawUrl: string, referer: string): Promise<boolean> {
  const parsed = validateExternalHttpUrl(rawUrl);
  if (!parsed) return false;
  try {
    const isUpstream = isApprovedUpstreamHost(parsed.hostname);
    const resp = await fetchNodeBuffer(
      parsed.href,
      {
        'User-Agent': BROWSER_UA,
        Accept: 'text/vtt,text/plain,*/*',
        ...(isUpstream
          ? {
              Referer: referer,
              Origin: UPSTREAM_ORIGIN,
              'Sec-Fetch-Dest': 'empty',
              'Sec-Fetch-Mode': 'cors',
              'Sec-Fetch-Site': 'same-origin',
            }
          : {}),
      },
      { timeoutMs: 1600 }
    );
    if (resp.status < 200 || resp.status >= 300) return false;
    const text = resp.body.subarray(0, 24576).toString('utf8');
    return /\d{1,2}:\d{2}(?::\d{2})?[.,]\d{2,3}\s*-->\s*\d{1,2}:\d{2}/.test(text);
  } catch {
    return false;
  }
}

function decodeFallbackSessionPayload(rawToken: string): PlayerSessionPayload | null {
  const parts = String(rawToken || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, mac] = parts;
  if (!encoded || !mac || !/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]+$/.test(mac)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return null;
    const kind = parsed.kind === 'movie' || parsed.kind === 'tv' || parsed.kind === 'anilist' ? parsed.kind : null;
    const id = positiveInt(parsed.id);
    if (!kind || !id) return null;

    const season = kind === 'tv' ? positiveInt(parsed.season, 999) ?? undefined : undefined;
    const episode =
      kind === 'tv' || kind === 'anilist' ? positiveInt(parsed.episode, 10000) ?? undefined : undefined;
    if (kind === 'tv' && (!season || !episode)) return null;
    if (kind === 'anilist' && !episode) return null;

    const exp = Number(parsed.exp);
    const now = Date.now();
    if (!Number.isFinite(exp) || exp <= now || exp > now + SESSION_TTL_MS * 2) {
      return null;
    }

    return {
      v: 1,
      kind,
      id,
      ...(season ? { season } : {}),
      ...(episode ? { episode } : {}),
      title: String(parsed.title || 'Stream').trim().slice(0, 140) || 'Stream',
      brand: String(parsed.brand || 'ZeoStream').trim().slice(0, 60) || 'ZeoStream',
      brandColor: sanitizeHexColor(parsed.brandColor, 'ffb020'),
      brandLogo: sanitizeBrandLogo(parsed.brandLogo),
      sub: String(parsed.sub || 'en').trim().toLowerCase().slice(0, 16) || 'en',
      start: Math.max(0, Math.floor(Number(parsed.start) || 0)),
      allowDownload: Boolean(parsed.allowDownload),
      showTitle: parsed.showTitle !== false,
      attemptToken:
        typeof parsed.attemptToken === 'string' ? parsed.attemptToken.slice(0, 64) : undefined,
      exp,
    };
  } catch {
    return null;
  }
}

function collectDirectStreams(meta: UpstreamEmbedMeta | null, finalUrl: string): UpstreamStreamItem[] {
  if (!meta) return [];
  const streams: UpstreamStreamItem[] = [];
  const seen = new Set<string>();

  const pushStream = (name: string, rawUrl: string, typeHint?: string, subtitleListUrl?: string, isDub = false) => {
    const abs = resolveUpstreamUrl(rawUrl, finalUrl);
    if (!abs || !validateExternalHttpUrl(abs) || seen.has(abs)) return;
    seen.add(abs);
    const cleanType = String(typeHint || '').toLowerCase();
    const isHls = cleanType === 'hls' || /\.m3u8(\?|$)/i.test(abs);
    const signedUrl = signMediaProxyUrl(abs, finalUrl, isHls ? 'playlist' : 'binary');
    if (!signedUrl) return;
    streams.push({
      name: String(name || 'Default').replace(/vidrift/gi, 'zeoz.me').trim() || 'Default',
      url: signedUrl,
      type: isHls ? 'hls' : 'mp4',
      subtitleListUrl: subtitleListUrl ? resolveUpstreamUrl(subtitleListUrl, finalUrl) : undefined,
      isDub,
    });
  };

  if (Array.isArray(meta.orionStreams)) {
    for (const s of meta.orionStreams) {
      if (!s) continue;
      const target = String(s.url || s.proxyUrl || '').trim();
      if (target) {
        pushStream(String(s.name || `Source ${streams.length + 1}`), target, s.type, s.subtitleListUrl, false);
      }
    }
  }

  if (Array.isArray(meta.orionDubs)) {
    for (const d of meta.orionDubs) {
      if (!d) continue;
      const target = String(d.url || d.proxyUrl || '').trim();
      if (target) {
        const label = String(d.name || d.label || d.lang || `Dub ${streams.length + 1}`);
        pushStream(label, target, d.type, d.subtitleListUrl, true);
      }
    }
  }

  if (meta.selfhostUrl) {
    pushStream('Direct HD', String(meta.selfhostUrl), meta.selfhostKind || undefined);
  }
  if (meta.bigbangUrl) {
    pushStream('Stream HD', String(meta.bigbangUrl));
  }

  return streams;
}

function renderStandalonePlayerHtml(params: {
  session: PlayerSessionPayload;
  sources: UpstreamStreamItem[];
  subtitleTracks: SignedSubtitleTrack[];
}): string {
  const { session, sources, subtitleTracks } = params;
  const pageTitle = escapeHtml(`${session.title} — ${session.brand}`);
  const bootConfig = safeJsonForScript({
    title: session.title,
    brand: session.brand,
    accentHex: `#${sanitizeHexColor(session.brandColor)}`,
    brandLogo: session.brandLogo,
    showTitle: session.showTitle,
    allowDownload: session.allowDownload,
    start: session.start,
    preferredSub: session.sub || 'en',
    attemptToken: session.attemptToken || '',
    sources: sources.map(({ name, url, type, isDub }) => ({
      name,
      url,
      type,
      isDub,
    })),
    subtitles: subtitleTracks,
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <title>${pageTitle}</title>
  <style>
    :root { --accent: #${sanitizeHexColor(session.brandColor)}; }
    * { box-sizing: border-box; user-select: none; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #000; color: #f8fafc; overflow: hidden;
      font-family: Montserrat, Inter, system-ui, -apple-system, sans-serif;
    }
    .player-root { position: relative; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; }
    video { width: 100%; height: 100%; object-fit: contain; background: #000; display: block; }
    .top-bar {
      position: absolute; top: 0; left: 0; right: 0; z-index: 20;
      display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      padding: 14px 16px 28px;
      background: linear-gradient(180deg, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0) 100%);
      pointer-events: none; transition: opacity 0.25s ease;
    }
    .top-bar.hidden { opacity: 0; }
    .title-pill {
      font-size: 13px; font-weight: 700; color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,0.9);
      max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .watermark { height: 20px; width: auto; opacity: 0.88; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.9)); }
    .center-btn {
      position: absolute; inset: 0; z-index: 15; display: flex; align-items: center; justify-content: center;
      pointer-events: none;
    }
    .play-circle {
      pointer-events: auto; width: 64px; height: 64px; border-radius: 9999px;
      background: rgba(12, 13, 18, 0.78); border: 2px solid var(--accent);
      color: #fff; display: flex; align-items: center; justify-content: center;
      cursor: pointer; transition: transform 0.16s ease, opacity 0.2s ease;
      box-shadow: 0 10px 30px rgba(0,0,0,0.65);
    }
    .play-circle:hover { transform: scale(1.06); }
    .play-circle.hidden { opacity: 0; pointer-events: none; }
    .spinner {
      position: absolute; z-index: 16; width: 42px; height: 42px; border-radius: 50%;
      border: 3px solid rgba(255,255,255,0.2); border-top-color: var(--accent);
      animation: spin 0.8s linear infinite; display: none; pointer-events: none;
    }
    .spinner.active { display: block; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .cc-box {
      position: absolute; left: 6%; right: 6%; bottom: 68px; z-index: 18;
      display: flex; justify-content: center; pointer-events: none; text-align: center;
      transition: bottom 0.2s ease;
    }
    .cc-box.controls-hidden { bottom: 26px; }
    .cc-text {
      display: none; max-width: 90%; padding: 4px 10px; border-radius: 6px;
      background: rgba(0,0,0,0.74); color: #fff; font-weight: 600; line-height: 1.35;
      white-space: pre-line; text-shadow: 0 1px 4px rgba(0,0,0,0.95);
      box-shadow: 0 2px 10px rgba(0,0,0,0.65);
    }
    .controls {
      position: absolute; left: 0; right: 0; bottom: 0; z-index: 25;
      padding: 28px 14px 10px;
      background: linear-gradient(0deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0) 100%);
      transition: opacity 0.25s ease;
    }
    .controls.hidden { opacity: 0; pointer-events: none; }
    .progress-wrap { position: relative; width: 100%; height: 18px; display: flex; align-items: center; cursor: pointer; }
    .progress-track { position: relative; width: 100%; height: 4px; background: rgba(255,255,255,0.25); border-radius: 999px; overflow: hidden; transition: height 0.12s ease; }
    .progress-wrap:hover .progress-track { height: 6px; }
    .progress-buf { position: absolute; left: 0; top: 0; bottom: 0; background: rgba(255,255,255,0.35); width: 0%; }
    .progress-fill { position: absolute; left: 0; top: 0; bottom: 0; background: var(--accent); width: 0%; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; }
    .group { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .btn {
      background: transparent; border: none; color: #f1f5f9; padding: 6px; border-radius: 8px;
      display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
      font-size: 11px; font-weight: 600; transition: background 0.15s ease, color 0.15s ease;
    }
    .btn:hover { background: rgba(255,255,255,0.14); color: #fff; }
    .btn.active { color: var(--accent); }
    .time { font-size: 11px; font-variant-numeric: tabular-nums; color: #e2e8f0; white-space: nowrap; margin: 0 4px; }
    .vol-range { width: 64px; accent-color: var(--accent); cursor: pointer; height: 4px; }
    .menu-wrap { position: relative; }
    .menu {
      position: absolute; right: 0; bottom: 38px; min-width: 195px; max-height: 230px; overflow-y: auto;
      background: rgba(16, 18, 27, 0.96); border: 1px solid rgba(255,255,255,0.14);
      border-radius: 10px; padding: 6px; box-shadow: 0 12px 32px rgba(0,0,0,0.8);
      display: none; z-index: 40;
    }
    .menu.open { display: block; }
    .menu-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; padding: 4px 8px 6px; }
    .menu-item {
      width: 100%; text-align: left; background: transparent; border: none; color: #e2e8f0;
      padding: 6px 8px; border-radius: 6px; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: space-between;
    }
    .menu-item:hover { background: rgba(255,255,255,0.1); }
    .menu-item.selected { color: var(--accent); font-weight: 700; background: rgba(255,176,32,0.12); }
    @media (max-width: 520px) {
      .vol-range { display: none; }
      .title-pill { font-size: 11px; max-width: 62%; }
      .watermark { height: 16px; }
    }
  </style>
</head>
<body>
  <div id="root" class="player-root">
    <video id="vid" playsinline preload="metadata" crossorigin="anonymous"></video>
    <div id="topBar" class="top-bar">
      <div id="titleLabel" class="title-pill"></div>
      <img id="logoImg" class="watermark" alt="" aria-hidden="true" />
    </div>
    <div id="spinner" class="spinner"></div>
    <div class="center-btn">
      <button id="centerPlay" type="button" class="play-circle" aria-label="Play">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
      </button>
    </div>
    <div id="ccBox" class="cc-box"><span id="ccText" class="cc-text"></span></div>
    <div id="controls" class="controls">
      <div id="progressWrap" class="progress-wrap">
        <div class="progress-track">
          <div id="progressBuf" class="progress-buf"></div>
          <div id="progressFill" class="progress-fill"></div>
        </div>
      </div>
      <div class="row">
        <div class="group">
          <button id="playBtn" type="button" class="btn" aria-label="Play or pause"></button>
          <button id="muteBtn" type="button" class="btn" aria-label="Mute or unmute"></button>
          <input id="volSlider" type="range" class="vol-range" min="0" max="1" step="0.05" value="1" aria-label="Volume" />
          <span id="timeLabel" class="time">0:00 / 0:00</span>
        </div>
        <div class="group">
          <div id="ccWrap" class="menu-wrap">
            <button id="ccBtn" type="button" class="btn" title="Subtitles">CC</button>
            <div id="ccMenu" class="menu"></div>
          </div>
          <div id="qualWrap" class="menu-wrap" style="display:none">
            <button id="qualBtn" type="button" class="btn" title="Quality">Auto</button>
            <div id="qualMenu" class="menu"></div>
          </div>
          <div id="spdWrap" class="menu-wrap">
            <button id="spdBtn" type="button" class="btn" title="Speed">1x</button>
            <div id="spdMenu" class="menu"></div>
          </div>
          <a id="dlBtn" class="btn" style="display:none" title="Download stream" target="_blank" rel="noopener noreferrer">DL</a>
          <button id="pipBtn" type="button" class="btn" aria-label="Picture in Picture" title="Picture in Picture">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/></svg>
          </button>
          <button id="fsBtn" type="button" class="btn" aria-label="Fullscreen" title="Fullscreen">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
  <script src="/api/player/hls.js"></script>
  <script>
  (function() {
    var CFG = ${bootConfig};
    var ORIGIN = window.location.origin;
    var root = document.getElementById('root');
    var vid = document.getElementById('vid');
    var topBar = document.getElementById('topBar');
    var titleLabel = document.getElementById('titleLabel');
    var logoImg = document.getElementById('logoImg');
    var spinner = document.getElementById('spinner');
    var centerPlay = document.getElementById('centerPlay');
    var controls = document.getElementById('controls');
    var ccBox = document.getElementById('ccBox');
    var ccText = document.getElementById('ccText');
    var progressWrap = document.getElementById('progressWrap');
    var progressBuf = document.getElementById('progressBuf');
    var progressFill = document.getElementById('progressFill');
    var playBtn = document.getElementById('playBtn');
    var muteBtn = document.getElementById('muteBtn');
    var volSlider = document.getElementById('volSlider');
    var timeLabel = document.getElementById('timeLabel');
    var srcWrap = document.getElementById('srcWrap');
    var srcBtn = document.getElementById('srcBtn');
    var srcMenu = document.getElementById('srcMenu');
    var ccBtn = document.getElementById('ccBtn');
    var ccMenu = document.getElementById('ccMenu');
    var qualWrap = document.getElementById('qualWrap');
    var qualBtn = document.getElementById('qualBtn');
    var qualMenu = document.getElementById('qualMenu');
    var spdBtn = document.getElementById('spdBtn');
    var spdMenu = document.getElementById('spdMenu');
    var dlBtn = document.getElementById('dlBtn');
    var pipBtn = document.getElementById('pipBtn');
    var fsBtn = document.getElementById('fsBtn');

    if (CFG.showTitle && CFG.title) titleLabel.textContent = CFG.title;
    if (CFG.brandLogo) logoImg.src = CFG.brandLogo;
    else logoImg.style.display = 'none';

    var hls = null;
    var activeSourceIdx = 0;
    var activeQuality = 'auto';
    var activeSub = CFG.preferredSub === 'off' ? 'off' : '';
    var subOffset = 0;
    var subSize = 100;
    var activeCues = [];
    var cueCache = {};
    var hideTimer = null;
    var appliedInitialStart = false;
    var sourceFailCount = 0;

    function notifyParent(msg) {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(msg, ORIGIN);
        }
      } catch (e) {}
    }

    function fmtTime(sec) {
      if (!isFinite(sec) || sec < 0) return '0:00';
      var s = Math.floor(sec);
      var h = Math.floor(s / 3600);
      var m = Math.floor((s % 3600) / 60);
      var r = s % 60;
      if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
      return m + ':' + String(r).padStart(2, '0');
    }

    function updateIcons() {
      if (vid.paused) {
        playBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
        centerPlay.classList.remove('hidden');
      } else {
        playBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
        centerPlay.classList.add('hidden');
      }
      if (vid.muted || vid.volume === 0) {
        muteBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
      } else {
        muteBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
      }
      volSlider.value = vid.muted ? 0 : vid.volume;
    }

    function showControls() {
      controls.classList.remove('hidden');
      topBar.classList.remove('hidden');
      ccBox.classList.remove('controls-hidden');
      clearTimeout(hideTimer);
      if (!vid.paused) {
        hideTimer = setTimeout(function() {
          if (!document.querySelector('.menu.open') && !vid.paused) {
            controls.classList.add('hidden');
            topBar.classList.add('hidden');
            ccBox.classList.add('controls-hidden');
          }
        }, 3000);
      }
    }

    function closeMenus() {
      document.querySelectorAll('.menu.open').forEach(function(m) { m.classList.remove('open'); });
    }

    function toggleMenu(menuEl) {
      var wasOpen = menuEl.classList.contains('open');
      closeMenus();
      if (!wasOpen) {
        menuEl.classList.add('open');
        showControls();
      }
    }

    function parseVttTime(v) {
      var parts = String(v || '').replace(',', '.').trim().split(':').map(Number);
      if (parts.some(function(n) { return !isFinite(n); })) return NaN;
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return NaN;
    }

    function parseVtt(txt) {
      var lines = String(txt || '').replace(/\\r/g, '').split('\\n');
      var out = [];
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf('-->') === -1) continue;
        var p = lines[i].split('-->');
        var s = parseVttTime(p[0]);
        var e = parseVttTime((p[1] || '').trim().split(/\\s+/)[0]);
        var buf = [];
        var j = i + 1;
        while (j < lines.length && lines[j].trim()) {
          var clean = lines[j].replace(/<[^>]+>/g, '').trim();
          if (clean) buf.push(clean);
          j++;
        }
        if (isFinite(s) && isFinite(e) && buf.length > 0) {
          out.push({ start: s, end: e, text: buf.join('\\n') });
        }
      }
      return out;
    }

    function renderCcAtTime() {
      if (!activeSub || activeSub === 'off' || activeCues.length === 0) {
        ccText.style.display = 'none';
        ccText.textContent = '';
        return;
      }
      var t = vid.currentTime - subOffset;
      var hit = null;
      for (var i = 0; i < activeCues.length; i++) {
        if (t >= activeCues[i].start && t <= activeCues[i].end) {
          hit = activeCues[i].text;
          break;
        }
      }
      if (hit) {
        ccText.style.fontSize = Math.round((16 * subSize) / 100) + 'px';
        ccText.textContent = hit;
        ccText.style.display = 'inline-block';
      } else {
        ccText.style.display = 'none';
      }
    }

    function selectSubtitle(code) {
      activeSub = code || 'off';
      ccBtn.classList.toggle('active', activeSub !== 'off');
      renderSubMenu();
      if (activeSub === 'off') {
        activeCues = [];
        renderCcAtTime();
        emitState();
        return;
      }
      if (cueCache[activeSub]) {
        activeCues = cueCache[activeSub];
        renderCcAtTime();
        emitState();
        return;
      }
      var match = (CFG.subtitles || []).find(function(s) { return s.code === activeSub; });
      if (!match) {
        activeCues = [];
        renderCcAtTime();
        emitState();
        return;
      }
      fetch(match.url)
        .then(function(r) { return r.ok ? r.text() : ''; })
        .then(function(txt) {
          var parsed = parseVtt(txt);
          cueCache[match.code] = parsed;
          if (activeSub === match.code) {
            activeCues = parsed;
            renderCcAtTime();
          }
        })
        .catch(function() {})
        .finally(function() { emitState(); });
    }

    function getQualitiesList() {
      var list = [{ value: 'auto', label: 'Auto' }];
      if (hls && Array.isArray(hls.levels)) {
        var seenH = {};
        hls.levels.forEach(function(lv, idx) {
          var h = lv.height || Math.round((lv.bitrate || 0) / 1000);
          var lbl = lv.height ? (lv.height + 'p') : (Math.round((lv.bitrate || 0) / 1000) + 'kbps');
          if (!seenH[lbl]) {
            seenH[lbl] = true;
            list.push({ value: String(idx), label: lbl, _h: h });
          }
        });
      }
      return list;
    }

    function getAudiosList() {
      var out = [];
      if (CFG.sources && CFG.sources.length > 0) {
        CFG.sources.forEach(function(s, idx) {
          out.push({ value: 'src:' + idx, label: s.name || ('Source ' + (idx + 1)) });
        });
      }
      if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 1) {
        hls.audioTracks.forEach(function(a, idx) {
          out.push({ value: 'trk:' + idx, label: a.name || a.lang || ('Audio ' + (idx + 1)) });
        });
      }
      return out;
    }

    function renderMenus() {
      renderSrcMenu();
      renderSubMenu();
      renderQualMenu();
      renderSpdMenu();
    }

    function renderSrcMenu() {
      if (!srcWrap || !srcMenu) return;
      srcWrap.style.display = 'none';
    }

    function renderSubMenu() {
      var list = [{ code: 'off', label: 'Off' }].concat(CFG.subtitles || []);
      ccMenu.innerHTML = '<div class="menu-title">Subtitles</div>';
      list.forEach(function(s) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-item' + (activeSub === s.code ? ' selected' : '');
        b.textContent = s.label || s.code;
        b.onclick = function() {
          selectSubtitle(s.code);
          closeMenus();
        };
        ccMenu.appendChild(b);
      });
    }

    function renderQualMenu() {
      var list = getQualitiesList();
      if (list.length <= 1) { qualWrap.style.display = 'none'; return; }
      qualWrap.style.display = 'block';
      qualMenu.innerHTML = '<div class="menu-title">Quality</div>';
      list.forEach(function(q) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-item' + (String(activeQuality) === String(q.value) ? ' selected' : '');
        b.textContent = q.label;
        b.onclick = function() {
          applyQualitySelection(q.value);
          closeMenus();
        };
        qualMenu.appendChild(b);
      });
      var sel = list.find(function(q) { return String(q.value) === String(activeQuality); });
      qualBtn.textContent = sel ? sel.label : 'Auto';
    }

    function renderSpdMenu() {
      spdMenu.innerHTML = '<div class="menu-title">Speed</div>';
      [0.75, 1, 1.25, 1.5, 2].forEach(function(spd) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-item' + (vid.playbackRate === spd ? ' selected' : '');
        b.textContent = spd + 'x';
        b.onclick = function() {
          vid.playbackRate = spd;
          spdBtn.textContent = spd + 'x';
          renderSpdMenu();
          emitState();
          closeMenus();
        };
        spdMenu.appendChild(b);
      });
    }

    function applyQualitySelection(val) {
      activeQuality = String(val || 'auto');
      if (hls) {
        hls.currentLevel = activeQuality === 'auto' ? -1 : Number(activeQuality);
      }
      renderQualMenu();
      emitState();
    }

    function applyAudioSelection(val) {
      var str = String(val || '');
      if (str.indexOf('trk:') === 0 && hls) {
        hls.audioTrack = Number(str.slice(4));
      } else if (str.indexOf('src:') === 0) {
        var idx = Number(str.slice(4));
        if (idx >= 0 && idx < CFG.sources.length && idx !== activeSourceIdx) {
          var resumeAt = vid.currentTime || 0;
          var wasPlaying = !vid.paused;
          loadSource(idx, resumeAt, wasPlaying);
        }
      } else if (!isNaN(Number(str))) {
        var num = Number(str);
        if (hls && hls.audioTracks && num < hls.audioTracks.length) {
          hls.audioTrack = num;
        } else if (num < CFG.sources.length && num !== activeSourceIdx) {
          loadSource(num, vid.currentTime || 0, !vid.paused);
        }
      }
      renderSrcMenu();
      emitState();
    }

    function emitState() {
      var subsPayload = [{ value: 'off', label: 'Off' }].concat((CFG.subtitles || []).map(function(s) {
        return { value: s.code, label: s.label || s.code };
      }));
      var audiosList = getAudiosList();
      var currentAudio = (hls && hls.audioTracks && hls.audioTracks.length > 1 && hls.audioTrack >= 0)
        ? ('trk:' + hls.audioTrack)
        : ('src:' + activeSourceIdx);
      notifyParent({
        type: 'zeoz:state',
        subtitles: subsPayload,
        subtitle: activeSub || 'off',
        qualities: getQualitiesList(),
        quality: activeQuality,
        audios: audiosList,
        audio: currentAudio,
        volume: vid.volume,
        muted: vid.muted,
        speed: vid.playbackRate,
        subtitleOffset: subOffset,
        subtitleStyle: { size: subSize },
        paused: vid.paused,
        currentTime: vid.currentTime || 0,
        duration: isFinite(vid.duration) ? vid.duration : 0
      });
    }

    function loadSource(idx, seekTo, autoPlayAfter) {
      var srcObj = CFG.sources[idx];
      if (!srcObj) return;
      activeSourceIdx = idx;
      spinner.classList.add('active');
      if (hls) {
        try { hls.destroy(); } catch (e) {}
        hls = null;
      }

      if (CFG.allowDownload) {
        dlBtn.href = srcObj.url;
        dlBtn.style.display = 'inline-flex';
      }

      var onReady = function() {
        spinner.classList.remove('active');
        if (!appliedInitialStart && CFG.start > 0 && !seekTo) {
          appliedInitialStart = true;
          try { vid.currentTime = CFG.start; } catch (e) {}
        } else if (seekTo > 0) {
          try { vid.currentTime = seekTo; } catch (e) {}
        }
        renderMenus();
        emitState();
        if (autoPlayAfter) {
          vid.play().catch(function() {});
        }
      };

      if (srcObj.type === 'hls' && window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls({
          enableWorker: true,
          startLevel: -1,
          fragLoadingMaxRetry: 3,
          manifestLoadingMaxRetry: 2,
          levelLoadingMaxRetry: 2
        });
        hls.loadSource(srcObj.url);
        hls.attachMedia(vid);
        hls.on(window.Hls.Events.MANIFEST_PARSED, onReady);
        hls.on(window.Hls.Events.LEVEL_SWITCHED, function() { renderQualMenu(); });
        hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, function() { renderSrcMenu(); emitState(); });
        hls.on(window.Hls.Events.ERROR, function(_ev, data) {
          if (!data || !data.fatal) return;
          if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          sourceFailCount++;
          if (activeSourceIdx + 1 < CFG.sources.length && sourceFailCount < CFG.sources.length + 1) {
            loadSource(activeSourceIdx + 1, vid.currentTime || 0, !vid.paused);
          } else {
            spinner.classList.remove('active');
            notifyParent({ type: 'HS_PLAYER_FAILED', attempt: CFG.attemptToken });
          }
        });
      } else {
        vid.src = srcObj.url;
        vid.onloadedmetadata = onReady;
        vid.onerror = function() {
          if (activeSourceIdx + 1 < CFG.sources.length) {
            loadSource(activeSourceIdx + 1, vid.currentTime || 0, !vid.paused);
          } else {
            spinner.classList.remove('active');
            notifyParent({ type: 'HS_PLAYER_FAILED', attempt: CFG.attemptToken });
          }
        };
      }
      renderSrcMenu();
    }

    function togglePlay() {
      if (vid.paused) vid.play().catch(function() {});
      else vid.pause();
    }

    playBtn.onclick = togglePlay;
    centerPlay.onclick = togglePlay;
    vid.onclick = function() { closeMenus(); togglePlay(); };
    vid.ondblclick = function() { fsBtn.click(); };
    muteBtn.onclick = function() {
      vid.muted = !vid.muted;
      updateIcons();
      emitState();
    };
    volSlider.oninput = function() {
      var v = Number(volSlider.value);
      vid.volume = v;
      vid.muted = v === 0;
      updateIcons();
      emitState();
    };
    if (srcBtn) srcBtn.onclick = function(e) { e.stopPropagation(); toggleMenu(srcMenu); };
    ccBtn.onclick = function(e) { e.stopPropagation(); toggleMenu(ccMenu); };
    qualBtn.onclick = function(e) { e.stopPropagation(); toggleMenu(qualMenu); };
    spdBtn.onclick = function(e) { e.stopPropagation(); toggleMenu(spdMenu); };
    pipBtn.onclick = function() {
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(function() {});
      else if (vid.requestPictureInPicture) vid.requestPictureInPicture().catch(function() {});
    };
    fsBtn.onclick = function() {
      if (document.fullscreenElement) document.exitFullscreen().catch(function() {});
      else if (root.requestFullscreen) root.requestFullscreen().catch(function() {});
    };

    var dragging = false;
    function seekAt(clientX) {
      var rect = progressWrap.getBoundingClientRect();
      var pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      if (isFinite(vid.duration) && vid.duration > 0) {
        vid.currentTime = pct * vid.duration;
      }
    }
    progressWrap.onmousedown = function(e) { dragging = true; seekAt(e.clientX); };
    window.addEventListener('mousemove', function(e) { if (dragging) seekAt(e.clientX); showControls(); });
    window.addEventListener('mouseup', function() { dragging = false; });
    progressWrap.ontouchstart = function(e) { if (e.touches[0]) seekAt(e.touches[0].clientX); };
    document.addEventListener('click', function(e) {
      if (!e.target.closest('.menu-wrap')) closeMenus();
    });

    document.addEventListener('keydown', function(e) {
      if (e.key === ' ' || e.key === 'k' || e.key === 'K') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'm' || e.key === 'M') { muteBtn.click(); }
      else if (e.key === 'f' || e.key === 'F') { fsBtn.click(); }
      else if (e.key === 'ArrowLeft') { vid.currentTime = Math.max(0, vid.currentTime - 10); }
      else if (e.key === 'ArrowRight') { vid.currentTime = Math.min(vid.duration || 0, vid.currentTime + 10); }
      showControls();
    });

    vid.addEventListener('waiting', function() { spinner.classList.add('active'); });
    vid.addEventListener('canplay', function() { spinner.classList.remove('active'); });
    vid.addEventListener('playing', function() {
      spinner.classList.remove('active');
      updateIcons();
      showControls();
      notifyParent({ event: 'play', currentTime: vid.currentTime || 0, duration: vid.duration || 0 });
      notifyParent({ event: 'zeoz:unpaused', currentTime: vid.currentTime || 0, duration: vid.duration || 0 });
      emitState();
    });
    vid.addEventListener('pause', function() {
      updateIcons();
      showControls();
      notifyParent({ event: 'zeoz:paused', currentTime: vid.currentTime || 0, duration: vid.duration || 0 });
      emitState();
    });
    vid.addEventListener('ended', function() {
      updateIcons();
      showControls();
      notifyParent({ event: 'ended', currentTime: vid.duration || 0, duration: vid.duration || 0 });
    });
    vid.addEventListener('timeupdate', function() {
      var dur = isFinite(vid.duration) ? vid.duration : 0;
      var cur = vid.currentTime || 0;
      timeLabel.textContent = fmtTime(cur) + ' / ' + fmtTime(dur);
      progressFill.style.width = dur > 0 ? ((cur / dur) * 100) + '%' : '0%';
      if (vid.buffered && vid.buffered.length > 0 && dur > 0) {
        progressBuf.style.width = Math.min(100, (vid.buffered.end(vid.buffered.length - 1) / dur) * 100) + '%';
      }
      renderCcAtTime();
    });

    window.addEventListener('message', function(event) {
      if (event.origin !== ORIGIN || !event.data || typeof event.data !== 'object') return;
      var msg = event.data;
      if (msg.type === 'zeoz:get-state') {
        emitState();
        return;
      }
      if (msg.type === 'zeoz:set') {
        if (typeof msg.subtitle === 'string') selectSubtitle(msg.subtitle);
        if (msg.quality != null) applyQualitySelection(msg.quality);
        if (msg.audio != null) applyAudioSelection(msg.audio);
        if (typeof msg.muted === 'boolean') { vid.muted = msg.muted; updateIcons(); }
        if (typeof msg.volume === 'number' && isFinite(msg.volume)) {
          vid.volume = Math.max(0, Math.min(1, msg.volume));
          if (vid.volume > 0 && msg.muted !== true) vid.muted = false;
          updateIcons();
        }
        if (typeof msg.speed === 'number' && isFinite(msg.speed) && msg.speed > 0) {
          vid.playbackRate = msg.speed;
          spdBtn.textContent = msg.speed + 'x';
          renderSpdMenu();
        }
        if (typeof msg.subtitleOffset === 'number' && isFinite(msg.subtitleOffset)) {
          subOffset = msg.subtitleOffset;
          renderCcAtTime();
        }
        if (msg.subtitleStyle && typeof msg.subtitleStyle.size === 'number') {
          subSize = msg.subtitleStyle.size;
          renderCcAtTime();
        }
        if (typeof msg.currentTime === 'number' && isFinite(msg.currentTime)) {
          try { vid.currentTime = Math.max(0, msg.currentTime); } catch (e) {}
        }
        emitState();
      }
    });

    updateIcons();
    renderMenus();
    if (CFG.preferredSub !== 'off' && CFG.subtitles && CFG.subtitles.length > 0) {
      var pref = String(CFG.preferredSub || 'en').toLowerCase();
      var chosen = CFG.subtitles.find(function(s) { return s.code.toLowerCase() === pref; }) ||
        CFG.subtitles.find(function(s) { return s.lang === pref || s.code.toLowerCase().indexOf(pref) === 0; }) ||
        CFG.subtitles.find(function(s) { return s.lang === 'en'; }) ||
        CFG.subtitles[0];
      if (chosen) selectSubtitle(chosen.code);
    }
    loadSource(0, 0, false);
    showControls();
  })();
  </script>
</body>
</html>`;
}

function renderWrapperShellHtml(params: {
  session: PlayerSessionPayload;
  upstreamPath: string;
  requestOrigin: string;
}): string {
  const { session, upstreamPath, requestOrigin } = params;
  const pageTitle = escapeHtml(`${session.title} — ${session.brand}`);

  // Construct inner URL inside server script dynamically rather than putting upstream branding in parent DOM
  const queryObj = new URLSearchParams({
    title: session.title,
    brand: session.brand,
    brandColor: sanitizeHexColor(session.brandColor),
    hide: session.allowDownload
      ? 'server,next,episodes,subtitles,settings,lock,pip,cast,gradient,pausecard'
      : 'server,next,episodes,subtitles,settings,lock,pip,cast,gradient,pausecard,download',
    showTitle: session.showTitle ? '1' : '0',
    uiScale: '0.85',
    font: 'Montserrat',
    sub: session.sub || 'en',
  });
  if (session.brandLogo) {
    const absLogo = session.brandLogo.startsWith('/')
      ? `${requestOrigin.replace(/\/+$/, '')}${session.brandLogo}`
      : session.brandLogo;
    queryObj.set('brandLogo', absLogo);
    queryObj.set('watermark', '1');
  }
  if (session.allowDownload) queryObj.set('download', '1');
  if (session.start > 0) queryObj.set('t', String(session.start));

  const innerUrl = `${UPSTREAM_ORIGIN}${upstreamPath}?${queryObj.toString().replace(
    /([&?]hide=)([^&]*)/,
    (_, p: string, v: string) => `${p}${v.replace(/%2C/gi, ',')}`
  )}`;

  const bridgeConfig = safeJsonForScript({
    innerUrl,
    innerOrigin: UPSTREAM_ORIGIN,
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <title>${pageTitle}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
    iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; display: block; }
  </style>
</head>
<body>
  <iframe id="streamFrame" title="${pageTitle}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="origin"></iframe>
  <script>
  (function() {
    var CFG = ${bridgeConfig};
    var parentOrigin = window.location.origin;
    var frame = document.getElementById('streamFrame');
    frame.src = CFG.innerUrl;

    window.addEventListener('message', function(event) {
      if (!event.data || typeof event.data !== 'object') return;
      if (event.origin === parentOrigin && event.source === window.parent) {
        var out = Object.assign({}, event.data);
        if (out.type === 'zeoz:get-state') out.type = 'vidrift:get-state';
        else if (out.type === 'zeoz:set') out.type = 'vidrift:set';
        try { frame.contentWindow.postMessage(out, CFG.innerOrigin); } catch (e) {}
        return;
      }
      if (event.origin === CFG.innerOrigin && event.source === frame.contentWindow) {
        var relay = Object.assign({}, event.data);
        if (relay.type === 'vidrift:state') relay.type = 'zeoz:state';
        else if (relay.type === 'vidrift:command-error') relay.type = 'zeoz:command-error';
        if (relay.event === 'vidrift:paused') relay.event = 'zeoz:paused';
        else if (relay.event === 'vidrift:unpaused') relay.event = 'zeoz:unpaused';
        if (relay.data && typeof relay.data === 'object') {
          relay.data = Object.assign({}, relay.data);
          if (relay.data.event === 'vidrift:paused') relay.data.event = 'zeoz:paused';
          else if (relay.data.event === 'vidrift:unpaused') relay.data.event = 'zeoz:unpaused';
        }
        try { window.parent.postMessage(relay, parentOrigin); } catch (e) {}
      }
    });
  })();
  </script>
</body>
</html>`;
}

let cachedHlsBundle: Buffer | null = null;

function loadLocalHlsBundle(): Buffer | null {
  if (cachedHlsBundle) return cachedHlsBundle;
  const candidate = path.join(process.cwd(), 'node_modules/hls.js/dist/hls.min.js');
  if (fs.existsSync(candidate)) {
    cachedHlsBundle = fs.readFileSync(candidate);
    return cachedHlsBundle;
  }
  return null;
}

export async function handlePlayerApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rawReqUrl = (req as { originalUrl?: string }).originalUrl || req.url || '/';
  const fullUrl = new URL(rawReqUrl, 'http://localhost');
  const pathname = fullUrl.pathname;

  // Support both /embed/v/:token and /api/player/:action
  let action = '';
  let pathToken = '';
  if (pathname.startsWith('/embed/v/')) {
    action = 'frame';
    pathToken = decodeURIComponent(pathname.slice('/embed/v/'.length).replace(/\/+$/, ''));
  } else {
    const trimmed = pathname.replace(/^\/api\/player\/?/, '');
    const parts = trimmed.split('/').filter(Boolean);
    action = parts[0] || '';
    if (!action || action === '[action]') {
      const qAction =
        fullUrl.searchParams.get('action') ||
        (req as { query?: { action?: string } }).query?.action;
      if (typeof qAction === 'string') action = qAction.trim();
    }
    if (parts[1]) pathToken = decodeURIComponent(parts[1]);
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.end();
    return;
  }

  // 1. POST /api/player/session -> issues opaque /embed/v/<token> + signed subtitle tracks
  if (action === 'session') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, message: 'Method not allowed' });
      return;
    }
    const body = await readJsonBody(req);
    if (!body) {
      sendJson(res, 400, { ok: false, message: 'Invalid JSON request body.' });
      return;
    }

    const rawKind = String(body.kind || '').trim();
    const kind: PlayerMediaKind | null =
      rawKind === 'movie' || rawKind === 'tv' || rawKind === 'anilist' ? rawKind : null;
    const id = positiveInt(body.id);
    const season = kind === 'tv' ? positiveInt(body.season, 999) ?? undefined : undefined;
    const episode =
      kind === 'tv' || kind === 'anilist' ? positiveInt(body.episode, 10000) ?? undefined : undefined;

    if (!kind || !id) {
      sendJson(res, 400, { ok: false, message: 'Not available yet.' });
      return;
    }
    const upstreamPath = buildUpstreamEmbedPath(kind, id, season, episode);
    if (!upstreamPath) {
      sendJson(res, 400, { ok: false, message: 'Not available yet.' });
      return;
    }

    const reqOrigin = getRequestOrigin(req);
    const info = await fetchUpstreamEmbedInfo(upstreamPath, reqOrigin);
    if (!info.available) {
      sendJson(res, 404, { ok: false, message: 'Not available yet.' });
      return;
    }

    const cleanSub = String(body.sub || 'en').trim().toLowerCase() || 'en';
    const brokenSubCodes: string[] = [];
    let verifiedSubCode = cleanSub;

    if (cleanSub !== 'off' && info.rawSubTracks.length > 0) {
      const matchesPref = (t: { code: string; lang: string }, p: string) =>
        t.code.toLowerCase() === p || t.lang === p || t.code.toLowerCase().startsWith(`${p}-`);

      const ordered = [
        ...info.rawSubTracks.filter((t) => matchesPref(t, cleanSub)),
        ...(cleanSub !== 'en'
          ? info.rawSubTracks.filter((t) => !matchesPref(t, cleanSub) && matchesPref(t, 'en'))
          : []),
      ].slice(0, 2);

      if (ordered.length > 0) {
        const probeResults = await Promise.all(
          ordered.map(async (cand) => ({
            code: cand.code,
            valid: await probeSubtitleHasCues(cand.rawUrl, info.finalUrl),
          }))
        );
        const firstValid = probeResults.find((r) => r.valid);
        for (const r of probeResults) {
          if (r.valid) break;
          brokenSubCodes.push(r.code);
        }
        if (firstValid) {
          verifiedSubCode = firstValid.code;
        }
      }
    }

    const signedSubtitleTracks: SignedSubtitleTrack[] = info.rawSubTracks
      .map((t) => {
        const signed = signMediaProxyUrl(t.rawUrl, info.finalUrl, 'sub');
        return signed ? { code: t.code, label: t.label, lang: t.lang, url: signed } : null;
      })
      .filter((x): x is SignedSubtitleTrack => Boolean(x));

    const payload: PlayerSessionPayload = {
      v: 1,
      kind,
      id,
      ...(season ? { season } : {}),
      ...(episode ? { episode } : {}),
      title: String(body.title || 'Stream').trim().slice(0, 140) || 'Stream',
      brand: String(body.brand || 'ZeoStream').trim().slice(0, 60) || 'ZeoStream',
      brandColor: sanitizeHexColor(body.brandColor, 'ffb020'),
      brandLogo: sanitizeBrandLogo(body.brandLogo),
      sub: verifiedSubCode,
      start: Math.max(0, Math.floor(Number(body.start) || 0)),
      allowDownload: Boolean(body.allowDownload),
      showTitle: body.showTitle !== false,
      attemptToken:
        typeof body.attemptToken === 'string' ? body.attemptToken.slice(0, 64) : undefined,
      exp: Date.now() + SESSION_TTL_MS,
    };

    const token = signToken(payload);
    sendJson(res, 200, {
      ok: true,
      embedUrl: `/embed/v/${token}`,
      subtitleTracks: signedSubtitleTracks,
      verifiedSubCode,
      brokenSubCodes,
    });
    return;
  }

  // 2. GET /embed/v/:token or /api/player/frame?t=:token -> serves self-hosted HTML player or wrapper shell
  if (action === 'frame') {
    const token = pathToken || String(fullUrl.searchParams.get('t') || '').trim();
    const sharedSecretConfigured = hasSharedSecret();
    const session =
      verifyToken<PlayerSessionPayload>(token) ||
      (!sharedSecretConfigured ? decodeFallbackSessionPayload(token) : null);
    if (!session) {
      sendText(res, 403, 'text/plain; charset=utf-8', 'Playback session expired or invalid.');
      return;
    }

    const upstreamPath = buildUpstreamEmbedPath(
      session.kind,
      session.id,
      session.season,
      session.episode
    );
    if (!upstreamPath) {
      sendText(res, 400, 'text/plain; charset=utf-8', 'Invalid playback session.');
      return;
    }

    const reqOrigin = getRequestOrigin(req);

    // Without a shared secret across Vercel Lambda instances, signed /api/player/media tokens
    // would fail verification on separate containers; serve Tier B directly.
    if (process.env.VERCEL && !sharedSecretConfigured) {
      sendHtml(res, 200, renderWrapperShellHtml({ session, upstreamPath, requestOrigin: reqOrigin }));
      return;
    }

    const info = await fetchUpstreamEmbedInfo(upstreamPath, reqOrigin);
    if (!info.available) {
      sendHtml(
        res,
        404,
        `<!DOCTYPE html><html lang="en"><body style="margin:0;background:#000;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">Not available yet.</body></html>`
      );
      return;
    }

    const directStreams = collectDirectStreams(info.meta, info.finalUrl);
    if (directStreams.length > 0) {
      const signedSubs: SignedSubtitleTrack[] = info.rawSubTracks
        .map((t) => {
          const signed = signMediaProxyUrl(t.rawUrl, info.finalUrl, 'sub');
          return signed ? { code: t.code, label: t.label, lang: t.lang, url: signed } : null;
        })
        .filter((x): x is SignedSubtitleTrack => Boolean(x));

      sendHtml(
        res,
        200,
        renderStandalonePlayerHtml({
          session,
          sources: directStreams,
          subtitleTracks: signedSubs,
        })
      );
      return;
    }

    // Fallback when upstream only serves dynamic JS-challenged sources
    sendHtml(res, 200, renderWrapperShellHtml({ session, upstreamPath, requestOrigin: reqOrigin }));
    return;
  }

  // 3. GET /api/player/hls.js -> serves same-origin hls.min.js
  if (action === 'hls.js') {
    const localBundle = loadLocalHlsBundle();
    if (localBundle) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(localBundle);
      return;
    }
    try {
      const fallback = await fetchNodeBuffer(
        'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js',
        { 'User-Agent': BROWSER_UA },
        { timeoutMs: 8000 }
      );
      if (fallback.status >= 200 && fallback.status < 300) {
        cachedHlsBundle = fallback.body;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.end(fallback.body);
        return;
      }
    } catch {
      // fall through
    }
    sendText(res, 404, 'text/plain; charset=utf-8', 'Player runtime unavailable.');
    return;
  }

  // 4. GET /api/player/media?t=:token -> proxies playlists (.m3u8), subtitles (.vtt/.srt), and init segments
  if (action === 'media') {
    const token = String(fullUrl.searchParams.get('t') || '').trim();
    const verified = verifyToken<MediaProxyPayload>(token);
    if (!verified) {
      sendText(res, 403, 'text/plain; charset=utf-8', 'Invalid or expired media token.');
      return;
    }
    const target = validateExternalHttpUrl(verified.url);
    if (!target) {
      sendText(res, 403, 'text/plain; charset=utf-8', 'Disallowed media target.');
      return;
    }

    const isUpstream = target.hostname.toLowerCase().endsWith('vidrift.net');
    const hdrs: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Accept: '*/*',
    };
    if (isUpstream) {
      hdrs.Referer = verified.referer || `${UPSTREAM_ORIGIN}/`;
      hdrs.Origin = UPSTREAM_ORIGIN;
      hdrs['Sec-Fetch-Dest'] = 'empty';
      hdrs['Sec-Fetch-Mode'] = 'cors';
      hdrs['Sec-Fetch-Site'] = 'same-origin';
    }
    if (typeof req.headers.range === 'string' && req.headers.range) {
      hdrs.Range = req.headers.range;
    }

    try {
      const upstream = await fetchNodeBuffer(target.href, hdrs, {
        timeoutMs: 14_000,
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      });

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'private, max-age=300');

      const ct = String(upstream.headers['content-type'] || 'application/octet-stream');
      const lowerCt = ct.toLowerCase();
      const lowerPath = target.pathname.toLowerCase();
      const bodyStrHead = upstream.body.subarray(0, 64).toString('utf8');

      const isPlaylist =
        verified.mediaKind === 'playlist' ||
        lowerPath.endsWith('.m3u8') ||
        lowerPath.endsWith('.m3u') ||
        lowerCt.includes('mpegurl') ||
        /^#EXTM3U/i.test(bodyStrHead.trimStart());

      if (isPlaylist && upstream.status >= 200 && upstream.status < 300) {
        const text = upstream.body.toString('utf8');
        if (!/#EXTM3U/i.test(text)) {
          sendText(res, 502, 'text/plain; charset=utf-8', 'Invalid playlist response.');
          return;
        }
        const rewritten = rewriteM3u8Playlist(text, upstream.finalUrl, verified.referer || upstream.finalUrl);
        sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', rewritten);
        return;
      }

      const isSub =
        verified.mediaKind === 'sub' ||
        lowerPath.endsWith('.vtt') ||
        lowerPath.endsWith('.srt') ||
        lowerCt.includes('vtt') ||
        lowerCt.includes('subrip');

      if (isSub && upstream.status >= 200 && upstream.status < 300) {
        const vtt = srtToVtt(upstream.body.toString('utf8'));
        sendText(res, 200, 'text/vtt; charset=utf-8', vtt);
        return;
      }

      res.statusCode = upstream.status;
      res.setHeader('Content-Type', ct);
      const acceptRanges = upstream.headers['accept-ranges'];
      const contentRange = upstream.headers['content-range'];
      if (acceptRanges) res.setHeader('Accept-Ranges', String(acceptRanges));
      if (contentRange) res.setHeader('Content-Range', String(contentRange));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(upstream.body);
    } catch {
      sendText(res, 502, 'text/plain; charset=utf-8', 'Media stream temporarily unavailable.');
    }
    return;
  }

  sendJson(res, 404, { ok: false, message: 'Player API route not found.' });
}
