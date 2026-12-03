import {
  CatalogItem,
  DramaChapter,
  DramaCollectionConfig,
  DramaVideoPayload,
} from '../types/anime';

export const DEFAULT_DRAMA_COLLECTION = 'trending';

export const DRAMA_COLLECTIONS: DramaCollectionConfig[] = [
  { id: 'trending', label: 'Trending Now' },
  { id: 'foryou', label: 'For You', paginated: true },
  { id: 'top-ranked', label: 'Top Ranked' },
  { id: 'recommended', label: 'Recommended' },
  { id: 'new-releases', label: 'New Releases', paginated: true },
  { id: 'romance', label: 'Romance', paginated: true },
];

export const DRAMA_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'id', label: 'Indonesian' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'es', label: 'Spanish' },
  { code: 'th', label: 'Thai' },
  { code: 'vi', label: 'Vietnamese' },
] as const;

const DRAMA_PLAYABLE_CACHE_PREFIX = 'as.drama.playable.anichin.v4.';
const DRAMA_UNPLAYABLE_CACHE_KEY = 'as.drama.unplayable.anichin.v3';
const UNPLAYABLE_TTL_MS = 15 * 60 * 1000;

export const DRAMA_UNPLAYABLE_EVENT = 'zeostream:drama-unplayable';

const VIDEO_PRELOAD_TTL_MS = 2 * 60 * 1000;
const preloadedDramaVideoMap = new Map<string, { payload: DramaVideoPayload; savedAt: number }>();

function makeVideoCacheKey(dramaId: string, ep: string, lang: string): string {
  return `${dramaId}:${ep}:${lang.toLowerCase()}`;
}

function getFreshPreloadedVideo(cacheKey: string): DramaVideoPayload | null {
  const entry = preloadedDramaVideoMap.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > VIDEO_PRELOAD_TTL_MS) {
    preloadedDramaVideoMap.delete(cacheKey);
    return null;
  }
  return entry.payload;
}

function setPreloadedVideo(cacheKey: string, payload: DramaVideoPayload): void {
  if (preloadedDramaVideoMap.size > 60) {
    const firstKey = preloadedDramaVideoMap.keys().next().value;
    if (firstKey) preloadedDramaVideoMap.delete(firstKey);
  }
  preloadedDramaVideoMap.set(cacheKey, { payload, savedAt: Date.now() });
}

function readUnplayableMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DRAMA_UNPLAYABLE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const clean: Record<string, number> = {};
    for (const [k, exp] of Object.entries(parsed)) {
      if (typeof exp === 'number' && exp > now) {
        clean[k] = exp;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function isDramaUnplayable(titleId?: string): boolean {
  if (!titleId) return false;
  const map = readUnplayableMap();
  return Boolean(map[titleId] && map[titleId] > Date.now());
}

export function getUnplayableDramaIds(): string[] {
  return Object.keys(readUnplayableMap());
}

export function markDramaUnplayable(titleId: string): void {
  if (!titleId) return;
  const map = readUnplayableMap();
  map[titleId] = Date.now() + UNPLAYABLE_TTL_MS;
  try {
    localStorage.setItem(DRAMA_UNPLAYABLE_CACHE_KEY, JSON.stringify(map));
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(DRAMA_PLAYABLE_CACHE_PREFIX)) {
        try {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw) as { items?: CatalogItem[]; [key: string]: unknown };
          if (Array.isArray(parsed.items)) {
            parsed.items = parsed.items.filter((it) => it.titleId !== titleId);
            localStorage.setItem(k, JSON.stringify(parsed));
          }
        } catch {
          // Ignore malformed cache entry
        }
      }
    }
  } catch {
    // Ignore storage quota errors
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DRAMA_UNPLAYABLE_EVENT, { detail: { titleId } }));
  }
}

export function filterPlayableDramas(items: CatalogItem[]): CatalogItem[] {
  return items.filter((item) => {
    if (!item || item.category !== 'AI Dramas') return Boolean(item);
    if (isDramaUnplayable(item.titleId)) return false;
    if (item.verifiedPlayable === false) return false;
    if (!item.poster) return false;
    const ref = extractDramaRef(item);
    return Boolean(ref?.dramaId);
  });
}

export function stablePositiveHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2000000000 + 1;
}

export function makeDramaTitleId(dramaId: string): string {
  return String(dramaId || '').trim();
}

