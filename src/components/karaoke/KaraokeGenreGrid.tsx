import { Star } from 'lucide-react';
import { KARAOKE_GENRES, type KaraokeGenreId } from '../../types/karaoke';

interface KaraokeGenreGridProps {
  activeGenre: KaraokeGenreId | null;
  favoriteGenres: KaraokeGenreId[];
  onSelectGenre: (genreId: KaraokeGenreId) => void;
  onToggleFavoriteGenre: (genreId: KaraokeGenreId) => void;
}

export function KaraokeGenreGrid({
  activeGenre,
  favoriteGenres,
  onSelectGenre,
  onToggleFavoriteGenre,
}: KaraokeGenreGridProps) {
  const favoriteSet = new Set(favoriteGenres);

  return (
    <section aria-label="Karaoke genres" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-primary">
            Browse by Genre
          </h2>
          <p className="text-xs text-muted">
            Select a genre to load karaoke songs on demand, or star genres for quick shortcuts.
          </p>
        </div>
      </div>

      {/* Favorite Genre Shortcuts when any are pinned */}
      {favoriteGenres.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <span className="text-[11px] font-medium text-muted whitespace-nowrap shrink-0">
            Pinned:
          </span>
          {favoriteGenres.map((favId) => {
            const genre = KARAOKE_GENRES.find((g) => g.id === favId);
            if (!genre) return null;
            const isSelected = activeGenre === genre.id;
            return (
              <button
                key={genre.id}
                type="button"
                onClick={() => onSelectGenre(genre.id)}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-accent text-accent-contrast border-accent'
                    : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                }`}
              >
                <span aria-hidden="true">{genre.icon}</span>
                <span>{genre.shortLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 14-Genre Responsive Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {KARAOKE_GENRES.map((genre) => {
          const isSelected = activeGenre === genre.id;
          const isPinned = favoriteSet.has(genre.id);

          return (
            <div
              key={genre.id}
              className={`relative rounded-xl border transition-colors bg-gradient-to-br ${genre.accentTint} ${
                isSelected
                  ? 'border-accent bg-elevated'
                  : 'border-subtle bg-surface hover:border-strong'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectGenre(genre.id)}
                aria-pressed={isSelected}
                className="w-full min-h-[74px] p-3 pr-8 text-left flex flex-col justify-between gap-1.5 cursor-pointer rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="text-lg leading-none" aria-hidden="true">
                  {genre.icon}
                </span>
                <span
                  className={`font-display text-xs font-semibold leading-tight line-clamp-2 ${
                    isSelected ? 'text-accent' : 'text-primary'
                  }`}
                >
                  {genre.label}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavoriteGenre(genre.id);
                }}
                aria-label={isPinned ? `Unpin ${genre.label}` : `Pin ${genre.label} to shortcuts`}
                title={isPinned ? 'Remove from favorite genres' : 'Pin to favorite genres'}
                className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  isPinned
                    ? 'text-amber-400 hover:bg-black/30'
                    : 'text-muted/70 hover:text-primary hover:bg-black/25'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
