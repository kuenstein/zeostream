import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_OWNER_EMAIL = 'kuenstein@gmail.com';
const MAX_HTML_BYTES = 1024 * 1024; // 1 MB
const FETCH_TIMEOUT_MS = 7500;
const MAX_REDIRECTS = 4;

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
        // Ignore parse failure
      }
    }
  }
  return '';
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

interface VerifiedOwner {
  uid: string;
  email: string;
}

const verifiedOwnerCache = new Map<string, { user: VerifiedOwner; expiresAt: number }>();

async function verifyOwnerHeader(authHeader: string | undefined): Promise<VerifiedOwner | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !FIREBASE_API_KEY) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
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
        body: JSON.stringify({ idToken }),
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
    verifiedOwnerCache.set(tokenHash, {
      user: verified,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return verified;
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object') {
    return preParsed as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) {
      throw new Error('Request body too large.');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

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
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local / Cloud Metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && v4Parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark 198.18.0.0/15
    if (a >= 224) return true; // Multicast & Reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // Unique local fc00::/7
    if (
      cleaned.startsWith('fe8') ||
      cleaned.startsWith('fe9') ||
      cleaned.startsWith('fea') ||
      cleaned.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (cleaned.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawInput: string): Promise<URL> {
  const trimmed = rawInput.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Please enter a valid product hyperlink (e.g. https://store.com/item).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// product links are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Links with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private or local network links cannot be inspected.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or internal IP addresses are not allowed.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error(`Could not resolve domain "${host}".`);
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Target domain resolves to a restricted private IP address.');
    }
  }

  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaMap(html: string): Map<string, string> {
  const map = new Map<string, string>();
  const metaRegex = /<meta\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const attrs = match[1];
    const keyMatch =
      /(?:property|name|itemprop)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const valMatch = /content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const key = (keyMatch?.[1] || keyMatch?.[2] || keyMatch?.[3] || '').toLowerCase().trim();
    const val = decodeHtmlEntities(valMatch?.[1] || valMatch?.[2] || valMatch?.[3] || '');
    if (key && val && !map.has(key)) {
      map.set(key, val);
    }
  }
  return map;
}

interface JsonLdProductInfo {
  name?: string;
  description?: string;
  image?: string;
  brand?: string;
  price?: string;
  currency?: string;
}

function findProductInJsonLdNode(node: unknown): JsonLdProductInfo | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProductInJsonLdNode(item);
      if (found) return found;
    }
    return null;
  }

  const obj = node as Record<string, unknown>;
  if (Array.isArray(obj['@graph'])) {
    const found = findProductInJsonLdNode(obj['@graph']);
    if (found) return found;
  }

  const rawType = obj['@type'];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  const isProduct = types.some(
    (t) => typeof t === 'string' && t.toLowerCase().includes('product')
  );

  if (isProduct) {
    const name = typeof obj.name === 'string' ? decodeHtmlEntities(obj.name) : undefined;
    const description =
      typeof obj.description === 'string' ? decodeHtmlEntities(obj.description) : undefined;

    let image: string | undefined;
    if (typeof obj.image === 'string') {
      image = obj.image;
    } else if (Array.isArray(obj.image)) {
      const firstImg = obj.image[0];
      if (typeof firstImg === 'string') image = firstImg;
      else if (firstImg && typeof firstImg === 'object' && typeof (firstImg as Record<string, unknown>).url === 'string') {
        image = String((firstImg as Record<string, unknown>).url);
      }
    } else if (obj.image && typeof obj.image === 'object' && typeof (obj.image as Record<string, unknown>).url === 'string') {
      image = String((obj.image as Record<string, unknown>).url);
    }

    let brand: string | undefined;
    if (typeof obj.brand === 'string') {
      brand = decodeHtmlEntities(obj.brand);
    } else if (obj.brand && typeof obj.brand === 'object' && typeof (obj.brand as Record<string, unknown>).name === 'string') {
      brand = decodeHtmlEntities(String((obj.brand as Record<string, unknown>).name));
    }

    let price: string | undefined;
    let currency: string | undefined;
    const rawOffers = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
    if (rawOffers && typeof rawOffers === 'object') {
      const offer = rawOffers as Record<string, unknown>;
      const rawPrice = offer.price ?? offer.lowPrice;
      if (typeof rawPrice === 'string' || typeof rawPrice === 'number') {
        price = String(rawPrice).trim();
      }
      if (typeof offer.priceCurrency === 'string') {
        currency = offer.priceCurrency.trim().toUpperCase();
      }
    }

    return { name, description, image, brand, price, currency };
  }

  return null;
}

