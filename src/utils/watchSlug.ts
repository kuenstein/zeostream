import type { CatalogCategory } from '../types/anime';

const SLUG_CACHE_KEY = 'as.watchSlugs.v1';
const MAX_SLUG_ENTRIES = 600;

export interface StoredSlugEntry {
  slug: string;
  titleId: string;
  name?: string;
  year?: string;
  category?: string;
  savedAt: number;
}

export interface SlugRefInput {
  titleId: string;
  name?: string;
  year?: string;
  category?: CatalogCategory | string;
}

const slugToEntry = new Map<string, StoredSlugEntry>();
const titleIdToSlug = new Map<string, string>();
let cacheHydrated = false;

function hydrateCache(): void {
  if (cacheHydrated) return;
  cacheHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(SLUG_CACHE_KEY);
    if (!raw) return;
    const list = JSON.parse(raw) as StoredSlugEntry[];
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (!entry || typeof entry.slug !== 'string' || typeof entry.titleId !== 'string') continue;
      const slug = entry.slug.trim().toLowerCase();
      const titleId = entry.titleId.trim();
      if (!slug || !titleId) continue;
      slugToEntry.set(slug, { ...entry, slug, titleId });
      titleIdToSlug.set(titleId, slug);
    }
  } catch {
    // Ignore storage read failure
  }
}

function flushCache(): void {
  if (typeof window === 'undefined') return;
  try {
    if (slugToEntry.size > MAX_SLUG_ENTRIES) {
      const sorted = [...slugToEntry.values()].sort((a, b) => a.savedAt - b.savedAt);
      const excess = sorted.length - MAX_SLUG_ENTRIES;
      for (let i = 0; i < excess; i++) {
        const drop = sorted[i];
        slugToEntry.delete(drop.slug);
        if (titleIdToSlug.get(drop.titleId) === drop.slug) {
          titleIdToSlug.delete(drop.titleId);
        }
      }
    }
    window.localStorage.setItem(SLUG_CACHE_KEY, JSON.stringify([...slugToEntry.values()]));
  } catch {
    // Ignore quota failure
  }
}

export function isRawTitleId(value: string): boolean {
  const clean = String(value || '').trim();
  if (!clean) return false;
  return /^(?:movie|series|anime)_\d+$/i.test(clean) || /^zs_[a-zA-Z0-9_-]+$/i.test(clean);
}

export function isValidSlugFormat(slug: string): boolean {
  return /^[a-z0-9-]{1,160}$/.test(String(slug || '').trim());
}

function shortHash(raw: string): string {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 6);
}

export function slugifyTitleName(name: string, fallback = 'title'): string {
  const raw = String(name || '').trim();
  const normalized = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\u2018\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  let clean = normalized;
  if (!clean) {
    clean = raw ? `${fallback}-${shortHash(raw)}` : fallback;
  }
  if (clean.length > 110) {
    clean = clean.slice(0, 110).replace(/-+$/g, '') || clean.slice(0, 110);
  }
  return clean;
}

function categorySlugSuffix(category?: CatalogCategory | string): string {
  const c = String(category || '').toLowerCase();
  if (c === 'movies') return 'movie';
  if (c === 'tv series') return 'series';
  if (c === 'anime') return 'anime';
  if (c === 'ai dramas') return 'drama';
  return '';
}

export function getCandidateSlugs(ref: SlugRefInput): string[] {
  const base = slugifyTitleName(ref.name || '');
  const list: string[] = [base];
  const yearMatch = String(ref.year || '').match(/(?:19|20)\d{2}/)?.[0];
  if (yearMatch && !base.endsWith(`-${yearMatch}`) && base !== yearMatch) {
    list.push(`${base}-${yearMatch}`.slice(0, 150));
  }
  const catSuffix = categorySlugSuffix(ref.category);
  if (catSuffix && !base.endsWith(`-${catSuffix}`)) {
    list.push(`${base}-${catSuffix}`.slice(0, 150));
  }
  return [...new Set(list)];
}

