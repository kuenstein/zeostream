import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronUp,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useMusicPlayer } from '../../context/MusicPlayerContext';
import { MediaDownloadModal } from './MediaDownloadModal';

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PersistentMusicDock() {
  const {
    currentTrack,
    queue,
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
    errorText,
    expandedOpen,
    setExpandedOpen,
    downloadTarget,
    setDownloadTarget,
    playTrack,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    unmuteEmbedPlayer,
    toggleShuffle,
    cycleRepeatMode,
    setAutoRadio,
    removeFromQueue,
    clearQueue,
    toggleLike,
    isLiked,
    stopAndDismiss,
  } = useMusicPlayer();

  const [mobileSheetTab, setMobileSheetTab] = useState<'player' | 'queue'>('player');

  return (
    <>
      {currentTrack && (
        <div
          className="fixed left-0 right-0 bottom-[44px] md:bottom-0 z-30 border-t border-strong bg-surface/95 backdrop-blur-md shadow-[0_-8px_32px_rgba(0,0,0,0.45)]"
        >
          {/* Interactive top hairline progress bar */}
          <div className="relative h-1 w-full bg-canvas group cursor-pointer">
            <div
              className="h-full bg-accent transition-[width] duration-200"
              style={{
                width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
              }}
            />
            <input
              type="range"
              aria-label="Seek music playback"
              min={0}
              max={duration > 0 ? duration : 100}
              value={Math.min(currentTime, duration > 0 ? duration : 100)}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="absolute inset-0 w-full h-3 -top-1 opacity-0 cursor-pointer"
            />
          </div>

          <div className="max-w-7xl mx-auto px-2.5 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
            {/* Left: Track info */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial md:w-72">
              <button
                type="button"
                onClick={() => setExpandedOpen(true)}
                aria-label="Open full music player"
                className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-lg overflow-hidden bg-elevated border border-subtle shrink-0 cursor-pointer group"
              >
                <img
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Maximize2 className="w-3.5 h-3.5 text-white" />
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setExpandedOpen(true)}
                  className="text-left w-full cursor-pointer"
                >
                  <p className="text-xs sm:text-sm font-semibold text-primary truncate">
                    {currentTrack.title}
                  </p>
                  <p className="text-[11px] text-secondary truncate">
                    {errorText || currentTrack.artistOrChannel}
                  </p>
                </button>
              </div>

              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                aria-label={isLiked(currentTrack.videoId) ? 'Unlike track' : 'Like track'}
                className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  isLiked(currentTrack.videoId)
                    ? 'text-cta'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${isLiked(currentTrack.videoId) ? 'fill-current' : ''}`}
                />
              </button>
            </div>

            {/* Center: Transport controls */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                className={`hidden sm:flex h-8 w-8 rounded-lg items-center justify-center cursor-pointer transition-colors ${
                  shuffle ? 'text-accent bg-accent/15' : 'text-secondary hover:text-primary'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={playPrev}
                aria-label="Previous track"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-primary hover:bg-elevated cursor-pointer"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-accent hover:bg-accent-hover text-accent-contrast flex items-center justify-center cursor-pointer shadow transition-colors"
              >
                {isBuffering ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void playNext()}
                aria-label="Next track"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-primary hover:bg-elevated cursor-pointer"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={cycleRepeatMode}
                aria-label="Cycle repeat mode"
                className={`hidden sm:flex h-8 w-8 rounded-lg items-center justify-center cursor-pointer transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-accent bg-accent/15'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Right: Time, unmute prompt, volume, download, queue, dismiss */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {embedForceMuted && (
                <button
                  type="button"
                  onClick={unmuteEmbedPlayer}
                  aria-label="Unmute music audio"
                  className="h-8 px-2.5 rounded-lg bg-cta hover:bg-cta-hover text-cta-contrast text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow animate-pulse"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>Unmute</span>
                </button>
              )}
              <span className="hidden lg:inline font-mono text-[11px] text-muted tabular-nums mr-1">
                {formatClock(currentTime)} / {formatClock(duration)}
              </span>

              <div className="hidden md:flex items-center gap-1.5 w-28">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Music volume"
                  min={0}
                  max={100}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-full accent-[var(--brand-accent)] cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => setDownloadTarget(currentTrack)}
                title="Download MP3 / Video"
                aria-label="Download current song"
                className="hidden sm:flex h-8 w-8 rounded-lg bg-elevated border border-subtle hover:border-accent/60 items-center justify-center text-accent cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setExpandedOpen(true)}
                title="Expand player & queue"
                aria-label="Expand music player"
                className="h-8 w-8 rounded-lg bg-elevated border border-subtle hover:border-accent/60 flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
              >
                <ChevronUp className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={stopAndDismiss}
                title="Stop & close music bar"
                aria-label="Close music player"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expanded Now Playing + Up Next Queue Overlay */}
      {expandedOpen && currentTrack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Now playing music player"
          className="fixed inset-0 z-50 bg-canvas/95 backdrop-blur-xl flex flex-col"
        >
          <div className="max-w-6xl w-full mx-auto px-4 py-3 border-b border-subtle flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent">
                <Radio className="w-4 h-4" />
                Background Music Player
              </span>
              <Link
                to="/music"
                onClick={() => setExpandedOpen(false)}
                className="text-xs text-secondary hover:text-primary underline ml-2"
              >
                Open YT Music
              </Link>
            </div>

            <div className="flex items-center gap-2">
              <div className="md:hidden flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMobileSheetTab('player')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    mobileSheetTab === 'player'
                      ? 'bg-accent text-accent-contrast'
                      : 'bg-surface text-secondary'
                  }`}
                >
                  Player
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSheetTab('queue')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    mobileSheetTab === 'queue'
                      ? 'bg-accent text-accent-contrast'
                      : 'bg-surface text-secondary'
                  }`}
                >
                  Queue ({queue.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setExpandedOpen(false)}
                aria-label="Minimize music player"
                className="h-9 px-3 rounded-xl bg-surface border border-subtle text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer"
              >
                Minimize
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto max-w-6xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 md:grid-cols-[1.1fr_0.9fr] gap-6 items-start">
            {/* Left: Large Album Artwork & Controls */}
            <div
              className={`rounded-2xl bg-surface border border-subtle p-5 sm:p-7 flex flex-col items-center text-center space-y-5 ${
                mobileSheetTab === 'queue' ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="w-56 h-56 sm:w-72 sm:h-72 rounded-2xl overflow-hidden bg-elevated border border-strong shadow-2xl">
                <img
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="w-full space-y-1">
                <h2 className="font-display text-lg sm:text-xl font-bold text-primary line-clamp-2">
                  {currentTrack.title}
                </h2>
                <p className="text-sm text-secondary truncate">{currentTrack.artistOrChannel}</p>
                {currentTrack.album && (
                  <p className="text-xs text-muted truncate">{currentTrack.album}</p>
                )}
              </div>

              {/* Seekbar */}
              <div className="w-full space-y-1.5">
                <input
                  type="range"
                  aria-label="Seek track position"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  value={Math.min(currentTime, duration > 0 ? duration : 100)}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="w-full accent-[var(--brand-accent)] cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[11px] text-muted tabular-nums">
                  <span>{formatClock(currentTime)}</span>
                  <span>{formatClock(duration)}</span>
                </div>
              </div>

              {/* Transport */}
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Shuffle"
                  className={`h-10 w-10 rounded-xl flex items-center justify-center cursor-pointer ${
                    shuffle ? 'bg-accent/15 text-accent' : 'text-secondary hover:text-primary'
                  }`}
                >
                  <Shuffle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={playPrev}
                  aria-label="Previous"
                  className="h-11 w-11 rounded-xl bg-elevated border border-strong flex items-center justify-center text-primary hover:border-accent/60 cursor-pointer"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="h-14 w-14 rounded-full bg-accent hover:bg-accent-hover text-accent-contrast flex items-center justify-center cursor-pointer shadow-lg"
                >
                  {isBuffering ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-6 h-6 fill-current" />
                  ) : (
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void playNext()}
                  aria-label="Next"
                  className="h-11 w-11 rounded-xl bg-elevated border border-strong flex items-center justify-center text-primary hover:border-accent/60 cursor-pointer"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  aria-label="Repeat"
                  className={`h-10 w-10 rounded-xl flex items-center justify-center cursor-pointer ${
                    repeatMode !== 'off'
                      ? 'bg-accent/15 text-accent'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-4 h-4" />
                  ) : (
                    <Repeat className="w-4 h-4" />
                  )}
                </button>
              </div>

              <div className="w-full pt-2 border-t border-subtle flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleLike(currentTrack)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    isLiked(currentTrack.videoId)
                      ? 'bg-cta/15 border-cta text-[#FFD1D9]'
                      : 'bg-elevated border-strong text-secondary hover:text-primary'
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${isLiked(currentTrack.videoId) ? 'fill-current' : ''}`}
                  />
                  {isLiked(currentTrack.videoId) ? 'Liked' : 'Like'}
                </button>

                <button
                  type="button"
                  onClick={() => setAutoRadio(!autoRadio)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    autoRadio
                      ? 'bg-accent/15 border-accent text-accent'
                      : 'bg-elevated border-strong text-muted'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  Auto Radio: {autoRadio ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  onClick={() => setDownloadTarget(currentTrack)}
                  className="min-h-[36px] px-3.5 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download MP3 / Video
                </button>
              </div>
            </div>

            {/* Right: Up Next Queue */}
            <div
              className={`rounded-2xl bg-surface border border-subtle overflow-hidden flex flex-col max-h-[560px] ${
                mobileSheetTab === 'player' ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="p-3.5 border-b border-subtle flex items-center justify-between gap-2 bg-elevated/40">
                <div className="flex items-center gap-2">
                  <ListMusic className="w-4 h-4 text-accent" />
                  <h3 className="font-display text-sm font-bold text-primary">
                    Up Next ({queue.length})
                  </h3>
                </div>
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="text-xs font-semibold text-muted hover:text-primary cursor-pointer"
                  >
                    Clear queue
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                {queue.length === 0 ? (
                  <p className="text-xs text-muted p-6 text-center">
                    Queue is empty. Play or add songs from YT Music.
                  </p>
                ) : (
                  queue.map((qItem) => {
                    const active = qItem.videoId === currentTrack.videoId;
                    return (
                      <div
                        key={qItem.videoId}
                        className={`p-2 rounded-xl border flex items-center gap-2.5 transition-colors ${
                          active
                            ? 'bg-accent/12 border-accent'
                            : 'bg-canvas/60 border-subtle hover:border-strong'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => playTrack(qItem)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <img
                            src={qItem.thumbnail}
                            alt={qItem.title}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg object-cover bg-elevated shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-primary truncate">
                              {qItem.title}
                            </p>
                            <p className="text-[11px] text-secondary truncate">
                              {qItem.artistOrChannel}
                              {qItem.duration ? ` · ${qItem.duration}` : ''}
                            </p>
                          </div>
                        </button>
                        {!active && (
                          <button
                            type="button"
                            onClick={() => removeFromQueue(qItem.videoId)}
                            aria-label="Remove from queue"
                            className="h-7 w-7 rounded-lg text-muted hover:text-primary flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shared Download Modal accessible from anywhere */}
      <MediaDownloadModal
        item={downloadTarget}
        defaultFilter={downloadTarget?.source === 'music' ? 'audio' : 'all'}
        onClose={() => setDownloadTarget(null)}
      />
    </>
  );
}
