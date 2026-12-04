import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Layout,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  Monitor,
  Palette,
  PanelBottom,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AdPreviewCard } from '../components/CustomAdUnit';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import {
  AD_FLOATING_POSITION_OPTIONS,
  AD_PLACEMENT_OPTIONS,
  AD_SIDE_SLOT_OPTIONS,
  AD_TARGET_PAGE_OPTIONS,
  AD_THEME_TONE_OPTIONS,
  compressAdImageFile,
  CustomAdDraft,
  DEFAULT_CUSTOM_AD_DRAFT,
  deleteCustomAd,
  inspectProductHyperlink,
  isCornerFloatingPosition,
  isExternalHttpUrl,
  isSideAdSlot,
  isValidHexColor,
  sanitizeAdTargetUrl,
  saveCustomAd,
  subscribeAllCustomAdsForOwner,
  toggleCustomAdEnabled,
} from '../services/customAds';
import {
  CustomAd,
  CustomAdFloatingPosition,
  CustomAdPlacement,
  CustomAdTargetPages,
  CustomAdThemeTone,
} from '../types/anime';

const ACCENT_SWATCHES = ['#7C5CFF', '#E11D48', '#F59E0B', '#10B981', '#0EA5E9', '#EC4899'];

const AD_TEMPLATES: Array<{
  label: string;
  draft: Partial<CustomAdDraft>;
}> = [
  {
    label: 'Floating Promo Card',
    draft: {
      title: 'Explore Zeo Store Profile Cosmetics',
      sponsorLabel: 'Featured Offer',
      body: 'Unlock profile frames, effects, badges, and themes using Store Silver or Loyalty streaks.',
      ctaLabel: 'Open Store',
      targetUrl: '/account?tab=store',
      openInNewTab: false,
      placement: 'floating_corner',
      floatingPosition: 'bottom_right',
      targetPages: 'all',
      themeTone: 'accent',
      accentColor: '#7C5CFF',
      dismissible: true,
      hideForSubscribers: false,
      enabled: true,
      priority: 20,
    },
  },
  {
    label: 'Top App Banner',
    draft: {
      title: 'Weekend Watch Party: New 2026 Episodes Live Now',
      sponsorLabel: 'Spotlight',
      body: 'Jump into the latest anime and series discussions with the community.',
      ctaLabel: 'Explore Now',
      targetUrl: '/?category=Anime',
      openInNewTab: false,
      placement: 'top_banner',
      targetPages: 'all',
      themeTone: 'slate',
      accentColor: '#0EA5E9',
      dismissible: true,
      hideForSubscribers: false,
      enabled: true,
      priority: 15,
    },
  },
  {
    label: 'Watch Promo Card',
    draft: {
      title: 'Unlock Cosmetics & Profile Themes in Zeo Store',
      sponsorLabel: 'Zeo Store',
      body: 'Customize your display name, avatar frame, and profile card with earned coins or top-up packages.',
      ctaLabel: 'Open Store',
      targetUrl: '/account?tab=store',
      openInNewTab: false,
      placement: 'watch_sidebar',
      targetPages: 'watch',
      themeTone: 'emerald',
      accentColor: '#10B981',
      dismissible: true,
      hideForSubscribers: false,
      enabled: true,
      priority: 10,
    },
  },
];

function placementLabel(placement: CustomAdPlacement): string {
  return AD_PLACEMENT_OPTIONS.find((o) => o.value === placement)?.label || placement;
}

function positionLabel(pos: CustomAdFloatingPosition): string {
  return (
    AD_FLOATING_POSITION_OPTIONS.find((o) => o.value === pos)?.label ||
    AD_SIDE_SLOT_OPTIONS.find((o) => o.value === pos)?.label ||
    pos
  );
}

function targetPagesLabel(pages: CustomAdTargetPages): string {
  return AD_TARGET_PAGE_OPTIONS.find((o) => o.value === pages)?.label || pages;
}

function unDismissAdLocally(adId: string): void {
  try {
    const key = 'as.dismissed-ads.v1';
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.includes(adId)) return;
    const next = parsed.filter((id) => id !== adId);
    sessionStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new Event('zeo:ads-dismissed'));
  } catch {
    // Ignore storage errors
  }
}

