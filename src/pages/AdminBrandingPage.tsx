import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  Crown,
  Eye,
  Film,
  Globe,
  Image as ImageIcon,
  LayoutTemplate,
  Loader2,
  Lock,
  Mail,
  Palette,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Type,
  Upload,
} from 'lucide-react';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import {
  CHRISTMAS_THEME_PRESET,
  compressBrandImageFile,
  DEFAULT_BRANDING,
  FONT_PRESETS,
  THEME_PRESETS,
  ThemePreset,
  useBranding,
} from '../context/BrandingContext';
import { BRAND_EMBLEM_URL, BRAND_LOGO_URL } from '../services/catalog';
import { SERVER_ORDER } from '../services/playback';
import { AppBrandingConfig, FontPreset, ServerKey } from '../types/anime';

const SERVER_DESCRIPTIONS: Record<ServerKey, string> = {
  vidrift: 'Primary VidRift server for Movies, TV Series & Anime',
};

export function AdminBrandingPage() {
  const {
    user,
    authReady,
    isSuperAdmin,
    sendVerificationEmailAction,
    openAuthModal,
  } = useAuth();
  const {
    globalBranding,
    saveGlobalBranding,
    resetGlobalBranding,
    seasonalConfig,
    saveSeasonalConfig,
  } = useBranding();

  const [draft, setDraft] = useState<AppBrandingConfig>(globalBranding);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [seasonalBusyKey, setSeasonalBusyKey] = useState<
    'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled' | null
  >(null);
  const [previewMode, setPreviewMode] = useState<'live' | 'base'>('live');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifyNotice, setVerifyNotice] = useState('');

  useEffect(() => {
    setDraft(globalBranding);
  }, [globalBranding]);

  useEffect(() => {
    const id = 'zeo-all-preview-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Bricolage+Grotesque:wght@600;700;800&family=Cinzel:wght@600;700;800&family=Cormorant+Garamond:wght@600;700&family=DM+Sans:wght@400;500;600;700&family=Fraunces:wght@600;700;800&family=Inter:wght@400;500;600;700&family=Lato:wght@400;700&family=Manrope:wght@400;500;600;700&family=Nunito:wght@500;600;700&family=Playfair+Display:wght@600;700;800&family=Righteous&family=Sora:wght@500;600;700;800&family=Space+Grotesk:wght@500;600;700&family=Syne:wght@600;700;800&family=Work+Sans:wght@400;500;600;700&display=swap';
    document.head.appendChild(link);
  }, []);

  const updateField = <K extends keyof AppBrandingConfig>(key: K, value: AppBrandingConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const applyPreset = (preset: ThemePreset) => {
    setDraft((prev) => ({
      ...prev,
      bgCanvas: preset.bgCanvas,
      bgSurface: preset.bgSurface,
      bgElevated: preset.bgElevated,
      accentPrimary: preset.accentPrimary,
      accentCta: preset.accentCta,
      borderColor: preset.borderColor,
      textPrimary: preset.textPrimary,
    }));
  };

  const handleToggleSeasonal = async (
    field: 'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled'
  ) => {
    if (!isSuperAdmin || seasonalBusyKey) return;
    setSeasonalBusyKey(field);
    setFeedback(null);
    try {
      const nextVal = !seasonalConfig[field];
      await saveSeasonalConfig({ [field]: nextVal });
      if (field === 'christmasEnabled') {
        setPreviewMode('live');
      }
      setFeedback({
        type: 'ok',
        text:
          field === 'christmasEnabled'
            ? nextVal
              ? 'Christmas Theme saved globally (Midnight Pine, Crimson & Warm Gold active across all visitors).'
              : 'Christmas Theme turned OFF and saved globally — your standard Global Rebranding palette is now live.'
            : `${field === 'snowfallEnabled' ? 'Background Snowfall' : 'Christmas Day Countdown Bar'} saved as ${nextVal ? 'ON' : 'OFF'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not persist Christmas Theme setting.',
      });
    } finally {
      setSeasonalBusyKey(null);
    }
  };

  const toggleServer = (srv: ServerKey) => {
    const exists = draft.enabledServers.includes(srv);
    if (exists && draft.enabledServers.length <= 1) {
      setFeedback({ type: 'err', text: 'At least one playback server must remain enabled.' });
      return;
    }
    setDraft((prev) => {
      const prevExists = prev.enabledServers.includes(srv);
      if (prevExists && prev.enabledServers.length <= 1) return prev;
      const nextEnabled = prevExists
        ? prev.enabledServers.filter((s) => s !== srv)
        : [...prev.enabledServers, srv];
      const ordered = SERVER_ORDER.filter((s) => nextEnabled.includes(s));
      const nextDefault = ordered.includes(prev.defaultServer) ? prev.defaultServer : ordered[0];
      return {
        ...prev,
        enabledServers: ordered,
        defaultServer: nextDefault,
      };
    });
  };

  const handleUploadImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'emblemUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const compressed =
        field === 'emblemUrl'
          ? await compressBrandImageFile(file, 256, 256)
          : await compressBrandImageFile(file, 520, 180);
      updateField(field, compressed);
      if (field === 'logoUrl') updateField('logoMode', 'image');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process image file.',
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    if (!draft.appName.trim()) {
      setFeedback({ type: 'err', text: 'App name cannot be empty.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveGlobalBranding(draft);
      setFeedback({
        type: 'ok',
        text: seasonalConfig.christmasEnabled
          ? 'Global branding published for all visitors (Christmas Theme remains ON and synced).'
          : 'Global branding published for all visitors across the platform.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save rebranding settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!isSuperAdmin) return;
    setResetting(true);
    setFeedback(null);
    try {
      await resetGlobalBranding();
      setDraft(DEFAULT_BRANDING);
      setFeedback({
        type: 'ok',
        text: 'Restored global platform branding to baseline defaults (Christmas Theme reset to OFF).',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not restore defaults.',
      });
    } finally {
      setResetting(false);
    }
  };

  const handleSendVerify = async () => {
    try {
      await sendVerificationEmailAction();
      setVerifyNotice('Verification email sent. Check your inbox and refresh this page.');
    } catch (err) {
      setVerifyNotice(err instanceof Error ? err.message : 'Could not send verification email.');
    }
  };

  const draftFonts = FONT_PRESETS[draft.fontPreset] || FONT_PRESETS.modern;
  const showingChristmasPreview = seasonalConfig.christmasEnabled && previewMode === 'live';
  const previewColors = showingChristmasPreview ? CHRISTMAS_THEME_PRESET : draft;
  const seasonalSyncLabel = seasonalConfig.updatedAtMs
    ? new Date(seasonalConfig.updatedAtMs).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 border-b border-subtle pb-4 sm:pb-5">
          <div className="space-y-1">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              Owner-Only Global Studio
            </p>
            <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-primary">
              Global App Rebranding
            </h1>
            <p className="text-xs md:text-sm text-secondary max-w-2xl">
              Customize the platform&apos;s global app name, logos, typography, theme colors,
              playback servers, and layout sections. Restricted exclusively to the App Owner.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {isSuperAdmin && (
              <>
                <Link
                  to="/owner_dashboard"
                  className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 inline-flex items-center gap-1.5 rounded-lg sm:rounded-xl bg-accent/15 border border-accent text-[11px] sm:text-xs font-semibold text-accent hover:bg-accent/25 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Owner Dashboard
                </Link>
                <Link
                  to="/ads_dashboard"
                  className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 inline-flex items-center gap-1.5 rounded-lg sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary whitespace-nowrap"
                >
                  Ads Dashboard
                </Link>
              </>
            )}
            <Link
              to="/"
              className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 inline-flex items-center rounded-lg sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary whitespace-nowrap"
            >
              Back to Home
            </Link>
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
            Checking session…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3.5 sm:space-y-4">
            <Lock className="w-7 h-7 sm:w-8 sm:h-8 text-accent mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Admin Sign-In Required
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              App rebranding is restricted to Admin. Login as admin to show and publish global branding changes.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Sign in with Google
            </button>
          </div>
        ) : !user.emailVerified ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-center space-y-3.5 sm:space-y-4">
            <Mail className="w-7 h-7 sm:w-8 sm:h-8 text-accent mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Verify Your Email Address
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              Signed in as <strong className="text-primary">{user.email}</strong>. Please verify your
              email before accessing owner controls.
            </p>
            {verifyNotice && <p className="text-xs text-[#95DDC2]">{verifyNotice}</p>}
            <button
              type="button"
              onClick={() => void handleSendVerify()}
              className="min-h-[34px] sm:min-h-[42px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Send Verification Email
            </button>
          </div>
        ) : !isSuperAdmin ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3.5 sm:space-y-4">
            <ShieldAlert className="w-7 h-7 sm:w-8 sm:h-8 text-cta mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Restricted to Admin
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              App rebranding is available exclusively to Admin. Login as admin to show this workspace.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Link
                to="/account?tab=store"
                className="inline-flex items-center justify-center min-h-[34px] sm:min-h-[42px] px-4 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs font-semibold whitespace-nowrap"
              >
                Visit Zeo Store
              </Link>
              <Link
                to="/"
                className="inline-flex items-center justify-center min-h-[34px] sm:min-h-[42px] px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary whitespace-nowrap"
              >
                Back to Catalog
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4 sm:space-y-6">
            <div className="rounded-2xl bg-surface border border-accent/40 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/40 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4 text-accent" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-bold text-primary flex items-center gap-2 flex-wrap">
                    Global Brand Control Active
                    <span className="px-2 py-0.5 rounded bg-[#122620] text-[#95DDC2] text-[10px] font-semibold uppercase tracking-wide">
                      Owner Only
                    </span>
                  </p>
                  <p className="text-xs text-secondary">
                    Changes published here apply site-wide for all visitors and signed-in accounts.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-muted">{user.email}</span>
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-3.5 sm:px-4 py-2.5 sm:py-3 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Christmas Theme Global Rebranding Control Panel */}
            <section
              className={`rounded-2xl bg-surface border overflow-hidden transition-colors ${
                seasonalConfig.christmasEnabled ? 'border-[#2C6B53]' : 'border-subtle'
              }`}
            >
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      seasonalConfig.christmasEnabled
                        ? 'bg-[#122620] border-[#2C6B53] text-[#F5C451]'
                        : 'bg-elevated border-strong text-secondary'
                    }`}
                  >
                    <Snowflake className="w-4 h-4" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-sm sm:text-base font-bold text-primary">
                        Christmas Theme (Global Rebranding)
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                          seasonalConfig.christmasEnabled
                            ? 'bg-[#122620] text-[#95DDC2] border border-[#2C6B53]/70'
                            : 'bg-elevated text-secondary border border-subtle'
                        }`}
                      >
                        {seasonalConfig.christmasEnabled ? 'Active Globally' : 'Off — Standard Brand'}
                      </span>
                    </div>
                    <p className="text-xs text-secondary leading-relaxed">
                      {seasonalConfig.christmasEnabled
                        ? 'Saves immediately and persists globally with your branding config. Midnight Pine, Crimson & Warm Gold plus holiday accents are layered over your base palette below.'
                        : 'Off by default until enabled. Toggling ON saves immediately across all deployments and visitors without overwriting your custom base palette below.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={seasonalConfig.christmasEnabled}
                    aria-label="Toggle Christmas Theme globally"
                    disabled={seasonalBusyKey !== null}
                    onClick={() => void handleToggleSeasonal('christmasEnabled')}
                    className={`inline-flex items-center gap-2.5 min-h-[38px] pl-3 pr-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:opacity-55 whitespace-nowrap ${
                      seasonalConfig.christmasEnabled
                        ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                        : 'bg-elevated border-strong text-primary hover:border-accent/60'
                    }`}
                  >
                    {seasonalBusyKey === 'christmasEnabled' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : null}
                    <span>{seasonalConfig.christmasEnabled ? 'ON' : 'OFF'}</span>
                    <span
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        seasonalConfig.christmasEnabled ? 'bg-[#16A34A]' : 'bg-canvas border border-strong'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          seasonalConfig.christmasEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-subtle border-t border-subtle bg-canvas/55">
                <div
                  className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-4 transition-opacity ${
                    seasonalConfig.christmasEnabled ? 'opacity-100' : 'opacity-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-primary">
                      Background Snowfall
                    </p>
                    <p className="text-[11px] sm:text-xs text-secondary">
                      Gentle snowflakes across browse pages, automatically paused over video players and Karaoke.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={seasonalConfig.snowfallEnabled}
                    aria-label="Toggle Background Snowfall"
                    disabled={!seasonalConfig.christmasEnabled || seasonalBusyKey !== null}
                    onClick={() => void handleToggleSeasonal('snowfallEnabled')}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      seasonalConfig.christmasEnabled && seasonalConfig.snowfallEnabled
                        ? 'bg-[#16A34A] border-[#2C6B53]'
                        : 'bg-elevated border-strong'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        seasonalConfig.snowfallEnabled ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div
                  className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-4 transition-opacity ${
                    seasonalConfig.christmasEnabled ? 'opacity-100' : 'opacity-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-primary flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-accent shrink-0" />
                      Christmas Day Countdown Bar
                    </p>
                    <p className="text-[11px] sm:text-xs text-secondary">
                      Displays the live Days, Hours, Minutes &amp; Seconds bar to December 25 at the top of Home.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={seasonalConfig.countdownEnabled}
                    aria-label="Toggle Christmas Day Countdown Bar"
                    disabled={!seasonalConfig.christmasEnabled || seasonalBusyKey !== null}
                    onClick={() => void handleToggleSeasonal('countdownEnabled')}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      seasonalConfig.christmasEnabled && seasonalConfig.countdownEnabled
                        ? 'bg-[#16A34A] border-[#2C6B53]'
                        : 'bg-elevated border-strong'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        seasonalConfig.countdownEnabled ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>Instant-save enabled · Preserved automatically when publishing Global Rebranding</span>
                  <span className="font-mono tabular-nums">
                    {seasonalSyncLabel
                      ? `Synced globally · ${seasonalSyncLabel}`
                      : 'Default state · Off until toggled ON'}
                  </span>
                </div>
              </div>
            </section>

            <form onSubmit={handleSave} className="grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
              {/* LEFT COLUMN: GLOBAL CONTROLS */}
              <div className="lg:col-span-8 space-y-4 sm:space-y-6">
                {/* 1. IDENTITY & LOGOS */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4 sm:space-y-5">
                  <div className="flex items-center gap-2.5 border-b border-subtle pb-3">
                    <Sparkles className="w-4 h-4 text-accent" />
                    <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                      1. App Identity &amp; Logo
                    </h2>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 sm:gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="brand-app-name" className="block text-xs font-semibold text-secondary">
                        App Name (max 40 chars)
                      </label>
                      <input
                        id="brand-app-name"
                        type="text"
                        required
                        maxLength={40}
                        value={draft.appName}
                        onChange={(e) => updateField('appName', e.target.value)}
                        className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary focus:outline-none focus:border-accent"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="brand-hero-badge" className="block text-xs font-semibold text-secondary">
                        Hero Feature Badge
                      </label>
                      <input
                        id="brand-hero-badge"
                        type="text"
                        maxLength={40}
                        value={draft.heroBadgeText}
                        onChange={(e) => updateField('heroBadgeText', e.target.value)}
                        placeholder="2026 Featured"
                        className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="brand-tagline" className="block text-xs font-semibold text-secondary">
                      Tagline / Meta Description (max 120 chars)
                    </label>
                    <input
                      id="brand-tagline"
                      type="text"
                      maxLength={120}
                      value={draft.tagline}
                      onChange={(e) => updateField('tagline', e.target.value)}
                      className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-secondary">
                      Navbar Brand Display Style
                    </span>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => updateField('logoMode', 'wordmark')}
                        className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          draft.logoMode === 'wordmark'
                            ? 'bg-elevated border-accent text-primary'
                            : 'bg-canvas border-subtle text-secondary hover:border-strong'
                        }`}
                      >
                        <p className="text-sm font-semibold">Emblem + App Name Wordmark</p>
                        <p className="text-xs text-muted mt-0.5">
                          Displays your custom App Name alongside your emblem icon.
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateField('logoMode', 'image')}
                        className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          draft.logoMode === 'image'
                            ? 'bg-elevated border-accent text-primary'
                            : 'bg-canvas border-subtle text-secondary hover:border-strong'
                        }`}
                      >
                        <p className="text-sm font-semibold">Banner Logo Image</p>
                        <p className="text-xs text-muted mt-0.5">
                          Displays a wide horizontal logo graphic in the navbar.
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4 pt-1">
                    <div className="rounded-xl bg-canvas border border-subtle p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-secondary flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-accent" />
                          Emblem / Browser Favicon
                        </span>
                        <button
                          type="button"
                          onClick={() => updateField('emblemUrl', BRAND_EMBLEM_URL)}
                          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-lg bg-surface border border-subtle flex items-center justify-center overflow-hidden shrink-0">
                          {draft.emblemUrl ? (
                            <img src={draft.emblemUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Film className="w-5 h-5 text-accent" />
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap">
                          <Upload className="w-3.5 h-3.5 text-accent" />
                          Upload
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleUploadImage(e, 'emblemUrl')}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <input
                        type="url"
                        value={draft.emblemUrl.startsWith('data:') ? '' : draft.emblemUrl}
                        onChange={(e) => updateField('emblemUrl', e.target.value)}
                        placeholder="Or paste HTTPS emblem URL…"
                        className="w-full min-h-[36px] sm:min-h-[38px] px-3 rounded-lg bg-surface border border-subtle text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                      />
                    </div>

                    <div className="rounded-xl bg-canvas border border-subtle p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-secondary flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-accent" />
                          Wide Banner Logo
                        </span>
                        <button
                          type="button"
                          onClick={() => updateField('logoUrl', BRAND_LOGO_URL)}
                          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="h-11 px-2 rounded-lg bg-surface border border-subtle flex items-center justify-center overflow-hidden max-w-[140px]">
                          {draft.logoUrl ? (
                            <img src={draft.logoUrl} alt="" className="h-8 w-auto object-contain" />
                          ) : (
                            <span className="text-[11px] text-muted">No banner</span>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap">
                          <Upload className="w-3.5 h-3.5 text-accent" />
                          Upload
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleUploadImage(e, 'logoUrl')}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <input
                        type="url"
                        value={draft.logoUrl.startsWith('data:') ? '' : draft.logoUrl}
                        onChange={(e) => updateField('logoUrl', e.target.value)}
                        placeholder="Or paste HTTPS logo banner URL…"
                        className="w-full min-h-[36px] sm:min-h-[38px] px-3 rounded-lg bg-surface border border-subtle text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                </section>

                {/* 2. FONT STYLE */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-3.5 sm:space-y-4">
                  <div className="flex items-center gap-2.5 border-b border-subtle pb-3">
                    <Type className="w-4 h-4 text-accent" />
                    <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                      2. Typography &amp; Font Style
                    </h2>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(Object.keys(FONT_PRESETS) as FontPreset[]).map((key) => {
                      const preset = FONT_PRESETS[key];
                      const selected = draft.fontPreset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => updateField('fontPreset', key)}
                          className={`p-4 rounded-xl border text-left transition-colors cursor-pointer space-y-1.5 ${
                            selected
                              ? 'bg-elevated border-accent'
                              : 'bg-canvas border-subtle hover:border-strong'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              style={{ fontFamily: preset.display }}
                              className="text-base font-bold text-primary"
                            >
                              {preset.label}
                            </span>
                            {selected && <Check className="w-4 h-4 text-accent shrink-0" />}
                          </div>
                          <p
                            style={{ fontFamily: preset.sans }}
                            className="text-xs text-secondary leading-snug"
                          >
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 3. BACKGROUND & THEME COLORS */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4 sm:space-y-5">
                  <div className="flex items-center gap-2.5 border-b border-subtle pb-3">
                    <Palette className="w-4 h-4 text-accent" />
                    <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                      3. Background &amp; Theme Colors
                    </h2>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-secondary">
                      One-Click Theme Presets
                    </span>
                    <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                      {THEME_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className="flex items-center gap-2.5 p-3 rounded-xl bg-canvas border border-subtle hover:border-accent/70 text-left cursor-pointer"
                        >
                          <div className="flex items-center -space-x-1 shrink-0">
                            <span
                              className="w-4 h-4 rounded-full border border-white/20"
                              style={{ backgroundColor: preset.bgCanvas }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-white/20"
                              style={{ backgroundColor: preset.accentPrimary }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-white/20"
                              style={{ backgroundColor: preset.accentCta }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-primary truncate">
                            {preset.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                    {(
                      [
                        ['bgCanvas', 'Page Canvas Background'],
                        ['bgSurface', 'Card & Header Surface'],
                        ['bgElevated', 'Elevated Controls Surface'],
                        ['accentPrimary', 'Primary Accent Color'],
                        ['accentCta', 'Watch / Action Button Color'],
                        ['borderColor', 'Card & Divider Borders'],
                        ['textPrimary', 'Primary Text Color'],
                      ] as const
                    ).map(([field, label]) => (
                      <div key={field} className="rounded-xl bg-canvas border border-subtle p-3 space-y-2">
                        <label htmlFor={`color-${field}`} className="block text-xs font-semibold text-secondary">
                          {label}
                        </label>
                        <div className="flex items-center gap-2.5">
                          <input
                            id={`color-${field}`}
                            type="color"
                            value={draft[field]}
                            onChange={(e) => updateField(field, e.target.value.toUpperCase())}
                            className="w-10 h-10 rounded-lg border border-strong bg-transparent cursor-pointer shrink-0"
                          />
                          <input
                            type="text"
                            value={draft[field]}
                            maxLength={7}
                            onChange={(e) => updateField(field, e.target.value.toUpperCase())}
                            className="w-full min-h-[38px] px-2.5 rounded-lg bg-surface border border-subtle font-mono text-xs text-primary focus:outline-none focus:border-accent"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 4. PLAYBACK SERVERS VISIBILITY & LABELS */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-3.5 sm:space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                    <div className="flex items-center gap-2.5">
                      <Server className="w-4 h-4 text-accent" />
                      <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                        4. Playback Servers &amp; Naming
                      </h2>
                    </div>
                  </div>

                  <div className="space-y-3.5 sm:space-y-4">
                    <p className="text-xs text-secondary">
                      Choose which video servers appear on the Watch page, customize their button
                      labels, and pick the default server.
                    </p>

                    <div className="space-y-2.5 sm:space-y-3">
                      {SERVER_ORDER.map((srv) => {
                        const enabled = draft.enabledServers.includes(srv);
                        const isDefault = draft.defaultServer === srv;
                        return (
                          <div
                            key={srv}
                            className={`rounded-xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              enabled
                                ? 'bg-canvas border-strong'
                                : 'bg-canvas/50 border-subtle opacity-70'
                            }`}
                          >
                            <label className="flex items-start gap-3 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => toggleServer(srv)}
                                className="w-4 h-4 mt-0.5 accent-accent"
                              />
                              <div className="space-y-0.5">
                                <span className="text-sm font-semibold text-primary block">
                                  {DEFAULT_BRANDING.serverLabels[srv]}
                                </span>
                                <span className="text-xs text-muted block">
                                  {SERVER_DESCRIPTIONS[srv]}
                                </span>
                              </div>
                            </label>

                            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                              <input
                                type="text"
                                maxLength={30}
                                aria-label={`Custom label for ${DEFAULT_BRANDING.serverLabels[srv]}`}
                                value={draft.serverLabels[srv]}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    serverLabels: {
                                      ...prev.serverLabels,
                                      [srv]: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={DEFAULT_BRANDING.serverLabels[srv]}
                                className="flex-1 sm:flex-none sm:w-36 min-w-0 min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-surface border border-subtle text-xs font-medium text-primary focus:outline-none focus:border-accent"
                              />

                              <button
                                type="button"
                                disabled={!enabled}
                                onClick={() => updateField('defaultServer', srv)}
                                className={`min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border text-[11px] sm:text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
                                  isDefault
                                    ? 'bg-accent border-accent text-accent-contrast'
                                    : 'bg-elevated border-strong text-secondary hover:text-primary'
                                }`}
                              >
                                {isDefault ? 'Default' : 'Set default'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* 5. LAYOUT, ANNOUNCEMENTS & FOOTER */}
                <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-3.5 sm:space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                    <div className="flex items-center gap-2.5">
                      <LayoutTemplate className="w-4 h-4 text-accent" />
                      <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                        5. Layout Sections &amp; Announcement
                      </h2>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <label className="flex items-start gap-3 rounded-xl bg-canvas border border-subtle p-3.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.showHeroCarousel}
                        onChange={(e) => updateField('showHeroCarousel', e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-accent"
                      />
                      <div>
                        <span className="text-sm font-semibold text-primary block">
                          Show 2026 Hero Carousel
                        </span>
                        <span className="text-xs text-muted block">
                          Featured spotlight banner at the top of Home.
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-3 rounded-xl bg-canvas border border-subtle p-3.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.announcementEnabled}
                        onChange={(e) => updateField('announcementEnabled', e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-accent"
                      />
                      <div>
                        <span className="text-sm font-semibold text-primary block">
                          Enable What&apos;s New Footer Modal
                        </span>
                        <span className="text-xs text-muted block">
                          Show the What&apos;s New button in the footer (never auto-pops on page load).
                        </span>
                      </div>
                    </label>

                    <div className="space-y-1.5">
                      <label htmlFor="brand-ann-title" className="block text-xs font-semibold text-secondary">
                        Announcement Title (max 80 chars)
                      </label>
                      <input
                        id="brand-ann-title"
                        type="text"
                        maxLength={80}
                        value={draft.announcementTitle}
                        onChange={(e) => updateField('announcementTitle', e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-canvas border border-strong text-sm text-primary focus:outline-none focus:border-accent"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="brand-ann-body" className="block text-xs font-semibold text-secondary">
                        Announcement Summary (max 300 chars)
                      </label>
                      <textarea
                        id="brand-ann-body"
                        rows={2}
                        maxLength={300}
                        value={draft.announcementBody}
                        onChange={(e) => updateField('announcementBody', e.target.value)}
                        className="w-full rounded-xl bg-canvas border border-strong p-3 text-sm text-primary focus:outline-none focus:border-accent"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="brand-footer-note" className="block text-xs font-semibold text-secondary">
                        Footer Legal / Notice Line (max 160 chars)
                      </label>
                      <input
                        id="brand-footer-note"
                        type="text"
                        maxLength={160}
                        value={draft.footerNote}
                        onChange={(e) => updateField('footerNote', e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-canvas border border-strong text-xs text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                </section>
              </div>

              {/* RIGHT COLUMN: LIVE PREVIEW & PUBLISH */}
              <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
                <div className="rounded-2xl bg-surface border border-subtle p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.1em] text-accent">
                      <Eye className="w-3.5 h-3.5" />
                      Live Brand Preview
                    </span>
                    <span className="text-[11px] text-muted">{draftFonts.label}</span>
                  </div>

                  {seasonalConfig.christmasEnabled && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-canvas border border-subtle p-1">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('live')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          previewMode === 'live'
                            ? 'bg-[#122620] text-[#95DDC2] border border-[#2C6B53]/70'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        Live Holiday
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('base')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          previewMode === 'base'
                            ? 'bg-elevated text-primary border border-strong'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        Base Palette
                      </button>
                    </div>
                  )}

                  {/* Miniature Theme Sandbox */}
                  <div
                    className="rounded-xl overflow-hidden border p-4 space-y-3"
                    style={{
                      backgroundColor: previewColors.bgCanvas,
                      borderColor: previewColors.borderColor,
                      color: previewColors.textPrimary,
                      fontFamily: draftFonts.sans,
                    }}
                  >
                    {showingChristmasPreview && (
                      <div className="flex items-center justify-between gap-2 -mt-1 pb-1 border-b border-[#1E3D31]">
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#C81E3A]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F5C451]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#34D399]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#FAF6EE]" />
                        </div>
                        <span className="text-[10px] font-semibold text-[#F5C451] flex items-center gap-1">
                          <Snowflake className="w-2.5 h-2.5" />
                          Christmas Overlay
                        </span>
                      </div>
                    )}

                    <div
                      className="rounded-lg px-3 py-2 flex items-center justify-between border"
                      style={{
                        backgroundColor: previewColors.bgSurface,
                        borderColor: previewColors.borderColor,
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {draft.logoMode === 'image' && draft.logoUrl ? (
                          <img src={draft.logoUrl} alt="" className="h-5 w-auto object-contain" />
                        ) : (
                          <>
                            {draft.emblemUrl && (
                              <img
                                src={draft.emblemUrl}
                                alt=""
                                className="w-5 h-5 rounded object-cover shrink-0"
                              />
                            )}
                            <span
                              style={{ fontFamily: draftFonts.display }}
                              className="text-sm font-bold truncate"
                            >
                              {draft.appName || 'App Name'}
                            </span>
                          </>
                        )}
                      </div>
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          backgroundColor: previewColors.accentPrimary,
                          color: '#11131A',
                        }}
                      >
                        Sign in
                      </span>
                    </div>

                    <div
                      className="rounded-lg p-3.5 border space-y-2"
                      style={{
                        backgroundColor: previewColors.bgSurface,
                        borderColor: previewColors.borderColor,
                      }}
                    >
                      <p
                        className="text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: previewColors.accentPrimary }}
                      >
                        {draft.heroBadgeText || '2026 Featured'}
                      </p>
                      <h3
                        style={{ fontFamily: draftFonts.display }}
                        className="text-base font-extrabold leading-tight"
                      >
                        {draft.appName || 'ZeoStream'}
                      </h3>
                      <p className="text-[11px] opacity-75 line-clamp-2">{draft.tagline}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <span
                          className="px-3 py-1.5 rounded-lg text-[11px] font-semibold text-white"
                          style={{ backgroundColor: previewColors.accentCta }}
                        >
                          Watch now
                        </span>
                        <span
                          className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border"
                          style={{
                            backgroundColor: previewColors.bgElevated,
                            borderColor: previewColors.borderColor,
                          }}
                        >
                          Details
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[10px] uppercase tracking-wider opacity-70">
                        Visible Playback Servers ({draft.enabledServers.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {draft.enabledServers.map((srv) => (
                          <span
                            key={srv}
                            className="px-2.5 py-1 rounded-md text-[10px] font-semibold border"
                            style={
                              srv === draft.defaultServer
                                ? {
                                    backgroundColor: previewColors.accentPrimary,
                                    borderColor: previewColors.accentPrimary,
                                    color: '#11131A',
                                  }
                                : {
                                    backgroundColor: previewColors.bgElevated,
                                    borderColor: previewColors.borderColor,
                                  }
                            }
                          >
                            {draft.serverLabels[srv] || DEFAULT_BRANDING.serverLabels[srv]}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={saving || resetting}
                      className="w-full min-h-[36px] sm:min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast font-semibold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      {saving ? 'Publishing globally…' : 'Publish Global Rebranding'}
                    </button>
                    <button
                      type="button"
                      disabled={saving || resetting}
                      onClick={() => void handleReset()}
                      className="w-full min-h-[34px] sm:min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary font-semibold text-[11px] sm:text-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {resetting ? 'Restoring…' : 'Reset Global Brand to Default'}
                    </button>
                  </div>
                </div>
              </aside>
            </form>
          </div>
        )}
      </main>

      <SupportFooter />
    </div>
  );
}
