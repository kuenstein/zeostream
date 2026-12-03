export type AdultSortOrder =
  | 'top-weekly'
  | 'most-popular'
  | 'latest'
  | 'top-rated'
  | 'longest';

export interface AdultSortOption {
  value: AdultSortOrder;
  label: string;
}

export const ADULT_SORT_OPTIONS: ReadonlyArray<AdultSortOption> = [
  { value: 'top-weekly', label: 'Top Weekly' },
  { value: 'most-popular', label: 'Most Popular' },
  { value: 'latest', label: 'Latest' },
  { value: 'top-rated', label: 'Top Rated' },
  { value: 'longest', label: 'Longest' },
];

export type AdultMediaKind = 'clip' | 'film';

export type AdultFilmCategory = 'vivamax' | 'erotic' | 'all';

export interface AdultCategoryPill {
  id: string;
  label: string;
  query: string;
  mode?: AdultMediaKind;
  filmCategory?: AdultFilmCategory;
}

export const ADULT_CATEGORY_PILLS: ReadonlyArray<AdultCategoryPill> = [
  {
    id: 'vivamax-films',
    label: 'Vivamax / VMX Films',
    query: 'vivamax',
    mode: 'film',
    filmCategory: 'vivamax',
  },
  {
    id: 'erotic-films',
    label: '18+ Movies (Global)',
    query: 'erotic',
    mode: 'film',
    filmCategory: 'erotic',
  },
  { id: 'all', label: 'All (Clips + Hentai)', query: 'all', mode: 'clip' },
  { id: 'pinoy-clips', label: 'Pinoy 18+ Clips', query: 'vivamax pinay', mode: 'clip' },
  { id: 'erotic-clips', label: 'Erotic Full Movies', query: 'erotic full movie', mode: 'clip' },
  { id: 'hentai', label: 'Hentai', query: 'hentai', mode: 'clip' },
  { id: 'anime-hentai', label: 'Anime Hentai', query: 'anime hentai', mode: 'clip' },
  { id: '3d-hentai', label: '3D Hentai', query: '3d hentai', mode: 'clip' },
  { id: 'uncensored-hentai', label: 'Uncensored Hentai', query: 'uncensored hentai', mode: 'clip' },
  { id: '1080p', label: 'HD 1080p', query: '1080p', mode: 'clip' },
  { id: '4k', label: '4K', query: '4k', mode: 'clip' },
  { id: 'amateur', label: 'Amateur', query: 'amateur', mode: 'clip' },
  { id: 'pov', label: 'POV', query: 'pov', mode: 'clip' },
  { id: 'vr', label: 'VR', query: 'vr', mode: 'clip' },
];

export interface AdultThumb {
  size?: string;
  width?: number;
  height?: number;
  src: string;
}

export interface AdultVideoItem {
  id: string;
  title: string;
  keywords: string;
  views: number;
  rate: string;
  url: string;
  added?: string;
  length_sec: number;
  length_min: string;
  embed: string;
  default_thumb: AdultThumb;
  isHentai?: boolean;
  mediaKind?: AdultMediaKind;
  tmdbId?: number;
  imdbId?: string;
  year?: string;
  genres?: string;
  synopsis?: string;
  cast?: string;
  studio?: string;
  badgeLabel?: string;
  poster?: string;
  backdrop?: string;
}

export interface AdultSearchResponse {
  ok: boolean;
  count: number;
  total_count: number;
  total_pages: number;
  page: number;
  per_page: number;
  videos: AdultVideoItem[];
  cached?: boolean;
  message?: string;
  source?: string;
}