export function AdsDashboardPage() {
  const { user, authReady, isSuperAdmin, openAuthModal } = useAuth();
  const [ads, setAds] = useState<CustomAd[]>([]);
  const [adsLoaded, setAdsLoaded] = useState(false);
  const [draft, setDraft] = useState<CustomAdDraft>(DEFAULT_CUSTOM_AD_DRAFT);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetchingProduct, setFetchingProduct] = useState(false);
  const [fetchNote, setFetchNote] = useState<{
    type: 'ok' | 'info' | 'err';
    text: string;
  } | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [busyAdId, setBusyAdId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<'all' | 'live' | 'paused' | 'floating' | 'banners'>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showFloatingLiveTest, setShowFloatingLiveTest] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authReady || !isSuperAdmin) {
      setAds([]);
      setAdsLoaded(true);
      return;
    }
    setAdsLoaded(false);
    return subscribeAllCustomAdsForOwner(
      (list) => {
        setAds(list);
        setAdsLoaded(true);
      },
      (err) => {
        setAdsLoaded(true);
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Could not load custom ads.',
        });
      }
    );
  }, [authReady, isSuperAdmin]);

  const stats = useMemo(() => {
    const live = ads.filter((a) => a.enabled).length;
    const floating = ads.filter(
      (a) => a.placement === 'floating_corner' || a.placement === 'side_floating'
    ).length;
    const banners = ads.filter(
      (a) => a.placement !== 'floating_corner' && a.placement !== 'side_floating'
    ).length;
    return {
      total: ads.length,
      live,
      floating,
      banners,
    };
  }, [ads]);

  const filteredAds = useMemo(() => {
    return ads.filter((ad) => {
      if (listFilter === 'live') return ad.enabled;
      if (listFilter === 'paused') return !ad.enabled;
      if (listFilter === 'floating') {
        return ad.placement === 'floating_corner' || ad.placement === 'side_floating';
      }
      if (listFilter === 'banners') {
        return ad.placement !== 'floating_corner' && ad.placement !== 'side_floating';
      }
      return true;
    });
  }, [ads, listFilter]);

  const previewAd: CustomAd = useMemo(
    () => ({
      adId: editingAdId || 'preview',
      title: draft.title.trim() || 'Your Custom Ad Headline',
      sponsorLabel: draft.sponsorLabel.trim(),
      body:
        draft.body.trim() ||
        'Write a short promotional message or offer description for your viewers.',
      ctaLabel: draft.ctaLabel.trim(),
      targetUrl: draft.targetUrl.trim() || '/account?tab=store',
      openInNewTab: draft.openInNewTab,
      imageUrl: draft.imageUrl,
      placement: draft.placement,
      floatingPosition: draft.floatingPosition,
      targetPages: draft.targetPages,
      themeTone: draft.themeTone,
      accentColor: isValidHexColor(draft.accentColor) ? draft.accentColor : '#7C5CFF',
      dismissible: draft.dismissible,
      hideForSubscribers: draft.hideForSubscribers,
      enabled: draft.enabled,
      priority: draft.priority,
      updatedBy: user?.uid || 'owner',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    }),
    [draft, editingAdId, user?.uid]
  );

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setFeedback(null);
    try {
      const compressed = await compressAdImageFile(file);
      setDraft((prev) => ({ ...prev, imageUrl: compressed }));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process ad image.',
      });
    } finally {
      setUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setDraft(DEFAULT_CUSTOM_AD_DRAFT);
    setEditingAdId(null);
    setFetchNote(null);
  };

  const handleFetchProductInfo = async () => {
    if (!isSuperAdmin || fetchingProduct) return;
    const raw = draft.targetUrl.trim();
    const normalized = sanitizeAdTargetUrl(raw);
    if (!normalized) {
      setFetchNote({
        type: 'err',
        text: 'Paste a valid product hyperlink first (e.g. https://shopee.ph/... or www.amazon.com/...).',
      });
      return;
    }
    if (!isExternalHttpUrl(normalized)) {
      setFetchNote({
        type: 'info',
        text: 'Internal app paths work directly on click — external product fetching applies to https:// store URLs.',
      });
      return;
    }

    setFetchingProduct(true);
    setFetchNote(null);
    setFeedback(null);
    try {
      const res = await inspectProductHyperlink(normalized);
      setDraft((prev) => ({
        ...prev,
        targetUrl: res.product.targetUrl || normalized,
        openInNewTab: true,
        title: res.product.title || prev.title,
        body: res.product.description || prev.body,
        imageUrl: res.product.imageUrl || prev.imageUrl,
        sponsorLabel: res.product.sponsorLabel || prev.sponsorLabel,
        ctaLabel: res.product.ctaLabel || prev.ctaLabel || 'Shop Now',
      }));
      setFetchNote({
        type: res.partial ? 'info' : 'ok',
        text: res.message,
      });
    } catch (err) {
      setFetchNote({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not fetch product info from hyperlink.',
      });
    } finally {
      setFetchingProduct(false);
    }
  };

  const startEdit = (ad: CustomAd) => {
    setEditingAdId(ad.adId);
    setDraft({
      adId: ad.adId,
      title: ad.title,
      sponsorLabel: ad.sponsorLabel,
      body: ad.body,
      ctaLabel: ad.ctaLabel,
      targetUrl: ad.targetUrl,
      openInNewTab: ad.openInNewTab,
      imageUrl: ad.imageUrl,
      placement: ad.placement,
      floatingPosition: ad.floatingPosition,
      targetPages: ad.targetPages,
      themeTone: ad.themeTone,
      accentColor: ad.accentColor,
      dismissible: ad.dismissible,
      hideForSubscribers: ad.hideForSubscribers,
      enabled: ad.enabled,
      priority: ad.priority,
    });
    setFetchNote(null);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startDuplicate = (ad: CustomAd) => {
    setEditingAdId(null);
    setDraft({
      title: `${ad.title} (Copy)`.slice(0, 80),
      sponsorLabel: ad.sponsorLabel,
      body: ad.body,
      ctaLabel: ad.ctaLabel,
      targetUrl: ad.targetUrl,
      openInNewTab: ad.openInNewTab,
      imageUrl: ad.imageUrl,
      placement: ad.placement,
      floatingPosition: ad.floatingPosition,
      targetPages: ad.targetPages,
      themeTone: ad.themeTone,
      accentColor: ad.accentColor,
      dismissible: ad.dismissible,
      hideForSubscribers: ad.hideForSubscribers,
      enabled: false,
      priority: ad.priority,
    });
    setFetchNote(null);
    setFeedback({
      type: 'ok',
      text: 'Loaded a copy into the editor. Customize it and click Create & Publish Ad when ready.',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const savedId = await saveCustomAd(
        editingAdId ? { ...draft, adId: editingAdId } : draft,
        Boolean(editingAdId)
      );
      unDismissAdLocally(savedId);
      setFeedback({
        type: 'ok',
        text: editingAdId
          ? `Ad updated (${savedId}) and synced across active placements.`
          : `New ad created (${savedId}) and published to ${placementLabel(draft.placement)}.`,
      });
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save ad.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (ad: CustomAd) => {
    if (!isSuperAdmin || busyAdId) return;
    setBusyAdId(ad.adId);
    setFeedback(null);
    try {
      const nextEnabled = !ad.enabled;
      await toggleCustomAdEnabled(ad.adId, nextEnabled);
      if (nextEnabled) {
        unDismissAdLocally(ad.adId);
      }
      setFeedback({
        type: 'ok',
        text: nextEnabled
          ? `"${ad.title}" is now LIVE in ${placementLabel(ad.placement)}.`
          : `"${ad.title}" is now PAUSED.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update ad status.',
      });
    } finally {
      setBusyAdId(null);
    }
  };

  const handleDelete = async (ad: CustomAd) => {
    if (!isSuperAdmin || busyAdId) return;
    setBusyAdId(ad.adId);
    setFeedback(null);
    try {
      await deleteCustomAd(ad.adId);
      if (editingAdId === ad.adId) resetForm();
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: `Deleted "${ad.title}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete ad.',
      });
    } finally {
      setBusyAdId(null);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-subtle pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              Owner Governance · Ads Studio
            </p>
            <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-primary">
              Custom Ads &amp; Floating Placements
            </h1>
            <p className="text-xs sm:text-sm text-secondary mt-1">
              Design custom floating ads, top banners, home feed promos, and watch-page sponsor cards.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/owner_dashboard"
              className="min-h-[36px] sm:min-h-[40px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-surface border border-subtle text-xs font-semibold text-secondary hover:text-primary whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-accent" />
              Owner Dashboard
            </Link>
            <Link
              to="/"
              className="min-h-[36px] sm:min-h-[40px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary hover:border-accent whitespace-nowrap shrink-0"
            >
              <Monitor className="w-3.5 h-3.5 text-accent" />
              View App
            </Link>
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 text-xs sm:text-sm text-secondary">
            Checking owner session…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3.5">
            <Lock className="w-8 h-8 text-accent mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Admin Sign-In Required
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              Login as admin to show the Ads Dashboard and publish floating or banner ads.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[40px] px-5 rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Sign in with Google
            </button>
          </div>
        ) : !isSuperAdmin ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3.5">
            <ShieldAlert className="w-8 h-8 text-cta mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Restricted to Admin
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              Login as admin to show, customize, and publish floating or banner ads inside the app.
            </p>
            <Link
              to="/"
              className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary whitespace-nowrap"
            >
              Back to Home
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-surface border border-subtle p-3.5">
                <p className="text-[11px] text-muted uppercase tracking-wider font-semibold">
                  Total Campaigns
                </p>
                <p className="font-display text-2xl font-bold text-primary mt-0.5 tabular-nums">
                  {stats.total}
                </p>
              </div>
              <div className="rounded-xl bg-surface border border-subtle p-3.5">
                <p className="text-[11px] text-muted uppercase tracking-wider font-semibold">
                  Live in App
                </p>
                <p className="font-display text-2xl font-bold text-[#95DDC2] mt-0.5 tabular-nums">
                  {stats.live}
                </p>
              </div>
              <div className="rounded-xl bg-surface border border-subtle p-3.5">
                <p className="text-[11px] text-muted uppercase tracking-wider font-semibold">
                  Floating Ads
                </p>
                <p className="font-display text-2xl font-bold text-accent mt-0.5 tabular-nums">
                  {stats.floating}
                </p>
              </div>
              <div className="rounded-xl bg-surface border border-subtle p-3.5">
                <p className="text-[11px] text-muted uppercase tracking-wider font-semibold">
                  Banner &amp; Page Slots
                </p>
                <p className="font-display text-2xl font-bold text-primary mt-0.5 tabular-nums">
                  {stats.banners}
                </p>
              </div>
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                }`}
              >
                <span>{feedback.text}</span>
                {feedback.type === 'ok' && (
                  <Link
                    to="/"
                    className="min-h-[30px] px-3 inline-flex items-center gap-1 rounded-lg bg-accent text-accent-contrast text-[11px] font-bold hover:bg-accent-hover whitespace-nowrap shrink-0"
                  >
                    View Live on Home
                  </Link>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: Ad Customizer Form */}
              <form
                onSubmit={handleSubmit}
                className="lg:col-span-7 rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-4">
                  <div className="flex items-center gap-2.5">
                    <Megaphone className="w-5 h-5 text-accent shrink-0" />
                    <div>
                      <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                        {editingAdId ? 'Edit Custom Ad' : 'Create Custom Ad'}
                      </h2>
                      <p className="text-xs text-secondary">
                        Configure copy, image, colors, target pages, and placement inside the app.
                      </p>
                    </div>
                  </div>
                  {editingAdId && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="min-h-[34px] px-3 rounded-lg bg-elevated border border-subtle text-xs font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                {/* Quick Starter Templates */}
                {!editingAdId && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-secondary">
                      Quick Starter Templates
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {AD_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              ...tpl.draft,
                            }))
                          }
                          className="min-h-[32px] px-3 rounded-lg bg-canvas border border-subtle hover:border-accent/60 text-xs font-medium text-primary cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3 text-accent inline mr-1.5" />
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 1. Product Hyperlink Auto-Fetcher */}
                <div className="rounded-xl bg-canvas border border-accent/35 p-3.5 sm:p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="ad-product-link"
                      className="text-xs font-bold text-primary flex items-center gap-1.5"
                    >
                      <Link2 className="w-4 h-4 text-accent" />
                      1. Product Hyperlink (Auto-Fetch Product Info)
                    </label>
                    {isExternalHttpUrl(sanitizeAdTargetUrl(draft.targetUrl)) && (
                      <a
                        href={sanitizeAdTargetUrl(draft.targetUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline whitespace-nowrap"
                      >
                        Test Link
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] text-secondary leading-relaxed">
                    Paste any product URL (Shopee, Lazada, Amazon, Shopify, TikTok Shop, or your store) and fetch its title, photo, and description. Clicking anywhere on the published ad redirects visitors straight to this product.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="ad-product-link"
                      type="text"
                      maxLength={2000}
                      value={draft.targetUrl}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, targetUrl: e.target.value }));
                        if (fetchNote) setFetchNote(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleFetchProductInfo();
                        }
                      }}
                      placeholder="https://shopee.ph/... or https://www.amazon.com/dp/..."
                      className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-surface border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      disabled={fetchingProduct}
                      onClick={() => void handleFetchProductInfo()}
                      className="min-h-[40px] px-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {fetchingProduct ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Fetching Info…
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          Fetch Product Info
                        </>
                      )}
                    </button>
                  </div>
                  {fetchNote && (
                    <p
                      className={`text-[11px] font-medium ${
                        fetchNote.type === 'ok'
                          ? 'text-[#95DDC2]'
                          : fetchNote.type === 'info'
                            ? 'text-amber-300'
                            : 'text-[#FFD1D9]'
                      }`}
                    >
                      {fetchNote.text}
                    </p>
                  )}
                </div>

                {/* Placement Picker */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-primary">
                    2. Placement Inside App
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {AD_PLACEMENT_OPTIONS.map((opt) => {
                      const active = draft.placement === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              placement: opt.value,
                              floatingPosition:
                                opt.value === 'side_floating'
                                  ? isSideAdSlot(prev.floatingPosition)
                                    ? prev.floatingPosition
                                    : 'left_1'
                                  : opt.value === 'floating_corner'
                                    ? isCornerFloatingPosition(prev.floatingPosition)
                                      ? prev.floatingPosition
                                      : 'bottom_right'
                                    : prev.floatingPosition,
                              openInNewTab:
                                opt.value === 'side_floating' ? true : prev.openInNewTab,
                            }))
                          }
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-accent/10 border-accent text-primary'
                              : 'bg-canvas border-subtle text-secondary hover:border-strong hover:text-primary'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                              {opt.value === 'floating_corner' || opt.value === 'side_floating' ? (
                                <PanelBottom className="w-3.5 h-3.5 text-accent" />
                              ) : (
                                <Layout className="w-3.5 h-3.5 text-accent" />
                              )}
                              {opt.label}
                            </span>
                            {active && (
                              <span className="text-[10px] font-bold text-accent uppercase">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-secondary mt-1 leading-snug">
                            {opt.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Position & Target Pages */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {draft.placement === 'floating_corner' && (
                    <div className="space-y-1">
                      <label
                        htmlFor="ad-floating-pos"
                        className="block text-[11px] font-semibold text-secondary"
                      >
                        Floating Screen Position
                      </label>
                      <select
                        id="ad-floating-pos"
                        value={
                          isCornerFloatingPosition(draft.floatingPosition)
                            ? draft.floatingPosition
                            : 'bottom_right'
                        }
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            floatingPosition: e.target.value as CustomAdFloatingPosition,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      >
                        {AD_FLOATING_POSITION_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {draft.placement === 'side_floating' && (
                    <div className="space-y-1">
                      <label
                        htmlFor="ad-side-slot"
                        className="block text-[11px] font-semibold text-secondary"
                      >
                        Side Gutter Slot (6 Positions)
                      </label>
                      <select
                        id="ad-side-slot"
                        value={
                          isSideAdSlot(draft.floatingPosition)
                            ? draft.floatingPosition
                            : 'left_1'
                        }
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            floatingPosition: e.target.value as CustomAdFloatingPosition,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      >
                        {AD_SIDE_SLOT_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor="ad-target-pages"
                      className="block text-[11px] font-semibold text-secondary"
                    >
                      Where to Display (Pages)
                    </label>
                    <select
                      id="ad-target-pages"
                      value={draft.targetPages}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          targetPages: e.target.value as CustomAdTargetPages,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                    >
                      {AD_TARGET_PAGE_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="ad-priority"
                      className="block text-[11px] font-semibold text-secondary"
                    >
                      Display Priority (0–999, higher shows first)
                    </label>
                    <input
                      id="ad-priority"
                      type="number"
                      min={0}
                      max={999}
                      value={draft.priority}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          priority: Math.max(0, Math.min(999, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs font-mono tabular-nums text-primary focus:outline-none focus:border-accent"
                    />
                  </div>
                </div>

                {/* Copy & CTA */}
                <div className="space-y-3 pt-2 border-t border-subtle">
                  <label className="block text-xs font-semibold text-primary">
                    3. Ad Copy &amp; Destination Link
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1">
                      <label htmlFor="ad-title" className="block text-[11px] font-semibold text-secondary">
                        Headline (required, max 80 chars)
                      </label>
                      <input
                        id="ad-title"
                        type="text"
                        required
                        maxLength={80}
                        value={draft.title}
                        onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                        placeholder="e.g. Support ZeoStream or Featured Picks"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs sm:text-sm font-semibold text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="ad-sponsor" className="block text-[11px] font-semibold text-secondary">
                        Sponsor Label
                      </label>
                      <input
                        id="ad-sponsor"
                        type="text"
                        maxLength={32}
                        value={draft.sponsorLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, sponsorLabel: e.target.value }))
                        }
                        placeholder="Sponsored"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="ad-body" className="block text-[11px] font-semibold text-secondary">
                      Message / Offer Details (max 240 chars)
                    </label>
                    <textarea
                      id="ad-body"
                      rows={2}
                      maxLength={240}
                      value={draft.body}
                      onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value }))}
                      placeholder="Short description shown inside the floating card or banner…"
                      className="w-full rounded-xl bg-canvas border border-subtle p-3 text-xs text-primary focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="ad-cta" className="block text-[11px] font-semibold text-secondary">
                        Button Label
                      </label>
                      <input
                        id="ad-cta"
                        type="text"
                        maxLength={32}
                        value={draft.ctaLabel}
                        onChange={(e) => setDraft((prev) => ({ ...prev, ctaLabel: e.target.value }))}
                        placeholder="Learn More"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label htmlFor="ad-url" className="block text-[11px] font-semibold text-secondary">
                        {draft.placement === 'side_floating'
                          ? 'Target Redirect Link (http:// or https:// links only)'
                          : 'Target Redirect Link (https://... or internal path like /account?tab=store)'}
                      </label>
                      <input
                        id="ad-url"
                        type="text"
                        maxLength={2000}
                        value={draft.targetUrl}
                        onChange={(e) => setDraft((prev) => ({ ...prev, targetUrl: e.target.value }))}
                        placeholder={
                          draft.placement === 'side_floating'
                            ? 'https://example.com/product'
                            : 'https://example.com/product or /account?tab=store'
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.openInNewTab}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, openInNewTab: e.target.checked }))
                      }
                      className="w-4 h-4 accent-accent"
                    />
                    Open external https:// links in a new browser tab
                  </label>
                </div>

                {/* Image & Visual Style */}
                <div className="space-y-3 pt-2 border-t border-subtle">
                  <label className="block text-xs font-semibold text-primary">
                    4. Creative Image &amp; Color Style
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleImageUpload(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <ImagePlus className="w-4 h-4 text-accent" />
                      {uploadingImg ? 'Uploading…' : 'Upload Ad Image'}
                    </button>
                    {draft.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, imageUrl: '' }))}
                        className="min-h-[38px] px-3 rounded-xl bg-canvas border border-subtle text-xs font-medium text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                      >
                        Remove Image
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="ad-image-url" className="block text-[11px] font-semibold text-secondary">
                      Or Paste Image / GIF URL (https://...)
                    </label>
                    <input
                      id="ad-image-url"
                      type="text"
                      value={draft.imageUrl.startsWith('data:') ? '' : draft.imageUrl}
                      onChange={(e) => setDraft((prev) => ({ ...prev, imageUrl: e.target.value }))}
                      placeholder={
                        draft.imageUrl.startsWith('data:')
                          ? 'Uploaded image attached (or paste an https:// URL to replace)'
                          : 'https://example.com/banner.jpg'
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="ad-tone" className="block text-[11px] font-semibold text-secondary">
                        Card Surface Theme
                      </label>
                      <select
                        id="ad-tone"
                        value={draft.themeTone}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            themeTone: e.target.value as CustomAdThemeTone,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-subtle text-xs text-primary focus:outline-none focus:border-accent"
                      >
                        {AD_THEME_TONE_OPTIONS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="ad-accent" className="block text-[11px] font-semibold text-secondary">
                        Accent Color
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="ad-accent"
                          type="color"
                          value={isValidHexColor(draft.accentColor) ? draft.accentColor : '#7C5CFF'}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, accentColor: e.target.value.toUpperCase() }))
                          }
                          className="h-10 w-11 rounded-lg bg-canvas border border-subtle p-1 cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          maxLength={7}
                          value={draft.accentColor}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, accentColor: e.target.value }))
                          }
                          className="w-24 min-h-[40px] px-2.5 rounded-xl bg-canvas border border-subtle text-xs font-mono text-primary focus:outline-none focus:border-accent"
                        />
                        <div className="flex items-center gap-1 flex-wrap">
                          {ACCENT_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setDraft((prev) => ({ ...prev, accentColor: hex }))}
                              aria-label={`Select color ${hex}`}
                              style={{ backgroundColor: hex }}
                              className="w-5 h-5 rounded-md border border-white/20 cursor-pointer"
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Behavior Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-subtle">
                  <label className="block text-xs font-semibold text-primary">
                    5. Visibility &amp; Controls
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-subtle text-xs font-medium text-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(e) => setDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                        className="w-4 h-4 accent-accent shrink-0"
                      />
                      <span>Publish Live</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-subtle text-xs font-medium text-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.dismissible}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, dismissible: e.target.checked }))
                        }
                        className="w-4 h-4 accent-accent shrink-0"
                      />
                      <span>Allow Close (&times;)</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-subtle text-xs font-medium text-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.hideForSubscribers}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            hideForSubscribers: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-accent shrink-0"
                      />
                      <span>Hide from Owner/Admins</span>
                    </label>
                  </div>
                  <p className="text-[11px] text-muted">
                    Leave &ldquo;Hide from Owner/Admins&rdquo; unchecked if you want everyone (including Owner &amp; Admin accounts) to see an announcement or house promo.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-subtle">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="min-h-[38px] px-4 rounded-xl bg-canvas border border-subtle text-xs font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                  >
                    Reset Fields
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] px-5 inline-flex items-center gap-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    {saving
                      ? 'Saving Ad…'
                      : editingAdId
                        ? 'Save Changes'
                        : 'Create & Publish Ad'}
                  </button>
                </div>
              </form>

              {/* RIGHT: Live Preview & Campaign Inventory */}
              <div className="lg:col-span-5 space-y-5">
                {/* Live Preview Box */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 border-b border-subtle pb-3">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-accent" />
                      <h2 className="font-display text-sm sm:text-base font-bold text-primary">
                        Live Ad Preview
                      </h2>
                    </div>
                    <span className="text-[11px] font-medium text-secondary">
                      {placementLabel(draft.placement)}
                    </span>
                  </div>

                  <div className="rounded-xl bg-canvas border border-subtle p-4 flex flex-col items-center justify-center min-h-[180px]">
                    <AdPreviewCard
                      ad={previewAd}
                      mode={
                        draft.placement === 'floating_corner'
                          ? 'floating'
                          : draft.placement === 'side_floating'
                            ? 'side_floating'
                            : 'banner'
                      }
                    />
                  </div>

                  {draft.placement === 'side_floating' && (
                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-secondary">
                      <span>Slot: {positionLabel(draft.floatingPosition)}</span>
                      <span>158×163px · Wide screens (gutter ≥ 120px)</span>
                    </div>
                  )}

                  {draft.placement === 'floating_corner' && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-secondary">
                        Corner: {positionLabel(draft.floatingPosition)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowFloatingLiveTest((v) => !v)}
                        className="min-h-[32px] px-3 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
                      >
                        {showFloatingLiveTest ? 'Hide Screen Test' : 'Test Floating Position'}
                      </button>
                    </div>
                  )}
                </section>

                {/* Manage Published & Draft Ads */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                    <h2 className="font-display text-sm sm:text-base font-bold text-primary">
                      Your Ads ({filteredAds.length})
                    </h2>
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'live', label: 'Live' },
                          { id: 'paused', label: 'Paused' },
                          { id: 'floating', label: 'Floating' },
                          { id: 'banners', label: 'Banners' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setListFilter(tab.id)}
                          className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                            listFilter === tab.id
                              ? 'bg-accent text-accent-contrast'
                              : 'bg-canvas text-secondary hover:text-primary'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {!adsLoaded ? (
                    <div className="space-y-2">
                      {[0, 1].map((i) => (
                        <div key={i} className="h-24 rounded-xl bg-canvas border border-subtle" />
                      ))}
                    </div>
                  ) : filteredAds.length === 0 ? (
                    <div className="rounded-xl bg-canvas border border-subtle p-6 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-primary">
                        {ads.length === 0 ? 'No custom ads created yet' : 'No ads match this filter'}
                      </p>
                      <p className="text-[11px] text-secondary">
                        Use a quick starter template or fill out the form on the left to publish your first floating ad or banner.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
                      {filteredAds.map((ad) => {
                        const busy = busyAdId === ad.adId;
                        return (
                          <div
                            key={ad.adId}
                            className={`rounded-xl border p-3.5 space-y-2.5 ${
                              ad.enabled
                                ? 'bg-canvas border-strong'
                                : 'bg-canvas/60 border-subtle'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-secondary">
                                  <span
                                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                                    style={{ backgroundColor: ad.accentColor }}
                                    aria-hidden="true"
                                  />
                                  <span className="font-semibold text-primary">
                                    {placementLabel(ad.placement)}
                                  </span>
                                  {(ad.placement === 'floating_corner' ||
                                    ad.placement === 'side_floating') && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{positionLabel(ad.floatingPosition)}</span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>{targetPagesLabel(ad.targetPages)}</span>
                                </div>
                                <h3 className="font-display text-sm font-bold text-primary truncate mt-1">
                                  {ad.title}
                                </h3>
                                {ad.body && (
                                  <p className="text-[11px] text-secondary line-clamp-1 mt-0.5">
                                    {ad.body}
                                  </p>
                                )}
                              </div>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleEnabled(ad)}
                                className={`min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap ${
                                  ad.enabled
                                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                                    : 'bg-surface border-strong text-secondary hover:text-primary'
                                }`}
                              >
                                {ad.enabled ? (
                                  <>
                                    <Eye className="w-3 h-3" />
                                    LIVE
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="w-3 h-3" />
                                    PAUSED
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-subtle">
                              <span className="text-[11px] font-mono tabular-nums text-muted">
                                Priority {ad.priority}
                                {ad.hideForSubscribers ? ' · Staff hidden' : ''}
                              </span>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => startEdit(ad)}
                                  className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-surface border border-subtle hover:border-accent text-[11px] font-semibold text-primary cursor-pointer whitespace-nowrap"
                                >
                                  <Edit3 className="w-3 h-3 text-accent" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startDuplicate(ad)}
                                  className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-surface border border-subtle hover:border-strong text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
                                >
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </button>
                                {confirmDeleteId === ad.adId ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDelete(ad)}
                                    className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    Confirm Delete
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(ad.adId)}
                                    className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-surface border border-subtle hover:border-rose-500/60 text-[11px] font-semibold text-secondary hover:text-rose-300 cursor-pointer whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Optional live floating screen-position test when previewing inside the Ads Dashboard */}
      {showFloatingLiveTest && draft.placement === 'floating_corner' && (
        <div
          className={`fixed z-50 w-[calc(100vw-24px)] max-w-[310px] ${
            draft.floatingPosition === 'bottom_left'
              ? 'bottom-[60px] md:bottom-5 left-3 sm:left-5'
              : draft.floatingPosition === 'top_right'
                ? 'top-[62px] md:top-[76px] right-3 sm:right-5'
                : 'bottom-[60px] md:bottom-5 right-3 sm:right-5'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowFloatingLiveTest(false)}
                className="min-h-[28px] px-2.5 rounded-lg bg-canvas border border-accent text-[11px] font-semibold text-accent shadow-lg cursor-pointer"
              >
                Close Live Test
              </button>
            </div>
            <AdPreviewCard ad={previewAd} mode="floating" />
          </div>
        </div>
      )}

      <SupportFooter />
    </div>
  );
}
