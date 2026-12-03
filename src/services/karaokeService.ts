import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  KARAOKE_GENRES,
  type KaraokeGenreId,
  type KaraokeLibraryState,
  type KaraokeSearchResponse,
  type KaraokeTrack,
} from '../types/karaoke';

const LOCAL_STORAGE_KEY_PREFIX = 'zeostream_karaoke_v1';
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_FAVORITES = 80;
const MAX_HISTORY = 40;
const MAX_QUEUE = 60;
const MAX_RECENT_SEARCHES = 12;

const ALLOWED_GENRE_IDS = new Set<string>(KARAOKE_GENRES.map((g) => g.id));

interface ClientCacheEntry {
  expiresAt: number;
  data: KaraokeSearchResponse;
}

const clientSearchCache = new Map<string, ClientCacheEntry>();
const clientInFlight = new Map<string, Promise<KaraokeSearchResponse>>();

export const EMPTY_KARAOKE_STATE: KaraokeLibraryState = {
  favorites: [],
  history: [],
  queue: [],
  currentTrack: null,
  favoriteGenres: [],
  recentSearches: [],
};

function storageKeyForUser(uid: string | null | undefined): string {
  return uid ? `${LOCAL_STORAGE_KEY_PREFIX}:${uid}` : `${LOCAL_STORAGE_KEY_PREFIX}:guest`;
}

export function sanitizeKaraokeTrack(raw: unknown): KaraokeTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoId = typeof obj.videoId === 'string' ? obj.videoId.trim().slice(0, 24) : '';
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 180) : '';
  if (!title) return null;
  const channelTitle =
    typeof obj.channelTitle === 'string' && obj.channelTitle.trim()
      ? obj.channelTitle.trim().slice(0, 100)
      : 'YouTube';
  const thumbnail =
    typeof obj.thumbnail === 'string' && obj.thumbnail.startsWith('https://')
      ? obj.thumbnail.slice(0, 400)
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const duration =
    typeof obj.duration === 'string' && obj.duration.trim()
      ? obj.duration.trim().slice(0, 16)
      : undefined;
  const durationSec =
    typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec) && obj.durationSec > 0
      ? Math.floor(obj.durationSec)
      : undefined;
  const genreId =
    typeof obj.genreId === 'string' && ALLOWED_GENRE_IDS.has(obj.genreId)
      ? (obj.genreId as KaraokeGenreId)
      : undefined;

  return {
    videoId,
    title,
    channelTitle,
    thumbnail,
    duration,
    durationSec,
    genreId,
    savedAtMs: typeof obj.savedAtMs === 'number' ? obj.savedAtMs : undefined,
    playedAtMs: typeof obj.playedAtMs === 'number' ? obj.playedAtMs : undefined,
  };
}

function sanitizeTrackList(raw: unknown, max: number): KaraokeTrack[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: KaraokeTrack[] = [];
  for (const item of raw) {
    const clean = sanitizeKaraokeTrack(item);
    if (!clean || seen.has(clean.videoId)) continue;
    seen.add(clean.videoId);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

function sanitizeGenres(raw: unknown): KaraokeGenreId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<KaraokeGenreId>();
  const out: KaraokeGenreId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && ALLOWED_GENRE_IDS.has(item)) {
      const id = item as KaraokeGenreId;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out.slice(0, 14);
}

function sanitizeRecentSearches(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 100);
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_RECENT_SEARCHES) break;
  }
  return out;
}

export function loadLocalKaraokeState(uid?: string | null): KaraokeLibraryState {
  if (typeof window === 'undefined') return EMPTY_KARAOKE_STATE;
  try {
    const raw = window.localStorage.getItem(storageKeyForUser(uid));
    if (!raw) return EMPTY_KARAOKE_STATE;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      favorites: sanitizeTrackList(parsed.favorites, MAX_FAVORITES),
      history: sanitizeTrackList(parsed.history, MAX_HISTORY),
      queue: sanitizeTrackList(parsed.queue, MAX_QUEUE),
      currentTrack: sanitizeKaraokeTrack(parsed.currentTrack),
      favoriteGenres: sanitizeGenres(parsed.favoriteGenres),
      recentSearches: sanitizeRecentSearches(parsed.recentSearches),
    };
  } catch {
    return EMPTY_KARAOKE_STATE;
  }
}

export function saveLocalKaraokeState(state: KaraokeLibraryState, uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: KaraokeLibraryState = {
      favorites: state.favorites.slice(0, MAX_FAVORITES),
      history: state.history.slice(0, MAX_HISTORY),
      queue: state.queue.slice(0, MAX_QUEUE),
      currentTrack: state.currentTrack,
      favoriteGenres: state.favoriteGenres.slice(0, 14),
      recentSearches: state.recentSearches.slice(0, MAX_RECENT_SEARCHES),
    };
    window.localStorage.setItem(storageKeyForUser(uid), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

function toCompactCloudTrack(track: KaraokeTrack): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    videoId: track.videoId,
    title: track.title.slice(0, 180),
    channelTitle: track.channelTitle.slice(0, 100),
    thumbnail: track.thumbnail.slice(0, 400),
  };
  if (track.duration) obj.duration = track.duration.slice(0, 16);
  if (track.genreId) obj.genreId = track.genreId;
  if (track.savedAtMs) obj.savedAtMs = track.savedAtMs;
  if (track.playedAtMs) obj.playedAtMs = track.playedAtMs;
  return obj;
}