export function makeDramaEmbedBase(dramaId: string): string {
  return `https://api.anichin.bio/catalog/stream?id=${encodeURIComponent(dramaId)}`;
}

export function extractDramaRef(item: {
  titleId?: string;
  embedBase?: string;
  dramaId?: string;
}): { dramaId: string } | null {
  if (item.dramaId && item.dramaId.startsWith('zs_')) {
    return { dramaId: item.dramaId };
  }
  if (item.titleId && item.titleId.startsWith('zs_')) {
    return { dramaId: item.titleId };
  }
  if (item.embedBase) {
    try {
      const url = new URL(item.embedBase);
      const id = url.searchParams.get('id');
      if (id && id.startsWith('zs_')) {
        return { dramaId: id };
      }
    } catch {
      // Ignore invalid embedBase URL
    }
  }
  return null;
}

function normalizeDramaRecord(raw: any, lang = 'en'): CatalogItem | null {
  if (!raw) return null;
  const dramaId = String(raw.id || '').trim();
  const name = String(raw.title || raw.name || '').trim();
  if (!dramaId || !dramaId.startsWith('zs_') || !name) return null;

  const titleId = makeDramaTitleId(dramaId);
  if (isDramaUnplayable(titleId)) return null;

  const externalId = stablePositiveHash(`anichin:${dramaId}`);
  const poster = String(raw.cover || '').trim();
  const genresArr = Array.isArray(raw.genres)
    ? raw.genres.map(String).filter(Boolean)
    : Array.isArray(raw.categories)
      ? raw.categories.map(String).filter(Boolean)
      : Array.isArray(raw.tags)
        ? raw.tags.map(String).filter(Boolean)
        : [];
  const chaptersCount = Number(
    raw.totalEpisodes ?? (Array.isArray(raw.episodes) ? raw.episodes.length : raw.chapters) ?? 0
  );
  const rawEpisodeList = Array.isArray(raw.episodes)
    ? raw.episodes
    : Array.isArray(raw.chapters)
      ? raw.chapters
      : null;

  const chapters: DramaChapter[] | undefined = rawEpisodeList
    ? rawEpisodeList.map((c: any, i: number) => {
        const epNum = Number(c.number ?? c.index ?? i + 1);
        return {
          id: String(epNum),
          index: Number.isFinite(epNum) && epNum > 0 ? epNum : i + 1,
          title: String(c.title || `Episode ${epNum}`),
          locked: Boolean(c.locked),
        };
      })
    : undefined;

  const firstVideo =
    raw.firstVideo && Array.isArray(raw.firstVideo.streams) && raw.firstVideo.streams.length > 0
      ? (raw.firstVideo as DramaVideoPayload)
      : undefined;

  if (firstVideo) {
    setPreloadedVideo(makeVideoCacheKey(dramaId, '1', lang), firstVideo);
  }

  return {
    titleId,
    category: 'AI Dramas',
    externalId,
    dramaPlatform: 'anichin',
    dramaId,
    dramaChapters: chapters,
    firstVideo,
    viewsLabel: String(raw.views || '').trim() || undefined,
    verifiedPlayable: raw.verifiedPlayable === false ? false : true,
    name: name.slice(0, 250),
    poster,
    backdrop: poster,
    year: String(raw.year || '2026'),
    synopsis: String(raw.description || raw.synopsis || 'Short AI & vertical drama series.').slice(0, 4000),
    genres: genresArr.join(', '),
    embedBase: makeDramaEmbedBase(dramaId),
    rating: raw.views && String(raw.views) !== '0' ? `${raw.views} views` : undefined,
    releaseStatus: 'released',
    subtype: raw.isCompleted ? 'Completed' : String(raw.status || 'Series').trim(),
    label: chaptersCount > 0 ? `${chaptersCount} Ep` : 'AI Drama',
    seasons: 1,
    episodes: chapters?.length || (chaptersCount > 0 ? chaptersCount : undefined),
  };
}

async function fetchDramaApi<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const json = (await res.json().catch(() => null)) as (T & { message?: string; error?: string; code?: string }) | null;
  if (!res.ok || !json) {
    const err = new Error(json?.message || json?.error || `Anichin service returned HTTP ${res.status}`);
    (err as Error & { code?: string; status?: number }).code = json?.code;
    (err as Error & { code?: string; status?: number }).status = res.status;
    throw err;
  }
  return json;
}

