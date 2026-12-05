import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Edit3, FolderPlus, ListPlus, Play, Trash2 } from 'lucide-react';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { Header } from '../components/Header';
import { MediaImage } from '../components/MediaImage';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  createPlaylist,
  deletePlaylistAndItems,
  fetchPlaylistItems,
  fetchUserPlaylists,
  removeTitleFromPlaylist,
  updatePlaylistDetails,
} from '../services/firestoreData';
import { CatalogItem, PlaylistItem, SavedTitleItem, WatchPlaylist } from '../types/anime';
import { buildWatchPath } from '../utils/watchSlug';

const ITEMS_PER_PAGE = 12;
const SAVED_WATCHLIST_ID = '__saved__';

function savedItemToCatalogItem(saved: SavedTitleItem): CatalogItem {
  return {
    titleId: saved.titleId,
    category: saved.category,
    externalId: saved.externalId,
    name: saved.name,
    poster: saved.poster,
    backdrop: saved.backdrop,
    year: saved.year,
    synopsis: saved.synopsis,
    genres: saved.genres,
    embedBase: saved.embedBase,
    releaseStatus: 'released',
  };
}

export function PlaylistsPage() {
  const { user, authReady, savedTitles, toggleSavedTitle, openAuthModal } = useAuth();
  const { isCategoryEnabled } = useBranding();
  const [playlists, setPlaylists] = useState<WatchPlaylist[]>([]);
  const [selectedId, setSelectedId] = useState<string>(SAVED_WATCHLIST_ID);
  const [items, setItems] = useState<PlaylistItem[]>([]);
  const [page, setPage] = useState(1);
  const [savedPage, setSavedPage] = useState(1);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);

  // Add saved item to custom list modal
  const [modalItem, setModalItem] = useState<CatalogItem | null>(null);

  // Create form
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit / Delete state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [showDeletePanel, setShowDeletePanel] = useState(false);
  const [removingSavedId, setRemovingSavedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isSavedView = selectedId === SAVED_WATCHLIST_ID;
  const selected = !isSavedView
    ? playlists.find((p) => p.playlistId === selectedId) || null
    : null;

  const loadPlaylists = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const list = await fetchUserPlaylists(user.uid);
      setPlaylists(list);
      setSelectedId((prev) => {
        if (prev === SAVED_WATCHLIST_ID) return SAVED_WATCHLIST_ID;
        if (list.some((p) => p.playlistId === prev)) return prev;
        return SAVED_WATCHLIST_ID;
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not load your custom lists.',
      });
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => {
    void loadPlaylists();
  }, [loadPlaylists]);

  useEffect(() => {
    if (!selectedId || selectedId === SAVED_WATCHLIST_ID) {
      setItems([]);
      setSavedPage(1);
      setEditing(false);
      setShowDeletePanel(false);
      setDeleteConfirmChecked(false);
      return;
    }
    setLoadingItems(true);
    setPage(1);
    setEditing(false);
    setShowDeletePanel(false);
    setDeleteConfirmChecked(false);
    fetchPlaylistItems(selectedId)
      .then(setItems)
      .catch((err) =>
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to load list titles.',
        })
      )
      .finally(() => setLoadingItems(false));
  }, [selectedId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newName.trim()) return;
    setCreating(true);
    setFeedback(null);
    try {
      const created = await createPlaylist(user.uid, newName, newDesc);
      setPlaylists((prev) => [created, ...prev]);
      setSelectedId(created.playlistId);
      setNewName('');
      setNewDesc('');
      setFeedback({ type: 'ok', text: `Created list "${created.name}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create list.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await updatePlaylistDetails(selected.playlistId, editName, editDesc);
      setPlaylists((prev) =>
        prev.map((p) =>
          p.playlistId === selected.playlistId
            ? { ...p, name: editName.trim().slice(0, 60), description: editDesc.trim().slice(0, 160) }
            : p
        )
      );
      setEditing(false);
      setFeedback({ type: 'ok', text: 'List updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update list.',
      });
    }
  };

  const handleRemoveItem = async (titleId: string) => {
    if (!selected) return;
    try {
      await removeTitleFromPlaylist(selected, titleId);
      setItems((prev) => prev.filter((i) => i.titleId !== titleId));
      setPlaylists((prev) =>
        prev.map((p) =>
          p.playlistId === selected.playlistId
            ? { ...p, itemCount: Math.max(0, p.itemCount - 1) }
            : p
        )
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove title.',
      });
    }
  };

  const handleRemoveSaved = async (saved: SavedTitleItem) => {
    setRemovingSavedId(saved.titleId);
    setFeedback(null);
    try {
      await toggleSavedTitle(savedItemToCatalogItem(saved));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove saved title.',
      });
    } finally {
      setRemovingSavedId(null);
    }
  };

  const handleDeletePlaylist = async () => {
    if (!selected || !deleteConfirmChecked) return;
    try {
      await deletePlaylistAndItems(selected.playlistId);
      const remaining = playlists.filter((p) => p.playlistId !== selected.playlistId);
      setPlaylists(remaining);
      setSelectedId(remaining[0]?.playlistId || SAVED_WATCHLIST_ID);
      setShowDeletePanel(false);
      setDeleteConfirmChecked(false);
      setFeedback({ type: 'ok', text: 'Custom list deleted.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete list.',
      });
    }
  };

  const enabledItems = items.filter((item) => isCategoryEnabled(item.category));
  const enabledSaved = savedTitles.filter((saved) => isCategoryEnabled(saved.category));
  const visibleItems = enabledItems.slice(0, page * ITEMS_PER_PAGE);
  const visibleSaved = enabledSaved.slice(0, savedPage * ITEMS_PER_PAGE);

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-2.5 sm:px-4 md:px-6 py-2.5 sm:py-8 space-y-3 sm:space-y-6">
        <div>
          <p className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
            Saved Watchlist &amp; Custom Lists
          </p>
          <h1 className="font-display text-base sm:text-2xl md:text-3xl font-bold text-primary">
            My List
          </h1>
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
            Loading My List…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-center space-y-3 sm:space-y-4">
            <p className="text-xs sm:text-sm text-secondary">
              Sign in to bookmark movies, TV series, and anime into your watchlist and create up to
              20 custom lists.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast font-semibold text-xs sm:text-sm cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <>
            {feedback && (
              <div
                className={`rounded-xl border px-3.5 sm:px-4 py-2.5 sm:py-3 text-xs ${
                  feedback.type === 'ok'
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-6 items-start min-w-0">
              {/* Left Sidebar: Saved Watchlist + Custom Lists + Create Form */}
              <aside className="lg:col-span-4 w-full min-w-0 space-y-3 sm:space-y-5">
                <div className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-4 space-y-1 sm:space-y-2">
                  <h2 className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted px-1">
                    Collections
                  </h2>

                  <button
                    type="button"
                    onClick={() => setSelectedId(SAVED_WATCHLIST_ID)}
                    className={`w-full min-h-[36px] sm:min-h-[54px] px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 sm:gap-3 ${
                      isSavedView
                        ? 'bg-elevated border-accent text-primary'
                        : 'bg-transparent border-transparent hover:bg-elevated/60 text-secondary'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] sm:text-sm font-semibold truncate flex items-center gap-1.5">
                        <Bookmark className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent shrink-0" />
                        <span>Saved Watchlist</span>
                      </p>
                      <p className="text-[10px] sm:text-xs text-muted tabular-nums">
                        {savedTitles.length} {savedTitles.length === 1 ? 'title' : 'titles'}
                      </p>
                    </div>
                  </button>

                  <div className="border-t border-subtle pt-1.5 sm:pt-2 mt-1 sm:mt-1.5 space-y-1 sm:space-y-1.5">
                    <h3 className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-wider text-muted px-1">
                      Custom lists ({playlists.length}/20)
                    </h3>
                    {loadingList ? (
                      <p className="text-[11px] sm:text-xs text-muted p-2">Loading…</p>
                    ) : playlists.length === 0 ? (
                      <p className="text-[11px] sm:text-xs text-muted p-2">No custom lists created yet.</p>
                    ) : (
                      playlists.map((pl) => {
                        const active = pl.playlistId === selectedId;
                        return (
                          <button
                            key={pl.playlistId}
                            type="button"
                            onClick={() => setSelectedId(pl.playlistId)}
                            className={`w-full min-h-[34px] sm:min-h-[50px] px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl border text-left transition-colors cursor-pointer ${
                              active
                                ? 'bg-elevated border-accent text-primary'
                                : 'bg-transparent border-transparent hover:bg-elevated/60 text-secondary'
                            }`}
                          >
                            <p className="text-[11px] sm:text-sm font-semibold truncate">{pl.name}</p>
                            <p className="text-[10px] sm:text-xs text-muted tabular-nums">
                              {pl.itemCount} / 100 titles
                            </p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <form
                  onSubmit={handleCreate}
                  className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-5 space-y-2 sm:space-y-3"
                >
                  <h2 className="font-display text-xs sm:text-base font-bold text-primary flex items-center gap-1.5 sm:gap-2">
                    <FolderPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent" />
                    New custom list ({playlists.length}/20)
                  </h2>
                  <input
                    type="text"
                    maxLength={60}
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="List name (max 60 chars)"
                    className="w-full min-h-[30px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-md sm:rounded-xl bg-canvas border border-strong text-[11px] sm:text-sm text-primary placeholder:text-muted"
                  />
                  <input
                    type="text"
                    maxLength={160}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="w-full min-h-[30px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-md sm:rounded-xl bg-canvas border border-strong text-[11px] sm:text-sm text-primary placeholder:text-muted"
                  />
                  <button
                    type="submit"
                    disabled={creating || !newName.trim() || playlists.length >= 20}
                    className="w-full min-h-[30px] sm:min-h-[44px] rounded-md sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-[11px] sm:text-sm font-semibold cursor-pointer"
                  >
                    {creating ? 'Creating…' : 'Create list'}
                  </button>
                </form>
              </aside>

              {/* Right Content: Saved Watchlist OR Selected Custom List */}
              <section className="lg:col-span-8 min-w-0 rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-6 space-y-3 sm:space-y-5">
                {isSavedView ? (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 border-b border-subtle pb-2.5 sm:pb-4">
                      <div className="space-y-0.5 sm:space-y-1">
                        <h2 className="font-display text-sm sm:text-2xl font-bold text-primary">
                          Saved Watchlist
                        </h2>
                        <p className="text-[11px] sm:text-sm text-secondary">
                          Titles bookmarked with + My List across Movies, TV Series, and Anime.
                        </p>
                      </div>
                      <span className="font-mono text-[10.5px] sm:text-xs text-muted tabular-nums shrink-0">
                        {enabledSaved.length} saved
                      </span>
                    </div>

                    {enabledSaved.length === 0 ? (
                      <div className="py-6 sm:py-8 text-center space-y-3">
                        <p className="text-xs sm:text-sm text-muted">
                          Your Saved Watchlist is empty. Save movies, TV series, or anime from any
                          title page.
                        </p>
                        <Link
                          to="/"
                          className="inline-flex items-center justify-center min-h-[34px] sm:min-h-[40px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-[11px] sm:text-xs font-semibold"
                        >
                          Browse catalog
                        </Link>
                      </div>
                    ) : (
                      <div className="space-y-2.5 sm:space-y-3">
                        {visibleSaved.map((saved) => (
                          <div
                            key={saved.titleId}
                            className="rounded-xl bg-elevated/60 border border-subtle p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                          >
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                              <MediaImage
                                src={saved.poster}
                                alt={saved.name}
                                fallbackText={saved.name}
                                className="w-10 h-14 sm:w-12 sm:h-16 rounded-lg object-cover shrink-0 bg-elevated"
                              />
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-semibold text-primary truncate">
                                  {saved.name}
                                </p>
                                <p className="text-[11px] sm:text-xs text-muted truncate tabular-nums">
                                  {[saved.category, saved.year, saved.genres]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1 sm:gap-2 shrink-0">
                              <Link
                                to={buildWatchPath(saved)}
                                state={{ item: savedItemToCatalogItem(saved), titleIdHint: saved.titleId }}
                                className="inline-flex items-center gap-1 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3 rounded-md sm:rounded-lg bg-cta text-cta-contrast text-[10px] sm:text-xs font-semibold whitespace-nowrap"
                              >
                                <Play className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 fill-current" />
                                Watch
                              </Link>
                              <button
                                type="button"
                                onClick={() => setModalItem(savedItemToCatalogItem(saved))}
                                className="inline-flex items-center gap-1 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3 rounded-md sm:rounded-lg bg-surface border border-strong text-[10px] sm:text-xs font-medium text-primary hover:border-accent/60 cursor-pointer whitespace-nowrap"
                              >
                                <ListPlus className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-accent" />
                                Add to list
                              </button>
                              <button
                                type="button"
                                disabled={removingSavedId === saved.titleId}
                                onClick={() => void handleRemoveSaved(saved)}
                                className="min-h-[24px] sm:min-h-[38px] px-2 sm:px-3 rounded-md sm:rounded-lg bg-surface border border-strong text-[10px] sm:text-xs font-medium text-[#FFD1D9] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {removingSavedId === saved.titleId ? 'Removing…' : 'Remove'}
                              </button>
                            </div>
                          </div>
                        ))}

                        {visibleSaved.length < enabledSaved.length && (
                          <button
                            type="button"
                            onClick={() => setSavedPage((p) => p + 1)}
                            className="w-full min-h-[34px] sm:min-h-[42px] rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer"
                          >
                            Load more titles
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : !selected ? (
                  <p className="text-xs sm:text-sm text-muted">
                    Select Saved Watchlist or a custom list on the left.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4 border-b border-subtle pb-2.5 sm:pb-4">
                      <div className="space-y-0.5 sm:space-y-1">
                        <h2 className="font-display text-sm sm:text-2xl font-bold text-primary">
                          {selected.name}
                        </h2>
                        <p className="text-[11px] sm:text-sm text-secondary">
                          {selected.description || 'No description'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 sm:gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing((v) => !v);
                            setEditName(selected.name);
                            setEditDesc(selected.description);
                          }}
                          className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[26px] sm:min-h-[40px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-elevated border border-strong text-[10px] sm:text-xs font-semibold text-primary cursor-pointer"
                        >
                          <Edit3 className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-accent" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDeletePanel((v) => !v)}
                          className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[26px] sm:min-h-[40px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-elevated border border-strong text-[10px] sm:text-xs font-semibold text-[#FFD1D9] cursor-pointer"
                        >
                          <Trash2 className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>

                    {editing && (
                      <form
                        onSubmit={handleSaveEdit}
                        className="rounded-xl bg-elevated border border-strong p-3.5 sm:p-4 space-y-2.5 sm:space-y-3"
                      >
                        <input
                          type="text"
                          maxLength={60}
                          required
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full min-h-[38px] sm:min-h-[42px] px-3 rounded-lg sm:rounded-xl bg-canvas border border-strong text-xs sm:text-sm text-primary"
                        />
                        <input
                          type="text"
                          maxLength={160}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="List description"
                          className="w-full min-h-[38px] sm:min-h-[42px] px-3 rounded-lg sm:rounded-xl bg-canvas border border-strong text-xs sm:text-sm text-primary"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditing(false)}
                            className="min-h-[32px] sm:min-h-[38px] px-3 rounded-lg bg-surface text-[11px] sm:text-xs text-secondary cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="min-h-[32px] sm:min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-accent text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </form>
                    )}

                    {showDeletePanel && (
                      <div className="rounded-xl bg-[#28151F] border border-cta/50 p-3.5 sm:p-4 space-y-2.5 sm:space-y-3">
                        <p className="text-xs text-[#FFD1D9]">
                          Permanently delete <strong>{selected.name}</strong> and all saved entries
                          inside it?
                        </p>
                        <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deleteConfirmChecked}
                            onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                            className="w-4 h-4 accent-cta"
                          />
                          Yes, permanently delete this list
                        </label>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setShowDeletePanel(false)}
                            className="min-h-[32px] sm:min-h-[38px] px-3 rounded-lg bg-elevated text-[11px] sm:text-xs text-secondary cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!deleteConfirmChecked}
                            onClick={() => void handleDeletePlaylist()}
                            className="min-h-[32px] sm:min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-cta disabled:opacity-40 text-cta-contrast text-[11px] sm:text-xs font-semibold cursor-pointer"
                          >
                            Confirm delete
                          </button>
                        </div>
                      </div>
                    )}

                    {loadingItems ? (
                      <p className="text-xs sm:text-sm text-muted">Loading list titles…</p>
                    ) : enabledItems.length === 0 ? (
                      <p className="text-xs sm:text-sm text-muted">
                        This list has no titles yet. Open any movie, TV series, or anime page and
                        save it here.
                      </p>
                    ) : (
                      <div className="space-y-2.5 sm:space-y-3">
                        {visibleItems.map((item) => (
                          <div
                            key={item.titleId}
                            className="rounded-xl bg-elevated/60 border border-subtle p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                          >
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                              <MediaImage
                                src={item.poster}
                                alt={item.name}
                                fallbackText={item.name}
                                className="w-10 h-14 sm:w-12 sm:h-16 rounded-lg object-cover shrink-0 bg-elevated"
                              />
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-semibold text-primary truncate">
                                  {item.name}
                                </p>
                                <p className="text-[11px] sm:text-xs text-muted truncate tabular-nums">
                                  {[item.category, item.year, item.genres]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                              <Link
                                to={buildWatchPath(item)}
                                state={{ titleIdHint: item.titleId }}
                                className="inline-flex items-center gap-1 min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-cta text-cta-contrast text-[11px] sm:text-xs font-semibold whitespace-nowrap"
                              >
                                <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
                                Watch
                              </Link>
                              <button
                                type="button"
                                onClick={() => void handleRemoveItem(item.titleId)}
                                className="min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-surface border border-strong text-[11px] sm:text-xs font-medium text-[#FFD1D9] cursor-pointer whitespace-nowrap"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}

                        {visibleItems.length < enabledItems.length && (
                          <button
                            type="button"
                            onClick={() => setPage((p) => p + 1)}
                            className="w-full min-h-[34px] sm:min-h-[42px] rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer"
                          >
                            Load more titles
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </main>

      <AddToPlaylistModal
        item={modalItem}
        open={Boolean(modalItem)}
        onClose={() => {
          setModalItem(null);
          void loadPlaylists();
        }}
      />

      <SupportFooter />
    </div>
  );
}