export async function loadCloudKaraokeLibrary(uid: string): Promise<Partial<KaraokeLibraryState> | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'karaokeLibrary', 'state'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      favorites: sanitizeTrackList(data.favorites, MAX_FAVORITES),
      history: sanitizeTrackList(data.history, MAX_HISTORY),
      favoriteGenres: sanitizeGenres(data.favoriteGenres),
      recentSearches: sanitizeRecentSearches(data.recentSearches),
    };
  } catch (err) {
    console.warn('Karaoke cloud library load note:', err);
    return null;
  }
}

export async function saveCloudKaraokeLibrary(
  uid: string,
  state: KaraokeLibraryState
): Promise<void> {
  if (!uid) return;
  try {
    await setDoc(doc(db, 'users', uid, 'karaokeLibrary', 'state'), {
      ownerId: uid,
      favorites: state.favorites.slice(0, MAX_FAVORITES).map(toCompactCloudTrack),
      history: state.history.slice(0, MAX_HISTORY).map(toCompactCloudTrack),
      favoriteGenres: state.favoriteGenres.slice(0, 14),
      recentSearches: state.recentSearches.slice(0, MAX_RECENT_SEARCHES),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Karaoke cloud library sync note:', err);
  }
}

export function mergeKaraokeStates(
  local: KaraokeLibraryState,
  cloud: Partial<KaraokeLibraryState>
): KaraokeLibraryState {
  const mergeTracks = (a: KaraokeTrack[], b: KaraokeTrack[] | undefined, max: number): KaraokeTrack[] => {
    const byId = new Map<string, KaraokeTrack>();
    for (const item of [...a, ...(b || [])]) {
      const existing = byId.get(item.videoId);
      if (!existing) {
        byId.set(item.videoId, item);
      } else {
        const aTime = existing.playedAtMs || existing.savedAtMs || 0;
        const bTime = item.playedAtMs || item.savedAtMs || 0;
        if (bTime > aTime) byId.set(item.videoId, item);
      }
    }
    return Array.from(byId.values())
      .sort((x, y) => (y.playedAtMs || y.savedAtMs || 0) - (x.playedAtMs || x.savedAtMs || 0))
      .slice(0, max);
  };

  return {
    favorites: mergeTracks(local.favorites, cloud.favorites, MAX_FAVORITES),
    history: mergeTracks(local.history, cloud.history, MAX_HISTORY),
    queue: local.queue,
    currentTrack: local.currentTrack,
    favoriteGenres: Array.from(new Set([...local.favoriteGenres, ...(cloud.favoriteGenres || [])])).slice(0, 14),
    recentSearches: Array.from(new Set([...local.recentSearches, ...(cloud.recentSearches || [])])).slice(
      0,
      MAX_RECENT_SEARCHES
    ),
  };
}

export async function fetchKaraokeApiStatus(): Promise<{
  configured: boolean;
  quotaLimited: boolean;
}> {
  try {
    const resp = await fetch('/api/karaoke/status', { headers: { Accept: 'application/json' } });
    if (!resp.ok) return { configured: false, quotaLimited: false };
    const json = (await resp.json()) as { configured?: boolean; quotaLimited?: boolean };
    return {
      configured: Boolean(json.configured),
      quotaLimited: Boolean(json.quotaLimited),
    };
  } catch {
    return { configured: false, quotaLimited: false };
  }
}

export async function searchKaraokeVideos(params: {
  query?: string;
  genre?: KaraokeGenreId;
  language?: string;
  pageToken?: string | null;
  maxResults?: number;
  signal?: AbortSignal;
}): Promise<KaraokeSearchResponse> {
  const qs = new URLSearchParams();
  if (params.query?.trim()) qs.set('q', params.query.trim());
  if (params.genre) qs.set('genre', params.genre);
  if (params.language) qs.set('language', params.language);
  if (params.pageToken) qs.set('pageToken', params.pageToken);
  if (params.maxResults) qs.set('maxResults', String(params.maxResults));

  const url = `/api/karaoke/search?${qs.toString()}`;
  const cached = clientSearchCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, cached: true };
  }

  let promise = clientInFlight.get(url);
  if (!promise) {
    promise = fetch(url, {
      headers: { Accept: 'application/json' },
      signal: params.signal,
    })
      .then(async (resp) => {
        const data = (await resp.json().catch(() => null)) as KaraokeSearchResponse | null;
        if (!data) {
          return {
            ok: false,
            configured: true,
            code: 'UPSTREAM_ERROR' as const,
            message: `Karaoke search request failed (${resp.status}).`,
            items: [],
            nextPageToken: null,
          };
        }
        if (data.ok) {
          clientSearchCache.set(url, {
            expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
            data,
          });
        }
        return data;
      })
      .finally(() => {
        clientInFlight.delete(url);
      });
    clientInFlight.set(url, promise);
  }

  return promise;
}

export async function fetchRecommendedKaraoke(params: {
  videoId: string;
  title: string;
  genre?: KaraokeGenreId;
  signal?: AbortSignal;
}): Promise<KaraokeSearchResponse> {
  const qs = new URLSearchParams();
  qs.set('videoId', params.videoId);
  qs.set('title', params.title.slice(0, 100));
  if (params.genre) qs.set('genre', params.genre);

  const url = `/api/karaoke/recommended?${qs.toString()}`;
  const cached = clientSearchCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, cached: true };
  }

  try {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: params.signal,
    });
    const data = (await resp.json().catch(() => null)) as KaraokeSearchResponse | null;
    if (!data) {
      return { ok: false, configured: true, items: [], nextPageToken: null };
    }
    if (data.ok) {
      clientSearchCache.set(url, {
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
        data,
      });
    }
    return data;
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    return {
      ok: false,
      configured: true,
      code: 'UPSTREAM_ERROR',
      message: 'Could not load recommended karaoke tracks.',
      items: [],
      nextPageToken: null,
    };
  }
}
