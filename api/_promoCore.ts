import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type PromoCategory = 'Anime' | 'TV Series' | 'Movies';
export type PromoPermissionStatus =
  | 'verified_tmdb_promo'
  | 'verified_anilist_promo'
  | 'verified_metahub_promo'
  | 'owner_approved'
  | 'blocked';

export type PromoProviderId = 'anilist' | 'tmdb' | 'cinemeta';

export interface PromoProviderAttributionRule {
  required: boolean;
  includeInCaption: boolean;
  includeSourceUrl: boolean;
  attributionText: string;
  sourceUrl: string;
}

export type PromoProviderAttributionMap = Record<PromoProviderId, PromoProviderAttributionRule>;

export interface PromoConfigState {
  dashboardEnabled: boolean;
  emergencyStop: boolean;
  categories: PromoCategory[];
  intervalMinutes: number;
  cooldownDays: number;
  providerAttribution: PromoProviderAttributionMap;
  updatedAtMs: number;
  updatedBy: string;
}

export interface PromoCatalogOverride {
  titleId: string;
  approved: boolean;
  blocked: boolean;
  updatedAtMs: number;
  updatedBy: string;
}

export interface PromoReservationRecord {
  reservationId: string;
  titleId: string;
  title: string;
  category: PromoCategory;
  provider?: PromoProviderId;
  releaseYear: string;
  destinationUrl: string;
  originalPosterUrl: string;
  brandedPosterUrl: string;
  sourceAttribution: string;
  promotionalImagePermissionStatus: PromoPermissionStatus;
  idempotencyKey: string;
  isTest?: boolean;
  status: 'reserved' | 'completed' | 'failed';
  createdAtMs: number;
  expiresAtMs: number;
}

export interface PromoHistoryRecord {
  historyId: string;
  titleId: string;
  title: string;
  category: PromoCategory;
  provider?: PromoProviderId;
  releaseYear: string;
  reservationId: string;
  facebookPostId: string;
  facebookPageId?: string;
  destinationUrl: string;
  brandedPosterUrl: string;
  sourceAttribution: string;
  isTest?: boolean;
  publishedAtMs: number;
}

export interface PromoFailureLogRecord {
  logId: string;
  action: string;
  level: 'info' | 'warn' | 'error';
  titleId: string;
  reservationId: string;
  message: string;
  step?: string;
  createdAtMs: number;
}

export interface PromoPersistentState {
  version: 1;
  rotationCursor: number;
  testRotationCursor: number;
  lastReservedAtMs: number;
  config: PromoConfigState;
  overrides: Record<string, PromoCatalogOverride>;
  reservations: Record<string, PromoReservationRecord>;
  lastPromotedByTitleId: Record<string, number>;
  history: PromoHistoryRecord[];
  logs: PromoFailureLogRecord[];
  testHistory: PromoHistoryRecord[];
  testLogs: PromoFailureLogRecord[];
}

export interface PromoCatalogItem {
  contentId: string;
  title: string;
  category: PromoCategory;
  provider: PromoProviderId;
  releaseYear: string;
  genres: string[];
  genresText: string;
  synopsis: string;
  rating: string | null;
  originalPosterUrl: string;
  destinationUrl: string;
  slug: string;
  promotionalImagePermissionStatus: PromoPermissionStatus;
  requiredSourceAttribution: string;
  attributionRequired: boolean;
  approved: boolean;
  blocked: boolean;
  lastPromotedAtMs: number | null;
  cooldownActive: boolean;
  cooldownEndsAt: string | null;
  reservedUntil: string | null;
}

export interface PromoCaptionBundle {
  hook: string;
  description: string;
  question: string;
  cta: string;
  link: string;
  hashtags: string;
  attribution: string;
  fullMessage: string;
}

export interface PromoSelectedPayload {
  contentId: string;
  title: string;
  category: PromoCategory;
  provider: PromoProviderId;
  releaseYear: string;
  genres: string[];
  synopsis: string;
  rating: string | null;
  originalPosterUrl: string;
  brandedPosterUrl: string;
  destinationUrl: string;
  promotionalImagePermissionStatus: PromoPermissionStatus;
  requiredSourceAttribution: string;
  attributionRequired: boolean;
  reservationId: string;
  idempotencyKey: string;
  testMode: boolean;
  expiresAt: string;
  caption: PromoCaptionBundle;
}

const APP_OWNER_EMAIL = 'kuenstein@gmail.com';
const PROMO_CANONICAL_DESTINATION_URL = 'https://www.zeoz.me';
const SUPPORTED_CATEGORIES: readonly PromoCategory[] = ['Anime', 'TV Series', 'Movies'];
const SUPPORTED_PROVIDERS: readonly PromoProviderId[] = ['anilist', 'tmdb', 'cinemeta'];
const ANILIST_URL = 'https://graphql.anilist.co';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

const ALLOWED_IMAGE_HOSTS = new Set<string>([
  'image.tmdb.org',
  'images.metahub.space',
  's4.anilist.co',
  'media.kitsu.io',
  'media.kitsu.app',
]);

const RESERVATION_TTL_MS = 15 * 60 * 1000;
const SIGNED_URL_TTL_MS = 60 * 60 * 1000;
const PREVIEW_URL_TTL_MS = 15 * 60 * 1000;
const MAX_POSTER_DOWNLOAD_BYTES = 6 * 1024 * 1024;
const MAX_FACEBOOK_JPEG_BYTES = 3900 * 1024; // < 4 MB
const FETCH_TIMEOUT_MS = 8000;
const CATALOG_CACHE_TTL_MS = 20 * 60 * 1000;
const MAX_REDIRECT_HOPS = 2;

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
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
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
  9648: 'Mystery',
  10765: 'Sci-Fi & Fantasy',
  10768: 'War & Politics',
  37: 'Western',
};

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
        // ignore parse failure
      }
    }
  }
  return '';
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

function getPromoEnv() {
  const enabledFlag = (process.env.PROMO_ENABLED || '').trim().toLowerCase() === 'true';
  const apiSecret = (process.env.PROMO_API_SECRET || '').trim();
  const imageSigningSecret = (process.env.PROMO_IMAGE_SIGNING_SECRET || '').trim();
  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const isPreviewEnv = vercelEnv === 'preview';

  const rawConfiguredBase = (process.env.PROMO_BASE_URL || '').trim().replace(/\/+$/, '');
  const vercelPreviewHost = (process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const isProdDomain = /^https?:\/\/(www\.)?zeoz\.me$/i.test(rawConfiguredBase);

  let rawBase = rawConfiguredBase;
  if (isPreviewEnv && (!rawBase || isProdDomain)) {
    rawBase = vercelPreviewHost ? `https://${vercelPreviewHost}` : '';
  } else if (!rawBase) {
    rawBase = vercelPreviewHost ? `https://${vercelPreviewHost}` : 'https://www.zeoz.me';
  }

  const baseUrl = /^https?:\/\//i.test(rawBase) ? rawBase : 'https://www.zeoz.me';
  const secretsConfigured = apiSecret.length >= 16 && imageSigningSecret.length >= 16;

  return {
    enabledFlag,
    apiSecret,
    imageSigningSecret,
    baseUrl,
    isPreviewEnv,
    vercelEnv: vercelEnv || 'local',
    secretsConfigured,
    isOperational: enabledFlag && secretsConfigured,
  };
}

function getRequestOrigin(req: IncomingMessage, fallbackBase: string, isPreviewEnv = false): string {
  const configured = fallbackBase.trim().replace(/\/+$/, '');
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();

  if (isPreviewEnv && hostHeader && !hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1')) {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    if (!configured || /^https?:\/\/(www\.)?zeoz\.me$/i.test(configured)) {
      return `${proto}://${hostHeader}`;
    }
  }

  if (configured && configured.startsWith('https://')) {
    return configured;
  }
  if (hostHeader) {
    const proto = String(req.headers['x-forwarded-proto'] || (hostHeader.includes('localhost') || hostHeader.includes('127.0.0.1') ? 'http' : 'https'))
      .split(',')[0]
      .trim();
    return `${proto}://${hostHeader}`;
  }
  return configured || 'https://www.zeoz.me';
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object' && !Array.isArray(preParsed)) {
    return preParsed as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32 * 1024) {
      throw new Error('Request body too large.');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new Error('Invalid JSON payload.');
  }
}

function constantTimeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const h1 = crypto.createHash('sha256').update(candidate).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function extractBearerToken(req: IncomingMessage): string {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return '';
  }
  return authHeader.slice(7).trim();
}

interface VerifiedOwner {
  uid: string;
  email: string;
}

const verifiedOwnerCache = new Map<string, { user: VerifiedOwner; expiresAt: number }>();

async function verifyOwnerToken(token: string): Promise<VerifiedOwner | null> {
  if (!token || !FIREBASE_API_KEY) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = verifiedOwnerCache.get(tokenHash);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.user;
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(7000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    const email = (u.email || '').toLowerCase();
    if (email !== APP_OWNER_EMAIL || !u.emailVerified) return null;
    const verified: VerifiedOwner = { uid: u.localId, email };
    if (verifiedOwnerCache.size > 100) {
      const first = verifiedOwnerCache.keys().next().value;
      if (first) verifiedOwnerCache.delete(first);
    }
    verifiedOwnerCache.set(tokenHash, { user: verified, expiresAt: Date.now() + 5 * 60 * 1000 });
    return verified;
  } catch {
    return null;
  }
}

// ---------------- RATE LIMITING ----------------

const rateBuckets = new Map<string, number[]>();

function getClientIp(req: IncomingMessage): string {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (xff) return xff;
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(bucketKey: string, maxHits: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const fresh = prev.filter((t) => now - t < windowMs);
  if (fresh.length >= maxHits) {
    rateBuckets.set(bucketKey, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(bucketKey, fresh);
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.every((t) => now - t >= windowMs)) rateBuckets.delete(k);
    }
  }
  return true;
}

// ---------------- SSRF & TRUSTED IMAGE HOST PROTECTION ----------------

function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.toLowerCase().trim();
  const mappedV4 = cleaned.startsWith('::ffff:') ? cleaned.slice(7) : cleaned;

  const v4Parts = mappedV4.split('.').map(Number);
  if (
    net.isIPv4(mappedV4) &&
    v4Parts.length === 4 &&
    v4Parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  ) {
    const [a, b] = v4Parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && v4Parts[2] === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true;
    if (
      cleaned.startsWith('fe8') ||
      cleaned.startsWith('fe9') ||
      cleaned.startsWith('fea') ||
      cleaned.startsWith('feb') ||
      cleaned.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafeAllowlistedImageUrl(rawUrl: string): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1200) {
    throw new Error('Missing or oversized image URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Malformed poster URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS poster URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in poster URLs are forbidden.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_IMAGE_HOSTS.has(host)) {
    throw new Error(`Image host "${host}" is not on the promotional allowlist.`);
  }
  if (net.isIP(host)) {
    throw new Error('Direct IP poster URLs are forbidden.');
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error(`Could not resolve image host "${host}".`);
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Image host resolved to a restricted network address.');
    }
  }
  return parsed;
}