export function registerTitleSlug(ref: SlugRefInput): string {
  hydrateCache();
  const titleId = String(ref.titleId || '').trim();
  if (!titleId) return '';

  const name = String(ref.name || '').trim();
  const existingForId = titleIdToSlug.get(titleId);
  const base = name ? slugifyTitleName(name) : '';

  if (existingForId && (!base || existingForId === base || existingForId.startsWith(`${base}-`))) {
    const prev = slugToEntry.get(existingForId);
    if (prev && prev.titleId === titleId) {
      return existingForId;
    }
  }

  if (!name) {
    return existingForId || titleId;
  }

  const candidates = getCandidateSlugs(ref);
  let chosen = '';
  for (const cand of candidates) {
    const taken = slugToEntry.get(cand);
    if (!taken || taken.titleId === titleId) {
      chosen = cand;
      break;
    }
  }
  if (!chosen) {
    let idx = 2;
    while (idx <= 50) {
      const attempt = `${base}-${idx}`.slice(0, 150);
      const taken = slugToEntry.get(attempt);
      if (!taken || taken.titleId === titleId) {
        chosen = attempt;
        break;
      }
      idx++;
    }
    if (!chosen) {
      chosen = `${base}-${shortHash(titleId)}`.slice(0, 150);
    }
  }

  const entry: StoredSlugEntry = {
    slug: chosen,
    titleId,
    ...(name ? { name } : {}),
    ...(ref.year ? { year: String(ref.year).slice(0, 16) } : {}),
    ...(ref.category ? { category: String(ref.category) } : {}),
    savedAt: Date.now(),
  };
  slugToEntry.set(chosen, entry);
  titleIdToSlug.set(titleId, chosen);
  flushCache();
  return chosen;
}

export function setResolvedSlugMapping(slug: string, ref: SlugRefInput): void {
  hydrateCache();
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const titleId = String(ref.titleId || '').trim();
  if (!cleanSlug || !titleId || isRawTitleId(cleanSlug)) return;
  slugToEntry.set(cleanSlug, {
    slug: cleanSlug,
    titleId,
    ...(ref.name ? { name: ref.name } : {}),
    ...(ref.year ? { year: String(ref.year).slice(0, 16) } : {}),
    ...(ref.category ? { category: String(ref.category) } : {}),
    savedAt: Date.now(),
  });
  titleIdToSlug.set(titleId, cleanSlug);
  flushCache();
}

export function resolveLocalSlug(rawSlug: string): StoredSlugEntry | null {
  hydrateCache();
  const clean = String(rawSlug || '').trim().toLowerCase();
  if (!clean) return null;
  return slugToEntry.get(clean) || null;
}

export function getCachedSlugForTitleId(titleId: string): string {
  hydrateCache();
  return titleIdToSlug.get(String(titleId || '').trim()) || '';
}

export function buildWatchPath(
  ref: SlugRefInput,
  query?: { season?: number; episode?: number }
): string {
  const titleId = String(ref.titleId || '').trim();
  if (!titleId) return '/';

  const slug = ref.name?.trim()
    ? registerTitleSlug(ref)
    : getCachedSlugForTitleId(titleId) || titleId;

  const params = new URLSearchParams();
  if (query?.season && Number.isSafeInteger(query.season) && query.season > 0) {
    params.set('season', String(query.season));
  }
  if (query?.episode && Number.isSafeInteger(query.episode) && query.episode > 0) {
    params.set('episode', String(query.episode));
  }
  const qs = params.toString();
  return `/watch/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`;
}

export function extractSlugSearchHints(rawSlug: string): {
  targetSlug: string;
  baseSlug: string;
  words: string;
  baseWords: string;
  yearHint: string;
  categoryHint: CatalogCategory | '';
} {
  const clean = String(rawSlug || '').trim().toLowerCase();
  let trimmed = clean;
  let categoryHint: CatalogCategory | '' = '';
  let yearHint = '';

  const catMatch = trimmed.match(/^(.+)-(movie|series|anime|drama)$/);
  if (catMatch) {
    trimmed = catMatch[1];
    categoryHint =
      catMatch[2] === 'movie'
        ? 'Movies'
        : catMatch[2] === 'series'
          ? 'TV Series'
          : catMatch[2] === 'anime'
            ? 'Anime'
            : 'AI Dramas';
  }

  const yearMatch = trimmed.match(/^(.+)-((?:19|20)\d{2})$/);
  if (yearMatch && yearMatch[1].length >= 2) {
    yearHint = yearMatch[2];
    trimmed = yearMatch[1];
  }

  return {
    targetSlug: clean,
    baseSlug: trimmed,
    words: clean.replace(/-/g, ' ').trim(),
    baseWords: trimmed.replace(/-/g, ' ').trim(),
    yearHint,
    categoryHint,
  };
}
