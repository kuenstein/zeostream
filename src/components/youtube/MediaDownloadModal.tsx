import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Music,
  X,
} from 'lucide-react';
import {
  downloadYouTubeMedia,
  fetchDownloadFormats,
  MediaDownloadError,
} from '../../services/youtubeService';
import type {
  YouTubeFormatOption,
  YouTubeFormatsResponse,
  YouTubeMediaItem,
} from '../../types/youtube';

interface MediaDownloadModalProps {
  item: YouTubeMediaItem | null;
  defaultFilter?: 'all' | 'audio' | 'video';
  onClose: () => void;
}

export function MediaDownloadModal({
  item,
  defaultFilter = 'all',
  onClose,
}: MediaDownloadModalProps) {
  const [formatsInfo, setFormatsInfo] = useState<YouTubeFormatsResponse | null>(null);
  const [loadingFormats, setLoadingFormats] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [botCheckBlocked, setBotCheckBlocked] = useState(false);
  const [kindTab, setKindTab] = useState<'all' | 'audio' | 'video'>(defaultFilter);

  useEffect(() => {
    setKindTab(defaultFilter);
  }, [defaultFilter, item?.videoId]);

  useEffect(() => {
    if (!item) {
      setFormatsInfo(null);
      setErrorMsg('');
      setBotCheckBlocked(false);
      setDoneId(null);
      setDownloadingId(null);
      return;
    }

    const controller = new AbortController();
    setLoadingFormats(true);
    setErrorMsg('');
    setBotCheckBlocked(false);
    setDoneId(null);

    fetchDownloadFormats(item.videoId, controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setFormatsInfo(info);
        if (info.botCheckRequired) {
          setBotCheckBlocked(true);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to inspect downloadable formats.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingFormats(false);
      });

    return () => controller.abort();
  }, [item]);

  if (!item) return null;

  const formats: YouTubeFormatOption[] = (formatsInfo?.formats || [
    { id: 'audio-mp3', kind: 'audio', ext: 'mp3', label: 'Audio · MP3 (192 kbps)', quality: '192' },
    { id: 'audio-m4a', kind: 'audio', ext: 'm4a', label: 'Audio · M4A (AAC)', quality: 'best' },
    { id: 'video-720', kind: 'video', ext: 'mp4', label: 'Video · MP4 720p HD', quality: '720' },
    { id: 'video-360', kind: 'video', ext: 'mp4', label: 'Video · MP4 360p (Fast)', quality: '360' },
  ]).filter((opt) => (kindTab === 'all' ? true : opt.kind === kindTab));

  const handleDownload = async (option: YouTubeFormatOption) => {
    if (downloadingId) return;
    setDownloadingId(option.id);
    setErrorMsg('');
    setDoneId(null);
    try {
      await downloadYouTubeMedia(item, option);
      setDoneId(option.id);
    } catch (err) {
      if (err instanceof MediaDownloadError && err.code === 'BOT_CHECK_REQUIRED') {
        setBotCheckBlocked(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Download could not be completed.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Download media"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-surface border border-strong shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-subtle flex items-center justify-between gap-3 bg-elevated/40">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-accent shrink-0" />
            <h2 className="font-display text-sm font-bold text-primary truncate">
              Download Audio or Video
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download modal"
            className="h-8 w-8 rounded-lg bg-canvas border border-subtle text-secondary hover:text-primary flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Media preview header */}
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-canvas border border-subtle">
            <img
              src={item.thumbnail}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="w-16 h-12 rounded-lg object-cover bg-elevated shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-primary line-clamp-1">{item.title}</p>
              <p className="text-[11px] text-secondary truncate">{item.artistOrChannel}</p>
              {item.duration && (
                <p className="text-[10.5px] font-mono text-muted tabular-nums">{item.duration}</p>
              )}
            </div>
          </div>

          {/* Filter pills */}
          <div className="grid grid-cols-3 gap-1.5">
            {(['all', 'audio', 'video'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setKindTab(tab)}
                className={`min-h-[32px] rounded-lg border text-xs font-semibold capitalize cursor-pointer transition-colors ${
                  kindTab === tab
                    ? 'bg-accent border-accent text-accent-contrast'
                    : 'bg-canvas border-subtle text-secondary hover:text-primary'
                }`}
              >
                {tab === 'all' ? 'All Formats' : tab === 'audio' ? 'Audio Only' : 'Video MP4'}
              </button>
            ))}
          </div>

          {botCheckBlocked && (
            <div className="rounded-xl bg-cta/10 border border-cta/35 p-3 text-xs text-[#FFD1D9] space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-cta shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  YouTube is requesting bot verification on this cloud server IP for direct file
                  extraction on this video. Setting <code className="font-mono text-accent">COBALT_API_URL</code> or{' '}
                  <code className="font-mono text-accent">YOUTUBE_COOKIES</code> on the server unlocks all downloads.
                </p>
              </div>
            </div>
          )}

          {errorMsg && !botCheckBlocked && (
            <div className="rounded-xl bg-cta/10 border border-cta/35 p-3 text-xs text-[#FFD1D9]">
              {errorMsg}
            </div>
          )}

          {loadingFormats ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-secondary">
              <Loader2 className="w-4 h-4 animate-spin text-accent" />
              Checking available download streams…
            </div>
          ) : (
            <div className="space-y-2">
              {formats.map((opt) => {
                const isBusy = downloadingId === opt.id;
                const isDone = doneId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(downloadingId)}
                    onClick={() => void handleDownload(opt)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-elevated hover:bg-elevated/80 border border-strong hover:border-accent/60 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {opt.kind === 'audio' ? (
                        <Music className="w-4 h-4 text-accent shrink-0" />
                      ) : (
                        <Film className="w-4 h-4 text-accent shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-primary truncate">{opt.label}</p>
                        <p className="text-[10.5px] font-mono text-muted uppercase">
                          .{opt.ext} · {opt.kind}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                      {isBusy ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Preparing…
                        </>
                      ) : isDone ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400">Saved</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          Save
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="pt-2 border-t border-subtle flex items-center justify-between gap-2 text-[11px] text-muted">
            <span>Plays audio in MP3/M4A or HD MP4</span>
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
            >
              Open on YouTube
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