async function fetchAllowlistedPosterBuffer(rawUrl: string): Promise<Buffer> {
  let currentUrl = await assertSafeAllowlistedImageUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const resp = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'ZeoStream-PromoEngine/1.0 (+https://www.zeoz.me)',
        Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) throw new Error('Image redirect missing location header.');
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertSafeAllowlistedImageUrl(nextUrl.toString());
      continue;
    }

    if (!resp.ok) {
      throw new Error(`Poster download failed with HTTP ${resp.status}.`);
    }

    const contentLength = Number(resp.headers.get('content-length') || '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_POSTER_DOWNLOAD_BYTES) {
      throw new Error('Remote poster exceeds maximum allowed download size.');
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      throw new Error('Remote asset did not return an image content-type.');
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      throw new Error('Empty poster image stream.');
    }

    const chunks: Buffer[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        bytes += value.byteLength;
        if (bytes > MAX_POSTER_DOWNLOAD_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('Remote poster exceeded 6 MB download limit.');
        }
        chunks.push(Buffer.from(value));
      }
    }
    return Buffer.concat(chunks);
  }

  throw new Error('Too many poster redirects.');
}

// ---------------- OFFICIAL LOGO WATERMARKING (SHARP) ----------------

let cachedTrimmedLogoBuffer: Buffer | null = null;