function extractJsonLdProduct(html: string): JsonLdProductInfo | null {
  const scriptRegex = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const product = findProductInJsonLdNode(parsed);
      if (product) return product;
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function extractTitleTag(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? decodeHtmlEntities(match[1]) : '';
}

function extractIconHref(html: string, baseUrl: URL): string {
  const linkRegex = /<link\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const attrs = match[1];
    const relMatch = /rel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const rel = (relMatch?.[1] || relMatch?.[2] || relMatch?.[3] || '').toLowerCase();
    if (!rel.includes('icon')) continue;
    const hrefMatch = /href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const href = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
    if (!href) continue;
    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        return resolved.toString();
      }
    } catch {
      // ignore invalid href
    }
  }
  return '';
}

function resolveSafeHttpAsset(raw: string | undefined, baseUrl: URL): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
      return resolved.toString().slice(0, 2000);
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function inferStoreLabel(urlObj: URL, siteName?: string): string {
  if (siteName && siteName.trim()) {
    return siteName.trim().slice(0, 28);
  }
  const host = urlObj.hostname.toLowerCase().replace(/^www\./, '');
  if (host.includes('shopee')) return 'Shopee';
  if (host.includes('lazada')) return 'Lazada';
  if (host.includes('amazon')) return 'Amazon';
  if (host.includes('tiktok')) return 'TikTok Shop';
  if (host.includes('zalora')) return 'Zalora';
  if (host.includes('aliexpress')) return 'AliExpress';
  if (host.includes('ebay')) return 'eBay';
  if (host.includes('temu')) return 'Temu';
  if (host.includes('shein')) return 'SHEIN';
  const main = host.split('.')[0] || 'Featured Store';
  return main.charAt(0).toUpperCase() + main.slice(1);
}

function inferTitleFromUrlSlug(urlObj: URL): string {
  const segments = urlObj.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  // Pick the most descriptive slug segment
  const candidate = [...segments]
    .reverse()
    .find((s) => s.length >= 4 && !/^(dp|gp|product|item|p|shop|store|i\.\d+\.\d+)$/i.test(s));
  if (!candidate) return '';

  let decoded = candidate;
  try {
    decoded = decodeURIComponent(candidate);
  } catch {
    // keep original
  }
  // Strip Shopee `-i.12345.67890` or trailing numeric IDs and clean dashes
  const cleaned = decoded
    .replace(/-i\.\d+\.\d+.*$/i, '')
    .replace(/\.html?$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3) return '';
  return cleaned.slice(0, 80);
}

function formatPriceLabel(price?: string, currency?: string): string {
  if (!price) return '';
  const cleanPrice = price.replace(/[^\d.,]/g, '').trim();
  if (!cleanPrice) return '';
  const sym =
    currency === 'PHP'
      ? '₱'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : currency === 'JPY'
              ? '¥'
              : currency
                ? `${currency} `
                : '';
  return `${sym}${cleanPrice}`.slice(0, 20);
}

async function fetchPublicHtml(initialUrl: URL): Promise<{ finalUrl: URL; html: string; status: number }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resp = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; ZeostreamAdPreviewBot/1.0; +https://zeostream.app)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        return { finalUrl: currentUrl, html: '', status: resp.status };
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertSafePublicUrl(nextUrl.toString());
      continue;
    }

    if (!resp.ok) {
      return { finalUrl: currentUrl, html: '', status: resp.status };
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return { finalUrl: currentUrl, html: '', status: resp.status };
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      return { finalUrl: currentUrl, html: '', status: resp.status };
    }

    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        bytes += value.byteLength;
        chunks.push(value);
        if (bytes >= MAX_HTML_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
    const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return { finalUrl: currentUrl, html, status: resp.status };
  }

  return { finalUrl: currentUrl, html: '', status: 310 };
}

