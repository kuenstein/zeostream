export type KaraokeGenreId =
  | 'trending'
  | 'opm'
  | 'english-pop'
  | 'rock'
  | 'kpop'
  | 'jpop-anime'
  | 'love-songs'
  | 'rnb-soul'
  | 'hiphop'
  | 'country'
  | 'jazz-blues'
  | 'duets'
  | 'classics-80s-90s'
  | 'acoustic-ballads';

export interface KaraokeGenre {
  id: KaraokeGenreId;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
  defaultQuery: string;
  relevanceLanguage?: string;
  accentTint: string;
}

export interface KaraokeTrack {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
  publishedAt?: string;
  duration?: string;
  durationSec?: number;
  genreId?: KaraokeGenreId;
  savedAtMs?: number;
  playedAtMs?: number;
}

export interface KaraokeSearchResponse {
  ok: boolean;
  configured: boolean;
  code?: 'MISSING_API_KEY' | 'QUOTA_EXCEEDED' | 'RATE_LIMITED' | 'INVALID_QUERY' | 'UPSTREAM_ERROR';
  message?: string;
  items: KaraokeTrack[];
  nextPageToken: string | null;
  totalResults?: number;
  cached?: boolean;
  retryAfterSeconds?: number;
}

export type KaraokeFilterTag =
  | 'all'
  | 'filipino'
  | 'english'
  | 'korean'
  | 'japanese'
  | 'female'
  | 'male'
  | 'duet'
  | 'acoustic';

export interface KaraokeFilterOption {
  id: KaraokeFilterTag;
  label: string;
  querySuffix: string;
  language?: string;
}

export interface KaraokeLibraryState {
  favorites: KaraokeTrack[];
  history: KaraokeTrack[];
  queue: KaraokeTrack[];
  currentTrack: KaraokeTrack | null;
  favoriteGenres: KaraokeGenreId[];
  recentSearches: string[];
}

