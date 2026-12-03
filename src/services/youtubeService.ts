import type {
  YouTubeFormatOption,
  YouTubeFormatsResponse,
  YouTubeMediaItem,
  YouTubeResolveResponse,
  YouTubeSearchMode,
  YouTubeSearchResponse,
} from '../types/youtube';

const MUSIC_LIKED_KEY = 'zeo.music.liked.v1';
const MUSIC_HISTORY_KEY = 'zeo.music.history.v1';
const MUSIC_QUEUE_KEY = 'zeo.music.queue.v1';

export class MediaDownloadError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

function readJsonList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonList<T>(key: string, items: T[], max = 80): void {
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, max)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLikedMusic(): YouTubeMediaItem[] {
  return readJsonList<YouTubeMediaItem>(MUSIC_LIKED_KEY);
}

export function saveLikedMusic(items: YouTubeMediaItem[]): void {
  writeJsonList(MUSIC_LIKED_KEY, items, 150);
}

export function loadMusicHistory(): YouTubeMediaItem[] {
  return readJsonList<YouTubeMediaItem>(MUSIC_HISTORY_KEY);
}

export function saveMusicHistory(items: YouTubeMediaItem[]): void {
  writeJsonList(MUSIC_HISTORY_KEY, items, 80);
}

export function loadMusicQueue(): YouTubeMediaItem[] {
  return readJsonList<YouTubeMediaItem>(MUSIC_QUEUE_KEY);
}

export function saveMusicQueue(items: YouTubeMediaItem[]): void {
  writeJsonList(MUSIC_QUEUE_KEY, items, 120);
}

export async function searchYouTubeMedia(
  query: string,
  mode: YouTubeSearchMode,
  signal?: AbortSignal
): Promise<YouTubeSearchResponse> {
  const params = new URLSearchParams({ mode, q: query });
  const res = await fetch(`/api/youtube/search?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const json = (await res.json()) as YouTubeSearchResponse;
  if (!res.ok) {
    throw new Error(json?.message || `Search failed (HTTP ${res.status})`);
  }
  return json;
}

export async function fetchRelatedYouTubeMedia(
  item: Pick<YouTubeMediaItem, 'videoId' | 'title' | 'artistOrChannel'>,
  mode: YouTubeSearchMode,
  signal?: AbortSignal
): Promise<YouTubeMediaItem[]> {
  const params = new URLSearchParams({
    videoId: item.videoId,
    title: item.title,
    artist: item.artistOrChannel,
    mode,
  });
  const res = await fetch(`/api/youtube/related?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as YouTubeSearchResponse;
  return Array.isArray(json.items) ? json.items : [];
}

export async function resolveAudioStream(
  videoId: string,
  signal?: AbortSignal
): Promise<YouTubeResolveResponse> {
  const res = await fetch(
    `/api/youtube/resolve?videoId=${encodeURIComponent(videoId)}&kind=audio`,
    {
      signal,
      headers: { Accept: 'application/json' },
    }
  );
  if (!res.ok) {
    return { ok: false, videoId, directStreamAvailable: false, fallbackReason: 'EMBED_ONLY' };
  }
  return (await res.json()) as YouTubeResolveResponse;
}

export async function fetchDownloadFormats(
  videoId: string,
  signal?: AbortSignal
): Promise<YouTubeFormatsResponse> {
  const res = await fetch(`/api/youtube/formats?videoId=${encodeURIComponent(videoId)}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const json = (await res.json()) as YouTubeFormatsResponse;
  if (!res.ok) {
    throw new Error(json?.message || `Could not inspect formats (HTTP ${res.status})`);
  }
  return json;
}

export async function downloadYouTubeMedia(
  item: YouTubeMediaItem,
  option: YouTubeFormatOption
): Promise<void> {
  const params = new URLSearchParams({
    videoId: item.videoId,
    mode: option.kind,
    ext: option.ext,
    quality: option.quality,
  });
  const url = `/api/youtube/download?${params.toString()}`;
  const res = await fetch(url);
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok || contentType.includes('application/json')) {
    const errBody = (await res.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };
    throw new MediaDownloadError(
      errBody?.message || `Download failed (HTTP ${res.status}).`,
      errBody?.code
    );
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new MediaDownloadError('Downloaded media stream was empty.', 'EMPTY_STREAM');
  }

  const safeTitle = String(item.title || `ZeoStream_${item.videoId}`)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const suffix = option.kind === 'video' ? `_${option.quality}p` : '';
  const filename = `${safeTitle}${suffix}.${option.ext}`;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  }
}
