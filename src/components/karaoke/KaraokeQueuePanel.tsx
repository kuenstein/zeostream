import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ListMusic,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { KaraokeTrack } from '../../types/karaoke';

interface KaraokeQueuePanelProps {
  currentTrack: KaraokeTrack | null;
  queue: KaraokeTrack[];
  onPlayFromQueue: (index: number) => void;
  onRemoveFromQueue: (index: number) => void;
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  onClearQueue: () => void;
}

export function KaraokeQueuePanel({
  currentTrack,
  queue,
  onPlayFromQueue,
  onRemoveFromQueue,
  onMoveQueueItem,
  onClearQueue,
}: KaraokeQueuePanelProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);

  return (
    <aside className="rounded-2xl bg-surface border border-subtle overflow-hidden flex flex-col lg:h-full">
      {/* Header (acts as collapsible toggle on mobile, static header on desktop) */}
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-subtle">
        <button
          type="button"
          onClick={() => setMobileExpanded((v) => !v)}
          aria-expanded={mobileExpanded}
          className="flex items-center gap-2.5 text-left min-w-0 flex-1 lg:pointer-events-none cursor-pointer lg:cursor-default"
        >
          <ListMusic className="w-4 h-4 text-accent shrink-0" />
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-primary truncate">
              Song Queue
            </h3>
            <p className="text-[11px] text-muted tabular-nums">
              {queue.length === 0
                ? 'No songs queued'
                : `${queue.length} ${queue.length === 1 ? 'song' : 'songs'} up next`}
            </p>
          </div>
          <span className="ml-auto lg:hidden text-secondary">
            {mobileExpanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {queue.length > 0 && (
          <button
            type="button"
            onClick={onClearQueue}
            className="min-h-[36px] px-2.5 rounded-lg bg-elevated border border-subtle text-[11px] font-medium text-secondary hover:text-cta hover:border-cta/50 inline-flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Body: collapsible on mobile, always visible on lg+ */}
      <div className={`${mobileExpanded ? 'block' : 'hidden'} lg:flex lg:flex-col lg:flex-1 lg:min-h-0`}>
        {/* Now Playing Summary */}
        {currentTrack && (
          <div className="px-4 py-3 bg-elevated/60 border-b border-subtle">
            <p className="text-[11px] font-semibold text-accent mb-1.5">Now Playing</p>
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={currentTrack.thumbnail}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="w-14 h-9 rounded-md object-cover bg-canvas shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-primary truncate">{currentTrack.title}</p>
                <p className="text-[11px] text-muted truncate">{currentTrack.channelTitle}</p>
              </div>
            </div>
          </div>
        )}

        {/* Up Next List */}
        <div className="p-3 space-y-2 max-h-[380px] lg:max-h-[460px] overflow-y-auto">
          {queue.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1.5">
              <p className="text-sm font-medium text-primary">Your karaoke queue is empty</p>
              <p className="text-xs text-muted leading-relaxed">
                Tap &ldquo;Queue&rdquo; or &ldquo;Play Next&rdquo; on any song card to build your
                sing-along lineup. Songs advance automatically when a track finishes.
              </p>
            </div>
          ) : (
            queue.map((item, idx) => (
              <div
                key={`${item.videoId}-${idx}`}
                className="group flex items-center gap-2.5 p-2 rounded-xl bg-canvas/70 border border-subtle hover:border-strong transition-colors"
              >
                <span className="w-5 text-center font-mono text-[11px] text-muted tabular-nums shrink-0">
                  {idx + 1}
                </span>

                <button
                  type="button"
                  onClick={() => onPlayFromQueue(idx)}
                  className="relative w-14 h-9 rounded-md overflow-hidden bg-elevated shrink-0 cursor-pointer"
                  aria-label={`Play ${item.title} now`}
                >
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Play className="w-3.5 h-3.5 text-white fill-white" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onPlayFromQueue(idx)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <p className="text-xs font-semibold text-primary truncate group-hover:text-accent transition-colors">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-muted truncate">
                    {item.channelTitle}
                    {item.duration ? ` · ${item.duration}` : ''}
                  </p>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onMoveQueueItem(idx, idx - 1)}
                    disabled={idx === 0}
                    aria-label={`Move ${item.title} up`}
                    className="min-h-[34px] min-w-[30px] flex items-center justify-center rounded-lg text-muted hover:text-primary hover:bg-elevated disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveQueueItem(idx, idx + 1)}
                    disabled={idx === queue.length - 1}
                    aria-label={`Move ${item.title} down`}
                    className="min-h-[34px] min-w-[30px] flex items-center justify-center rounded-lg text-muted hover:text-primary hover:bg-elevated disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveFromQueue(idx)}
                    aria-label={`Remove ${item.title} from queue`}
                    className="min-h-[34px] min-w-[30px] flex items-center justify-center rounded-lg text-muted hover:text-cta hover:bg-elevated cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
