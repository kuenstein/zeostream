import { useEffect, useState } from 'react';
import { Bookmark, Check, FolderPlus, ListPlus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  addTitleToPlaylist,
  createPlaylist,
  fetchUserPlaylists,
} from '../services/firestoreData';
import { CatalogItem, WatchPlaylist } from '../types/anime';

interface AddToPlaylistModalProps {
  item: CatalogItem | null;
  open: boolean;
  onClose: () => void;
}

export function AddToPlaylistModal({ item, open, onClose }: AddToPlaylistModalProps) {
  const { user, isSaved, toggleSavedTitle, openAuthModal } = useAuth();
  const [playlists, setPlaylists] = useState<WatchPlaylist[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingWatchlist, setSavingWatchlist] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    setLoading(true);
    setFeedback(null);
    fetchUserPlaylists(user.uid)
      .then(setPlaylists)
      .catch((err) =>
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to load custom lists.',
        })
      )
      .finally(() => setLoading(false));
  }, [open, user]);

  if (!open || !item) return null;

  if (!user) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
        <div className="w-full max-w-md rounded-2xl bg-surface border border-strong p-4 sm:p-6 space-y-3.5 sm:space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-primary">Save to My List</h2>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 sm:h-10 sm:w-10 flex items-center justify-center rounded-lg sm:rounded-xl bg-elevated text-secondary cursor-pointer"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-secondary">
            Sign in to save titles to your watchlist and organize custom lists.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              openAuthModal();
            }}
            className="w-full min-h-[36px] sm:min-h-[44px] rounded-lg sm:rounded-xl bg-accent text-accent-contrast font-semibold text-xs sm:text-sm cursor-pointer"
          >
            Sign in to continue
          </button>
        </div>
      </div>
    );
  }

  const savedInWatchlist = isSaved(item.titleId);

  const handleToggleWatchlist = async () => {
    setSavingWatchlist(true);
    setFeedback(null);
    try {
      const nowSaved = await toggleSavedTitle(item);
      setFeedback({
        type: 'ok',
        text: nowSaved
          ? `Added "${item.name}" to Saved Watchlist.`
          : `Removed "${item.name}" from Saved Watchlist.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update Saved Watchlist.',
      });
    } finally {
      setSavingWatchlist(false);
    }
  };

  const handleAdd = async (playlist: WatchPlaylist) => {
    setBusyId(playlist.playlistId);
    setFeedback(null);
    try {
      await addTitleToPlaylist(user.uid, playlist, item);
      setPlaylists((prev) =>
        prev.map((p) =>
          p.playlistId === playlist.playlistId ? { ...p, itemCount: p.itemCount + 1 } : p
        )
      );
      setFeedback({ type: 'ok', text: `Added "${item.name}" to ${playlist.name}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not add title to list.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setFeedback(null);
    try {
      const created = await createPlaylist(user.uid, newName, newDesc);
      await addTitleToPlaylist(user.uid, created, item);
      setPlaylists((prev) => [{ ...created, itemCount: 1 }, ...prev]);
      setNewName('');
      setNewDesc('');
      setFeedback({ type: 'ok', text: `Created "${created.name}" and added "${item.name}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create list.',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-surface border border-strong overflow-hidden">
        <div className="flex items-center justify-between gap-2.5 px-4 sm:px-5 py-3 sm:py-4 border-b border-subtle">
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              My List
            </p>
            <h2 id="playlist-modal-title" className="font-display text-base sm:text-lg font-bold text-primary truncate">
              Save &ldquo;{item.name}&rdquo;
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close My List modal"
            className="h-8 w-8 sm:h-10 sm:w-10 flex items-center justify-center rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-5 space-y-4 sm:space-y-5 max-h-[78dvh] overflow-y-auto">
          {feedback && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs ${
                feedback.type === 'ok'
                  ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                  : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Default Saved Watchlist quick toggle */}
          <div className="space-y-1.5 sm:space-y-2">
            <h3 className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-secondary">
              Default Watchlist
            </h3>
            <button
              type="button"
              disabled={savingWatchlist}
              onClick={() => void handleToggleWatchlist()}
              className={`w-full min-h-[38px] sm:min-h-[46px] flex items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2 rounded-lg sm:rounded-xl border text-left transition-colors cursor-pointer ${
                savedInWatchlist
                  ? 'bg-elevated border-accent text-primary'
                  : 'bg-elevated border-strong hover:border-accent/60 text-primary'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Bookmark className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent shrink-0" />
                <span className="text-xs sm:text-sm font-semibold truncate">Saved Watchlist</span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-accent shrink-0">
                {savingWatchlist ? (
                  'Updating…'
                ) : savedInWatchlist ? (
                  <>
                    <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    Saved
                  </>
                ) : (
                  <>
                    <ListPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    Save
                  </>
                )}
              </span>
            </button>
          </div>

          <div className="space-y-1.5 sm:space-y-2">
            <h3 className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-secondary">
              Custom lists ({playlists.length}/20)
            </h3>
            {loading ? (
              <p className="text-xs sm:text-sm text-muted py-2.5">Loading your custom lists…</p>
            ) : playlists.length === 0 ? (
              <p className="text-xs sm:text-sm text-muted py-1.5">
                No custom lists yet. Create one below to organize this title.
              </p>
            ) : (
              <div className="space-y-1.5 sm:space-y-2">
                {playlists.map((pl) => (
                  <button
                    key={pl.playlistId}
                    type="button"
                    disabled={busyId === pl.playlistId}
                    onClick={() => handleAdd(pl)}
                    className="w-full min-h-[38px] sm:min-h-[46px] flex items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-primary truncate">{pl.name}</p>
                      <p className="text-[11px] sm:text-xs text-muted tabular-nums">
                        {pl.itemCount} / 100 titles
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-accent shrink-0">
                      {busyId === pl.playlistId ? (
                        'Adding…'
                      ) : (
                        <>
                          <ListPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          Add
                        </>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleCreateAndAdd} className="pt-3.5 sm:pt-4 border-t border-subtle space-y-2.5 sm:space-y-3">
            <h3 className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-secondary flex items-center gap-1.5">
              <FolderPlus className="w-3.5 h-3.5 text-accent" />
              Create new custom list
            </h3>
            <input
              type="text"
              maxLength={60}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="List name (e.g., Weekend Binge)"
              className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
            />
            <input
              type="text"
              maxLength={160}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional description (max 160 characters)"
              className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim() || playlists.length >= 20}
              className="w-full min-h-[36px] sm:min-h-[44px] flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              {creating ? 'Creating…' : 'Create & add title'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
