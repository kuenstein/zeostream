import { CatalogCategory } from '../types/anime';

export interface CuratedCollectionDef {
  slug: string;
  title: string;
  shortTitle: string;
  eyebrow: string;
  category: CatalogCategory;
  seoTitle: string;
  seoDescription: string;
  intro: string;
  source:
    | { type: 'dramas'; collection: 'trending' | 'top-ranked' | 'recommended' | 'new-releases' }
    | { type: 'anime-2026' }
    | { type: 'anime-genre'; genre: string }
    | { type: 'screen-2026'; category: 'Movies' | 'TV Series' }
    | { type: 'regional'; region: 'kr' | 'th' | 'cn'; category: 'Movies' | 'TV Series' };
}

export const CURATED_COLLECTIONS: CuratedCollectionDef[] = [
  {
    slug: 'top-ai-dramas',
    title: 'Top AI Dramas to Watch',
    shortTitle: 'Top AI Dramas',
    eyebrow: 'Short & Vertical Series',
    category: 'AI Dramas',
    seoTitle: 'Top AI Dramas to Watch — ZeoStream',
    seoDescription:
      'Stream trending short and vertical AI dramas on ZeoStream. Explore top-ranked episodes with fast multi-language playback and instant episode switching.',
    intro:
      'Binge the highest-ranked short & vertical AI drama series currently trending on ZeoStream, complete with instant episode queues and subtitle options.',
    source: { type: 'dramas', collection: 'top-ranked' },
  },
  {
    slug: 'trending-anime-2026',
    title: '2026 Anime Lineup & Trending Series',
    shortTitle: '2026 Anime Lineup',
    eyebrow: 'Seasonal Highlights',
    category: 'Anime',
    seoTitle: '2026 Anime Lineup & Trending Series — ZeoStream',
    seoDescription:
      'Discover the 2026 anime lineup on ZeoStream. Track aired episodes, explore action and fantasy hits, and stream across multiple servers.',
    intro:
      'Stay up to date with the 2026 anime lineup, featuring top-rated seasonal premieres, ongoing adaptations, and community favorites.',
    source: { type: 'anime-2026' },
  },
  {
    slug: 'trending-movies-2026',
    title: 'Popular 2026 Movies to Stream',
    shortTitle: 'Popular 2026 Movies',
    eyebrow: 'Cinema Picks',
    category: 'Movies',
    seoTitle: 'Popular 2026 Movies to Stream — ZeoStream',
    seoDescription:
      'Watch popular 2026 movies on ZeoStream. Browse action, sci-fi, thriller, and drama releases with trailers and custom watchlists.',
    intro:
      'Explore standout 2026 feature films across action, science fiction, drama, and suspense—ready to queue into your personal watchlist.',
    source: { type: 'screen-2026', category: 'Movies' },
  },
  {
    slug: 'top-tv-series-2026',
    title: 'Must-Watch TV Series 2026',
    shortTitle: 'Must-Watch TV 2026',
    eyebrow: 'Episodic Spotlight',
    category: 'TV Series',
    seoTitle: 'Must-Watch TV Series 2026 — ZeoStream',
    seoDescription:
      'Track and stream top 2026 TV series on ZeoStream. Follow aired episode schedules, resume where you left off, and join episode discussions.',
    intro:
      'Catch up on top 2026 television series with aired-episode tracking, instant resume memory, and organized season guides.',
    source: { type: 'screen-2026', category: 'TV Series' },
  },
  {
    slug: 'korean-dramas-2026',
    title: 'Popular Korean Drama Series',
    shortTitle: 'Korean Dramas',
    eyebrow: 'Regional Spotlight',
    category: 'TV Series',
    seoTitle: 'Popular Korean Drama Series — ZeoStream',
    seoDescription:
      'Stream popular Korean drama series on ZeoStream. Discover acclaimed K-dramas, track new episodes, and save favorites to custom lists.',
    intro:
      'Dive into acclaimed Korean drama series spanning romance, thriller, mystery, and historical epics curated for binge-watching.',
    source: { type: 'regional', region: 'kr', category: 'TV Series' },
  },
  {
    slug: 'action-fantasy-anime',
    title: 'Best Action & Fantasy Anime',
    shortTitle: 'Action & Fantasy Anime',
    eyebrow: 'Genre Cluster',
    category: 'Anime',
    seoTitle: 'Best Action & Fantasy Anime — ZeoStream',
    seoDescription:
      'Explore top action and fantasy anime series on ZeoStream. Stream fan-favorite adventures with episode tracking and community discussions.',
    intro:
      'High-stakes battles, rich worldbuilding, and standout animation—explore top action and fantasy anime curated for marathon sessions.',
    source: { type: 'anime-genre', genre: 'Action' },
  },
];

export function findCuratedCollection(slug?: string): CuratedCollectionDef | null {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean) return null;
  return CURATED_COLLECTIONS.find((c) => c.slug === clean) || null;
}
