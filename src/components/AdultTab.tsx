import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Film,
  Loader2,
  Lock,
  LogIn,
  Play,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldCheck,
  SkipForward,
  Star,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  cancelAdultAccessRequest,
  submitAdultAccessRequest,
  subscribeMyAdultAccessRequest,
} from '../services/adultAccess';
import {
  fetchAdultFilms,
  fetchAdultVideos,
  formatAdultViews,
  getAvailableAdultFilmServers,
  parseAdultKeywords,
  prepareAdultFilmPlayback,
  sanitizeEpornerHttpsUrl,
} from '../services/adultService';
import { SERVER_LABELS } from '../services/playback';
import type { AdultAccessRequest, ServerKey } from '../types/anime';
import {
  ADULT_CATEGORY_PILLS,
  ADULT_SORT_OPTIONS,
  type AdultFilmCategory,
  type AdultMediaKind,
  type AdultSortOrder,
  type AdultVideoItem,
} from '../types/adult';

interface AdultTabProps {
  onCancelBack: () => void;
}

function AdultGridSkeleton({
  count = 12,
  mode = 'clip',
}: {
  count?: number;
  mode?: AdultMediaKind;
}) {
  if (mode === 'film') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3.5">
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl sm:rounded-2xl bg-surface border border-subtle overflow-hidden animate-pulse"
          >
            <div className="w-full aspect-[2/3] bg-elevated" />
            <div className="p-2 sm:p-3 space-y-1.5">
              <div className="h-3.5 bg-elevated rounded w-11/12" />
              <div className="h-2.5 bg-elevated rounded w-2/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl sm:rounded-2xl bg-surface border border-subtle overflow-hidden animate-pulse"
        >
          <div className="w-full aspect-video bg-elevated" />
          <div className="p-2.5 sm:p-3.5 space-y-1.5 sm:space-y-2">
            <div className="h-3.5 sm:h-4 bg-elevated rounded w-11/12" />
            <div className="h-3.5 sm:h-4 bg-elevated rounded w-3/4" />
            <div className="h-2.5 sm:h-3 bg-elevated rounded w-1/2 pt-1" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface AdultVideoCardProps {
  video: AdultVideoItem;
  onSelect: (video: AdultVideoItem) => void;
}

function AdultFilmCard({ video, onSelect }: AdultVideoCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const posterSrc = video.poster || video.default_thumb.src;

  return (
    <button
      type="button"
      onClick={() => onSelect(video)}
      className="group text-left rounded-xl sm:rounded-2xl bg-surface border border-subtle hover:border-accent/60 overflow-hidden transition-colors flex flex-col focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
    >
      <div className="relative w-full aspect-[2/3] bg-elevated overflow-hidden">
        {!imgFailed && posterSrc ? (
          <img
            src={posterSrc}
            alt={video.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-muted bg-gradient-to-br from-elevated to-surface px-3 text-center">
            <Film className="w-6 h-6 text-muted/70" />
            <span className="text-[11px] font-medium text-secondary line-clamp-3">{video.title}</span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25 opacity-80 group-hover:opacity-95 transition-opacity" />

        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <span className="w-10 h-10 rounded-full bg-black/75 border border-white/25 text-white flex items-center justify-center">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </span>
        </span>

        {video.badgeLabel && (
          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-cta/90 text-white font-mono text-[9.5px] font-bold tracking-wide leading-none shadow-sm">
            {video.badgeLabel}
          </span>
        )}

        {video.year && (
          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-white font-mono text-[10px] font-semibold tabular-nums leading-none">
            {video.year}
          </span>
        )}

        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 text-[10px] font-mono text-white/90">
          <span className="px-1.5 py-0.5 rounded bg-black/75 truncate">
            {video.length_min || 'Film'}
          </span>
          {video.rate && video.rate !== '18+' && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/75 tabular-nums shrink-0">
              <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
              {video.rate}
            </span>
          )}
        </div>
      </div>

      <div className="p-2 sm:p-2.5 flex-1 flex flex-col justify-between gap-1">
        <h3 className="font-display text-[11.5px] sm:text-xs font-semibold text-primary leading-snug line-clamp-2 group-hover:text-accent transition-colors">
          {video.title}
        </h3>
        <p className="text-[10px] text-secondary line-clamp-1">
          {video.studio || video.genres || '18+ Feature Film'}
        </p>
      </div>
    </button>
  );
}

function AdultVideoCard({ video, onSelect }: AdultVideoCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (video.mediaKind === 'film') {
    return <AdultFilmCard video={video} onSelect={onSelect} />;
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(video)}
      className="group text-left rounded-xl sm:rounded-2xl bg-surface border border-subtle hover:border-accent/60 overflow-hidden transition-colors flex flex-col focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
    >
      <div className="relative w-full aspect-video bg-elevated overflow-hidden">
        {!imgFailed && video.default_thumb.src ? (
          <img
            src={video.default_thumb.src}
            alt={video.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-muted bg-gradient-to-br from-elevated to-surface px-4 text-center">
            <Film className="w-6 h-6 text-muted/70" />
            <span className="text-[11px] text-muted line-clamp-1">{video.title}</span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-80 group-hover:opacity-95 transition-opacity" />

        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <span className="w-11 h-11 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center backdrop-blur-sm">
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </span>
        </span>

        {(video.isHentai || video.badgeLabel) && (
          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-cta/90 text-white font-mono text-[10px] font-bold tracking-wide leading-none shadow-sm">
            {video.badgeLabel || 'HENTAI'}
          </span>
        )}

        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/80 text-white font-mono text-[11px] font-semibold tabular-nums leading-none">
          {video.length_min}
        </span>
      </div>

      <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-1.5 sm:gap-2.5">
        <h3 className="font-display text-xs sm:text-sm font-semibold text-primary leading-snug line-clamp-2 group-hover:text-accent transition-colors">
          {video.title}
        </h3>

        <div className="flex items-center gap-1.5 sm:gap-2 text-[10.5px] sm:text-xs text-secondary font-mono tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-muted shrink-0" />
            <span>{formatAdultViews(video.views)}</span>
          </span>
          <span aria-hidden="true" className="text-muted">
            ·
          </span>
          <span className="inline-flex items-center gap-1">
            <Star className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400 fill-amber-400 shrink-0" />
            <span>{video.rate || '0.00'}</span>
          </span>
        </div>
      </div>
    </button>
  );
}

function findMatchingPill(query: string) {
  const lower = query.trim().toLowerCase();
  return ADULT_CATEGORY_PILLS.find((pill) => pill.query.toLowerCase() === lower) || null;
}

export function AdultTab({ onCancelBack }: AdultTabProps) {
  const {
    user,
    authReady,
    accountLoaded,
    publicProfile,
    isSuperAdmin,
    canDownloadVidrift,
    openAuthModal,
  } = useAuth();
  const { isAdultEnabled, branding } = useBranding();
  const navigate = useNavigate();

  const [myRequest, setMyRequest] = useState<AdultAccessRequest | null>(null);
  const [confirmAdultAge, setConfirmAdultAge] = useState(false);
  const [requestReason, setRequestReason] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [searchInput, setSearchInput] = useState('');
  const [browseMode, setBrowseMode] = useState<AdultMediaKind>('film');
  const [filmCategory, setFilmCategory] = useState<AdultFilmCategory>('vivamax');
  const [activeQuery, setActiveQuery] = useState('vivamax');
  const [activePillId, setActivePillId] = useState<string>('vivamax-films');
  const [order, setOrder] = useState<AdultSortOrder>('top-weekly');
  const [page, setPage] = useState(1);

  const [videos, setVideos] = useState<AdultVideoItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<AdultVideoItem | null>(null);
  const [activeFilmServer, setActiveFilmServer] = useState<ServerKey>('vidrift');
  const [playerReloadKey, setPlayerReloadKey] = useState(0);
  const [filmEmbedUrl, setFilmEmbedUrl] = useState('');
  const [filmEmbedLoading, setFilmEmbedLoading] = useState(false);
  const [filmEmbedError, setFilmEmbedError] = useState(false);

  const gridTopRef = useRef<HTMLDivElement>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const isUnlocked = Boolean(
    authReady && accountLoaded && user && user.emailVerified && isAdultEnabled
  );

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || isUnlocked) {
      setMyRequest(null);
      return;
    }
    return subscribeMyAdultAccessRequest(user.uid, (req) => {
      setMyRequest(req);
      if (req?.reason) {
        setRequestReason((prev) => prev || req.reason);
      }
    });
  }, [authReady, user, isUnlocked]);

  const handleSubmitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) return;
    if (!confirmAdultAge) {
      setRequestFeedback({
        type: 'err',
        text: 'Please confirm that you are 18+ and acknowledge sensitive content.',
      });
      return;
    }
    setSubmittingRequest(true);
    setRequestFeedback(null);
    try {
      await submitAdultAccessRequest({
        uid: user.uid,
        email: user.email || '',
        displayName:
          publicProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Member',
        reason: requestReason,
        confirmedAdultAge: confirmAdultAge,
      });
      setRequestFeedback({
        type: 'ok',
        text: 'Your 18+ access request was submitted to the App Owner for review.',
      });
    } catch (err) {
      setRequestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not submit 18+ access request.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleCancelAccessRequest = async () => {
    if (!user || submittingRequest) return;
    setSubmittingRequest(true);
    setRequestFeedback(null);
    try {
      await cancelAdultAccessRequest(user.uid);
      setConfirmAdultAge(false);
      setRequestFeedback({ type: 'ok', text: '18+ access request withdrawn.' });
    } catch (err) {
      setRequestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not withdraw request.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const loadCatalog = useCallback(
    async (opts: {
      mode: AdultMediaKind;
      category: AdultFilmCategory;
      query: string;
      page: number;
      order: AdultSortOrder;
    }) => {
      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const res =
          opts.mode === 'film'
            ? await fetchAdultFilms({
                category: opts.category,
                query: opts.query,
                page: opts.page,
                perPage: 18,
                order: opts.order,
                signal: controller.signal,
              })
            : await fetchAdultVideos({
                query: opts.query,
                page: opts.page,
                perPage: 24,
                order: opts.order,
                signal: controller.signal,
              });

        if (controller.signal.aborted) return;

        if (!res.ok) {
          setError(
            res.message ||
              (opts.mode === 'film'
                ? 'Unable to load 18+ film catalog.'
                : 'Unable to load 18+ video feed.')
          );
          setVideos([]);
          return;
        }

        setVideos(res.videos);
        setTotalPages(Math.max(1, res.total_pages || 1));
        setTotalCount(res.total_count || res.videos.length);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Network error while fetching catalog. Please try again.'
        );
        setVideos([]);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Lazy-load strictly after user opens the 18+ view AND account toggle is enabled; clear immediately if disabled
  useEffect(() => {
    if (!isUnlocked) {
      fetchAbortRef.current?.abort();
      setVideos([]);
      setSelectedVideo(null);
      setError(null);
      setLoading(false);
      return;
    }
    void loadCatalog({
      mode: browseMode,
      category: filmCategory,
      query: activeQuery,
      page,
      order,
    });
  }, [isUnlocked, browseMode, filmCategory, activeQuery, page, order, loadCatalog]);

  // Cleanup timers and requests on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
      fetchAbortRef.current?.abort();
    };
  }, []);

  // Reset film playback server whenever user opens a different film
  const availableFilmServers = useMemo(() => {
    if (!selectedVideo || selectedVideo.mediaKind !== 'film') return [];
    return getAvailableAdultFilmServers(selectedVideo, branding.enabledServers);
  }, [selectedVideo, branding.enabledServers]);

  useEffect(() => {
    if (!selectedVideo || selectedVideo.mediaKind !== 'film') return;
    if (availableFilmServers.length > 0) {
      setActiveFilmServer(availableFilmServers[0]);
      setPlayerReloadKey((k) => k + 1);
    }
  }, [selectedVideo, availableFilmServers]);

  // Close player modal on Escape
  useEffect(() => {
    if (!selectedVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedVideo(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedVideo]);

  const applySearchValue = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      const currentPill =
        ADULT_CATEGORY_PILLS.find((p) => p.id === activePillId) || ADULT_CATEGORY_PILLS[0];
      setActivePillId(currentPill.id);
      setBrowseMode(currentPill.mode === 'clip' ? 'clip' : 'film');
      if (currentPill.filmCategory) setFilmCategory(currentPill.filmCategory);
      setActiveQuery(currentPill.query);
      setPage(1);
      return;
    }

    const matchedPill = findMatchingPill(trimmed);
    if (matchedPill) {
      setActivePillId(matchedPill.id);
      setBrowseMode(matchedPill.mode === 'clip' ? 'clip' : 'film');
      if (matchedPill.filmCategory) setFilmCategory(matchedPill.filmCategory);
      setActiveQuery(matchedPill.query);
      setPage(1);
      return;
    }

    setActivePillId(browseMode === 'film' ? activePillId : '');
    setActiveQuery(trimmed);
    setPage(1);
  };

  const handleSearchInputChange = (value: string) => {
    setSearchInput(value);
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);

    const trimmed = value.trim();
    if (!trimmed) {
      applySearchValue('');
      return;
    }

    if (trimmed.length < 2) return;

    searchDebounceRef.current = window.setTimeout(() => {
      applySearchValue(trimmed);
    }, 550);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    applySearchValue(searchInput);
  };

  const handleClearSearch = () => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    setSearchInput('');
    const fallbackPill =
      browseMode === 'film'
        ? ADULT_CATEGORY_PILLS.find((p) => p.id === (filmCategory === 'erotic' ? 'erotic-films' : 'vivamax-films')) ||
          ADULT_CATEGORY_PILLS[0]
        : ADULT_CATEGORY_PILLS.find((p) => p.id === 'all') || ADULT_CATEGORY_PILLS[0];
    setActivePillId(fallbackPill.id);
    setBrowseMode(fallbackPill.mode === 'clip' ? 'clip' : 'film');
    if (fallbackPill.filmCategory) setFilmCategory(fallbackPill.filmCategory);
    setActiveQuery(fallbackPill.query);
    setPage(1);
  };

  const handleSelectCategoryPill = (pill: (typeof ADULT_CATEGORY_PILLS)[number]) => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    setActivePillId(pill.id);
    setSearchInput('');
    const nextMode: AdultMediaKind = pill.mode === 'clip' ? 'clip' : 'film';
    setBrowseMode(nextMode);
    if (pill.filmCategory) {
      setFilmCategory(pill.filmCategory);
    }
    setActiveQuery(pill.query);
    setPage(1);
  };

  const handleOrderChange = (nextOrder: AdultSortOrder) => {
    setOrder(nextOrder);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || loading) return;
    setPage(nextPage);
    gridTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleKeywordClick = (keyword: string) => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    const clean = keyword.trim();
    if (!clean) return;
    setSelectedVideo(null);
    setSearchInput(clean);
    applySearchValue(clean);
  };

  const handleTryNextFilmServer = () => {
    if (availableFilmServers.length <= 1) {
      setPlayerReloadKey((k) => k + 1);
      return;
    }
    const idx = availableFilmServers.indexOf(activeFilmServer);
    const nextServer = availableFilmServers[(idx + 1) % availableFilmServers.length];
    setActiveFilmServer(nextServer);
    setPlayerReloadKey((k) => k + 1);
  };

  const selectedKeywords = useMemo(
    () => (selectedVideo ? parseAdultKeywords(selectedVideo.keywords) : []),
    [selectedVideo]
  );

  const filmItems = useMemo(
    () => videos.filter((v) => v.mediaKind === 'film'),
    [videos]
  );
  const streamItems = useMemo(
    () => videos.filter((v) => v.mediaKind !== 'film'),
    [videos]
  );

  useEffect(() => {
    if (!selectedVideo || selectedVideo.mediaKind !== 'film') {
      setFilmEmbedUrl('');
      setFilmEmbedLoading(false);
      setFilmEmbedError(false);
      return;
    }

    const controller = new AbortController();
    setFilmEmbedLoading(true);
    setFilmEmbedError(false);
    setFilmEmbedUrl('');

    prepareAdultFilmPlayback({
      film: selectedVideo,
      server: activeFilmServer,
      brandName: branding.appName,
      allowVidriftDownload: canDownloadVidrift,
      signal: controller.signal,
    })
      .then((url) => {
        if (controller.signal.aborted) return;
        setFilmEmbedUrl(url);
        setFilmEmbedLoading(false);
        setFilmEmbedError(!url);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFilmEmbedUrl('');
        setFilmEmbedLoading(false);
        setFilmEmbedError(true);
      });

    return () => controller.abort();
  }, [selectedVideo, activeFilmServer, branding.appName, canDownloadVidrift, playerReloadKey]);

  const safeEmbedUrl = useMemo(() => {
    if (!selectedVideo) return '';
    if (selectedVideo.mediaKind === 'film') {
      return filmEmbedUrl;
    }
    return sanitizeEpornerHttpsUrl(selectedVideo.embed);
  }, [selectedVideo, filmEmbedUrl]);

  // Wait for auth and account permissions hydration before displaying lock or catalog
  if (!authReady || (user && !accountLoaded)) {
    return (
      <section className="min-h-[60dvh] flex items-center justify-center py-10 px-3">
        <div className="rounded-2xl bg-surface border border-subtle px-6 py-4 inline-flex items-center gap-2.5 text-sm text-secondary">
          <Loader2 className="w-4 h-4 animate-spin text-accent" />
          <span>Checking account access…</span>
        </div>
      </section>
    );
  }

  // Strictly locked unless user is signed in, verified, and App Owner enabled 18+ on their user account
  if (!isUnlocked) {
    const needsSignIn = !user;
    const needsEmailVerify = Boolean(user && !user.emailVerified);
    const isPending = myRequest?.status === 'pending';
    const isRejected = myRequest?.status === 'rejected';

    return (
      <section
        aria-label={needsSignIn ? '18+ sign-in required' : '18+ access approval required'}
        className="min-h-[68dvh] flex items-center justify-center py-10 px-3"
      >
        <div className="w-full max-w-lg rounded-2xl bg-surface border border-strong p-6 sm:p-8 space-y-5 shadow-2xl">
          <div className="text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-cta/15 border border-cta/35 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-[#FF8599]" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cta/15 border border-cta/30 font-mono text-xs font-bold text-[#FF8599]">
                <span>
                  {needsSignIn
                    ? '18+ SIGN-IN REQUIRED'
                    : needsEmailVerify
                      ? '18+ VERIFICATION REQUIRED'
                      : isPending
                        ? '18+ REQUEST PENDING'
                        : '18+ SENSITIVE CONTENT'}
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold text-primary tracking-tight text-balance">
                {needsSignIn
                  ? 'Sign In to Request 18+ Access'
                  : needsEmailVerify
                    ? 'Verify Your Email for 18+'
                    : isPending
                      ? '18+ Access Request Under Review'
                      : 'Request 18+ Account Access'}
              </h1>
              <p className="text-sm text-secondary leading-relaxed">
                {needsSignIn
                  ? 'The 18+ section contains sensitive adult films and videos, and can only be enabled per user account by the App Owner.'
                  : needsEmailVerify
                    ? 'Please verify your email address in your Profile settings before submitting an 18+ access request.'
                    : 'Because this section contains sensitive adult data, access must be explicitly approved for your user account by the App Owner.'}
              </p>
            </div>
          </div>

          {!needsSignIn && !needsEmailVerify && (
            <div className="space-y-4 text-left">
              {requestFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    requestFeedback.type === 'ok'
                      ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                      : 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                  }`}
                >
                  {requestFeedback.text}
                </div>
              )}

              {isPending && myRequest ? (
                <div className="rounded-xl bg-canvas border border-accent/40 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                      <Clock className="w-3.5 h-3.5" />
                      Pending App Owner Approval
                    </span>
                    <span className="text-[11px] font-mono text-muted">
                      {new Date(myRequest.updatedAtMs).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-secondary leading-relaxed">
                    Your request for <span className="text-primary font-medium">{myRequest.email}</span>{' '}
                    has been received. Once enabled by the App Owner, the 18+ tab will unlock automatically.
                  </p>
                  {myRequest.reason && (
                    <p className="text-[11px] text-muted italic">
                      Note: &ldquo;{myRequest.reason}&rdquo;
                    </p>
                  )}
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      disabled={submittingRequest}
                      onClick={() => void handleCancelAccessRequest()}
                      className="min-h-[34px] px-3 rounded-lg bg-elevated border border-strong text-xs font-medium text-secondary hover:text-primary cursor-pointer disabled:opacity-50"
                    >
                      {submittingRequest ? 'Withdrawing…' : 'Withdraw Request'}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmitAccessRequest(e)} className="space-y-3.5">
                  {isRejected && myRequest && (
                    <div className="rounded-xl bg-[#28151F] border border-cta/45 p-3.5 text-xs text-[#FFD1D9] space-y-1">
                      <p className="font-semibold">Previous request was declined</p>
                      {myRequest.reviewNote && (
                        <p className="text-[11px] opacity-90">Owner note: {myRequest.reviewNote}</p>
                      )}
                      <p className="text-[11px] opacity-80">
                        You can submit an updated request below.
                      </p>
                    </div>
                  )}

                  <label className="flex items-start gap-2.5 rounded-xl bg-canvas border border-strong p-3.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmAdultAge}
                      onChange={(e) => setConfirmAdultAge(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-cta shrink-0"
                    />
                    <span className="text-xs text-secondary leading-relaxed">
                      I confirm that I am at least <strong className="text-primary">18 years old</strong>{' '}
                      and acknowledge that this tab contains sensitive adult content.
                    </span>
                  </label>

                  <div className="space-y-1">
                    <label
                      htmlFor="adult-request-reason"
                      className="block text-[11px] font-semibold text-secondary"
                    >
                      Optional note for the App Owner (max 300 chars)
                    </label>
                    <textarea
                      id="adult-request-reason"
                      rows={2}
                      maxLength={300}
                      value={requestReason}
                      onChange={(e) => setRequestReason(e.target.value)}
                      placeholder="Brief note for your 18+ access request (optional)…"
                      className="w-full rounded-xl bg-canvas border border-strong p-3 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingRequest || !confirmAdultAge}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submittingRequest ? 'Submitting Request…' : 'Submit 18+ Access Request'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancelBack}
              className="min-h-[42px] px-5 rounded-xl bg-elevated border border-strong hover:border-accent/60 text-sm font-medium text-primary transition-colors cursor-pointer"
            >
              Cancel / Go Back
            </button>
            {needsSignIn && (
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[42px] px-5 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
            {needsEmailVerify && (
              <button
                type="button"
                onClick={() => navigate('/account')}
                className="min-h-[42px] px-5 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Go to Profile</span>
              </button>
            )}
            {!needsSignIn && !needsEmailVerify && (
              <button
                type="button"
                onClick={() => navigate('/account')}
                className="min-h-[42px] px-5 rounded-xl bg-surface border border-subtle hover:border-accent/60 text-sm font-medium text-secondary hover:text-primary transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4 text-accent" />
                <span>My Profile</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div ref={gridTopRef} className="space-y-5 sm:space-y-6">
      {/* Header & Controls */}
      <section className="space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF8599]">
              <span className="px-1.5 py-0.5 rounded bg-cta/15 border border-cta/30 font-mono text-[11px] font-bold leading-none">
                18+
              </span>
              <span>Vivamax Films, Adult &amp; Hentai</span>
            </p>
            <h1 className="font-display text-lg sm:text-3xl font-bold text-primary tracking-tight mt-0.5 sm:mt-1 text-balance">
              {browseMode === 'film'
                ? filmCategory === 'erotic'
                  ? '18+ Global Feature Films'
                  : 'Vivamax / VMX 18+ Films'
                : '18+ Video Catalog'}
            </h1>
            <p className="text-[11px] sm:text-sm text-secondary mt-0.5 sm:mt-1">
              {totalCount > 0 ? (
                <span className="tabular-nums">
                  {totalCount.toLocaleString()}{' '}
                  {browseMode === 'film'
                    ? filmCategory === 'erotic'
                      ? '18+ feature films'
                      : 'Vivamax / VMX films'
                    : activeQuery === 'all'
                      ? 'Adult & Hentai videos'
                      : 'videos'}{' '}
                  indexed
                  {searchInput.trim() ? ` for "${searchInput.trim()}"` : ''}
                </span>
              ) : (
                'Stream Vivamax / VMX originals, 18+ global cinema, Pinoy clips, and Hentai.'
              )}
            </p>
          </div>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => navigate('/owner_dashboard')}
              className="min-h-[24px] sm:min-h-[36px] px-2 sm:px-3 rounded-md sm:rounded-xl border bg-surface border-strong hover:border-accent text-[10px] sm:text-xs font-medium text-primary inline-flex items-center gap-1 sm:gap-1.5 self-start sm:self-auto whitespace-nowrap transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-accent shrink-0" />
              <span>Per-User 18+ Controls</span>
            </button>
          )}
        </div>

        {/* Search + Sort Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2 sm:gap-2.5">
          <form onSubmit={handleSearchSubmit} className="flex-1 flex items-center gap-1.5 sm:gap-2">
            <div className="relative flex-1">
              <Search className="w-3 h-3 sm:w-4 sm:h-4 text-muted absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder={
                  browseMode === 'film'
                    ? 'Search Vivamax titles, cast (Angeli Khang, Azi Acosta), or 18+ films…'
                    : 'Search 18+ clips, Pinoy, hentai, or keywords…'
                }
                aria-label="Search 18+ films and videos"
                className="w-full h-8 sm:h-11 pl-7 sm:pl-10 pr-7 sm:pr-10 rounded-lg sm:rounded-xl bg-surface border border-strong text-[11px] sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent transition-colors"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search"
                  className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-muted hover:text-primary cursor-pointer"
                >
                  <X className="w-3 h-3 sm:w-4 sm:h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="h-8 sm:h-11 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1 sm:gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3 h-3 sm:w-4 sm:h-4 animate-spin" />
              ) : (
                <Search className="w-3 h-3 sm:w-4 sm:h-4" />
              )}
              <span>Search</span>
            </button>
          </form>

          {/* Sort Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <label htmlFor="adult-sort-select" className="text-[10.5px] sm:text-xs font-medium text-muted whitespace-nowrap">
              Sort by
            </label>
            <select
              id="adult-sort-select"
              value={order}
              onChange={(e) => handleOrderChange(e.target.value as AdultSortOrder)}
              className="h-8 sm:h-11 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-surface border border-strong text-[11px] sm:text-sm text-primary focus:outline-none focus:border-accent cursor-pointer"
            >
              {ADULT_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Horizontal Category Filter Pills */}
        <div
          role="group"
          aria-label="Category filters"
          className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {ADULT_CATEGORY_PILLS.map((pill) => {
            const isSelected = activePillId === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => handleSelectCategoryPill(pill)}
                aria-pressed={isSelected}
                className={`min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg border text-[9.5px] sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-accent text-accent-contrast border-accent'
                    : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-strong'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Catalog Grid / States */}
      {loading ? (
        <AdultGridSkeleton count={browseMode === 'film' ? 12 : 12} mode={browseMode} />
      ) : error ? (
        <div className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-5 sm:p-8 text-center space-y-2.5 sm:space-y-3">
          <AlertCircle className="w-6 h-6 sm:w-8 sm:h-8 text-cta mx-auto" />
          <h2 className="font-display text-sm sm:text-base font-bold text-primary">
            Could Not Load Catalog
          </h2>
          <p className="text-[11px] sm:text-sm text-secondary max-w-md mx-auto leading-relaxed">
            {error}
          </p>
          <button
            type="button"
            onClick={() =>
              void loadCatalog({
                mode: browseMode,
                category: filmCategory,
                query: activeQuery,
                page,
                order,
              })
            }
            className="min-h-[28px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-sm font-semibold inline-flex items-center gap-1.5 sm:gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3 sm:w-4 sm:h-4" />
            <span>Try Again</span>
          </button>
        </div>
      ) : videos.length === 0 ? (
        <div className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-2.5 sm:space-y-3">
          <Film className="w-6 h-6 sm:w-8 sm:h-8 text-muted mx-auto" />
          <h2 className="font-display text-sm sm:text-base font-semibold text-primary">
            {browseMode === 'film' ? 'No 18+ Films Found' : 'No Videos Found'}
          </h2>
          <p className="text-[11px] sm:text-sm text-secondary max-w-md mx-auto">
            No items matched &ldquo;{searchInput.trim() || activeQuery}&rdquo;. Try another title or reset filters.
          </p>
          <button
            type="button"
            onClick={handleClearSearch}
            className="min-h-[28px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent text-[11px] sm:text-sm font-medium text-primary cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-5 sm:space-y-6">
            {filmItems.length > 0 && (
              <div className="space-y-2.5 sm:space-y-3">
                {streamItems.length > 0 && (
                  <h2 className="font-display text-xs sm:text-sm font-bold text-primary tracking-wide">
                    Verified Feature Films
                  </h2>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3.5">
                  {filmItems.map((video) => (
                    <AdultVideoCard
                      key={video.id}
                      video={video}
                      onSelect={setSelectedVideo}
                    />
                  ))}
                </div>
              </div>
            )}

            {streamItems.length > 0 && (
              <div className="space-y-2.5 sm:space-y-3">
                {filmItems.length > 0 && (
                  <h2 className="font-display text-xs sm:text-sm font-bold text-primary tracking-wide">
                    Full Vivamax &amp; Pinoy 18+ Streams
                  </h2>
                )}
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
                  {streamItems.map((video) => (
                    <AdultVideoCard
                      key={video.id}
                      video={video}
                      onSelect={setSelectedVideo}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between sm:justify-center gap-2 sm:gap-3 pt-1.5 sm:pt-2">
            <button
              type="button"
              onClick={() => handlePageChange(page - 1)}
              disabled={page <= 1 || loading}
              className="min-h-[28px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-surface border border-strong hover:border-accent text-[11px] sm:text-sm font-medium text-primary inline-flex items-center gap-1 sm:gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Previous</span>
            </button>

            <span className="font-mono text-[10.5px] sm:text-sm text-secondary tabular-nums px-1.5 sm:px-2">
              Page {page.toLocaleString()} of {totalPages.toLocaleString()}
            </span>

            <button
              type="button"
              onClick={() => handlePageChange(page + 1)}
              disabled={page >= totalPages || loading}
              className="min-h-[28px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-surface border border-strong hover:border-accent text-[11px] sm:text-sm font-medium text-primary inline-flex items-center gap-1 sm:gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </>
      )}

      {/* Embedded Player Modal */}
      {selectedVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedVideo.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedVideo(null);
          }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-4xl rounded-2xl bg-surface border border-strong overflow-hidden shadow-2xl my-auto">
            <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5 sm:py-3.5 border-b border-subtle bg-elevated/60">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedVideo.badgeLabel && (
                    <span className="px-1.5 py-0.5 rounded bg-cta/20 border border-cta/40 font-mono text-[10px] font-bold text-[#FF8599] leading-none">
                      {selectedVideo.badgeLabel}
                    </span>
                  )}
                  <h2 className="font-display text-sm sm:text-base font-bold text-primary leading-snug">
                    {selectedVideo.title}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-secondary font-mono tabular-nums mt-1">
                  {selectedVideo.year && (
                    <>
                      <span>{selectedVideo.year}</span>
                      <span aria-hidden="true" className="text-muted">
                        ·
                      </span>
                    </>
                  )}
                  <span>{selectedVideo.length_min}</span>
                  {selectedVideo.mediaKind !== 'film' && (
                    <>
                      <span aria-hidden="true" className="text-muted">
                        ·
                      </span>
                      <span>{formatAdultViews(selectedVideo.views)}</span>
                    </>
                  )}
                  {selectedVideo.studio && (
                    <>
                      <span aria-hidden="true" className="text-muted">
                        ·
                      </span>
                      <span className="font-sans">{selectedVideo.studio}</span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-muted">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                    <span>{selectedVideo.rate || '18+'}</span>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                aria-label="Close player"
                className="w-9 h-9 rounded-xl bg-surface border border-subtle hover:border-strong text-secondary hover:text-primary flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative w-full aspect-video bg-black">
              {selectedVideo.mediaKind === 'film' && filmEmbedLoading ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 text-sm text-secondary p-6 text-center">
                  <Loader2 className="w-7 h-7 animate-spin text-accent" />
                  <span>Preparing secure player…</span>
                </div>
              ) : safeEmbedUrl ? (
                <>
                  <iframe
                    key={`${selectedVideo.id}-${activeFilmServer}-${playerReloadKey}-${safeEmbedUrl}`}
                    src={safeEmbedUrl}
                    title={selectedVideo.title}
                    className="w-full h-full border-0"
                    frameBorder="0"
                    allowFullScreen
                    allow="autoplay; fullscreen; picture-in-picture"
                    referrerPolicy={selectedVideo.mediaKind === 'film' ? 'origin' : 'no-referrer'}
                  />
                  {selectedVideo.mediaKind !== 'film' && (
                    <img
                      src="/assets/aistudio/zeostream_635152bf.png"
                      alt=""
                      aria-hidden="true"
                      className="pointer-events-none select-none absolute top-3 right-3 z-10 h-4 sm:h-5 w-auto opacity-80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]"
                    />
                  )}
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-sm text-secondary p-6 text-center">
                  {filmEmbedError ? 'Not available yet.' : 'This stream could not be loaded safely.'}
                </div>
              )}
            </div>

            {/* Multi-Server Bar for 18+ Feature Films */}
            {selectedVideo.mediaKind === 'film' && availableFilmServers.length > 0 && (
              <div className="px-4 py-3 sm:px-5 border-t border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted mr-1">
                    <Server className="w-3.5 h-3.5" />
                    Servers:
                  </span>
                  {availableFilmServers.map((srv) => {
                    const isActive = srv === activeFilmServer;
                    const label = branding.serverLabels?.[srv] || SERVER_LABELS[srv];
                    return (
                      <button
                        key={srv}
                        type="button"
                        onClick={() => {
                          setActiveFilmServer(srv);
                          setPlayerReloadKey((k) => k + 1);
                        }}
                        className={`min-h-[28px] sm:min-h-[32px] px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-accent text-accent-contrast border-accent'
                            : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-strong'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  {availableFilmServers.length > 1 && (
                    <button
                      type="button"
                      onClick={handleTryNextFilmServer}
                      className="min-h-[28px] sm:min-h-[32px] px-2.5 rounded-lg bg-accent/15 border border-accent/40 hover:bg-accent/25 text-[11px] sm:text-xs font-semibold text-accent inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <SkipForward className="w-3 h-3" />
                      <span>Try Next Server</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPlayerReloadKey((k) => k + 1)}
                    className="min-h-[28px] sm:min-h-[32px] px-2.5 rounded-lg bg-surface border border-strong hover:border-accent text-[11px] sm:text-xs font-medium text-primary inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reload</span>
                  </button>
                </div>
              </div>
            )}

            {/* Film Details or Clip Keywords */}
            {selectedVideo.mediaKind === 'film' ? (
              <div className="px-4 py-3.5 sm:px-5 border-t border-subtle space-y-2.5">
                {selectedVideo.synopsis && (
                  <p className="text-xs sm:text-sm text-secondary leading-relaxed line-clamp-3">
                    {selectedVideo.synopsis}
                  </p>
                )}
                {selectedVideo.cast && (
                  <p className="text-[11px] sm:text-xs text-muted">
                    <span className="font-semibold text-secondary">Cast &amp; Crew: </span>
                    {selectedVideo.cast}
                  </p>
                )}
                {selectedKeywords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {selectedKeywords.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleKeywordClick(tag)}
                        className="px-2 py-0.5 rounded-md bg-elevated border border-subtle hover:border-accent text-[11px] text-secondary hover:text-accent transition-colors cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              selectedKeywords.length > 0 && (
                <div className="px-4 py-3.5 sm:px-5 border-t border-subtle space-y-2">
                  <p className="text-xs font-medium text-muted">Tags (click to search)</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedKeywords.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleKeywordClick(tag)}
                        className="px-2.5 py-1 rounded-lg bg-elevated border border-subtle hover:border-accent text-xs text-secondary hover:text-accent transition-colors cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
