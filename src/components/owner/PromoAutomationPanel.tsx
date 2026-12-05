import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  fetchPromoAdminOverview,
  generatePromoPreviewPosterUrl,
  PromoAdminOverviewResponse,
  PromoCatalogEntryDto,
  PromoCategory,
  setPromoCatalogOverride,
  triggerPromoEmergencyStop,
  updatePromoAdminConfig,
} from '../../services/promoAdmin';

const ALL_CATEGORIES: PromoCategory[] = ['Anime', 'TV Series', 'Movies'];

interface PromoAutomationPanelProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

export function PromoAutomationPanel({ onFeedback }: PromoAutomationPanelProps) {
  const [data, setData] = useState<PromoAdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [busyOverrideId, setBusyOverrideId] = useState<string | null>(null);

  // Local editable config state
  const [categories, setCategories] = useState<PromoCategory[]>(['Anime', 'TV Series', 'Movies']);
  const [intervalMinutes, setIntervalMinutes] = useState('30');
  const [cooldownDays, setCooldownDays] = useState('30');

  // UI filters & poster preview
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<'ALL' | PromoCategory>('ALL');
  const [logView, setLogView] = useState<'history' | 'failures'>('history');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const [previewMeta, setPreviewMeta] = useState<{
    category: PromoCategory;
    destinationUrl: string;
    attribution: string;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const hasInitialPreviewRef = useRef(false);

  const loadOverview = useCallback(
    async (refreshCatalog = false) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetchPromoAdminOverview(refreshCatalog);
        const safeCatalog = Array.isArray(res.catalog) ? res.catalog : [];
        const safeCategories =
          Array.isArray(res.config?.categories) && res.config.categories.length > 0
            ? res.config.categories
            : (['Anime', 'TV Series', 'Movies'] as PromoCategory[]);
        const safeSamples = Array.isArray(res.previewSamplesByCategory) ? res.previewSamplesByCategory : [];

        setData(res);
        setCategories(safeCategories);
        setIntervalMinutes(String(res.config?.intervalMinutes ?? 30));
        setCooldownDays(String(res.config?.cooldownDays ?? 30));

        if (!hasInitialPreviewRef.current && safeSamples.length > 0) {
          const firstSample = safeSamples[0];
          const firstCatalogMatch = safeCatalog.find((c) => c.contentId === firstSample.contentId);
          hasInitialPreviewRef.current = true;
          setPreviewUrl(firstSample.previewPosterUrl ?? null);
          setPreviewTitle(firstSample.title ?? '');
          if (firstCatalogMatch) {
            setPreviewMeta({
              category: firstCatalogMatch.category,
              destinationUrl: firstCatalogMatch.destinationUrl,
              attribution: firstCatalogMatch.requiredSourceAttribution,
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not load promotional automation overview.';
        setLoadError(msg);
        onFeedback({
          type: 'err',
          text: msg,
        });
      } finally {
        setLoading(false);
      }
    },
    [onFeedback]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const handleToggleDashboardEnabled = async () => {
    if (!data) return;
    setSavingConfig(true);
    try {
      const nextEnabled = !data.config.dashboardEnabled;
      await updatePromoAdminConfig({
        dashboardEnabled: nextEnabled,
        emergencyStop: nextEnabled ? false : data.config.emergencyStop,
      });
      await loadOverview(false);
      onFeedback({
        type: 'ok',
        text: nextEnabled
          ? 'Promotional automation enabled in Owner Dashboard.'
          : 'Promotional automation paused.',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to toggle automation.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleEmergencyStop = async () => {
    setStopping(true);
    try {
      const res = await triggerPromoEmergencyStop();
      await loadOverview(false);
      onFeedback({
        type: 'ok',
        text: `Emergency Stop activated. Released ${res.released} active reservation(s) and paused automation.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to activate emergency stop.',
      });
    } finally {
      setStopping(false);
    }
  };

  const handleToggleCategory = (cat: PromoCategory) => {
    setCategories((prev) => {
      if (prev.includes(cat)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== cat);
      }
      return [...prev, cat];
    });
  };

  const handleSaveScheduleConfig = async () => {
    const interval = Number(intervalMinutes);
    const cooldown = Number(cooldownDays);
    if (!Number.isFinite(interval) || interval < 5 || interval > 1440) {
      onFeedback({ type: 'err', text: 'Publishing interval must be between 5 and 1440 minutes.' });
      return;
    }
    if (!Number.isFinite(cooldown) || cooldown < 1 || cooldown > 365) {
      onFeedback({ type: 'err', text: 'Duplicate cooldown must be between 1 and 365 days.' });
      return;
    }
    setSavingConfig(true);
    try {
      await updatePromoAdminConfig({
        categories,
        intervalMinutes: Math.floor(interval),
        cooldownDays: Math.floor(cooldown),
      });
      await loadOverview(false);
      onFeedback({
        type: 'ok',
        text: 'Saved Zapier category rotation, publishing interval, and duplicate cooldown settings.',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save promotional configuration.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleOverride = async (item: PromoCatalogEntryDto) => {
    setBusyOverrideId(item.contentId);
    try {
      const nextBlocked = !item.blocked;
      await setPromoCatalogOverride(item, !nextBlocked, nextBlocked);
      await loadOverview(false);
      onFeedback({
        type: 'ok',
        text: nextBlocked
          ? `Blocked "${item.title}" from automated promotional publishing.`
          : `Approved "${item.title}" for automated promotional publishing.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update title approval.',
      });
    } finally {
      setBusyOverrideId(null);
    }
  };

  const handlePreviewPoster = async (item: PromoCatalogEntryDto) => {
    setLoadingPreview(true);
    try {
      const signed = await generatePromoPreviewPosterUrl({
        contentId: item.contentId,
        category: item.category,
        originalPosterUrl: item.originalPosterUrl,
      });
      setPreviewUrl(signed);
      setPreviewTitle(item.title);
      setPreviewMeta({
        category: item.category,
        destinationUrl: item.destinationUrl,
        attribution: item.requiredSourceAttribution,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not render poster watermark preview.',
      });
    } finally {
      setLoadingPreview(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    const list = Array.isArray(data?.catalog) ? data.catalog : [];
    const q = catalogSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (catalogCategoryFilter !== 'ALL' && item.category !== catalogCategoryFilter) return false;
      if (!q) return true;
      return (
        (item.title || '').toLowerCase().includes(q) ||
        (item.contentId || '').toLowerCase().includes(q) ||
        (item.genresText || '').toLowerCase().includes(q)
      );
    });
  }, [data, catalogSearch, catalogCategoryFilter]);

  const historyList = Array.isArray(data?.history) ? data.history : [];
  const logsList = Array.isArray(data?.logs) ? data.logs : [];

  const effectiveLive =
    Boolean(data?.envStatus?.isOperational) &&
    Boolean(data?.config?.dashboardEnabled) &&
    !Boolean(data?.config?.emergencyStop);

  return (
    <div className="space-y-5">
      {loadError && (
        <div className="rounded-xl bg-[#28151F] border border-cta/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#FFD1D9]">
          <span>{loadError}</span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview(false)}
            className="min-h-[30px] px-3 rounded-lg bg-surface border border-cta/50 text-primary font-semibold cursor-pointer disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}
      {/* 1. Health Status & Master Controls */}
      <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-subtle pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Share2 className="w-4 h-4 text-accent shrink-0" />
              <h2 className="font-display text-lg font-bold text-primary">
                Facebook Marketing Automation (Zapier)
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  effectiveLive
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : data?.config.emergencyStop
                      ? 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                      : 'bg-elevated border-strong text-secondary'
                }`}
              >
                {effectiveLive
                  ? 'LIVE · READY FOR ZAPIER'
                  : data?.config.emergencyStop
                    ? 'EMERGENCY STOPPED'
                    : 'PAUSED / DISABLED'}
              </span>
            </div>
            <p className="text-xs text-secondary">
              Pull-only promotional API for Zapier. Strictly limited to Anime, TV Series, and Movies — Music, Karaoke, AI Dramas, and Community content are excluded.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOverview(true)}
              className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync Catalog
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(data?.config.dashboardEnabled)}
              disabled={savingConfig || !data}
              onClick={() => void handleToggleDashboardEnabled()}
              className={`min-h-[38px] px-4 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                data?.config.dashboardEnabled
                  ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                  : 'bg-elevated border-strong text-secondary hover:text-primary'
              }`}
            >
              {data?.config.dashboardEnabled ? 'Automation ON' : 'Automation OFF'}
            </button>
            <button
              type="button"
              disabled={stopping || !data}
              onClick={() => void handleEmergencyStop()}
              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta hover:bg-cta/20 text-[#FFD1D9] text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              {stopping ? 'Stopping…' : 'Emergency Stop'}
            </button>
          </div>
        </div>

        {/* Environment & Health Diagnostics */}
        {data && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-canvas border border-subtle p-3 space-y-1">
              <p className="text-[11px] text-muted font-medium flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-accent" />
                Server Env Status
              </p>
              <p
                className={`text-xs font-bold ${
                  data.envStatus.isOperational ? 'text-[#95DDC2]' : 'text-[#FFD1D9]'
                }`}
              >
                {data.envStatus.isOperational
                  ? 'Configured & Active'
                  : !data.envStatus.secretsConfigured
                    ? 'Missing Server Secrets'
                    : 'PROMO_ENABLED != true'}
              </p>
              <p className="text-[11px] text-secondary truncate">
                Store: {data.envStatus.persistenceBackend === 'redis_rest' ? 'Redis KV (Atomic)' : 'Local Atomic Store'}
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-subtle p-3 space-y-1">
              <p className="text-[11px] text-muted font-medium flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                Eligible Pool
              </p>
              <p className="font-display text-lg font-bold text-primary tabular-nums">
                {data.stats.eligibleCount}{' '}
                <span className="text-xs font-normal text-secondary">/ {data.stats.totalCatalogCount}</span>
              </p>
              <p className="text-[11px] text-secondary tabular-nums">
                {data.stats.activeReservationsCount} active reservation(s)
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-subtle p-3 space-y-1">
              <p className="text-[11px] text-muted font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-accent" />
                Published Posts
              </p>
              <p className="font-display text-lg font-bold text-primary tabular-nums">
                {data.stats.publishedTotal}{' '}
                <span className="text-xs font-normal text-secondary">total</span>
              </p>
              <p className="text-[11px] text-secondary tabular-nums">
                {data.stats.publishedLast24h} in last 24h
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-subtle p-3 space-y-1">
              <p className="text-[11px] text-muted font-medium flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-accent" />
                Watermark &amp; Sources
              </p>
              <p className="text-xs font-bold text-primary">
                Logo {data.envStatus.logoAssetReady ? 'Ready' : 'Missing'} · TMDB{' '}
                {data.envStatus.tmdbConfigured ? 'Live' : 'Cinemeta Fallback'}
              </p>
              <p className="text-[11px] text-secondary truncate">
                Base: {data.envStatus.baseUrl}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 2. Rotation, Interval, Cooldown + Live Watermark Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-subtle pb-3">
            <SlidersHorizontal className="w-4 h-4 text-accent" />
            <h3 className="font-display text-base font-bold text-primary">
              Schedule &amp; Rotation Rules
            </h3>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-primary">
              Equal-Rotation Categories (30-Min Cycle)
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_CATEGORIES.map((cat) => {
                const selected = categories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleToggleCategory(cat)}
                    className={`min-h-[38px] px-4 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                      selected
                        ? 'bg-accent/15 border-accent text-accent'
                        : 'bg-canvas border-subtle text-secondary hover:text-primary'
                    }`}
                  >
                    {selected ? '✓ ' : ''}
                    {cat}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted">
              Next automatic pick rotates equally across selected categories. AI Dramas, Music, Karaoke &amp; Community are permanently blocked.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="promo-interval" className="block text-xs font-semibold text-primary">
                Publishing Interval (Minutes)
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="promo-interval"
                  type="number"
                  min={5}
                  max={1440}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(e.target.value)}
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-canvas border border-strong text-xs text-primary"
                />
              </div>
              <p className="text-[11px] text-muted">Recommended: 30 min (48 posts/day).</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="promo-cooldown" className="block text-xs font-semibold text-primary">
                Duplicate Cooldown (Days)
              </label>
              <input
                id="promo-cooldown"
                type="number"
                min={1}
                max={365}
                value={cooldownDays}
                onChange={(e) => setCooldownDays(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary"
              />
              <p className="text-[11px] text-muted">Prevents re-promoting the same title within N days.</p>
            </div>
          </div>

          <div className="pt-2 border-t border-subtle flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-secondary">
              Zapier connects using <code className="font-mono text-primary">PROMO_API_SECRET</code> via Bearer auth.
            </p>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveScheduleConfig()}
              className="min-h-[38px] px-5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {savingConfig ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </section>

        {/* Live Poster Watermark Preview */}
        <section className="lg:col-span-5 rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-subtle pb-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-accent" />
              <h3 className="font-display text-base font-bold text-primary">
                Sharp Watermark Preview
              </h3>
            </div>
            <span className="text-[11px] text-muted">Top-Right · 35% · &lt;4MB JPEG</span>
          </div>

          {!data?.envStatus.isOperational ? (
            <div className="rounded-xl bg-canvas border border-subtle p-5 text-center space-y-2">
              <p className="text-xs font-semibold text-primary">
                Live signed poster preview requires server configuration
              </p>
              <p className="text-[11px] text-secondary">
                Set <code className="font-mono text-primary">PROMO_ENABLED=&quot;true&quot;</code>,{' '}
                <code className="font-mono text-primary">PROMO_API_SECRET</code>, and{' '}
                <code className="font-mono text-primary">PROMO_IMAGE_SIGNING_SECRET</code> on the server to render signed watermarked posters.
              </p>
            </div>
          ) : previewUrl ? (
            <div className="space-y-3">
              <div className="relative rounded-xl overflow-hidden border border-subtle bg-canvas aspect-[2/3] max-h-[320px] mx-auto">
                <img
                  src={previewUrl}
                  alt={previewTitle || 'Watermarked promotional poster preview'}
                  className="w-full h-full object-contain"
                />
                {loadingPreview && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-xs font-semibold text-white">
                    Rendering JPEG…
                  </div>
                )}
              </div>
              {previewMeta && (
                <div className="rounded-xl bg-canvas border border-subtle p-3 space-y-1 text-[11px]">
                  <p className="font-semibold text-primary truncate">
                    {previewTitle} · <span className="text-accent">{previewMeta.category}</span>
                  </p>
                  <p className="text-secondary truncate">{previewMeta.destinationUrl}</p>
                  <p className="text-muted truncate">{previewMeta.attribution}</p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted py-10 text-center">
              Click &quot;Preview&quot; on any eligible title below to test Sharp watermarking.
            </p>
          )}
        </section>
      </div>

      {/* 3. Approved Promotional Content Manager */}
      <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-subtle pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-primary">
              Verified Promotional Catalog
            </h3>
            <p className="text-xs text-secondary">
              Verified Anime, TV Series &amp; Movies with clean slug URLs and attribution. Block any title to exclude it from promotion.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search title or genre…"
                className="min-h-[34px] pl-8 pr-3 rounded-lg bg-canvas border border-strong text-xs text-primary w-44"
              />
            </div>
            <select
              value={catalogCategoryFilter}
              onChange={(e) => setCatalogCategoryFilter(e.target.value as 'ALL' | PromoCategory)}
              className="min-h-[34px] px-2.5 rounded-lg bg-canvas border border-strong text-xs text-primary"
            >
              <option value="ALL">All Categories</option>
              <option value="Anime">Anime</option>
              <option value="TV Series">TV Series</option>
              <option value="Movies">Movies</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-subtle bg-canvas">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-subtle text-[11px] font-semibold text-muted">
                <th className="py-2.5 px-3">Title</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Permission / Attribution</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {filteredCatalog.slice(0, 20).map((item) => (
                <tr key={item.contentId} className="hover:bg-surface/60">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={item.originalPosterUrl}
                        alt=""
                        className="w-8 h-12 rounded object-cover bg-surface shrink-0"
                        loading="lazy"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-primary truncate max-w-[200px]">
                          {item.title} {item.releaseYear ? `(${item.releaseYear})` : ''}
                        </p>
                        <p className="text-[11px] text-muted truncate max-w-[220px]">
                          /watch/{item.slug}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-secondary">{item.category}</td>
                  <td className="py-2.5 px-3 max-w-[220px]">
                    <p className="text-[11px] font-medium text-primary truncate">
                      {item.promotionalImagePermissionStatus}
                    </p>
                    <p className="text-[11px] text-muted truncate">{item.requiredSourceAttribution}</p>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {item.blocked ? (
                      <span className="inline-flex items-center gap-1 text-[#FFD1D9] font-semibold">
                        <XCircle className="w-3.5 h-3.5" /> Blocked
                      </span>
                    ) : item.cooldownActive ? (
                      <span className="text-accent font-semibold">Cooldown Active</span>
                    ) : item.reservedUntil ? (
                      <span className="text-accent font-semibold">Reserved</span>
                    ) : (
                      <span className="text-[#95DDC2] font-semibold">Eligible</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                    {data?.envStatus.isOperational && (
                      <button
                        type="button"
                        disabled={loadingPreview}
                        onClick={() => void handlePreviewPoster(item)}
                        className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyOverrideId === item.contentId}
                      onClick={() => void handleToggleOverride(item)}
                      className={`min-h-[30px] px-2.5 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                        item.blocked
                          ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                          : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                      }`}
                    >
                      {busyOverrideId === item.contentId
                        ? '…'
                        : item.blocked
                          ? 'Approve'
                          : 'Block'}
                    </button>
                  </td>
                </tr>
              ))}
              {filteredCatalog.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-muted">
                    No matching verified promotional titles found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Publishing History & Failed Request Logs */}
      <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLogView('history')}
              className={`min-h-[34px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                logView === 'history'
                  ? 'bg-accent text-accent-contrast'
                  : 'bg-canvas border border-subtle text-secondary hover:text-primary'
              }`}
            >
              Publishing History ({historyList.length})
            </button>
            <button
              type="button"
              onClick={() => setLogView('failures')}
              className={`min-h-[34px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                logView === 'failures'
                  ? 'bg-accent text-accent-contrast'
                  : 'bg-canvas border border-subtle text-secondary hover:text-primary'
              }`}
            >
              Execution &amp; Error Logs ({logsList.length})
            </button>
          </div>
        </div>

        {logView === 'history' ? (
          historyList.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">
              No promotional Facebook posts recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
              {historyList.map((h) => (
                <div
                  key={h.historyId}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-primary">
                      {h.title} · <span className="text-accent">{h.category}</span>
                    </p>
                    <p className="text-[11px] text-secondary">
                      FB Post ID: <code className="font-mono text-primary">{h.facebookPostId}</code> · Res:{' '}
                      <code className="font-mono">{h.reservationId}</code>
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted">
                    <span>{new Date(h.publishedAtMs).toLocaleString()}</span>
                    <a
                      href={h.destinationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-accent hover:underline"
                    >
                      Link <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : logsList.length === 0 ? (
          <p className="text-xs text-muted py-6 text-center">No automation logs recorded yet.</p>
        ) : (
          <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
            {logsList.map((log) => (
              <div
                key={log.logId}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p
                    className={`font-semibold ${
                      log.level === 'error'
                        ? 'text-[#FFD1D9]'
                        : log.level === 'warn'
                          ? 'text-accent'
                          : 'text-[#95DDC2]'
                    }`}
                  >
                    [{log.level.toUpperCase()}] {log.action}
                    {log.titleId ? ` · ${log.titleId}` : ''}
                  </p>
                  <p className="text-secondary">{log.message}</p>
                </div>
                <span className="text-[11px] text-muted whitespace-nowrap">
                  {new Date(log.createdAtMs).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
