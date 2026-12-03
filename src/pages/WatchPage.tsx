import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  LayoutGrid,
  Lightbulb,
  List,
  ListPlus,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  RectangleHorizontal,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { AdPlacementSlot } from '../components/CustomAdUnit';
import { DramaVideoPlayer } from '../components/DramaVideoPlayer';
import { Header } from '../components/Header';
import { MediaImage } from '../components/MediaImage';
import { TrailerModal } from '../components/TrailerModal';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  cacheTitleLocally,
  dedupeItems,
  ensureTitlePrepared,
  loadTitleById,
  persistTitleToFirestore,
} from '../services/catalog';
import {
  FALLBACK_ORDER,
  fetchAndParseVidriftSubtitle,
  fetchEpisodeInventory,
  generateAttemptToken,
  isServerEligible,
  prepareServerPlayback,
  SERVER_ORDER,
  VidriftCue,
} from '../services/playback';
import {
  DRAMA_LANGUAGES,
  DRAMA_UNPLAYABLE_EVENT,
  extractDramaRef,
  fetchDramaVideo,
  fetchPlayableDramas,
  filterPlayableDramas,
  prefetchDramaVideo,
} from '../services/dramas';
import {
  CatalogItem,
  DramaVideoPayload,
  EpisodeInventoryItem,
  ServerKey,
} from '../types/anime';

