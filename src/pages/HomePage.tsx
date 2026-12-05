import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ChristmasCountdownBar,
  FestiveSectionDivider,
  HollyCornerAccent,
} from '../components/ChristmasAtmosphere';
import { AdPlacementSlot } from '../components/CustomAdUnit';
import { Header } from '../components/Header';
import { MediaImage } from '../components/MediaImage';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  browseAnimeByGenre,
  browseRegionalScreen,
  browseScreenByGenre,
  cacheTitleLocally,
  dedupeItems,
  ensureTitlePrepared,
  fetchFeatured2026Anime,
  fetchFeatured2026Screen,
  filterAndSortItems,
  getGenresForCategory,
  persistTitleToFirestore,
  REGIONAL_DRAMA_OPTIONS,
  searchAllCatalog,
  SortOption,
  YEAR_OPTIONS,
} from '../services/catalog';
import {
  DEFAULT_DRAMA_COLLECTION,
  DRAMA_COLLECTIONS,
  DRAMA_LANGUAGES,
  DRAMA_THEME_OPTIONS,
  DRAMA_UNPLAYABLE_EVENT,
  DramaSortOption,
  fetchDramaApiStatus,
  fetchPlayableDramas,
  filterAndSortDramas,
  filterPlayableDramas,
  isDramaUnplayable,
} from '../services/dramas';
import { CatalogCategory, CatalogItem, DramaRegion } from '../types/anime';
import { CURATED_COLLECTIONS } from '../data/collections';
import { applyHomeSeoMeta } from '../utils/seo';
import { buildWatchPath } from '../utils/watchSlug';

