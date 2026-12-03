import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Heart,
  Maximize2,
  Mic2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { KaraokeTrack } from '../../types/karaoke';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../../utils/youtubeIframeApi';

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function describeYoutubeError(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID.';
    case 5:
      return 'This browser had trouble playing the embedded HTML5 stream.';
    case 100:
      return 'This karaoke video was removed or marked private on YouTube.';
    case 101:
    case 150:
      return 'The uploader disabled embedded playback for this karaoke video.';
    default:
      return 'This karaoke video is currently unavailable for embedded playback.';
  }
}

interface YouTubeKaraokePlayerProps {
  track: KaraokeTrack | null;
  hasNext: boolean;
  nextTrackTitle?: string;
  isFavorite: boolean;
  onToggleFavorite: (track: KaraokeTrack) => void;
  onEnded: () => void;
  onSkipNext: () => void;
  onUnavailableError?: (track: KaraokeTrack, code: number) => void;
}

export function YouTubeKaraokePlayer({
  track,
  hasNext,
  nextTrackTitle,
  isFavorite,
  onToggleFavorite,
  onEnded,
  onSkipNext,
  onUnavailableError,
}: YouTubeKaraokePlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const mountHostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);
  const isReadyRef = useRef(false);

  const onEndedRef = useRef(onEnded);
  const onSkipNextRef = useRef(onSkipNext);
  const onUnavailableRef = useRef(onUnavailableError);
  const trackRef = useRef(track);
  const hasNextRef = useRef(hasNext);

  onEndedRef.current = onEnded;
  onSkipNextRef.current = onSkipNext;
  onUnavailableRef.current = onUnavailableError;
  trackRef.current = track;
  hasNextRef.current = hasNext;

  const [apiError, setApiError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<{ code: number; message: string } | null>(null);
  const [autoSkipCountdown, setAutoSkipCountdown] = useState<number | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(85);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Sync fullscreen status
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Auto-skip countdown when an unavailable video occurs and a next track is queued
  useEffect(() => {
    if (autoSkipCountdown === null) return;
    if (autoSkipCountdown <= 0) {
      setAutoSkipCountdown(null);
      onSkipNextRef.current();
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoSkipCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoSkipCountdown]);

  // Initialize YouTube IFrame Player once when first track is selected
  useEffect(() => {
    if (!track) return;
    if (playerRef.current) return;

    let cancelled = false;
    setApiError(null);
    setVideoError(null);
    setAutoSkipCountdown(null);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountHostRef.current) return;
        // Create an inner element for YouTube to replace with its iframe so React's ref stays stable
        mountHostRef.current.innerHTML = '';
        const targetEl = document.createElement('div');
        targetEl.className = 'w-full h-full';
        mountHostRef.current.appendChild(targetEl);

        const initialVideoId = trackRef.current?.videoId;
        loadedVideoIdRef.current = initialVideoId || null;

        playerRef.current = new YT.Player(targetEl, {
          width: '100%',
          height: '100%',
          videoId: initialVideoId,
          playerVars: {
            autoplay: 1,
            controls: 1,
            enablejsapi: 1,
            fs: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              isReadyRef.current = true;
              setPlayerReady(true);
              try {
                ev.target.setVolume(85);
                if (
                  trackRef.current &&
                  trackRef.current.videoId !== loadedVideoIdRef.current
                ) {
                  loadedVideoIdRef.current = trackRef.current.videoId;
                  ev.target.loadVideoById(trackRef.current.videoId);
                }
              } catch {
                // Ignore autoplay restrictions
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const state = ev.data;
              if (state === YT.PlayerState.PLAYING) {
                setIsPlaying(true);
                setIsBuffering(false);
                setVideoError(null);
                setAutoSkipCountdown(null);
                try {
                  const dur = ev.target.getDuration();
                  if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                } catch {
                  // Ignore
                }
              } else if (state === YT.PlayerState.PAUSED) {
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (state === YT.PlayerState.BUFFERING) {
                setIsBuffering(true);
              } else if (state === YT.PlayerState.ENDED) {
                setIsPlaying(false);
                setIsBuffering(false);
                onEndedRef.current();
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              const code = ev.data;
              setIsPlaying(false);
              setIsBuffering(false);
              setVideoError({ code, message: describeYoutubeError(code) });
              if (trackRef.current) {
                onUnavailableRef.current?.(trackRef.current, code);
              }
              if (hasNextRef.current) {
                setAutoSkipCountdown(4);
              }
            },
          },
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setApiError(
          err instanceof Error ? err.message : 'Unable to initialize the YouTube player.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [Boolean(track)]);

  // Load new track when track.videoId changes on an already-mounted player
  useEffect(() => {
    if (!track) return;
    setVideoError(null);
    setAutoSkipCountdown(null);
    setCurrentTime(0);
    setDuration(track.durationSec || 0);

    if (playerRef.current && isReadyRef.current && loadedVideoIdRef.current !== track.videoId) {
      loadedVideoIdRef.current = track.videoId;
      try {
        playerRef.current.loadVideoById(track.videoId);
      } catch {
        setVideoError({
          code: 5,
          message: 'Could not switch tracks in the YouTube player. Try playing again.',
        });
      }
    }
  }, [track?.videoId]);

  // Clean up player instance on unmount
  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore teardown errors
        }
        playerRef.current = null;
      }
      isReadyRef.current = false;
      loadedVideoIdRef.current = null;
    };
  }, []);

  // Poll elapsed playback progress cleanly while playing
  useEffect(() => {
    if (!isPlaying || !playerReady) return;
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const cur = p.getCurrentTime();
        const dur = p.getDuration();
        if (Number.isFinite(cur)) setCurrentTime(cur);
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
      } catch {
        // Ignore transient poll failure
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [isPlaying, playerReady]);

  const handleTogglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    try {
      if (isPlaying) p.pauseVideo();
      else p.playVideo();
    } catch {
      // Ignore
    }
  }, [isPlaying]);

  const handleReplay = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    try {
      p.seekTo(0, true);
      p.playVideo();
      setCurrentTime(0);
    } catch {
      // Ignore
    }
  }, []);

  const handleSeek = useCallback((value: number) => {
    const p = playerRef.current;
    setCurrentTime(value);
    if (!p || !isReadyRef.current) return;
    try {
      p.seekTo(value, true);
    } catch {
      // Ignore
    }
  }, []);

  const handleVolumeChange = useCallback((val: number) => {
    setVolume(val);
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    try {
      p.setVolume(val);
      if (val === 0) {
        p.mute();
        setMuted(true);
      } else if (p.isMuted()) {
        p.unMute();
        setMuted(false);
      }
    } catch {
      // Ignore
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    try {
      if (muted) {
        p.unMute();
        setMuted(false);
        if (volume === 0) {
          p.setVolume(75);
          setVolume(75);
        }
      } else {
        p.mute();
        setMuted(true);
      }
    } catch {
      // Ignore
    }
  }, [muted, volume]);

  const handleToggleFullscreen = useCallback(() => {
    const container = stageRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof container.requestFullscreen === 'function') {
      void container.requestFullscreen().catch(() => {});
    }
  }, []);

  return (
    <div
      ref={stageRef}
      className="rounded-2xl bg-surface border border-subtle overflow-hidden"
    >
      {/* 16:9 Stage Viewport */}
      <div className="relative w-full aspect-video bg-black">
        {!track ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-gradient-to-br from-[#141224] via-canvas to-[#1a1020]">
            <div className="w-16 h-16 rounded-2xl bg-elevated border border-strong flex items-center justify-center mb-4">
              <Mic2 className="w-7 h-7 text-accent" />
            </div>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-primary max-w-md text-balance">
              Pick a Karaoke Song to Start Singing
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mt-2 leading-relaxed">
              Browse any genre below or search for your favorite song and artist. Official
              YouTube karaoke videos play directly here with on-screen lyrics intact.
            </p>
          </div>
        ) : (
          <>
            <div ref={mountHostRef} className="w-full h-full" />

            {!apiError && !videoError && (
              <img
                src="/assets/aistudio/zeostream_635152bf.png"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute top-3 right-3 z-10 h-4 sm:h-5 w-auto opacity-80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]"
              />
            )}

            {apiError && (
              <div className="absolute inset-0 bg-canvas/95 flex flex-col items-center justify-center text-center p-6 gap-3">
                <AlertTriangle className="w-8 h-8 text-cta" />
                <p className="font-display text-base font-semibold text-primary">
                  YouTube Player Unavailable
                </p>
                <p className="text-xs sm:text-sm text-secondary max-w-md">{apiError}</p>
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold"
                >
                  <ExternalLink className="w-4 h-4" />
                  Watch on YouTube
                </a>
              </div>
            )}

            {videoError && !apiError && (
              <div className="absolute inset-0 bg-canvas/95 backdrop-blur-sm flex flex-col items-center justify-center text-center p-6 gap-3 z-10">
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="font-display text-base sm:text-lg font-semibold text-primary">
                  Video Cannot Be Embedded
                </p>
                <p className="text-xs sm:text-sm text-secondary max-w-md">
                  {videoError.message}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
                  {hasNext && (
                    <button
                      type="button"
                      onClick={() => {
                        setAutoSkipCountdown(null);
                        onSkipNext();
                      }}
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4" />
                      {autoSkipCountdown !== null
                        ? `Skip to Next (${autoSkipCountdown}s)`
                        : 'Skip to Next Song'}
                    </button>
                  )}
                  <a
                    href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-elevated border border-strong text-primary hover:border-accent text-xs sm:text-sm font-medium transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open on YouTube
                  </a>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Synchronized Transport Controls & Track Metadata */}
      {track && (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Seek Bar */}
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={Math.max(duration, 1)}
              step={1}
              value={Math.min(currentTime, Math.max(duration, 1))}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="Seek karaoke playback position"
              disabled={!playerReady || duration <= 0}
              className="w-full h-1.5 accent-accent bg-elevated rounded-lg cursor-pointer disabled:opacity-50"
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-muted tabular-nums">
              <span>{formatSeconds(currentTime)}</span>
              <span>
                {isBuffering
                  ? 'Buffering…'
                  : duration > 0
                    ? formatSeconds(duration)
                    : track.duration || '—:—'}
              </span>
            </div>
          </div>

          {/* Primary Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={!playerReady}
                aria-label={isPlaying ? 'Pause karaoke video' : 'Play karaoke video'}
                className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                disabled={!playerReady}
                title="Restart song"
                aria-label="Restart song"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-elevated border border-strong text-secondary hover:text-primary hover:border-accent/60 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onSkipNext}
                disabled={!hasNext}
                title={nextTrackTitle ? `Next: ${nextTrackTitle}` : 'No next song in queue'}
                aria-label="Play next song in queue"
                className="min-h-[44px] px-3 rounded-xl bg-elevated border border-strong text-secondary hover:text-primary hover:border-accent/60 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors disabled:opacity-40 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span className="hidden sm:inline">Next</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Volume Control */}
              <div className="flex items-center gap-1.5 bg-elevated border border-subtle rounded-xl px-2.5 h-[44px]">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="p-1 text-secondary hover:text-primary cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4 text-cta" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Volume"
                  className="w-16 sm:w-24 h-1.5 accent-accent cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => onToggleFavorite(track)}
                aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
                className={`min-h-[44px] px-3 rounded-xl border inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  isFavorite
                    ? 'bg-cta/15 border-cta/50 text-cta'
                    : 'bg-elevated border-strong text-secondary hover:text-primary hover:border-accent/60'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">{isFavorite ? 'Favorited' : 'Favorite'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-elevated border border-strong text-secondary hover:text-primary hover:border-accent/60 transition-colors cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Now Playing Info + Required YouTube Attribution */}
          <div className="pt-3 border-t border-subtle flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-primary leading-snug line-clamp-2">
                {track.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-secondary mt-1">
                <span className="truncate max-w-[260px]">{track.channelTitle}</span>
                {track.duration && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{track.duration}</span>
                  </>
                )}
                {nextTrackTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-muted truncate max-w-[240px]">
                      Up next: {nextTrackTitle}
                    </span>
                  </>
                )}
              </div>
            </div>

            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary hover:text-accent whitespace-nowrap shrink-0 self-start py-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Watch on YouTube
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
