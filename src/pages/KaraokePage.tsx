import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Clock,
  Heart,
  History,
  KeyRound,
  ListPlus,
  Loader2,
  Lock,
  Mic2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { KaraokeGenreGrid } from '../components/karaoke/KaraokeGenreGrid';
import { KaraokeQueuePanel } from '../components/karaoke/KaraokeQueuePanel';
import { KaraokeTrackCard } from '../components/karaoke/KaraokeTrackCard';
import { YouTubeKaraokePlayer } from '../components/karaoke/YouTubeKaraokePlayer';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  fetchKaraokeApiStatus,
  fetchRecommendedKaraoke,
  loadCloudKaraokeLibrary,
  loadLocalKaraokeState,
  mergeKaraokeStates,
  saveCloudKaraokeLibrary,
  saveLocalKaraokeState,
  searchKaraokeVideos,
} from '../services/karaokeService';
import {
  getKaraokeGenreById,
  KARAOKE_FILTER_OPTIONS,
  KARAOKE_SEARCH_SUGGESTIONS,
  type KaraokeFilterTag,
  type KaraokeGenreId,
  type KaraokeLibraryState,
  type KaraokeSearchResponse,
  type KaraokeTrack,
} from '../types/karaoke';

type LibraryTab = 'discover' | 'favorites' | 'history';

function KaraokeGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl bg-surface border border-subtle overflow-hidden animate-pulse"
        >
          <div className="w-full aspect-video bg-elevated" />
          <div className="p-3.5 space-y-2.5">
            <div className="h-4 bg-elevated rounded w-4/5" />
            <div className="h-3 bg-elevated rounded w-1/2" />
            <div className="grid grid-cols-3 gap-1.5 pt-2">
              <div className="h-9 bg-elevated rounded-lg" />
              <div className="h-9 bg-elevated rounded-lg" />
              <div className="h-9 bg-elevated rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function KaraokePage() {
  const { user, authReady, openAuthModal } = useAuth();
  const { isKaraokeEnabled, isPublicStreamingEnabled, categoryVisibilityLoaded } = useBranding();
  const uid = user?.uid || null;

  const accessChecking = !categoryVisibilityLoaded || (!isPublicStreamingEnabled && !authReady);
  const requiresLoginForKaraoke =
    categoryVisibilityLoaded && !isPublicStreamingEnabled && authReady && !user;
  const karaokeLocked =
    !categoryVisibilityLoaded || !isKaraokeEnabled || (!isPublicStreamingEnabled && !user);

  // Persistent karaoke state (guest localStorage + signed-in Firestore sync)
  const [library, setLibrary] = useState<KaraokeLibraryState>(() =>
    loadLocalKaraokeState(null)
  );
  const cloudHydratedUidRef = useRef<string | null>(null);
  const cloudSyncTimerRef = useRef<number | null>(null);

  // API configuration & discovery state
  const [apiStatus, setApiStatus] = useState<{
    checked: boolean;
    configured: boolean;
    quotaLimited: boolean;
  }>({ checked: false, configured: true, quotaLimited: false });

  const [activeTab, setActiveTab] = useState<LibraryTab>('discover');
  const [activeGenre, setActiveGenre] = useState<KaraokeGenreId | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<KaraokeFilterTag>('all');

  // Search / genre results
  const [results, setResults] = useState<KaraokeTrack[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<{
    code?: KaraokeSearchResponse['code'];
    message: string;
  } | null>(null);

  // Recommended underneath player
  const [recommended, setRecommended] = useState<KaraokeTrack[]>([]);
  const [loadingRecommended, setLoadingRecommended] = useState(false);

  // Subtle status toast feedback
  const [toast, setToast] = useState<string | null>(null);

  const stageTopRef = useRef<HTMLDivElement>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const recAbortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Hydrate local + cloud karaoke library when auth state settles
  useEffect(() => {
    if (!authReady) return;
    const local = loadLocalKaraokeState(uid);
    setLibrary(local);
    cloudHydratedUidRef.current = null;

    if (!uid || !user?.emailVerified) return;

    let cancelled = false;
    void loadCloudKaraokeLibrary(uid).then((cloud) => {
      if (cancelled) return;
      cloudHydratedUidRef.current = uid;
      if (cloud) {
        setLibrary((prev) => {
          const merged = mergeKaraokeStates(prev, cloud);
          saveLocalKaraokeState(merged, uid);
          return merged;
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, user?.emailVerified]);

  // Persist locally immediately and debounce cloud sync for signed-in verified users
  useEffect(() => {
    if (!authReady) return;
    saveLocalKaraokeState(library, uid);

    if (uid && user?.emailVerified && cloudHydratedUidRef.current === uid) {
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = window.setTimeout(() => {
        void saveCloudKaraokeLibrary(uid, library);
      }, 1500);
    }

    return () => {
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    };
  }, [library, authReady, uid, user?.emailVerified]);

  // Check server-side YouTube API configuration once on mount (0 YouTube quota units)
  useEffect(() => {
    if (karaokeLocked) return;
    let active = true;
    void fetchKaraokeApiStatus().then((status) => {
      if (!active) return;
      setApiStatus({
        checked: true,
        configured: status.configured,
        quotaLimited: status.quotaLimited,
      });
    });
    return () => {
      active = false;
    };
  }, [karaokeLocked]);

  // Cleanup timers and inflight controllers on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
      searchAbortRef.current?.abort();
      recAbortRef.current?.abort();
    };
  }, []);

  const favoriteIds = useMemo(
    () => new Set(library.favorites.map((f) => f.videoId)),
    [library.favorites]
  );

  const queuedIds = useMemo(
    () => new Set(library.queue.map((q) => q.videoId)),
    [library.queue]
  );

  const recordRecentSearch = useCallback((query: string) => {
    const clean = query.trim().slice(0, 100);
    if (clean.length < 2) return;
    setLibrary((prev) => {
      const next = [
        clean,
        ...prev.recentSearches.filter((s) => s.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 12);
      return { ...prev, recentSearches: next };
    });
  }, []);

  const executeKaraokeQuery = useCallback(
    async (opts: {
      query?: string;
      genre?: KaraokeGenreId | null;
      filter?: KaraokeFilterTag;
      pageToken?: string | null;
      append?: boolean;
      recordSearch?: boolean;
    }) => {
      const query = (opts.query ?? '').trim();
      const genre = opts.genre ?? undefined;
      const filterId = opts.filter ?? activeFilter;
      const filterObj = KARAOKE_FILTER_OPTIONS.find((f) => f.id === filterId);

      if (!query && !genre) return;

      const combinedQuery = query
        ? [query, filterObj?.querySuffix].filter(Boolean).join(' ').trim()
        : filterObj?.querySuffix
          ? `${getKaraokeGenreById(genre)?.defaultQuery || ''} ${filterObj.querySuffix}`.trim()
          : '';

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      if (opts.append) {
        setLoadingMore(true);
      } else {
        setLoadingResults(true);
        setSearchError(null);
      }

      if (opts.recordSearch && query) {
        recordRecentSearch(query);
      }

      try {
        const res = await searchKaraokeVideos({
          query: combinedQuery || undefined,
          genre: genre || undefined,
          language: filterObj?.language,
          pageToken: opts.pageToken || undefined,
          maxResults: 12,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        setApiStatus({
          checked: true,
          configured: res.configured,
          quotaLimited: res.code === 'QUOTA_EXCEEDED',
        });

        if (!res.ok) {
          setSearchError({
            code: res.code,
            message: res.message || 'Unable to load karaoke videos right now.',
          });
          if (!opts.append) {
            setResults([]);
            setNextPageToken(null);
          }
          return;
        }

        setSearchError(null);
        setNextPageToken(res.nextPageToken);
        setResults((prev) => {
          if (!opts.append) return res.items;
          const seen = new Set(prev.map((t) => t.videoId));
          return [...prev, ...res.items.filter((t) => !seen.has(t.videoId))];
        });
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setSearchError({
          code: 'UPSTREAM_ERROR',
          message: 'Network error while searching karaoke videos. Please try again.',
        });
      } finally {
        if (!controller.signal.aborted) {
          setLoadingResults(false);
          setLoadingMore(false);
        }
      }
    },
    [activeFilter, recordRecentSearch]
  );

  // Load recommended tracks underneath the player when currentTrack changes (only if API configured & not quota-limited)
  useEffect(() => {
    const current = library.currentTrack;
    if (karaokeLocked || !current || !apiStatus.checked || !apiStatus.configured || apiStatus.quotaLimited) {
      return;
    }

    recAbortRef.current?.abort();
    const controller = new AbortController();
    recAbortRef.current = controller;
    setLoadingRecommended(true);

    void fetchRecommendedKaraoke({
      videoId: current.videoId,
      title: current.title,
      genre: current.genreId || activeGenre || undefined,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.ok) {
          setRecommended(res.items.slice(0, 8));
        } else if (res.code === 'QUOTA_EXCEEDED') {
          setApiStatus((prev) => ({ ...prev, quotaLimited: true }));
        }
      })
      .catch(() => {
        // Ignore abort / transient errors for secondary recommendations
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingRecommended(false);
      });

    return () => {
      controller.abort();
    };
  }, [karaokeLocked, library.currentTrack?.videoId, apiStatus.checked, apiStatus.configured, apiStatus.quotaLimited]);

  // Trigger search on input with generous debounce (700ms) to conserve YouTube API quota
  const handleSearchInputChange = (value: string) => {
    setSearchInput(value);
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);

    const trimmed = value.trim();
    if (!trimmed) {
      setCommittedQuery('');
      return;
    }
    if (trimmed.length < 3) return;

    searchDebounceRef.current = window.setTimeout(() => {
      setActiveTab('discover');
      setActiveGenre(null);
      setCommittedQuery(trimmed);
      void executeKaraokeQuery({ query: trimmed, genre: null, recordSearch: false });
    }, 700);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    const trimmed = searchInput.trim();
    if (!trimmed) return;
    setActiveTab('discover');
    setActiveGenre(null);
    setCommittedQuery(trimmed);
    void executeKaraokeQuery({ query: trimmed, genre: null, recordSearch: true });
  };

  const handleSelectSuggestion = (query: string) => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    setSearchInput(query);
    setCommittedQuery(query);
    setActiveGenre(null);
    setActiveTab('discover');
    void executeKaraokeQuery({ query, genre: null, recordSearch: true });
  };

  const handleSelectGenre = (genreId: KaraokeGenreId) => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    setActiveTab('discover');
    setActiveGenre(genreId);
    setSearchInput('');
    setCommittedQuery('');
    void executeKaraokeQuery({ query: '', genre: genreId, recordSearch: false });
  };

  const handleFilterChange = (filterId: KaraokeFilterTag) => {
    setActiveFilter(filterId);
    if (committedQuery || activeGenre) {
      void executeKaraokeQuery({
        query: committedQuery,
        genre: activeGenre,
        filter: filterId,
        recordSearch: false,
      });
    }
  };

  const handleLoadMore = () => {
    if (!nextPageToken || loadingMore) return;
    void executeKaraokeQuery({
      query: committedQuery,
      genre: activeGenre,
      pageToken: nextPageToken,
      append: true,
    });
  };

  // Playback, Queue, Favorites & History handlers
  const handlePlayNow = useCallback(
    (track: KaraokeTrack) => {
      const now = Date.now();
      const stamped: KaraokeTrack = { ...track, playedAtMs: now };
      setLibrary((prev) => ({
        ...prev,
        currentTrack: stamped,
        history: [stamped, ...prev.history.filter((h) => h.videoId !== track.videoId)].slice(0, 40),
      }));
      stageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },
    []
  );

  const handleAddToQueue = useCallback(
    (track: KaraokeTrack) => {
      setLibrary((prev) => {
        if (!prev.currentTrack) {
          const stamped: KaraokeTrack = { ...track, playedAtMs: Date.now() };
          return {
            ...prev,
            currentTrack: stamped,
            history: [stamped, ...prev.history.filter((h) => h.videoId !== track.videoId)].slice(
              0,
              40
            ),
          };
        }
        return {
          ...prev,
          queue: [...prev.queue, track].slice(0, 60),
        };
      });
      showToast(`Added "${track.title}" to queue`);
    },
    [showToast]
  );

  const handlePlayNext = useCallback(
    (track: KaraokeTrack) => {
      setLibrary((prev) => {
        if (!prev.currentTrack) {
          const stamped: KaraokeTrack = { ...track, playedAtMs: Date.now() };
          return {
            ...prev,
            currentTrack: stamped,
            history: [stamped, ...prev.history.filter((h) => h.videoId !== track.videoId)].slice(
              0,
              40
            ),
          };
        }
        return {
          ...prev,
          queue: [track, ...prev.queue].slice(0, 60),
        };
      });
      showToast(`Queued "${track.title}" to play next`);
    },
    [showToast]
  );

  const handleAdvanceQueue = useCallback(() => {
    setLibrary((prev) => {
      if (prev.queue.length === 0) return prev;
      const [next, ...rest] = prev.queue;
      const stamped: KaraokeTrack = { ...next, playedAtMs: Date.now() };
      return {
        ...prev,
        currentTrack: stamped,
        queue: rest,
        history: [stamped, ...prev.history.filter((h) => h.videoId !== next.videoId)].slice(0, 40),
      };
    });
  }, []);

  const handlePlayFromQueue = useCallback((index: number) => {
    setLibrary((prev) => {
      const target = prev.queue[index];
      if (!target) return prev;
      const stamped: KaraokeTrack = { ...target, playedAtMs: Date.now() };
      const remaining = prev.queue.filter((_, idx) => idx !== index);
      return {
        ...prev,
        currentTrack: stamped,
        queue: remaining,
        history: [stamped, ...prev.history.filter((h) => h.videoId !== target.videoId)].slice(
          0,
          40
        ),
      };
    });
  }, []);

  const handleRemoveFromQueue = useCallback((index: number) => {
    setLibrary((prev) => ({
      ...prev,
      queue: prev.queue.filter((_, idx) => idx !== index),
    }));
  }, []);

  const handleMoveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setLibrary((prev) => {
      if (toIndex < 0 || toIndex >= prev.queue.length || fromIndex === toIndex) return prev;
      const next = [...prev.queue];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...prev, queue: next };
    });
  }, []);

  const handleClearQueue = useCallback(() => {
    setLibrary((prev) => ({ ...prev, queue: [] }));
    showToast('Cleared karaoke queue');
  }, [showToast]);

  const handleToggleFavorite = useCallback(
    (track: KaraokeTrack) => {
      setLibrary((prev) => {
        const exists = prev.favorites.some((f) => f.videoId === track.videoId);
        if (exists) {
          showToast('Removed from karaoke favorites');
          return {
            ...prev,
            favorites: prev.favorites.filter((f) => f.videoId !== track.videoId),
          };
        }
        showToast('Saved to karaoke favorites');
        const stamped: KaraokeTrack = { ...track, savedAtMs: Date.now() };
        return {
          ...prev,
          favorites: [stamped, ...prev.favorites].slice(0, 80),
        };
      });
    },
    [showToast]
  );

  const handleToggleFavoriteGenre = useCallback((genreId: KaraokeGenreId) => {
    setLibrary((prev) => {
      const exists = prev.favoriteGenres.includes(genreId);
      return {
        ...prev,
        favoriteGenres: exists
          ? prev.favoriteGenres.filter((id) => id !== genreId)
          : [...prev.favoriteGenres, genreId].slice(0, 14),
      };
    });
  }, []);

  const handleQueueAllFavorites = useCallback(() => {
    if (library.favorites.length === 0) return;
    setLibrary((prev) => {
      if (!prev.currentTrack) {
        const [first, ...rest] = prev.favorites;
        const stamped = { ...first, playedAtMs: Date.now() };
        return {
          ...prev,
          currentTrack: stamped,
          queue: [...prev.queue, ...rest].slice(0, 60),
          history: [stamped, ...prev.history.filter((h) => h.videoId !== first.videoId)].slice(
            0,
            40
          ),
        };
      }
      return {
        ...prev,
        queue: [...prev.queue, ...prev.favorites].slice(0, 60),
      };
    });
    showToast(`Queued ${library.favorites.length} favorite songs`);
  }, [library.favorites, showToast]);

  const activeGenreObj = getKaraokeGenreById(activeGenre);
  const resultsHeading = committedQuery
    ? `Results for "${committedQuery}"`
    : activeGenreObj
      ? `${activeGenreObj.icon} ${activeGenreObj.label}`
      : 'Pick a Genre or Search Above';

  if (accessChecking) {
    return (
      <div className="min-h-dvh flex flex-col bg-canvas text-primary">
        <Header />
        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 pt-5 pb-24 md:pb-12 flex items-center justify-center">
          <div className="rounded-2xl bg-surface border border-subtle px-6 py-4 inline-flex items-center gap-2.5 text-sm text-secondary">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            <span>Checking access settings…</span>
          </div>
        </main>
        <SupportFooter />
      </div>
    );
  }

  if (!isKaraokeEnabled) {
    return (
      <div className="min-h-dvh flex flex-col bg-canvas text-primary">
        <Header />
        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 pt-5 pb-24 md:pb-12 flex items-center justify-center">
          <div className="w-full max-w-md rounded-2xl bg-surface border border-strong p-6 sm:p-8 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-elevated border border-strong flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-accent" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold text-primary tracking-tight text-balance">
                Karaoke Section Is Currently Off
              </h1>
              <p className="text-sm text-secondary leading-relaxed">
                Only the App Owner can enable Karaoke access for all users.
              </p>
            </div>
            <div className="flex items-center justify-center pt-1">
              <Link
                to="/"
                className="min-h-[44px] px-5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                Back to Home
              </Link>
            </div>
          </div>
        </main>
        <SupportFooter />
      </div>
    );
  }

  if (requiresLoginForKaraoke) {
    return (
      <div className="min-h-dvh flex flex-col bg-canvas text-primary">
        <Header />
        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 pt-5 pb-24 md:pb-12 flex items-center justify-center">
          <div className="w-full max-w-md rounded-2xl bg-surface border border-strong p-6 sm:p-8 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-elevated border border-strong flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-accent" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-primary tracking-tight text-balance">
                Sign in to Access Karaoke
              </h1>
              <p className="text-xs sm:text-sm text-secondary leading-relaxed">
                Public guest streaming is currently turned off by the app owner. Sign in to search
                karaoke tracks, build your sing-along queue, and save favorites.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs sm:text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                Sign in and continue
              </button>
              <Link
                to="/"
                className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary text-xs sm:text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                Back to Home
              </Link>
            </div>
          </div>
        </main>
        <SupportFooter />
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 pt-3 sm:pt-5 pb-20 md:pb-12 space-y-4 sm:space-y-6">
        {/* Page Header + Advanced Search */}
        <section className="space-y-2.5 sm:space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-2 sm:gap-3">
            <div>
              <p className="text-[10px] sm:text-xs font-semibold text-accent inline-flex items-center gap-1 sm:gap-1.5">
                <Mic2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>ZeoStream Karaoke</span>
              </p>
              <h1 className="font-display text-lg sm:text-3xl font-bold text-primary tracking-tight mt-0.5 text-balance">
                Sing Along with On-Screen Lyrics
              </h1>
              <p className="text-[11px] sm:text-sm text-secondary mt-0.5 sm:mt-1 max-w-2xl">
                Search official YouTube karaoke tracks by song, artist, language, or vocal key,
                build your sing-along queue, and save favorites.
              </p>
            </div>

            {/* Section View Tabs */}
            <div
              role="tablist"
              aria-label="Karaoke views"
              className="inline-flex items-center gap-0.5 sm:gap-1 p-0.5 sm:p-1 rounded-lg sm:rounded-xl bg-surface border border-subtle self-start md:self-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'discover'}
                onClick={() => setActiveTab('discover')}
                className={`min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg text-[10px] sm:text-sm font-medium inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'discover'
                    ? 'bg-elevated text-accent'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <Sparkles className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                <span>Discover</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'favorites'}
                onClick={() => setActiveTab('favorites')}
                className={`min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg text-[10px] sm:text-sm font-medium inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'favorites'
                    ? 'bg-elevated text-accent'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <Heart className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                <span>Favorites</span>
                <span className="font-mono text-[9.5px] sm:text-[11px] text-muted tabular-nums">
                  {library.favorites.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'history'}
                onClick={() => setActiveTab('history')}
                className={`min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg text-[10px] sm:text-sm font-medium inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'history'
                    ? 'bg-elevated text-accent'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <History className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                <span>History</span>
                <span className="font-mono text-[9.5px] sm:text-[11px] text-muted tabular-nums">
                  {library.history.length}
                </span>
              </button>
            </div>
          </div>

          {/* Search Form */}
          <form onSubmit={handleSearchSubmit} className="space-y-2 sm:space-y-3">
            <div className="relative flex items-center gap-1.5 sm:gap-2">
              <div className="relative flex-1">
                <Search className="w-3 h-3 sm:w-4 sm:h-4 text-muted absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => handleSearchInputChange(e.target.value)}
                  placeholder='Search song, artist, or style (e.g. "A Thousand Years karaoke", "OPM karaoke female")…'
                  aria-label="Search karaoke songs"
                  className="w-full h-8 sm:h-12 pl-7 sm:pl-10 pr-7 sm:pr-10 rounded-lg sm:rounded-xl bg-surface border border-strong text-[11px] sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent transition-colors"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setCommittedQuery('');
                    }}
                    aria-label="Clear karaoke search"
                    className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-muted hover:text-primary cursor-pointer"
                  >
                    <X className="w-3 h-3 sm:w-4 sm:h-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!searchInput.trim() || loadingResults}
                className="h-8 sm:h-12 px-2.5 sm:px-5 rounded-lg sm:rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast font-semibold text-[11px] sm:text-sm inline-flex items-center justify-center gap-1 sm:gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loadingResults ? (
                  <Loader2 className="w-3 h-3 sm:w-4 sm:h-4 animate-spin" />
                ) : (
                  <Search className="w-3 h-3 sm:w-4 sm:h-4" />
                )}
                <span>Search</span>
              </button>
            </div>

            {/* Style / Language Filter Controls */}
            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {KARAOKE_FILTER_OPTIONS.map((opt) => {
                const isSelected = activeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFilterChange(opt.id)}
                    aria-pressed={isSelected}
                    className={`min-h-[24px] sm:min-h-[34px] px-2 sm:px-3 rounded-md sm:rounded-lg border text-[9.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-accent text-accent-contrast border-accent'
                        : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-strong'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Suggestions & Recently Searched */}
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs">
              <span className="text-muted mr-0.5 sm:mr-1">Try:</span>
              {KARAOKE_SEARCH_SUGGESTIONS.slice(0, 5).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => handleSelectSuggestion(suggestion)}
                  className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-surface border border-subtle text-secondary hover:text-accent hover:border-accent/50 transition-colors cursor-pointer"
                >
                  {suggestion}
                </button>
              ))}
              {library.recentSearches.length > 0 && (
                <>
                  <span className="text-muted mx-0.5 sm:mx-1" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-muted">Recent:</span>
                  {library.recentSearches.slice(0, 4).map((recent) => (
                    <button
                      key={recent}
                      type="button"
                      onClick={() => handleSelectSuggestion(recent)}
                      className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-elevated border border-subtle text-primary hover:border-accent/60 transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Clock className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-muted" />
                      <span>{recent}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setLibrary((prev) => ({ ...prev, recentSearches: [] }))
                    }
                    className="px-1.5 py-0.5 sm:px-2 sm:py-1 text-[10px] sm:text-[11px] text-muted hover:text-cta transition-colors cursor-pointer"
                  >
                    Clear recent
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Server Configuration Notice when YOUTUBE_API_KEY is not configured */}
          {apiStatus.checked && !apiStatus.configured && (
            <div className="rounded-xl sm:rounded-2xl bg-surface border border-amber-500/40 p-3 sm:p-5 flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-3.5">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
              </div>
              <div className="space-y-1 sm:space-y-1.5 min-w-0">
                <h2 className="font-display text-xs sm:text-base font-bold text-primary">
                  YouTube Data API v3 Key Required for Live Search
                </h2>
                <p className="text-[11px] sm:text-sm text-secondary leading-relaxed">
                  The server environment variable <code className="font-mono text-accent">YOUTUBE_API_KEY</code> is
                  not configured yet. Add a Google Cloud YouTube Data API v3 key to your server
                  environment (never prefixed with <code className="font-mono">VITE_</code>) and
                  restart the server to enable live karaoke search and multi-genre discovery. Your
                  Queue, Favorites, and History stay ready to play any saved tracks.
                </p>
              </div>
            </div>
          )}

          {/* Quota Exhaustion Notice */}
          {apiStatus.quotaLimited && apiStatus.configured && (
            <div className="rounded-xl sm:rounded-2xl bg-surface border border-cta/40 p-3 sm:p-4 flex items-start gap-2.5 sm:gap-3">
              <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 text-cta shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-display text-xs sm:text-sm font-bold text-primary">
                  Daily YouTube Search Quota Reached
                </p>
                <p className="text-[11px] sm:text-sm text-secondary">
                  New YouTube searches are temporarily paused until quota resets. You can continue
                  singing from your Queue, Favorites, and Recently Played songs below.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Premium Karaoke Stage: 16:9 Player (Left) + Song Queue (Right on Desktop, Collapsible on Mobile) */}
        <section
          ref={stageTopRef}
          aria-label="Karaoke player and song queue"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
        >
          <div className="lg:col-span-8 min-w-0">
            <YouTubeKaraokePlayer
              track={library.currentTrack}
              hasNext={library.queue.length > 0}
              nextTrackTitle={library.queue[0]?.title}
              isFavorite={Boolean(
                library.currentTrack && favoriteIds.has(library.currentTrack.videoId)
              )}
              onToggleFavorite={handleToggleFavorite}
              onEnded={handleAdvanceQueue}
              onSkipNext={handleAdvanceQueue}
            />
          </div>

          <div className="lg:col-span-4 min-w-0">
            <KaraokeQueuePanel
              currentTrack={library.currentTrack}
              queue={library.queue}
              onPlayFromQueue={handlePlayFromQueue}
              onRemoveFromQueue={handleRemoveFromQueue}
              onMoveQueueItem={handleMoveQueueItem}
              onClearQueue={handleClearQueue}
            />
          </div>
        </section>

        {/* Continue Listening Strip when user has history and no active video */}
        {!library.currentTrack && library.history.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                Continue Singing
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className="text-xs font-medium text-accent hover:text-accent-hover cursor-pointer"
              >
                View all history
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {library.history.slice(0, 4).map((track) => (
                <KaraokeTrackCard
                  key={`continue-${track.videoId}`}
                  track={track}
                  isPlaying={false}
                  isFavorite={favoriteIds.has(track.videoId)}
                  isQueued={queuedIds.has(track.videoId)}
                  onPlayNow={handlePlayNow}
                  onPlayNext={handlePlayNext}
                  onAddToQueue={handleAddToQueue}
                  onToggleFavorite={handleToggleFavorite}
                />
              ))}
            </div>
          </section>
        )}

        {/* Recommended Karaoke Videos Underneath Player */}
        {library.currentTrack && (loadingRecommended || recommended.length > 0) && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                  Recommended Next Songs
                </h2>
                <p className="text-xs text-muted">
                  Related karaoke tracks based on what you are singing now
                </p>
              </div>
            </div>

            {loadingRecommended ? (
              <KaraokeGridSkeleton count={4} />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {recommended.map((track) => (
                  <KaraokeTrackCard
                    key={`rec-${track.videoId}`}
                    track={track}
                    isPlaying={library.currentTrack?.videoId === track.videoId}
                    isFavorite={favoriteIds.has(track.videoId)}
                    isQueued={queuedIds.has(track.videoId)}
                    onPlayNow={handlePlayNow}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Main Content Area: Discover / Favorites / History */}
        {activeTab === 'discover' && (
          <div className="space-y-6">
            <KaraokeGenreGrid
              activeGenre={activeGenre}
              favoriteGenres={library.favoriteGenres}
              onSelectGenre={handleSelectGenre}
              onToggleFavoriteGenre={handleToggleFavoriteGenre}
            />

            {/* Results Area */}
            <section aria-label="Karaoke results" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
                    {resultsHeading}
                  </h2>
                  {activeGenreObj && !committedQuery && (
                    <p className="text-xs text-muted mt-0.5">{activeGenreObj.description}</p>
                  )}
                </div>

                {(committedQuery || activeGenre) && !loadingResults && (
                  <button
                    type="button"
                    onClick={() =>
                      void executeKaraokeQuery({
                        query: committedQuery,
                        genre: activeGenre,
                        recordSearch: false,
                      })
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-surface border border-subtle hover:border-strong text-xs font-medium text-secondary hover:text-primary inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                )}
              </div>

              {loadingResults ? (
                <KaraokeGridSkeleton count={8} />
              ) : searchError ? (
                <div className="rounded-2xl bg-surface border border-subtle p-8 text-center space-y-3">
                  <AlertCircle className="w-8 h-8 text-cta mx-auto" />
                  <h3 className="font-display text-base font-bold text-primary">
                    {searchError.code === 'MISSING_API_KEY'
                      ? 'YouTube API Key Not Configured'
                      : searchError.code === 'QUOTA_EXCEEDED'
                        ? 'Daily Search Limit Reached'
                        : 'Could Not Load Karaoke Results'}
                  </h3>
                  <p className="text-xs sm:text-sm text-secondary max-w-lg mx-auto leading-relaxed">
                    {searchError.message}
                  </p>
                  {searchError.code !== 'MISSING_API_KEY' && searchError.code !== 'QUOTA_EXCEEDED' && (
                    <button
                      type="button"
                      onClick={() =>
                        void executeKaraokeQuery({
                          query: committedQuery,
                          genre: activeGenre,
                        })
                      }
                      className="min-h-[40px] px-4 rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Try Again</span>
                    </button>
                  )}
                </div>
              ) : results.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {results.map((track) => (
                      <KaraokeTrackCard
                        key={track.videoId}
                        track={track}
                        isPlaying={library.currentTrack?.videoId === track.videoId}
                        isFavorite={favoriteIds.has(track.videoId)}
                        isQueued={queuedIds.has(track.videoId)}
                        onPlayNow={handlePlayNow}
                        onPlayNext={handlePlayNext}
                        onAddToQueue={handleAddToQueue}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </div>

                  {nextPageToken && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={handleLoadMore}
                        disabled={loadingMore}
                        className="min-h-[44px] px-6 rounded-xl bg-surface border border-strong hover:border-accent text-sm font-semibold text-primary inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {loadingMore ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Loading more songs…</span>
                          </>
                        ) : (
                          <span>Load More Karaoke Songs</span>
                        )}
                      </button>
                    </div>
                  )}
                </>
              ) : committedQuery || activeGenre ? (
                <div className="rounded-2xl bg-surface border border-subtle p-10 text-center space-y-2">
                  <Mic2 className="w-8 h-8 text-muted mx-auto" />
                  <h3 className="font-display text-base font-semibold text-primary">
                    No Embeddable Karaoke Videos Found
                  </h3>
                  <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
                    Try another song title, artist name, or switch the vocal-key/language filter
                    back to &ldquo;All styles&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-surface border border-subtle p-8 sm:p-10 text-center space-y-3">
                  <Mic2 className="w-8 h-8 text-accent mx-auto" />
                  <h3 className="font-display text-base sm:text-lg font-bold text-primary">
                    Ready to Sing? Choose a Genre or Search Any Song
                  </h3>
                  <p className="text-xs sm:text-sm text-secondary max-w-lg mx-auto">
                    Genres load on demand to keep searches fast and conserve YouTube API quota.
                    Click any genre card above—such as OPM / Filipino Karaoke, K-pop, or Trending—or
                    type a song title into the search bar.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleSelectGenre('trending')}
                      className="min-h-[40px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      🔥 Load Trending Karaoke
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectGenre('opm')}
                      className="min-h-[40px] px-4 rounded-xl bg-elevated border border-strong hover:border-accent text-primary text-xs sm:text-sm font-medium cursor-pointer"
                    >
                      🇵🇭 Load OPM Karaoke
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'favorites' && (
          <section aria-label="Favorite karaoke songs" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
                  Favorite Karaoke Songs
                </h2>
                <p className="text-xs text-muted">
                  {user?.emailVerified
                    ? 'Synced to your ZeoStream account and saved locally for instant playback.'
                    : 'Saved on this device. Sign in to sync favorites across devices.'}
                </p>
              </div>
              {library.favorites.length > 0 && (
                <button
                  type="button"
                  onClick={handleQueueAllFavorites}
                  className="min-h-[40px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <ListPlus className="w-4 h-4" />
                  <span>Queue All Favorites</span>
                </button>
              )}
            </div>

            {library.favorites.length === 0 ? (
              <div className="rounded-2xl bg-surface border border-subtle p-10 text-center space-y-2">
                <Heart className="w-8 h-8 text-muted mx-auto" />
                <h3 className="font-display text-base font-semibold text-primary">
                  No Favorite Songs Yet
                </h3>
                <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
                  Tap the heart icon on any karaoke song card or player bar to build your personal
                  go-to karaoke songbook.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {library.favorites.map((track) => (
                  <KaraokeTrackCard
                    key={`fav-${track.videoId}`}
                    track={track}
                    isPlaying={library.currentTrack?.videoId === track.videoId}
                    isFavorite={true}
                    isQueued={queuedIds.has(track.videoId)}
                    onPlayNow={handlePlayNow}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'history' && (
          <section aria-label="Recently played karaoke songs" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
                  Recently Played
                </h2>
                <p className="text-xs text-muted">
                  Pick up where you left off—even when search quota is paused.
                </p>
              </div>

              {library.history.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePlayNow(library.history[0])}
                    className="min-h-[38px] px-3.5 rounded-xl bg-accent text-accent-contrast text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Resume Latest</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLibrary((prev) => ({ ...prev, history: [] }));
                      showToast('Cleared playback history');
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-surface border border-subtle hover:border-cta/50 text-xs font-medium text-secondary hover:text-cta inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear History</span>
                  </button>
                </div>
              )}
            </div>

            {library.history.length === 0 ? (
              <div className="rounded-2xl bg-surface border border-subtle p-10 text-center space-y-2">
                <History className="w-8 h-8 text-muted mx-auto" />
                <h3 className="font-display text-base font-semibold text-primary">
                  No Playback History Yet
                </h3>
                <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
                  Songs you sing will appear here automatically so you can replay them anytime.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {library.history.map((track) => (
                  <KaraokeTrackCard
                    key={`hist-${track.videoId}`}
                    track={track}
                    isPlaying={library.currentTrack?.videoId === track.videoId}
                    isFavorite={favoriteIds.has(track.videoId)}
                    isQueued={queuedIds.has(track.videoId)}
                    onPlayNow={handlePlayNow}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Subtle Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-6 right-4 z-50 px-4 py-2.5 rounded-xl bg-elevated border border-accent/50 text-xs sm:text-sm font-medium text-primary shadow-xl max-w-[calc(100vw-2rem)] truncate"
        >
          {toast}
        </div>
      )}

      <SupportFooter />
    </div>
  );
}
