import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRIMARY_ORIGIN = 'https://zeoz.me';
const ANILIST_URL = 'https://graphql.anilist.co';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const SITEMAP_TTL_MS = 60 * 60 * 1000;
const META_TTL_MS = 30 * 60 * 1000;

const BOT_UA_RE =
  /(googlebot|google-inspectiontool|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|twitterbot|discordbot|slackbot|whatsapp|linkedinbot|applebot|petalbot|semrushbot|ahrefsbot)/i;

interface FirebaseConfigLite {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseConfigLite {
  const candidates = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.join(__dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8')) as FirebaseConfigLite;
      } catch {
        // continue
      }
    }
  }
  return {
    projectId: 'zeostream-101be',
    firestoreDatabaseId: 'ai-studio-91daad9d-922d-4932-891a-d077d2e19d10',
  };
}

const FIREBASE_CFG = loadFirebaseConfig();

export interface SeoTitleMeta {
  titleId: string;
  name: string;
  category: 'Anime' | 'Movies' | 'TV Series' | 'AI Dramas';
  year: string;
  synopsis: string;
  genres: string;
  poster: string;
  backdrop: string;
  episodes?: number;
  slug: string;
}

const TRUST_PAGES: Record<string, { title: string; description: string; heading: string; body: string }> = {
  '/about': {
    title: 'About ZeoStream (zeoz.me) — Official Entertainment Discovery Hub',
    description:
      'Learn how ZeoStream (zeoz.me) organizes movies, TV series, anime & AI dramas with episode tracking, watchlists, and community discussions.',
    heading: 'About ZeoStream (zeoz.me)',
    body: 'ZeoStream is an entertainment discovery, episode-tracking, and community platform for movies, TV series, anime, and vertical AI dramas. ZeoStream operates strictly as a metadata indexer and does not store video files on its servers.',
  },
  '/privacy': {
    title: 'Privacy Policy — ZeoStream',
    description:
      'Read the ZeoStream privacy policy covering Google Sign-In profile storage, browser preferences, third-party embeds, and account deletion rights.',
    heading: 'Privacy Policy',
    body: 'You may browse ZeoStream without an account. Signed-in users store only profile metadata, watchlists, and watch history needed for cross-device syncing.',
  },
  '/terms': {
    title: 'Terms of Service — ZeoStream',
    description:
      'Review ZeoStream terms of service, community conduct rules, and third-party media discovery disclosures.',
    heading: 'Terms of Service',
    body: 'By using ZeoStream (zeoz.me), you agree to abide by community guidelines and respect third-party provider terms.',
  },
  '/dmca': {
    title: 'DMCA & Copyright Policy — ZeoStream',
    description:
      'Copyright notice, non-hosting statement, and DMCA takedown request guidelines for ZeoStream (zeoz.me).',
    heading: 'DMCA & Copyright Policy',
    body: 'ZeoStream does not host or distribute media files on its own servers. Copyright holders may submit formal takedown notices to legal@zeoz.me.',
  },
};

