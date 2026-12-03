export type YouTubeSearchMode = 'music' | 'video';

export type MusicRepeatMode = 'off' | 'all' | 'one';

export interface YouTubeMediaItem {
  videoId: string;
  title: string;
  artistOrChannel: string;
  album?: string;
  thumbnail: string;
  duration?: string;
  durationSec?: number;
  viewsLabel?: string;
  publishedLabel?: string;
  source: YouTubeSearchMode;
  categoryTag?: string;
}

export interface YouTubeSearchResponse {
  ok: boolean;
  mode: YouTubeSearchMode;
  query: string;
  items: YouTubeMediaItem[];
  message?: string;
  cached?: boolean;
}

export interface YouTubeFormatOption {
  id: string;
  kind: 'audio' | 'video';
  ext: 'mp3' | 'm4a' | 'mp4';
  label: string;
  quality: string;
  sizeLabel?: string;
}

export interface YouTubeFormatsResponse {
  ok: boolean;
  videoId: string;
  title: string;
  artistOrChannel: string;
  thumbnail: string;
  durationSec?: number;
  downloadAvailable: boolean;
  botCheckRequired?: boolean;
  message?: string;
  formats: YouTubeFormatOption[];
}

export interface YouTubeResolveResponse {
  ok: boolean;
  videoId: string;
  directStreamAvailable: boolean;
  audioProxyUrl?: string;
  fallbackReason?: string;
  title?: string;
  artistOrChannel?: string;
  thumbnail?: string;
  durationSec?: number;
}

export type MusicGenrePresetId =
  | 'trending'
  | 'pop'
  | 'opm'
  | 'kpop'
  | 'hiphop'
  | 'rnb'
  | 'lofi'
  | 'anime-ost'
  | 'rock'
  | 'acoustic';

export interface MusicGenrePreset {
  id: MusicGenrePresetId;
  label: string;
  query: string;
}

export const MUSIC_GENRE_PRESETS: readonly MusicGenrePreset[] = [
  { id: 'trending', label: 'Trending Hits', query: 'top hits songs 2026 official audio' },
  { id: 'pop', label: 'Pop Charts', query: 'popular pop songs official audio' },
  { id: 'opm', label: 'OPM Hits', query: 'OPM Tagalog hit songs official audio' },
  { id: 'kpop', label: 'K-Pop', query: 'K-pop top hits official audio' },
  { id: 'hiphop', label: 'Hip-Hop', query: 'hip hop rap top songs official audio' },
  { id: 'rnb', label: 'R&B & Soul', query: 'R&B soul hits official audio' },
  { id: 'lofi', label: 'Lo-Fi & Chill', query: 'lofi chill beats music' },
  { id: 'anime-ost', label: 'Anime OST', query: 'anime opening ending soundtrack official' },
  { id: 'rock', label: 'Rock & Indie', query: 'indie rock alternative hits' },
  { id: 'acoustic', label: 'Acoustic', query: 'acoustic chill cover songs' },
];
