import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type HlsType from 'hls.js';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Play,
  Subtitles,
  Volume2,
  X,
} from 'lucide-react';
import { DramaVideoPayload } from '../types/anime';

interface DramaVideoPlayerProps {
  payload: DramaVideoPayload | null;
  streamKey?: string;
  episodeKey?: string;
  loading: boolean;
  error: boolean;
  poster?: string;
  downloadTitle?: string;
  autoPlayNext?: boolean;
  hasPrevEpisode?: boolean;
  hasNextEpisode?: boolean;
  nextEpisodeLabel?: string;
  hasNextDrama?: boolean;
  nextDramaLabel?: string;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
  onNextDrama?: () => void;
  onPlaybackFailed?: () => void;
  onPlaybackStarted?: () => void;
  onAutoRefresh?: () => void;
  onRetry: () => void;
  onEnded?: () => void;
}

function isHlsCandidate(stream: { url?: string; format?: string } | null | undefined): boolean {
  if (!stream) return false;
  if (stream.format === 'hls') return true;
  const rawLow = (stream.url || '').toLowerCase();
  const pathOnly = rawLow.split(/[?#]/)[0] || rawLow;
  if (/\.(?:mp4|m4v|webm|ts|m4s)$/i.test(pathOnly)) return false;
  return rawLow.includes('.m3u8') || rawLow.includes('mpegurl') || /\/hls\/?$/i.test(pathOnly);
}

export function DramaVideoPlayer({
  payload,
  streamKey = '',
  episodeKey = '',
  loading,
  error,
  poster,
  downloadTitle = 'AI Drama Episode',
  autoPlayNext = true,
  hasPrevEpisode = false,
  hasNextEpisode = false,
  nextEpisodeLabel = 'Next episode',
  hasNextDrama = false,
  nextDramaLabel = 'Next AI Drama',
  onPrevEpisode,
  onNextEpisode,
  onNextDrama,
  onPlaybackFailed,
  onPlaybackStarted,
  onAutoRefresh,
  onRetry,
  onEnded,
}: DramaVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const failedNotifiedRef = useRef(false);
  const hasLoadedFrameRef = useRef(false);
  const autoRefreshedEpisodeRef = useRef<string>('');
  const failedVariantsRef = useRef<Set<string>>(new Set());
  const onPlaybackFailedRef = useRef(onPlaybackFailed);
  const onPlaybackStartedRef = useRef(onPlaybackStarted);
  const onAutoRefreshRef = useRef(onAutoRefresh);
  const onNextEpisodeRef = useRef(onNextEpisode);
  const onPrevEpisodeRef = useRef(onPrevEpisode);
  const onEndedRef = useRef(onEnded);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const wiredVideoElRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    onPlaybackFailedRef.current = onPlaybackFailed;
    onPlaybackStartedRef.current = onPlaybackStarted;
    onAutoRefreshRef.current = onAutoRefresh;
    onNextEpisodeRef.current = onNextEpisode;
    onPrevEpisodeRef.current = onPrevEpisode;
    onEndedRef.current = onEnded;
  }, [onPlaybackFailed, onPlaybackStarted, onAutoRefresh, onNextEpisode, onPrevEpisode, onEnded]);

  const streams = useMemo(() => payload?.streams || [], [payload]);
  const subtitles = useMemo(() => payload?.subtitles || [], [payload]);
  const streamsRef = useRef(streams);
  const episodeKeyRef = useRef(episodeKey);
  const streamSrcRef = useRef('');
  streamsRef.current = streams;
  episodeKeyRef.current = episodeKey;

  const [selectedStreamIdx, setSelectedStreamIdx] = useState(0);
  const [preferProxyVariant, setPreferProxyVariant] = useState<boolean | null>(null);
  const [preferredDramaSub, setPreferredDramaSub] = useState<string>(() => {
    try {
      return localStorage.getItem('as.dramaSubLang.v1') || 'en';
    } catch {
      return 'en';
    }
  });
  const [activeSubIdx, setActiveSubIdx] = useState<number>(-1);
  const [boostLevel, setBoostLevel] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('as.dramaBoost.v1'));
      return [1, 1.5, 2, 3].includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [playbackError, setPlaybackError] = useState(false);
  const [hasLoadedFrame, setHasLoadedFrame] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadPct, setDownloadPct] = useState(0);
  const [downloadStage, setDownloadStage] = useState('');
  const [downloadError, setDownloadError] = useState('');

  // Reset poster visibility when poster URL changes
  useEffect(() => {
    setPosterFailed(false);
  }, [poster]);

  // Reset playback state ONLY when episode/stream payload changes (never when subtitle preference changes)
  useEffect(() => {
    const idx720 = streams.findIndex((s) => /720p/i.test(`${s.quality || ''} ${s.resolution || ''}`));
    failedVariantsRef.current.clear();
    failedNotifiedRef.current = false;
    hasLoadedFrameRef.current = false;
    setSelectedStreamIdx(streams.length > 1 && idx720 >= 0 ? idx720 : 0);
    setPreferProxyVariant(null);
    setPlaybackError(false);
    setHasLoadedFrame(false);
    setIsBuffering(Boolean(streams.length > 0));
    setNeedsTapToPlay(false);
    setUpNextCountdown(null);
    setDownloadError('');
  }, [payload, streams, streamKey]);

  // Sync active subtitle index independently so changing subtitles never restarts video
  useEffect(() => {
    if (subtitles.length > 0) {
      if (preferredDramaSub === 'off') {
        setActiveSubIdx(-1);
      } else {
        const prefIdx = subtitles.findIndex((s) =>
          s.language.toLowerCase().startsWith(preferredDramaSub.toLowerCase())
        );
        const enIdx = subtitles.findIndex((s) => s.language.toLowerCase().startsWith('en'));
        setActiveSubIdx(prefIdx >= 0 ? prefIdx : enIdx >= 0 ? enIdx : 0);
      }
    } else {
      setActiveSubIdx(-1);
    }
  }, [subtitles, preferredDramaSub]);

  const activeStream = streams[selectedStreamIdx] || streams[0] || null;
  const activeIsHls = isHlsCandidate(activeStream);
  // Default to proxy for HLS/http/anichin streams (CORS + segment rewrite); direct CDN first for HTTPS MP4
  const defaultUseProxy = Boolean(
    activeStream?.proxyUrl &&
      (activeIsHls ||
        !activeStream.url ||
        activeStream.url.startsWith('http://') ||
        activeStream.url.includes('api.anichin.bio'))
  );
  const useProxy = preferProxyVariant !== null ? preferProxyVariant : defaultUseProxy;
  const streamSrc =
    (useProxy ? activeStream?.proxyUrl || activeStream?.url : activeStream?.url || activeStream?.proxyUrl) ||
    '';
  streamSrcRef.current = streamSrc;
  const currentVariantKey = `${selectedStreamIdx}:${useProxy ? 'proxy' : 'direct'}`;
  const hasHardError = !loading && (error || playbackError || !streamSrc);

  const failCurrentStream = useCallback((variantKey: string, idx: number, wasProxy: boolean) => {
    const failed = failedVariantsRef.current;
    if (failed.has(variantKey)) return;
    failed.add(variantKey);

    const list = streamsRef.current;
    const curStream = list[idx];
    const curIsHls = isHlsCandidate(curStream);
    const altIsProxy = !wasProxy;
    const altAvailable = Boolean(
      curStream &&
        (altIsProxy ? curStream.proxyUrl : curStream.url) &&
        !(curIsHls && wasProxy)
    );
    const altKey = `${idx}:${altIsProxy ? 'proxy' : 'direct'}`;

    if (altAvailable && !failed.has(altKey)) {
      setPreferProxyVariant(altIsProxy);
      return;
    }

    // Find next untried (streamIndex, useProxy) candidate deterministically without revisiting failed variants
    let nextCandidate: { idx: number; useProxy: boolean } | null = null;
    for (let sIdx = 0; sIdx < list.length; sIdx++) {
      const s = list[sIdx];
      const sIsHls = isHlsCandidate(s);
      const sDefaultProxy = Boolean(
        s.proxyUrl &&
          (sIsHls || !s.url || s.url.startsWith('http://') || s.url.includes('api.anichin.bio'))
      );
      const order: boolean[] = sDefaultProxy ? [true, false] : [false, true];
      for (const tryProxy of order) {
        if (sIsHls && !tryProxy && Boolean(s.proxyUrl)) continue;
        const hasUrl = tryProxy ? Boolean(s.proxyUrl) : Boolean(s.url);
        if (!hasUrl) continue;
        const key = `${sIdx}:${tryProxy ? 'proxy' : 'direct'}`;
        if (!failed.has(key)) {
          nextCandidate = { idx: sIdx, useProxy: tryProxy };
          break;
        }
      }
      if (nextCandidate) break;
    }

    if (nextCandidate) {
      setSelectedStreamIdx(nextCandidate.idx);
      setPreferProxyVariant(nextCandidate.useProxy);
      return;
    }

    // Before giving up completely, silently trigger one fresh token/URL fetch per episode
    const epToken = episodeKeyRef.current || streamSrcRef.current;
    if (onAutoRefreshRef.current && epToken && autoRefreshedEpisodeRef.current !== epToken) {
      autoRefreshedEpisodeRef.current = epToken;
      onAutoRefreshRef.current();
    } else {
      setIsBuffering(false);
      setPlaybackError(true);
    }
  }, []);

  // Notify parent when playback is confirmed unplayable (empty streams or all streams failed)
  useEffect(() => {
    if (loading) return;
    if (hasHardError && !failedNotifiedRef.current) {
      failedNotifiedRef.current = true;
      onPlaybackFailedRef.current?.();
    }
  }, [loading, hasHardError]);

  useEffect(() => {
    return () => {
      if (downloadAbortRef.current) {
        downloadAbortRef.current.abort();
        downloadAbortRef.current = null;
      }
      setDownloading(false);
    };
  }, [streamSrc]);

  // Attach/detach HLS or native MP4 stream reliably whenever loading finishes or stream/episode changes.
  // Because <video> stays mounted across loading transitions, videoRef.current is always valid.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (loading || !streamSrc || playbackError || error) {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore media reset error
      }
      setIsBuffering(false);
      setNeedsTapToPlay(false);
      return;
    }

    hasLoadedFrameRef.current = false;
    setHasLoadedFrame(false);
    setIsBuffering(true);
    setNeedsTapToPlay(false);
    setUpNextCountdown(null);

    const isHls = activeIsHls;
    const currentIdx = selectedStreamIdx;
    const currentWasProxy = useProxy;
    const variantKey = currentVariantKey;

    const tryAutoPlay = () => {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setNeedsTapToPlay(false);
          })
          .catch((err: unknown) => {
            const name = (err as { name?: string })?.name || '';
            if (name === 'NotAllowedError') {
              setNeedsTapToPlay(true);
              setIsBuffering(false);
            }
          });
      }
    };

    // Stall watchdog: if stream doesn't buffer/load within 22s, fail over to next candidate
    const loadWatchdog = window.setTimeout(() => {
      if (!hasLoadedFrameRef.current) {
        failCurrentStream(variantKey, currentIdx, currentWasProxy);
      }
    }, 22000);

    let cancelled = false;
    let networkRetries = 0;
    let mediaRetries = 0;

    if (isHls) {
      void import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (Hls.isSupported()) {
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              manifestLoadingTimeOut: 15000,
              levelLoadingTimeOut: 15000,
              fragLoadingTimeOut: 20000,
              startFragPrefetch: true,
            });
            hlsRef.current = hls;
            hls.loadSource(streamSrc);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (!cancelled) tryAutoPlay();
            });
            hls.on(Hls.Events.FRAG_BUFFERED, () => {
              hasLoadedFrameRef.current = true;
              setHasLoadedFrame(true);
              setIsBuffering(false);
              window.clearTimeout(loadWatchdog);
            });
            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (!data.fatal || cancelled) return;
              const httpCode = Number(data.response?.code || 0);
              if (
                data.type === Hls.ErrorTypes.NETWORK_ERROR &&
                networkRetries < 2 &&
                httpCode !== 403 &&
                httpCode !== 404
              ) {
                networkRetries++;
                hls.startLoad();
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
                mediaRetries++;
                if (mediaRetries === 2) {
                  hls.swapAudioCodec();
                }
                hls.recoverMediaError();
              } else {
                hls.destroy();
                if (hlsRef.current === hls) hlsRef.current = null;
                failCurrentStream(variantKey, currentIdx, currentWasProxy);
              }
            });
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = streamSrc;
            video.load();
            tryAutoPlay();
          } else {
            failCurrentStream(variantKey, currentIdx, currentWasProxy);
          }
        })
        .catch(() => {
          if (!cancelled) {
            failCurrentStream(variantKey, currentIdx, currentWasProxy);
          }
        });
    } else {
      video.src = streamSrc;
      video.load();
      tryAutoPlay();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(loadWatchdog);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [
    loading,
    streamSrc,
    streamKey,
    activeIsHls,
    selectedStreamIdx,
    useProxy,
    currentVariantKey,
    playbackError,
    error,
    failCurrentStream,
  ]);

  // Sync HTML5 text track visibility reliably even after HLS/metadata reloads
  const syncTextTracks = useCallback((idxToShow: number) => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i++) {
      tracks[i].mode = i === idxToShow ? 'showing' : 'hidden';
    }
  }, []);

  useEffect(() => {
    syncTextTracks(activeSubIdx);
    const video = videoRef.current;
    if (!video?.textTracks) return;
    const onTrackChange = () => syncTextTracks(activeSubIdx);
    video.textTracks.addEventListener?.('addtrack', onTrackChange);
    return () => {
      video.textTracks.removeEventListener?.('addtrack', onTrackChange);
    };
  }, [activeSubIdx, subtitles, streamSrc, syncTextTracks]);

  // Apply Web Audio Volume Boost (with safety limiter) when boostLevel > 1
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (boostLevel <= 1 && !audioCtxRef.current) return;

    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        const ctx = new AudioCtx();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -4;
        compressor.knee.value = 0;
        compressor.ratio.value = 20;
        compressor.attack.value = 0.001;
        compressor.release.value = 0.25;

        const gain = ctx.createGain();
        gain.gain.value = boostLevel;
        gain.connect(compressor);
        compressor.connect(ctx.destination);

        audioCtxRef.current = ctx;
        gainNodeRef.current = gain;
      }

      if (wiredVideoElRef.current !== video) {
        sourceNodeRef.current?.disconnect();
        sourceNodeRef.current = audioCtxRef.current.createMediaElementSource(video);
        wiredVideoElRef.current = video;
      }

      if (gainNodeRef.current && sourceNodeRef.current) {
        gainNodeRef.current.gain.value = boostLevel;
        sourceNodeRef.current.disconnect();
        if (boostLevel > 1) {
          sourceNodeRef.current.connect(gainNodeRef.current);
        } else {
          sourceNodeRef.current.connect(audioCtxRef.current.destination);
        }
      }

      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Ignore Web Audio wiring error on restricted cross-origin streams
    }
  }, [boostLevel, streamSrc]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        gainNodeRef.current = null;
        sourceNodeRef.current = null;
        wiredVideoElRef.current = null;
      }
    };
  }, []);

  // Countdown timer for auto-playing next episode
  useEffect(() => {
    if (upNextCountdown === null) return;
    if (upNextCountdown <= 0) {
      setUpNextCountdown(null);
      if (onNextEpisodeRef.current) onNextEpisodeRef.current();
      else if (onEndedRef.current) onEndedRef.current();
      return;
    }
    const timer = window.setTimeout(() => {
      setUpNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [upNextCountdown]);

  const handleVideoEnded = () => {
    if (autoPlayNext && hasNextEpisode) {
      setUpNextCountdown(2);
    } else if (onEnded) {
      onEnded();
    }
  };

  const handleManualPlay = () => {
    const video = videoRef.current;
    if (!video) return;
    setNeedsTapToPlay(false);
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    void video.play().catch(() => {});
  };

  const handleDownloadClick = async () => {
    if (!streamSrc || downloading) return;

    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
    }
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloading(true);
    setDownloadPct(0);
    setDownloadStage('Starting');
    setDownloadError('');

    try {
      const { downloadDramaEpisodeStream } = await import('../services/dramaDownload');
      await downloadDramaEpisodeStream({
        streamUrl: streamSrc,
        rawUrl: activeStream?.url,
        filenameBase: downloadTitle,
        signal: controller.signal,
        onProgress: (pct, stage) => {
          setDownloadPct(pct);
          setDownloadStage(stage);
        },
      });
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setDownloadError('Could not download this episode. Please try again.');
      }
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
        setDownloading(false);
      }
    }
  };

  const handleCancelDownload = () => {
    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
      downloadAbortRef.current = null;
    }
    setDownloading(false);
    setDownloadPct(0);
    setDownloadStage('');
  };

  return (
    <div
      className="relative w-full h-full bg-black flex flex-col items-center justify-center"
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartYRef.current === null) return;
        const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
        const dy = touchStartYRef.current - endY;
        touchStartYRef.current = null;
        if (dy > 75 && hasNextEpisode && onNextEpisode) {
          onNextEpisode();
        } else if (dy < -75 && hasPrevEpisode && onPrevEpisode) {
          onPrevEpisode();
        }
      }}
    >
      <div className="relative w-full flex-1 min-h-0 flex items-center justify-center bg-[#050508] overflow-hidden">
        {/* Non-CORS backdrop poster while first frame buffers (never triggers broken CORS video poster icon) */}
        {poster && !posterFailed && !hasLoadedFrame && !hasHardError && (
          <img
            src={poster}
            alt=""
            aria-hidden="true"
            onError={() => setPosterFailed(true)}
            className="pointer-events-none select-none absolute inset-0 w-full h-full object-contain opacity-35 blur-[1px]"
          />
        )}

        <video
          ref={videoRef}
          controls={!loading && !hasHardError}
          autoPlay
          playsInline
          crossOrigin={subtitles.length > 0 || useProxy || boostLevel > 1 ? 'anonymous' : undefined}
          onLoadedMetadata={() => {
            hasLoadedFrameRef.current = true;
            setHasLoadedFrame(true);
            syncTextTracks(activeSubIdx);
          }}
          onCanPlay={() => {
            hasLoadedFrameRef.current = true;
            setHasLoadedFrame(true);
            setIsBuffering(false);
            syncTextTracks(activeSubIdx);
          }}
          onLoadedData={() => {
            hasLoadedFrameRef.current = true;
            setHasLoadedFrame(true);
            setIsBuffering(false);
            onPlaybackStartedRef.current?.();
          }}
          onPlaying={() => {
            hasLoadedFrameRef.current = true;
            setHasLoadedFrame(true);
            setIsBuffering(false);
            setNeedsTapToPlay(false);
            onPlaybackStartedRef.current?.();
          }}
          onWaiting={() => {
            if (!loading && !hasHardError) setIsBuffering(true);
          }}
          onError={() => {
            if (loading || !streamSrc) return;
            failCurrentStream(currentVariantKey, selectedStreamIdx, useProxy);
          }}
          onEnded={handleVideoEnded}
          className={`w-full h-full max-w-[440px] object-contain bg-transparent relative z-[1] ${
            loading || hasHardError ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {subtitles.map((sub, idx) => (
            <track
              key={`${sub.language}_${idx}`}
              kind="subtitles"
              src={sub.proxyUrl || sub.url}
              srcLang={sub.language}
              label={sub.language.toUpperCase()}
              default={idx === activeSubIdx}
            />
          ))}
        </video>

        {/* Loading overlay (keeps <video> mounted so episode transitions & autoplay never break) */}
        {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-black/90">
            <Loader2 className="w-7 h-7 text-accent animate-spin" />
            <p className="text-xs text-secondary">Loading episode stream…</p>
          </div>
        )}

        {/* Buffering indicator while stream connects */}
        {!loading && !hasHardError && isBuffering && !needsTapToPlay && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="rounded-full bg-black/70 p-3 border border-white/10">
              <Loader2 className="w-6 h-6 text-accent animate-spin" />
            </div>
          </div>
        )}

        {/* Mobile browser autoplay-blocked one-tap start */}
        {!loading && !hasHardError && needsTapToPlay && (
          <button
            type="button"
            onClick={handleManualPlay}
            aria-label="Play episode"
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 cursor-pointer"
          >
            <span className="w-16 h-16 rounded-full bg-accent text-accent-contrast shadow-2xl flex items-center justify-center">
              <Play className="w-7 h-7 fill-current ml-0.5" />
            </span>
          </button>
        )}

        {/* Error overlay */}
        {hasHardError && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-black/95">
            <p className="text-sm text-secondary max-w-md">
              {payload?.locked
                ? 'This episode is locked by the upstream catalog.'
                : 'This episode could not be played right now.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer"
              >
                Retry stream
              </button>
              {hasPrevEpisode && onPrevEpisode && (
                <button
                  type="button"
                  onClick={onPrevEpisode}
                  className="min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-primary text-[11px] sm:text-xs font-semibold cursor-pointer"
                >
                  Prev episode
                </button>
              )}
              {hasNextEpisode && onNextEpisode && (
                <button
                  type="button"
                  onClick={onNextEpisode}
                  className="min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-primary text-[11px] sm:text-xs font-semibold cursor-pointer"
                >
                  Next episode
                </button>
              )}
              {hasNextDrama && onNextDrama && (
                <button
                  type="button"
                  onClick={onNextDrama}
                  className="min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary text-[11px] sm:text-xs font-semibold cursor-pointer"
                >
                  Play {nextDramaLabel}
                </button>
              )}
            </div>
          </div>
        )}

        <img
          src="/assets/aistudio/zeostream_635152bf.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-3 right-3 z-10 h-4 sm:h-5 w-auto opacity-80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]"
        />

        {/* TikTok-style vertical quick episode stepper on right edge */}
        {!loading && !hasHardError && (hasPrevEpisode || hasNextEpisode) && (
          <div className="hidden sm:flex flex-col gap-2 absolute right-3 top-1/2 -translate-y-1/2 z-10">
            <button
              type="button"
              disabled={!hasPrevEpisode}
              onClick={onPrevEpisode}
              title="Previous episode"
              aria-label="Previous episode"
              className="w-10 h-10 rounded-full bg-black/70 hover:bg-accent/80 border border-white/15 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={!hasNextEpisode}
              onClick={onNextEpisode}
              title="Next episode"
              aria-label="Next episode"
              className="w-10 h-10 rounded-full bg-black/70 hover:bg-accent/80 border border-white/15 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Up Next Countdown Overlay */}
        {upNextCountdown !== null && (
          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 w-[min(92%,340px)] rounded-xl bg-[#0D0E14]/95 border border-accent/60 p-3 shadow-2xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-accent">
                Up Next in {upNextCountdown}s
              </p>
              <p className="text-xs font-semibold text-white truncate">{nextEpisodeLabel}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setUpNextCountdown(null);
                  if (onNextEpisode) onNextEpisode();
                  else if (onEnded) onEnded();
                }}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-accent text-accent-contrast text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => setUpNextCountdown(null)}
                aria-label="Cancel auto-play"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-white/10 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {!loading && !hasHardError && (
        <div className="w-full flex flex-col bg-[#0D0E14] border-t border-white/10 text-xs shrink-0">
          <div className="w-full flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2">
            {streams.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                <span className="text-[10px] sm:text-[11px] font-semibold text-white/60 mr-0.5 sm:mr-1">
                  Quality:
                </span>
                {streams.map((s, idx) => (
                  <button
                    key={`${s.quality}_${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedStreamIdx(idx);
                      setPreferProxyVariant(null);
                    }}
                    className={`min-h-[26px] sm:min-h-[30px] px-2 sm:px-2.5 rounded-md sm:rounded-lg font-mono text-[10px] sm:text-[11px] font-semibold cursor-pointer transition-colors ${
                      idx === selectedStreamIdx
                        ? 'bg-accent text-accent-contrast'
                        : 'bg-white/5 hover:bg-white/10 text-white/80'
                    }`}
                  >
                    {s.quality || s.resolution}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-[10px] sm:text-[11px] text-white/50 font-mono">
                {activeStream?.quality || 'HD'} Stream
              </span>
            )}

            <div className="flex flex-wrap items-center gap-1 sm:gap-2 ml-auto">
              {(hasPrevEpisode || hasNextEpisode) && (
                <div className="flex sm:hidden items-center gap-1">
                  <button
                    type="button"
                    disabled={!hasPrevEpisode}
                    onClick={onPrevEpisode}
                    aria-label="Previous episode"
                    className="h-7 w-7 flex items-center justify-center rounded-md bg-white/10 text-white disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!hasNextEpisode}
                    onClick={onNextEpisode}
                    aria-label="Next episode"
                    className="h-7 w-7 flex items-center justify-center rounded-md bg-white/10 text-white disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {subtitles.length > 0 && (
                <div className="flex items-center gap-1">
                  <Subtitles className="w-3.5 h-3.5 text-accent" />
                  <select
                    aria-label="Select subtitle track"
                    value={activeSubIdx}
                    onChange={(e) => {
                      const nextIdx = Number(e.target.value);
                      setActiveSubIdx(nextIdx);
                      const nextLang = nextIdx === -1 ? 'off' : subtitles[nextIdx]?.language || 'en';
                      setPreferredDramaSub(nextLang);
                      try {
                        localStorage.setItem('as.dramaSubLang.v1', nextLang);
                      } catch {
                        // Ignore storage error
                      }
                    }}
                    className="min-h-[26px] sm:min-h-[30px] px-1.5 sm:px-2 rounded-md sm:rounded-lg bg-white/5 border border-white/10 text-[10px] sm:text-[11px] font-medium text-white"
                  >
                    <option value={-1} className="bg-[#12141E] text-white">
                      Subtitles: Off
                    </option>
                    {subtitles.map((sub, idx) => (
                      <option
                        key={`${sub.language}_${idx}`}
                        value={idx}
                        className="bg-[#12141E] text-white"
                      >
                        {sub.label || sub.language.toUpperCase()} ({(sub.format || 'vtt').toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const steps = [1, 1.5, 2, 3];
                  const next = steps[(steps.indexOf(boostLevel) + 1) % steps.length];
                  setBoostLevel(next);
                  try {
                    localStorage.setItem('as.dramaBoost.v1', String(next));
                  } catch {
                    // Ignore storage error
                  }
                  if (next > 1 && !useProxy && activeStream?.proxyUrl) {
                    setPreferProxyVariant(true);
                  }
                }}
                title="Cycle Volume Boost (1×, 1.5×, 2×, 3×)"
                aria-label={`Volume boost ${boostLevel}x`}
                className={`inline-flex items-center gap-1 min-h-[26px] sm:min-h-[30px] px-2 rounded-md sm:rounded-lg border text-[10px] sm:text-[11px] font-semibold cursor-pointer transition-colors ${
                  boostLevel > 1
                    ? 'bg-accent/20 border-accent text-accent'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80'
                }`}
              >
                <Volume2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>{boostLevel > 1 ? `Boost ${boostLevel}×` : 'Boost 1×'}</span>
              </button>

              {downloading ? (
                <div className="inline-flex items-center gap-1">
                  <span className="inline-flex items-center gap-1 min-h-[26px] sm:min-h-[30px] px-2 rounded-md sm:rounded-lg bg-accent/20 border border-accent/60 text-[10px] sm:text-[11px] font-semibold text-accent font-mono tabular-nums">
                    <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 animate-spin" />
                    {downloadStage || 'Downloading'} {downloadPct}%
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    title="Cancel download"
                    aria-label="Cancel download"
                    className="h-7 w-7 sm:h-[30px] sm:w-[30px] flex items-center justify-center rounded-md sm:rounded-lg bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer"
                  >
                    <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleDownloadClick()}
                  title="Download episode as MP4"
                  className="inline-flex items-center gap-1 min-h-[26px] sm:min-h-[30px] px-2 sm:px-2.5 rounded-md sm:rounded-lg bg-white/10 hover:bg-accent hover:text-accent-contrast border border-white/15 text-[10px] sm:text-[11px] font-semibold text-white cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Download className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  Download
                </button>
              )}
            </div>
          </div>

          {downloadError && (
            <div className="px-3 py-1.5 bg-[#28151F] border-t border-cta/40 text-[11px] text-[#FFA3B4] flex items-center justify-between gap-2">
              <span>{downloadError}</span>
              <button
                type="button"
                onClick={() => setDownloadError('')}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