export async function fetchDramaApiStatus(signal?: AbortSignal): Promise<{ configured: boolean }> {
  try {
    const res = await fetchDramaApi<{ configured?: boolean }>('/api/dramas/status', signal);
    return { configured: Boolean(res.configured) };
  } catch {
    return { configured: false };
  }
}

export async function fetchDramaCollections(signal?: AbortSignal): Promise<DramaCollectionConfig[]> {
  try {
    const res = await fetchDramaApi<{ collections?: DramaCollectionConfig[] }>('/api/dramas/collections', signal);
    if (Array.isArray(res.collections) && res.collections.length > 0) {
      return res.collections;
    }
  } catch {
    // Fall back to default static list
  }
  return DRAMA_COLLECTIONS;
}

export async function fetchPlayableDramas(options: {
  collection?: string;
  page?: number;
  limit?: number;
  lang?: string;
  exclude?: string[];
  signal?: AbortSignal;
} = {}): Promise<{ items: CatalogItem[]; nextPage: number; hasMore: boolean; partial: boolean }> {
  const collection = options.collection || DEFAULT_DRAMA_COLLECTION;
  const page = Math.max(1, options.page || 1);
  const limit = Math.min(36, Math.max(1, options.limit || 18));
  const lang = options.lang || 'en';
  const excludeSet = new Set([
    ...(options.exclude || []),
    ...getUnplayableDramaIds(),
  ]);

  const cacheKey = `${DRAMA_PLAYABLE_CACHE_PREFIX}${collection}.${lang}.${page}`;
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        savedAt: number;
        items: CatalogItem[];
        nextPage: number;
        hasMore: boolean;
      };
      if (
        Array.isArray(parsed.items) &&
        parsed.items.length > 0 &&
        Date.now() - parsed.savedAt < 10 * 60 * 1000
      ) {
        const filtered = filterPlayableDramas(parsed.items).filter(
          (it) => !excludeSet.has(it.titleId)
        );
        if (filtered.length > 0) {
          for (const it of filtered) {
            if (it.firstVideo && it.dramaId) {
              setPreloadedVideo(
                makeVideoCacheKey(it.dramaId, '1', lang),
                it.firstVideo
              );
            }
          }
          return {
            items: filtered,
            nextPage: parsed.nextPage || page + 1,
            hasMore: Boolean(parsed.hasMore),
            partial: false,
          };
        }
      }
    }
  } catch {
    // Ignore cache read error
  }

  const params = new URLSearchParams({
    collection,
    page: String(page),
    limit: String(limit),
    lang,
  });
  if (excludeSet.size > 0) {
    params.set('exclude', [...excludeSet].slice(0, 120).join(','));
  }

  const res = await fetchDramaApi<{
    data?: any[];
    nextPage?: number;
    hasMore?: boolean;
    partial?: boolean;
  }>(`/api/dramas/playable?${params.toString()}`, options.signal);

  const items = filterPlayableDramas(
    (res.data || [])
      .map((entry) => normalizeDramaRecord(entry, lang))
      .filter((x): x is CatalogItem => Boolean(x))
  );

  const nextPage = Number(res.nextPage) || page + 1;
  const hasMore = Boolean(res.hasMore);

  if (items.length > 0) {
    try {
      const compactItems = items.map(({ firstVideo: _fv, ...rest }) => rest);
      localStorage.setItem(
        cacheKey,
        JSON.stringify({ savedAt: Date.now(), items: compactItems, nextPage, hasMore })
      );
    } catch {
      // Ignore storage quota
    }
  }

  return {
    items,
    nextPage,
    hasMore,
    partial: Boolean(res.partial),
  };
}

