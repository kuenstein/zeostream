import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Layers, Sparkles } from 'lucide-react';
import { Header } from '../components/Header';
import { MediaImage } from '../components/MediaImage';
import { SupportFooter } from '../components/SupportFooter';
import { useBranding } from '../context/BrandingContext';
import { CURATED_COLLECTIONS, CuratedCollectionDef, findCuratedCollection } from '../data/collections';
import {
  browseAnimeByGenre,
  browseRegionalScreen,
  cacheTitleLocally,
  fetchFeatured2026Anime,
  fetchFeatured2026Screen,
} from '../services/catalog';
import { fetchPlayableDramas, filterPlayableDramas } from '../services/dramas';
import { CatalogItem } from '../types/anime';
import {
  applyRouteSeoMeta,
  buildIndexableTitlePath,
  PRIMARY_SITE_ORIGIN,
  resolveSiteOrigin,
} from '../utils/seo';

async function loadCollectionItems(def: CuratedCollectionDef): Promise<CatalogItem[]> {
  const { source } = def;
  if (source.type === 'dramas') {
    const res = await fetchPlayableDramas({ collection: source.collection, page: 1, limit: 24 });
    return filterPlayableDramas(res.items);
  }
  if (source.type === 'anime-2026') {
    return fetchFeatured2026Anime(48);
  }
  if (source.type === 'anime-genre') {
    const res = await browseAnimeByGenre(source.genre, 0);
    return res.items;
  }
  if (source.type === 'screen-2026') {
    return fetchFeatured2026Screen(source.category === 'Movies' ? 'movie' : 'series', 48);
  }
  const regional = await browseRegionalScreen(
    source.category === 'Movies' ? 'movie' : 'series',
    source.region,
    'Any genre',
    'Any year',
    'Recommended',
    1
  );
  return regional.items;
}

export function CollectionsPage() {
  const { slug } = useParams<{ slug?: string }>();
  const { branding, isCategoryEnabled } = useBranding();
  const activeDef = findCuratedCollection(slug);

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);

  const visibleCollections = CURATED_COLLECTIONS.filter((c) => isCategoryEnabled(c.category));

  useEffect(() => {
    const origin = resolveSiteOrigin() || PRIMARY_SITE_ORIGIN;

    if (!activeDef) {
      applyRouteSeoMeta({
        title: `Curated Collections — ${branding.appName}`,
        description:
          'Browse curated movie, TV series, anime, Korean drama & AI drama collections on ZeoStream. Discover seasonal lineups and top-ranked picks.',
        canonicalPath: '/collections',
        ogType: 'website',
        siteName: branding.appName,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `Curated Collections — ${branding.appName}`,
          url: `${origin}/collections`,
          mainEntity: {
            '@type': 'ItemList',
            itemListElement: visibleCollections.map((col, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: col.title,
              url: `${origin}/collections/${col.slug}`,
            })),
          },
        },
      });
      setItems([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    loadCollectionItems(activeDef)
      .then((loaded) => {
        if (cancelled) return;
        loaded.forEach((it) => cacheTitleLocally(it));
        setItems(loaded);
        applyRouteSeoMeta({
          title: activeDef.seoTitle.replace('ZeoStream', branding.appName),
          description: activeDef.seoDescription,
          canonicalPath: `/collections/${activeDef.slug}`,
          ogType: 'website',
          imageUrl: loaded[0]?.poster || undefined,
          siteName: branding.appName,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: activeDef.title,
            description: activeDef.seoDescription,
            url: `${origin}/collections/${activeDef.slug}`,
            mainEntity: {
              '@type': 'ItemList',
              numberOfItems: loaded.length,
              itemListElement: loaded.slice(0, 20).map((it, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                name: it.name,
                url: `${origin}${buildIndexableTitlePath(it)}`,
              })),
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeDef, branding.appName, visibleCollections.length]);

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 md:px-8 py-6 sm:py-10 space-y-6">
        {!activeDef ? (
          <>
            <section className="rounded-2xl bg-surface border border-subtle p-5 sm:p-8 space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                <Layers className="w-4 h-4" />
                <span>Curated Discovery</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary">
                Featured Collections &amp; Lineups
              </h1>
              <p className="text-sm text-secondary max-w-2xl leading-relaxed">
                Explore handpicked hubs across movies, TV series, seasonal anime, Korean dramas, and
                trending vertical AI dramas on {branding.appName}.
              </p>
            </section>

            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleCollections.map((col) => (
                <Link
                  key={col.slug}
                  to={`/collections/${col.slug}`}
                  className="group rounded-2xl bg-surface border border-subtle hover:border-accent/60 p-5 flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                      {col.eyebrow} · {col.category}
                    </p>
                    <h2 className="font-display text-lg font-bold text-primary group-hover:text-accent transition-colors">
                      {col.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-secondary leading-relaxed">{col.intro}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                    Explore collection
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </Link>
              ))}
            </section>
          </>
        ) : (
          <>
            <nav className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Link to="/" className="hover:text-primary">
                Home
              </Link>
              <span>/</span>
              <Link to="/collections" className="hover:text-primary">
                Collections
              </Link>
              <span>/</span>
              <span className="text-primary font-medium">{activeDef.shortTitle}</span>
            </nav>

            <section className="rounded-2xl bg-surface border border-subtle p-5 sm:p-8 space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                <Sparkles className="w-4 h-4" />
                <span>
                  {activeDef.eyebrow} · {activeDef.category}
                </span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary">
                {activeDef.title}
              </h1>
              <p className="text-sm text-secondary max-w-3xl leading-relaxed">{activeDef.intro}</p>

              <div className="flex flex-wrap gap-2 pt-1">
                {visibleCollections.map((col) => (
                  <Link
                    key={col.slug}
                    to={`/collections/${col.slug}`}
                    className={`min-h-[32px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center transition-colors ${
                      col.slug === activeDef.slug
                        ? 'bg-accent border-accent text-accent-contrast'
                        : 'bg-elevated border-subtle text-secondary hover:text-primary hover:border-accent/60'
                    }`}
                  >
                    {col.shortTitle}
                  </Link>
                ))}
              </div>
            </section>

            {loading ? (
              <div
                data-nosnippet
                className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3"
              >
                {Array.from({ length: 12 }).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] rounded-xl bg-surface border border-subtle"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div
                data-nosnippet
                className="rounded-2xl bg-surface border border-subtle p-6 text-center space-y-2"
              >
                <p className="text-sm text-secondary">
                  Titles for this collection are refreshing right now. Check back shortly.
                </p>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-xl bg-accent text-accent-contrast text-xs font-semibold"
                >
                  Return Home
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
                {items.map((item) => (
                  <Link
                    key={item.titleId}
                    to={buildIndexableTitlePath(item)}
                    state={{ item, titleIdHint: item.titleId }}
                    className="group w-full min-w-0 text-left rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-surface border border-subtle group-hover:border-accent/75 transition-colors">
                      <MediaImage
                        src={item.poster}
                        alt={item.name}
                        fallbackText={item.name}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    </div>
                    <h2 className="mt-1.5 text-xs sm:text-sm font-semibold text-primary truncate group-hover:text-accent transition-colors">
                      {item.name}
                    </h2>
                    <p className="text-[11px] text-muted truncate tabular-nums">
                      {[item.category, item.year, item.genres.split(', ')[0]]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </main>
      <SupportFooter />
    </div>
  );
}