export const KARAOKE_GENRES: KaraokeGenre[] = [
  {
    id: 'opm',
    label: 'OPM / Filipino Karaoke',
    shortLabel: 'OPM / Filipino',
    icon: '🇵🇭',
    description: 'Classic & modern Pinoy videoke hits with on-screen lyrics',
    defaultQuery: 'OPM Tagalog karaoke with lyrics',
    relevanceLanguage: 'tl',
    accentTint: 'from-rose-500/20 to-amber-500/10',
  },
  {
    id: 'english-pop',
    label: 'English Pop',
    shortLabel: 'English Pop',
    icon: '🎤',
    description: 'Chart-topping pop anthems with instrumental backing tracks',
    defaultQuery: 'pop songs karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-violet-500/20 to-fuchsia-500/10',
  },
  {
    id: 'rock',
    label: 'Rock',
    shortLabel: 'Rock',
    icon: '🎸',
    description: 'Alternative, arena, and classic rock karaoke sing-alongs',
    defaultQuery: 'rock karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-red-500/20 to-orange-500/10',
  },
  {
    id: 'kpop',
    label: 'K-pop',
    shortLabel: 'K-pop',
    icon: '💜',
    description: 'Korean pop hits with romanized and Hangul on-screen lyrics',
    defaultQuery: 'K-pop karaoke romanized lyrics instrumental',
    relevanceLanguage: 'ko',
    accentTint: 'from-purple-500/25 to-pink-500/10',
  },
  {
    id: 'jpop-anime',
    label: 'J-pop / Anime',
    shortLabel: 'J-pop / Anime',
    icon: '🌸',
    description: 'Anime openings, endings, and J-pop karaoke tracks',
    defaultQuery: 'anime opening J-pop karaoke romaji lyrics',
    relevanceLanguage: 'ja',
    accentTint: 'from-pink-500/20 to-rose-400/10',
  },
  {
    id: 'love-songs',
    label: 'Love Songs',
    shortLabel: 'Love Songs',
    icon: '❤️',
    description: 'Romantic timeless ballads and slow karaoke favorites',
    defaultQuery: 'love songs karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-rose-600/20 to-pink-500/10',
  },
  {
    id: 'rnb-soul',
    label: 'R&B / Soul',
    shortLabel: 'R&B / Soul',
    icon: '🎶',
    description: 'Smooth R&B grooves and soulful vocal karaoke tracks',
    defaultQuery: 'R&B soul karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-indigo-500/20 to-violet-500/10',
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop',
    shortLabel: 'Hip-Hop',
    icon: '🎧',
    description: 'Rap and hip-hop instrumental beats with lyrics on screen',
    defaultQuery: 'hip hop rap karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-amber-500/20 to-orange-500/10',
  },
  {
    id: 'country',
    label: 'Country',
    shortLabel: 'Country',
    icon: '🤠',
    description: 'Modern and classic country sing-along karaoke',
    defaultQuery: 'country songs karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-yellow-500/20 to-amber-500/10',
  },
  {
    id: 'jazz-blues',
    label: 'Jazz / Blues',
    shortLabel: 'Jazz / Blues',
    icon: '🎹',
    description: 'Lounge jazz standards and blues backing tracks',
    defaultQuery: 'jazz blues standards karaoke with lyrics instrumental',
    relevanceLanguage: 'en',
    accentTint: 'from-sky-500/20 to-indigo-500/10',
  },
  {
    id: 'duets',
    label: 'Duets',
    shortLabel: 'Duets',
    icon: '💑',
    description: 'Two-voice karaoke duets with color-coded lyrics',
    defaultQuery: 'duet karaoke with lyrics male female',
    relevanceLanguage: 'en',
    accentTint: 'from-fuchsia-500/20 to-rose-500/10',
  },
  {
    id: 'classics-80s-90s',
    label: '80s / 90s Classics',
    shortLabel: '80s / 90s',
    icon: '📼',
    description: 'Nostalgic 80s and 90s power ballads and party hits',
    defaultQuery: '80s 90s classic hits karaoke with lyrics',
    relevanceLanguage: 'en',
    accentTint: 'from-cyan-500/20 to-purple-500/10',
  },
  {
    id: 'acoustic-ballads',
    label: 'Acoustic / Ballads',
    shortLabel: 'Acoustic',
    icon: '🌙',
    description: 'Stripped-back guitar and piano acoustic karaoke versions',
    defaultQuery: 'acoustic karaoke guitar piano with lyrics',
    relevanceLanguage: 'en',
    accentTint: 'from-emerald-500/20 to-teal-500/10',
  },
  {
    id: 'trending',
    label: 'Trending Karaoke',
    shortLabel: 'Trending',
    icon: '🔥',
    description: 'Most popular karaoke songs people are singing right now',
    defaultQuery: 'popular trending songs karaoke with lyrics 2025 2026',
    relevanceLanguage: 'en',
    accentTint: 'from-orange-500/25 to-rose-500/10',
  },
];

export const KARAOKE_FILTER_OPTIONS: KaraokeFilterOption[] = [
  { id: 'all', label: 'All styles', querySuffix: '' },
  { id: 'filipino', label: 'OPM / Filipino', querySuffix: 'OPM Tagalog', language: 'tl' },
  { id: 'english', label: 'English', querySuffix: 'English', language: 'en' },
  { id: 'korean', label: 'Korean', querySuffix: 'Korean romanized', language: 'ko' },
  { id: 'japanese', label: 'Japanese', querySuffix: 'Japanese romaji', language: 'ja' },
  { id: 'female', label: 'Female Key', querySuffix: 'female key' },
  { id: 'male', label: 'Male Key', querySuffix: 'male key' },
  { id: 'duet', label: 'Duet', querySuffix: 'duet' },
  { id: 'acoustic', label: 'Acoustic', querySuffix: 'acoustic' },
];

export const KARAOKE_SEARCH_SUGGESTIONS: string[] = [
  'A Thousand Years karaoke',
  'OPM karaoke female',
  'Taylor Swift karaoke instrumental',
  'K-pop karaoke lyrics',
  'Disney karaoke duet',
  'My Way karaoke',
  'Bruno Mars karaoke',
  'Anime opening karaoke romaji',
];

export function getKaraokeGenreById(id: string | null | undefined): KaraokeGenre | undefined {
  if (!id) return undefined;
  return KARAOKE_GENRES.find((g) => g.id === id);
}