export async function verifyDramaPlayable(
  item: CatalogItem,
  lang = 'en',
  signal?: AbortSignal
): Promise<CatalogItem | null> {
  if (!item || item.category !== 'AI Dramas') return item;
  if (isDramaUnplayable(item.titleId)) return null;
  const ref = extractDramaRef(item);
  if (!ref) return null;

  if (item.verifiedPlayable && item.firstVideo && item.firstVideo.streams?.length > 0) {
    return item;
  }

  try {
    let enriched = item;
    if (!enriched.dramaChapters || enriched.dramaChapters.length === 0) {
      const detail = await fetchDramaDetail(ref.dramaId, lang, signal);
      if (detail) {
        enriched = {
          ...enriched,
          ...detail,
          titleId: enriched.titleId || detail.titleId,
          externalId: enriched.externalId || detail.externalId,
          poster: detail.poster || enriched.poster,
          backdrop: detail.backdrop || enriched.backdrop,
        };
      }
    }

    const firstUnlocked = enriched.dramaChapters?.find((c) => !c.locked) || enriched.dramaChapters?.[0];
    const firstEp = String(firstUnlocked?.index || 1);
    const video = await fetchDramaVideo(ref.dramaId, firstEp, lang, signal);
    if (video?.locked) {
      markDramaUnplayable(enriched.titleId);
      return null;
    }
    if (!video?.streams || video.streams.length === 0) {
      return enriched;
    }

    return {
      ...enriched,
      verifiedPlayable: true,
      firstVideo: video,
    };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    const status = (err as { status?: number })?.status;
    if (status === 404 || status === 410) {
      markDramaUnplayable(item.titleId);
      return null;
    }
    return item;
  }
}

export async function fetchDramasHome(
  collection = DEFAULT_DRAMA_COLLECTION,
  lang = 'en',
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const res = await fetchPlayableDramas({
    collection,
    page: 1,
    limit: 24,
    lang,
    signal,
  });
  return res.items;
}

export async function searchDramas(
  query: string,
  lang = 'en',
  signal?: AbortSignal
): Promise<CatalogItem[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const params = new URLSearchParams({
    query: clean,
    lang,
  });
  const res = await fetchDramaApi<{ data?: any[]; items?: any[] }>(`/api/dramas/search?${params.toString()}`, signal);
  const rawList = Array.isArray(res.data) ? res.data : Array.isArray(res.items) ? res.items : [];
  return filterPlayableDramas(
    rawList
      .map((entry) => normalizeDramaRecord(entry, lang))
      .filter((x): x is CatalogItem => Boolean(x))
  ).slice(0, 30);
}

export async function fetchDramaDetail(
  dramaId: string,
  lang = 'en',
  signal?: AbortSignal
): Promise<CatalogItem | null> {
  const params = new URLSearchParams({
    id: dramaId,
    lang,
  });
  const res = await fetchDramaApi<{ data?: any }>(`/api/dramas/detail?${params.toString()}`, signal);
  return normalizeDramaRecord(res.data, lang);
}

export async function fetchDramaVideo(
  dramaId: string,
  ep: string,
  lang = 'en',
  signal?: AbortSignal,
  forceRefresh = false
): Promise<DramaVideoPayload> {
  const cacheKey = makeVideoCacheKey(dramaId, ep, lang);
  if (!forceRefresh) {
    const cached = getFreshPreloadedVideo(cacheKey);
    if (cached && cached.streams && cached.streams.length > 0) {
      return cached;
    }
  } else {
    preloadedDramaVideoMap.delete(cacheKey);
  }

  const params = new URLSearchParams({
    id: dramaId,
    ep,
    lang,
  });
  if (forceRefresh) {
    params.set('refresh', '1');
  }
  const res = await fetchDramaApi<{ data: DramaVideoPayload }>(
    `/api/dramas/video?${params.toString()}`,
    signal
  );
  if (res.data?.streams?.length > 0) {
    setPreloadedVideo(cacheKey, res.data);
  } else {
    preloadedDramaVideoMap.delete(cacheKey);
  }
  return res.data;
}

export function prefetchDramaVideo(dramaId: string, ep: string, lang = 'en'): void {
  const cacheKey = makeVideoCacheKey(dramaId, ep, lang);
  if (getFreshPreloadedVideo(cacheKey)) return;
  void fetchDramaVideo(dramaId, ep, lang).catch(() => {
    // Best-effort background prefetch
  });
}

export const DRAMA_THEME_OPTIONS = [
  'All Themes',
  'Romance & Marriage',
  'Billionaire & CEO',
  'Revenge & Secrets',
  'Family & Youth',
  'Fantasy & Action',
] as const;

export const DRAMA_SCRIPT_OPTIONS = ['All Titles', 'English Titles', 'Thai Titles'] as const;