const COLLECTION_PAGES: Record<string, { title: string; description: string; heading: string; intro: string }> = {
  '/collections': {
    title: 'Curated Collections & Lineups — ZeoStream',
    description:
      'Browse curated movie, TV series, anime, Korean drama & AI drama collections on ZeoStream.',
    heading: 'Featured Collections & Lineups',
    intro:
      'Explore handpicked topical hubs across 2026 movies, TV series, seasonal anime, Korean dramas, and vertical AI dramas.',
  },
  '/collections/top-ai-dramas': {
    title: 'Top AI Dramas to Watch — ZeoStream',
    description:
      'Stream trending short and vertical AI dramas on ZeoStream with fast multi-language playback and episode switching.',
    heading: 'Top AI Dramas to Watch',
    intro: 'Binge top-ranked vertical AI drama series with instant episode queues and subtitles.',
  },
  '/collections/trending-anime-2026': {
    title: '2026 Anime Lineup & Trending Series — ZeoStream',
    description:
      'Discover the 2026 anime lineup on ZeoStream. Track aired episodes, explore seasonal hits & stream online.',
    heading: '2026 Anime Lineup & Trending Series',
    intro: 'Explore trending 2026 anime premieres, ongoing adaptations, and community favorites.',
  },
  '/collections/trending-movies-2026': {
    title: 'Popular 2026 Movies to Stream — ZeoStream',
    description:
      'Watch popular 2026 movies on ZeoStream across action, sci-fi, thriller, and drama with custom watchlists.',
    heading: 'Popular 2026 Movies to Stream',
    intro: 'Browse standout 2026 feature films ready for trailers, tracking, and multi-server streaming.',
  },
  '/collections/top-tv-series-2026': {
    title: 'Must-Watch TV Series 2026 — ZeoStream',
    description:
      'Track and stream top 2026 TV series on ZeoStream with aired episode schedules & resume memory.',
    heading: 'Must-Watch TV Series 2026',
    intro: 'Catch up on top 2026 television series with organized season and episode tracking.',
  },
  '/collections/korean-dramas-2026': {
    title: 'Popular Korean Drama Series — ZeoStream',
    description:
      'Stream popular Korean drama series on ZeoStream. Discover acclaimed K-dramas & track new episodes.',
    heading: 'Popular Korean Drama Series',
    intro: 'Acclaimed Korean romance, thriller, mystery, and historical series curated for binge-watching.',
  },
  '/collections/action-fantasy-anime': {
    title: 'Best Action & Fantasy Anime — ZeoStream',
    description:
      'Explore top action and fantasy anime series on ZeoStream with episode tracking & community discussions.',
    heading: 'Best Action & Fantasy Anime',
    intro: 'Top action and fantasy anime adventures curated for marathon viewing.',
  },
};

