import { memo, useState } from 'react';
import { Check, Heart, ListEnd, ListPlus, Mic2, Play } from 'lucide-react';
import type { KaraokeTrack } from '../../types/karaoke';

interface KaraokeTrackCardProps {
  track: KaraokeTrack;
  isPlaying: boolean;
  isFavorite: boolean;
  isQueued: boolean;
  onPlayNow: (track: KaraokeTrack) => void;
  onPlayNext: (track: KaraokeTrack) => void;
  onAddToQueue: (track: KaraokeTrack) => void;
  onToggleFavorite: (track: KaraokeTrack) => void;
}

export const KaraokeTrackCard = memo(function KaraokeTrackCard({
  track,
  isPlaying,
  isFavorite,
  isQueued,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onToggleFavorite,
}: KaraokeTrackCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <article
      className={`group rounded-2xl bg-surface border transition-colors overflow-hidden flex flex-col ${
        isPlaying
          ? 'border-accent'
          : 'border-subtle hover:border-strong'
      }`}
    >
      {/* 16:9 Thumbnail */}
      <button
        type="button"
        onClick={() => onPlayNow(track)}
        className="relative w-full aspect-video bg-elevated overflow-hidden text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={`Play ${track.title}`}
      >
        {!imgFailed && track.thumbnail ? (
          <img
            src={track.thumbnail}
            alt={track.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-elevated via-surface to-canvas flex flex-col items-center justify-center gap-2 p-4">
            <Mic2 className="w-7 h-7 text-accent/80" />
            <span className="text-[11px] text-muted text-center line-clamp-2">{track.title}</span>
          </div>
        )}

        {/* Scrim & Play Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
              isPlaying
                ? 'bg-accent text-accent-contrast'
                : 'bg-black/70 text-white border border-white/20 opacity-90 group-hover:bg-accent group-hover:text-accent-contrast'
            }`}
          >
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </span>
        </div>

        {/* Bottom Duration / Playing Readout */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-medium">
          <span className="text-white/95 drop-shadow-sm">
            {isPlaying ? 'Now Playing' : ''}
          </span>
          {track.duration && (
            <span className="px-1.5 py-0.5 rounded bg-black/80 text-white font-mono text-[10px] tabular-nums">
              {track.duration}
            </span>
          )}
        </div>
      </button>

      {/* Info + Actions */}
      <div className="p-3.5 flex flex-col flex-1 justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onPlayNow(track)}
            className="text-left w-full cursor-pointer"
          >
            <h3 className="font-display text-sm font-semibold text-primary leading-snug line-clamp-2 group-hover:text-accent transition-colors">
              {track.title}
            </h3>
          </button>
          <p className="text-xs text-muted mt-1 truncate">
            {track.channelTitle}
            {track.duration ? ` · ${track.duration}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => onPlayNext(track)}
            title="Play immediately after current song"
            className="flex-1 min-h-[38px] px-2.5 rounded-lg bg-elevated border border-subtle hover:border-accent/60 text-[11px] font-medium text-secondary hover:text-primary inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ListEnd className="w-3.5 h-3.5 shrink-0" />
            <span>Play Next</span>
          </button>

          <button
            type="button"
            onClick={() => onAddToQueue(track)}
            title={isQueued ? 'Already in queue (click to add again)' : 'Add to queue'}
            className={`flex-1 min-h-[38px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              isQueued
                ? 'bg-accent/15 border-accent/40 text-accent'
                : 'bg-elevated border-subtle hover:border-accent/60 text-secondary hover:text-primary'
            }`}
          >
            {isQueued ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ListPlus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isQueued ? 'Queued' : 'Queue'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(track)}
            aria-label={isFavorite ? `Remove ${track.title} from favorites` : `Favorite ${track.title}`}
            className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border transition-colors shrink-0 cursor-pointer ${
              isFavorite
                ? 'bg-cta/15 border-cta/50 text-cta'
                : 'bg-elevated border-subtle hover:border-cta/50 text-secondary hover:text-cta'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>
    </article>
  );
});