export function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    user,
    authReady,
    isSuperAdmin,
    canDownloadVidrift,
    openAuthModal,
    recordWatchHistory,
    getLastEpisode,
    isSaved,
    toggleSavedTitle,
  } = useAuth();
  const {
    branding,
    isCategoryEnabled,
    isPublicStreamingEnabled,
    categoryVisibilityLoaded,
  } = useBranding();

  const accessChecking = !categoryVisibilityLoaded || (!isPublicStreamingEnabled && !authReady);
  const requiresLoginToWatch =
    categoryVisibilityLoaded && !isPublicStreamingEnabled && authReady && !user;
  const playbackLocked = !categoryVisibilityLoaded || (!isPublicStreamingEnabled && !user);

  const visibleServers = useMemo(
    () => SERVER_ORDER.filter((s) => branding.enabledServers.includes(s)),
    [branding.enabledServers]
  );

  const serverLabels = branding.serverLabels;

  const stateItem = (location.state as { item?: CatalogItem } | null)?.item || null;
  const [item, setItem] = useState<CatalogItem | null>(stateItem);
  const [loadingTitle, setLoadingTitle] = useState(!stateItem);
  const [savingList, setSavingList] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [lightsDimmed, setLightsDimmed] = useState(false);
  const [episodeSortDesc, setEpisodeSortDesc] = useState(false);
  const [episodeViewMode, setEpisodeViewMode] = useState<'list' | 'grid'>('list');
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const saved = item ? isSaved(item.titleId) : false;

  const handleToggleSave = async () => {
    if (!item || savingList) return;
    setSavingList(true);
    try {
      await toggleSavedTitle(item);
    } finally {
      setSavingList(false);
    }
  };

  const initialSource = useMemo<ServerKey>(() => {
    const req = (searchParams.get('source') || '').toLowerCase() as ServerKey;
    if (visibleServers.includes(req)) return req;
    return visibleServers.includes(branding.defaultServer)
      ? branding.defaultServer
      : visibleServers[0] || 'vidrift';
  }, [searchParams, visibleServers, branding.defaultServer]);

  const savedEp = id ? getLastEpisode(id) : null;
  const [season, setSeason] = useState<number>(() => {
    const p = Number(searchParams.get('season'));
    if (Number.isSafeInteger(p) && p > 0) return p;
    if (savedEp?.season) return savedEp.season;
    return 1;
  });
  const [episode, setEpisode] = useState<number>(() => {
    const p = Number(searchParams.get('episode'));
    if (Number.isSafeInteger(p) && p > 0) return p;
    return savedEp?.episode || 1;
  });

  // Manual episode inputs when metadata list is unavailable
  const [manualSeason, setManualSeason] = useState(String(season));
  const [manualEpisode, setManualEpisode] = useState(String(episode));

  // Inventory & Player state
  const [inventory, setInventory] = useState<EpisodeInventoryItem[]>([]);
  const [inventoryReady, setInventoryReady] = useState(false);
  const [inventoryBusy, setInventoryBusy] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState('');

  const [activeServer, setActiveServer] = useState<ServerKey>(initialSource);
  const [embedUrl, setEmbedUrl] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoSwitch, setAutoSwitch] = useState(true);
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [iframeUpNextCountdown, setIframeUpNextCountdown] = useState<number | null>(null);
  const [episodeFilterQuery, setEpisodeFilterQuery] = useState('');
  const [failedThumbKeys, setFailedThumbKeys] = useState<Record<string, true>>({});
  const [switchBusy, setSwitchBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'If playback stalls or appears blank, press Reload or report an issue below.'
  );
  const [statusError, setStatusError] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const triedServersRef = useRef<Set<ServerKey>>(new Set());
  const attemptTokenRef = useRef<string>('');
  const runEpochRef = useRef<number>(0);
  const embedEndedKeyRef = useRef<string>('');
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const vidriftIframeRef = useRef<HTMLIFrameElement>(null);
  const episodeListRef = useRef<HTMLDivElement>(null);
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false);

  // VidRift live subtitle state & auto-recovery
  const [preferredSubLang, setPreferredSubLang] = useState<string>(() => {
    try {
      return localStorage.getItem('as.vidriftSubLang.v1') || 'en';
    } catch {
      return 'en';
    }
  });
  const [vidriftSubtitles, setVidriftSubtitles] = useState<Array<{ value: string; label: string }>>([]);
  const [vidriftActiveSub, setVidriftActiveSub] = useState<string>('off');
  const [vidriftQualities, setVidriftQualities] = useState<Array<{ value: string; label: string }>>([]);
  const [vidriftActiveQuality, setVidriftActiveQuality] = useState<string>('auto');
  const [vidriftAudios, setVidriftAudios] = useState<Array<{ value: string; label: string }>>([]);
  const [vidriftActiveAudio, setVidriftActiveAudio] = useState<string>('0');
  const [vidriftVolume, setVidriftVolume] = useState<number>(1);
  const [vidriftMuted, setVidriftMuted] = useState<boolean>(false);
  const [vidriftSpeed, setVidriftSpeed] = useState<number>(1);
  const [vidriftSubOffset, setVidriftSubOffset] = useState<number>(0);
  const [vidriftSubSize, setVidriftSubSize] = useState<number>(100);
  const [vidriftPaused, setVidriftPaused] = useState<boolean>(true);
  const [vidriftHasStarted, setVidriftHasStarted] = useState<boolean>(false);
  const [vidriftBackupNeeded, setVidriftBackupNeeded] = useState<boolean>(false);
  const [backupCaptionText, setBackupCaptionText] = useState<string>('');
  const [playerControlsOpen, setPlayerControlsOpen] = useState(false);
  const playerControlsRef = useRef<HTMLDivElement>(null);
  const vidriftUserOffRef = useRef(false);
  const vidriftTriedSubsRef = useRef<Set<string>>(new Set());
  const brokenSubCodesRef = useRef<Set<string>>(new Set());
  const vidriftTrackUrlMapRef = useRef<Map<string, string>>(new Map());
  const vidriftStateReceivedRef = useRef<boolean>(false);
  const vidriftCommandBlockedRef = useRef<boolean>(false);
  const backupCuesRef = useRef<VidriftCue[]>([]);
  const backupCuesCacheRef = useRef<Map<string, VidriftCue[]>>(new Map());
  const vidriftClockRef = useRef<{ time: number; at: number }>({ time: 0, at: 0 });
  const preferredSubLangRef = useRef(preferredSubLang);
  preferredSubLangRef.current = preferredSubLang;
  const vidriftSpeedRef = useRef(vidriftSpeed);
  vidriftSpeedRef.current = vidriftSpeed;
  const vidriftSubOffsetRef = useRef(vidriftSubOffset);
  vidriftSubOffsetRef.current = vidriftSubOffset;

  // Anichin AI Drama player state
  const [dramaLang, setDramaLang] = useState('en');
  const [dramaVideoPayload, setDramaVideoPayload] = useState<DramaVideoPayload | null>(null);
  const [dramaVideoLoading, setDramaVideoLoading] = useState(false);
  const [dramaVideoError, setDramaVideoError] = useState(false);
  const [dramaRetryNonce, setDramaRetryNonce] = useState(0);
  const lastDramaRetryNonceRef = useRef(0);
  const [moreDramas, setMoreDramas] = useState<CatalogItem[]>([]);
  const [moreDramasLoading, setMoreDramasLoading] = useState(false);
  const [moreDramasPage, setMoreDramasPage] = useState(1);
  const [moreDramasHasMore, setMoreDramasHasMore] = useState(true);
  const prevRouteIdRef = useRef<string | undefined>(id);
  const prevCanDownloadVidriftRef = useRef<boolean>(canDownloadVidrift);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsPlayerFullscreen(document.fullscreenElement === playerContainerRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!playerControlsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        playerControlsRef.current &&
        !playerControlsRef.current.contains(e.target as Node)
      ) {
        setPlayerControlsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlayerControlsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [playerControlsOpen]);

  const togglePlayerFullscreen = async () => {
    const el = playerContainerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted browsers
    }
  };

  // Synchronize state when navigating between titles while WatchPage stays mounted
  useEffect(() => {
    if (prevRouteIdRef.current === id) return;
    prevRouteIdRef.current = id;
    const nextSaved = id ? getLastEpisode(id) : null;
    const nextParamSeason = Number(searchParams.get('season'));
    const nextParamEpisode = Number(searchParams.get('episode'));
    setSeason(
      Number.isSafeInteger(nextParamSeason) && nextParamSeason > 0
        ? nextParamSeason
        : nextSaved?.season || 1
    );
    setEpisode(
      Number.isSafeInteger(nextParamEpisode) && nextParamEpisode > 0
        ? nextParamEpisode
        : nextSaved?.episode || 1
    );
    setInventory([]);
    setInventoryReady(false);
    setInventoryBusy(false);
    setInventoryNotice('');
    setFailedThumbKeys({});
    setDramaVideoPayload(null);
    setDramaVideoError(false);
    setDramaVideoLoading(false);
    setDramaRetryNonce(0);
    setStatusError(false);
    setExhausted(false);
    setEmbedUrl('');
    if (stateItem && stateItem.titleId === id) {
      setItem(stateItem);
      setLoadingTitle(false);
    } else {
      setItem(null);
      setLoadingTitle(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const stateItemRef = useRef(stateItem);
  stateItemRef.current = stateItem;

  // Load title metadata
  useEffect(() => {
    if (!id) return;
    let active = true;
    const init = async () => {
      const initial = stateItemRef.current;
      if (initial && initial.titleId === id) {
        const prepared = await ensureTitlePrepared(initial);
        if (!active) return;
        setItem(prepared);
        cacheTitleLocally(prepared);
        void persistTitleToFirestore(prepared);
        setLoadingTitle(false);
        return;
      }
      setLoadingTitle(true);
      const loaded = await loadTitleById(id);
      if (!active) return;
      if (loaded) {
        const prepared = await ensureTitlePrepared(loaded);
        if (!active) return;
        setItem(prepared);
        cacheTitleLocally(prepared);
        void persistTitleToFirestore(prepared);
      } else {
        setItem(null);
      }
      setLoadingTitle(false);
    };
    void init();
    return () => {
      active = false;
    };
  }, [id]);

  // Load episode inventory
  useEffect(() => {
    if (playbackLocked || !item || item.titleId !== id) return;
    if (item.category === 'Movies') {
      setInventory([]);
      setInventoryReady(true);
      setInventoryBusy(false);
      setInventoryNotice('Movie selected');
      return;
    }
    const controller = new AbortController();
    setInventoryBusy(true);
    fetchEpisodeInventory(item, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setInventory(res.inventory);
        setInventoryReady(res.ready);
        setInventoryNotice(res.notice);
        if (res.ready && res.inventory.length > 0) {
          const exact = res.inventory.find(
            (v) => v.season === season && v.episode === episode
          );
          if (!exact) {
            const sameSeason = res.inventory.filter((v) => v.season === season);
            const fallback =
              sameSeason.length > 0
                ? sameSeason[sameSeason.length - 1]
                : res.inventory[0];
            if (fallback) {
              setSeason(fallback.season);
              setEpisode(fallback.episode);
            }
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setInventoryBusy(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, item, playbackLocked]);

  // Sync query params & watch history
  useEffect(() => {
    if (playbackLocked || !item || item.titleId !== id) return;
    setManualSeason(String(season));
    setManualEpisode(String(episode));
    const next = new URLSearchParams(searchParams);
    if (item.category !== 'Movies') {
      next.set('season', String(season));
      next.set('episode', String(episode));
    }
    next.set('source', activeServer);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true, state: location.state });
    }
    void recordWatchHistory(item, season, episode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, item?.titleId, season, episode, activeServer, user?.uid, playbackLocked]);

  const nextUntriedServer = useCallback(
    (targetItem: CatalogItem, targetSeason: number): ServerKey | null => {
      return (
        FALLBACK_ORDER.find(
          (key) =>
            visibleServers.includes(key) &&
            isServerEligible(targetItem, key, targetSeason) &&
            !triedServersRef.current.has(key)
        ) || null
      );
    },
    [visibleServers]
  );

  const attemptServerChain = useCallback(
    async (
      startKey: ServerKey,
      options: {
        reset?: boolean;
        automatic?: boolean;
        startAtSec?: number;
        explicitStartParam?: boolean;
      } = {}
    ) => {
      if (playbackLocked || !item) return;
      if (options.reset) {
        triedServersRef.current = new Set();
        setExhausted(false);
      }

      const epoch = ++runEpochRef.current;
      let key: ServerKey | null = visibleServers.includes(startKey)
        ? startKey
        : visibleServers[0] || null;
      let isAuto = Boolean(options.automatic);
      setSwitchBusy(true);
      setStatusError(false);

      try {
        while (key && epoch === runEpochRef.current) {
          if (triedServersRef.current.has(key) || !visibleServers.includes(key)) {
            key = nextUntriedServer(item, season);
            continue;
          }
          triedServersRef.current.add(key);
          setStatusMessage(
            `${isAuto ? 'Trying' : 'Preparing'} ${serverLabels[key]} for ${
              item.category === 'Movies' ? 'this title' : `Season ${season} Episode ${episode}`
            }…`
          );

          try {
            if (!isServerEligible(item, key, season)) {
              throw new Error('Not available yet.');
            }
            const nonce = generateAttemptToken();
            const prepared = await prepareServerPlayback({
              item,
              server: key,
              season,
              episode,
              attemptToken: nonce,
              inventory,
              brandName: branding.appName || 'ZeoStream',
              autoplay: true,
              startAtSec: options.startAtSec,
              explicitStartParam: options.explicitStartParam,
              allowVidriftDownload: canDownloadVidrift,
              preferredSubLang: preferredSubLangRef.current,
            });
            if (epoch !== runEpochRef.current) return;
            attemptTokenRef.current = nonce;
            embedEndedKeyRef.current = '';
            vidriftTriedSubsRef.current = new Set();
            brokenSubCodesRef.current = new Set(prepared.brokenSubCodes);
            vidriftTrackUrlMapRef.current = new Map(
              prepared.subtitleTracks.map((t) => [t.code, t.url])
            );
            vidriftStateReceivedRef.current = false;
            vidriftCommandBlockedRef.current = false;
            backupCuesRef.current = [];
            backupCuesCacheRef.current = new Map();
            vidriftClockRef.current = { time: 0, at: performance.now() };
            vidriftUserOffRef.current = preferredSubLangRef.current === 'off';

            const validPreTracks = prepared.subtitleTracks.filter(
              (t) => !brokenSubCodesRef.current.has(t.code)
            );
            setVidriftSubtitles(
              validPreTracks.length > 0
                ? [
                    { value: 'off', label: 'Off' },
                    ...validPreTracks.map((t) => ({ value: t.code, label: t.label })),
                  ]
                : []
            );
            setVidriftQualities([]);
            setVidriftActiveQuality('auto');
            setVidriftAudios([]);
            const initialActiveSub =
              preferredSubLangRef.current === 'off'
                ? 'off'
                : prepared.verifiedSubCode || validPreTracks[0]?.code || 'en';
            setVidriftActiveSub(initialActiveSub);
            setVidriftPaused(true);
            setVidriftHasStarted(false);
            setVidriftBackupNeeded(false);
            setBackupCaptionText('');
            setPlayerControlsOpen(false);
            setIframeUpNextCountdown(null);
            setActiveServer(key);
            setEmbedUrl(prepared.url);
            setReloadNonce((n) => n + 1);
            setExhausted(false);
            setStatusError(false);
            setStatusMessage(
              `${serverLabels[key]} selected. Press Play. Use Reload if the player stalls.`
            );

            // Preload backup cues for verified subtitle track in background
            if (initialActiveSub !== 'off') {
              const trackUrl = vidriftTrackUrlMapRef.current.get(initialActiveSub);
              if (trackUrl) {
                void fetchAndParseVidriftSubtitle(trackUrl).then((cues) => {
                  if (epoch !== runEpochRef.current) return;
                  if (cues.length > 0) {
                    backupCuesCacheRef.current.set(initialActiveSub, cues);
                    if (backupCuesRef.current.length === 0) {
                      backupCuesRef.current = cues;
                    }
                  }
                });
              }
            }
            return;
          } catch {
            if (epoch !== runEpochRef.current) return;
            if (!autoSwitch) {
              setActiveServer(key);
              setEmbedUrl('');
              setStatusError(true);
              setStatusMessage('Not available yet.');
              return;
            }
            key = nextUntriedServer(item, season);
            isAuto = true;
          }
        }

        if (epoch === runEpochRef.current) {
          setEmbedUrl('');
          setExhausted(true);
          setStatusError(true);
          setStatusMessage('Not available yet.');
        }
      } finally {
        if (epoch === runEpochRef.current) setSwitchBusy(false);
      }
    },
    [
      playbackLocked,
      item,
      season,
      episode,
      inventory,
      autoSwitch,
      nextUntriedServer,
      visibleServers,
      serverLabels,
      branding.appName,
      canDownloadVidrift,
    ]
  );

  // Sync active VidRift iframe immediately if Owner toggles VidRift download permission live
  useEffect(() => {
    const prev = prevCanDownloadVidriftRef.current;
    prevCanDownloadVidriftRef.current = canDownloadVidrift;
    if (prev === canDownloadVidrift) return;
    if (
      playbackLocked ||
      !item ||
      item.category === 'AI Dramas' ||
      activeServer !== 'vidrift' ||
      !embedUrl
    ) {
      return;
    }
    void attemptServerChain('vidrift', { reset: false });
  }, [canDownloadVidrift, playbackLocked, item, activeServer, embedUrl, attemptServerChain]);

  const activeInventoryItem = useMemo(
    () => inventory.find((v) => v.season === season && v.episode === episode) || null,
    [inventory, season, episode]
  );

  // Trigger player preparation when item / episode changes
  useEffect(() => {
    if (playbackLocked || !item) {
      if (playbackLocked) setEmbedUrl('');
      return;
    }
    if (item.category === 'AI Dramas') {
      return;
    }
    if (item.category !== 'Movies' && inventoryReady && inventory.length === 0) {
      setEmbedUrl('');
      setStatusError(true);
      setStatusMessage(
        inventoryNotice || 'No aired playable episodes are available for this title yet.'
      );
      return;
    }
    void attemptServerChain(activeServer, { reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playbackLocked,
    item?.titleId,
    season,
    episode,
    inventoryReady,
    inventory.length,
  ]);

  const switchToDrama = useCallback(
    (target: CatalogItem, replaceHistory = false) => {
      setDramaVideoError(false);
      setDramaVideoPayload(null);
      setSeason(1);
      setEpisode(1);
      setMoreDramas((prev) => prev.filter((d) => d.titleId !== target.titleId));
      navigate(`/watch/${encodeURIComponent(target.titleId)}?season=1&episode=1`, {
        state: { item: target },
        replace: replaceHistory,
      });
    },
    [navigate]
  );

  const moreDramasRef = useRef<CatalogItem[]>([]);
  moreDramasRef.current = moreDramas;

  const loadMorePlayableDramas = useCallback(
    async (pageToLoad: number, replace = false, signal?: AbortSignal) => {
      if (!item || item.category !== 'AI Dramas') return;
      setMoreDramasLoading(true);
      try {
        const excludeIds = [
          item.titleId,
          ...moreDramasRef.current.map((d) => d.titleId),
        ];
        const res = await fetchPlayableDramas({
          page: pageToLoad,
          limit: 18,
          lang: dramaLang,
          exclude: replace ? [item.titleId] : excludeIds,
          signal,
        });
        if (signal?.aborted) return;
        setMoreDramas((prev) => {
          const base = replace ? [] : prev;
          return dedupeItems(filterPlayableDramas([...base, ...res.items])).filter(
            (d) => d.titleId !== item.titleId
          );
        });
        setMoreDramasPage(res.nextPage);
        setMoreDramasHasMore(res.hasMore && res.items.length > 0);
      } catch {
        // Ignore transient feeder errors while keeping current queue
      } finally {
        if (!signal?.aborted) setMoreDramasLoading(false);
      }
    },
    [item?.titleId, item?.category, dramaLang]
  );

  const categoryBlocked = Boolean(item && !isCategoryEnabled(item.category));

  // Keep AI Drama playable queue populated when watching AI Dramas
  useEffect(() => {
    if (playbackLocked || !item || item.category !== 'AI Dramas' || categoryBlocked) {
      setMoreDramas([]);
      return;
    }
    const controller = new AbortController();
    setMoreDramasPage(1);
    setMoreDramasHasMore(true);
    void loadMorePlayableDramas(1, true, controller.signal);
    return () => controller.abort();
  }, [playbackLocked, item?.titleId, item?.category, categoryBlocked, dramaLang, loadMorePlayableDramas]);

  // Listen for runtime unplayable markings and remove immediately from queue
  useEffect(() => {
    const onUnplayable = (evt: Event) => {
      const badId = (evt as CustomEvent<{ titleId?: string }>).detail?.titleId;
      if (!badId) return;
      setMoreDramas((prev) => prev.filter((d) => d.titleId !== badId));
    };
    window.addEventListener(DRAMA_UNPLAYABLE_EVENT, onUnplayable);
    return () => window.removeEventListener(DRAMA_UNPLAYABLE_EVENT, onUnplayable);
  }, []);

  // Fetch Anichin AI Drama stream when watching AI Dramas
  useEffect(() => {
    if (
      playbackLocked ||
      !item ||
      item.titleId !== id ||
      item.category !== 'AI Dramas' ||
      categoryBlocked
    ) {
      setDramaVideoPayload(null);
      setDramaVideoError(false);
      setDramaVideoLoading(false);
      return;
    }
    if (!inventoryReady) return;
    const ref = extractDramaRef(item);
    if (!ref) {
      setDramaVideoPayload(null);
      setDramaVideoError(true);
      setStatusError(true);
      setStatusMessage('Not available yet.');
      return;
    }
    const matchedEp = inventory.find((v) => v.season === season && v.episode === episode);
    const epNumber = String(matchedEp?.episode || episode);
    const controller = new AbortController();
    setDramaVideoLoading(true);
    setDramaVideoError(false);
    setStatusError(false);
    setStatusMessage(`Loading AI Drama stream for Episode ${episode}…`);

    const isExplicitRetry = dramaRetryNonce !== lastDramaRetryNonceRef.current;
    lastDramaRetryNonceRef.current = dramaRetryNonce;

    fetchDramaVideo(
      ref.dramaId,
      epNumber,
      dramaLang,
      controller.signal,
      isExplicitRetry
    )
      .then((payload) => {
        if (controller.signal.aborted) return;
        setDramaVideoPayload(payload);
        setDramaVideoLoading(false);
        if (payload.locked) {
          setDramaVideoError(true);
          setStatusError(true);
          setStatusMessage(`Episode ${episode} is locked by the upstream catalog.`);
        } else if (!payload.streams || payload.streams.length === 0) {
          setDramaVideoError(true);
          setStatusError(true);
          setStatusMessage(`Episode ${episode} is currently unavailable from this provider.`);
        } else {
          setDramaVideoError(false);
          setStatusError(false);
          setStatusMessage(
            'Stream ready. Choose quality or subtitles inside the player.'
          );
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDramaVideoPayload(null);
        setDramaVideoError(true);
        setDramaVideoLoading(false);
        setStatusError(true);
        setStatusMessage('Not available yet.');
      });

    return () => controller.abort();
  }, [playbackLocked, id, item, categoryBlocked, inventoryReady, inventory, season, episode, dramaLang, dramaRetryNonce]);

  const handleCurrentDramaPlaybackFailed = useCallback(() => {
    if (!item || item.category !== 'AI Dramas') return;
    setDramaVideoError(true);
    setStatusError(true);
    if (dramaVideoPayload?.locked) {
      setStatusMessage(`Episode ${episode} is locked by the upstream catalog.`);
    } else if (!dramaVideoPayload?.streams?.length) {
      setStatusMessage(`Episode ${episode} is currently unavailable from this provider.`);
    } else {
      setStatusMessage('Stream could not start. Click Retry stream or switch quality.');
    }
  }, [item, dramaVideoPayload, episode]);

  // Episode navigation helpers
  const seasonsList = useMemo(
    () => [...new Set(inventory.map((v) => v.season))].sort((a, b) => a - b),
    [inventory]
  );
  const episodesInSeason = useMemo(
    () => inventory.filter((v) => v.season === season),
    [inventory, season]
  );
  const filteredEpisodesInSeason = useMemo(() => {
    const q = episodeFilterQuery.trim().toLowerCase();
    const base = !q
      ? episodesInSeason
      : episodesInSeason.filter(
          (ep) =>
            String(ep.episode).includes(q) ||
            `ep ${ep.episode}`.includes(q) ||
            `episode ${ep.episode}`.includes(q) ||
            (ep.name || '').toLowerCase().includes(q) ||
            (ep.description || '').toLowerCase().includes(q)
        );
    return episodeSortDesc ? [...base].reverse() : base;
  }, [episodesInSeason, episodeFilterQuery, episodeSortDesc]);

  const currentInvIdx = useMemo(
    () => inventory.findIndex((v) => v.season === season && v.episode === episode),
    [inventory, season, episode]
  );

  const hasPrevEpisode = useMemo(() => {
    if (!item || item.category === 'Movies') return false;
    return inventoryReady && inventory.length > 0 ? currentInvIdx > 0 : episode > 1;
  }, [item, inventoryReady, inventory.length, currentInvIdx, episode]);

  const hasNextEpisode = useMemo(() => {
    if (!item || item.category === 'Movies') return false;
    return inventoryReady && inventory.length > 0
      ? currentInvIdx >= 0 && currentInvIdx < inventory.length - 1
      : true;
  }, [item, inventoryReady, inventory.length, currentInvIdx]);

  const nextEpisodeObj = useMemo(() => {
    if (!hasNextEpisode) return null;
    if (inventoryReady && currentInvIdx >= 0 && currentInvIdx < inventory.length - 1) {
      return inventory[currentInvIdx + 1];
    }
    return null;
  }, [hasNextEpisode, inventoryReady, inventory, currentInvIdx]);

  const nextEpisodeLabel = nextEpisodeObj
    ? `S${nextEpisodeObj.season} · Ep ${nextEpisodeObj.episode}${nextEpisodeObj.name ? ` — ${nextEpisodeObj.name}` : ''}`
    : `S${season} · Ep ${episode + 1}`;

  const goToPrevEpisode = useCallback(() => {
    if (!item || item.category === 'Movies') return;
    setIframeUpNextCountdown(null);
    if (inventoryReady && currentInvIdx > 0) {
      const prev = inventory[currentInvIdx - 1];
      setSeason(prev.season);
      setEpisode(prev.episode);
    } else if ((!inventoryReady || inventory.length === 0) && episode > 1) {
      setEpisode((e) => Math.max(1, e - 1));
    }
  }, [item, inventoryReady, inventory, currentInvIdx, episode]);

  const goToNextEpisode = useCallback(() => {
    if (!item || item.category === 'Movies') return;
    setIframeUpNextCountdown(null);
    if (inventoryReady && currentInvIdx >= 0 && currentInvIdx < inventory.length - 1) {
      const next = inventory[currentInvIdx + 1];
      setSeason(next.season);
      setEpisode(next.episode);
    } else if (!inventoryReady || inventory.length === 0) {
      setEpisode((e) => e + 1);
    }
  }, [item, inventoryReady, inventory, currentInvIdx]);

  // Reset countdown and keep active episode centered inside the side Episodes panel
  useEffect(() => {
    setIframeUpNextCountdown(null);
    embedEndedKeyRef.current = '';
    const listEl = episodeListRef.current;
    if (!listEl) return;
    const activeBtn = listEl.querySelector<HTMLElement>('[data-active-episode="true"]');
    if (!activeBtn) return;
    const targetTop =
      activeBtn.offsetTop - listEl.clientHeight / 2 + activeBtn.clientHeight / 2;
    listEl.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [season, episode, inventory.length]);

  // Keyboard shortcuts (ArrowUp / ArrowDown) for quick TikTok-style episode switching
  useEffect(() => {
    if (!item || item.category === 'Movies') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'ArrowDown' && hasNextEpisode) {
        e.preventDefault();
        goToNextEpisode();
      } else if (e.key === 'ArrowUp' && hasPrevEpisode) {
        e.preventDefault();
        goToPrevEpisode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    item,
    hasNextEpisode,
    hasPrevEpisode,
    goToNextEpisode,
    goToPrevEpisode,
  ]);

  // Countdown auto-advance timer for iframe embeds (Movies/Anime/TV Series)
  useEffect(() => {
    if (iframeUpNextCountdown === null) return;
    if (iframeUpNextCountdown <= 0) {
      setIframeUpNextCountdown(null);
      goToNextEpisode();
      return;
    }
    const timer = window.setTimeout(() => {
      setIframeUpNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [iframeUpNextCountdown, goToNextEpisode]);

  const sendVidriftCommand = useCallback((payload: Record<string, unknown>) => {
    try {
      vidriftIframeRef.current?.contentWindow?.postMessage(payload, 'https://embed.vidrift.net');
    } catch {
      // Ignore cross-origin postMessage hiccup
    }
  }, []);

  const loadBackupCuesForTrack = useCallback(async (trackCode: string) => {
    if (!trackCode || trackCode === 'off') {
      backupCuesRef.current = [];
      setBackupCaptionText('');
      return true;
    }
    const cached = backupCuesCacheRef.current.get(trackCode);
    if (cached && cached.length > 0) {
      backupCuesRef.current = cached;
      return true;
    }
    const trackUrl = vidriftTrackUrlMapRef.current.get(trackCode);
    if (!trackUrl) return true;
    const cues = await fetchAndParseVidriftSubtitle(trackUrl);
    if (cues.length > 0) {
      backupCuesCacheRef.current.set(trackCode, cues);
      backupCuesRef.current = cues;
      return true;
    }
    brokenSubCodesRef.current.add(trackCode);
    return false;
  }, []);

  const handleSelectVidriftSubtitle = useCallback(
    (trackValue: string) => {
      setVidriftActiveSub(trackValue);
      vidriftUserOffRef.current = trackValue === 'off';
      const baseLang =
        trackValue === 'off'
          ? 'off'
          : trackValue
              .replace(/^(?:bb|mb|mp)-/i, '')
              .split('-')[0]
              .toLowerCase() || 'en';
      setPreferredSubLang(baseLang);
      try {
        localStorage.setItem('as.vidriftSubLang.v1', baseLang);
      } catch {
        // Ignore storage errors
      }
      if (trackValue === 'off') {
        setVidriftBackupNeeded(false);
        setBackupCaptionText('');
        backupCuesRef.current = [];
      } else {
        vidriftTriedSubsRef.current.add(trackValue);
        void loadBackupCuesForTrack(trackValue);
      }
      sendVidriftCommand({ type: 'vidrift:set', subtitle: trackValue });
    },
    [loadBackupCuesForTrack, sendVidriftCommand]
  );

  // Retry initial VidRift state handshake until embed player script registers its listener
  useEffect(() => {
    if (!embedUrl || activeServer !== 'vidrift' || item?.category === 'AI Dramas') {
      return;
    }
    const timers = [350, 1000, 2200, 4200].map((delay) =>
      window.setTimeout(() => {
        if (!vidriftStateReceivedRef.current) {
          sendVidriftCommand({ type: 'vidrift:get-state' });
        }
      }, delay)
    );
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [embedUrl, reloadNonce, activeServer, item?.category, sendVidriftCommand]);

  // Keep time synced & render backup captions if VidRift drops or blocks subtitles
  useEffect(() => {
    if (!vidriftBackupNeeded || vidriftPaused || !vidriftHasStarted || vidriftUserOffRef.current) {
      if (vidriftUserOffRef.current || !vidriftBackupNeeded) {
        setBackupCaptionText('');
      }
      return;
    }
    const pollId = window.setInterval(() => {
      sendVidriftCommand({ type: 'vidrift:get-state' });
    }, 250);

    let rafId = 0;
    const tick = () => {
      const cues = backupCuesRef.current;
      if (cues.length > 0) {
        const elapsedSec =
          ((performance.now() - vidriftClockRef.current.at) / 1000) *
          (vidriftSpeedRef.current || 1);
        const t = vidriftClockRef.current.time + elapsedSec - (vidriftSubOffsetRef.current || 0);
        const match = cues.find((c) => t >= c.start && t <= c.end);
        const nextText = match ? match.text : '';
        setBackupCaptionText((prev) => (prev === nextText ? prev : nextText));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.clearInterval(pollId);
      window.cancelAnimationFrame(rafId);
    };
  }, [vidriftBackupNeeded, vidriftPaused, vidriftHasStarted, sendVidriftCommand]);

  // PostMessage listener for detected player failure, subtitle state/auto-recovery & auto-next end detection
  useEffect(() => {
    const knownEmbedOrigins = new Set([
      'https://embed.vidrift.net',
    ]);

    const onMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== 'object') return;
      if (
        event.origin === window.location.origin &&
        event.data.type === 'HS_PLAYER_FAILED' &&
        event.data.attempt === attemptTokenRef.current
      ) {
        if (!item) return;
        const next = nextUntriedServer(item, season);
        if (autoSwitch && next) {
          void attemptServerChain(next, { automatic: true });
        } else {
          setEmbedUrl('');
          setStatusError(true);
          setStatusMessage('Not available yet.');
        }
        return;
      }

      if (!knownEmbedOrigins.has(event.origin)) return;

      const raw = event.data as Record<string, unknown>;
      if (raw.type === 'vidrift:command-error') {
        if (raw.reason === 'click-required') {
          vidriftTriedSubsRef.current.clear();
          vidriftCommandBlockedRef.current = true;
          if (!vidriftUserOffRef.current && preferredSubLangRef.current !== 'off') {
            setVidriftBackupNeeded(true);
          }
        }
        return;
      }

      if (raw.type === 'vidrift:state') {
        vidriftStateReceivedRef.current = true;
        const rawSubs = Array.isArray(raw.subtitles) ? raw.subtitles : [];
        const normalizedSubs = rawSubs
          .map((entry) => {
            if (!entry || typeof entry !== 'object') return null;
            const obj = entry as Record<string, unknown>;
            const value = String(obj.value ?? '').trim();
            const label = String(obj.label ?? value).trim();
            if (!value) return null;
            return { value, label };
          })
          .filter((x): x is { value: string; label: string } => Boolean(x))
          .filter((x) => x.value === 'off' || !brokenSubCodesRef.current.has(x.value));

        if (normalizedSubs.length > 0) {
          setVidriftSubtitles(normalizedSubs);
        }

        const rawQualities = Array.isArray(raw.qualities) ? raw.qualities : [];
        const normalizedQualities = rawQualities
          .map((entry) => {
            if (!entry || typeof entry !== 'object') return null;
            const obj = entry as Record<string, unknown>;
            const value = String(obj.value ?? '').trim();
            const label = String(obj.label ?? value).trim();
            if (!value) return null;
            return { value, label };
          })
          .filter((x): x is { value: string; label: string } => Boolean(x));
        if (normalizedQualities.length > 0) {
          setVidriftQualities(normalizedQualities);
        }
        if (raw.quality != null) setVidriftActiveQuality(String(raw.quality));

        const rawAudios = Array.isArray(raw.audios) ? raw.audios : [];
        const normalizedAudios = rawAudios
          .map((entry) => {
            if (!entry || typeof entry !== 'object') return null;
            const obj = entry as Record<string, unknown>;
            const value = String(obj.value ?? '').trim();
            const label = String(obj.label ?? value).trim();
            if (!value) return null;
            return { value, label };
          })
          .filter((x): x is { value: string; label: string } => Boolean(x));
        if (normalizedAudios.length > 0) {
          setVidriftAudios(normalizedAudios);
        }
        if (raw.audio != null) setVidriftActiveAudio(String(raw.audio));
        if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) {
          setVidriftVolume(Math.max(0, Math.min(1, raw.volume)));
        }
        if (typeof raw.muted === 'boolean') setVidriftMuted(raw.muted);
        if (typeof raw.speed === 'number' && Number.isFinite(raw.speed)) {
          setVidriftSpeed(raw.speed);
        }
        if (typeof raw.subtitleOffset === 'number' && Number.isFinite(raw.subtitleOffset)) {
          setVidriftSubOffset(raw.subtitleOffset);
        }
        const subStyle =
          raw.subtitleStyle && typeof raw.subtitleStyle === 'object'
            ? (raw.subtitleStyle as Record<string, unknown>)
            : null;
        if (subStyle && typeof subStyle.size === 'number' && Number.isFinite(subStyle.size)) {
          setVidriftSubSize(subStyle.size);
        }

        const isPaused = raw.paused !== false;
        const curPos = Number(raw.currentTime || 0);
        setVidriftPaused(isPaused);
        vidriftClockRef.current = { time: curPos, at: performance.now() };
        const hasPlaybackStarted = !isPaused || curPos > 0;
        if (hasPlaybackStarted) {
          setVidriftHasStarted(true);
        }

        const currentSub = typeof raw.subtitle === 'string' ? raw.subtitle.trim() : 'off';
        const isCurrentBroken = Boolean(currentSub && brokenSubCodesRef.current.has(currentSub));

        // If VidRift selected a valid non-off track and wasn't blocked, let VidRift render captions
        if (currentSub && currentSub !== 'off' && !isCurrentBroken) {
          setVidriftActiveSub(currentSub);
          setVidriftBackupNeeded(false);
          setBackupCaptionText('');
          void loadBackupCuesForTrack(currentSub).then((ok) => {
            if (!ok) {
              setVidriftSubtitles((prev) => prev.filter((p) => p.value !== currentSub));
              sendVidriftCommand({ type: 'vidrift:get-state' });
            }
          });
          return;
        }

        // Subtitles are 'off' or a confirmed broken/cue-less file
        if (vidriftUserOffRef.current || preferredSubLangRef.current === 'off') {
          setVidriftActiveSub('off');
          setVidriftBackupNeeded(false);
          return;
        }

        const selectableSubs = normalizedSubs.filter((s) => s.value !== 'off');
        if (hasPlaybackStarted && selectableSubs.length > 0) {
          const pref = preferredSubLangRef.current.toLowerCase();
          const untried = selectableSubs.filter((s) => !vidriftTriedSubsRef.current.has(s.value));
          const pool = untried.length > 0 ? untried : selectableSubs;
          const matchPref =
            pool.find((s) => s.value.toLowerCase() === pref) ||
            pool.find(
              (s) =>
                s.value.toLowerCase().includes(pref) ||
                s.label.toLowerCase().includes(pref === 'en' ? 'english' : pref)
            ) ||
            pool.find(
              (s) =>
                s.value.toLowerCase().includes('en') ||
                s.label.toLowerCase().includes('english')
            ) ||
            pool[0];

          if (matchPref) {
            setVidriftActiveSub(matchPref.value);
            if (!vidriftTriedSubsRef.current.has(matchPref.value)) {
              vidriftTriedSubsRef.current.add(matchPref.value);
              void loadBackupCuesForTrack(matchPref.value).then((ok) => {
                if (ok) {
                  sendVidriftCommand({ type: 'vidrift:set', subtitle: matchPref.value });
                } else {
                  setVidriftSubtitles((prev) => prev.filter((p) => p.value !== matchPref.value));
                  sendVidriftCommand({ type: 'vidrift:get-state' });
                }
              });
            }
            // Show backup overlay immediately whenever VidRift dropped/blocked captions while playing
            if (isCurrentBroken || currentSub === 'off' || vidriftCommandBlockedRef.current) {
              setVidriftBackupNeeded(true);
            }
          }
        }
        return;
      }

      const nested =
        raw.data && typeof raw.data === 'object'
          ? (raw.data as Record<string, unknown>)
          : raw;
      const evtName = String(nested.event || raw.event || raw.type || '').toLowerCase();
      const curTime = Number(nested.currentTime ?? nested.time ?? 0);
      const durTime = Number(nested.duration ?? 0);

      if (evtName === 'vidrift:paused') {
        setVidriftPaused(true);
      }

      if (
        evtName === 'play' ||
        evtName === 'vidrift:unpaused' ||
        (evtName === 'timeupdate' && curTime > 0 && durTime <= 0)
      ) {
        setStatusError(false);
        setStatusMessage(`${serverLabels[activeServer]} playing.`);
        setVidriftPaused(false);
        setVidriftHasStarted(true);
        if (evtName === 'play' || evtName === 'vidrift:unpaused') {
          vidriftTriedSubsRef.current.clear();
          vidriftCommandBlockedRef.current = false;
        }
        sendVidriftCommand({ type: 'vidrift:get-state' });
      }

      const nearEnd = durTime > 30 && curTime > 0 && durTime - curTime <= 1.5;
      const isEnded =
        evtName === 'ended' || evtName === 'complete' || evtName === 'finish' || nearEnd;
      const currentEpKey = `${item?.titleId || ''}_${season}_${episode}_${attemptTokenRef.current}`;

      if (
        isEnded &&
        item &&
        item.category !== 'Movies' &&
        autoPlayNext &&
        hasNextEpisode &&
        embedEndedKeyRef.current !== currentEpKey
      ) {
        embedEndedKeyRef.current = currentEpKey;
        setIframeUpNextCountdown(2);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    activeServer,
    autoPlayNext,
    autoSwitch,
    attemptServerChain,
    episode,
    hasNextEpisode,
    item,
    nextUntriedServer,
    season,
    sendVidriftCommand,
    serverLabels,
  ]);

  const handleTryNextServer = () => {
    if (!item || switchBusy) return;
    triedServersRef.current.add(activeServer);
    const next = nextUntriedServer(item, season);
    if (!next) {
      setExhausted(true);
      setStatusError(true);
      setStatusMessage(
        'All compatible server options have been tried in this round. Retry a server or report the problem.'
      );
      return;
    }
    void attemptServerChain(next);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      {lightsDimmed && (
        <div
          onClick={() => setLightsDimmed(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/80 transition-opacity duration-200 cursor-pointer"
        />
      )}

      <main className="flex-1 w-full min-w-0 max-w-[1440px] mx-auto px-2.5 sm:px-4 md:px-6 py-2.5 sm:py-5 space-y-3.5 sm:space-y-6">
        {/* Compact Top Breadcrumb Trail */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 sm:gap-2 min-w-0 text-[11px] sm:text-xs text-muted overflow-hidden"
          >
            <button
              type="button"
              onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
              className="inline-flex items-center gap-1 min-h-[28px] px-2 rounded-lg bg-surface border border-subtle text-secondary hover:text-primary hover:border-accent/60 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Back</span>
            </button>
            <Link to="/" className="hover:text-primary transition-colors shrink-0">
              Home
            </Link>
            {item && (
              <>
                <span aria-hidden="true">›</span>
                <Link
                  to={`/?category=${encodeURIComponent(item.category)}`}
                  className="hover:text-primary transition-colors shrink-0"
                >
                  {item.category}
                </Link>
                <span aria-hidden="true">›</span>
                <span className="text-secondary truncate font-medium">{item.name}</span>
                <span aria-hidden="true" className="shrink-0">
                  ›
                </span>
                <span className="text-accent font-semibold shrink-0 tabular-nums">
                  {item.category === 'Movies'
                    ? 'Feature Film'
                    : `S${season} · Ep ${episode}`}
                </span>
              </>
            )}
          </nav>
        </div>

        {loadingTitle || accessChecking ? (
          <div className="rounded-2xl bg-surface border border-subtle p-8 sm:p-12 text-center text-xs sm:text-sm text-secondary">
            Preparing watch room…
          </div>
        ) : !item ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3">
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">No valid title selected</h2>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast font-semibold text-xs sm:text-sm cursor-pointer"
            >
              Back to catalog
            </button>
          </div>
        ) : categoryBlocked ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3">
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              {item.category} currently unavailable
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              This category is currently turned off by the app owner.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast font-semibold text-xs sm:text-sm cursor-pointer"
            >
              Back to catalog
            </button>
          </div>
        ) : requiresLoginToWatch ? (
          <div className="max-w-lg mx-auto rounded-2xl bg-surface border border-strong p-6 sm:p-10 text-center space-y-4 shadow-xl">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-elevated border border-strong flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 sm:w-7 sm:h-7 text-accent" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-primary">
                Sign in to start watching
              </h2>
              <p className="text-xs sm:text-sm text-secondary leading-relaxed">
                Public guest streaming is currently turned off by the app owner. Sign in to watch{' '}
                <span className="text-primary font-semibold">{item.name}</span> and save your watch
                history.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast font-semibold text-xs sm:text-sm cursor-pointer transition-colors"
              >
                Sign in and continue
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary font-semibold text-xs sm:text-sm cursor-pointer transition-colors"
              >
                Keep browsing
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* ---------------- 3-COLUMN STAGE: LEFT POSTER & DETAILS | CENTER PLAYER & DOCK | RIGHT EPISODES ---------------- */}
            <section
              className={
                theaterMode
                  ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start'
                  : item.category === 'Movies'
                    ? 'grid grid-cols-1 lg:grid-cols-[245px_minmax(0,1fr)] xl:grid-cols-[265px_minmax(0,1fr)] gap-4 items-start'
                    : 'grid grid-cols-1 lg:grid-cols-[235px_minmax(0,1fr)_305px] xl:grid-cols-[255px_minmax(0,1fr)_335px] gap-4 items-start'
              }
            >
              {/* LEFT SIDEBAR: Poster, Metadata, Synopsis & List Actions */}
              <aside
                className={`rounded-xl sm:rounded-2xl bg-surface border border-subtle p-3.5 sm:p-4 space-y-3.5 ${
                  theaterMode ? 'order-2 lg:order-2' : 'order-3 lg:order-1'
                }`}
              >
                <div className="w-36 sm:w-44 lg:w-full mx-auto aspect-[2/3] rounded-xl overflow-hidden bg-canvas border border-subtle shadow-lg">
                  <MediaImage
                    src={item.poster}
                    alt={item.name}
                    fallbackText={item.name}
                    priority
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="text-center space-y-1.5">
                  <h1 className="font-display text-base sm:text-lg font-bold text-primary leading-snug break-words">
                    {item.name}
                  </h1>
                  <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-muted tabular-nums">
                    {item.rating && item.rating !== 'Not yet rated' && (
                      <span className="text-accent font-semibold">★ {item.rating}</span>
                    )}
                    {item.episodes ? <span>{item.episodes} Eps</span> : null}
                    <span>{item.category}</span>
                    {(item.yearSpan || item.year) && <span>{item.yearSpan || item.year}</span>}
                  </div>
                </div>

                {item.synopsis && (
                  <div className="space-y-1">
                    <p
                      className={`text-xs text-secondary leading-relaxed ${
                        synopsisExpanded ? '' : 'line-clamp-4'
                      }`}
                    >
                      {item.synopsis}
                    </p>
                    {item.synopsis.length > 150 && (
                      <button
                        type="button"
                        onClick={() => setSynopsisExpanded((v) => !v)}
                        className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                      >
                        {synopsisExpanded ? 'Show less' : 'Read more'}
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-2.5 border-t border-subtle space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-muted shrink-0">Category:</span>
                    <Link
                      to={`/?category=${encodeURIComponent(item.category)}`}
                      className="text-accent hover:underline font-medium text-right"
                    >
                      {item.category}
                    </Link>
                  </div>
                  {(item.yearSpan || item.year) && (
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-muted shrink-0">Year:</span>
                      <span className="text-primary font-mono tabular-nums text-right">
                        {item.yearSpan || item.year}
                      </span>
                    </div>
                  )}
                  {item.genres && (
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-muted shrink-0">Genres:</span>
                      <span className="text-accent text-right leading-snug">{item.genres}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-subtle space-y-2">
                  <button
                    type="button"
                    disabled={savingList}
                    onClick={() => void handleToggleSave()}
                    className={`w-full min-h-[36px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      saved
                        ? 'bg-accent/15 border-accent text-accent'
                        : 'bg-elevated border-strong hover:border-accent/60 text-primary'
                    }`}
                  >
                    {saved ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5 text-accent" />}
                    <span>{saved ? 'Saved in My List' : '+ My List'}</span>
                  </button>

                  <div
                    className={`grid gap-2 ${
                      item.category !== 'AI Dramas' || item.trailerYoutubeId
                        ? 'grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => (user ? setPlaylistOpen(true) : openAuthModal())}
                      className="min-h-[36px] px-2.5 rounded-xl bg-elevated border border-strong hover:border-accent/60 text-xs font-semibold text-primary inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ListPlus className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span>Save to list</span>
                    </button>

                    {(item.category !== 'AI Dramas' || item.trailerYoutubeId) && (
                      <button
                        type="button"
                        onClick={() => setTrailerOpen(true)}
                        className="min-h-[36px] px-2.5 rounded-xl bg-elevated border border-strong hover:border-accent/60 text-xs font-semibold text-primary inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Film className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span>Trailer</span>
                      </button>
                    )}
                  </div>
                </div>
              </aside>

              {/* CENTER COLUMN: Video Player + Action Toolbar + Now Watching & Server Dock */}
              <div
                className={`min-w-0 space-y-3 ${
                  theaterMode
                    ? 'lg:col-span-2 order-1'
                    : 'order-1 lg:order-2'
                }`}
              >
                <div className={lightsDimmed ? 'relative z-40' : ''}>
                  <div
                    ref={playerContainerRef}
                    className="w-full rounded-t-xl sm:rounded-t-2xl overflow-hidden bg-black border border-subtle flex flex-col shadow-2xl"
                  >
                    {/* Player Top Bar */}
                    <div className="flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2.5 bg-[#09090D] border-b border-white/10 shrink-0">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        {branding.emblemUrl && (
                          <img
                            src={branding.emblemUrl}
                            alt={branding.appName || 'ZeoStream'}
                            referrerPolicy="no-referrer"
                            className="w-3.5 h-3.5 sm:w-5 sm:h-5 rounded object-cover shrink-0"
                          />
                        )}
                        <span className="font-display text-[10.5px] sm:text-sm font-bold tracking-tight text-white shrink-0">
                          {branding.appName || 'ZeoStream'}
                        </span>
                        <span className="hidden sm:inline text-white/25" aria-hidden="true">
                          |
                        </span>
                        <span className="hidden sm:inline text-xs text-white/70 truncate">
                          {item.name}
                          {item.category !== 'Movies' ? ` · S${season} E${episode}` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        <span className="font-mono text-[9px] sm:text-[11px] text-white/65 px-1.5 sm:px-2 py-0.5 rounded bg-white/5 border border-white/10 max-w-[90px] sm:max-w-none truncate">
                          {item.category === 'AI Dramas'
                            ? 'AI Drama'
                            : serverLabels[activeServer]}
                        </span>
                        <button
                          type="button"
                          onClick={() => void togglePlayerFullscreen()}
                          aria-label={isPlayerFullscreen ? 'Exit player fullscreen' : 'Player fullscreen'}
                          title={
                            isPlayerFullscreen
                              ? 'Exit fullscreen'
                              : `Fullscreen with ${branding.appName || 'ZeoStream'} header`
                          }
                          className="h-6 w-6 sm:min-h-[30px] sm:min-w-[30px] inline-flex items-center justify-center rounded sm:rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                        >
                          {isPlayerFullscreen ? (
                            <Minimize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          ) : (
                            <Maximize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Centered Video Stage */}
                    <div
                      className={`relative w-full bg-black ${
                        isPlayerFullscreen
                          ? 'flex-1 min-h-0'
                          : item.category === 'AI Dramas'
                            ? 'h-[60vh] min-h-[300px] max-h-[560px] sm:h-[min(520px,calc(100vh-190px))] lg:h-[min(540px,calc(100vh-180px))]'
                            : 'aspect-video'
                      }`}
                    >
                      {item.category === 'AI Dramas' ? (
                        <DramaVideoPlayer
                          payload={dramaVideoPayload}
                          streamKey={`${id}:${season}:${episode}:${dramaLang}:${dramaRetryNonce}`}
                          episodeKey={`${id}:${season}:${episode}:${dramaLang}`}
                          loading={dramaVideoLoading || !inventoryReady}
                          error={dramaVideoError}
                          poster={item.poster}
                          downloadTitle={`${item.name} - S${season}E${episode}`}
                          autoPlayNext={autoPlayNext}
                          hasPrevEpisode={hasPrevEpisode}
                          hasNextEpisode={hasNextEpisode}
                          nextEpisodeLabel={nextEpisodeLabel}
                          hasNextDrama={moreDramas.length > 0}
                          nextDramaLabel={moreDramas[0]?.name || 'Next AI Drama'}
                          onPrevEpisode={goToPrevEpisode}
                          onNextEpisode={goToNextEpisode}
                          onNextDrama={
                            moreDramas[0]
                              ? () => switchToDrama(moreDramas[0])
                              : undefined
                          }
                          onPlaybackStarted={() => {
                            const ref = extractDramaRef(item);
                            if (ref && hasNextEpisode) {
                              const nextInv = currentInvIdx >= 0 ? inventory[currentInvIdx + 1] : null;
                              const nextEpNum = nextInv?.episode || episode + 1;
                              prefetchDramaVideo(ref.dramaId, String(nextEpNum), dramaLang);
                            }
                          }}
                          onPlaybackFailed={handleCurrentDramaPlaybackFailed}
                          onAutoRefresh={() => setDramaRetryNonce((n) => n + 1)}
                          onRetry={() => setDramaRetryNonce((n) => n + 1)}
                          onEnded={() => {
                            if (autoPlayNext && hasNextEpisode) {
                              goToNextEpisode();
                            }
                          }}
                        />
                      ) : embedUrl ? (
                        <>
                          <iframe
                            ref={vidriftIframeRef}
                            key={`${embedUrl}_${reloadNonce}`}
                            title={`${branding.appName || 'ZeoStream'} player — ${item.name}`}
                            src={embedUrl}
                            className="absolute inset-0 w-full h-full border-0"
                            allow={
                              activeServer === 'vidrift'
                                ? 'autoplay; fullscreen'
                                : 'autoplay; fullscreen; encrypted-media; picture-in-picture'
                            }
                            allowFullScreen
                            referrerPolicy="origin"
                            onLoad={() => {
                              if (activeServer === 'vidrift') {
                                sendVidriftCommand({ type: 'vidrift:get-state' });
                                window.setTimeout(
                                  () => sendVidriftCommand({ type: 'vidrift:get-state' }),
                                  1600
                                );
                              }
                            }}
                            onError={() => {
                              if (!item) return;
                              const next = nextUntriedServer(item, season);
                              if (autoSwitch && next) {
                                void attemptServerChain(next, { automatic: true });
                              } else {
                                setEmbedUrl('');
                                setStatusError(true);
                                setStatusMessage('Not available yet.');
                              }
                            }}
                          />

                          {activeServer !== 'vidrift' && (
                            <img
                              src="/assets/aistudio/zeostream_635152bf.png"
                              alt=""
                              aria-hidden="true"
                              className="pointer-events-none select-none absolute top-3 right-3 z-10 h-4 sm:h-5 w-auto opacity-80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]"
                            />
                          )}

                          {vidriftBackupNeeded && backupCaptionText && !vidriftUserOffRef.current && (
                            <div className="pointer-events-none select-none absolute inset-x-4 bottom-12 sm:bottom-14 z-15 flex justify-center">
                              <span
                                style={{ fontSize: `${(16 * (vidriftSubSize || 100)) / 100}px` }}
                                className="inline-block max-w-[85%] rounded-md bg-black/75 px-3 py-1 text-center font-medium leading-snug text-white whitespace-pre-line shadow-[0_2px_8px_rgba(0,0,0,0.9)]"
                              >
                                {backupCaptionText}
                              </span>
                            </div>
                          )}

                          {iframeUpNextCountdown !== null && (
                            <div className="absolute bottom-5 right-5 z-20 w-[min(92%,320px)] rounded-xl bg-[#0D0E14]/95 border border-accent/70 p-3 shadow-2xl flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-accent">
                                  Up Next in {iframeUpNextCountdown}s
                                </p>
                                <p className="text-xs font-semibold text-white truncate">
                                  {nextEpisodeLabel}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={goToNextEpisode}
                                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-accent text-accent-contrast text-xs font-semibold cursor-pointer"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                  Play
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIframeUpNextCountdown(null)}
                                  aria-label="Cancel auto-play"
                                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-white/10 text-white/80 hover:text-white cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                          <p className="text-sm text-secondary max-w-md">
                            {statusError ? 'Not available yet.' : statusMessage}
                          </p>
                          {exhausted && visibleServers[0] && (
                            <button
                              type="button"
                              onClick={() => void attemptServerChain(visibleServers[0], { reset: true })}
                              className="min-h-[34px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs font-semibold cursor-pointer"
                            >
                              Retry {serverLabels[visibleServers[0]]}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Attached Player Action Strip (matches reference bar under player) */}
                  <div className="rounded-b-xl sm:rounded-b-2xl bg-surface border-x border-b border-subtle px-2.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
                      {item.category !== 'Movies' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setAutoPlayNext((v) => !v)}
                            className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg border text-[11px] sm:text-xs font-semibold cursor-pointer transition-colors ${
                              autoPlayNext
                                ? 'bg-accent/15 border-accent/60 text-accent'
                                : 'bg-elevated/70 border-subtle text-muted hover:text-primary'
                            }`}
                          >
                            <span>Auto-Next: {autoPlayNext ? 'On' : 'Off'}</span>
                          </button>

                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!hasPrevEpisode}
                              onClick={goToPrevEpisode}
                              className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-elevated/70 hover:bg-elevated border border-subtle text-[11px] sm:text-xs font-semibold text-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <SkipBack className="w-3 h-3" />
                              <span>Prev</span>
                            </button>
                            <button
                              type="button"
                              disabled={!hasNextEpisode}
                              onClick={goToNextEpisode}
                              className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-elevated/70 hover:bg-elevated border border-subtle text-[11px] sm:text-xs font-semibold text-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <span>Next</span>
                              <SkipForward className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      {item.category !== 'AI Dramas' &&
                        activeServer === 'vidrift' &&
                        embedUrl && (
                          <>
                            <div className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg bg-elevated/80 border border-subtle text-[11px] font-semibold text-primary">
                              <Subtitles className="w-3.5 h-3.5 text-accent shrink-0" />
                              <select
                                aria-label="Switch subtitle track"
                                value={vidriftActiveSub}
                                disabled={vidriftSubtitles.length === 0}
                                onChange={(e) => handleSelectVidriftSubtitle(e.target.value)}
                                className="bg-transparent text-[11px] font-semibold text-primary focus:outline-none cursor-pointer max-w-[135px] sm:max-w-[175px] disabled:opacity-60"
                              >
                                {vidriftSubtitles.length === 0 ? (
                                  <option value="off" className="bg-[#12141E] text-white">
                                    Subtitles: Loading…
                                  </option>
                                ) : (
                                  vidriftSubtitles.map((sub) => (
                                    <option
                                      key={sub.value}
                                      value={sub.value}
                                      className="bg-[#12141E] text-white"
                                    >
                                      {sub.value === 'off' ? 'Subtitles: Off' : sub.label}
                                    </option>
                                  ))
                                )}
                              </select>
                            </div>

                            <div ref={playerControlsRef} className="relative">
                              <button
                                type="button"
                                onClick={() => {
                                  sendVidriftCommand({ type: 'vidrift:get-state' });
                                  setPlayerControlsOpen((v) => !v);
                                }}
                                aria-expanded={playerControlsOpen}
                                className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                  playerControlsOpen
                                    ? 'bg-accent/15 border-accent text-accent'
                                    : 'bg-elevated/70 hover:bg-elevated border-subtle hover:border-accent/60 text-primary'
                                }`}
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                                <span>Audio &amp; Quality</span>
                              </button>

                              {playerControlsOpen && (
                                <div className="absolute right-0 bottom-full mb-2 z-50 w-[290px] sm:w-[320px] rounded-xl bg-[#10121B] border border-strong shadow-2xl p-3 space-y-3 text-left">
                                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-subtle">
                                    <span className="text-xs font-bold text-primary">
                                      Player Audio, Quality &amp; CC
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setPlayerControlsOpen(false)}
                                      aria-label="Close player audio controls"
                                      className="p-1 rounded-lg text-muted hover:text-primary hover:bg-elevated cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  {/* Player Volume & Mute */}
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between text-[11px]">
                                      <span className="font-semibold text-secondary">
                                        Player Volume
                                      </span>
                                      <span className="font-mono text-accent tabular-nums">
                                        {vidriftMuted ? 'Muted' : `${Math.round(vidriftVolume * 100)}%`}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextMuted = !vidriftMuted;
                                          setVidriftMuted(nextMuted);
                                          sendVidriftCommand({ type: 'vidrift:set', muted: nextMuted });
                                        }}
                                        aria-label={vidriftMuted ? 'Unmute player' : 'Mute player'}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-elevated border border-subtle text-primary hover:border-accent/60 cursor-pointer shrink-0"
                                      >
                                        {vidriftMuted || vidriftVolume === 0 ? (
                                          <VolumeX className="w-3.5 h-3.5 text-cta" />
                                        ) : (
                                          <Volume2 className="w-3.5 h-3.5 text-accent" />
                                        )}
                                      </button>
                                      <input
                                        type="range"
                                        min={0}
                                        max={1}
                                        step={0.05}
                                        value={vidriftMuted ? 0 : vidriftVolume}
                                        onChange={(e) => {
                                          const nextVol = Number(e.target.value);
                                          setVidriftVolume(nextVol);
                                          setVidriftMuted(nextVol === 0);
                                          sendVidriftCommand({
                                            type: 'vidrift:set',
                                            volume: nextVol,
                                            muted: nextVol === 0,
                                          });
                                        }}
                                        className="w-full accent-[#ffb020] cursor-pointer"
                                      />
                                    </div>
                                  </div>

                                  {/* Quality Switcher */}
                                  {vidriftQualities.length > 0 && (
                                    <div className="space-y-1">
                                      <label className="block text-[11px] font-semibold text-secondary">
                                        Video Quality
                                      </label>
                                      <select
                                        value={vidriftActiveQuality}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setVidriftActiveQuality(val);
                                          sendVidriftCommand({
                                            type: 'vidrift:set',
                                            quality: val,
                                          });
                                        }}
                                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-canvas border border-strong text-xs text-primary"
                                      >
                                        {vidriftQualities.map((q) => (
                                          <option key={q.value} value={q.value}>
                                            {q.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}

                                  {/* Audio Track Switcher */}
                                  {vidriftAudios.length > 1 && (
                                    <div className="space-y-1">
                                      <label className="block text-[11px] font-semibold text-secondary">
                                        Audio Track
                                      </label>
                                      <select
                                        value={vidriftActiveAudio}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setVidriftActiveAudio(val);
                                          sendVidriftCommand({
                                            type: 'vidrift:set',
                                            audio: Number(val),
                                          });
                                        }}
                                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-canvas border border-strong text-xs text-primary"
                                      >
                                        {vidriftAudios.map((a) => (
                                          <option key={a.value} value={a.value}>
                                            {a.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}

                                  {/* Subtitle Sync & Size */}
                                  <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                      <span className="block text-[11px] font-semibold text-secondary">
                                        CC Sync ({vidriftSubOffset > 0 ? `+${vidriftSubOffset}s` : `${vidriftSubOffset}s`})
                                      </span>
                                      <div className="grid grid-cols-3 gap-1">
                                        {[-0.5, 0, 0.5].map((delta) => (
                                          <button
                                            key={delta}
                                            type="button"
                                            onClick={() => {
                                              const next =
                                                delta === 0
                                                  ? 0
                                                  : Math.round((vidriftSubOffset + delta) * 10) / 10;
                                              setVidriftSubOffset(next);
                                              sendVidriftCommand({
                                                type: 'vidrift:set',
                                                subtitleOffset: next,
                                              });
                                            }}
                                            className="min-h-[28px] rounded-md bg-elevated border border-subtle hover:border-accent/60 text-[10.5px] font-mono text-primary cursor-pointer"
                                          >
                                            {delta === 0 ? '0s' : delta > 0 ? '+0.5' : '-0.5'}
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    <div className="space-y-1">
                                      <span className="block text-[11px] font-semibold text-secondary">
                                        CC Size
                                      </span>
                                      <select
                                        aria-label="Subtitle text size"
                                        value={vidriftSubSize}
                                        onChange={(e) => {
                                          const size = Number(e.target.value);
                                          setVidriftSubSize(size);
                                          sendVidriftCommand({
                                            type: 'vidrift:set',
                                            subtitleStyle: { size },
                                          });
                                        }}
                                        className="w-full min-h-[28px] px-2 rounded-md bg-canvas border border-strong text-[11px] text-primary"
                                      >
                                        {[85, 100, 125, 150].map((sz) => (
                                          <option key={sz} value={sz}>
                                            {sz}%
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  {/* Playback Speed */}
                                  <div className="space-y-1">
                                    <span className="block text-[11px] font-semibold text-secondary">
                                      Playback Speed
                                    </span>
                                    <div className="grid grid-cols-5 gap-1">
                                      {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                                        <button
                                          key={spd}
                                          type="button"
                                          onClick={() => {
                                            setVidriftSpeed(spd);
                                            sendVidriftCommand({
                                              type: 'vidrift:set',
                                              speed: spd,
                                            });
                                          }}
                                          className={`min-h-[28px] rounded-md border text-[10.5px] font-mono cursor-pointer transition-colors ${
                                            vidriftSpeed === spd
                                              ? 'bg-accent border-accent text-accent-contrast font-bold'
                                              : 'bg-elevated border-subtle text-secondary hover:text-primary'
                                          }`}
                                        >
                                          {spd}×
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}

                      <button
                        type="button"
                        onClick={() => setTheaterMode((v) => !v)}
                        title={theaterMode ? 'Exit theater view' : 'Theater view'}
                        className={`hidden lg:inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
                          theaterMode
                            ? 'bg-accent/15 border-accent text-accent'
                            : 'bg-elevated/70 border-subtle text-secondary hover:text-primary'
                        }`}
                      >
                        <RectangleHorizontal className="w-3.5 h-3.5" />
                        <span>Theater</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setLightsDimmed((v) => !v)}
                        title={lightsDimmed ? 'Turn lights on' : 'Dim surrounding lights'}
                        className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
                          lightsDimmed
                            ? 'bg-accent text-accent-contrast border-accent'
                            : 'bg-elevated/70 border-subtle text-secondary hover:text-primary'
                        }`}
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Light</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Now Watching & Server / Source Dock (matches reference split bottom dock) */}
                <div className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
                  <div className="sm:w-48 sm:pr-4 sm:border-r border-subtle text-center sm:text-left shrink-0 space-y-0.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                      Now Watching
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-accent truncate">
                      {item.category === 'Movies'
                        ? 'Feature Film'
                        : activeInventoryItem?.name &&
                            !/^episode\s+\d+$/i.test(activeInventoryItem.name.trim())
                          ? `Ep ${episode} · ${activeInventoryItem.name}`
                          : `Episode ${episode}`}
                    </p>
                    <p
                      className={`text-[10.5px] leading-snug ${
                        statusError ? 'text-[#FFA3B4]' : 'text-secondary'
                      }`}
                    >
                      {statusMessage}
                    </p>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
                    {item.category === 'AI Dramas' ? (
                      <div className="flex flex-wrap items-center gap-2 w-full">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                          Language:
                        </span>
                        <select
                          aria-label="Drama language"
                          value={dramaLang}
                          onChange={(e) => setDramaLang(e.target.value)}
                          className="min-h-[34px] px-3 rounded-lg bg-canvas border border-strong text-xs font-semibold text-primary"
                        >
                          {DRAMA_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={dramaVideoLoading}
                          onClick={() => setDramaRetryNonce((n) => n + 1)}
                          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-elevated border border-strong text-primary text-xs font-semibold hover:border-accent/60 cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Reload stream
                        </button>
                        {moreDramas.length > 0 && (
                          <button
                            type="button"
                            onClick={() => switchToDrama(moreDramas[0])}
                            className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg bg-accent/15 hover:bg-accent hover:text-accent-contrast border border-accent/50 text-xs font-semibold text-accent cursor-pointer whitespace-nowrap transition-colors ml-auto"
                          >
                            <span>Next Drama</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-bold uppercase tracking-wider text-muted mr-1">
                            <Server className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            Server:
                          </span>
                          {visibleServers.map((srv) => {
                            const eligible = isServerEligible(item, srv, season);
                            const selected = activeServer === srv;
                            return (
                              <button
                                key={srv}
                                type="button"
                                disabled={!eligible || switchBusy}
                                title={
                                  !eligible
                                    ? 'Requires Season 1 mapping'
                                    : serverLabels[srv]
                                }
                                onClick={() => void attemptServerChain(srv, { reset: true })}
                                className={`min-h-[32px] px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                                  selected
                                    ? 'bg-accent border-accent text-accent-contrast'
                                    : 'bg-elevated border-strong text-primary hover:border-accent/60'
                                }`}
                              >
                                {serverLabels[srv]}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleServers.length > 1 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setAutoSwitch((v) => !v)}
                                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                  autoSwitch
                                    ? 'bg-elevated border-accent/70 text-accent'
                                    : 'bg-elevated border-strong text-muted'
                                }`}
                              >
                                Auto-switch: {autoSwitch ? 'On' : 'Off'}
                              </button>

                              <button
                                type="button"
                                disabled={switchBusy}
                                onClick={handleTryNextServer}
                                className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-lg bg-cta hover:bg-cta-hover disabled:opacity-50 text-cta-contrast text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                                Try next
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            disabled={switchBusy}
                            onClick={() => void attemptServerChain(activeServer, { reset: true })}
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-elevated border border-strong text-primary text-xs font-semibold hover:border-accent/60 cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Reload
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT SIDEBAR: Episodes List / Grid (matches reference Episodes panel) */}
              {item.category !== 'Movies' && (
                <aside
                  className={`rounded-xl sm:rounded-2xl bg-surface border border-subtle overflow-hidden flex flex-col max-h-[360px] sm:max-h-[460px] lg:h-[620px] lg:max-h-none ${
                    theaterMode ? 'order-3 lg:order-3' : 'order-2 lg:order-3'
                  }`}
                >
                  <div className="p-3 border-b border-subtle space-y-2.5 shrink-0 bg-elevated/40">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h2 className="font-display text-sm font-bold text-primary truncate">
                          Episodes
                        </h2>
                        {episodesInSeason.length > 0 && (
                          <span className="font-mono text-[11px] text-muted tabular-nums">
                            {episodesInSeason.length} total
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEpisodeSortDesc((v) => !v)}
                          aria-label={episodeSortDesc ? 'Sort ascending' : 'Sort descending'}
                          title={episodeSortDesc ? 'Oldest first' : 'Newest first'}
                          className={`h-7 w-7 flex items-center justify-center rounded-lg border text-xs transition-colors cursor-pointer ${
                            episodeSortDesc
                              ? 'bg-accent/15 border-accent text-accent'
                              : 'bg-canvas border-strong text-secondary hover:text-primary'
                          }`}
                        >
                          <ArrowUpDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEpisodeViewMode('list')}
                          aria-label="List view"
                          title="Detailed list view"
                          className={`h-7 w-7 flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                            episodeViewMode === 'list'
                              ? 'bg-accent border-accent text-accent-contrast'
                              : 'bg-canvas border-strong text-secondary hover:text-primary'
                          }`}
                        >
                          <List className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEpisodeViewMode('grid')}
                          aria-label="Grid view"
                          title="Compact number grid"
                          className={`h-7 w-7 flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                            episodeViewMode === 'grid'
                              ? 'bg-accent border-accent text-accent-contrast'
                              : 'bg-canvas border-strong text-secondary hover:text-primary'
                          }`}
                        >
                          <LayoutGrid className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {inventoryReady && inventory.length > 0 && seasonsList.length > 1 && (
                      <select
                        aria-label="Select season"
                        value={season}
                        onChange={(e) => {
                          const nextSeason = Number(e.target.value);
                          const firstEp = inventory.find((v) => v.season === nextSeason);
                          if (firstEp) {
                            setSeason(firstEp.season);
                            setEpisode(firstEp.episode);
                          }
                        }}
                        className="w-full min-h-[34px] px-2.5 rounded-xl bg-canvas border border-strong text-xs font-semibold text-primary tabular-nums"
                      >
                        {seasonsList.map((s) => (
                          <option key={s} value={s}>
                            {item.seasonLabels?.[s] || `Season ${s}`}
                          </option>
                        ))}
                      </select>
                    )}

                    {inventoryReady && episodesInSeason.length > 6 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={episodeFilterQuery}
                          onChange={(e) => setEpisodeFilterQuery(e.target.value)}
                          placeholder="Search or type an episode number…"
                          className="w-full min-h-[34px] pl-8 pr-2.5 rounded-xl bg-canvas border border-strong text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                        />
                      </div>
                    )}
                  </div>

                  {inventoryReady && inventory.length > 0 ? (
                    <div
                      ref={episodeListRef}
                      className="flex-1 overflow-y-auto p-2"
                    >
                      {filteredEpisodesInSeason.length === 0 ? (
                        <p className="text-xs text-muted p-3 text-center">
                          No matching episodes in Season {season}.
                        </p>
                      ) : episodeViewMode === 'grid' ? (
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                          {filteredEpisodesInSeason.map((ep) => {
                            const isActive = ep.season === season && ep.episode === episode;
                            return (
                              <button
                                key={`${ep.season}:${ep.episode}`}
                                type="button"
                                data-active-episode={isActive ? 'true' : undefined}
                                title={ep.name || `Episode ${ep.episode}`}
                                onClick={() => {
                                  setSeason(ep.season);
                                  setEpisode(ep.episode);
                                }}
                                className={`min-h-[36px] rounded-lg border font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-accent border-accent text-accent-contrast'
                                    : 'bg-canvas/70 border-subtle hover:border-accent/60 text-secondary hover:text-primary'
                                }`}
                              >
                                {ep.episode}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {filteredEpisodesInSeason.map((ep) => {
                            const isActive = ep.season === season && ep.episode === episode;
                            const isUpNext =
                              nextEpisodeObj &&
                              nextEpisodeObj.season === ep.season &&
                              nextEpisodeObj.episode === ep.episode;
                            const thumbKey = `${ep.season}:${ep.episode}`;
                            const hasUniqueThumb = Boolean(ep.thumbnail && !failedThumbKeys[thumbKey]);
                            const fallbackToneClasses = [
                              'from-[#231b12] via-[#14161c] to-[#1a130c]',
                              'from-[#241319] via-[#15161d] to-[#171219]',
                              'from-[#141c24] via-[#14161d] to-[#1c1a12]',
                              'from-[#1d1914] via-[#13151b] to-[#24161b]',
                            ][(ep.episode - 1) % 4];
                            const shortDescription =
                              ep.description ||
                              (ep.seasonLabel
                                ? `${ep.seasonLabel} · Episode ${ep.episode}`
                                : item.genres
                                  ? `${item.genres.split(',')[0].trim()} · Chapter ${ep.episode}`
                                  : '');
                            return (
                              <button
                                key={thumbKey}
                                type="button"
                                data-active-episode={isActive ? 'true' : undefined}
                                onClick={() => {
                                  setSeason(ep.season);
                                  setEpisode(ep.episode);
                                }}
                                className={`group w-full text-left p-2.5 rounded-xl border transition-colors flex items-start gap-3 cursor-pointer ${
                                  isActive
                                    ? 'bg-accent/12 border-accent text-primary'
                                    : 'bg-canvas/60 border-subtle hover:border-strong text-secondary hover:text-primary'
                                }`}
                              >
                                <div className="relative w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-elevated border border-subtle shrink-0 mt-0.5">
                                  {hasUniqueThumb ? (
                                    <>
                                      <img
                                        src={ep.thumbnail}
                                        alt={ep.name || `Episode ${ep.episode}`}
                                        loading="lazy"
                                        decoding="async"
                                        referrerPolicy="no-referrer"
                                        onError={() =>
                                          setFailedThumbKeys((prev) =>
                                            prev[thumbKey] ? prev : { ...prev, [thumbKey]: true }
                                          )
                                        }
                                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                      />
                                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                                      <span className="absolute top-1 left-1.5 px-1 py-0.5 rounded bg-black/55 font-mono text-[9px] font-bold text-white/95 tracking-wide">
                                        EP {ep.episode}
                                      </span>
                                    </>
                                  ) : (
                                    <div
                                      className={`w-full h-full bg-gradient-to-br ${fallbackToneClasses} flex flex-col items-center justify-center relative`}
                                    >
                                      <div className="absolute inset-1 rounded border border-white/8 pointer-events-none" />
                                      <span className="font-mono text-[11px] font-bold tracking-wider text-accent">
                                        EP {String(ep.episode).padStart(2, '0')}
                                      </span>
                                      {ep.season > 1 && (
                                        <span className="font-mono text-[9px] text-muted uppercase">
                                          Season {ep.season}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  {isActive && (
                                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                                      <Play className="w-4 h-4 fill-current text-accent" />
                                    </span>
                                  )}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-start justify-between gap-1.5">
                                    <p className="text-xs font-semibold leading-snug line-clamp-1 text-primary">
                                      {ep.name || `Episode ${ep.episode}`}
                                    </p>
                                    {isActive ? (
                                      <span className="shrink-0 text-[9.5px] font-bold uppercase tracking-[0.08em] text-accent pt-0.5">
                                        Now
                                      </span>
                                    ) : isUpNext ? (
                                      <span className="shrink-0 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted pt-0.5">
                                        Next
                                      </span>
                                    ) : null}
                                  </div>
                                  {shortDescription && (
                                    <p className="text-[11px] text-secondary leading-snug line-clamp-2">
                                      {shortDescription}
                                    </p>
                                  )}
                                  <p className="text-[10.5px] text-muted font-mono tabular-nums truncate">
                                    {[
                                      `Episode ${ep.episode}`,
                                      ep.airdate || '',
                                      ep.durationLabel || '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : inventoryReady && inventory.length === 0 ? (
                    <div className="p-4 space-y-3 text-xs text-[#FFA3B4]">
                      <p>
                        {inventoryNotice ||
                          'No aired playable episodes are available for this title yet.'}
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-xs text-secondary space-y-1">
                          <span>Season</span>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={manualSeason}
                            onChange={(e) => setManualSeason(e.target.value)}
                            className="w-full min-h-[38px] px-2.5 rounded-lg bg-canvas border border-strong text-xs font-mono tabular-nums text-primary disabled:opacity-50"
                          />
                        </label>
                        <label className="text-xs text-secondary space-y-1">
                          <span>Episode</span>
                          <input
                            type="number"
                            min={1}
                            max={10000}
                            value={manualEpisode}
                            onChange={(e) => setManualEpisode(e.target.value)}
                            className="w-full min-h-[38px] px-2.5 rounded-lg bg-canvas border border-strong text-xs font-mono tabular-nums text-primary disabled:opacity-50"
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const s = Math.max(1, Math.min(999, Number(manualSeason) || 1));
                          const ep = Math.max(1, Math.min(10000, Number(manualEpisode) || 1));
                          setSeason(s);
                          setEpisode(ep);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl bg-elevated border border-strong text-xs font-semibold text-accent disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Load episode
                      </button>
                      {inventoryBusy && (
                        <p className="text-xs text-muted">Checking episodes…</p>
                      )}
                      {!inventoryBusy && inventoryNotice && (
                        <p className="text-xs text-muted">{inventoryNotice}</p>
                      )}
                    </div>
                  )}
                </aside>
              )}
            </section>

            <AdPlacementSlot placement="watch_sidebar" />

            {/* ---------------- MORE PLAYABLE AI DRAMAS IN PLAYER ---------------- */}
            {item.category === 'AI Dramas' && (moreDramas.length > 0 || moreDramasLoading) && (
              <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                      Verified Playable Queue
                    </p>
                    <h2 className="font-display text-lg md:text-xl font-bold text-primary">
                      More AI Dramas Ready to Play
                      {moreDramas.length > 0 && (
                        <span className="ml-2 font-mono text-xs font-normal tabular-nums text-muted">
                          {moreDramas.length} playing now
                        </span>
                      )}
                    </h2>
                  </div>

                  {moreDramasHasMore && (
                    <button
                      type="button"
                      disabled={moreDramasLoading}
                      onClick={() => void loadMorePlayableDramas(moreDramasPage, false)}
                      className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent text-[11px] sm:text-xs font-semibold text-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${moreDramasLoading ? 'animate-spin' : ''}`} />
                      {moreDramasLoading ? 'Finding playable dramas…' : 'Fetch more dramas'}
                    </button>
                  )}
                </div>

                {moreDramasLoading && moreDramas.length === 0 ? (
                  <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 sm:gap-3.5">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="aspect-[2/3] rounded-lg sm:rounded-xl bg-elevated/60 border border-subtle"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 sm:gap-3.5">
                    {moreDramas.map((drama) => (
                      <button
                        key={drama.titleId}
                        type="button"
                        onClick={() => switchToDrama(drama)}
                        className="group text-left rounded-lg sm:rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer"
                      >
                        <div className="relative aspect-[2/3] rounded-lg sm:rounded-xl overflow-hidden bg-canvas border border-subtle group-hover:border-accent/75 transition-colors">
                          <MediaImage
                            src={drama.poster}
                            alt={drama.name}
                            fallbackText={drama.name}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white">
                              <Play className="w-3 h-3 fill-current text-accent" />
                              Play now
                            </span>
                          </div>
                        </div>
                        <p className="mt-1 sm:mt-2 text-[10.5px] sm:text-sm font-semibold text-primary truncate group-hover:text-accent transition-colors">
                          {drama.name}
                        </p>
                        <p className="text-[9.5px] sm:text-[11px] text-muted truncate tabular-nums">
                          {[
                            drama.episodes ? `${drama.episodes} Ep` : 'AI Drama',
                            drama.viewsLabel && drama.viewsLabel !== '0'
                              ? `${drama.viewsLabel} views`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <TrailerModal
        item={item}
        open={trailerOpen}
        onClose={() => setTrailerOpen(false)}
        onStartWatching={() => setTrailerOpen(false)}
      />

      <AddToPlaylistModal
        item={item}
        open={playlistOpen}
        onClose={() => setPlaylistOpen(false)}
      />

      <SupportFooter />
    </div>
  );
}
