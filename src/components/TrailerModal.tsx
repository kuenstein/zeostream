import { useEffect, useState } from 'react';
import { ExternalLink, Play, RefreshCw, X } from 'lucide-react';
import { CatalogItem } from '../types/anime';
import { lookupTrailerYoutubeId } from '../services/catalog';

interface TrailerModalProps {
  item: CatalogItem | null;
  open: boolean;
  onClose: () => void;
  onStartWatching?: () => void;
}

export function TrailerModal({ item, open, onClose, onStartWatching }: TrailerModalProps) {
  const [busy, setBusy] = useState(false);
  const [youtubeId, setYoutubeId] = useState('');
  const [message, setMessage] = useState('Looking for a trailer…');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !item) return;
    const controller = new AbortController();
    setBusy(true);
    setYoutubeId('');
    setMessage('Looking for a trailer…');

    lookupTrailerYoutubeId(item, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setYoutubeId(res.youtubeId);
        setMessage(res.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });

    return () => controller.abort();
  }, [open, item, attempt]);

  if (!open || !item) return null;

  const externalUrl = youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trailer-modal-title"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-surface border border-strong overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between gap-2.5 px-4 sm:px-5 py-3 sm:py-4 border-b border-subtle">
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              Official Trailer Preview
            </p>
            <h2
              id="trailer-modal-title"
              className="font-display text-base sm:text-lg font-bold text-primary truncate"
            >
              {item.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trailer"
            className="h-8 w-8 sm:h-10 sm:w-10 flex items-center justify-center rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto">
          <div className="relative aspect-video w-full rounded-xl bg-canvas border border-subtle overflow-hidden flex items-center justify-center">
            {youtubeId ? (
              <iframe
                title={`${item.name} trailer`}
                src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <div className="px-4 sm:px-6 text-center max-w-md space-y-2.5 sm:space-y-3">
                <p className="text-xs sm:text-sm text-secondary">
                  {busy ? 'Checking AniList and catalog trailer records…' : message}
                </p>
                {!busy && (
                  <button
                    type="button"
                    onClick={() => setAttempt((a) => a + 1)}
                    className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-xs sm:text-sm font-medium text-primary hover:border-accent/60 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    Retry trailer lookup
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <p className="text-[11px] sm:text-xs text-secondary">{message}</p>
            <div className="flex flex-wrap items-center gap-2">
              {externalUrl && (
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary hover:border-accent/60 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Open externally
                </a>
              )}
              {onStartWatching && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartWatching();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[42px] px-3.5 sm:px-5 rounded-lg sm:rounded-xl bg-cta hover:bg-cta-hover text-[11px] sm:text-xs font-semibold text-cta-contrast transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                  Start watching
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
