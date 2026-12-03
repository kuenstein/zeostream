import { useEffect } from 'react';
import {
  Ban,
  Banknote,
  Calendar,
  Check,
  Coins,
  Crown,
  Download,
  Flame,
  Megaphone,
  Minus,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { PHP_PER_GOLD } from '../../services/cosmeticWallet';
import {
  AdultAccessRequest,
  GoldWithdrawalRequest,
  SilverPackageOrder,
  WelcomeBannerTone,
} from '../../types/anime';

export interface OwnerManagedUserRow {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  adultContentEnabled: boolean;
  vidriftDownloadEnabled: boolean;
  isGrantedAdmin: boolean;
  isOwnerEmail: boolean;
}

export interface OwnerWalletSummary {
  bronzeBalance: number;
  silverBalance: number;
  earnedSilverBalance: number;
  goldBalance: number;
  activeMinutes: number;
  activeDays: number;
  lastActivityPingAtMs: number;
}

function ModalShell({
  open,
  onClose,
  titleId,
  eyebrow,
  title,
  icon,
  busy = false,
  danger = false,
  maxWidth = 'max-w-lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  titleId: string;
  eyebrow: string;
  title: string;
  icon: React.ReactNode;
  busy?: boolean;
  danger?: boolean;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} rounded-2xl bg-surface border ${
          danger ? 'border-cta/60' : 'border-strong'
        } p-4 sm:p-6 space-y-4 my-auto shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-subtle pb-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                danger
                  ? 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                  : 'bg-elevated border-strong text-accent'
              }`}
            >
              {icon}
            </div>
            <div className="min-w-0">
              <p
                className={`text-[11px] font-semibold tracking-wide ${
                  danger ? 'text-[#FFD1D9]' : 'text-accent'
                }`}
              >
                {eyebrow}
              </p>
              <h3 id={titleId} className="font-display text-base sm:text-lg font-bold text-primary truncate">
                {title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-elevated border border-strong text-secondary hover:text-primary cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

export function WelcomeBannerModal({
  open,
  onClose,
  bannerEnabled,
  setBannerEnabled,
  bannerBadge,
  setBannerBadge,
  bannerTitle,
  setBannerTitle,
  bannerSubtitle,
  setBannerSubtitle,
  bannerTone,
  setBannerTone,
  savingBanner,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  bannerEnabled: boolean;
  setBannerEnabled: (v: boolean) => void;
  bannerBadge: string;
  setBannerBadge: (v: string) => void;
  bannerTitle: string;
  setBannerTitle: (v: string) => void;
  bannerSubtitle: string;
  setBannerSubtitle: (v: string) => void;
  bannerTone: WelcomeBannerTone;
  setBannerTone: (v: WelcomeBannerTone) => void;
  savingBanner: boolean;
  onSave: () => Promise<void>;
}) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      titleId="welcome-banner-modal-title"
      eyebrow="Homepage Ticker"
      title="Edit Welcome Banner"
      icon={<Megaphone className="w-4 h-4" />}
      busy={savingBanner}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 py-2 border-b border-subtle">
          <div>
            <p className="text-sm font-semibold text-primary">Banner Visibility</p>
            <p className="text-xs text-secondary">
              Show or hide the scrolling notice banner across the home catalog.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={bannerEnabled}
            onClick={() => setBannerEnabled(!bannerEnabled)}
            className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              bannerEnabled
                ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                : 'bg-elevated border-strong text-secondary'
            }`}
          >
            {bannerEnabled ? 'Visible · ON' : 'Hidden · OFF'}
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="modal-banner-badge" className="block text-xs font-semibold text-secondary">
              Badge Tag (max 32 chars)
            </label>
            <input
              id="modal-banner-badge"
              type="text"
              maxLength={32}
              value={bannerBadge}
              onChange={(e) => setBannerBadge(e.target.value)}
              placeholder="Welcome"
              className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary focus:outline-none focus:border-accent"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="modal-banner-tone" className="block text-xs font-semibold text-secondary">
              Banner Style
            </label>
            <select
              id="modal-banner-tone"
              value={bannerTone}
              onChange={(e) => setBannerTone(e.target.value as WelcomeBannerTone)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary focus:outline-none focus:border-accent"
            >
              <option value="accent">Welcome / Accent</option>
              <option value="info">Platform Info</option>
              <option value="warning">System Alert / Maintenance</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="modal-banner-title" className="block text-xs font-semibold text-secondary">
            Headline (max 100 chars)
          </label>
          <input
            id="modal-banner-title"
            type="text"
            maxLength={100}
            value={bannerTitle}
            onChange={(e) => setBannerTitle(e.target.value)}
            placeholder="Welcome to ZeoStream!"
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-sm font-semibold text-primary focus:outline-none focus:border-accent"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="modal-banner-subtitle" className="block text-xs font-semibold text-secondary">
            Message / Subtitle (max 300 chars)
          </label>
          <textarea
            id="modal-banner-subtitle"
            rows={2}
            maxLength={300}
            value={bannerSubtitle}
            onChange={(e) => setBannerSubtitle(e.target.value)}
            placeholder="Discover and stream anime, movies, TV series, and more…"
            className="w-full rounded-xl bg-canvas border border-strong p-3 text-xs text-primary focus:outline-none focus:border-accent"
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-secondary">Live Preview</p>
          <div
            className={`banner-marquee-container rounded-xl border px-3.5 py-2.5 overflow-hidden ${
              bannerTone === 'warning'
                ? 'bg-[#251714] border-[#8F4A28] text-[#FFE8D9]'
                : bannerTone === 'info'
                  ? 'bg-[#101C2B] border-[#28558A] text-[#E6F1FF]'
                  : 'bg-canvas border-accent/40 text-primary'
            }`}
          >
            <div className="banner-marquee-track motion-reduce:w-full motion-reduce:overflow-hidden">
              {[0, 1].map((halfIdx) => (
                <div
                  key={halfIdx}
                  aria-hidden={halfIdx === 1}
                  className={`flex items-center shrink-0 ${halfIdx === 1 ? 'motion-reduce:hidden' : ''}`}
                >
                  {[0, 1, 2].map((copyIdx) => (
                    <div
                      key={copyIdx}
                      aria-hidden={copyIdx > 0}
                      className={`flex items-center gap-2 pr-8 shrink-0 whitespace-nowrap ${
                        copyIdx > 0 ? 'motion-reduce:hidden' : ''
                      }`}
                    >
                      {bannerBadge.trim() && (
                        <>
                          <span
                            className={`text-[11px] font-semibold ${
                              bannerTone === 'warning'
                                ? 'text-[#FDBA74]'
                                : bannerTone === 'info'
                                  ? 'text-[#7DD3FC]'
                                  : 'text-accent'
                            }`}
                          >
                            {bannerBadge.trim()}
                          </span>
                          <span aria-hidden="true" className="text-muted">
                            ·
                          </span>
                        </>
                      )}
                      <span className="font-display text-xs sm:text-sm font-bold">
                        {bannerTitle.trim() || 'Welcome to ZeoStream!'}
                      </span>
                      {bannerSubtitle.trim() && (
                        <>
                          <span aria-hidden="true" className="text-muted">
                            —
                          </span>
                          <span className="text-xs text-secondary">{bannerSubtitle.trim()}</span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={savingBanner}
            onClick={() => {
              setBannerEnabled(true);
              setBannerBadge('Welcome');
              setBannerTitle('Welcome to ZeoStream!');
              setBannerSubtitle(
                'Discover and stream anime, movies, TV series, and more—with multi-server playback, watch history, and community discussions.'
              );
              setBannerTone('accent');
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-elevated border border-strong text-xs font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap"
          >
            Reset Default
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingBanner}
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingBanner}
              onClick={() => void onSave().then(() => onClose())}
              className="min-h-[40px] px-5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {savingBanner ? 'Saving…' : 'Save & Publish'}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export function ManageUserAccessModal({
  userRow,
  currentOwnerUid,
  busyUserKey,
  onClose,
  onToggleAdmin,
  onToggleUserFlag,
  onToggleAdultAccess,
  onOpenWallet,
  onRequestDelete,
}: {
  userRow: OwnerManagedUserRow | null;
  currentOwnerUid?: string;
  busyUserKey: string | null;
  onClose: () => void;
  onToggleAdmin: (row: OwnerManagedUserRow) => Promise<void>;
  onToggleUserFlag: (
    row: OwnerManagedUserRow,
    field: 'vidriftDownloadEnabled'
  ) => Promise<void>;
  onToggleAdultAccess: (row: OwnerManagedUserRow) => Promise<void>;
  onOpenWallet: (row: OwnerManagedUserRow) => void;
  onRequestDelete: (row: OwnerManagedUserRow) => void;
}) {
  if (!userRow) return null;

  const isBusy = Boolean(busyUserKey && busyUserKey.endsWith(`:${userRow.uid}`));

  return (
    <ModalShell
      open={Boolean(userRow)}
      onClose={onClose}
      titleId="manage-user-modal-title"
      eyebrow={userRow.email || 'Member Account'}
      title={userRow.displayName}
      icon={userRow.isOwnerEmail ? <Crown className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
      busy={isBusy}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 text-xs text-secondary pb-3 border-b border-subtle">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-elevated border border-strong flex items-center justify-center overflow-hidden shrink-0">
              {userRow.avatarUrl ? (
                <img src={userRow.avatarUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="font-display text-sm font-bold text-accent">
                  {(userRow.displayName[0] || 'U').toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-primary truncate">{userRow.displayName}</p>
              <p className="font-mono text-[11px] text-muted truncate">{userRow.uid}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenWallet(userRow);
            }}
            className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
          >
            <Coins className="w-3.5 h-3.5 text-accent" />
            Wallet &amp; Days
          </button>
        </div>

        {userRow.isOwnerEmail ? (
          <div className="py-4 px-3 rounded-xl bg-canvas border border-subtle text-xs text-secondary flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
            <span>
              Permanent Root Owner account has full governance, 18+, and VidRift Download access.
            </span>
          </div>
        ) : (
          <div className="divide-y divide-subtle">
            <div className="py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  App Admin Access
                </p>
                <p className="text-xs text-secondary">
                  Grants full admin rights across catalog tools and branding settings.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userRow.isGrantedAdmin}
                disabled={busyUserKey === `admin:${userRow.uid}`}
                onClick={() => void onToggleAdmin(userRow)}
                className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  userRow.isGrantedAdmin
                    ? 'bg-accent/15 border-accent text-accent'
                    : 'bg-elevated border-strong text-secondary hover:text-primary'
                }`}
              >
                {busyUserKey === `admin:${userRow.uid}`
                  ? 'Saving…'
                  : userRow.isGrantedAdmin
                    ? 'Admin · ON'
                    : 'Admin · OFF'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#FF8599] shrink-0" />
                  18+ Sensitive Content Tab
                </p>
                <p className="text-xs text-secondary">
                  Unlocks the private 18+ catalog tab for this verified account.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userRow.adultContentEnabled}
                disabled={busyUserKey === `adult:${userRow.uid}`}
                onClick={() => void onToggleAdultAccess(userRow)}
                className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  userRow.adultContentEnabled
                    ? 'bg-cta/15 border-cta/60 text-[#FF8599]'
                    : 'bg-elevated border-strong text-secondary hover:text-primary'
                }`}
              >
                {busyUserKey === `adult:${userRow.uid}`
                  ? 'Saving…'
                  : userRow.adultContentEnabled
                    ? '18+ · ON'
                    : '18+ · OFF'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-accent shrink-0" />
                  VidRift Download Button
                </p>
                <p className="text-xs text-secondary">
                  Shows the VidRift download button in the main Watch &amp; 18+ players.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userRow.vidriftDownloadEnabled}
                disabled={busyUserKey === `vidriftDownloadEnabled:${userRow.uid}`}
                onClick={() => void onToggleUserFlag(userRow, 'vidriftDownloadEnabled')}
                className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  userRow.vidriftDownloadEnabled
                    ? 'bg-accent/15 border-accent text-accent'
                    : 'bg-elevated border-strong text-secondary hover:text-primary'
                }`}
              >
                {busyUserKey === `vidriftDownloadEnabled:${userRow.uid}`
                  ? 'Saving…'
                  : userRow.vidriftDownloadEnabled
                    ? 'VidRift · ON'
                    : 'VidRift · OFF'}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-subtle">
          {!userRow.isOwnerEmail && userRow.uid !== currentOwnerUid ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestDelete(userRow);
              }}
              className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/45 hover:bg-cta/20 text-[#FFD1D9] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Account
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function AdjustUserWalletModal({
  userRow,
  wallet,
  silverAmount,
  silverNote,
  activeDaysInput,
  busyUserKey,
  onChangeSilverAmount,
  onChangeSilverNote,
  onChangeActiveDays,
  onAdjustSilver,
  onSetActiveDays,
  onClose,
}: {
  userRow: OwnerManagedUserRow | null;
  wallet?: OwnerWalletSummary;
  silverAmount: string;
  silverNote: string;
  activeDaysInput: string;
  busyUserKey: string | null;
  onChangeSilverAmount: (val: string) => void;
  onChangeSilverNote: (val: string) => void;
  onChangeActiveDays: (val: string) => void;
  onAdjustSilver: (row: OwnerManagedUserRow, mode: 'add' | 'deduct') => Promise<void>;
  onSetActiveDays: (row: OwnerManagedUserRow) => Promise<void>;
  onClose: () => void;
}) {
  if (!userRow) return null;

  const bronze = wallet?.bronzeBalance ?? 0;
  const silver = wallet?.silverBalance ?? 0;
  const earnedSilver = wallet?.earnedSilverBalance ?? 0;
  const gold = wallet?.goldBalance ?? 0;
  const days = wallet?.activeDays ?? 1;
  const busy =
    busyUserKey === `silver:${userRow.uid}` || busyUserKey === `days:${userRow.uid}`;

  return (
    <ModalShell
      open={Boolean(userRow)}
      onClose={onClose}
      titleId="wallet-user-modal-title"
      eyebrow={`Wallet & Tenure · ${userRow.email || userRow.uid}`}
      title={userRow.displayName}
      icon={<Coins className="w-4 h-4" />}
      busy={busy}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pb-3 border-b border-subtle">
          <div className="rounded-xl bg-canvas border border-subtle p-2.5">
            <p className="text-[11px] text-muted">Bronze</p>
            <p className="font-mono text-sm font-bold text-[#E2A97E] tabular-nums mt-0.5">
              {bronze.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl bg-canvas border border-subtle p-2.5">
            <p className="text-[11px] text-muted">Silver (Earned)</p>
            <p className="font-mono text-sm font-bold text-primary tabular-nums mt-0.5">
              {silver.toLocaleString()}
              <span className="text-[11px] text-[#95DDC2] font-normal"> ({earnedSilver})</span>
            </p>
          </div>
          <div className="rounded-xl bg-canvas border border-subtle p-2.5">
            <p className="text-[11px] text-muted">Zeo Currency</p>
            <p className="font-mono text-sm font-bold text-[#F59E0B] tabular-nums mt-0.5">
              {gold.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl bg-canvas border border-subtle p-2.5">
            <p className="text-[11px] text-muted">Active Streak</p>
            <p className="font-mono text-sm font-bold text-accent tabular-nums mt-0.5">
              {days}d
            </p>
          </div>
        </div>

        {/* Silver Adjustment */}
        <div className="space-y-2.5">
          <p className="text-sm font-semibold text-primary">Adjust Silver Balance</p>
          <div className="grid sm:grid-cols-3 gap-2">
            <input
              type="number"
              min={1}
              max={100000}
              placeholder="Amount (1–100k)"
              value={silverAmount}
              onChange={(e) => onChangeSilverAmount(e.target.value)}
              className="min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-mono text-primary focus:outline-none focus:border-accent"
            />
            <input
              type="text"
              maxLength={120}
              placeholder="Note / reason (optional)"
              value={silverNote}
              onChange={(e) => onChangeSilverNote(e.target.value)}
              className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary focus:outline-none focus:border-accent"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyUserKey === `silver:${userRow.uid}`}
              onClick={() => void onAdjustSilver(userRow, 'add')}
              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Silver
            </button>
            <button
              type="button"
              disabled={busyUserKey === `silver:${userRow.uid}` || silver <= 0}
              onClick={() => void onAdjustSilver(userRow, 'deduct')}
              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-[#FFD1D9] text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Minus className="w-3.5 h-3.5" />
              Deduct Silver
            </button>
          </div>
        </div>

        {/* Active Days Adjustment */}
        <div className="space-y-2.5 pt-3 border-t border-subtle">
          <p className="text-sm font-semibold text-primary">Set Active Tenure Days</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={1}
              max={3650}
              placeholder={`Current: ${days} days`}
              value={activeDaysInput}
              onChange={(e) => onChangeActiveDays(e.target.value)}
              className="w-40 min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-mono text-primary focus:outline-none focus:border-accent"
            />
            <button
              type="button"
              disabled={busyUserKey === `days:${userRow.uid}`}
              onClick={() => void onSetActiveDays(userRow)}
              className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Calendar className="w-3.5 h-3.5 text-accent" />
              Update Days
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ReviewAdultRequestModal({
  request,
  noteValue,
  busy,
  onChangeNote,
  onDecision,
  onClose,
}: {
  request: AdultAccessRequest | null;
  noteValue: string;
  busy: boolean;
  onChangeNote: (val: string) => void;
  onDecision: (req: AdultAccessRequest, decision: 'approved' | 'rejected') => Promise<void>;
  onClose: () => void;
}) {
  if (!request) return null;

  return (
    <ModalShell
      open={Boolean(request)}
      onClose={onClose}
      titleId="review-adult-modal-title"
      eyebrow="18+ Access Review"
      title={request.displayName}
      icon={<Flame className="w-4 h-4 text-[#FF8599]" />}
      busy={busy}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-canvas border border-subtle p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-primary">{request.email}</span>
            <span className="font-semibold uppercase text-accent">{request.status}</span>
          </div>
          <p className="font-mono text-[11px] text-muted">
            UID: {request.uid} · Updated {new Date(request.updatedAtMs).toLocaleString()}
          </p>
          <p className="text-secondary">
            Age confirmation:{' '}
            <strong className="text-primary">
              {request.confirmedAdultAge ? 'Confirmed 18+' : 'Not confirmed'}
            </strong>
          </p>
          {request.reason && (
            <p className="text-secondary pt-1 border-t border-subtle">
              Requester note: &ldquo;{request.reason}&rdquo;
            </p>
          )}
          {request.reviewNote && request.status !== 'pending' && (
            <p className="text-muted">Previous owner note: {request.reviewNote}</p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="modal-adult-review-note" className="block text-xs font-semibold text-secondary">
            Owner Review Note (optional)
          </label>
          <input
            id="modal-adult-review-note"
            type="text"
            maxLength={200}
            value={noteValue}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder="Optional note visible to requester…"
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary focus:outline-none focus:border-accent"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
          {request.status !== 'rejected' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDecision(request, 'rejected').then(() => onClose())}
              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-xs font-semibold text-[#FFD1D9] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Ban className="w-3.5 h-3.5" />
              {request.status === 'approved' ? 'Revoke 18+' : 'Decline'}
            </button>
          )}
          {request.status !== 'approved' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDecision(request, 'approved').then(() => onClose())}
              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#122620] border border-[#2C6B53] hover:bg-[#19332B] text-xs font-semibold text-[#95DDC2] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Approve &amp; Enable 18+
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

export function InspectSilverOrderModal({
  order,
  busy,
  onApprove,
  onReject,
  onClose,
}: {
  order: SilverPackageOrder | null;
  busy: boolean;
  onApprove: (order: SilverPackageOrder) => Promise<void>;
  onReject: (order: SilverPackageOrder) => Promise<void>;
  onClose: () => void;
}) {
  if (!order) return null;

  return (
    <ModalShell
      open={Boolean(order)}
      onClose={onClose}
      titleId="silver-order-modal-title"
      eyebrow="Silver Package QR Ph Order"
      title={`${order.packageName} · ₱${order.amountPhp.toLocaleString()}`}
      icon={<Coins className="w-4 h-4 text-[#CBD5E1]" />}
      busy={busy}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-canvas border border-subtle p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Payer</span>
            <span className="font-semibold text-primary">{order.payerName}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Account Email</span>
            <span className="text-secondary">{order.userEmail}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Silver Credit</span>
            <span className="font-mono font-bold text-[#95DDC2] tabular-nums">
              +{order.silverAmount.toLocaleString()} Silver
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Method &amp; Reference</span>
            <span className="font-mono text-primary">
              {order.method} · {order.referenceNumber}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Submitted</span>
            <span className="text-secondary tabular-nums">
              {new Date(order.createdAtMs).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Status</span>
            <span className="uppercase font-semibold text-accent">{order.status}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
          {order.status === 'submitted' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onReject(order).then(() => onClose())}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-xs font-semibold text-[#FFD1D9] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Ban className="w-3.5 h-3.5" />
                Reject Order
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onApprove(order).then(() => onClose())}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#122620] border border-[#2C6B53] hover:bg-[#19332B] text-xs font-semibold text-[#95DDC2] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                Verify &amp; Credit {order.silverAmount.toLocaleString()} Silver
              </button>
            </>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

export function ProcessWithdrawalModal({
  withdrawal,
  busy,
  onResolve,
  onClose,
}: {
  withdrawal: GoldWithdrawalRequest | null;
  busy: boolean;
  onResolve: (req: GoldWithdrawalRequest, decision: 'paid' | 'rejected') => Promise<void>;
  onClose: () => void;
}) {
  if (!withdrawal) return null;

  return (
    <ModalShell
      open={Boolean(withdrawal)}
      onClose={onClose}
      titleId="withdrawal-modal-title"
      eyebrow={`Zeo Cashout Request · 1 Gold = ₱${PHP_PER_GOLD}`}
      title={`${withdrawal.displayName} · ₱${withdrawal.amountPhp.toLocaleString()}`}
      icon={<Banknote className="w-4 h-4 text-[#F59E0B]" />}
      busy={busy}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-canvas border border-subtle p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Member</span>
            <span className="font-semibold text-primary">{withdrawal.displayName}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Email</span>
            <span className="text-secondary">{withdrawal.userEmail}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Conversion</span>
            <span className="font-mono font-bold text-[#F59E0B] tabular-nums">
              {withdrawal.goldAmount.toLocaleString()} Zeo → ₱{withdrawal.amountPhp.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Payout Account</span>
            <span className="font-mono text-primary">
              {withdrawal.method} · {withdrawal.accountName} · {withdrawal.accountNumber}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Requested</span>
            <span className="text-secondary tabular-nums">
              {new Date(withdrawal.createdAtMs).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Status</span>
            <span className="uppercase font-semibold text-accent">{withdrawal.status}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
          {withdrawal.status === 'pending' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onResolve(withdrawal, 'rejected').then(() => onClose())}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-xs font-semibold text-[#FFD1D9] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Ban className="w-3.5 h-3.5" />
                Reject &amp; Refund Gold
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onResolve(withdrawal, 'paid').then(() => onClose())}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#122620] border border-[#2C6B53] hover:bg-[#19332B] text-xs font-semibold text-[#95DDC2] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                Mark ₱{withdrawal.amountPhp.toLocaleString()} Paid
              </button>
            </>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

export function DeleteUserModal({
  userRow,
  deleteReason,
  deletingUser,
  onChangeReason,
  onConfirm,
  onClose,
}: {
  userRow: OwnerManagedUserRow | null;
  deleteReason: string;
  deletingUser: boolean;
  onChangeReason: (val: string) => void;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  if (!userRow) return null;

  return (
    <ModalShell
      open={Boolean(userRow)}
      onClose={onClose}
      titleId="delete-user-modal-title"
      eyebrow="Permanent Account Removal"
      title={`Delete ${userRow.displayName}?`}
      icon={<Trash2 className="w-4 h-4" />}
      busy={deletingUser}
      danger
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-canvas border border-subtle p-3 text-xs space-y-1">
          <p className="font-semibold text-primary">{userRow.displayName}</p>
          <p className="text-secondary">{userRow.email}</p>
          <p className="text-[11px] font-mono text-muted">UID: {userRow.uid}</p>
        </div>

        <p className="text-xs text-secondary leading-relaxed">
          This removes their account record, public profile, wallet &amp; coins, saved list, watch history, playlists, and any active admin or brand lease, and signs them out immediately. You can later allow re-sign-in from the Deleted Users filter.
        </p>

        <div className="space-y-1.5">
          <label htmlFor="delete-user-reason" className="block text-xs font-semibold text-secondary">
            Reason (optional)
          </label>
          <input
            id="delete-user-reason"
            type="text"
            maxLength={300}
            value={deleteReason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder="e.g., Policy violation, spam, or user request"
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs text-primary placeholder:text-muted focus:outline-none focus:border-cta"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={deletingUser}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deletingUser}
            onClick={() => void onConfirm()}
            className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#7F1D3A] hover:bg-[#9D2448] border border-cta/60 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deletingUser ? 'Deleting…' : 'Delete User Account'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ConfirmResetSeederModal({
  open,
  busy,
  profilesCount,
  postsCount,
  onConfirm,
  onClose,
}: {
  open: boolean;
  busy: boolean;
  profilesCount: number;
  postsCount: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      titleId="reset-seeder-modal-title"
      eyebrow="Community Seeder"
      title="Reset Seeded Community Data?"
      icon={<Trash2 className="w-4 h-4" />}
      busy={busy}
      danger
      maxWidth="max-w-md"
    >
      <div className="space-y-4 text-xs">
        <p className="text-secondary leading-relaxed">
          This will delete{' '}
          <strong className="text-primary tabular-nums">{profilesCount.toLocaleString()}</strong>{' '}
          seeded member profiles, their follow links, and{' '}
          <strong className="text-primary tabular-nums">{postsCount.toLocaleString()}</strong>{' '}
          seeded community posts. Real member accounts are unaffected.
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm().then(() => onClose())}
            className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#7F1D3A] hover:bg-[#9D2448] border border-cta/60 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {busy ? 'Clearing…' : 'Reset Seeded Data'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ConfirmClearSilverModal({
  open,
  busy,
  totalSilver,
  affectedWalletsCount,
  onConfirm,
  onClose,
}: {
  open: boolean;
  busy: boolean;
  totalSilver: number;
  affectedWalletsCount: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      titleId="clear-silver-modal-title"
      eyebrow="Global Economy Reset"
      title="Delete All Silver in Circulation?"
      icon={<Trash2 className="w-4 h-4" />}
      busy={busy}
      danger
      maxWidth="max-w-md"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-canvas border border-subtle p-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Silver to Delete</span>
            <span className="font-mono font-bold text-[#FFD1D9] tabular-nums">
              {totalSilver.toLocaleString()} Silver
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Member Wallets Affected</span>
            <span className="font-mono font-bold text-primary tabular-nums">
              {affectedWalletsCount.toLocaleString()}
            </span>
          </div>
        </div>

        <p className="text-secondary leading-relaxed">
          This permanently resets both <strong className="text-primary">Store Silver</strong> and{' '}
          <strong className="text-primary">Activity-Earned Silver</strong> to{' '}
          <strong className="text-primary">0</strong> across all member wallets and logs the
          adjustment in the Silver Ledger. Bronze Coins, Zeo Currency, and unlocked cosmetics are
          preserved.
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || totalSilver <= 0}
            onClick={() => void onConfirm().then(() => onClose())}
            className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#7F1D3A] hover:bg-[#9D2448] border border-cta/60 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {busy ? 'Deleting…' : 'Delete All Silver'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