function resolveLogoAssetPath(): string {
  const candidates = [
    path.join(process.cwd(), 'public', 'assets', 'aistudio', '74e13fa1-d548-4c7a-b730-532b55d04935_aae926a6.png'),
    path.join(__dirname, '..', 'public', 'assets', 'aistudio', '74e13fa1-d548-4c7a-b730-532b55d04935_aae926a6.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

async function getOfficialLogoBuffer(): Promise<Buffer> {
  if (cachedTrimmedLogoBuffer) return cachedTrimmedLogoBuffer;
  const assetPath = resolveLogoAssetPath();
  if (!assetPath) {
    throw new Error('Official ZeoStream watermark logo asset is missing.');
  }
  const raw = fs.readFileSync(assetPath);
  cachedTrimmedLogoBuffer = await sharp(raw).trim().png().toBuffer();
  return cachedTrimmedLogoBuffer;
}

export async function renderWatermarkedPosterJpeg(posterBuffer: Buffer): Promise<Buffer> {
  const logoSource = await getOfficialLogoBuffer();
  const baseSharp = sharp(posterBuffer, { failOn: 'error' }).rotate();
  const meta = await baseSharp.metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Invalid source poster dimensions.');
  }

  // Ensure poster has crisp high resolution for social feeds while capping giant assets
  let workingWidth = meta.width;
  let workingHeight = meta.height;
  let normalizedPoster = baseSharp;
  if (workingWidth < 600) {
    const scale = 600 / workingWidth;
    workingWidth = 600;
    workingHeight = Math.round(meta.height * scale);
    normalizedPoster = sharp(posterBuffer).rotate().resize(workingWidth, workingHeight, { fit: 'fill' });
  } else if (workingWidth > 1800) {
    const scale = 1800 / workingWidth;
    workingWidth = 1800;
    workingHeight = Math.round(meta.height * scale);
    normalizedPoster = sharp(posterBuffer).rotate().resize(workingWidth, workingHeight, { fit: 'inside' });
  }

  const workingBuf = await normalizedPoster.png().toBuffer();
  const workingMeta = await sharp(workingBuf).metadata();
  const posterW = workingMeta.width || workingWidth;
  const posterH = workingMeta.height || workingHeight;

  // Requirements:
  // - Position: top-right corner
  // - Width: approximately 35% of the poster width
  // - Edge padding: 3%
  // - Opacity: 100%
  // - Background: subtle dark banner for readability
  // - Preserve original logo aspect ratio and colors
  const targetLogoW = Math.max(96, Math.round(posterW * 0.35));
  const resizedLogo = await sharp(logoSource)
    .resize({ width: targetLogoW, fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();

  const logoMeta = await sharp(resizedLogo).metadata();
  const logoW = logoMeta.width || targetLogoW;
  const logoH = logoMeta.height || Math.round(targetLogoW * 0.14);

  const edgePadding = Math.max(10, Math.round(posterW * 0.03));
  const bannerPadX = Math.max(10, Math.round(logoW * 0.07));
  const bannerPadY = Math.max(8, Math.round(logoH * 0.28));
  const bannerW = logoW + bannerPadX * 2;
  const bannerH = logoH + bannerPadY * 2;
  const radius = Math.max(6, Math.round(bannerH * 0.24));

  const bannerLeft = Math.max(0, posterW - edgePadding - bannerW);
  const bannerTop = Math.max(0, edgePadding);
  const logoLeft = bannerLeft + bannerPadX;
  const logoTop = bannerTop + bannerPadY;

  const darkBannerSvg = Buffer.from(
    `<svg width="${bannerW}" height="${bannerH}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0.5" y="0.5" width="${bannerW - 1}" height="${bannerH - 1}" rx="${radius}" ry="${radius}"
        fill="rgba(10, 10, 14, 0.72)" stroke="rgba(255, 255, 255, 0.16)" stroke-width="1"/>
    </svg>`
  );

  // Guard edge bounds in case source image is ultra-narrow/wide
  const safeTop = Math.min(bannerTop, Math.max(0, posterH - bannerH));
  const safeLogoTop = safeTop + bannerPadY;

  const compositePipeline = sharp(workingBuf).composite([
    { input: darkBannerSvg, left: bannerLeft, top: safeTop },
    { input: resizedLogo, left: logoLeft, top: safeLogoTop },
  ]);

  const qualities = [88, 80, 72, 64];
  for (const q of qualities) {
    const out = await compositePipeline
      .clone()
      .jpeg({ quality: q, mozjpeg: true, progressive: true })
      .toBuffer();
    if (out.byteLength <= MAX_FACEBOOK_JPEG_BYTES) {
      return out;
    }
  }

  return compositePipeline
    .resize({ width: 1200, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 75, mozjpeg: true, progressive: true })
    .toBuffer();
}

// ---------------- SIGNED POSTER URL HELPERS ----------------

interface PosterSignaturePayload {
  titleId: string;
  category: PromoCategory;
  resId: string;
  img: string;
  exp: number;
}

function buildPosterHmacMessage(p: PosterSignaturePayload): string {
  return `${p.titleId}|${p.category}|${p.resId}|${p.img}|${p.exp}`;
}

export function signPosterUrl(
  baseUrl: string,
  payload: Omit<PosterSignaturePayload, 'exp'>,
  ttlMs: number,
  signingSecret: string
): string {
  const exp = Date.now() + ttlMs;
  const msg = buildPosterHmacMessage({ ...payload, exp });
  const sig = crypto.createHmac('sha256', signingSecret).update(msg).digest('hex');

  const url = new URL('/api/promo/poster', baseUrl);
  url.searchParams.set('titleId', payload.titleId);
  url.searchParams.set('category', payload.category);
  url.searchParams.set('resId', payload.resId);
  url.searchParams.set('img', payload.img);
  url.searchParams.set('exp', String(exp));
  url.searchParams.set('sig', sig);
  return url.toString();
}

function verifyPosterSignature(urlObj: URL, signingSecret: string): PosterSignaturePayload {
  const titleId = (urlObj.searchParams.get('titleId') || '').trim();
  const category = (urlObj.searchParams.get('category') || '').trim() as PromoCategory;
  const resId = (urlObj.searchParams.get('resId') || '').trim();
  const img = (urlObj.searchParams.get('img') || '').trim();
  const expRaw = (urlObj.searchParams.get('exp') || '').trim();
  const sig = (urlObj.searchParams.get('sig') || '').trim();

  if (!titleId || !SUPPORTED_CATEGORIES.includes(category) || !resId || !img || !expRaw || !sig) {
    throw new Error('Missing signed poster parameters.');
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(titleId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(resId)) {
    throw new Error('Invalid poster token identifiers.');
  }
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp <= Date.now()) {
    throw new Error('Signed poster URL has expired.');
  }
  if (exp - Date.now() > 24 * 60 * 60 * 1000) {
    throw new Error('Signed poster expiration window exceeds policy.');
  }
  if (!/^[a-f0-9]{64}$/i.test(sig)) {
    throw new Error('Malformed poster signature.');
  }

  const expectedHex = crypto
    .createHmac('sha256', signingSecret)
    .update(buildPosterHmacMessage({ titleId, category, resId, img, exp }))
    .digest('hex');

  const sigBuf = Buffer.from(sig.toLowerCase(), 'hex');
  const expBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Poster signature verification failed.');
  }

  return { titleId, category, resId, img, exp };
}

// ---------------- PROVIDER ATTRIBUTION CONFIGURATION ----------------

function sanitizeAttributionText(raw: unknown): string {
  return String(raw == null ? '' : raw)
    .replace(/<[^>]*>/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function sanitizeHttpsSourceUrl(raw: unknown): string {
  const s = String(raw == null ? '' : raw).trim().slice(0, 240);
  if (!s) return '';
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' ? parsed.toString().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
}

function getBaselineProviderAttribution(): PromoProviderAttributionMap {
  return {
    anilist: {
      required: false,
      includeInCaption: false,
      includeSourceUrl: false,
      attributionText: '',
      sourceUrl: '',
    },
    tmdb: {
      required: true,
      includeInCaption: true,
      includeSourceUrl: false,
      attributionText: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
      sourceUrl: '',
    },
    cinemeta: {
      required: false,
      includeInCaption: false,
      includeSourceUrl: false,
      attributionText: '',
      sourceUrl: '',
    },
  };
}

function mergeProviderAttributionRule(
  base: PromoProviderAttributionRule,
  patch: Partial<PromoProviderAttributionRule> | null | undefined
): PromoProviderAttributionRule {
  if (!patch || typeof patch !== 'object') return { ...base };
  const required = typeof patch.required === 'boolean' ? patch.required : base.required;
  const includeInCaption =
    typeof patch.includeInCaption === 'boolean' ? patch.includeInCaption : required;
  const includeSourceUrl =
    typeof patch.includeSourceUrl === 'boolean' ? patch.includeSourceUrl : base.includeSourceUrl;
  const attributionText =
    patch.attributionText !== undefined ? sanitizeAttributionText(patch.attributionText) : base.attributionText;
  const sourceUrl =
    patch.sourceUrl !== undefined ? sanitizeHttpsSourceUrl(patch.sourceUrl) : base.sourceUrl;

  return {
    required,
    includeInCaption: required && includeInCaption,
    includeSourceUrl: required && includeSourceUrl && Boolean(sourceUrl),
    attributionText: required ? attributionText : '',
    sourceUrl: required && includeSourceUrl ? sourceUrl : '',
  };
}

function applyEnvAttributionOverrides(rules: PromoProviderAttributionMap): PromoProviderAttributionMap {
  const next: PromoProviderAttributionMap = {
    anilist: { ...rules.anilist },
    tmdb: { ...rules.tmdb },
    cinemeta: { ...rules.cinemeta },
  };

  const jsonEnv = (process.env.PROMO_PROVIDER_ATTRIBUTION_JSON || '').trim();
  if (jsonEnv) {
    try {
      const parsed = JSON.parse(jsonEnv) as Record<string, Partial<PromoProviderAttributionRule>>;
      if (parsed && typeof parsed === 'object') {
        for (const provider of SUPPORTED_PROVIDERS) {
          if (parsed[provider]) {
            next[provider] = mergeProviderAttributionRule(next[provider], parsed[provider]);
          }
        }
      }
    } catch {
      // ignore malformed env JSON override
    }
  }

  for (const provider of SUPPORTED_PROVIDERS) {
    const upper = provider.toUpperCase();
    const reqEnv = process.env[`PROMO_ATTRIBUTION_${upper}_REQUIRED`];
    const capEnv = process.env[`PROMO_ATTRIBUTION_${upper}_INCLUDE_IN_CAPTION`];
    const urlFlagEnv = process.env[`PROMO_ATTRIBUTION_${upper}_INCLUDE_URL`];
    const textEnv = process.env[`PROMO_ATTRIBUTION_${upper}_TEXT`];
    const urlEnv = process.env[`PROMO_ATTRIBUTION_${upper}_URL`];

    const patch: Partial<PromoProviderAttributionRule> = {};
    if (reqEnv !== undefined && reqEnv.trim() !== '') {
      patch.required = reqEnv.trim().toLowerCase() === 'true';
    }
    if (capEnv !== undefined && capEnv.trim() !== '') {
      patch.includeInCaption = capEnv.trim().toLowerCase() === 'true';
    }
    if (urlFlagEnv !== undefined && urlFlagEnv.trim() !== '') {
      patch.includeSourceUrl = urlFlagEnv.trim().toLowerCase() === 'true';
    }
    if (textEnv !== undefined) {
      patch.attributionText = textEnv;
    }
    if (urlEnv !== undefined) {
      patch.sourceUrl = urlEnv;
      if (urlFlagEnv === undefined && urlEnv.trim()) {
        patch.includeSourceUrl = true;
      }
    }
    if (Object.keys(patch).length > 0) {
      next[provider] = mergeProviderAttributionRule(next[provider], patch);
    }
  }

  return next;
}

function getEffectiveProviderAttribution(
  stored?: Partial<Record<PromoProviderId, Partial<PromoProviderAttributionRule>>> | null
): PromoProviderAttributionMap {
  const baseline = getBaselineProviderAttribution();
  const merged: PromoProviderAttributionMap = {
    anilist: stored?.anilist ? mergeProviderAttributionRule(baseline.anilist, stored.anilist) : baseline.anilist,
    tmdb: stored?.tmdb ? mergeProviderAttributionRule(baseline.tmdb, stored.tmdb) : baseline.tmdb,
    cinemeta: stored?.cinemeta ? mergeProviderAttributionRule(baseline.cinemeta, stored.cinemeta) : baseline.cinemeta,
  };
  return applyEnvAttributionOverrides(merged);
}

function formatProviderAttribution(
  provider: PromoProviderId,
  rules: PromoProviderAttributionMap
): { required: boolean; text: string } {
  const rule = rules[provider];
  if (!rule || !rule.required || !rule.includeInCaption) {
    return { required: false, text: '' };
  }
  const baseText = sanitizeAttributionText(rule.attributionText);
  if (!baseText) {
    return { required: false, text: '' };
  }
  if (rule.includeSourceUrl && rule.sourceUrl) {
    return { required: true, text: `${baseText} (${rule.sourceUrl})` };
  }
  return { required: true, text: baseText };
}

// ---------------- PERSISTENT ATOMIC STORE ----------------

function createDefaultState(): PromoPersistentState {
  return {
    version: 1,
    rotationCursor: 0,
    testRotationCursor: 0,
    lastReservedAtMs: 0,
    config: {
      dashboardEnabled: false,
      emergencyStop: false,
      categories: ['Anime', 'TV Series', 'Movies'],
      intervalMinutes: 30,
      cooldownDays: 30,
      providerAttribution: getEffectiveProviderAttribution(null),
      updatedAtMs: Date.now(),
      updatedBy: 'system',
    },
    overrides: {},
    reservations: {},
    lastPromotedByTitleId: {},
    history: [],
    logs: [],
    testHistory: [],
    testLogs: [],
  };
}

function normalizeState(raw: Partial<PromoPersistentState> | null | undefined): PromoPersistentState {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;

  const rawCats = Array.isArray(raw.config?.categories)
    ? raw.config!.categories.filter((c): c is PromoCategory => SUPPORTED_CATEGORIES.includes(c as PromoCategory))
    : [];

  return {
    version: 1,
    rotationCursor: Number.isFinite(raw.rotationCursor) ? Math.max(0, Math.floor(Number(raw.rotationCursor))) : 0,
    testRotationCursor: Number.isFinite(raw.testRotationCursor) ? Math.max(0, Math.floor(Number(raw.testRotationCursor))) : 0,
    lastReservedAtMs: Number.isFinite(raw.lastReservedAtMs) ? Math.max(0, Number(raw.lastReservedAtMs)) : 0,
    config: {
      dashboardEnabled: Boolean(raw.config?.dashboardEnabled),
      emergencyStop: Boolean(raw.config?.emergencyStop),
      categories: rawCats.length > 0 ? [...new Set(rawCats)] : ['Anime', 'TV Series', 'Movies'],
      intervalMinutes:
        Number.isFinite(raw.config?.intervalMinutes) && Number(raw.config?.intervalMinutes) >= 5
          ? Math.min(1440, Math.floor(Number(raw.config!.intervalMinutes)))
          : 30,
      cooldownDays:
        Number.isFinite(raw.config?.cooldownDays) && Number(raw.config?.cooldownDays) >= 1
          ? Math.min(365, Math.floor(Number(raw.config!.cooldownDays)))
          : 30,
      providerAttribution: getEffectiveProviderAttribution(raw.config?.providerAttribution),
      updatedAtMs: Number(raw.config?.updatedAtMs) || Date.now(),
      updatedBy: typeof raw.config?.updatedBy === 'string' ? raw.config.updatedBy.slice(0, 128) : 'system',
    },
    overrides: raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {},
    reservations: raw.reservations && typeof raw.reservations === 'object' ? raw.reservations : {},
    lastPromotedByTitleId:
      raw.lastPromotedByTitleId && typeof raw.lastPromotedByTitleId === 'object' ? raw.lastPromotedByTitleId : {},
    history: Array.isArray(raw.history) ? raw.history.slice(0, 200) : [],
    logs: Array.isArray(raw.logs) ? raw.logs.slice(0, 200) : [],
    testHistory: Array.isArray(raw.testHistory) ? raw.testHistory.slice(0, 100) : [],
    testLogs: Array.isArray(raw.testLogs) ? raw.testLogs.slice(0, 100) : [],
  };
}

function getRedisRestConfig(): { url: string; token: string } | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (url && token) return { url, token };
  return null;
}

function getRedisNamespace(): string {
  const explicit = (process.env.PROMO_REDIS_PREFIX || '').trim().replace(/[^a-zA-Z0-9:_-]/g, '').replace(/:+$/, '');
  if (explicit && explicit.length >= 3) {
    return explicit.slice(0, 80);
  }
  if ((process.env.VERCEL_ENV || '').trim().toLowerCase() === 'preview') {
    const branch = (process.env.VERCEL_GIT_COMMIT_REF || 'preview')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .slice(0, 40) || 'preview';
    return `zeostream:promo:preview:${branch}`;
  }
  return 'zeostream:promo';
}

function getRedisKeys(): { prefix: string; stateKey: string; lockKey: string } {
  const prefix = getRedisNamespace();
  return {
    prefix,
    stateKey: `${prefix}:state:v1`,
    lockKey: `${prefix}:lock:v1`,
  };
}

async function redisExec(args: Array<string | number>): Promise<any> {
  const cfg = getRedisRestConfig();
  if (!cfg) throw new Error('Redis config unavailable');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Redis REST HTTP ${res.status}`);
  }
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

function getStateFilePath(): string {
  const custom = (process.env.PROMO_STATE_FILE || '').trim();
  if (custom) return custom;
  return path.join(os.tmpdir(), 'zeostream-promo-state.json');
}

function readLocalState(): PromoPersistentState {
  const filePath = getStateFilePath();
  if (!fs.existsSync(filePath)) return createDefaultState();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return normalizeState(JSON.parse(raw) as Partial<PromoPersistentState>);
  } catch {
    return createDefaultState();
  }
}

function writeLocalState(state: PromoPersistentState): void {
  const filePath = getStateFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

let inProcessQueue: Promise<unknown> = Promise.resolve();

async function withPromoStateLock<T>(
  mutateFn: (state: PromoPersistentState) => Promise<{ state: PromoPersistentState; result: T; changed: boolean }>
): Promise<T> {
  const run = async (): Promise<T> => {
    const redis = getRedisRestConfig();
    if (redis) {
      const { stateKey, lockKey } = getRedisKeys();
      const lockToken = crypto.randomBytes(12).toString('hex');
      let acquired = false;
      for (let attempt = 0; attempt < 20; attempt++) {
        const res = await redisExec(['SET', lockKey, lockToken, 'NX', 'PX', 8000]);
        if (res === 'OK') {
          acquired = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 80 + attempt * 20));
      }
      if (!acquired) {
        throw new Error('Promo automation lock busy, please retry.');
      }
      try {
        const raw = await redisExec(['GET', stateKey]);
        const current = normalizeState(typeof raw === 'string' ? (JSON.parse(raw) as Partial<PromoPersistentState>) : null);
        const { state: next, result, changed } = await mutateFn(current);
        if (changed) {
          await redisExec(['SET', stateKey, JSON.stringify(next)]);
        }
        return result;
      } finally {
        const currentLock = await redisExec(['GET', lockKey]).catch(() => null);
        if (currentLock === lockToken) {
          await redisExec(['DEL', lockKey]).catch(() => {});
        }
      }
    }

    const current = readLocalState();
    const { state: next, result, changed } = await mutateFn(current);
    if (changed) {
      writeLocalState(next);
    }
    return result;
  };

  const nextTask = inProcessQueue.then(run, run);
  inProcessQueue = nextTask.catch(() => undefined);
  return nextTask;
}

async function readPromoStateReadOnly(): Promise<PromoPersistentState> {
  const redis = getRedisRestConfig();
  if (redis) {
    const { stateKey } = getRedisKeys();
    const raw = await redisExec(['GET', stateKey]);
    return normalizeState(typeof raw === 'string' ? (JSON.parse(raw) as Partial<PromoPersistentState>) : null);
  }
  return readLocalState();
}

// ---------------- CATALOG METADATA AGGREGATION ----------------

function cleanPlainText(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/\|\|\|/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyTitleName(name: string): string {
  const normalized = cleanPlainText(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\u2018\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 110);
  return normalized || 'title';
}

function makeSpoilerFreeSynopsis(raw: string, fallbackTitle: string): string {
  const clean = cleanPlainText(raw)
    .replace(/\(Source:[^)]+\)/gi, '')
    .replace(/\[Written by[^\]]+\]/gi, '')
    .replace(/\(Adapted from[^)]+\)/gi, '')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/\bwww\.[a-z0-9.-]+\.[a-z]{2,}[^\s)]*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length < 18 || /no synopsis/i.test(clean)) {
    return `Stream ${fallbackTitle} on ZeoStream with instant episode tracking and curated details.`;
  }
  if (clean.length <= 240) return clean;
  const sub = clean.slice(0, 238);
  const lastPeriod = sub.lastIndexOf('. ');
  if (lastPeriod > 110) return sub.slice(0, lastPeriod + 1);
  const lastSpace = sub.lastIndexOf(' ');
  return `${(lastSpace > 140 ? sub.slice(0, lastSpace) : sub).replace(/[.,;:\-\s]+$/, '')}…`;
}

function isAllowlistedPosterString(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && ALLOWED_IMAGE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function upgradePosterUrl(rawUrl: unknown): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const norm = s.startsWith('//') ? `https:${s}` : s;
  if (!/^https:\/\//i.test(norm)) return '';
  const upgraded = norm
    .replace(/\/poster\/(small|medium)\//i, '/poster/large/')
    .replace(/\/cover\/(small|medium)\//i, '/cover/large/');
  return isAllowlistedPosterString(upgraded) ? upgraded : '';
}

function getTmdbAuth(): { apiKey?: string; bearerToken?: string } {
  const apiKey = (process.env.TMDB_API_KEY || '').trim();
  const bearerToken = (process.env.TMDB_READ_TOKEN || process.env.TMDB_BEARER_TOKEN || '').trim();
  if (bearerToken) return { bearerToken };
  if (apiKey) {
    if (apiKey.length > 60 && apiKey.includes('.')) return { bearerToken: apiKey };
    return { apiKey };
  }
  return {};
}

interface RawCatalogCandidate {
  contentId: string;
  title: string;
  category: PromoCategory;
  provider: PromoProviderId;
  releaseYear: string;
  genres: string[];
  synopsis: string;
  rating: string | null;
  originalPosterUrl: string;
  slug: string;
  promotionalImagePermissionStatus: PromoPermissionStatus;
}

async function fetchAnimeCandidates(): Promise<RawCatalogCandidate[]> {
  try {
    const res = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: `
          query {
            Page(page: 1, perPage: 30) {
              media(type: ANIME, sort: TRENDING_DESC, isAdult: false, status_in: [RELEASING, FINISHED]) {
                id
                seasonYear
                startDate { year }
                genres
                averageScore
                description(asHtml: false)
                coverImage { extraLarge large }
                title { english romaji native }
              }
            }
          }
        `,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: { Page?: { media?: any[] } } };
    const media = data?.data?.Page?.media || [];
    const out: RawCatalogCandidate[] = [];
    for (const m of media) {
      const idNum = Number(m?.id);
      const title = cleanPlainText(m?.title?.english || m?.title?.romaji || m?.title?.native);
      const poster = upgradePosterUrl(m?.coverImage?.extraLarge || m?.coverImage?.large);
      if (!Number.isSafeInteger(idNum) || idNum <= 0 || !title || !poster) continue;
      const yearNum = Number(m?.seasonYear || m?.startDate?.year || 0);
      const genres = Array.isArray(m?.genres)
        ? m.genres.map((g: unknown) => cleanPlainText(g)).filter(Boolean).slice(0, 4)
        : [];
      const score = Number(m?.averageScore);
      const rating = Number.isFinite(score) && score > 0 ? `${(score / 10).toFixed(1)}/10` : null;
      out.push({
        contentId: `anime_${idNum}`,
        title: title.slice(0, 250),
        category: 'Anime',
        provider: 'anilist',
        releaseYear: yearNum > 1950 ? String(yearNum) : '',
        genres,
        synopsis: makeSpoilerFreeSynopsis(String(m?.description || ''), title),
        rating,
        originalPosterUrl: poster,
        slug: slugifyTitleName(title),
        promotionalImagePermissionStatus: 'verified_anilist_promo',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchTmdbCandidates(kind: 'movie' | 'tv'): Promise<RawCatalogCandidate[]> {
  const auth = getTmdbAuth();
  if (!auth.apiKey && !auth.bearerToken) return [];
  const category: PromoCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  const idPrefix = kind === 'movie' ? 'movie' : 'series';
  const genreDict = kind === 'movie' ? TMDB_MOVIE_GENRES : TMDB_TV_GENRES;

  try {
    const url = new URL(`${TMDB_BASE}/trending/${kind}/week`);
    url.searchParams.set('language', 'en-US');
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (auth.bearerToken) {
      headers.Authorization = `Bearer ${auth.bearerToken}`;
    } else if (auth.apiKey) {
      url.searchParams.set('api_key', auth.apiKey);
    }

    const res = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: any[] };
    const results = Array.isArray(data?.results) ? data.results : [];
    const now = Date.now();
    const out: RawCatalogCandidate[] = [];

    for (const r of results) {
      if (!r || r.adult) continue;
      const extId = Number(r.id);
      const title = cleanPlainText(r.title || r.name || r.original_title || r.original_name);
      const posterPath = String(r.poster_path || '').trim();
      if (!Number.isSafeInteger(extId) || extId <= 0 || !title || !posterPath) continue;

      const dateRaw = String(r.release_date || r.first_air_date || '').trim();
      const dateMs = Date.parse(dateRaw);
      if (Number.isFinite(dateMs) && dateMs > now) continue;
      const releaseYear = /^\d{4}/.test(dateRaw) ? dateRaw.slice(0, 4) : '';
      const poster = upgradePosterUrl(`${TMDB_IMAGE_BASE}/w780${posterPath}`);
      if (!poster) continue;

      const genres = Array.isArray(r.genre_ids)
        ? r.genre_ids.map((gid: number) => genreDict[gid]).filter(Boolean).slice(0, 4)
        : [];
      const vote = Number(r.vote_average);
      const rating = Number.isFinite(vote) && vote > 0 ? `${vote.toFixed(1)}/10` : null;

      out.push({
        contentId: `${idPrefix}_${extId}`,
        title: title.slice(0, 250),
        category,
        provider: 'tmdb',
        releaseYear,
        genres,
        synopsis: makeSpoilerFreeSynopsis(String(r.overview || ''), title),
        rating,
        originalPosterUrl: poster,
        slug: slugifyTitleName(title),
        promotionalImagePermissionStatus: 'verified_tmdb_promo',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCinemetaCandidates(kind: 'movie' | 'series'): Promise<RawCatalogCandidate[]> {
  const category: PromoCategory = kind === 'movie' ? 'Movies' : 'TV Series';
  try {
    const res = await fetch(`${CINEMETA_BASE}/catalog/${kind}/top.json`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { metas?: any[] };
    const metas = Array.isArray(data?.metas) ? data.metas.slice(0, 35) : [];
    const out: RawCatalogCandidate[] = [];

    for (const m of metas) {
      if (!m || m.adult) continue;
      const title = cleanPlainText(m?.name);
      const extRaw = String(m?.moviedb_id || m?.tmdb_id || m?.imdb_id || m?.id || '').replace(/\D+/g, '');
      const extId = Number(extRaw);
      const poster = upgradePosterUrl(m?.poster);
      if (!title || !Number.isSafeInteger(extId) || extId <= 0 || !poster) continue;

      const yearMatch = String(m?.releaseInfo || m?.year || '').match(/\d{4}/);
      const releaseYear = yearMatch ? yearMatch[0] : '';
      const rawGenres = m?.genres || m?.genre;
      const genres = Array.isArray(rawGenres)
        ? rawGenres.map((g: unknown) => cleanPlainText(g)).filter(Boolean).slice(0, 4)
        : cleanPlainText(rawGenres)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4);

      const imdbNum = Number(m?.imdbRating);
      const rating = Number.isFinite(imdbNum) && imdbNum > 0 && imdbNum <= 10 ? `${imdbNum.toFixed(1)}/10` : null;

      out.push({
        contentId: `${kind}_${extId}`,
        title: title.slice(0, 250),
        category,
        provider: 'cinemeta',
        releaseYear,
        genres,
        synopsis: makeSpoilerFreeSynopsis(String(m?.description || ''), title),
        rating,
        originalPosterUrl: poster,
        slug: slugifyTitleName(title),
        promotionalImagePermissionStatus: 'verified_metahub_promo',
      });
    }
    return out;
  } catch {
    return [];
  }
}

let catalogCache: { expiresAt: number; items: RawCatalogCandidate[] } | null = null;

async function getRawVerifiedCatalog(forceRefresh = false): Promise<RawCatalogCandidate[]> {
  if (!forceRefresh && catalogCache && catalogCache.expiresAt > Date.now()) {
    return catalogCache.items;
  }

  const [anime, tmdbMovies, tmdbTv, cineMovies, cineTv] = await Promise.all([
    fetchAnimeCandidates(),
    fetchTmdbCandidates('movie'),
    fetchTmdbCandidates('tv'),
    fetchCinemetaCandidates('movie'),
    fetchCinemetaCandidates('series'),
  ]);

  const seen = new Set<string>();
  const combined: RawCatalogCandidate[] = [];
  const moviePool = [...tmdbMovies, ...cineMovies];
  const tvPool = [...tmdbTv, ...cineTv];
  const maxLen = Math.max(anime.length, moviePool.length, tvPool.length);

  const pushUnique = (item: RawCatalogCandidate | undefined) => {
    if (!item) return;
    // Defense-in-depth exclusions: never AI Dramas (zs_*), Karaoke, Music, or unverified posters
    if (/^zs_/i.test(item.contentId)) return;
    if (!SUPPORTED_CATEGORIES.includes(item.category)) return;
    if (!isAllowlistedPosterString(item.originalPosterUrl)) return;
    if (seen.has(item.contentId)) return;
    seen.add(item.contentId);
    combined.push(item);
  };

  for (let i = 0; i < maxLen; i++) {
    pushUnique(anime[i]);
    pushUnique(moviePool[i]);
    pushUnique(tvPool[i]);
  }

  if (combined.length > 0) {
    catalogCache = { expiresAt: Date.now() + CATALOG_CACHE_TTL_MS, items: combined };
  }
  return combined;
}

function buildCatalogItemsWithState(
  rawList: RawCatalogCandidate[],
  state: PromoPersistentState
): PromoCatalogItem[] {
  const now = Date.now();
  const cooldownMs = state.config.cooldownDays * 24 * 60 * 60 * 1000;
  const attributionRules = getEffectiveProviderAttribution(state.config.providerAttribution);

  return rawList.map((raw) => {
    const ov = state.overrides[raw.contentId];
    const approved = ov ? ov.approved : true;
    const blocked = ov ? ov.blocked : false;
    const permStatus: PromoPermissionStatus = blocked
      ? 'blocked'
      : ov?.approved
        ? raw.promotionalImagePermissionStatus
        : 'owner_approved';

    const lastPromotedAtMs = state.lastPromotedByTitleId[raw.contentId] || null;
    const cooldownEndMs = lastPromotedAtMs ? lastPromotedAtMs + cooldownMs : null;
    const cooldownActive = Boolean(cooldownEndMs && cooldownEndMs > now);

    const res = state.reservations[raw.contentId];
    const activeResUntil = res && res.status === 'reserved' && res.expiresAtMs > now ? new Date(res.expiresAtMs).toISOString() : null;
    const resolvedAttr = formatProviderAttribution(raw.provider, attributionRules);

    return {
      contentId: raw.contentId,
      title: raw.title,
      category: raw.category,
      provider: raw.provider,
      releaseYear: raw.releaseYear,
      genres: raw.genres,
      genresText: raw.genres.join(', '),
      synopsis: raw.synopsis,
      rating: raw.rating,
      originalPosterUrl: raw.originalPosterUrl,
      destinationUrl: PROMO_CANONICAL_DESTINATION_URL,
      slug: raw.slug,
      promotionalImagePermissionStatus: permStatus,
      requiredSourceAttribution: resolvedAttr.text,
      attributionRequired: resolvedAttr.required,
      approved,
      blocked,
      lastPromotedAtMs,
      cooldownActive,
      cooldownEndsAt: cooldownEndMs ? new Date(cooldownEndMs).toISOString() : null,
      reservedUntil: activeResUntil,
    };
  });
}

// ---------------- FACEBOOK MARKETING CAPTION COMPOSER ----------------

function buildMarketingCaption(item: PromoCatalogItem): PromoCaptionBundle {
  const yearTag = item.releaseYear ? ` (${item.releaseYear})` : '';
  const ratingLine = item.rating ? ` ★ ${item.rating}` : '';
  const genreLine = item.genres.length > 0 ? item.genres.slice(0, 3).join(' · ') : item.category;

  const hook =
    item.category === 'Anime'
      ? `Now Trending in Anime: ${item.title}${yearTag}${ratingLine}`
      : item.category === 'TV Series'
        ? `Tonight's Series Spotlight: ${item.title}${yearTag}${ratingLine}`
        : `Movie Spotlight on ZeoStream: ${item.title}${yearTag}${ratingLine}`;

  const description = item.synopsis;

  const question =
    item.category === 'Anime'
      ? `Have you started watching ${item.title} yet, or is it next on your watchlist?`
      : item.category === 'TV Series'
        ? `Which episode of ${item.title} hooked you first? Drop your thoughts below!`
        : `Would ${item.title} make your weekend movie lineup? Tell us in the comments!`;

  const cta = `Watch & track ${item.title} (${genreLine}) now on ZeoStream:`;
  const link = PROMO_CANONICAL_DESTINATION_URL;

  const catHashtag =
    item.category === 'Anime' ? '#Anime' : item.category === 'TV Series' ? '#TVSeries' : '#Movies';
  const genreHashtags = item.genres
    .slice(0, 2)
    .map((g) => `#${g.replace(/[^a-zA-Z0-9]/g, '')}`)
    .filter((h) => h.length > 2);
  const hashtags = ['#ZeoStream', catHashtag, '#WatchNow', ...genreHashtags].join(' ');
  const attribution = item.requiredSourceAttribution.trim();

  const messageSections = [
    hook,
    '',
    description,
    '',
    question,
    '',
    `${cta} ${link}`,
    '',
    hashtags,
  ];
  if (attribution) {
    messageSections.push(attribution);
  }

  const fullMessage = messageSections.join('\n');

  return { hook, description, question, cta, link, hashtags, attribution, fullMessage };
}

// ---------------- CONCURRENT NEXT SELECTION & LIFECYCLE ----------------

function purgeExpiredReservations(state: PromoPersistentState, now: number): void {
  for (const [key, res] of Object.entries(state.reservations)) {
    if (res.status === 'reserved' && res.expiresAtMs <= now) {
      delete state.reservations[key];
      state.logs.unshift({
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: 'reservation_expired',
        level: 'warn',
        titleId: res.titleId,
        reservationId: res.reservationId,
        message: `Reservation ${res.reservationId} for ${res.title} expired after TTL and was released.`,
        createdAtMs: now,
      });
    }
  }
  state.logs = state.logs.slice(0, 200);
}

async function selectAndReserveNextTitle(params: {
  baseUrl: string;
  signingSecret: string;
  requestedCategory?: PromoCategory;
  idempotencyKey?: string;
  testMode?: boolean;
}): Promise<{ ok: true; payload: PromoSelectedPayload; replayed: boolean } | { ok: false; status: number; message: string }> {
  const rawCatalog = await getRawVerifiedCatalog();
  if (rawCatalog.length === 0) {
    return { ok: false, status: 503, message: 'No verified promotional metadata could be fetched from upstream providers.' };
  }

  type SelectNextOutcome =
    | { ok: true; payload: PromoSelectedPayload; replayed: boolean }
    | { ok: false; status: number; message: string };

  const isTest = Boolean(params.testMode);

  return withPromoStateLock<SelectNextOutcome>(async (state) => {
    const now = Date.now();
    purgeExpiredReservations(state, now);

    if (!state.config.dashboardEnabled) {
      return {
        state,
        changed: false,
        result: { ok: false as const, status: 503, message: 'Promotional automation is paused in the Owner Dashboard.' },
      };
    }

    if (state.config.emergencyStop) {
      return {
        state,
        changed: false,
        result: { ok: false as const, status: 503, message: 'Emergency stop is currently active. Resume automation from the Owner Dashboard.' },
      };
    }

    const cleanIdempotency = (params.idempotencyKey || '').trim().slice(0, 128);
    if (cleanIdempotency) {
      for (const existing of Object.values(state.reservations)) {
        if (
          existing.status === 'reserved' &&
          existing.idempotencyKey === cleanIdempotency &&
          existing.expiresAtMs > now
        ) {
          const rawMatch = rawCatalog.find((r) => r.contentId === existing.titleId);
          if (rawMatch) {
            const built = buildCatalogItemsWithState([rawMatch], state)[0];
            return {
              state,
              changed: false,
              result: {
                ok: true as const,
                replayed: true,
                payload: {
                  contentId: built.contentId,
                  title: built.title,
                  category: built.category,
                  provider: built.provider,
                  releaseYear: built.releaseYear,
                  genres: built.genres,
                  synopsis: built.synopsis,
                  rating: built.rating,
                  originalPosterUrl: built.originalPosterUrl,
                  brandedPosterUrl: existing.brandedPosterUrl,
                  destinationUrl: built.destinationUrl,
                  promotionalImagePermissionStatus: built.promotionalImagePermissionStatus,
                  requiredSourceAttribution: built.requiredSourceAttribution,
                  attributionRequired: built.attributionRequired,
                  reservationId: existing.reservationId,
                  idempotencyKey: existing.idempotencyKey,
                  testMode: Boolean(existing.isTest),
                  expiresAt: new Date(existing.expiresAtMs).toISOString(),
                  caption: buildMarketingCaption(built),
                },
              },
            };
          }
        }
      }
    }

    const enabledCategories = state.config.categories.length > 0 ? state.config.categories : [...SUPPORTED_CATEGORIES];
    if (params.requestedCategory && !enabledCategories.includes(params.requestedCategory)) {
      return {
        state,
        changed: false,
        result: {
          ok: false as const,
          status: 400,
          message: `Category "${params.requestedCategory}" is not enabled for promotional automation.`,
        },
      };
    }

    const catalogItems = buildCatalogItemsWithState(rawCatalog, state);
    const eligibleItems = catalogItems.filter(
      (item) =>
        item.approved &&
        !item.blocked &&
        item.promotionalImagePermissionStatus !== 'blocked' &&
        !item.cooldownActive &&
        !state.reservations[item.contentId]
    );

    if (eligibleItems.length === 0) {
      const targetLogs = isTest ? state.testLogs : state.logs;
      targetLogs.unshift({
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: isTest ? 'test_next_empty' : 'next_empty',
        level: 'warn',
        titleId: '',
        reservationId: '',
        message: 'No eligible titles available outside cooldown and active reservations.',
        createdAtMs: now,
      });
      if (isTest) state.testLogs = targetLogs.slice(0, 100);
      else state.logs = targetLogs.slice(0, 200);
      return {
        state,
        changed: true,
        result: {
          ok: false as const,
          status: 404,
          message: 'No eligible titles are currently available outside cooldown or active reservations.',
        },
      };
    }

    const activeCursor = isTest ? state.testRotationCursor : state.rotationCursor;
    let chosen: PromoCatalogItem | undefined;
    let nextCursor = activeCursor;

    if (params.requestedCategory) {
      chosen = eligibleItems.find((i) => i.category === params.requestedCategory);
      if (!chosen) {
        return {
          state,
          changed: false,
          result: {
            ok: false as const,
            status: 404,
            message: `No eligible titles found in "${params.requestedCategory}" right now.`,
          },
        };
      }
    } else {
      for (let offset = 0; offset < enabledCategories.length; offset++) {
        const idx = (activeCursor + offset) % enabledCategories.length;
        const targetCategory = enabledCategories[idx];
        const match = eligibleItems.find((i) => i.category === targetCategory);
        if (match) {
          chosen = match;
          nextCursor = (idx + 1) % enabledCategories.length;
          break;
        }
      }
      if (!chosen) {
        chosen = eligibleItems[0];
        nextCursor = (activeCursor + 1) % enabledCategories.length;
      }
    }

    const reservationId = `${isTest ? 'res_test_' : 'res_'}${crypto.randomBytes(8).toString('hex')}`;
    const idempotencyKey = cleanIdempotency || `idem_${crypto.randomBytes(8).toString('hex')}`;
    const expiresAtMs = now + RESERVATION_TTL_MS;
    const brandedPosterUrl = signPosterUrl(
      params.baseUrl,
      {
        titleId: chosen.contentId,
        category: chosen.category,
        resId: reservationId,
        img: chosen.originalPosterUrl,
      },
      SIGNED_URL_TTL_MS,
      params.signingSecret
    );

    const record: PromoReservationRecord = {
      reservationId,
      titleId: chosen.contentId,
      title: chosen.title,
      category: chosen.category,
      provider: chosen.provider,
      releaseYear: chosen.releaseYear,
      destinationUrl: chosen.destinationUrl,
      originalPosterUrl: chosen.originalPosterUrl,
      brandedPosterUrl,
      sourceAttribution: chosen.requiredSourceAttribution,
      promotionalImagePermissionStatus: chosen.promotionalImagePermissionStatus,
      idempotencyKey,
      isTest,
      status: 'reserved',
      createdAtMs: now,
      expiresAtMs,
    };

    state.reservations[chosen.contentId] = record;
    if (isTest) {
      state.testRotationCursor = nextCursor;
      state.testLogs.unshift({
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: 'test_reserved',
        level: 'info',
        titleId: chosen.contentId,
        reservationId,
        message: `[TEST MODE] Reserved "${chosen.title}" (${chosen.category}) without advancing production cursor.`,
        createdAtMs: now,
      });
      state.testLogs = state.testLogs.slice(0, 100);
    } else {
      state.rotationCursor = nextCursor;
      state.lastReservedAtMs = now;
      state.logs.unshift({
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: 'reserved',
        level: 'info',
        titleId: chosen.contentId,
        reservationId,
        message: `Reserved "${chosen.title}" (${chosen.category}) for Zapier workflow.`,
        createdAtMs: now,
      });
      state.logs = state.logs.slice(0, 200);
    }

    return {
      state,
      changed: true,
      result: {
        ok: true as const,
        replayed: false,
        payload: {
          contentId: chosen.contentId,
          title: chosen.title,
          category: chosen.category,
          provider: chosen.provider,
          releaseYear: chosen.releaseYear,
          genres: chosen.genres,
          synopsis: chosen.synopsis,
          rating: chosen.rating,
          originalPosterUrl: chosen.originalPosterUrl,
          brandedPosterUrl,
          destinationUrl: chosen.destinationUrl,
          promotionalImagePermissionStatus: chosen.promotionalImagePermissionStatus,
          requiredSourceAttribution: chosen.requiredSourceAttribution,
          attributionRequired: chosen.attributionRequired,
          reservationId,
          idempotencyKey,
          testMode: isTest,
          expiresAt: new Date(expiresAtMs).toISOString(),
          caption: buildMarketingCaption(chosen),
        },
      },
    };
  });
}

// ---------------- MAIN HTTP REQUEST DISPATCHER ----------------

export async function handlePromoApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const action = urlObj.pathname
    .replace(/^\/api\/promo\/?/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const env = getPromoEnv();
  const effectiveBaseUrl = getRequestOrigin(req, env.baseUrl, env.isPreviewEnv);
  const clientIp = getClientIp(req);

  // 1. Public signed poster rendering endpoint (used by Facebook Graph API & Owner preview)
  if (action === 'poster' && req.method === 'GET') {
    if (!checkRateLimit(`promo_poster:${clientIp}`, 90, 60_000)) {
      sendJson(res, 429, { success: false, message: 'Poster rate limit exceeded.' });
      return;
    }
    if (!env.isOperational) {
      sendJson(res, 503, {
        success: false,
        code: 'PROMO_DISABLED',
        message: 'Promotional image service is disabled until configured.',
      });
      return;
    }

    let verified: PosterSignaturePayload;
    try {
      verified = verifyPosterSignature(urlObj, env.imageSigningSecret);
    } catch (err) {
      sendJson(res, 403, {
        success: false,
        message: err instanceof Error ? err.message : 'Invalid or expired signed poster link.',
      });
      return;
    }

    // Never modify blocked titles even if a signed URL existed beforehand
    const stateSnapshot = await readPromoStateReadOnly().catch(() => createDefaultState());
    if (stateSnapshot.overrides[verified.titleId]?.blocked) {
      sendJson(res, 403, { success: false, message: 'Poster modification blocked for this title.' });
      return;
    }

    try {
      const sourcePoster = await fetchAllowlistedPosterBuffer(verified.img);
      const outputJpeg = await renderWatermarkedPosterJpeg(sourcePoster);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Length', String(outputJpeg.byteLength));
      res.setHeader('Cache-Control', 'public, max-age=900');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Robots-Tag', 'noindex');
      res.end(outputJpeg);
    } catch (err) {
      sendJson(res, 502, {
        success: false,
        message: err instanceof Error ? err.message : 'Failed to process promotional poster.',
      });
    }
    return;
  }

  // 2. Owner Dashboard admin endpoints (Firebase Owner ID token auth — never leaks PROMO_API_SECRET)
  if (action.startsWith('admin/')) {
    if (!checkRateLimit(`promo_admin:${clientIp}`, 80, 60_000)) {
      sendJson(res, 429, { success: false, message: 'Admin rate limit exceeded.' });
      return;
    }
    const token = extractBearerToken(req);
    const owner = await verifyOwnerToken(token);
    if (!owner) {
      sendJson(res, 403, { success: false, message: 'Only verified App Owner can manage promotional automation.' });
      return;
    }

    const subAction = action.slice('admin/'.length);

    if (subAction === 'overview' && req.method === 'GET') {
      const state = await readPromoStateReadOnly();
      const rawCatalog = await getRawVerifiedCatalog(urlObj.searchParams.get('refresh') === '1');
      const catalog = buildCatalogItemsWithState(rawCatalog, state);
      const previewSample = catalog.find((c) => c.category === 'Anime') || catalog[0] || null;
      const previewSamplesByCategory = SUPPORTED_CATEGORIES.map((cat) => {
        const match = catalog.find((c) => c.category === cat);
        if (!match) return null;
        return {
          contentId: match.contentId,
          title: match.title,
          category: match.category,
          originalPosterUrl: match.originalPosterUrl,
          previewPosterUrl: env.isOperational
            ? signPosterUrl(
                effectiveBaseUrl,
                {
                  titleId: match.contentId,
                  category: match.category,
                  resId: 'owner_preview',
                  img: match.originalPosterUrl,
                },
                PREVIEW_URL_TTL_MS,
                env.imageSigningSecret
              )
            : null,
        };
      }).filter(Boolean);

      sendJson(res, 200, {
        success: true,
        envStatus: {
          promoEnabledEnv: env.enabledFlag,
          secretsConfigured: env.secretsConfigured,
          isOperational: env.isOperational,
          environment: env.vercelEnv,
          baseUrl: effectiveBaseUrl,
          persistenceBackend: getRedisRestConfig() ? 'redis_rest' : 'local_atomic_file',
          redisNamespace: getRedisRestConfig() ? getRedisNamespace() : 'local_file',
          tmdbConfigured: Boolean(getTmdbAuth().apiKey || getTmdbAuth().bearerToken),
          logoAssetReady: Boolean(resolveLogoAssetPath()),
        },
        config: state.config,
        rotationCursor: state.rotationCursor,
        stats: {
          eligibleCount: catalog.filter((i) => i.approved && !i.blocked && !i.cooldownActive && !i.reservedUntil).length,
          totalCatalogCount: catalog.length,
          activeReservationsCount: Object.values(state.reservations).filter(
            (r) => r.status === 'reserved' && r.expiresAtMs > Date.now()
          ).length,
          publishedTotal: state.history.length,
          publishedLast24h: state.history.filter((h) => Date.now() - h.publishedAtMs <= 24 * 60 * 60 * 1000).length,
          failedLogsCount: state.logs.filter((l) => l.level === 'error' || l.level === 'warn').length,
        },
        catalog: catalog.slice(0, 60),
        history: state.history.slice(0, 50),
        logs: state.logs.slice(0, 50),
        previewSamplesByCategory,
        previewSample: previewSample
          ? {
              contentId: previewSample.contentId,
              title: previewSample.title,
              category: previewSample.category,
            }
          : null,
      });
      return;
    }

    if (subAction === 'config' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const updated = await withPromoStateLock(async (state) => {
          if (typeof body.dashboardEnabled === 'boolean') {
            state.config.dashboardEnabled = body.dashboardEnabled;
            if (body.dashboardEnabled && body.emergencyStop === false) {
              state.config.emergencyStop = false;
            }
          }
          if (typeof body.emergencyStop === 'boolean') {
            state.config.emergencyStop = body.emergencyStop;
          }
          if (Array.isArray(body.categories)) {
            const validCats = body.categories.filter((c): c is PromoCategory =>
              SUPPORTED_CATEGORIES.includes(c as PromoCategory)
            );
            if (validCats.length === 0) {
              throw new Error('At least one supported category (Anime, TV Series, Movies) must stay selected.');
            }
            state.config.categories = [...new Set(validCats)];
          }
          if (body.intervalMinutes !== undefined) {
            const interval = Number(body.intervalMinutes);
            if (!Number.isFinite(interval) || interval < 5 || interval > 1440) {
              throw new Error('Publishing interval must be between 5 and 1440 minutes.');
            }
            state.config.intervalMinutes = Math.floor(interval);
          }
          if (body.cooldownDays !== undefined) {
            const cd = Number(body.cooldownDays);
            if (!Number.isFinite(cd) || cd < 1 || cd > 365) {
              throw new Error('Duplicate cooldown must be between 1 and 365 days.');
            }
            state.config.cooldownDays = Math.floor(cd);
          }
          if (body.providerAttribution && typeof body.providerAttribution === 'object' && !Array.isArray(body.providerAttribution)) {
            const attrPatch = body.providerAttribution as Record<string, Partial<PromoProviderAttributionRule>>;
            for (const key of Object.keys(attrPatch)) {
              if (!SUPPORTED_PROVIDERS.includes(key as PromoProviderId)) {
                throw new Error(`Unsupported metadata provider "${key}". Allowed: anilist, tmdb, cinemeta.`);
              }
              const p = key as PromoProviderId;
              state.config.providerAttribution[p] = mergeProviderAttributionRule(
                state.config.providerAttribution[p],
                attrPatch[p]
              );
            }
          }
          state.config.updatedAtMs = Date.now();
          state.config.updatedBy = owner.uid;
          return { state, changed: true, result: state.config };
        });
        sendJson(res, 200, { success: true, config: updated });
      } catch (err) {
        sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid config payload.' });
      }
      return;
    }

    if (subAction === 'emergency-stop' && req.method === 'POST') {
      const updated = await withPromoStateLock(async (state) => {
        const now = Date.now();
        state.config.emergencyStop = true;
        state.config.dashboardEnabled = false;
        state.config.updatedAtMs = now;
        state.config.updatedBy = owner.uid;
        const released = Object.keys(state.reservations).length;
        state.reservations = {};
        state.logs.unshift({
          logId: `log_${crypto.randomBytes(6).toString('hex')}`,
          action: 'emergency_stop',
          level: 'warn',
          titleId: '',
          reservationId: '',
          message: `Owner activated Emergency Stop (${released} active reservation(s) released).`,
          createdAtMs: now,
        });
        state.logs = state.logs.slice(0, 200);
        return { state, changed: true, result: { config: state.config, released } };
      });
      sendJson(res, 200, { success: true, ...updated });
      return;
    }

    if (subAction === 'catalog-override' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const titleId = String(body.titleId || '').trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(titleId) || /^zs_/i.test(titleId)) {
          sendJson(res, 400, { success: false, message: 'Invalid promotional title ID.' });
          return;
        }
        const approved = Boolean(body.approved);
        const blocked = Boolean(body.blocked);
        const override = await withPromoStateLock(async (state) => {
          const entry: PromoCatalogOverride = {
            titleId,
            approved: blocked ? false : approved,
            blocked,
            updatedAtMs: Date.now(),
            updatedBy: owner.uid,
          };
          state.overrides[titleId] = entry;
          if (blocked && state.reservations[titleId]) {
            delete state.reservations[titleId];
          }
          return { state, changed: true, result: entry };
        });
        sendJson(res, 200, { success: true, override });
      } catch (err) {
        sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid override body.' });
      }
      return;
    }

    if (subAction === 'preview-poster' && req.method === 'POST') {
      if (!env.isOperational) {
        sendJson(res, 503, {
          success: false,
          message: 'Server promo image signing is disabled until PROMO_ENABLED=true and secrets are set.',
        });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const titleId = String(body.titleId || '').trim();
        const category = String(body.category || '').trim() as PromoCategory;
        const img = String(body.originalPosterUrl || '').trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(titleId) || !SUPPORTED_CATEGORIES.includes(category)) {
          sendJson(res, 400, { success: false, message: 'Invalid titleId or category.' });
          return;
        }
        await assertSafeAllowlistedImageUrl(img);
        const signedUrl = signPosterUrl(
          effectiveBaseUrl,
          { titleId, category, resId: 'owner_preview', img },
          PREVIEW_URL_TTL_MS,
          env.imageSigningSecret
        );
        sendJson(res, 200, { success: true, previewPosterUrl: signedUrl });
      } catch (err) {
        sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Cannot generate preview URL.' });
      }
      return;
    }

    sendJson(res, 404, { success: false, message: 'Admin promotional endpoint not found.' });
    return;
  }

  // 3. Private Zapier API endpoints — require PROMO_API_SECRET bearer auth
  if (!checkRateLimit(`promo_api:${clientIp}:${action}`, 60, 60_000)) {
    sendJson(res, 429, { success: false, message: 'Promotional API rate limit exceeded.' });
    return;
  }

  if (!env.secretsConfigured) {
    sendJson(res, 503, {
      success: false,
      enabled: false,
      configured: false,
      code: 'PROMO_NOT_CONFIGURED',
      message: 'Promotional API is disabled by default until server environment configuration is complete.',
    });
    return;
  }

  const bearerToken = extractBearerToken(req);
  if (!constantTimeSecretEqual(bearerToken, env.apiSecret)) {
    sendJson(res, 401, {
      success: false,
      message: 'Unauthorized: invalid or missing bearer token.',
    });
    return;
  }

  // GET /api/promo/health
  if (action === 'health' && req.method === 'GET') {
    const state = await readPromoStateReadOnly();
    const logoReady = Boolean(resolveLogoAssetPath());
    const active = env.isOperational && state.config.dashboardEnabled && !state.config.emergencyStop;
    sendJson(res, env.isOperational ? 200 : 503, {
      ok: env.isOperational && logoReady,
      service: 'zeostream-promo-api',
      environment: env.vercelEnv,
      enabled: env.enabledFlag,
      dashboardEnabled: state.config.dashboardEnabled,
      emergencyStop: state.config.emergencyStop,
      automationReady: active && logoReady,
      supportedCategories: state.config.categories,
      intervalMinutes: state.config.intervalMinutes,
      cooldownDays: state.config.cooldownDays,
      logoAssetReady: logoReady,
      persistenceBackend: getRedisRestConfig() ? 'redis_rest' : 'local_atomic_file',
      redisNamespace: getRedisRestConfig() ? getRedisNamespace() : 'local_file',
      baseUrl: effectiveBaseUrl,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Require PROMO_ENABLED=true for operational endpoints below
  if (!env.isOperational) {
    sendJson(res, 503, {
      success: false,
      enabled: false,
      code: 'PROMO_DISABLED',
      message: 'Promotional automation is currently disabled (PROMO_ENABLED is not true).',
    });
    return;
  }

  // GET /api/promo/catalog
  if (action === 'catalog' && req.method === 'GET') {
    const categoryFilter = (urlObj.searchParams.get('category') || '').trim();
    if (categoryFilter && !SUPPORTED_CATEGORIES.includes(categoryFilter as PromoCategory)) {
      sendJson(res, 400, {
        success: false,
        message: 'Unsupported category filter. Allowed: Anime, TV Series, Movies.',
      });
      return;
    }
    const includeCooldown = urlObj.searchParams.get('includeCooldown') === 'true';
    const rawLimit = Number(urlObj.searchParams.get('limit') || '30');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 60) : 30;

    const state = await readPromoStateReadOnly();
    const rawCatalog = await getRawVerifiedCatalog();
    let items = buildCatalogItemsWithState(rawCatalog, state).filter(
      (i) => i.approved && !i.blocked && i.promotionalImagePermissionStatus !== 'blocked'
    );
    if (categoryFilter) {
      items = items.filter((i) => i.category === categoryFilter);
    }
    if (!includeCooldown) {
      items = items.filter((i) => !i.cooldownActive);
    }

    const mapped = items.slice(0, limit).map((item) => ({
      contentId: item.contentId,
      title: item.title,
      category: item.category,
      provider: item.provider,
      releaseYear: item.releaseYear,
      genres: item.genres,
      synopsis: item.synopsis,
      rating: item.rating,
      originalPosterUrl: item.originalPosterUrl,
      brandedPosterUrl: signPosterUrl(
        effectiveBaseUrl,
        {
          titleId: item.contentId,
          category: item.category,
          resId: 'catalog_preview',
          img: item.originalPosterUrl,
        },
        SIGNED_URL_TTL_MS,
        env.imageSigningSecret
      ),
      destinationUrl: item.destinationUrl,
      promotionalImagePermissionStatus: item.promotionalImagePermissionStatus,
      requiredSourceAttribution: item.requiredSourceAttribution,
      attributionRequired: item.attributionRequired,
      cooldownActive: item.cooldownActive,
      reservedUntil: item.reservedUntil,
    }));

    sendJson(res, 200, {
      success: true,
      count: mapped.length,
      supportedCategories: state.config.categories,
      providerAttribution: state.config.providerAttribution,
      items: mapped,
    });
    return;
  }

  // POST /api/promo/next
  if (action === 'next' && req.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid JSON body.' });
      return;
    }

    const reqCategoryRaw = typeof body.category === 'string' ? body.category.trim() : '';
    if (reqCategoryRaw && !SUPPORTED_CATEGORIES.includes(reqCategoryRaw as PromoCategory)) {
      sendJson(res, 400, {
        success: false,
        message: 'Invalid category. Only Anime, TV Series, and Movies are supported.',
      });
      return;
    }

    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
    if (idempotencyKey && !/^[a-zA-Z0-9_.:-]{1,128}$/.test(idempotencyKey)) {
      sendJson(res, 400, { success: false, message: 'Invalid idempotencyKey format.' });
      return;
    }

    const testMode =
      body.testMode === true ||
      body.dryRun === true ||
      String(req.headers['x-promo-test-mode'] || '').toLowerCase() === 'true';

    const outcome = await selectAndReserveNextTitle({
      baseUrl: effectiveBaseUrl,
      signingSecret: env.imageSigningSecret,
      requestedCategory: (reqCategoryRaw || undefined) as PromoCategory | undefined,
      idempotencyKey: idempotencyKey || undefined,
      testMode,
    });

    if (outcome.ok === false) {
      sendJson(res, outcome.status, { success: false, message: outcome.message });
      return;
    }

    sendJson(res, 200, {
      success: true,
      replayed: outcome.replayed,
      ...outcome.payload,
    });
    return;
  }

  // POST /api/promo/complete
  if (action === 'complete' && req.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid JSON body.' });
      return;
    }

    const reservationId = typeof body.reservationId === 'string' ? body.reservationId.trim() : '';
    const requestedTestMode =
      body.testMode === true ||
      body.dryRun === true ||
      reservationId.startsWith('res_test_') ||
      String(req.headers['x-promo-test-mode'] || '').toLowerCase() === 'true';
    const rawFbPostId = typeof body.facebookPostId === 'string' ? body.facebookPostId.trim() : '';
    const facebookPostId =
      requestedTestMode && !rawFbPostId ? `test_dry_run_${reservationId}` : rawFbPostId;
    const facebookPageId = typeof body.facebookPageId === 'string' ? body.facebookPageId.trim().slice(0, 64) : undefined;

    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(reservationId)) {
      sendJson(res, 400, { success: false, message: 'Valid reservationId is required.' });
      return;
    }
    if (!/^[a-zA-Z0-9_.:-]{3,128}$/.test(facebookPostId)) {
      sendJson(res, 400, { success: false, message: 'Valid non-empty facebookPostId is required.' });
      return;
    }

    type CompleteOutcome =
      | { ok: true; replayed: boolean; testMode: boolean; record: PromoHistoryRecord }
      | { ok: false; status: number; message: string };

    const outcome = await withPromoStateLock<CompleteOutcome>(async (state) => {
      const now = Date.now();
      const existingHistory =
        state.history.find((h) => h.reservationId === reservationId) ||
        state.testHistory.find((h) => h.reservationId === reservationId);
      if (existingHistory) {
        if (existingHistory.facebookPostId === facebookPostId) {
          return {
            state,
            changed: false,
            result: {
              ok: true as const,
              replayed: true,
              testMode: Boolean(existingHistory.isTest),
              record: existingHistory,
            },
          };
        }
        return {
          state,
          changed: false,
          result: { ok: false as const, status: 409, message: 'Reservation was already completed with a different post ID.' },
        };
      }

      const activeEntry = Object.entries(state.reservations).find(([, r]) => r.reservationId === reservationId);
      if (!activeEntry) {
        return {
          state,
          changed: false,
          result: { ok: false as const, status: 404, message: 'Active reservation not found or already released.' },
        };
      }

      const [titleKey, reservation] = activeEntry;
      const isTestRun = Boolean(reservation.isTest || requestedTestMode);
      const historyRecord: PromoHistoryRecord = {
        historyId: `${isTestRun ? 'hist_test_' : 'hist_'}${crypto.randomBytes(8).toString('hex')}`,
        titleId: reservation.titleId,
        title: reservation.title,
        category: reservation.category,
        ...(reservation.provider ? { provider: reservation.provider } : {}),
        releaseYear: reservation.releaseYear,
        reservationId,
        facebookPostId,
        ...(facebookPageId ? { facebookPageId } : {}),
        destinationUrl: reservation.destinationUrl,
        brandedPosterUrl: reservation.brandedPosterUrl,
        sourceAttribution: reservation.sourceAttribution,
        ...(isTestRun ? { isTest: true } : {}),
        publishedAtMs: now,
      };

      delete state.reservations[titleKey];
      if (isTestRun) {
        state.testHistory.unshift(historyRecord);
        state.testHistory = state.testHistory.slice(0, 100);
        state.testLogs.unshift({
          logId: `log_${crypto.randomBytes(6).toString('hex')}`,
          action: 'test_completed',
          level: 'info',
          titleId: reservation.titleId,
          reservationId,
          message: `[TEST MODE] Simulated completion for "${reservation.title}" and safely released reservation without cooldown.`,
          createdAtMs: now,
        });
        state.testLogs = state.testLogs.slice(0, 100);
      } else {
        state.lastPromotedByTitleId[reservation.titleId] = now;
        state.history.unshift(historyRecord);
        state.history = state.history.slice(0, 200);
        state.logs.unshift({
          logId: `log_${crypto.randomBytes(6).toString('hex')}`,
          action: 'completed',
          level: 'info',
          titleId: reservation.titleId,
          reservationId,
          message: `Published "${reservation.title}" to Facebook (Post ID: ${facebookPostId}).`,
          createdAtMs: now,
        });
        state.logs = state.logs.slice(0, 200);
      }

      return {
        state,
        changed: true,
        result: { ok: true as const, replayed: false, testMode: isTestRun, record: historyRecord },
      };
    });

    if (outcome.ok === false) {
      sendJson(res, outcome.status, { success: false, message: outcome.message });
      return;
    }

    sendJson(res, 200, {
      success: true,
      replayed: outcome.replayed,
      testMode: outcome.testMode,
      isolated: outcome.testMode,
      releasedReservation: true,
      published: outcome.record,
    });
    return;
  }

  // POST /api/promo/release (non-publishing safe reservation release)
  if (action === 'release' && req.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid JSON body.' });
      return;
    }

    const reservationId = typeof body.reservationId === 'string' ? body.reservationId.trim().slice(0, 128) : '';
    const titleId = typeof body.titleId === 'string' ? body.titleId.trim().slice(0, 128) : '';
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 300)
        : 'Released safely in non-publishing test mode.';

    if (!reservationId && !titleId) {
      sendJson(res, 400, { success: false, message: 'reservationId or titleId is required.' });
      return;
    }

    const outcome = await withPromoStateLock(async (state) => {
      const now = Date.now();
      let releasedTitleId = titleId;
      let releasedReservation = false;
      let isTestRun = reservationId.startsWith('res_test_') || body.testMode === true || body.dryRun === true;

      if (reservationId) {
        const match = Object.entries(state.reservations).find(([, r]) => r.reservationId === reservationId);
        if (match) {
          releasedTitleId = match[1].titleId;
          isTestRun = isTestRun || Boolean(match[1].isTest);
          delete state.reservations[match[0]];
          releasedReservation = true;
        }
      } else if (titleId && state.reservations[titleId]) {
        isTestRun = isTestRun || Boolean(state.reservations[titleId].isTest);
        delete state.reservations[titleId];
        releasedReservation = true;
      }

      const logEntry: PromoFailureLogRecord = {
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: isTestRun ? 'test_released' : 'released',
        level: 'info',
        titleId: releasedTitleId,
        reservationId,
        message: reason,
        createdAtMs: now,
      };
      if (isTestRun) {
        state.testLogs.unshift(logEntry);
        state.testLogs = state.testLogs.slice(0, 100);
      } else {
        state.logs.unshift(logEntry);
        state.logs = state.logs.slice(0, 200);
      }
      return { state, changed: true, result: { releasedReservation, isTestRun, logEntry } };
    });

    sendJson(res, 200, {
      success: true,
      testMode: outcome.isTestRun,
      releasedReservation: outcome.releasedReservation,
      log: outcome.logEntry,
    });
    return;
  }

  // POST /api/promo/fail
  if (action === 'fail' && req.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { success: false, message: err instanceof Error ? err.message : 'Invalid JSON body.' });
      return;
    }

    const reservationId = typeof body.reservationId === 'string' ? body.reservationId.trim().slice(0, 128) : '';
    const titleId = typeof body.titleId === 'string' ? body.titleId.trim().slice(0, 128) : '';
    const step = typeof body.step === 'string' ? body.step.trim().slice(0, 80) : 'zapier';
    const errorMessage =
      typeof body.errorMessage === 'string' && body.errorMessage.trim()
        ? body.errorMessage.trim().slice(0, 500)
        : 'External publishing attempt failed.';

    const released = await withPromoStateLock(async (state) => {
      const now = Date.now();
      let releasedTitleId = titleId;
      let releasedReservation = false;
      let isTestRun = reservationId.startsWith('res_test_') || body.testMode === true || body.dryRun === true;

      if (reservationId) {
        const match = Object.entries(state.reservations).find(([, r]) => r.reservationId === reservationId);
        if (match) {
          releasedTitleId = match[1].titleId;
          isTestRun = isTestRun || Boolean(match[1].isTest);
          delete state.reservations[match[0]];
          releasedReservation = true;
        }
      } else if (titleId && state.reservations[titleId]) {
        isTestRun = isTestRun || Boolean(state.reservations[titleId].isTest);
        delete state.reservations[titleId];
        releasedReservation = true;
      }

      const logEntry: PromoFailureLogRecord = {
        logId: `log_${crypto.randomBytes(6).toString('hex')}`,
        action: isTestRun ? 'test_publish_failed' : 'publish_failed',
        level: 'error',
        titleId: releasedTitleId,
        reservationId,
        step,
        message: errorMessage,
        createdAtMs: now,
      };
      if (isTestRun) {
        state.testLogs.unshift(logEntry);
        state.testLogs = state.testLogs.slice(0, 100);
      } else {
        state.logs.unshift(logEntry);
        state.logs = state.logs.slice(0, 200);
      }
      return { state, changed: true, result: { releasedReservation, isTestRun, logEntry } };
    });

    sendJson(res, 200, {
      success: true,
      testMode: released.isTestRun,
      releasedReservation: released.releasedReservation,
      log: released.logEntry,
    });
    return;
  }

  // GET /api/promo/status
  if (action === 'status' && req.method === 'GET') {
    const state = await readPromoStateReadOnly();
    const now = Date.now();
    const activeReservations = Object.values(state.reservations).filter(
      (r) => r.status === 'reserved' && r.expiresAtMs > now
    );
    const categoryBreakdown = { Anime: 0, 'TV Series': 0, Movies: 0 };
    for (const h of state.history) {
      if (h.category in categoryBreakdown) categoryBreakdown[h.category] += 1;
    }

    sendJson(res, 200, {
      success: true,
      enabled: env.enabledFlag && state.config.dashboardEnabled && !state.config.emergencyStop,
      config: state.config,
      rotationCursor: state.rotationCursor,
      nextRotationCategory:
        state.config.categories[state.rotationCursor % Math.max(1, state.config.categories.length)] || 'Anime',
      stats: {
        publishedTotal: state.history.length,
        publishedLast24h: state.history.filter((h) => now - h.publishedAtMs <= 24 * 60 * 60 * 1000).length,
        activeReservationsCount: activeReservations.length,
        cooldownTitleCount: Object.values(state.lastPromotedByTitleId).filter(
          (t) => t + state.config.cooldownDays * 24 * 60 * 60 * 1000 > now
        ).length,
        categoryBreakdown,
        recentErrorsCount: state.logs.filter((l) => l.level === 'error').length,
      },
      activeReservations: activeReservations.map((r) => ({
        reservationId: r.reservationId,
        titleId: r.titleId,
        title: r.title,
        category: r.category,
        testMode: Boolean(r.isTest),
        expiresAt: new Date(r.expiresAtMs).toISOString(),
      })),
      recentHistory: state.history.slice(0, 20),
      recentFailures: state.logs.filter((l) => l.level === 'error' || l.level === 'warn').slice(0, 20),
      testStats: {
        testPublishedTotal: state.testHistory.length,
        testRotationCursor: state.testRotationCursor,
        recentTestHistory: state.testHistory.slice(0, 10),
        recentTestLogs: state.testLogs.slice(0, 10),
      },
    });
    return;
  }

  sendJson(res, 404, { success: false, message: 'Promotional API endpoint not found.' });
}