export function isBotUserAgent(ua: string | string[] | undefined): boolean {
  const val = Array.isArray(ua) ? ua.join(' ') : String(ua || '');
  return BOT_UA_RE.test(val);
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeMetaAttr(str: string): string {
  return String(str || '').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cleanPlainText(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(name: string): string {
  return cleanPlainText(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\u2018\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 110);
}

function categoryPrefix(category: SeoTitleMeta['category']): string {
  if (category === 'Anime') return 'anime';
  if (category === 'Movies') return 'movies';
  if (category === 'TV Series') return 'series';
  return 'dramas';
}

function clampText(text: string, maxLen: number): string {
  const clean = cleanPlainText(text);
  if (clean.length <= maxLen) return clean;
  const sub = clean.slice(0, maxLen - 1);
  const idx = sub.lastIndexOf(' ');
  return `${(idx > maxLen * 0.55 ? sub.slice(0, idx) : sub).replace(/[.,;:\-\s]+$/, '')}…`;
}

function resolveOriginFromReq(req: IncomingMessage): string {
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (hostHeader.includes('zeoz.me')) {
    return `https://${hostHeader.split(',')[0].trim()}`;
  }
  if (hostHeader && !hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1')) {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    return `${proto}://${hostHeader.split(',')[0].trim()}`;
  }
  return PRIMARY_ORIGIN;
}

interface SitemapEntry {
  loc: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
}

let sitemapCache: { expiresAt: number; xml: string } | null = null;
const titleMetaCache = new Map<string, { expiresAt: number; value: SeoTitleMeta | null }>();
let baseHtmlCache: { expiresAt: number; html: string } | null = null;

async function loadBaseIndexHtml(req: IncomingMessage): Promise<string | null> {
  if (baseHtmlCache && baseHtmlCache.expiresAt > Date.now()) {
    return baseHtmlCache.html;
  }

  const diskCandidates = [
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(__dirname, '..', 'dist', 'index.html'),
  ];
  for (const p of diskCandidates) {
    if (fs.existsSync(p)) {
      try {
        const html = fs.readFileSync(p, 'utf8');
        if (html.includes('<div id="root">')) {
          baseHtmlCache = { expiresAt: Date.now() + 5 * 60 * 1000, html };
          return html;
        }
      } catch {
        // continue
      }
    }
  }

  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (hostHeader && !hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1')) {
    try {
      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
      const res = await fetch(`${proto}://${hostHeader.split(',')[0].trim()}/index.html`, {
        headers: { 'User-Agent': 'ZeoStream-SSR-Meta/1.0' },
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes('<div id="root">')) {
          baseHtmlCache = { expiresAt: Date.now() + 5 * 60 * 1000, html };
          return html;
        }
      }
    } catch {
      // fall through to standalone semantic HTML
    }
  }

  return null;
}

async function fetchTrendingAnimeForSeo(): Promise<SeoTitleMeta[]> {
  try {
    const res = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: `
          query {
            Page(page: 1, perPage: 36) {
              media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
                id
                seasonYear
                episodes
                genres
                description(asHtml: false)
                bannerImage
                coverImage { extraLarge large }
                title { english romaji native }
              }
            }
          }
        `,
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: { Page?: { media?: any[] } } };
    const media = data?.data?.Page?.media || [];
    return media
      .map((m): SeoTitleMeta | null => {
        const name = cleanPlainText(m?.title?.english || m?.title?.romaji || m?.title?.native);
        const slug = slugify(name);
        if (!m?.id || !name || !slug) return null;
        return {
          titleId: `anime_${m.id}`,
          name,
          category: 'Anime',
          year: m.seasonYear ? String(m.seasonYear) : '',
          synopsis: cleanPlainText(m.description),
          genres: Array.isArray(m.genres) ? m.genres.slice(0, 4).join(', ') : '',
          poster: String(m?.coverImage?.extraLarge || m?.coverImage?.large || ''),
          backdrop: String(m?.bannerImage || m?.coverImage?.extraLarge || ''),
          episodes: Number(m.episodes) || undefined,
          slug,
        };
      })
      .filter((x): x is SeoTitleMeta => Boolean(x));
  } catch {
    return [];
  }
}

async function fetchCinemetaTopForSeo(kind: 'movie' | 'series'): Promise<SeoTitleMeta[]> {
  try {
    const res = await fetch(`${CINEMETA_BASE}/catalog/${kind}/top.json`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { metas?: any[] };
    const metas = Array.isArray(data?.metas) ? data.metas.slice(0, 36) : [];
    const category: SeoTitleMeta['category'] = kind === 'movie' ? 'Movies' : 'TV Series';
    return metas
      .map((m): SeoTitleMeta | null => {
        const name = cleanPlainText(m?.name);
        const slug = slugify(name);
        const extRaw = String(m?.imdb_id || m?.id || '').replace(/\D+/g, '');
        if (!name || !slug || !extRaw) return null;
        return {
          titleId: `${kind}_${extRaw}`,
          name,
          category,
          year: m?.releaseInfo ? String(m.releaseInfo).slice(0, 4) : '',
          synopsis: cleanPlainText(m?.description),
          genres: Array.isArray(m?.genres) ? m.genres.slice(0, 4).join(', ') : '',
          poster: String(m?.poster || ''),
          backdrop: String(m?.background || m?.poster || ''),
          slug,
        };
      })
      .filter((x): x is SeoTitleMeta => Boolean(x));
  } catch {
    return [];
  }
}

function readFirestoreString(fields: Record<string, any> | undefined, key: string): string {
  return String(fields?.[key]?.stringValue || '').trim();
}

async function fetchTitleFromFirestoreBySlugOrId(slugOrId: string): Promise<SeoTitleMeta | null> {
  const projectId = FIREBASE_CFG.projectId || 'zeostream-101be';
  const dbId = FIREBASE_CFG.firestoreDatabaseId || '(default)';
  const clean = slugOrId.trim().toLowerCase();
  if (!clean) return null;

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
  try {
    let resolvedTitleId = /^(?:movie|series|anime)_\d+$/i.test(clean) ? clean : '';
    let fallbackName = '';
    let fallbackCategory: SeoTitleMeta['category'] = 'Movies';
    let fallbackYear = '';

    if (!resolvedTitleId) {
      const slugDocRes = await fetch(`${base}/titleSlugs/${encodeURIComponent(clean)}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (slugDocRes.ok) {
        const slugDoc = (await slugDocRes.json()) as { fields?: Record<string, any> };
        resolvedTitleId = readFirestoreString(slugDoc.fields, 'titleId');
        fallbackName = readFirestoreString(slugDoc.fields, 'name');
        fallbackYear = readFirestoreString(slugDoc.fields, 'year');
        const cat = readFirestoreString(slugDoc.fields, 'category');
        if (cat === 'Anime' || cat === 'Movies' || cat === 'TV Series') {
          fallbackCategory = cat;
        }
      }
    }

    if (!resolvedTitleId) return null;

    const titleDocRes = await fetch(`${base}/titles/${encodeURIComponent(resolvedTitleId)}`, {
      signal: AbortSignal.timeout(2500),
    });
    if (titleDocRes.ok) {
      const doc = (await titleDocRes.json()) as { fields?: Record<string, any> };
      const name = readFirestoreString(doc.fields, 'name') || fallbackName;
      const catRaw = readFirestoreString(doc.fields, 'category') || fallbackCategory;
      const category: SeoTitleMeta['category'] =
        catRaw === 'Anime' || catRaw === 'Movies' || catRaw === 'TV Series' ? catRaw : 'Movies';
      if (name) {
        return {
          titleId: resolvedTitleId,
          name,
          category,
          year: readFirestoreString(doc.fields, 'year') || fallbackYear,
          synopsis: cleanPlainText(readFirestoreString(doc.fields, 'synopsis')),
          genres: readFirestoreString(doc.fields, 'genres'),
          poster: readFirestoreString(doc.fields, 'poster'),
          backdrop: readFirestoreString(doc.fields, 'backdrop'),
          slug: slugify(name) || clean,
        };
      }
    }

    if (fallbackName) {
      return {
        titleId: resolvedTitleId,
        name: fallbackName,
        category: fallbackCategory,
        year: fallbackYear,
        synopsis: '',
        genres: '',
        poster: '',
        backdrop: '',
        slug: clean,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveTitleForSeo(
  slugOrId: string,
  hintCategory?: SeoTitleMeta['category']
): Promise<SeoTitleMeta | null> {
  const key = `${hintCategory || 'any'}:${slugOrId.toLowerCase()}`;
  const cached = titleMetaCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let resolved = await fetchTitleFromFirestoreBySlugOrId(slugOrId);

  if (!resolved) {
    const clean = slugOrId
      .toLowerCase()
      .replace(/-(movie|series|anime|drama)$/i, '')
      .replace(/-(19|20)\d{2}$/, '')
      .replace(/-/g, ' ')
      .trim();

    if (clean && !/^(movie|series|anime)_\d+$/.test(slugOrId.toLowerCase()) && !/^zs_/i.test(slugOrId)) {
      const targetSlug = slugify(clean);
      const searches: Array<Promise<SeoTitleMeta[]>> = [];

      if (!hintCategory || hintCategory === 'Anime') {
        searches.push(
          fetch(ANILIST_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              query: `query ($search: String) { Page(page: 1, perPage: 6) { media(type: ANIME, search: $search, isAdult: false) { id seasonYear episodes genres description(asHtml: false) bannerImage coverImage { extraLarge large } title { english romaji } } } }`,
              variables: { search: clean },
            }),
            signal: AbortSignal.timeout(2500),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: any) =>
              (d?.data?.Page?.media || []).map((m: any) => {
                const name = cleanPlainText(m?.title?.english || m?.title?.romaji);
                return {
                  titleId: `anime_${m.id}`,
                  name,
                  category: 'Anime' as const,
                  year: m?.seasonYear ? String(m.seasonYear) : '',
                  synopsis: cleanPlainText(m?.description),
                  genres: Array.isArray(m?.genres) ? m.genres.slice(0, 4).join(', ') : '',
                  poster: String(m?.coverImage?.extraLarge || m?.coverImage?.large || ''),
                  backdrop: String(m?.bannerImage || m?.coverImage?.extraLarge || ''),
                  episodes: Number(m?.episodes) || undefined,
                  slug: slugify(name),
                };
              })
            )
            .catch(() => [])
        );
      }

      if (!hintCategory || hintCategory === 'Movies' || hintCategory === 'TV Series') {
        const kinds: Array<'movie' | 'series'> =
          hintCategory === 'Movies'
            ? ['movie']
            : hintCategory === 'TV Series'
              ? ['series']
              : ['movie', 'series'];
        for (const kind of kinds) {
          searches.push(
            fetch(`${CINEMETA_BASE}/catalog/${kind}/top/search=${encodeURIComponent(clean)}.json`, {
              signal: AbortSignal.timeout(2500),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((d: any) =>
                (d?.metas || []).slice(0, 6).map((m: any) => {
                  const name = cleanPlainText(m?.name);
                  const ext = String(m?.imdb_id || m?.id || '').replace(/\D+/g, '');
                  return {
                    titleId: `${kind}_${ext}`,
                    name,
                    category: kind === 'movie' ? ('Movies' as const) : ('TV Series' as const),
                    year: m?.releaseInfo ? String(m.releaseInfo).slice(0, 4) : '',
                    synopsis: cleanPlainText(m?.description),
                    genres: Array.isArray(m?.genres) ? m.genres.slice(0, 4).join(', ') : '',
                    poster: String(m?.poster || ''),
                    backdrop: String(m?.background || m?.poster || ''),
                    slug: slugify(name),
                  };
                })
              )
              .catch(() => [])
          );
        }
      }

      const pool = (await Promise.all(searches)).flat().filter((x) => x && x.name);
      resolved =
        pool.find((x) => x.slug === slugOrId.toLowerCase()) ||
        pool.find((x) => x.slug === targetSlug) ||
        pool[0] ||
        null;
    }
  }

  titleMetaCache.set(key, { expiresAt: Date.now() + META_TTL_MS, value: resolved });
  return resolved;
}

export async function handleSitemapRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const origin = resolveOriginFromReq(req);

  if (sitemapCache && sitemapCache.expiresAt > Date.now()) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400');
    res.end(sitemapCache.xml);
    return;
  }

  const [animeItems, movieItems, seriesItems] = await Promise.all([
    fetchTrendingAnimeForSeo(),
    fetchCinemetaTopForSeo('movie'),
    fetchCinemetaTopForSeo('series'),
  ]);

  const entries: SitemapEntry[] = [
    { loc: `${origin}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${origin}/collections`, changefreq: 'daily', priority: '0.9' },
    ...Object.keys(COLLECTION_PAGES)
      .filter((p) => p !== '/collections')
      .map((p) => ({
        loc: `${origin}${p}`,
        changefreq: 'daily' as const,
        priority: '0.85',
      })),
    ...Object.keys(TRUST_PAGES).map((p) => ({
      loc: `${origin}${p}`,
      changefreq: 'monthly' as const,
      priority: '0.5',
    })),
  ];

  const seenUrls = new Set(entries.map((e) => e.loc));
  for (const item of [...animeItems, ...movieItems, ...seriesItems]) {
    const loc = `${origin}/${categoryPrefix(item.category)}/${encodeURIComponent(item.slug)}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);
    entries.push({ loc, changefreq: 'weekly', priority: '0.8' });
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (u) =>
        `  <url><loc>${escapeXml(u.loc)}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
    ),
    '</urlset>',
  ].join('\n');

  sitemapCache = { expiresAt: Date.now() + SITEMAP_TTL_MS, xml };
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400');
  res.end(xml);
}

interface SeoPagePayload {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: string;
  imageUrl: string;
  schemaJson: string;
  heading: string;
  bodyParagraphs: string[];
}

function injectSeoIntoBaseHtml(baseHtml: string, payload: SeoPagePayload): string {
  const safeTitleText = escapeMetaAttr(payload.title);
  const safeDescAttr = escapeMetaAttr(payload.description);
  const safeTitleAttr = escapeMetaAttr(payload.title);
  const safeCanon = escapeMetaAttr(payload.canonicalUrl);
  const safeOgType = escapeMetaAttr(payload.ogType);
  const safeImage = escapeMetaAttr(payload.imageUrl);

  let out = baseHtml;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitleText}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDescAttr}" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${safeCanon}" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${safeOgType}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitleAttr}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDescAttr}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${safeCanon}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${safeImage}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitleAttr}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDescAttr}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${safeImage}" />`
  );

  const routeSchemaTag = `<script type="application/ld+json" id="zeo-route-schema">${payload.schemaJson}</script>`;
  if (!out.includes('id="zeo-route-schema"')) {
    out = out.replace('</head>', `    ${routeSchemaTag}\n  </head>`);
  }
  return out;
}

function buildBotHtmlDocument(payload: SeoPagePayload, origin: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="index, follow" />
    <title>${escapeMetaAttr(payload.title)}</title>
    <meta name="description" content="${escapeMetaAttr(payload.description)}" />
    <link rel="canonical" href="${escapeMetaAttr(payload.canonicalUrl)}" />
    <meta property="og:type" content="${escapeMetaAttr(payload.ogType)}" />
    <meta property="og:title" content="${escapeMetaAttr(payload.title)}" />
    <meta property="og:description" content="${escapeMetaAttr(payload.description)}" />
    <meta property="og:url" content="${escapeMetaAttr(payload.canonicalUrl)}" />
    <meta property="og:image" content="${escapeMetaAttr(payload.imageUrl)}" />
    <meta property="og:site_name" content="ZeoStream" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeMetaAttr(payload.title)}" />
    <meta name="twitter:description" content="${escapeMetaAttr(payload.description)}" />
    <meta name="twitter:image" content="${escapeMetaAttr(payload.imageUrl)}" />
    <link rel="icon" type="image/svg+xml" href="${escapeMetaAttr(origin)}/zeo-emblem.svg" />
    <script type="application/ld+json">${payload.schemaJson}</script>
  </head>
  <body style="background:#0B0A08;color:#FFFBEB;font-family:system-ui,sans-serif;padding:2rem;max-width:56rem;margin:0 auto;">
    <header>
      <a href="${escapeMetaAttr(origin)}/" style="color:#FFB020;font-weight:700;text-decoration:none;">ZeoStream</a>
    </header>
    <main>
      <h1>${escapeHtml(payload.heading)}</h1>
      ${payload.bodyParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n      ')}
    </main>
    <footer style="margin-top:2rem;font-size:0.875rem;color:#C4B998;">
      <nav>
        <a href="${escapeMetaAttr(origin)}/collections">Collections</a> ·
        <a href="${escapeMetaAttr(origin)}/about">About</a> ·
        <a href="${escapeMetaAttr(origin)}/privacy">Privacy Policy</a> ·
        <a href="${escapeMetaAttr(origin)}/terms">Terms of Service</a> ·
        <a href="${escapeMetaAttr(origin)}/dmca">DMCA</a>
      </nav>
    </footer>
  </body>
</html>`;
}

async function sendSeoPayload(
  req: IncomingMessage,
  res: ServerResponse,
  payload: SeoPagePayload,
  origin: string,
  maxAgeSec = 1800
): Promise<void> {
  const baseHtml = await loadBaseIndexHtml(req);
  const html = baseHtml ? injectSeoIntoBaseHtml(baseHtml, payload) : buildBotHtmlDocument(payload, origin);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}, s-maxage=${maxAgeSec * 2}`);
  res.end(html);
}

export async function handleSeoRenderRequest(
  req: IncomingMessage,
  res: ServerResponse,
  overridePath?: string
): Promise<void> {
  const origin = PRIMARY_ORIGIN;
  const reqUrl = new URL(req.url || '/', origin);
  const rawPath = overridePath || reqUrl.searchParams.get('path') || reqUrl.pathname || '/';
  const pathname = rawPath.split('?')[0].replace(/\/+$/, '') || '/';

  if (TRUST_PAGES[pathname]) {
    const page = TRUST_PAGES[pathname];
    const canonicalUrl = `${origin}${pathname}`;
    await sendSeoPayload(
      req,
      res,
      {
        title: page.title,
        description: page.description,
        canonicalUrl,
        ogType: 'website',
        imageUrl: `${origin}/pwa-512x512.png`,
        schemaJson: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: page.title,
          description: page.description,
          url: canonicalUrl,
          isPartOf: { '@type': 'WebSite', name: 'ZeoStream', url: `${origin}/` },
        }),
        heading: page.heading,
        bodyParagraphs: [page.description, page.body],
      },
      origin
    );
    return;
  }

  if (COLLECTION_PAGES[pathname]) {
    const col = COLLECTION_PAGES[pathname];
    const canonicalUrl = `${origin}${pathname}`;
    await sendSeoPayload(
      req,
      res,
      {
        title: col.title,
        description: col.description,
        canonicalUrl,
        ogType: 'website',
        imageUrl: `${origin}/pwa-512x512.png`,
        schemaJson: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: col.heading,
          description: col.description,
          url: canonicalUrl,
        }),
        heading: col.heading,
        bodyParagraphs: [col.description, col.intro],
      },
      origin
    );
    return;
  }

  const titleMatch = pathname.match(/^\/(watch|anime|movies|series|dramas)\/([^/]+)$/i);
  if (titleMatch) {
    const prefix = titleMatch[1].toLowerCase();
    const param = decodeURIComponent(titleMatch[2]);
    const hintCategory: SeoTitleMeta['category'] | undefined =
      prefix === 'anime'
        ? 'Anime'
        : prefix === 'movies'
          ? 'Movies'
          : prefix === 'series'
            ? 'TV Series'
            : prefix === 'dramas'
              ? 'AI Dramas'
              : undefined;

    const resolved = await resolveTitleForSeo(param, hintCategory);
    if (resolved) {
      const canonicalUrl = `${origin}/${categoryPrefix(resolved.category)}/${encodeURIComponent(resolved.slug)}`;
      const yearPart = resolved.year ? ` (${resolved.year})` : '';
      const rawTitle = `${resolved.name}${yearPart} — ZeoStream`;
      const pageTitle = rawTitle.length <= 60 ? rawTitle : `${clampText(resolved.name, 42)} — ZeoStream`;
      const description = clampText(
        resolved.synopsis.length >= 45
          ? resolved.synopsis
          : `Stream ${resolved.name}${yearPart} (${resolved.category}) on ZeoStream. Enjoy multi-server HD playback, episode tracking & community discussions.`,
        158
      );
      const isMovie = resolved.category === 'Movies';
      const genres = resolved.genres
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);

      await sendSeoPayload(
        req,
        res,
        {
          title: pageTitle,
          description,
          canonicalUrl,
          ogType: isMovie ? 'video.movie' : 'video.tv_show',
          imageUrl: resolved.backdrop || resolved.poster || `${origin}/pwa-512x512.png`,
          schemaJson: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': isMovie ? 'Movie' : 'TVSeries',
            name: resolved.name,
            url: canonicalUrl,
            description,
            ...(resolved.poster ? { image: resolved.poster } : {}),
            ...(resolved.year ? { datePublished: resolved.year } : {}),
            ...(genres.length > 0 ? { genre: genres } : {}),
            ...(!isMovie && resolved.episodes ? { numberOfEpisodes: resolved.episodes } : {}),
            provider: {
              '@type': 'Organization',
              name: 'ZeoStream',
              url: `${origin}/`,
            },
          }),
          heading: `${resolved.name}${yearPart}`,
          bodyParagraphs: [
            description,
            [resolved.category, resolved.year, resolved.genres].filter(Boolean).join(' · '),
          ].filter(Boolean),
        },
        origin
      );
      return;
    }
  }

  const defaultTitle = 'ZeoStream — Stream Movies, TV, Anime & AI Dramas';
  const defaultDescription =
    'Watch movies, TV series, anime & AI dramas on ZeoStream. Enjoy multi-server streaming, episode tracking, custom watchlists & live community discussions.';
  await sendSeoPayload(
    req,
    res,
    {
      title: defaultTitle,
      description: defaultDescription,
      canonicalUrl: `${origin}/`,
      ogType: 'website',
      imageUrl: `${origin}/pwa-512x512.png`,
      schemaJson: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': `${origin}/#website`,
            name: 'ZeoStream',
            alternateName: ['zeoz.me', 'ZeoStream App'],
            url: `${origin}/`,
            description: defaultDescription,
            potentialAction: {
              '@type': 'SearchAction',
              target: {
                '@type': 'EntryPoint',
                urlTemplate: `${origin}/?q={search_term_string}`,
              },
              'query-input': 'required name=search_term_string',
            },
          },
          {
            '@type': 'Organization',
            '@id': `${origin}/#organization`,
            name: 'ZeoStream',
            url: `${origin}/`,
            logo: {
              '@type': 'ImageObject',
              url: `${origin}/pwa-512x512.png`,
            },
          },
        ],
      }),
      heading: defaultTitle,
      bodyParagraphs: [defaultDescription],
    },
    origin,
    900
  );
}
