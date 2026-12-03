import { useCallback, useEffect, useState } from 'react';
import {
  Disc3,
  Download,
  Heart,
  History,
  ListMusic,
  ListPlus,
  Loader2,
  Lock,
  Music,
  Pause,
  Play,
  Radio,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useMusicPlayer } from '../context/MusicPlayerContext';
import { searchYouTubeMedia } from '../services/youtubeService';
import {
  MUSIC_GENRE_PRESETS,
  type MusicGenrePresetId,
  type YouTubeMediaItem,
} from '../types/youtube';

type MusicViewTab = 'discover' | 'liked' | 'queue' | 'history';

export function MusicPage() {
  const { user, authReady, openAuthModal } = useAuth();
  const { isPublicStreamingEnabled, categoryVisibilityLoaded } = useBranding();
  const {
    currentTrack,
    queue,
    likedTracks,
    history,
    isPlaying,
    isBuffering,
    playTrack,
    togglePlayPause,
    addToQueue,
    removeFromQueue,
    clearQueue,
    toggleLike,
    isLiked,
    setDownloadTarget,
    setExpandedOpen,
  } = useMusicPlayer();

  const accessChecking = !categoryVisibilityLoaded || (!isPublicStreamingEnabled && !authReady);
  const requiresLogin =
    categoryVisibilityLoaded && !isPublicStreamingEnabled && authReady && !user;

  const [activeTab, setActiveTab] = useState<MusicViewTab>('discover');
  const [selectedGenre, setSelectedGenre] = useState<MusicGenrePresetId>('trending');
  const [searchInput, setSearchInput] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [tracks, setTracks] = useState<YouTubeMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeText, setNoticeText] = useState('');

  const showNotice = useCallback((msg: string) => {
    setNoticeText(msg);
    window.setTimeout(() => {
      setNoticeText((prev) => (prev === msg ? '' : prev));
    }, 2400);
  }, []);

  const loadTracks = useCallback(async (queryText: string, signal?: AbortSignal) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await searchYouTubeMedia(queryText, 'music', signal);
      if (signal?.aborted) return;
      setTracks(res.items || []);
    } catch (err) {
      if (signal?.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : 'Unable to search YouTube Music right now.');
      setTracks([]);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (accessChecking || requiresLogin) return;
    const preset = MUSIC_GENRE_PRESETS.find((g) => g.id === selectedGenre) || MUSIC_GENRE_PRESETS[0];
    const q = committedQuery.trim() || preset.query;
    const controller = new AbortController();
    void loadTracks(q, controller.signal);
    return () => controller.abort();
  }, [accessChecking, requiresLogin, selectedGenre, committedQuery, loadTracks]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveTab('discover');
    setCommittedQuery(searchInput.trim());
  };

  const handleSelectGenre = (genreId: MusicGenrePresetId) => {
    setSelectedGenre(genreId);
    setCommittedQuery('');
    setSearchInput('');
    setActiveTab('discover');
  };

  const displayedList =
    activeTab === 'liked'
      ? likedTracks
      : activeTab === 'queue'
        ? queue
        : activeTab === 'history'
          ? history
          : tracks;

  return (
    <div className={`min-h-dvh flex flex-col bg-canvas text-primary ${currentTrack ? 'pb-28 md:pb-20' : ''}`}>
      <Header />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-6 space-y-5">
        {accessChecking ? (
          <div className="rounded-2xl bg-surface border border-subtle p-10 text-center text-sm text-secondary">
            Loading YT Music…
          </div>
        ) : requiresLogin ? (
          <div className="max-w-lg mx-auto rounded-2xl bg-surface border border-strong p-6 sm:p-10 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-elevated border border-strong flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-accent" />
            </div>
            <h1 className="font-display text-xl font-bold text-primary">Sign in to open YT Music</h1>
            <p className="text-xs sm:text-sm text-secondary">
              Public guest streaming is currently turned off by the app owner.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[42px] px-5 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast font-semibold text-sm cursor-pointer"
            >
              Sign in and continue
            </button>
          </div>
        ) : (
          <>
            {/* Hero Header + Search */}
            <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-accent">
                    <Disc3 className="w-4 h-4" />
                    <span>YT Music · Background Audio & Offline Saves</span>
                  </div>
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-primary">
                    Stream Music in Background
                  </h1>
                  <p className="text-xs sm:text-sm text-secondary">
                    Search any song or paste a YouTube Music link. Audio keeps playing while you
                    browse Anime, Movies, or other tabs — plus download MP3, M4A, or MP4 anytime.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {currentTrack && (
                    <button
                      type="button"
                      onClick={() => setExpandedOpen(true)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-accent/15 border border-accent text-accent text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      Now Playing
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search songs, artists, albums, or paste YouTube / YT Music link…"
                    aria-label="Search YouTube Music"
                    className="w-full h-11 pl-10 pr-9 rounded-xl bg-canvas border border-strong text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setCommittedQuery('');
                      }}
                      aria-label="Clear music search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-primary p-1 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-sm font-semibold cursor-pointer shrink-0 transition-colors"
                >
                  Search
                </button>
              </form>

              {/* Genre & Mood Discovery Strip */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
                {MUSIC_GENRE_PRESETS.map((genre) => {
                  const active = activeTab === 'discover' && !committedQuery && selectedGenre === genre.id;
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      onClick={() => handleSelectGenre(genre.id)}
                      className={`min-h-[34px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'bg-accent border-accent text-accent-contrast'
                          : 'bg-canvas border-subtle text-secondary hover:text-primary hover:border-accent/60'
                      }`}
                    >
                      {genre.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Sub-tabs & Status Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'discover', label: committedQuery ? `Results: "${committedQuery}"` : 'Discover', icon: Sparkles },
                    { id: 'liked', label: `Liked (${likedTracks.length})`, icon: Heart },
                    { id: 'queue', label: `Queue (${queue.length})`, icon: ListMusic },
                    { id: 'history', label: `History (${history.length})`, icon: History },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-accent border-accent text-accent-contrast'
                          : 'bg-surface border-subtle text-secondary hover:text-primary'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {noticeText && (
                  <span className="text-xs font-medium text-accent">{noticeText}</span>
                )}
                {activeTab === 'discover' && tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => playTrack(tracks[0], tracks)}
                    className="min-h-[36px] px-4 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play All
                  </button>
                )}
                {activeTab === 'liked' && likedTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => playTrack(likedTracks[0], likedTracks)}
                    className="min-h-[36px] px-4 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Liked
                  </button>
                )}
                {activeTab === 'queue' && queue.length > 1 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="min-h-[36px] px-3 rounded-xl bg-surface border border-subtle text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
                  >
                    Clear Queue
                  </button>
                )}
              </div>
            </div>

            {/* Track List */}
            {activeTab === 'discover' && loading ? (
              <div className="rounded-2xl bg-surface border border-subtle p-10 flex items-center justify-center gap-2 text-sm text-secondary">
                <Loader2 className="w-5 h-5 animate-spin text-accent" />
                Searching YouTube Music…
              </div>
            ) : activeTab === 'discover' && errorMsg ? (
              <div className="rounded-2xl bg-surface border border-cta/40 p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[#FFD1D9]">{errorMsg}</p>
              </div>
            ) : displayedList.length === 0 ? (
              <div className="rounded-2xl bg-surface border border-subtle p-10 text-center space-y-2">
                <Music className="w-8 h-8 text-muted mx-auto" />
                <p className="text-sm font-semibold text-primary">No songs here yet</p>
                <p className="text-xs text-secondary">
                  Search above or pick a music mood pill to start listening in the background.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-surface border border-subtle divide-y divide-subtle/60 overflow-hidden">
                {displayedList.map((track, idx) => {
                  const isCurrent = currentTrack?.videoId === track.videoId;
                  const liked = isLiked(track.videoId);
                  return (
                    <div
                      key={`${activeTab}:${track.videoId}:${idx}`}
                      className={`p-3 sm:p-3.5 flex items-center gap-3 sm:gap-4 transition-colors ${
                        isCurrent ? 'bg-accent/10' : 'hover:bg-elevated/40'
                      }`}
                    >
                      {/* Index / Play toggle */}
                      <button
                        type="button"
                        onClick={() => {
                          if (isCurrent) {
                            togglePlayPause();
                          } else {
                            playTrack(track, displayedList);
                          }
                        }}
                        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                        className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-elevated border border-subtle shrink-0 cursor-pointer group"
                      >
                        <img
                          src={track.thumbnail}
                          alt={track.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                            isCurrent
                              ? 'bg-black/50 opacity-100'
                              : 'bg-black/45 opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {isCurrent && isBuffering ? (
                            <Loader2 className="w-5 h-5 animate-spin text-accent" />
                          ) : isCurrent && isPlaying ? (
                            <Pause className="w-5 h-5 fill-current text-accent" />
                          ) : (
                            <Play className="w-5 h-5 fill-current text-white ml-0.5" />
                          )}
                        </span>
                      </button>

                      {/* Title & Artist */}
                      <button
                        type="button"
                        onClick={() => {
                          if (isCurrent) togglePlayPause();
                          else playTrack(track, displayedList);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
                      >
                        <p
                          className={`text-sm font-semibold truncate ${
                            isCurrent ? 'text-accent' : 'text-primary'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-secondary truncate">
                          {[track.artistOrChannel, track.album].filter(Boolean).join(' · ')}
                        </p>
                      </button>

                      {/* Duration */}
                      {track.duration && (
                        <span className="hidden sm:inline font-mono text-xs text-muted tabular-nums shrink-0">
                          {track.duration}
                        </span>
                      )}

                      {/* Actions */}
                      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleLike(track)}
                          title={liked ? 'Remove from Liked Songs' : 'Like Song'}
                          aria-label={liked ? 'Unlike' : 'Like'}
                          className={`h-9 w-9 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            liked
                              ? 'bg-cta/15 border-cta/50 text-cta'
                              : 'bg-canvas border-subtle text-secondary hover:text-primary'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                        </button>

                        {activeTab === 'queue' ? (
                          !isCurrent && (
                            <button
                              type="button"
                              onClick={() => removeFromQueue(track.videoId)}
                              title="Remove from queue"
                              aria-label="Remove from queue"
                              className="h-9 w-9 rounded-lg bg-canvas border border-subtle text-secondary hover:text-primary flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              addToQueue(track, false);
                              showNotice(`Added "${track.title}" to queue`);
                            }}
                            title="Add to Up Next queue"
                            aria-label="Add to queue"
                            className="h-9 w-9 rounded-lg bg-canvas border border-subtle text-secondary hover:text-primary flex items-center justify-center cursor-pointer"
                          >
                            <ListPlus className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setDownloadTarget(track)}
                          title="Download Audio (MP3/M4A) or Video"
                          aria-label={`Download ${track.title}`}
                          className="h-9 px-2.5 sm:px-3 rounded-lg bg-elevated border border-strong hover:border-accent/60 text-accent text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">Download</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <SupportFooter />
    </div>
  );
}
