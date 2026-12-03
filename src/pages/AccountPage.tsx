import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clapperboard,
  Clock,
  ExternalLink,
  Film,
  Flame,
  Globe,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Mic,
  Palette,
  Send,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Tv,
  Upload,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { FollowListModal } from '../components/FollowListModal';
import { Header } from '../components/Header';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticDisplayName,
  CosmeticProfileCardShell,
  CosmeticTitleTag,
} from '../components/ProfileCosmeticDisplay';
import { ProfileCosmeticsStudio } from '../components/ProfileCosmeticsStudio';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  cancelAdultAccessRequest,
  submitAdultAccessRequest,
  subscribeMyAdultAccessRequest,
} from '../services/adultAccess';
import {
  ProfileFollowStats,
  subscribeFollowStats,
  subscribeMyFollowingSet,
} from '../services/communitySocial';
import { compressAvatarFile } from '../services/firestoreData';
import { countEquippedCosmetics } from '../services/profileCosmetics';
import type { AdultAccessRequest } from '../types/anime';

export function AccountPage() {
  const {
    user,
    authReady,
    accountLoaded,
    userAccount,
    isAdmin,
    isSuperAdmin,
    publicProfile,
    openAuthModal,
    updatePublicProfile,
    sendVerificationEmailAction,
  } = useAuth();
  const {
    categoryVisibility,
    isAdultEnabled,
    saveCategoryVisibility,
    seasonalConfig,
    saveSeasonalConfig,
  } = useBranding();

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const urlTab = rawTab === 'store' || rawTab === 'customizations' ? 'store' : 'identity';
  const [activeTab, setActiveTab] = useState<'identity' | 'store'>(urlTab);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [followStats, setFollowStats] = useState<ProfileFollowStats>({
    followersCount: 0,
    followingCount: 0,
    followerIds: [],
    followingIds: [],
    isFollowing: false,
  });
  const [myFollowingSet, setMyFollowingSet] = useState<Set<string>>(new Set());
  const [followModalMode, setFollowModalMode] = useState<'followers' | 'following' | null>(null);
  const [busyAccessKey, setBusyAccessKey] = useState<string | null>(null);
  const [accessFeedback, setAccessFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [adultRequest, setAdultRequest] = useState<AdultAccessRequest | null>(null);
  const [adultConfirmAge, setAdultConfirmAge] = useState(false);
  const [adultRequestNote, setAdultRequestNote] = useState('');
  const [adultRequestBusy, setAdultRequestBusy] = useState(false);
  const [adultRequestFeedback, setAdultRequestFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  const switchTab = (tab: 'identity' | 'store') => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.delete('section');
    if (tab === 'store') {
      next.set('tab', 'store');
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (publicProfile) {
      setDisplayName(publicProfile.displayName);
      setBio(publicProfile.bio);
      setAvatarUrl(publicProfile.avatarUrl);
      setIsPublic(publicProfile.isPublic);
    } else if (user) {
      setDisplayName(user.displayName || user.email?.split('@')[0] || 'Anime Fan');
    }
  }, [publicProfile, user]);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const t = window.setTimeout(() => setVerifyCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [verifyCooldown]);

  useEffect(() => {
    if (!user?.uid) return;
    const unsubStats = subscribeFollowStats(user.uid, user.uid, setFollowStats);
    const unsubSet = subscribeMyFollowingSet(user.uid, setMyFollowingSet);
    return () => {
      unsubStats();
      unsubSet();
    };
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || !user.emailVerified || isSuperAdmin) {
      setAdultRequest(null);
      return;
    }
    return subscribeMyAdultAccessRequest(user.uid, (req) => {
      setAdultRequest(req);
      if (req?.reason) {
        setAdultRequestNote((prev) => prev || req.reason);
      }
    });
  }, [user?.uid, user?.emailVerified, isSuperAdmin]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process avatar image.',
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await updatePublicProfile({
        displayName,
        bio,
        avatarUrl,
        isPublic,
      });
      setFeedback({ type: 'ok', text: 'Profile settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerification = async () => {
    if (verifyCooldown > 0) return;
    try {
      await sendVerificationEmailAction();
      setVerifyCooldown(60);
      setFeedback({
        type: 'ok',
        text: 'Verification email sent. Refresh after confirming your inbox.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not send verification email.',
      });
    }
  };

  const handleToggleGlobalSection = async (
    field:
      | 'animeEnabled'
      | 'moviesEnabled'
      | 'tvSeriesEnabled'
      | 'aiDramasEnabled'
      | 'karaokeEnabled'
      | 'publicStreamingEnabled',
    label: string
  ) => {
    if (!isSuperAdmin || busyAccessKey) return;
    const nextVal = !categoryVisibility[field];
    setBusyAccessKey(field);
    setAccessFeedback(null);
    try {
      await saveCategoryVisibility({ [field]: nextVal });
      setAccessFeedback({
        type: 'ok',
        text:
          field === 'publicStreamingEnabled'
            ? nextVal
              ? 'Public Streaming Access is now ON — guests can stream without signing in (18+ remains private).'
              : 'Public Streaming Access is now OFF — users must sign in to stream.'
            : nextVal
              ? `${label} is now ON for all users.`
              : `${label} is now OFF for regular users (Admin retains access).`,
      });
    } catch (err) {
      setAccessFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Could not update ${label} access.`,
      });
    } finally {
      setBusyAccessKey(null);
    }
  };

  const handleToggleChristmasTheme = async () => {
    if (!isSuperAdmin || busyAccessKey) return;
    const nextVal = !seasonalConfig.christmasEnabled;
    setBusyAccessKey('christmasEnabled');
    setAccessFeedback(null);
    try {
      await saveSeasonalConfig({ christmasEnabled: nextVal });
      setAccessFeedback({
        type: 'ok',
        text: nextVal
          ? 'Christmas Theme is now ON globally (Midnight Pine, Crimson & Warm Gold + snowfall & holiday accents).'
          : 'Christmas Theme is now OFF globally — standard saved branding restored.',
      });
    } catch (err) {
      setAccessFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update Christmas Theme.',
      });
    } finally {
      setBusyAccessKey(null);
    }
  };

  const handleSubmitAdultAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified || isSuperAdmin) return;
    if (!adultConfirmAge) {
      setAdultRequestFeedback({
        type: 'err',
        text: 'Please confirm that you are 18+ and acknowledge sensitive content.',
      });
      return;
    }
    setAdultRequestBusy(true);
    setAdultRequestFeedback(null);
    try {
      await submitAdultAccessRequest({
        uid: user.uid,
        email: user.email || '',
        displayName:
          publicProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Member',
        reason: adultRequestNote,
        confirmedAdultAge: adultConfirmAge,
      });
      setAdultRequestFeedback({
        type: 'ok',
        text: '18+ access request sent to the App Owner for review.',
      });
    } catch (err) {
      setAdultRequestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not submit 18+ access request.',
      });
    } finally {
      setAdultRequestBusy(false);
    }
  };

  const handleWithdrawAdultAccessRequest = async () => {
    if (!user || adultRequestBusy) return;
    setAdultRequestBusy(true);
    setAdultRequestFeedback(null);
    try {
      await cancelAdultAccessRequest(user.uid);
      setAdultConfirmAge(false);
      setAdultRequestFeedback({ type: 'ok', text: '18+ access request withdrawn.' });
    } catch (err) {
      setAdultRequestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not withdraw request.',
      });
    } finally {
      setAdultRequestBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-5xl mx-auto px-2.5 sm:px-4 md:px-6 py-3 sm:py-8 space-y-3.5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 sm:gap-4">
          <div>
            <p className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              Account &amp; Community Identity
            </p>
            <h1 className="font-display text-lg sm:text-2xl md:text-3xl font-bold text-primary">
              My Profile
            </h1>
          </div>

          {user && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1.5 p-0.5 sm:p-1 rounded-lg sm:rounded-xl bg-surface border border-subtle shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => switchTab('identity')}
                className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'identity'
                    ? 'bg-accent text-accent-contrast'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <UserIcon className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                Profile Settings
              </button>
              <button
                type="button"
                onClick={() => switchTab('store')}
                className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'store'
                    ? 'bg-accent text-accent-contrast'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <img
                  src="/assets/aistudio/zeo_logo__1__de92e77a.png"
                  alt=""
                  className="w-3 h-3 sm:w-4 sm:h-4 rounded object-cover shrink-0"
                />
                Zeo Store
                {countEquippedCosmetics(publicProfile?.cosmetics) > 0 && (
                  <span className="font-mono text-[9px] sm:text-[10px] opacity-85">
                    ({countEquippedCosmetics(publicProfile?.cosmetics)})
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
            Loading account…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-center space-y-3 sm:space-y-4">
            <p className="text-xs sm:text-sm text-secondary">
              Sign in to customize your community profile and manage visibility.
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
          <div className="space-y-4 sm:space-y-6">
            {/* Membership & Brand Plans Card inside Profile (Owner only) */}
            {isSuperAdmin ? (
              <div className="rounded-2xl bg-surface border border-accent/50 p-3.5 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
                        Root Owner Governance
                      </p>
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-accent/15 text-accent">
                        <ShieldCheck className="w-3 h-3" />
                        Admin
                      </span>
                    </div>
                    <h2 className="font-display text-lg font-bold text-primary">
                      Owner Governance &amp; Global Rebranding
                    </h2>
                    <p className="text-xs text-secondary">
                      Customize global app name, fonts, background colors, logo, category/18+ visibility, and playback server settings.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 sm:gap-2 shrink-0 w-full sm:w-auto">
                    <Link
                      to="/owner_dashboard"
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2 sm:px-4 rounded-md sm:rounded-xl bg-elevated border border-accent/60 hover:border-accent text-accent text-[10px] sm:text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3 h-3 sm:w-4 sm:h-4" />
                      Owner Dashboard
                    </Link>
                    <Link
                      to="/ads_dashboard"
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2 sm:px-4 rounded-md sm:rounded-xl bg-elevated border border-strong hover:border-accent text-primary text-[10px] sm:text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Megaphone className="w-3 h-3 sm:w-4 sm:h-4 text-accent" />
                      Ads Dashboard
                    </Link>
                    <Link
                      to="/rebrand"
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2 sm:px-4 rounded-md sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-[10px] sm:text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Palette className="w-3 h-3 sm:w-4 sm:h-4" />
                      Global Rebranding
                    </Link>
                  </div>
                </div>

                {/* Quick On/Off Section Toggles for All Users (Owner Only) */}
                <div className="pt-3 border-t border-subtle space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-primary">
                        All-Users Section Access (On / Off)
                      </p>
                      <p className="text-[11px] text-secondary">
                        Control which sections regular users can access. 18+ is enabled strictly per user account inside the Owner Dashboard.
                      </p>
                    </div>
                  </div>

                  {accessFeedback && (
                    <div
                      className={`rounded-lg px-3 py-2 text-xs font-medium ${
                        accessFeedback.type === 'ok'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      {accessFeedback.text}
                    </div>
                  )}

                  {/* Quick Public vs Login-Required Streaming Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(categoryVisibility.publicStreamingEnabled)}
                    disabled={Boolean(busyAccessKey)}
                    onClick={() =>
                      handleToggleGlobalSection('publicStreamingEnabled', 'Public Streaming Access')
                    }
                    className={`w-full flex items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                      categoryVisibility.publicStreamingEnabled
                        ? 'bg-accent/10 border-accent/50 hover:border-accent'
                        : 'bg-elevated border-strong hover:border-cta/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {categoryVisibility.publicStreamingEnabled ? (
                          <Globe className="w-3.5 h-3.5 text-accent shrink-0" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-cta shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-primary">
                          Public Streaming Access
                        </span>
                      </div>
                      <p className="text-[10px] text-secondary mt-0.5">
                        {categoryVisibility.publicStreamingEnabled
                          ? 'Guests can watch Anime, Movies, TV Series, AI Dramas & Karaoke without logging in (18+ stays private).'
                          : 'Login required to stream Anime, Movies, TV Series, AI Dramas & Karaoke (18+ stays private).'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                        busyAccessKey === 'publicStreamingEnabled'
                          ? 'bg-elevated text-secondary'
                          : categoryVisibility.publicStreamingEnabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-200 border border-rose-500/40'
                      }`}
                    >
                      {busyAccessKey === 'publicStreamingEnabled'
                        ? '…'
                        : categoryVisibility.publicStreamingEnabled
                          ? 'ON · Public'
                          : 'OFF · Login Only'}
                    </span>
                  </button>

                  {/* Quick Christmas Seasonal Theme Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(seasonalConfig.christmasEnabled)}
                    disabled={Boolean(busyAccessKey)}
                    onClick={() => void handleToggleChristmasTheme()}
                    className={`w-full flex items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                      seasonalConfig.christmasEnabled
                        ? 'bg-accent/10 border-accent/50 hover:border-accent'
                        : 'bg-elevated border-strong hover:border-accent/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Snowflake className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span className="text-xs font-semibold text-primary">
                          Christmas Seasonal Theme
                        </span>
                      </div>
                      <p className="text-[10px] text-secondary mt-0.5">
                        {seasonalConfig.christmasEnabled
                          ? 'Midnight Pine, Crimson & Warm Gold palette, snowfall, garland, and countdown are active globally.'
                          : 'Off — using your saved Global Rebranding palette without holiday overlays.'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                        busyAccessKey === 'christmasEnabled'
                          ? 'bg-elevated text-secondary'
                          : seasonalConfig.christmasEnabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-elevated text-secondary border border-strong'
                      }`}
                    >
                      {busyAccessKey === 'christmasEnabled'
                        ? '…'
                        : seasonalConfig.christmasEnabled
                          ? 'ON · Holiday'
                          : 'OFF'}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {(
                      [
                        {
                          field: 'animeEnabled' as const,
                          label: 'Anime',
                          sub: 'Public',
                          icon: <Tv className="w-3.5 h-3.5 text-accent shrink-0" />,
                        },
                        {
                          field: 'moviesEnabled' as const,
                          label: 'Movies',
                          sub: 'Public',
                          icon: <Film className="w-3.5 h-3.5 text-accent shrink-0" />,
                        },
                        {
                          field: 'tvSeriesEnabled' as const,
                          label: 'TV Series',
                          sub: 'Public',
                          icon: <Clapperboard className="w-3.5 h-3.5 text-accent shrink-0" />,
                        },
                        {
                          field: 'aiDramasEnabled' as const,
                          label: 'AI Dramas',
                          sub: 'Public',
                          icon: <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />,
                        },
                        {
                          field: 'karaokeEnabled' as const,
                          label: 'Karaoke',
                          sub: 'Public',
                          icon: <Mic className="w-3.5 h-3.5 text-accent shrink-0" />,
                        },
                      ]
                    ).map((item) => {
                      const enabled = Boolean(categoryVisibility[item.field]);
                      const busy = busyAccessKey === item.field;
                      return (
                        <button
                          key={item.field}
                          type="button"
                          disabled={Boolean(busyAccessKey)}
                          onClick={() => handleToggleGlobalSection(item.field, item.label)}
                          aria-pressed={enabled}
                          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                            enabled
                              ? 'bg-accent/10 border-accent/50 hover:border-accent'
                              : 'bg-elevated border-subtle hover:border-strong'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {item.icon}
                              <span className="text-xs font-semibold text-primary truncate">
                                {item.label}
                              </span>
                            </div>
                            <p className="text-[10px] text-secondary mt-0.5 truncate">
                              {item.sub}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              busy
                                ? 'bg-elevated text-secondary'
                                : enabled
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-canvas text-secondary border border-subtle'
                            }`}
                          >
                            {busy ? '…' : enabled ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      );
                    })}
                    <Link
                      to="/owner_dashboard#adult-access-section"
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border bg-rose-500/10 border-rose-500/40 hover:border-rose-400 text-left transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span className="text-xs font-semibold text-primary truncate">
                            18+
                          </span>
                        </div>
                        <p className="text-[10px] text-secondary mt-0.5 truncate">
                          Per-User Only
                        </p>
                      </div>
                      <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-200 border border-rose-500/40">
                        Manage
                      </span>
                    </Link>
                  </div>
                </div>
              </div>
            ) : isAdmin ? (
              <div className="rounded-2xl bg-surface border border-accent/50 p-3.5 sm:p-5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
                    Administrator
                  </p>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-accent/15 text-accent">
                    <Sparkles className="w-3 h-3" />
                    Admin Access
                  </span>
                </div>
                <p className="text-xs text-secondary">
                  Your account has administrator privileges across the community feed.
                </p>
              </div>
            ) : null}
            {/* Restriction Banner */}
            {(publicProfile?.isHidden || publicProfile?.postingSuspended) && (
              <div className="rounded-2xl bg-[#28151F] border border-[#D9314F]/50 p-3.5 sm:p-4 flex items-start gap-2.5 sm:gap-3">
                <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5 text-[#D9314F] shrink-0 mt-0.5" />
                <div className="text-xs text-[#FFD1D9] space-y-1">
                  <p className="font-semibold">Community restriction active</p>
                  <p>
                    {publicProfile.isHidden && 'Your public profile is hidden by moderation. '}
                    {publicProfile.postingSuspended &&
                      'Posting comments is currently suspended. '}
                    {publicProfile.moderationNote && `Reason: ${publicProfile.moderationNote}`}
                  </p>
                </div>
              </div>
            )}

            {/* Email Verification Card */}
            <div className="rounded-2xl bg-surface border border-subtle p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-secondary flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent" />
                  {user.email}
                </p>
                <p className="text-xs text-muted flex items-center gap-1.5">
                  {user.emailVerified ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#95DDC2]" />
                      <span className="text-[#95DDC2]">Email verified for community posting</span>
                    </>
                  ) : (
                    <span>Email not verified yet — verification is required to comment</span>
                  )}
                </p>
              </div>
              {!user.emailVerified && (
                <button
                  type="button"
                  disabled={verifyCooldown > 0}
                  onClick={() => void handleSendVerification()}
                  className="min-h-[34px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary disabled:opacity-50 cursor-pointer self-start sm:self-auto"
                >
                  {verifyCooldown > 0
                    ? `Resend in ${verifyCooldown}s`
                    : 'Send verification email'}
                </button>
              )}
            </div>

            {/* Per-User 18+ Sensitive Content Access Request Card */}
            {!isSuperAdmin && (
              <div className="rounded-2xl bg-surface border border-subtle p-3.5 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-cta/15 border border-cta/30 flex items-center justify-center shrink-0">
                      <Flame className="w-4 h-4 text-[#FF8599]" />
                    </div>
                    <div>
                      <h2 className="text-xs sm:text-sm font-bold text-primary">
                        18+ Sensitive Content Access
                      </h2>
                      <p className="text-[11px] text-secondary">
                        Enabled individually per user account by the App Owner.
                      </p>
                    </div>
                  </div>
                  {accountLoaded && (isAdultEnabled || userAccount?.adultContentEnabled) ? (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#122620] border border-[#2C6B53] text-[11px] font-semibold text-[#95DDC2]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Enabled on Your Account
                      </span>
                      <Link
                        to="/adult"
                        className="min-h-[32px] px-3 inline-flex items-center rounded-lg bg-cta hover:bg-cta-hover text-cta-contrast text-xs font-semibold whitespace-nowrap"
                      >
                        Open 18+ Tab
                      </Link>
                    </div>
                  ) : adultRequest?.status === 'pending' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent/15 border border-accent/35 text-[11px] font-semibold text-accent">
                      <Clock className="w-3.5 h-3.5" />
                      Pending Owner Review
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated border border-subtle text-[11px] font-semibold text-secondary">
                      <Lock className="w-3 h-3" />
                      Locked
                    </span>
                  )}
                </div>

                {adultRequestFeedback && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                      adultRequestFeedback.type === 'ok'
                        ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                        : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                    }`}
                  >
                    {adultRequestFeedback.text}
                  </div>
                )}

                {!(accountLoaded && (isAdultEnabled || userAccount?.adultContentEnabled)) && (
                  <>
                    {!user.emailVerified ? (
                      <p className="text-xs text-muted">
                        Verify your email address above before submitting an 18+ access request.
                      </p>
                    ) : adultRequest?.status === 'pending' ? (
                      <div className="rounded-xl bg-canvas border border-subtle p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-secondary">
                            Request submitted on{' '}
                            <span className="font-mono text-primary">
                              {new Date(adultRequest.updatedAtMs).toLocaleString()}
                            </span>
                            . Once approved by the App Owner, the 18+ tab unlocks for your account.
                          </p>
                          {adultRequest.reason && (
                            <p className="text-[11px] text-muted truncate">
                              Note: &ldquo;{adultRequest.reason}&rdquo;
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={adultRequestBusy}
                          onClick={() => void handleWithdrawAdultAccessRequest()}
                          className="min-h-[32px] px-3 rounded-lg bg-elevated border border-strong text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer disabled:opacity-50 shrink-0 self-start sm:self-auto"
                        >
                          {adultRequestBusy ? 'Withdrawing…' : 'Withdraw Request'}
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={(e) => void handleSubmitAdultAccessRequest(e)} className="space-y-2.5">
                        {adultRequest?.status === 'rejected' && (
                          <div className="rounded-xl bg-[#28151F] border border-cta/40 p-3 text-xs text-[#FFD1D9] space-y-0.5">
                            <p className="font-semibold">Previous 18+ access request was declined</p>
                            {adultRequest.reviewNote && (
                              <p className="text-[11px] opacity-90">
                                Owner note: {adultRequest.reviewNote}
                              </p>
                            )}
                          </div>
                        )}
                        <label className="flex items-start gap-2.5 rounded-xl bg-canvas border border-subtle p-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={adultConfirmAge}
                            onChange={(e) => setAdultConfirmAge(e.target.checked)}
                            className="w-4 h-4 mt-0.5 accent-cta shrink-0"
                          />
                          <span className="text-xs text-secondary leading-relaxed">
                            I confirm that I am <strong className="text-primary">18+ years old</strong> and
                            request permission to access sensitive 18+ content on my account.
                          </span>
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            maxLength={300}
                            value={adultRequestNote}
                            onChange={(e) => setAdultRequestNote(e.target.value)}
                            placeholder="Optional short note for the App Owner…"
                            className="flex-1 min-h-[38px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                          />
                          <button
                            type="submit"
                            disabled={adultRequestBusy || !adultConfirmAge}
                            className="min-h-[38px] px-4 rounded-xl bg-cta hover:bg-cta-hover text-cta-contrast text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {adultRequestBusy ? 'Submitting…' : 'Request 18+ Access'}
                          </button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Store Tab */}
            {activeTab === 'store' ? (
              <ProfileCosmeticsStudio />
            ) : (
            /* Profile Form */
            <form
              onSubmit={handleSave}
              className="rounded-2xl bg-surface border border-subtle p-3.5 sm:p-6 space-y-4 sm:space-y-5"
            >
              {feedback && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs ${
                    feedback.type === 'ok'
                      ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                      : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Avatar & Equipped Cosmetic Summary */}
              <CosmeticProfileCardShell
                themeId={publicProfile?.cosmetics?.profileTheme}
                effectId={publicProfile?.cosmetics?.profileEffect}
                innerClassName="p-4 md:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <CosmeticAvatar
                      avatarUrl={avatarUrl}
                      displayName={displayName || 'Anime Fan'}
                      avatarFrameId={publicProfile?.cosmetics?.avatarFrame}
                      size="lg"
                    />
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold text-primary">
                          <CosmeticDisplayName
                            name={displayName || 'Anime Fan'}
                            nameColorId={publicProfile?.cosmetics?.nameColor}
                          />
                        </span>
                        <CosmeticBadgeChip badgeId={publicProfile?.cosmetics?.badge} compact />
                      </div>
                      {publicProfile?.cosmetics?.title && (
                        <p className="text-xs">
                          <CosmeticTitleTag titleId={publicProfile.cosmetics.title} />
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-0.5">
                        <label className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap">
                          <Upload className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                          Upload avatar
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleAvatarChange}
                            className="hidden"
                          />
                        </label>
                        {avatarUrl && (
                          <button
                            type="button"
                            onClick={() => setAvatarUrl('')}
                            className="inline-flex items-center gap-1 min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-medium text-[#FFD1D9] cursor-pointer whitespace-nowrap"
                          >
                            <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => switchTab('store')}
                    className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-accent/50 hover:border-accent text-[11px] sm:text-xs font-semibold text-accent cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <img
                      src="/assets/aistudio/zeo_logo__1__de92e77a.png"
                      alt=""
                      className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded object-cover shrink-0"
                    />
                    <span className="sm:hidden">Open Zeo Store</span>
                    <span className="hidden sm:inline">Open Zeo Store (Cosmetics &amp; Coin Hub)</span>
                  </button>
                </div>

                {/* Followers / Following & Community Quick Bar */}
                <div className="mt-3.5 sm:mt-4 pt-3 sm:pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setFollowModalMode('followers')}
                      className="inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] sm:text-xs transition-colors cursor-pointer"
                    >
                      <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                      <span className="font-mono font-bold tabular-nums text-primary">
                        {followStats.followersCount}
                      </span>
                      <span className="text-secondary">Followers</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFollowModalMode('following')}
                      className="inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] sm:text-xs transition-colors cursor-pointer"
                    >
                      <span className="font-mono font-bold tabular-nums text-primary">
                        {followStats.followingCount}
                      </span>
                      <span className="text-secondary">Following</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <Link
                      to="/community"
                      className="inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] sm:text-xs font-medium text-primary hover:text-accent transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                      Forum
                    </Link>
                    <Link
                      to="/messages"
                      className="inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] sm:text-xs font-medium text-primary hover:text-accent transition-colors whitespace-nowrap"
                    >
                      <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                      Messages
                    </Link>
                  </div>
                </div>
              </CosmeticProfileCardShell>

              {/* Display Name */}
              <div className="space-y-1.5">
                <label htmlFor="profile-display-name" className="block text-xs font-semibold text-secondary">
                  Display name (max 40 characters)
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={40}
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-xs sm:text-sm text-primary focus:outline-none focus:border-accent"
                />
              </div>

              {/* Bio */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="profile-bio" className="block text-xs font-semibold text-secondary">
                    Bio (max 300 characters)
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-muted">
                    {bio.length}/300
                  </span>
                </div>
                <textarea
                  id="profile-bio"
                  rows={3}
                  maxLength={300}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Share your favorite anime genres or all-time top series…"
                  className="w-full rounded-xl bg-canvas border border-strong p-3 text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                />
              </div>

              {/* Public Toggle */}
              <label className="flex items-start gap-2.5 sm:gap-3 rounded-xl bg-elevated/70 border border-strong p-3.5 sm:p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-accent"
                />
                <div className="space-y-0.5">
                  <span className="text-xs sm:text-sm font-semibold text-primary block">
                    Make my profile public
                  </span>
                  <span className="text-[11px] sm:text-xs text-muted block">
                    Required to post comments in episode discussions. Your email is never shown on
                    your public profile.
                  </span>
                </div>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-1 sm:pt-2">
                <Link
                  to={`/profile/${encodeURIComponent(user.uid)}`}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary whitespace-nowrap"
                >
                  <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  View public profile
                </Link>
                <button
                  type="submit"
                  disabled={saving || !displayName.trim()}
                  className="min-h-[36px] sm:min-h-[44px] px-4 sm:px-6 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap"
                >
                  {saving ? 'Saving…' : 'Save profile'}
                </button>
              </div>
            </form>
            )}
          </div>
        )}
      </main>

      <FollowListModal
        open={followModalMode !== null}
        title={followModalMode === 'followers' ? 'Followers' : 'Following'}
        userIds={
          followModalMode === 'followers'
            ? followStats.followerIds
            : followStats.followingIds
        }
        myFollowingSet={myFollowingSet}
        onClose={() => setFollowModalMode(null)}
      />

      <SupportFooter />
    </div>
  );
}