export async function handleAdsApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const cleanPath = urlObj.pathname.replace(/^\/api\/ads\/?/, '').replace(/\/+$/, '');

  if (cleanPath !== 'inspect') {
    sendJson(res, 404, { success: false, message: 'Ads endpoint not found.' });
    return;
  }

  const owner = await verifyOwnerHeader(req.headers.authorization);
  if (!owner) {
    sendJson(res, 403, {
      success: false,
      message: 'Only a verified Admin can fetch product link metadata.',
    });
    return;
  }

  let rawUrl = urlObj.searchParams.get('url') || '';
  if (req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (typeof body.url === 'string') rawUrl = body.url;
    } catch (err) {
      sendJson(res, 400, {
        success: false,
        message: err instanceof Error ? err.message : 'Invalid request body.',
      });
      return;
    }
  }

  if (!rawUrl.trim()) {
    sendJson(res, 400, {
      success: false,
      message: 'Please paste a product hyperlink first.',
    });
    return;
  }

  let targetUrl: URL;
  try {
    targetUrl = await assertSafePublicUrl(rawUrl);
  } catch (err) {
    sendJson(res, 400, {
      success: false,
      message: err instanceof Error ? err.message : 'Invalid product URL.',
    });
    return;
  }

  try {
    const { finalUrl, html, status } = await fetchPublicHtml(targetUrl);
    if (!html) {
      const storeName = inferStoreLabel(finalUrl);
      const slugTitle = inferTitleFromUrlSlug(finalUrl);
      sendJson(res, 200, {
        success: true,
        partial: true,
        statusCode: status,
        message: `Store blocked automated scraping (HTTP ${status}) — filled details from the link. You can adjust the title or upload an image below.`,
        product: {
          targetUrl: finalUrl.toString().slice(0, 2000),
          title: slugTitle || `${storeName} Featured Product`,
          description: `Tap to view this item directly on ${storeName}.`,
          imageUrl: '',
          sponsorLabel: storeName,
          ctaLabel: 'View Product',
          priceText: '',
        },
      });
      return;
    }

    const meta = extractMetaMap(html);
    const ldProduct = extractJsonLdProduct(html);
    const titleTag = extractTitleTag(html);

    const storeName = inferStoreLabel(
      finalUrl,
      ldProduct?.brand || meta.get('og:site_name') || meta.get('application-name')
    );

    const rawTitle =
      ldProduct?.name ||
      meta.get('og:title') ||
      meta.get('twitter:title') ||
      titleTag ||
      inferTitleFromUrlSlug(finalUrl) ||
      `${storeName} Featured Product`;

    const rawDescription =
      ldProduct?.description ||
      meta.get('og:description') ||
      meta.get('twitter:description') ||
      meta.get('description') ||
      `Tap to view this item on ${storeName}.`;

    const rawImage =
      ldProduct?.image ||
      meta.get('og:image:secure_url') ||
      meta.get('og:image') ||
      meta.get('twitter:image:src') ||
      meta.get('twitter:image') ||
      extractIconHref(html, finalUrl);

    const price =
      ldProduct?.price ||
      meta.get('product:price:amount') ||
      meta.get('og:price:amount') ||
      '';
    const currency =
      ldProduct?.currency ||
      meta.get('product:price:currency') ||
      meta.get('og:price:currency') ||
      '';
    const priceText = formatPriceLabel(price, currency);

    const sponsorLabel = priceText
      ? `${storeName} · ${priceText}`.slice(0, 32)
      : storeName.slice(0, 32);

    sendJson(res, 200, {
      success: true,
      partial: false,
      statusCode: status,
      message: 'Product metadata fetched from hyperlink.',
      product: {
        targetUrl: finalUrl.toString().slice(0, 2000),
        title: rawTitle.trim().slice(0, 80),
        description: rawDescription.trim().slice(0, 240),
        imageUrl: resolveSafeHttpAsset(rawImage, finalUrl),
        sponsorLabel,
        ctaLabel: 'View Product',
        priceText,
      },
    });
  } catch (err) {
    const storeName = inferStoreLabel(targetUrl);
    const slugTitle = inferTitleFromUrlSlug(targetUrl);
    sendJson(res, 200, {
      success: true,
      partial: true,
      message:
        err instanceof Error
          ? `Could not fetch remote preview (${err.message}) — pre-filled from link instead.`
          : 'Pre-filled product details from link.',
      product: {
        targetUrl: targetUrl.toString().slice(0, 2000),
        title: slugTitle || `${storeName} Featured Product`,
        description: `Tap to view this item directly on ${storeName}.`,
        imageUrl: '',
        sponsorLabel: storeName,
        ctaLabel: 'View Product',
        priceText: '',
      },
    });
  }
}