export function HomePage() {
  const { user, openAuthModal, savedTitles, watchHistory, clearWatchHistory } = useAuth();
  const {
    branding,
    welcomeBanner,
    isCategoryEnabled,
    enabledCategories,
    isPublicStreamingEnabled,
  } = useBranding();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [dismissedBannerSig, setDismissedBannerSig] = useState<string>(() => {
    try {
      return sessionStorage.getItem('as.dismissed-banner') || '';
    } catch {
      return '';
    }
  });

  const q = (searchParams.get('q') || '').trim();
  const rawCategory = searchParams.get('category') || '';
  const category: '' | CatalogCategory =
    rawCategory === 'Movies' ||
    rawCategory === 'TV Series' ||
    rawCategory === 'Anime' ||
    rawCategory === 'AI Dramas'
      ? rawCategory
      : '';
  const rawRegion = (searchParams.get('region') || '').toLowerCase();
  const region: DramaRegion =
    (category === 'Movies' || category === 'TV Series') &&
    (rawRegion === 'kr' || rawRegion === 'th' || rawRegion === 'cn')
      ? rawRegion
      : '';
  const listMode = searchParams.get('list') === 'yes';
  const historyOnly = searchParams.get('view') === 'history';

  const moviesOn = isCategoryEnabled('Movies');
  const seriesOn = isCategoryEnabled('TV Series');
  const animeOn = isCategoryEnabled('Anime');
  const aiDramasOn = isCategoryEnabled('AI Dramas');
  const categoryBlocked = Boolean(category && !isCategoryEnabled(category));

  useEffect(() => {
    if (listMode) {
      navigate('/my-list', { replace: true });
    }
  }, [listMode, navigate]);

  useEffect(() => {
    applyHomeSeoMeta(branding.appName, branding.tagline);
  }, [branding.appName, branding.tagline]);

  // Featured 2026-only pools (increased server fetch depth, strictly playable)
  const [featuredAnime2026, setFeaturedAnime2026] = useState<CatalogItem[]>([]);
  const [featuredMovies2026, setFeaturedMovies2026] = useState<CatalogItem[]>([]);
  const [featuredSeries2026, setFeaturedSeries2026] = useState<CatalogItem[]>([]);
  const [featuredBusy, setFeaturedBusy] = useState(true);
  const [featuredError, setFeaturedError] = useState('');

  // AI Dramas state & filters
  const [dramaConfigured, setDramaConfigured] = useState<boolean | null>(null);
  const [dramaCollection, setDramaCollection] = useState<string>(DEFAULT_DRAMA_COLLECTION);
  const [dramaLang, setDramaLang] = useState<string>('en');
  const [dramaTheme, setDramaTheme] = useState<string>('All Themes');
  const [dramaSort, setDramaSort] = useState<DramaSortOption>('Featured');
  const [homeDramaFilter, setHomeDramaFilter] = useState<string>('All');
  const [featuredDramas, setFeaturedDramas] = useState<CatalogItem[]>([]);
  const [dramasBusy, setDramasBusy] = useState(true);
  const [dramasError, setDramasError] = useState('');
  const [dramaPage, setDramaPage] = useState(1);

  // Home regional Movies & TV Series shelf filters
  const [homeMovieRegion, setHomeMovieRegion] = useState<DramaRegion>('');
  const [homeMovieRegionalItems, setHomeMovieRegionalItems] = useState<CatalogItem[]>([]);
  const [homeMovieRegionBusy, setHomeMovieRegionBusy] = useState(false);
  const [homeMovieRegionError, setHomeMovieRegionError] = useState('');
  const [homeMovieRegionNonce, setHomeMovieRegionNonce] = useState(0);

  const [homeSeriesRegion, setHomeSeriesRegion] = useState<DramaRegion>('');
  const [homeSeriesRegionalItems, setHomeSeriesRegionalItems] = useState<CatalogItem[]>([]);
  const [homeSeriesRegionBusy, setHomeSeriesRegionBusy] = useState(false);
  const [homeSeriesRegionError, setHomeSeriesRegionError] = useState('');
  const [homeSeriesRegionNonce, setHomeSeriesRegionNonce] = useState(0);

  // Explore / Search / Filter state
  const [genre, setGenre] = useState<string>('Any genre');
  const [year, setYear] = useState<string>('Any year');
  const [sort, setSort] = useState<SortOption>('Recommended');
  const [explorerQuery, setExplorerQuery] = useState<string>(q);
  const explorerSearchDebounceRef = useRef<number | null>(null);
  const [browseItems, setBrowseItems] = useState<CatalogItem[]>([]);
  const [browseSkip, setBrowseSkip] = useState(0);
  const [browsePage, setBrowsePage] = useState(1);
  const [browseHasMore, setBrowseHasMore] = useState(false);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [browseError, setBrowseError] = useState('');
  const [browseNonce, setBrowseNonce] = useState(0);
  const [searchResults, setSearchResults] = useState<CatalogItem[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchMessage, setSearchMessage] = useState('');
  const [visibleCount, setVisibleCount] = useState(48);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const browseActive = Boolean(q || category || listMode || historyOnly);
  const availableGenres = useMemo(() => getGenresForCategory(category), [category]);

  // Keep Explorer search input synced with URL query (?q=...)
  useEffect(() => {
    setExplorerQuery(q);
  }, [q]);

  useEffect(() => {
    return () => {
      if (explorerSearchDebounceRef.current) {
        window.clearTimeout(explorerSearchDebounceRef.current);
      }
    };
  }, []);

  // Reset cross-category filters when switching between Movies, TV Series, Anime, and AI Dramas
  const prevCategoryRef = useRef<'' | CatalogCategory>(category);
  useEffect(() => {
    if (prevCategoryRef.current !== category) {
      prevCategoryRef.current = category;
      setGenre('Any genre');
      setYear('Any year');
      setSort('Recommended');
      setDramaTheme('All Themes');
      setDramaSort('Featured');
    }
  }, [category]);

  const isPlayableOnHome = useCallback((entry: CatalogItem) => {
    if (!entry || !Number.isSafeInteger(entry.externalId) || entry.externalId <= 0) return false;
    if (entry.releaseStatus === 'upcoming') return false;
    if (entry.category === 'Anime' && entry.kitsuId && entry.externalId === entry.kitsuId) {
      return false;
    }
    if (entry.category !== 'Movies' && entry.episodes === 0) return false;
    return true;
  }, []);

  const playableAnime2026 = useMemo(
    () => featuredAnime2026.filter(isPlayableOnHome),
    [featuredAnime2026, isPlayableOnHome]
  );
  const playableMovies2026 = useMemo(
    () => featuredMovies2026.filter(isPlayableOnHome),
    [featuredMovies2026, isPlayableOnHome]
  );
  const playableSeries2026 = useMemo(
    () => featuredSeries2026.filter(isPlayableOnHome),
    [featuredSeries2026, isPlayableOnHome]
  );

  // Interleave top 2026 picks across enabled Anime, Movies, and TV Series, prioritizing true widescreen backdrops
  const heroSlides = useMemo(() => {
    const withWide = (list: CatalogItem[]) => {
      const wide = list.filter((x) => x.backdrop && x.backdrop !== x.poster);
      const rest = list.filter((x) => !x.backdrop || x.backdrop === x.poster);
      return [...wide, ...rest];
    };
    const animePool = animeOn ? withWide(playableAnime2026) : [];
    const moviePool = moviesOn ? withWide(playableMovies2026) : [];
    const seriesPool = seriesOn ? withWide(playableSeries2026) : [];
    const blended: CatalogItem[] = [];
    for (let i = 0; i < 16; i++) {
      if (animePool[i]) blended.push(animePool[i]);
      if (moviePool[i]) blended.push(moviePool[i]);
      if (seriesPool[i]) blended.push(seriesPool[i]);
    }
    return dedupeItems(blended).slice(0, 48);
  }, [animeOn, moviesOn, seriesOn, playableAnime2026, playableMovies2026, playableSeries2026]);

  const topAnimeSidebar = useMemo(
    () => (animeOn ? playableAnime2026.slice(0, 50) : []),
    [animeOn, playableAnime2026]
  );

  const loadFeatured2026 = useCallback(async () => {
    if (!animeOn && !moviesOn && !seriesOn) {
      setFeaturedAnime2026([]);
      setFeaturedMovies2026([]);
      setFeaturedSeries2026([]);
      setFeaturedBusy(false);
      setFeaturedError('');
      return;
    }
    setFeaturedBusy(true);
    setFeaturedError('');
    try {
      const [animeRes, movieRes, seriesRes] = await Promise.allSettled([
        animeOn ? fetchFeatured2026Anime(90) : Promise.resolve([]),
        moviesOn ? fetchFeatured2026Screen('movie', 100) : Promise.resolve([]),
        seriesOn ? fetchFeatured2026Screen('series', 90) : Promise.resolve([]),
      ]);
      if (animeRes.status === 'fulfilled') setFeaturedAnime2026(animeRes.value);
      if (movieRes.status === 'fulfilled') setFeaturedMovies2026(movieRes.value);
      if (seriesRes.status === 'fulfilled') setFeaturedSeries2026(seriesRes.value);
      if (
        animeRes.status === 'rejected' &&
        movieRes.status === 'rejected' &&
        seriesRes.status === 'rejected'
      ) {
        setFeaturedError('2026 featured picks could not be loaded right now.');
      }
    } finally {
      setFeaturedBusy(false);
    }
  }, [animeOn, moviesOn, seriesOn]);

  useEffect(() => {
    void loadFeatured2026();
  }, [loadFeatured2026]);

  const loadFeaturedDramas = useCallback(async () => {
    if (!aiDramasOn) {
      setFeaturedDramas([]);
      setDramasBusy(false);
      setDramasError('');
      return;
    }
    setDramasBusy(true);
    setDramasError('');
    try {
      const status = await fetchDramaApiStatus();
      setDramaConfigured(status.configured);
      if (!status.configured) {
        setFeaturedDramas([]);
        setDramasError('AI Dramas are temporarily unavailable.');
        return;
      }
      const res1 = await fetchPlayableDramas({
        collection: dramaCollection,
        page: 1,
        limit: 12,
        lang: dramaLang,
      });
      let collected = filterPlayableDramas(res1.items);
      if (collected.length < 8 && res1.hasMore && !res1.partial) {
        const res2 = await fetchPlayableDramas({
          collection: dramaCollection,
          page: res1.nextPage,
          limit: 12,
          lang: dramaLang,
          exclude: collected.map((d) => d.titleId),
        }).catch(() => null);
        if (res2 && res2.items.length > 0) {
          collected = filterPlayableDramas(dedupeItems([...collected, ...res2.items]));
        }
      }
      setFeaturedDramas(collected);
      if (collected.length === 0) {
        setDramasError('No playable AI Dramas are available right now.');
      }
    } catch (err) {
      setDramasError(
        err instanceof Error && err.message
          ? err.message
          : 'AI Dramas are temporarily unavailable.'
      );
    } finally {
      setDramasBusy(false);
    }
  }, [dramaCollection, dramaLang, aiDramasOn]);

  useEffect(() => {
    void loadFeaturedDramas();
  }, [loadFeaturedDramas]);

  // Home Movies shelf regional fetch (only fires when Korean/Thai/Chinese is selected)
  useEffect(() => {
    if (!moviesOn || !homeMovieRegion) {
      setHomeMovieRegionalItems([]);
      setHomeMovieRegionBusy(false);
      setHomeMovieRegionError('');
      return;
    }
    const controller = new AbortController();
    setHomeMovieRegionBusy(true);
    setHomeMovieRegionError('');
    browseRegionalScreen(
      'movie',
      homeMovieRegion,
      'Any genre',
      'Any year',
      'Recommended',
      1,
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setHomeMovieRegionalItems(res.items);
        if (res.items.length === 0) {
          setHomeMovieRegionError('No regional movies matched right now.');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHomeMovieRegionalItems([]);
          setHomeMovieRegionError('Regional movies could not be loaded right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHomeMovieRegionBusy(false);
      });
    return () => controller.abort();
  }, [moviesOn, homeMovieRegion, homeMovieRegionNonce]);

  // Home TV Series shelf regional fetch (only fires when Korean/Thai/Chinese is selected)
  useEffect(() => {
    if (!seriesOn || !homeSeriesRegion) {
      setHomeSeriesRegionalItems([]);
      setHomeSeriesRegionBusy(false);
      setHomeSeriesRegionError('');
      return;
    }
    const controller = new AbortController();
    setHomeSeriesRegionBusy(true);
    setHomeSeriesRegionError('');
    browseRegionalScreen(
      'series',
      homeSeriesRegion,
      'Any genre',
      'Any year',
      'Recommended',
      1,
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setHomeSeriesRegionalItems(res.items);
        if (res.items.length === 0) {
          setHomeSeriesRegionError('No regional drama series matched right now.');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHomeSeriesRegionalItems([]);
          setHomeSeriesRegionError('Regional drama series could not be loaded right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHomeSeriesRegionBusy(false);
      });
    return () => controller.abort();
  }, [seriesOn, homeSeriesRegion, homeSeriesRegionNonce]);

  const [unplayableTick, setUnplayableTick] = useState(0);

  useEffect(() => {
    const onUnplayable = (event: Event) => {
      const titleId = (event as CustomEvent<{ titleId?: string }>).detail?.titleId;
      if (!titleId) return;
      setUnplayableTick((t) => t + 1);
      setFeaturedDramas((prev) => prev.filter((it) => it.titleId !== titleId));
      setBrowseItems((prev) => prev.filter((it) => it.titleId !== titleId));
      setSearchResults((prev) => prev.filter((it) => it.titleId !== titleId));
    };
    window.addEventListener(DRAMA_UNPLAYABLE_EVENT, onUnplayable);
    return () => window.removeEventListener(DRAMA_UNPLAYABLE_EVENT, onUnplayable);
  }, []);

  // Search execution across enabled categories
  useEffect(() => {
    if (!q) {
      setSearchResults([]);
      setSearchMessage('');
      setSearchBusy(false);
      return;
    }
    if (q.length < 2) {
      setSearchResults([]);
      setSearchMessage('Type at least 2 characters to search the full catalog.');
      setSearchBusy(false);
      return;
    }
    if (enabledCategories.length === 0) {
      setSearchResults([]);
      setSearchMessage('All catalog categories are currently disabled.');
      setSearchBusy(false);
      return;
    }
    const effectiveCategory: '' | CatalogCategory =
      category && isCategoryEnabled(category) ? category : '';
    const controller = new AbortController();
    setSearchBusy(true);
    setSearchMessage(
      effectiveCategory === 'AI Dramas'
        ? 'Searching streamable AI Dramas…'
        : `Searching ${effectiveCategory || 'all enabled categories'}…`
    );
    searchAllCatalog(q, effectiveCategory, controller.signal, enabledCategories, {
      dramaLang,
      region:
        effectiveCategory === 'Movies' || effectiveCategory === 'TV Series' ? region : '',
    })
      .then((items) => {
        if (controller.signal.aborted) return;
        setSearchResults(items);
        setVisibleCount(48);
        setSearchMessage(
          items.length
            ? `${items.length} title${items.length === 1 ? '' : 's'} found`
            : 'No playable titles found. Try a different name.'
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSearchMessage('Search is temporarily unavailable. Please retry.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearchBusy(false);
      });
    return () => controller.abort();
  }, [q, category, region, enabledCategories, isCategoryEnabled, dramaLang]);

  const featuredFallbacksRef = useRef({
    dramas: featuredDramas,
    anime: playableAnime2026,
    movies: playableMovies2026,
    series: playableSeries2026,
  });
  featuredFallbacksRef.current = {
    dramas: featuredDramas,
    anime: playableAnime2026,
    movies: playableMovies2026,
    series: playableSeries2026,
  };

  // Category browse execution
  useEffect(() => {
    if (!category || q || listMode || historyOnly) return;
    if (categoryBlocked) {
      setBrowseItems([]);
      setBrowseHasMore(false);
      setBrowseBusy(false);
      return;
    }
    const controller = new AbortController();
    setBrowseBusy(true);
    setBrowseError('');
    setBrowsePage(1);
    if (region) {
      setBrowseItems([]);
    }

    const run = async () => {
      try {
        if (category === 'AI Dramas') {
          setBrowseItems([]);
          setDramaPage(1);
          const res = await fetchPlayableDramas({
            collection: dramaCollection,
            page: 1,
            limit: 18,
            lang: dramaLang,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setBrowseItems(filterPlayableDramas(res.items));
          setDramaPage(res.nextPage);
          setBrowseHasMore(res.hasMore);
        } else if (category === 'Anime') {
          const res = await browseAnimeByGenre(genre, 0, controller.signal, year, sort);
          if (controller.signal.aborted) return;
          setBrowseItems(res.items);
          setBrowseSkip(40);
          setBrowseHasMore(res.hasMore);
        } else {
          const kind = category === 'Movies' ? 'movie' : 'series';
          const res = await browseScreenByGenre(
            kind,
            genre,
            0,
            controller.signal,
            year,
            sort,
            region,
            1
          );
          if (controller.signal.aborted) return;
          setBrowseItems(res.items);
          setBrowseSkip(100);
          setBrowsePage(1);
          setBrowseHasMore(res.hasMore);
        }
        setVisibleCount(48);
      } catch (err) {
        if (!controller.signal.aborted) {
          if (region) {
            setBrowseItems([]);
            setBrowseHasMore(false);
            setBrowseError(
              err instanceof Error && err.message
                ? err.message
                : 'Unable to load titles right now.'
            );
          } else {
            const fb = featuredFallbacksRef.current;
            const fallback =
              category === 'AI Dramas'
                ? fb.dramas
                : category === 'Movies'
                  ? fb.movies
                  : category === 'TV Series'
                    ? fb.series
                    : fb.anime;
            if (fallback.length) {
              setBrowseItems(fallback);
            } else {
              setBrowseError(
                err instanceof Error && err.message
                  ? err.message
                  : 'Unable to load titles right now.'
              );
            }
          }
        }
      } finally {
        if (!controller.signal.aborted) setBrowseBusy(false);
      }
    };

    void run();
    return () => controller.abort();
  }, [category, categoryBlocked, genre, year, sort, region, q, listMode, historyOnly, dramaCollection, dramaLang, browseNonce]);

  const navigateToTitle = useCallback(
    async (item: CatalogItem, _toWatch = true) => {
      if (!isPublicStreamingEnabled && !user) {
        openAuthModal();
        return;
      }
      setOpeningId(item.titleId);
      try {
        const prepared = await ensureTitlePrepared(item);
        if (
          prepared.category === 'AI Dramas' &&
          (prepared.verifiedPlayable === false || isDramaUnplayable(prepared.titleId))
        ) {
          setFeaturedDramas((prev) => prev.filter((d) => d.titleId !== prepared.titleId));
          setBrowseItems((prev) => prev.filter((d) => d.titleId !== prepared.titleId));
          setSearchResults((prev) => prev.filter((d) => d.titleId !== prepared.titleId));
          return;
        }
        cacheTitleLocally(prepared);
        void persistTitleToFirestore(prepared);
        navigate(buildWatchPath(prepared), {
          state: { item: prepared, titleIdHint: prepared.titleId },
        });
      } finally {
        setOpeningId(null);
      }
    },
    [isPublicStreamingEnabled, navigate, openAuthModal, user]
  );

  const handleSelectTitle = useCallback(
    (item: CatalogItem) => {
      void navigateToTitle(item);
    },
    [navigateToTitle]
  );

  const handleBrowseAllDramas = useCallback(
    () => setSearchParams({ category: 'AI Dramas' }),
    [setSearchParams]
  );
  const handleBrowseAllAnime = useCallback(
    () => setSearchParams({ category: 'Anime' }),
    [setSearchParams]
  );
  const handleBrowseAllMovies = useCallback(
    () =>
      setSearchParams(
        homeMovieRegion ? { category: 'Movies', region: homeMovieRegion } : { category: 'Movies' }
      ),
    [homeMovieRegion, setSearchParams]
  );
  const handleBrowseAllSeries = useCallback(
    () =>
      setSearchParams(
        homeSeriesRegion
          ? { category: 'TV Series', region: homeSeriesRegion }
          : { category: 'TV Series' }
      ),
    [homeSeriesRegion, setSearchParams]
  );

  const handleLoadMoreBrowse = async () => {
    setVisibleCount((v) => v + 48);
    if (category && !q && browseHasMore && !browseBusy) {
      setBrowseBusy(true);
      try {
        if (category === 'AI Dramas') {
          const res = await fetchPlayableDramas({
            collection: dramaCollection,
            page: dramaPage,
            limit: 18,
            lang: dramaLang,
            exclude: browseItems.map((i) => i.titleId),
          });
          setBrowseItems((prev) => filterPlayableDramas(dedupeItems([...prev, ...res.items])));
          setDramaPage(res.nextPage);
          setBrowseHasMore(res.hasMore && res.items.length > 0);
        } else if (category === 'Anime') {
          const res = await browseAnimeByGenre(genre, browseSkip, undefined, year, sort);
          setBrowseItems((prev) => dedupeItems([...prev, ...res.items]));
          setBrowseSkip((o) => o + 40);
          setBrowseHasMore(res.hasMore);
        } else {
          const kind = category === 'Movies' ? 'movie' : 'series';
          const nextPage = browsePage + 1;
          const res = await browseScreenByGenre(
            kind,
            genre,
            browseSkip,
            undefined,
            year,
            sort,
            region,
            nextPage
          );
          setBrowseItems((prev) => dedupeItems([...prev, ...res.items]));
          setBrowseSkip((o) => o + 100);
          setBrowsePage(nextPage);
          setBrowseHasMore(res.hasMore && (region ? res.items.length > 0 : true));
        }
      } finally {
        setBrowseBusy(false);
      }
    }
  };

  const applyUrlQuery = (nextQuery: string) => {
    const trimmed = nextQuery.trim();
    const next = new URLSearchParams(searchParams);
    if (trimmed) next.set('q', trimmed);
    else next.delete('q');
    setSearchParams(next);
  };

  const handleExplorerQueryChange = (value: string) => {
    setExplorerQuery(value);
    if (explorerSearchDebounceRef.current) {
      window.clearTimeout(explorerSearchDebounceRef.current);
    }
    explorerSearchDebounceRef.current = window.setTimeout(() => {
      const trimmed = value.trim();
      if (trimmed.length >= 2) {
        applyUrlQuery(trimmed);
      } else if (!trimmed && q) {
        applyUrlQuery('');
      }
    }, 500);
  };

  const handleExplorerSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (explorerSearchDebounceRef.current) {
      window.clearTimeout(explorerSearchDebounceRef.current);
    }
    applyUrlQuery(explorerQuery);
  };

  const exploreItems = useMemo(() => {
    let base: CatalogItem[] = [];
    if (listMode) {
      base = savedTitles.map((s) => ({
        titleId: s.titleId,
        category: s.category,
        externalId: s.externalId,
        name: s.name,
        poster: s.poster,
        backdrop: s.backdrop,
        year: s.year,
        synopsis: s.synopsis,
        genres: s.genres,
        embedBase: s.embedBase,
        releaseStatus: 'released',
      }));
    } else if (historyOnly) {
      base = watchHistory.map((h) => ({
        titleId: h.titleId,
        category: h.category,
        externalId: h.externalId,
        name: h.name,
        poster: h.poster,
        backdrop: h.backdrop,
        year: h.year,
        synopsis: h.synopsis,
        genres: h.genres,
        embedBase: h.embedBase,
        releaseStatus: 'released',
        label: h.category === 'Movies' ? 'Movie' : `S${h.season} · E${h.episode}`,
      }));
    } else if (q) {
      if (category === 'AI Dramas') {
        const localDramaMatches = filterAndSortDramas(
          filterPlayableDramas(dedupeItems([...browseItems, ...featuredDramas])),
          { keyword: q }
        );
        base = dedupeItems([...searchResults, ...localDramaMatches]);
      } else {
        base = searchResults;
      }
    } else if (category) {
      base = browseItems;
    }
    const cleanedBase = filterPlayableDramas(base).filter((entry) =>
      isCategoryEnabled(entry.category)
    );
    if (category === 'AI Dramas' && !listMode && !historyOnly) {
      return filterAndSortDramas(cleanedBase, {
        theme: dramaTheme,
        sort: dramaSort,
      });
    }
    return filterAndSortItems(cleanedBase, { genre, year, sort });
  }, [
    listMode,
    historyOnly,
    q,
    category,
    savedTitles,
    watchHistory,
    searchResults,
    browseItems,
    featuredDramas,
    isCategoryEnabled,
    dramaTheme,
    dramaSort,
    genre,
    year,
    sort,
  ]);

  const filteredHomeDramas = useMemo(() => {
    const playable = filterPlayableDramas(featuredDramas);
    if (homeDramaFilter === 'All') return playable;
    if (homeDramaFilter === 'Most Viewed') {
      return filterAndSortDramas(playable, { sort: 'Most Viewed' });
    }
    return filterAndSortDramas(playable, { theme: homeDramaFilter });
  }, [featuredDramas, homeDramaFilter]);

  const hasActiveDramaFilters =
    Boolean(q) ||
    dramaCollection !== DEFAULT_DRAMA_COLLECTION ||
    dramaTheme !== 'All Themes' ||
    dramaSort !== 'Featured';

  const hasActiveCatalogFilters =
    Boolean(q) ||
    Boolean(region) ||
    genre !== 'Any genre' ||
    year !== 'Any year' ||
    sort !== 'Recommended';

  const setRegionFilterParam = (nextRegion: DramaRegion) => {
    const next = new URLSearchParams(searchParams);
    if (nextRegion) next.set('region', nextRegion);
    else next.delete('region');
    setSearchParams(next);
  };

  const resetCatalogFilters = (clearSearch = true) => {
    setGenre('Any genre');
    setYear('Any year');
    setSort('Recommended');
    setDramaTheme('All Themes');
    setDramaSort('Featured');
    setDramaCollection(DEFAULT_DRAMA_COLLECTION);
    if (region || (clearSearch && q)) {
      const next = new URLSearchParams(searchParams);
      next.delete('region');
      if (clearSearch && q) {
        setExplorerQuery('');
        next.delete('q');
      }
      setSearchParams(next);
    }
  };

  const visibleHistory = useMemo(() => {
    void unplayableTick;
    return watchHistory.filter(
      (entry) =>
        isCategoryEnabled(entry.category) &&
        (entry.category !== 'AI Dramas' || !isDramaUnplayable(entry.titleId))
    );
  }, [watchHistory, unplayableTick, isCategoryEnabled]);

  const regionAdjective =
    REGIONAL_DRAMA_OPTIONS.find((r) => r.value === region)?.adjectival || '';

  const exploreHeading = listMode
    ? 'My List'
    : historyOnly
      ? 'Watch History'
      : q
        ? `Results for "${q}"`
        : category === 'AI Dramas'
          ? 'AI Dramas'
          : category === 'Movies'
            ? regionAdjective
              ? `${regionAdjective} Movies`
              : 'Movies'
            : category === 'TV Series'
              ? regionAdjective
                ? `${regionAdjective} TV Dramas`
                : 'TV Series'
              : 'All Anime';

  const setCategoryFilterParam = (nextCat: '' | CatalogCategory) => {
    const next = new URLSearchParams(searchParams);
    if (nextCat) next.set('category', nextCat);
    else next.delete('category');
    if (nextCat !== 'Movies' && nextCat !== 'TV Series') {
      next.delete('region');
    }
    setSearchParams(next);
  };

  const categoryTabs: Array<{ value: '' | CatalogCategory; label: string }> = [
    { value: '', label: 'All Featured' },
    ...(aiDramasOn ? [{ value: 'AI Dramas' as const, label: 'AI Dramas' }] : []),
    ...(animeOn ? [{ value: 'Anime' as const, label: 'Anime' }] : []),
    ...(moviesOn ? [{ value: 'Movies' as const, label: 'Movies' }] : []),
    ...(seriesOn ? [{ value: 'TV Series' as const, label: 'TV Series' }] : []),
  ];

  const bannerSignature = `${welcomeBanner.title}__${welcomeBanner.subtitle}__${welcomeBanner.badgeText}__${welcomeBanner.tone}`;
  const showWelcomeBanner =
    welcomeBanner.enabled &&
    !listMode &&
    !historyOnly &&
    dismissedBannerSig !== bannerSignature;

  const dismissWelcomeBanner = () => {
    setDismissedBannerSig(bannerSignature);
    try {
      sessionStorage.setItem('as.dismissed-banner', bannerSignature);
    } catch {
      // Ignore sessionStorage error
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full min-w-0 max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 py-2.5 sm:py-6 space-y-3.5 sm:space-y-8">
        {!listMode && !historyOnly && <ChristmasCountdownBar />}

        {showWelcomeBanner && (
          <section
            aria-label={welcomeBanner.title}
            className={`xmas-frost-rim banner-marquee-container relative rounded-xl sm:rounded-2xl border px-2 sm:px-4 py-1.5 sm:py-3 overflow-hidden ${
              welcomeBanner.tone === 'warning'
                ? 'bg-[#251714] border-[#8F4A28] text-[#FFE8D9]'
                : welcomeBanner.tone === 'info'
                  ? 'bg-[#101C2B] border-[#28558A] text-[#E6F1FF]'
                  : 'bg-gradient-to-r from-surface via-elevated/90 to-surface border-accent/40 text-primary'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
              <div className="relative flex-1 min-w-0 overflow-hidden">
                <h2 className="sr-only">{welcomeBanner.title}</h2>
                <div className="banner-marquee-track motion-reduce:w-full motion-reduce:overflow-hidden">
                  {[0, 1].map((halfIdx) => (
                    <div
                      key={halfIdx}
                      aria-hidden={halfIdx === 1}
                      className={`flex items-center shrink-0 ${
                        halfIdx === 1 ? 'motion-reduce:hidden' : ''
                      }`}
                    >
                      {[0, 1, 2].map((copyIdx) => (
                        <div
                          key={copyIdx}
                          aria-hidden={copyIdx > 0}
                          className={`flex items-center gap-3 pr-10 shrink-0 whitespace-nowrap motion-reduce:shrink motion-reduce:whitespace-normal motion-reduce:flex-wrap motion-reduce:pr-0 ${
                            copyIdx > 0 ? 'motion-reduce:hidden' : ''
                          }`}
                        >
                          {welcomeBanner.badgeText && (
                            <>
                              <span
                                className={`text-[10px] sm:text-xs font-bold uppercase tracking-[0.12em] ${
                                  welcomeBanner.tone === 'warning'
                                    ? 'text-[#FDBA74]'
                                    : welcomeBanner.tone === 'info'
                                      ? 'text-[#7DD3FC]'
                                      : 'text-accent'
                                }`}
                              >
                                {welcomeBanner.badgeText}
                              </span>
                              <span aria-hidden="true" className="text-muted">
                                ·
                              </span>
                            </>
                          )}
                          <span
                            className={`font-display text-xs sm:text-base font-extrabold tracking-tight ${
                              welcomeBanner.tone === 'accent' ? 'text-primary' : ''
                            }`}
                          >
                            {welcomeBanner.title}
                          </span>
                          {welcomeBanner.subtitle && (
                            <>
                              <span aria-hidden="true" className="text-muted">
                                —
                              </span>
                              <span
                                className={`text-[11px] sm:text-sm ${
                                  welcomeBanner.tone === 'warning'
                                    ? 'text-[#FCD9C2]'
                                    : welcomeBanner.tone === 'info'
                                      ? 'text-[#BFD8F5]'
                                      : 'text-secondary'
                                }`}
                              >
                                {welcomeBanner.subtitle}
                              </span>
                            </>
                          )}
                          <span
                            aria-hidden="true"
                            className={`pl-4 text-[10px] sm:text-xs ${
                              welcomeBanner.tone === 'warning'
                                ? 'text-[#FDBA74]/60'
                                : welcomeBanner.tone === 'info'
                                  ? 'text-[#7DD3FC]/60'
                                  : 'text-accent/60'
                            }`}
                          >
                            ✦
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={dismissWelcomeBanner}
                aria-label="Dismiss welcome banner"
                className="h-6 w-6 sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-md sm:rounded-lg bg-canvas/50 border border-subtle text-secondary hover:text-primary hover:border-strong shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3 h-3 sm:w-4 sm:h-4" />
              </button>
            </div>
          </section>
        )}

        {!listMode && !historyOnly && categoryTabs.length > 1 && (
          <div className="flex md:hidden items-center gap-1 overflow-x-auto no-scrollbar pb-0.5" aria-label="Catalog categories">
            {categoryTabs.map((tab) => {
              const active = (categoryBlocked ? '' : category) === tab.value;
              return (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => setCategoryFilterParam(tab.value)}
                  className={`min-h-[24px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent border-accent text-accent-contrast'
                      : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                  }`}
                >
                  {q && tab.value === '' ? 'All search results' : tab.label}
                </button>
              );
            })}
          </div>
        )}

        {browseActive ? (
          /* ---------------- BROWSE / SEARCH / MY LIST / HISTORY ---------------- */
          <section className="space-y-3 sm:space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-2.5 sm:gap-4 border-b border-subtle pb-3 sm:pb-5">
              <div>
                <p className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                  Catalog Explorer
                </p>
                <h1 className="font-display text-base sm:text-2xl md:text-3xl font-bold text-primary">
                  {exploreHeading}
                </h1>
                {searchMessage && q && (
                  <p className="text-[11px] sm:text-xs text-secondary mt-0.5 sm:mt-1">{searchMessage}</p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2.5 w-full md:w-auto">
                {!historyOnly && !listMode && (
                  <>
                    <select
                      aria-label="Filter by category"
                      value={categoryBlocked ? '' : category}
                      onChange={(e) =>
                        setCategoryFilterParam(e.target.value as '' | CatalogCategory)
                      }
                      className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                    >
                      {(q || categoryBlocked) && <option value="">All categories</option>}
                      {enabledCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    {category === 'AI Dramas' ? (
                      <>
                        <select
                          aria-label="Select AI Drama collection"
                          value={dramaCollection}
                          onChange={(e) => setDramaCollection(e.target.value)}
                          className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                        >
                          {DRAMA_COLLECTIONS.map((col) => (
                            <option key={col.id} value={col.id}>
                              {col.label}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Select drama audio and subtitle language"
                          value={dramaLang}
                          onChange={(e) => setDramaLang(e.target.value)}
                          className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                        >
                          {DRAMA_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              Sub: {l.label}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Sort AI Dramas"
                          value={dramaSort}
                          onChange={(e) => setDramaSort(e.target.value as DramaSortOption)}
                          className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                        >
                          <option value="Featured">Sort: Featured</option>
                          <option value="Most Viewed">Sort: Most Viewed</option>
                          <option value="Most Episodes">Sort: Most Episodes</option>
                          <option value="A–Z">Sort: A–Z</option>
                        </select>
                      </>
                    ) : (
                      <>
                        <select
                          aria-label="Filter by genre"
                          value={availableGenres.includes(genre) ? genre : 'Any genre'}
                          onChange={(e) => setGenre(e.target.value)}
                          className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                        >
                          {availableGenres.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Filter by year"
                          value={year}
                          onChange={(e) => setYear(e.target.value)}
                          className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                        >
                          {YEAR_OPTIONS.map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </>
                )}

                {category !== 'AI Dramas' && (
                  <select
                    aria-label="Sort titles"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortOption)}
                    className="w-full sm:w-auto min-w-0 min-h-[30px] sm:min-h-[42px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-primary focus:outline-none focus:border-accent"
                  >
                    <option value="Recommended">Recommended</option>
                    <option value="Newest first">Newest first</option>
                    <option value="A–Z">A–Z</option>
                  </select>
                )}

                {historyOnly && watchHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearWatchHistory()}
                    className="inline-flex items-center justify-center gap-1 min-h-[28px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-strong text-[10.5px] sm:text-xs font-medium text-[#FFD1D9] hover:border-cta cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    Clear history
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSearchParams({})}
                  className="col-span-2 sm:col-span-1 min-h-[28px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-md sm:rounded-xl bg-elevated border border-strong text-[10.5px] sm:text-xs font-medium text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                >
                  Back to home
                </button>
              </div>
            </div>

            {!historyOnly && !listMode && !categoryBlocked && (
              <div className="space-y-2 sm:space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  {category === 'AI Dramas' ? (
                    <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 sm:pb-0">
                      {DRAMA_THEME_OPTIONS.map((theme) => {
                        const active = dramaTheme === theme;
                        return (
                          <button
                            key={theme}
                            type="button"
                            onClick={() => setDramaTheme(theme)}
                            className={`min-h-[24px] sm:min-h-[36px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                              active
                                ? 'bg-accent border-accent text-accent-contrast'
                                : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                            }`}
                          >
                            {theme}
                          </button>
                        );
                      })}
                    </div>
                  ) : category === 'Movies' || category === 'TV Series' ? (
                    <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 sm:pb-0">
                      {REGIONAL_DRAMA_OPTIONS.map((opt) => {
                        const active = region === opt.value;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setRegionFilterParam(opt.value)}
                            className={`min-h-[24px] sm:min-h-[36px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                              active
                                ? 'bg-accent border-accent text-accent-contrast'
                                : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      <span className="text-[11px] sm:text-xs text-muted font-mono tabular-nums whitespace-nowrap pl-1">
                        {browseBusy || searchBusy
                          ? `Loading ${regionAdjective ? regionAdjective.toLowerCase() + ' ' : ''}${category.toLowerCase()}…`
                          : `${exploreItems.length} title${exploreItems.length === 1 ? '' : 's'} shown`}
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-muted font-mono tabular-nums">
                      {browseBusy || searchBusy
                        ? `Loading ${category ? category.toLowerCase() : 'catalog'}…`
                        : `${exploreItems.length} title${exploreItems.length === 1 ? '' : 's'} shown`}
                    </p>
                  )}

                  <form
                    onSubmit={handleExplorerSearchSubmit}
                    className="flex items-center gap-1.5 sm:gap-2 shrink-0"
                  >
                    <div className="relative flex-1 sm:w-64">
                      <input
                        type="search"
                        value={explorerQuery}
                        onChange={(e) => handleExplorerQueryChange(e.target.value)}
                        placeholder={
                          category ? `Search ${category.toLowerCase()}…` : 'Search all titles…'
                        }
                        aria-label={
                          category ? `Search ${category}` : 'Search all titles'
                        }
                        className="min-h-[30px] sm:min-h-[38px] w-full pl-2.5 sm:pl-3 pr-7 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                      />
                      {explorerQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setExplorerQuery('');
                            applyUrlQuery('');
                          }}
                          aria-label="Clear search query"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-primary p-1 cursor-pointer"
                        >
                          <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      className="min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-md sm:rounded-xl bg-accent text-accent-contrast text-[10.5px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Search
                    </button>
                    {(category === 'AI Dramas' ? hasActiveDramaFilters : hasActiveCatalogFilters) && (
                      <button
                        type="button"
                        onClick={() => resetCatalogFilters(true)}
                        className="min-h-[30px] sm:min-h-[38px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-elevated border border-strong text-[10.5px] sm:text-xs font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                      >
                        Reset
                      </button>
                    )}
                  </form>
                </div>

                {category === 'AI Dramas' &&
                  (searchBusy || browseItems.length > 0 || searchResults.length > 0) && (
                    <p className="text-xs text-muted font-mono tabular-nums">
                      {searchBusy
                        ? 'Searching streamable AI Dramas…'
                        : q.length >= 2
                          ? `${exploreItems.length} streamable AI Drama${exploreItems.length === 1 ? '' : 's'} found`
                          : `Showing ${exploreItems.length} of ${browseItems.length} loaded streamable AI Dramas`}
                    </p>
                  )}

                {category === 'AI Dramas' && dramaConfigured === false && (
                  <div
                    data-nosnippet
                    className="rounded-xl bg-surface border border-strong px-4 py-3 text-xs text-secondary"
                  >
                    AI Dramas are temporarily unavailable.
                  </div>
                )}
              </div>
            )}

            {categoryBlocked && !q && !listMode && !historyOnly ? (
              <div
                data-nosnippet
                className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3"
              >
                <p className="font-display text-base sm:text-lg font-semibold text-primary">
                  {category} currently unavailable
                </p>
                <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
                  This category is currently turned off by the app owner.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchParams({})}
                  className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  Back to home
                </button>
              </div>
            ) : (searchBusy && exploreItems.length === 0) || (browseBusy && exploreItems.length === 0) ? (
              <div
                data-nosnippet
                className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3.5"
              >
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[2/3] rounded-lg sm:rounded-xl bg-surface border border-subtle"
                  />
                ))}
              </div>
            ) : exploreItems.length === 0 ? (
              <div
                data-nosnippet
                className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3"
              >
                <p className="font-display text-base sm:text-lg font-semibold text-primary">
                  {listMode
                    ? 'Your My List is empty'
                    : historyOnly
                      ? 'No watch history yet'
                      : browseError && !q
                        ? `${category || 'Catalog'} temporarily unavailable`
                        : 'No matching titles found'}
                </p>
                <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
                  {listMode
                    ? 'Save movies, TV series, or anime from any title page to build your personal watchlist.'
                    : historyOnly
                      ? 'Start watching any title and your recent progress will appear here.'
                      : browseError && !q
                        ? browseError
                        : q && searchResults.length > 0
                          ? `Found ${searchResults.length} matching titles for "${q}", but your current filters hid them.`
                          : 'Try clearing filters or searching for another title.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {browseError && !q && !listMode && !historyOnly && (
                    <button
                      type="button"
                      onClick={() => setBrowseNonce((n) => n + 1)}
                      className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                  {!listMode &&
                    !historyOnly &&
                    (category === 'AI Dramas'
                      ? hasActiveDramaFilters
                      : hasActiveCatalogFilters) && (
                      <button
                        type="button"
                        onClick={() => resetCatalogFilters(false)}
                        className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer"
                      >
                        Reset filters
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setSearchParams({})}
                    className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-elevated border border-strong text-primary text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    Explore 2026 featured titles
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3.5">
                  {exploreItems.slice(0, visibleCount).map((item) => (
                    <CatalogCard
                      key={item.titleId}
                      item={item}
                      onSelect={handleSelectTitle}
                    />
                  ))}
                </div>

                {(visibleCount < exploreItems.length ||
                  (category && !q && browseHasMore)) && (
                  <div className="flex justify-center pt-3 sm:pt-4">
                    <button
                      type="button"
                      disabled={browseBusy}
                      onClick={() => void handleLoadMoreBrowse()}
                      className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-6 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-xs sm:text-sm font-semibold text-primary cursor-pointer"
                    >
                      {browseBusy ? 'Loading…' : 'Load more titles'}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          /* ---------------- 2026 FEATURED HOME DASHBOARD ---------------- */
          <>
            {/* Hero + Popular 2026 Anime Sidebar */}
            {branding.showHeroCarousel && (moviesOn || seriesOn || animeOn) && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-6 items-stretch min-w-0">
                <HeroSpotlight
                  animeOn={animeOn}
                  heroSlides={heroSlides}
                  heroBadgeText={branding.heroBadgeText}
                  featuredBusy={featuredBusy}
                  featuredError={featuredError}
                  openingId={openingId}
                  onRetry={() => void loadFeatured2026()}
                  onNavigateToTitle={navigateToTitle}
                />

              {/* Popular 2026 Anime Top 30 Sidebar */}
              {animeOn && (
                <aside className="xmas-frost-rim relative lg:col-span-4 w-full min-w-0 rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-4 flex flex-col">
                  <HollyCornerAccent
                    position="top-right"
                    className="w-10 h-8 sm:w-12 sm:h-10 absolute -top-2 -right-2 z-10 opacity-90"
                  />
                  <div className="flex items-center justify-between gap-2 pb-2 sm:pb-3 border-b border-subtle">
                    <div>
                      <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
                        2026 Ranked
                      </p>
                      <h2 className="font-display text-sm sm:text-lg font-bold text-primary">
                        Popular 2026 Anime
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSearchParams({ category: 'Anime' })}
                      className="text-[10.5px] sm:text-xs font-semibold text-accent hover:text-accent/80 cursor-pointer"
                    >
                      See all
                    </button>
                  </div>

                  <div className="mt-2 sm:mt-3 space-y-1 sm:space-y-1.5 overflow-y-auto max-h-[240px] sm:max-h-[340px] lg:max-h-[340px] pr-1">
                    {featuredBusy && topAnimeSidebar.length === 0 ? (
                      Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-11 sm:h-14 rounded-lg sm:rounded-xl bg-elevated/60" />
                      ))
                    ) : (
                      topAnimeSidebar.map((item, idx) => (
                        <button
                          key={item.titleId}
                          type="button"
                          onClick={() => void navigateToTitle(item)}
                          className="w-full min-h-[42px] sm:min-h-[54px] flex items-center gap-2 sm:gap-3 p-1.5 sm:p-2 rounded-lg sm:rounded-xl hover:bg-elevated border border-transparent hover:border-strong text-left transition-colors cursor-pointer group"
                        >
                          <span className="font-mono text-xs sm:text-sm font-semibold tabular-nums w-5 sm:w-6 text-center text-accent">
                            {idx + 1}
                          </span>
                          <MediaImage
                            src={item.poster}
                            alt={item.name}
                            fallbackText={item.name}
                            className="w-8 h-10 sm:w-10 sm:h-12 rounded-md sm:rounded-lg object-cover shrink-0 bg-elevated"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-primary truncate group-hover:text-accent transition-colors">
                              {item.name}
                            </p>
                            <p className="text-[10px] sm:text-xs text-muted truncate tabular-nums">
                              {[item.year, item.genres.split(', ').slice(0, 2).join(', ')]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </aside>
              )}
            </section>
            )}

            {/* Watch History Shelf (when non-empty) */}
            {visibleHistory.length > 0 && (
              <section className="space-y-2 sm:space-y-4">
                <div className="flex items-center justify-between gap-2 sm:gap-3">
                  <div>
                    <p className="text-[9px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                      Resume Watching
                    </p>
                    <h2 className="font-display text-sm sm:text-xl md:text-2xl font-bold text-primary">
                      Watch history
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setSearchParams({ view: 'history' })}
                      className="text-[10.5px] sm:text-xs font-semibold text-accent hover:text-accent/80 cursor-pointer whitespace-nowrap"
                    >
                      View all
                    </button>
                    <button
                      type="button"
                      onClick={() => void clearWatchHistory()}
                      className="inline-flex items-center gap-1 min-h-[26px] sm:min-h-[36px] px-2 sm:px-3 rounded-md sm:rounded-lg bg-surface border border-subtle text-[10px] sm:text-xs font-medium text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                      Clear
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 sm:gap-3.5 overflow-x-auto pb-2 no-scrollbar">
                  {visibleHistory.slice(0, 12).map((entry) => {
                    const asItem: CatalogItem = {
                      titleId: entry.titleId,
                      category: entry.category,
                      externalId: entry.externalId,
                      name: entry.name,
                      poster: entry.poster,
                      backdrop: entry.backdrop,
                      year: entry.year,
                      synopsis: entry.synopsis,
                      genres: entry.genres,
                      embedBase: entry.embedBase,
                    };
                    return (
                      <button
                        key={entry.titleId}
                        type="button"
                        onClick={() => void navigateToTitle(asItem, true)}
                        className="w-24 sm:w-32 md:w-40 shrink-0 text-left group cursor-pointer"
                      >
                        <div className="relative aspect-[2/3] rounded-lg sm:rounded-xl overflow-hidden bg-surface border border-subtle group-hover:border-accent/70 transition-colors">
                          <MediaImage
                            src={entry.poster}
                            alt={entry.name}
                            fallbackText={entry.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs md:text-sm font-semibold leading-snug text-primary truncate group-hover:text-accent">
                          {entry.name}
                        </p>
                        <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-muted">
                          {entry.category === 'Movies'
                            ? 'Movie'
                            : `S${entry.season} · E${entry.episode}`}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Featured 2026 Anime */}
            {animeOn && (
              <>
                <FestiveSectionDivider />
                <Featured2026Section
                  eyebrow="2026 Releases"
                  title="Featured 2026 Anime"
                  items={playableAnime2026}
                  busy={featuredBusy && playableAnime2026.length === 0}
                  onBrowseAll={handleBrowseAllAnime}
                  onRetry={() => void loadFeatured2026()}
                  onSelect={handleSelectTitle}
                />
              </>
            )}

            {/* Featured 2026 Movies + Regional Korean/Thai/Chinese Movies */}
            {moviesOn && (
              <>
                <FestiveSectionDivider />
                <Featured2026Section
                eyebrow={
                  homeMovieRegion === 'kr'
                    ? 'Korean Cinema'
                    : homeMovieRegion === 'th'
                      ? 'Thai Cinema'
                      : homeMovieRegion === 'cn'
                        ? 'Chinese Cinema'
                        : '2026 Cinema'
                }
                title={
                  homeMovieRegion === 'kr'
                    ? 'Korean Movies'
                    : homeMovieRegion === 'th'
                      ? 'Thai Movies'
                      : homeMovieRegion === 'cn'
                        ? 'Chinese Movies'
                        : 'Featured 2026 Movies'
                }
                items={homeMovieRegion ? homeMovieRegionalItems : playableMovies2026}
                busy={
                  homeMovieRegion
                    ? homeMovieRegionBusy
                    : featuredBusy && playableMovies2026.length === 0
                }
                emptyMessage={homeMovieRegion ? homeMovieRegionError : undefined}
                filterBar={
                  <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-1">
                    {REGIONAL_DRAMA_OPTIONS.map((opt) => (
                      <button
                        key={`hm_${opt.label}`}
                        type="button"
                        onClick={() => setHomeMovieRegion(opt.value)}
                        className={`min-h-[24px] sm:min-h-[34px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          homeMovieRegion === opt.value
                            ? 'bg-accent border-accent text-accent-contrast'
                            : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>
                }
                onBrowseAll={handleBrowseAllMovies}
                onRetry={() =>
                  homeMovieRegion
                    ? setHomeMovieRegionNonce((n) => n + 1)
                    : void loadFeatured2026()
                }
                onSelect={handleSelectTitle}
              />
              </>
            )}

            <AdPlacementSlot placement="home_inline" />

            {/* Featured 2026 TV Series + Regional Korean/Thai/Chinese Dramas */}
            {seriesOn && (
              <>
                <FestiveSectionDivider />
                <div className="space-y-3 sm:space-y-5">
                <Featured2026Section
                  eyebrow={
                    homeSeriesRegion === 'kr'
                      ? 'K-Drama Series'
                      : homeSeriesRegion === 'th'
                        ? 'Lakorn & Thai Series'
                        : homeSeriesRegion === 'cn'
                          ? 'C-Drama Series'
                          : '2026 Television'
                  }
                  title={
                    homeSeriesRegion === 'kr'
                      ? 'Korean TV Dramas'
                      : homeSeriesRegion === 'th'
                        ? 'Thai TV Dramas'
                        : homeSeriesRegion === 'cn'
                          ? 'Chinese TV Dramas'
                          : 'Featured 2026 TV Series'
                  }
                  items={homeSeriesRegion ? homeSeriesRegionalItems : playableSeries2026}
                  busy={
                    homeSeriesRegion
                      ? homeSeriesRegionBusy
                      : featuredBusy && playableSeries2026.length === 0
                  }
                  emptyMessage={homeSeriesRegion ? homeSeriesRegionError : undefined}
                  filterBar={
                    <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-1">
                      {REGIONAL_DRAMA_OPTIONS.map((opt) => (
                        <button
                          key={`hs_${opt.label}`}
                          type="button"
                          onClick={() => setHomeSeriesRegion(opt.value)}
                          className={`min-h-[24px] sm:min-h-[34px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                            homeSeriesRegion === opt.value
                              ? 'bg-accent border-accent text-accent-contrast'
                              : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      ))}
                    </div>
                  }
                  onBrowseAll={handleBrowseAllSeries}
                  onRetry={() =>
                    homeSeriesRegion
                      ? setHomeSeriesRegionNonce((n) => n + 1)
                      : void loadFeatured2026()
                  }
                  onSelect={handleSelectTitle}
                />
              </div>
              </>
            )}

            {/* Featured AI Dramas */}
            {aiDramasOn && (
              <>
                <FestiveSectionDivider />
                {(dramasBusy || featuredDramas.length > 0 || dramaConfigured !== false) ? (
                <Featured2026Section
                  eyebrow="Short & Vertical Series"
                  title="Featured AI Dramas"
                  items={filteredHomeDramas}
                  busy={dramasBusy && featuredDramas.length === 0}
                  emptyMessage={dramasError || 'No AI Dramas matched that filter.'}
                  filterBar={
                    <div className="space-y-1 sm:space-y-2">
                      <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-1">
                        {DRAMA_COLLECTIONS.map((col) => (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => {
                              setDramaCollection(col.id);
                              setHomeDramaFilter('All');
                            }}
                            className={`min-h-[24px] sm:min-h-[34px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                              dramaCollection === col.id
                                ? 'bg-accent border-accent text-accent-contrast'
                                : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                            }`}
                          >
                            {col.label}
                          </button>
                        ))}
                      </div>
                      {featuredDramas.length > 0 && (
                        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-1">
                          {[
                            { key: 'All', label: 'All' },
                            { key: 'Most Viewed', label: 'Most Viewed' },
                            { key: 'Romance & Marriage', label: 'Romance' },
                            { key: 'Billionaire & CEO', label: 'Billionaire & CEO' },
                            { key: 'Revenge & Secrets', label: 'Revenge' },
                            { key: 'Family & Youth', label: 'Family' },
                          ].map((chip) => (
                            <button
                              key={chip.key}
                              type="button"
                              onClick={() => setHomeDramaFilter(chip.key)}
                              className={`min-h-[22px] sm:min-h-[32px] px-1.5 sm:px-2.5 rounded-md sm:rounded-xl border text-[9.5px] sm:text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                homeDramaFilter === chip.key
                                  ? 'bg-accent/20 border-accent text-accent'
                                  : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                              }`}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  }
                  onBrowseAll={handleBrowseAllDramas}
                  onRetry={() => void loadFeaturedDramas()}
                  onSelect={handleSelectTitle}
                />
              ) : (
                <section className="space-y-3 sm:space-y-4">
                  <div className="flex items-start sm:items-end justify-between gap-2.5 sm:gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                        Short &amp; Vertical Series
                      </p>
                      <h2 className="font-display text-lg sm:text-xl md:text-2xl font-bold text-primary">
                        Featured AI Dramas
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSearchParams({ category: 'AI Dramas' })}
                      className="min-h-[30px] sm:min-h-[40px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-surface border border-subtle hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      Browse all
                    </button>
                  </div>
                  <div
                    data-nosnippet
                    className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                  >
                    <p className="text-xs sm:text-sm text-secondary">
                      {dramasError || 'AI Dramas are temporarily unavailable.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadFeaturedDramas()}
                      className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer shrink-0 self-start sm:self-auto"
                    >
                      Retry
                    </button>
                  </div>
                </section>
              )}
              </>
            )}

            {enabledCategories.length === 0 && (
              <div
                data-nosnippet
                className="rounded-2xl bg-surface border border-subtle p-10 text-center space-y-2"
              >
                <p className="font-display text-lg font-bold text-primary">
                  Catalog categories are currently turned off
                </p>
                <p className="text-sm text-secondary">
                  The app owner has temporarily disabled all catalog categories. Please check back later.
                </p>
              </div>
            )}

            {enabledCategories.length > 0 && (
              <section className="pt-2 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                    <Layers className="w-3.5 h-3.5" />
                    <span>Explore Curated Lineups</span>
                  </div>
                  <Link
                    to="/collections"
                    className="text-xs font-semibold text-secondary hover:text-accent transition-colors"
                  >
                    View all collections
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {CURATED_COLLECTIONS.filter((c) => isCategoryEnabled(c.category)).map((col) => (
                    <Link
                      key={col.slug}
                      to={`/collections/${col.slug}`}
                      className="min-h-[34px] px-3.5 rounded-xl bg-surface border border-subtle hover:border-accent/60 text-xs font-semibold text-secondary hover:text-primary inline-flex items-center transition-colors"
                    >
                      {col.title}
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <SupportFooter />
    </div>
  );
}

const HeroSpotlight = memo(function HeroSpotlight({
  animeOn,
  heroSlides,
  heroBadgeText,
  featuredBusy,
  featuredError,
  openingId,
  onRetry,
  onNavigateToTitle,
}: {
  animeOn: boolean;
  heroSlides: CatalogItem[];
  heroBadgeText: string;
  featuredBusy: boolean;
  featuredError: string;
  openingId: string | null;
  onRetry: () => void;
  onNavigateToTitle: (item: CatalogItem, toWatch?: boolean) => Promise<void>;
}) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [paused, setPaused] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      : false
  );
  const [heroHovered, setHeroHovered] = useState(false);

  useEffect(() => {
    if (heroIndex >= heroSlides.length && heroSlides.length > 0) {
      setHeroIndex(0);
    }
  }, [heroIndex, heroSlides.length]);

  useEffect(() => {
    if (paused || heroHovered || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((i) => (i + 1) % heroSlides.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paused, heroHovered, heroSlides.length]);

  const activeSlide = heroSlides[heroIndex] || heroSlides[0] || null;

  return (
    <div
      className={`xmas-hero-frame ${
        animeOn ? 'lg:col-span-8' : 'lg:col-span-12'
      } relative w-full min-w-0 rounded-xl sm:rounded-2xl overflow-hidden bg-surface border border-subtle min-h-[210px] sm:h-[360px] md:h-[400px] lg:h-[420px] flex flex-col justify-end`}
      onMouseEnter={() => setHeroHovered(true)}
      onMouseLeave={() => setHeroHovered(false)}
    >
      <HollyCornerAccent
        position="top-left"
        className="w-12 h-10 sm:w-16 sm:h-12 absolute top-0 left-0 z-20 opacity-95"
      />
      {activeSlide ? (
        <>
          {activeSlide.backdrop && activeSlide.backdrop !== activeSlide.poster ? (
            <MediaImage
              src={activeSlide.backdrop}
              alt={activeSlide.name}
              fallbackText={activeSlide.name}
              priority
              className="absolute inset-0 w-full h-full object-cover object-center opacity-75 transition-opacity duration-500"
            />
          ) : (
            <div
              className="absolute inset-0 flex items-center justify-end pr-8 md:pr-12 pointer-events-none"
              style={{
                background:
                  'radial-gradient(ellipse at top right, rgba(var(--brand-accent-rgb), 0.22), var(--brand-surface) 60%, var(--brand-canvas) 100%)',
              }}
            >
              <div className="hidden sm:block w-44 md:w-52 aspect-[2/3] rounded-xl overflow-hidden border border-strong shadow-2xl">
                <MediaImage
                  src={activeSlide.poster}
                  alt={activeSlide.name}
                  fallbackText={activeSlide.name}
                  priority
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/60 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-canvas/95 via-canvas/55 to-transparent" />

          <div className="absolute top-2 right-2 sm:top-4 sm:right-4 z-10 flex items-center gap-1 sm:gap-2">
            <span className="px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-canvas/85 border border-strong font-mono text-[9.5px] sm:text-xs tabular-nums text-secondary">
              {heroIndex + 1} / {heroSlides.length}
            </span>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume rotation' : 'Pause rotation'}
              className="h-6 w-6 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-md sm:rounded-lg bg-canvas/85 border border-strong text-primary hover:border-accent cursor-pointer"
            >
              {paused ? (
                <Play className="w-3 h-3 sm:w-4 sm:h-4" />
              ) : (
                <Pause className="w-3 h-3 sm:w-4 sm:h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setHeroIndex((i) => (i - 1 + heroSlides.length) % heroSlides.length)
              }
              aria-label="Previous featured title"
              className="h-6 w-6 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-md sm:rounded-lg bg-canvas/85 border border-strong text-primary hover:border-accent cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3 sm:w-4 sm:h-4" />
            </button>
            <button
              type="button"
              onClick={() => setHeroIndex((i) => (i + 1) % heroSlides.length)}
              aria-label="Next featured title"
              className="h-6 w-6 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-md sm:rounded-lg bg-canvas/85 border border-strong text-primary hover:border-accent cursor-pointer"
            >
              <ChevronRight className="w-3 h-3 sm:w-4 sm:h-4" />
            </button>
          </div>

          <div className="relative z-10 w-full min-w-0 pt-10 sm:pt-10 p-3 sm:p-6 md:p-8 max-w-2xl space-y-1 sm:space-y-3">
            <p className="text-[9.5px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-accent truncate">
              {heroBadgeText || '2026 Featured'} · {activeSlide.category}
            </p>
            <h1 className="font-display text-base sm:text-3xl md:text-4xl font-extrabold tracking-tight text-primary leading-[1.1] break-words">
              {activeSlide.name}
            </h1>
            <p className="text-[10px] sm:text-xs md:text-sm text-secondary tabular-nums break-words">
              {[
                activeSlide.category,
                activeSlide.year,
                activeSlide.genres.split(', ').slice(0, 3).join(', '),
                activeSlide.rating !== 'Not yet rated' ? activeSlide.rating : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-[11px] sm:text-sm text-secondary line-clamp-2 sm:line-clamp-3 leading-relaxed break-words">
              {activeSlide.synopsis}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 pt-1 sm:pt-2">
              <button
                type="button"
                disabled={openingId === activeSlide.titleId}
                onClick={() => void onNavigateToTitle(activeSlide, true)}
                className="inline-flex items-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[46px] px-2.5 sm:px-5 rounded-md sm:rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast font-semibold text-[10px] sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-2.5 h-2.5 sm:w-4 sm:h-4 fill-current" />
                {openingId === activeSlide.titleId ? 'Preparing…' : 'Watch now'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div data-nosnippet className="p-6 sm:p-8 text-center space-y-3">
          <p className="text-xs sm:text-sm text-secondary">
            {featuredBusy
              ? 'Loading 2026 featured anime, movies, and TV series…'
              : featuredError || '2026 featured picks are temporarily unavailable.'}
          </p>
          {!featuredBusy && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[36px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-xs sm:text-sm font-medium text-primary cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
});

const CatalogCard = memo(function CatalogCard({
  item,
  onSelect,
}: {
  item: CatalogItem;
  onSelect: (item: CatalogItem) => void;
}) {
  const subtitle =
    item.category === 'AI Dramas'
      ? [
          'AI Drama',
          item.episodes ? `${item.episodes} Ep` : '',
          item.viewsLabel && item.viewsLabel !== '0' ? `${item.viewsLabel} views` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : [item.category, item.year || '2026', item.genres.split(', ')[0]]
          .filter(Boolean)
          .join(' · ');

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="group w-full min-w-0 text-left rounded-lg sm:rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer"
    >
      <div className="relative aspect-[2/3] rounded-lg sm:rounded-xl overflow-hidden bg-surface border border-subtle group-hover:border-accent/75 transition-colors">
        <MediaImage
          src={item.poster}
          alt={item.name}
          fallbackText={item.name}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
      </div>
      <h3 className="mt-1 sm:mt-2 text-[11px] sm:text-xs md:text-sm font-semibold leading-snug text-primary truncate group-hover:text-accent transition-colors">
        {item.name}
      </h3>
      <p className="text-[10px] sm:text-[11px] text-muted truncate tabular-nums">{subtitle}</p>
    </button>
  );
});

const Featured2026Section = memo(function Featured2026Section({
  eyebrow,
  title,
  items,
  busy,
  emptyMessage,
  filterBar,
  onBrowseAll,
  onRetry,
  onSelect,
}: {
  eyebrow: string;
  title: string;
  items: CatalogItem[];
  busy: boolean;
  emptyMessage?: string;
  filterBar?: React.ReactNode;
  onBrowseAll: () => void;
  onRetry: () => void;
  onSelect: (item: CatalogItem) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const initialLimit = 48;
  const visibleItems = expanded ? items : items.slice(0, initialLimit);

  return (
    <section className="cv-auto min-w-0 space-y-2 sm:space-y-4">
      <div className="flex items-start sm:items-end justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <p className="text-[9px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
            {eyebrow}
          </p>
          <h2 className="font-display text-sm sm:text-xl md:text-2xl font-bold text-primary">
            {title}
            {items.length > 0 && (
              <span className="ml-1.5 sm:ml-2 font-mono text-[10px] sm:text-xs font-normal tabular-nums text-muted whitespace-nowrap">
                {items.length} titles
              </span>
            )}
          </h2>
        </div>

        <button
          type="button"
          onClick={onBrowseAll}
          className="min-h-[26px] sm:min-h-[40px] px-2 sm:px-4 rounded-md sm:rounded-xl bg-surface border border-subtle hover:border-accent/60 text-[10px] sm:text-xs font-semibold text-secondary hover:text-primary cursor-pointer shrink-0 whitespace-nowrap"
        >
          Browse all
        </button>
      </div>

      {filterBar}

      {busy ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3.5">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[2/3] rounded-lg sm:rounded-xl bg-surface border border-subtle"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div
          data-nosnippet
          className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
        >
          <p className="text-xs sm:text-sm text-secondary">
            {emptyMessage || 'Could not load 2026 titles right now.'}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer shrink-0 self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3.5">
            {visibleItems.map((item) => (
              <CatalogCard key={item.titleId} item={item} onSelect={onSelect} />
            ))}
          </div>
          {items.length > initialLimit && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="min-h-[34px] sm:min-h-[42px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-surface border border-subtle hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-primary cursor-pointer"
              >
                {expanded
                  ? 'Show fewer'
                  : `Show all ${items.length} titles (+${items.length - initialLimit} more)`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
});