export const DRAMA_LENGTH_OPTIONS = [
  'Any Length',
  'Short (< 40 Ep)',
  'Standard (40–70 Ep)',
  'Long (70+ Ep)',
] as const;

export type DramaSortOption = 'Featured' | 'Most Viewed' | 'Most Episodes' | 'A–Z';

const DRAMA_THEME_PATTERNS: Record<string, RegExp> = {
  'Romance & Marriage':
    /romance|love|heart|wife|husband|marry|marriage|bride|wedding|kiss|desire|affair|crush|darling|sweetheart|รัก|วิวาห์|แต่งงาน|ภรรยา|สามี|หัวใจ|เสน่ห์/i,
  'Billionaire & CEO':
    /billionaire|millionaire|ceo|boss|rich|heir|tycoon|prince|king|queen|empire|lord|president|duke|เศรษฐี|หมื่นล้าน|พันล้าน|บอส|ท่านประธาน|จักรพรรดิ/i,
  'Revenge & Secrets':
    /revenge|betray|vengeance|secret|lie|lies|broken|cheat|divorce|mask|shadow|trial|ล้างแค้น|แค้น|หลอก|ลวง|ทรยศ|หย่า|ความลับ/i,
  'Family & Youth':
    /mother|mom|dad|father|son|daughter|child|kid|family|stepbrother|sister|twins|baby|school|แม่|พ่อ|ลูก|แฝด|ครอบครัว|พี่ชาย|น้องสาว/i,
  'Fantasy & Action':
    /alpha|werewolf|vampire|magic|system|dark|reborn|doctor|genius|hacker|blade|dragon|immortal|เทพ|ระบบ|ทะลุ|แฮ็กเกอร์|มังกร|แพทย์|หมอ/i,
};

export function parseDramaViews(raw?: string): number {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/views?/g, '')
    .replace(/,/g, '')
    .trim();
  if (!s || s === '0') return 0;
  const match = s.match(/^(\d+(?:\.\d+)?)\s*([kmbt])?$/);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return 0;
  const mult =
    match[2] === 'k'
      ? 1e3
      : match[2] === 'm'
        ? 1e6
        : match[2] === 'b'
          ? 1e9
          : 1;
  return num * mult;
}

export function filterAndSortDramas(
  items: CatalogItem[],
  opts: {
    keyword?: string;
    theme?: string;
    script?: string;
    length?: string;
    sort?: DramaSortOption;
  }
): CatalogItem[] {
  const kw = String(opts.keyword || '').trim().toLowerCase();
  const theme = opts.theme && opts.theme !== 'All Themes' ? opts.theme : '';
  const themeRegex = theme ? DRAMA_THEME_PATTERNS[theme] : null;
  const script = opts.script && opts.script !== 'All Titles' ? opts.script : '';
  const length = opts.length && opts.length !== 'Any Length' ? opts.length : '';
  const sort = opts.sort || 'Featured';

  const filtered = items.filter((item) => {
    if (kw) {
      const hay = `${item.name} ${item.synopsis} ${item.genres}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    if (themeRegex) {
      const hay = `${item.name} ${item.genres} ${item.synopsis}`;
      if (!themeRegex.test(hay)) return false;
    }
    if (script === 'English Titles') {
      if (!/[a-zA-Z]/.test(item.name) || /[\u0E00-\u0E7F]/.test(item.name)) return false;
    } else if (script === 'Thai Titles') {
      if (!/[\u0E00-\u0E7F]/.test(item.name)) return false;
    }
    if (length) {
      const eps = Number(item.episodes || 0);
      if (length === 'Short (< 40 Ep)' && !(eps > 0 && eps < 40)) return false;
      if (length === 'Standard (40–70 Ep)' && !(eps >= 40 && eps <= 70)) return false;
      if (length === 'Long (70+ Ep)' && !(eps > 70)) return false;
    }
    return true;
  });

  if (sort === 'Most Viewed') {
    return [...filtered].sort((a, b) => {
      const diff = parseDramaViews(b.viewsLabel) - parseDramaViews(a.viewsLabel);
      if (diff !== 0) return diff;
      return (b.episodes || 0) - (a.episodes || 0);
    });
  }
  if (sort === 'Most Episodes') {
    return [...filtered].sort((a, b) => (b.episodes || 0) - (a.episodes || 0));
  }
  if (sort === 'A–Z') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }
  return filtered;
}
