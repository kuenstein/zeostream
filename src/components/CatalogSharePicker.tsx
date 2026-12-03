import { useEffect, useState } from 'react';
import { Film, Search, X } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';
import { cacheTitleLocally, searchAllCatalog } from '../services/catalog';
import { CatalogCategory, CatalogItem } from '../types/anime';

export function CatalogSharePicker({
  selected,
  onSelect,
  onClear,
  compact = false,
}: {
  selected: CatalogItem | null;
  onSelect: (item: CatalogItem) => void;
  onClear: () => void;
  compact?: boolean;
}) {
  const { enabledCategories, isCategoryEnabled } = useBranding();
  const [openSearch, setOpenSearch] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [filterCategory, setFilterCategory] = useState<'' | CatalogCategory>('');
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (filterCategory && !isCategoryEnabled(filterCategory)) {
      setFilterCategory('');
    }
  }, [filterCategory, isCategoryEnabled]);

  useEffect(() => {
    const trimmed = queryText.trim();
    if (!openSearch || trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchAllCatalog(trimmed, filterCategory, controller.signal, enabledCategories)
        .then((items) => {
          if (!controller.signal.aborted) {
            setResults(items.slice(0, 8));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [queryText, filterCategory, openSearch, enabledCategories]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl bg-elevated/80 border border-accent/40 p-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {selected.poster ? (
            <img
              src={selected.poster}
              alt={selected.name}
              referrerPolicy="no-referrer"
              className="w-9 h-12 rounded-lg object-cover shrink-0 bg-canvas"
            />
          ) : (
            <div className="w-9 h-12 rounded-lg bg-canvas flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-accent" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-primary truncate">{selected.name}</p>
            <p className="text-[11px] text-secondary truncate">
              {selected.category}
              {selected.year ? ` · ${selected.year}` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Remove attached title"
          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-surface border border-subtle text-secondary hover:text-primary cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {!openSearch ? (
        <button
          type="button"
          onClick={() => setOpenSearch(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 font-medium text-secondary hover:text-primary transition-colors cursor-pointer whitespace-nowrap ${
            compact
              ? 'min-h-[30px] sm:min-h-[34px] px-2.5 text-[11px] sm:text-xs'
              : 'min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3.5 text-[11px] sm:text-xs'
          }`}
        >
          <Film className="w-3.5 h-3.5 text-accent shrink-0" />
          Share movie, TV series, or anime
        </button>
      ) : (
        <div className="rounded-xl bg-canvas border border-strong p-2.5 space-y-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search movies, TV series, or anime…"
                autoFocus
                className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-surface border border-subtle text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setOpenSearch(false);
                setQueryText('');
              }}
              className="min-h-[30px] sm:min-h-[34px] px-2.5 rounded-lg bg-elevated text-[11px] sm:text-xs text-secondary hover:text-primary cursor-pointer shrink-0"
            >
              Cancel
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['', ...enabledCategories] as Array<'' | CatalogCategory>).map((cat) => (
              <button
                key={cat || 'all'}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`min-h-[24px] sm:min-h-[26px] px-2 sm:px-2.5 rounded-md sm:rounded-lg text-[10px] sm:text-[11px] font-semibold cursor-pointer transition-colors ${
                  filterCategory === cat
                    ? 'bg-accent text-accent-contrast'
                    : 'bg-surface border border-subtle text-secondary hover:text-primary'
                }`}
              >
                {cat || 'All'}
              </button>
            ))}
          </div>

          {searching ? (
            <p className="text-[11px] text-muted px-1 py-1.5">Searching catalog…</p>
          ) : queryText.trim().length >= 2 && results.length === 0 ? (
            <p className="text-[11px] text-muted px-1 py-1.5">No matching titles found.</p>
          ) : results.length > 0 ? (
            <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
              {results.map((item) => (
                <button
                  key={item.titleId}
                  type="button"
                  onClick={() => {
                    cacheTitleLocally(item);
                    onSelect(item);
                    setOpenSearch(false);
                    setQueryText('');
                  }}
                  className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-elevated text-left transition-colors cursor-pointer"
                >
                  {item.poster ? (
                    <img
                      src={item.poster}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-8 h-11 rounded object-cover shrink-0 bg-surface"
                    />
                  ) : (
                    <div className="w-8 h-11 rounded bg-surface flex items-center justify-center shrink-0">
                      <Film className="w-3.5 h-3.5 text-accent" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-primary truncate">{item.name}</p>
                    <p className="text-[11px] text-secondary truncate">
                      {item.category}
                      {item.year ? ` · ${item.year}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
