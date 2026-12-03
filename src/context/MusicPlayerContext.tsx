import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchRelatedYouTubeMedia,
  loadLikedMusic,
  loadMusicHistory,
  loadMusicQueue,
  resolveAudioStream,
  saveLikedMusic,
  saveMusicHistory,
  saveMusicQueue,
} from '../services/youtubeService';
import type { MusicRepeatMode, YouTubeMediaItem } from '../types/youtube';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../utils/youtubeIframeApi';

// Minimal valid 44-byte silent WAV used strictly to unlock HTMLAudioElement inside synchronous user gestures
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

interface MusicPlayerContextValue {
  currentTrack: YouTubeMediaItem | null;
  queue: YouTubeMediaItem[];
  likedTracks: YouTubeMediaItem[];
  history: YouTubeMediaItem[];
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  embedForceMuted: boolean;
  shuffle: boolean;
  repeatMode: MusicRepeatMode;
  autoRadio: boolean;
  playbackEngine: 'audio' | 'embed';
  errorText: string;
  expandedOpen: boolean;
  setExpandedOpen: (open: boolean) => void;
  downloadTarget: YouTubeMediaItem | null;
  setDownloadTarget: (item: YouTubeMediaItem | null) => void;
  playTrack: (track: YouTubeMediaItem, queueList?: YouTubeMediaItem[]) => void;
  togglePlayPause: () => void;
  pausePlayback: () => void;
  playNext: () => void;
  playPrev: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  unmuteEmbedPlayer: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setAutoRadio: (val: boolean) => void;
  addToQueue: (track: YouTubeMediaItem, playNextInLine?: boolean) => void;
  removeFromQueue: (videoId: string) => void;
  clearQueue: () => void;
  toggleLike: (track: YouTubeMediaItem) => void;
  isLiked: (videoId: string) => boolean;
  stopAndDismiss: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

export function MusicPlayerProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<YouTubeMediaItem[]>(() => loadMusicQueue());
  const [likedTracks, setLikedTracks] = useState<YouTubeMediaItem[]>(() => loadLikedMusic());
  const [history, setHistory] = useState<YouTubeMediaItem[]>(() => loadMusicHistory());
  const [currentTrack, setCurrentTrack] = useState<YouTubeMediaItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(85);
  const [muted, setMuted] = useState(false);
  const [embedForceMuted, setEmbedForceMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<MusicRepeatMode>('off');
  const [autoRadio, setAutoRadio] = useState(true);
  const [playbackEngine, setPlaybackEngine] = useState<'audio' | 'embed'>('embed');
  const [errorText, setErrorText] = useState('');
  const [expandedOpen, setExpandedOpen] = useState(false);
  const [downloadTarget, setDownloadTarget] = useState<YouTubeMediaItem | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockingRef = useRef(false);
  const audioWatchdogRef = useRef<number | null>(null);
  const embedWatchdogRef = useRef<number | null>(null);

  const ytMountHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const pendingEmbedVideoIdRef = useRef<string | null>(null);
  const engineRef = useRef<'audio' | 'embed'>('embed');
  const resolveAbortRef = useRef<AbortController | null>(null);

  const stateRef = useRef({
    currentTrack,
    queue,
    shuffle,
    repeatMode,
    autoRadio,
    volume,
    muted,
    isPlaying,
  });
  stateRef.current = {
    currentTrack,
    queue,
    shuffle,
    repeatMode,
    autoRadio,
    volume,
    muted,
    isPlaying,
  };

  // Preload YouTube IFrame API early so it is ready before first track selection
  useEffect(() => {
    void loadYouTubeIframeApi().catch(() => {});
  }, []);

  useEffect(() => {
    saveMusicQueue(queue);
  }, [queue]);

  useEffect(() => {
    saveLikedMusic(likedTracks);
  }, [likedTracks]);

  useEffect(() => {
    saveMusicHistory(history);
  }, [history]);

  const likedIdSet = useMemo(() => new Set(likedTracks.map((t) => t.videoId)), [likedTracks]);

  const isLiked = useCallback((videoId: string) => likedIdSet.has(videoId), [likedIdSet]);

  const toggleLike = useCallback((track: YouTubeMediaItem) => {
    setLikedTracks((prev) => {
      const exists = prev.some((t) => t.videoId === track.videoId);
      if (exists) return prev.filter((t) => t.videoId !== track.videoId);
      return [{ ...track, source: 'music' }, ...prev];
    });
  }, []);

  const clearWatchdogs = useCallback(() => {
    if (audioWatchdogRef.current !== null) {
      window.clearTimeout(audioWatchdogRef.current);
      audioWatchdogRef.current = null;
    }
    if (embedWatchdogRef.current !== null) {
      window.clearTimeout(embedWatchdogRef.current);
      embedWatchdogRef.current = null;
    }
  }, []);

  const stopEngines = useCallback(() => {
    clearWatchdogs();
    audioUnlockingRef.current = false;
    setEmbedForceMuted(false);
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      } catch {
        // Ignore audio reset failure
      }
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.stopVideo();
      } catch {
        // Ignore YT stop error
      }
    }
  }, [clearWatchdogs]);

  const syncEmbedSound = useCallback((player: YTPlayerInstance) => {
    try {
      if (stateRef.current.muted || stateRef.current.volume === 0) {
        player.mute();
        player.setVolume(0);
        setEmbedForceMuted(false);
      } else {
        player.unMute();
        player.setVolume(stateRef.current.volume);
        setEmbedForceMuted(player.isMuted());
      }
    } catch {
      // Ignore transient player sound error
    }
  }, []);

  const ensureYtPlayer = useCallback(
    async (videoId: string) => {
      pendingEmbedVideoIdRef.current = videoId;
      clearWatchdogs();

      embedWatchdogRef.current = window.setTimeout(() => {
        if (engineRef.current !== 'embed' || !ytPlayerRef.current || !ytReadyRef.current) return;
        try {
          const st = ytPlayerRef.current.getPlayerState();
          // If autoplay was blocked by browser policy, clear buffering spinner and show Play cleanly
          if (st !== 1 && st !== 3) {
            setIsBuffering(false);
            setIsPlaying(false);
          }
        } catch {
          setIsBuffering(false);
        }
      }, 4000);

      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.loadVideoById(videoId);
          ytPlayerRef.current.playVideo();
          syncEmbedSound(ytPlayerRef.current);
        } catch {
          // Ignore transient player load error
        }
        return;
      }

      try {
        const YT = await loadYouTubeIframeApi();
        if (!ytMountHostRef.current) return;
        if (ytPlayerRef.current) return;

        // Mount into an imperative child div so React never loses/detaches the YouTube-replaced iframe
        ytMountHostRef.current.innerHTML = '';
        const targetEl = document.createElement('div');
        targetEl.className = 'w-full h-full';
        ytMountHostRef.current.appendChild(targetEl);

        ytPlayerRef.current = new YT.Player(targetEl, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 1,
            enablejsapi: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              ytReadyRef.current = true;
              const pending = pendingEmbedVideoIdRef.current;
              if (pending && engineRef.current === 'embed') {
                ev.target.loadVideoById(pending);
                ev.target.playVideo();
                syncEmbedSound(ev.target);
              }
            },
            onStateChange: (ev) => {
              if (engineRef.current !== 'embed') return;
              const st = ev.data;
              if (st === 1) {
                if (embedWatchdogRef.current !== null) {
                  window.clearTimeout(embedWatchdogRef.current);
                  embedWatchdogRef.current = null;
                }
                setIsPlaying(true);
                setIsBuffering(false);
                setErrorText('');
                syncEmbedSound(ev.target);
                try {
                  const dur = ev.target.getDuration();
                  if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                } catch {
                  // Ignore
                }
              } else if (st === 2) {
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (st === 3) {
                setIsBuffering(true);
              } else if (st === 5) {
                try {
                  ev.target.playVideo();
                  syncEmbedSound(ev.target);
                } catch {
                  setIsPlaying(false);
                  setIsBuffering(false);
                }
              } else if (st === 0) {
                window.dispatchEvent(new CustomEvent('zeo-music-track-ended'));
              }
            },
            onError: () => {
              if (engineRef.current !== 'embed') return;
              setIsBuffering(false);
              setIsPlaying(false);
              setErrorText('Track unavailable for embedded playback. Trying next song…');
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('zeo-music-track-ended'));
              }, 1200);
            },
          },
        });
      } catch (err) {
        setIsBuffering(false);
        setIsPlaying(false);
        setErrorText(err instanceof Error ? err.message : 'Unable to start YouTube Music player.');
      }
    },
    [clearWatchdogs, syncEmbedSound]
  );

  const playTrack = useCallback(
    (track: YouTubeMediaItem, queueList?: YouTubeMediaItem[]) => {
      const normalizedTrack: YouTubeMediaItem = { ...track, source: 'music' };
      resolveAbortRef.current?.abort();
      const controller = new AbortController();
      resolveAbortRef.current = controller;

      stopEngines();
      setErrorText('');
      setCurrentTrack(normalizedTrack);
      setCurrentTime(0);
      setDuration(normalizedTrack.durationSec || 0);
      setIsBuffering(true);
      setIsPlaying(true);

      // Synchronously unlock HTMLAudioElement inside the user click gesture before async network resolution
      if (audioRef.current) {
        try {
          audioUnlockingRef.current = true;
          const el = audioRef.current;
          el.muted = stateRef.current.muted;
          el.volume = (stateRef.current.muted ? 0 : stateRef.current.volume) / 100;
          el.src = SILENT_WAV_DATA_URI;
          void el.play().catch(() => {});
        } catch {
          audioUnlockingRef.current = false;
        }
      }

      setHistory((prev) => [
        normalizedTrack,
        ...prev.filter((t) => t.videoId !== normalizedTrack.videoId),
      ]);

      if (queueList && queueList.length > 0) {
        setQueue(queueList.map((t) => ({ ...t, source: 'music' })));
      } else {
        setQueue((prev) => {
          if (prev.some((t) => t.videoId === normalizedTrack.videoId)) return prev;
          return [normalizedTrack, ...prev];
        });
      }

      // Probe direct audio stream first (for native background audio); fallback seamlessly to visible root YT.Player
      void resolveAudioStream(normalizedTrack.videoId, controller.signal).then((res) => {
        if (controller.signal.aborted) return;
        if (res.directStreamAvailable && res.audioProxyUrl && audioRef.current) {
          engineRef.current = 'audio';
          setPlaybackEngine('audio');
          audioUnlockingRef.current = false;
          const el = audioRef.current;
          el.muted = stateRef.current.muted;
          el.volume = (stateRef.current.muted ? 0 : stateRef.current.volume) / 100;
          el.src = res.audioProxyUrl;

          // Watchdog: if direct stream stalls >3.5s without starting playback, fall back to root YT.Player
          audioWatchdogRef.current = window.setTimeout(() => {
            if (controller.signal.aborted || engineRef.current !== 'audio') return;
            if (el.paused || (el.currentTime === 0 && el.readyState < 3)) {
              try {
                el.pause();
                el.removeAttribute('src');
                el.load();
              } catch {
                // Ignore
              }
              engineRef.current = 'embed';
              setPlaybackEngine('embed');
              void ensureYtPlayer(normalizedTrack.videoId);
            }
          }, 3500);

          el.play().catch(() => {
            if (controller.signal.aborted) return;
            clearWatchdogs();
            engineRef.current = 'embed';
            setPlaybackEngine('embed');
            void ensureYtPlayer(normalizedTrack.videoId);
          });
        } else {
          audioUnlockingRef.current = false;
          if (audioRef.current) {
            try {
              audioRef.current.pause();
              audioRef.current.removeAttribute('src');
            } catch {
              // Ignore
            }
          }
          engineRef.current = 'embed';
          setPlaybackEngine('embed');
          void ensureYtPlayer(normalizedTrack.videoId);
        }
      });
    },
    [clearWatchdogs, ensureYtPlayer, stopEngines]
  );

  const playNext = useCallback(async () => {
    const { currentTrack: cur, queue: q, shuffle: isShuffle, repeatMode: rep, autoRadio: radio } =
      stateRef.current;
    if (!cur) return;

    if (rep === 'one') {
      playTrack(cur);
      return;
    }

    if (q.length > 0) {
      const idx = q.findIndex((t) => t.videoId === cur.videoId);
      if (isShuffle && q.length > 1) {
        const candidates = q.filter((t) => t.videoId !== cur.videoId);
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        if (picked) {
          playTrack(picked);
          return;
        }
      }
      if (idx >= 0 && idx < q.length - 1) {
        playTrack(q[idx + 1]);
        return;
      }
      if (idx === -1 && q.length > 0) {
        playTrack(q[0]);
        return;
      }
      if (rep === 'all' && q.length > 0) {
        playTrack(q[0]);
        return;
      }
    }

    if (radio) {
      setIsBuffering(true);
      try {
        const related = await fetchRelatedYouTubeMedia(cur, 'music');
        const nextSongs = related.filter(
          (r) => r.videoId !== cur.videoId && !q.some((qt) => qt.videoId === r.videoId)
        );
        if (nextSongs.length > 0) {
          const picked = nextSongs[0];
          const updatedQueue = [...q, ...nextSongs.slice(0, 10)];
          playTrack(picked, updatedQueue);
          return;
        }
      } catch {
        // Fall through
      }
      setIsBuffering(false);
    }

    setIsPlaying(false);
  }, [playTrack]);

  const playPrev = useCallback(() => {
    const { currentTrack: cur, queue: q } = stateRef.current;
    if (!cur) return;

    if (currentTime > 4) {
      if (engineRef.current === 'audio' && audioRef.current) {
        audioRef.current.currentTime = 0;
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(0, true);
      }
      setCurrentTime(0);
      return;
    }

    if (q.length > 0) {
      const idx = q.findIndex((t) => t.videoId === cur.videoId);
      if (idx > 0) {
        playTrack(q[idx - 1]);
        return;
      }
    }

    if (history.length > 1) {
      const prev = history.find((h) => h.videoId !== cur.videoId);
      if (prev) playTrack(prev);
    }
  }, [currentTime, history, playTrack]);

  useEffect(() => {
    const onEnded = () => {
      void playNext();
    };
    window.addEventListener('zeo-music-track-ended', onEnded);
    return () => window.removeEventListener('zeo-music-track-ended', onEnded);
  }, [playNext]);

  // Keep MediaSession updated for lock screen / OS background controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!currentTrack) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }
    try {
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artistOrChannel,
        album: currentTrack.album || 'ZeoStream Music',
        artwork: [{ src: currentTrack.thumbnail, sizes: '512x512', type: 'image/jpeg' }],
      });
      ms.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // Ignore MediaMetadata failure on unsupported browsers
    }
  }, [currentTrack, isPlaying]);

  const togglePlayPause = useCallback(() => {
    if (!stateRef.current.currentTrack) return;
    if (engineRef.current === 'audio' && audioRef.current) {
      if (audioRef.current.paused) {
        audioRef.current.muted = stateRef.current.muted;
        audioRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      const st = ytPlayerRef.current.getPlayerState();
      if (st === 1) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        syncEmbedSound(ytPlayerRef.current);
        setIsPlaying(true);
      }
    }
  }, [syncEmbedSound]);

  const pausePlayback = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // Ignore pause error
      }
    }
    setIsPlaying(false);
  }, []);

  const seekTo = useCallback((seconds: number) => {
    const clean = Math.max(0, Number(seconds) || 0);
    setCurrentTime(clean);
    if (engineRef.current === 'audio' && audioRef.current) {
      audioRef.current.currentTime = clean;
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(clean, true);
    }
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped / 100;
      audioRef.current.muted = clamped === 0;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (clamped === 0) {
          ytPlayerRef.current.mute();
          ytPlayerRef.current.setVolume(0);
          setEmbedForceMuted(false);
        } else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(clamped);
          setEmbedForceMuted(ytPlayerRef.current.isMuted());
        }
      } catch {
        // Ignore
      }
    }
  }, []);

  const toggleMute = useCallback(() => {
    const next = !stateRef.current.muted;
    setMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (next) {
          ytPlayerRef.current.mute();
          ytPlayerRef.current.setVolume(0);
          setEmbedForceMuted(false);
        } else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(stateRef.current.volume > 0 ? stateRef.current.volume : 85);
          setEmbedForceMuted(ytPlayerRef.current.isMuted());
        }
      } catch {
        // Ignore
      }
    }
  }, []);

  const unmuteEmbedPlayer = useCallback(() => {
    setMuted(false);
    const targetVol = stateRef.current.volume > 0 ? stateRef.current.volume : 85;
    if (stateRef.current.volume === 0) setVolumeState(targetVol);
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(targetVol);
        ytPlayerRef.current.playVideo();
        setEmbedForceMuted(ytPlayerRef.current.isMuted());
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeHandle = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported media session action
      }
    };
    safeHandle('play', () => togglePlayPause());
    safeHandle('pause', () => pausePlayback());
    safeHandle('previoustrack', () => playPrev());
    safeHandle('nexttrack', () => {
      void playNext();
    });
    safeHandle('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime);
    });
  }, [pausePlayback, playNext, playPrev, seekTo, togglePlayPause]);

  // Poll YT.Player time and verify unmuted state while embed engine is active
  useEffect(() => {
    if (!currentTrack || playbackEngine !== 'embed') return;
    const timer = window.setInterval(() => {
      const player = ytPlayerRef.current;
      if (!player || !ytReadyRef.current) return;
      try {
        const cur = player.getCurrentTime();
        const dur = player.getDuration();
        if (Number.isFinite(cur) && cur >= 0) setCurrentTime(cur);
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);

        if (!stateRef.current.muted && stateRef.current.volume > 0) {
          if (player.isMuted()) {
            player.unMute();
            player.setVolume(stateRef.current.volume);
            setEmbedForceMuted(player.isMuted());
          } else {
            setEmbedForceMuted(false);
          }
        }
      } catch {
        // Ignore poll hiccup
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [currentTrack, playbackEngine]);

  const toggleShuffle = useCallback(() => setShuffle((v) => !v), []);
  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  const addToQueue = useCallback((track: YouTubeMediaItem, playNextInLine = false) => {
    const normalized: YouTubeMediaItem = { ...track, source: 'music' };
    setQueue((prev) => {
      const filtered = prev.filter((t) => t.videoId !== normalized.videoId);
      if (playNextInLine && stateRef.current.currentTrack) {
        const curIdx = filtered.findIndex((t) => t.videoId === stateRef.current.currentTrack?.videoId);
        if (curIdx >= 0) {
          const next = [...filtered];
          next.splice(curIdx + 1, 0, normalized);
          return next;
        }
      }
      return [...filtered, normalized];
    });
  }, []);

  const removeFromQueue = useCallback((videoId: string) => {
    setQueue((prev) => prev.filter((t) => t.videoId !== videoId));
  }, []);

  const clearQueue = useCallback(() => {
    setQueue((prev) =>
      stateRef.current.currentTrack
        ? prev.filter((t) => t.videoId === stateRef.current.currentTrack?.videoId)
        : []
    );
  }, []);

  const stopAndDismiss = useCallback(() => {
    resolveAbortRef.current?.abort();
    stopEngines();
    setCurrentTrack(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setExpandedOpen(false);
  }, [stopEngines]);

  return (
    <MusicPlayerContext.Provider
      value={{
        currentTrack,
        queue,
        likedTracks,
        history,
        isPlaying,
        isBuffering,
        currentTime,
        duration,
        volume,
        muted,
        embedForceMuted,
        shuffle,
        repeatMode,
        autoRadio,
        playbackEngine,
        errorText,
        expandedOpen,
        setExpandedOpen,
        downloadTarget,
        setDownloadTarget,
        playTrack,
        togglePlayPause,
        pausePlayback,
        playNext,
        playPrev,
        seekTo,
        setVolume,
        toggleMute,
        unmuteEmbedPlayer,
        toggleShuffle,
        cycleRepeatMode,
        setAutoRadio,
        addToQueue,
        removeFromQueue,
        clearQueue,
        toggleLike,
        isLiked,
        stopAndDismiss,
      }}
    >
      {children}

      {/* Root-mounted background audio & visible non-occluded YT Mini-Stage (remain alive across all routes) */}
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => {
          if (audioUnlockingRef.current) return;
          if (engineRef.current === 'audio') {
            if (audioWatchdogRef.current !== null) {
              window.clearTimeout(audioWatchdogRef.current);
              audioWatchdogRef.current = null;
            }
            setIsPlaying(true);
            setIsBuffering(false);
          }
        }}
        onPause={() => {
          if (audioUnlockingRef.current) return;
          if (engineRef.current === 'audio') setIsPlaying(false);
        }}
        onWaiting={() => {
          if (audioUnlockingRef.current) return;
          if (engineRef.current === 'audio') setIsBuffering(true);
        }}
        onCanPlay={() => {
          if (audioUnlockingRef.current) return;
          if (engineRef.current === 'audio') {
            if (audioWatchdogRef.current !== null) {
              window.clearTimeout(audioWatchdogRef.current);
              audioWatchdogRef.current = null;
            }
            setIsBuffering(false);
          }
        }}
        onTimeUpdate={(e) => {
          if (audioUnlockingRef.current) return;
          if (engineRef.current === 'audio') {
            setCurrentTime(e.currentTarget.currentTime || 0);
            if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setDuration(e.currentTarget.duration);
            }
          }
        }}
        onEnded={() => {
          if (audioUnlockingRef.current) {
            audioUnlockingRef.current = false;
            return;
          }
          if (engineRef.current === 'audio') {
            void playNext();
          }
        }}
        onError={() => {
          if (audioUnlockingRef.current) {
            audioUnlockingRef.current = false;
            return;
          }
          if (engineRef.current === 'audio' && stateRef.current.currentTrack) {
            clearWatchdogs();
            engineRef.current = 'embed';
            setPlaybackEngine('embed');
            void ensureYtPlayer(stateRef.current.currentTrack.videoId);
          }
        }}
        className="hidden"
      />

      {/* Keep YouTube IFrame mounted at >= 200px in viewport bounds, visually hidden and non-interactive so background audio keeps playing without obstructing the UI */}
      <div
        aria-hidden="true"
        className="fixed bottom-0 right-0 w-[208px] h-[117px] opacity-0 pointer-events-none overflow-hidden -z-10"
      >
        <div ref={ytMountHostRef} className="w-full h-full" />
      </div>
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used within MusicPlayerProvider');
  }
  return ctx;
}
