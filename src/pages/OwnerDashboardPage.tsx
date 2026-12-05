import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Banknote,
  Clapperboard,
  Clock,
  Coins,
  Film,
  Flame,
  Globe,
  LayoutGrid,
  Lock,
  Megaphone,
  Mic,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Store,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import {
  AdjustUserWalletModal,
  ConfirmClearSilverModal,
  ConfirmResetSeederModal,
  DeleteUserModal,
  InspectSilverOrderModal,
  ManageUserAccessModal,
  OwnerManagedUserRow,
  OwnerWalletSummary,
  ProcessWithdrawalModal,
  ReviewAdultRequestModal,
  WelcomeBannerModal,
} from '../components/owner/OwnerDashboardModals';
import { PromoAutomationPanel } from '../components/owner/PromoAutomationPanel';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  reviewAdultAccessRequest,
  setUserAdultAccessByOwner,
  subscribeAllAdultAccessRequests,
} from '../services/adultAccess';
import {
  adjustUserSilver,
  approveSilverPackageOrder,
  deleteAllSilverInCirculation,
  DeletedUserEntry,
  deleteUserAccountByOwner,
  grantUserActiveDays,
  PHP_PER_GOLD,
  rejectSilverPackageOrder,
  resolveGoldWithdrawal,
  restoreDeletedUserByOwner,
  subscribeDeletedUsers,
  subscribeGoldWithdrawals,
  subscribeSilverPackageOrders,
  subscribeSilverTransactions,
  syncStaffDirectoryEntry,
} from '../services/cosmeticWallet';
import {
  clearSeededCommunity,
  getSeededCommunityStats,
  populateOwnerCommunity,
  SeedCommunityProgress,
  SeededCommunityStats,
  SEEDER_MAX_FOLLOWERS,
  SEEDER_MAX_GENERATED_USERS,
  SEEDER_MIN_FOLLOWERS,
  SEEDER_MIN_GENERATED_USERS,
} from '../services/communitySeeder';
import {
  AdminRecord,
  AdultAccessRequest,
  GoldWithdrawalRequest,
  SilverPackageOrder,
  SilverTransaction,
  WelcomeBannerTone,
} from '../types/anime';

type OwnerSectionId = 'overview' | 'users' | 'adult' | 'economy' | 'promo';
type EconomySubTab = 'orders' | 'cashouts' | 'activity' | 'ledger';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function formatActiveDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.floor(totalMinutes));
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs <= 0) return `${mins}m`;
  return `${hrs}h ${rem}m`;
}

const CATALOG_TOGGLES = [
  {
    field: 'animeEnabled' as const,
    label: 'Anime',
    description: 'Anime catalog & ranked picks',
    icon: Film,
  },
  {
    field: 'moviesEnabled' as const,
    label: 'Movies',
    description: '2026 cinema & full movie catalog',
    icon: Clapperboard,
  },
  {
    field: 'tvSeriesEnabled' as const,
    label: 'TV Series',
    description: 'Episodic shows & seasons',
    icon: Tv,
  },
  {
    field: 'aiDramasEnabled' as const,
    label: 'AI Dramas',
    description: 'Short & vertical AI dramas',
    icon: Sparkles,
  },
  {
    field: 'karaokeEnabled' as const,
    label: 'Karaoke',
    description: 'Karaoke search, queue & YouTube sing-along',
    icon: Mic,
  },
] as const;

export function OwnerDashboardPage() {
  const { user, authReady, isSuperAdmin, openAuthModal } = useAuth();
  const {
    categoryVisibility,
    saveCategoryVisibility,
    welcomeBanner,
    saveWelcomeBanner,
    seasonalConfig,
    saveSeasonalConfig,
  } = useBranding();

  // Workspace navigation state
  const [activeSection, setActiveSection] = useState<OwnerSectionId>('overview');
  const [economySubTab, setEconomySubTab] = useState<EconomySubTab>('orders');

  // Modals state (store IDs so modal data always reflects live state)
  const [bannerModalOpen, setBannerModalOpen] = useState(false);
  const [manageUserUid, setManageUserUid] = useState<string | null>(null);
  const [walletUserUid, setWalletUserUid] = useState<string | null>(null);
  const [reviewAdultUid, setReviewAdultUid] = useState<string | null>(null);
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);
  const [processWithdrawalId, setProcessWithdrawalId] = useState<string | null>(null);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<OwnerManagedUserRow | null>(null);
  const [resetSeederModalOpen, setResetSeederModalOpen] = useState(false);
  const [clearSilverModalOpen, setClearSilverModalOpen] = useState(false);
  const [clearingSilver, setClearingSilver] = useState(false);

  const [busyCategoryKey, setBusyCategoryKey] = useState<string | null>(null);
  const [busySeasonalKey, setBusySeasonalKey] = useState<string | null>(null);

  // Welcome banner form state
  const [bannerEnabled, setBannerEnabled] = useState(welcomeBanner.enabled);
  const [bannerBadge, setBannerBadge] = useState(welcomeBanner.badgeText);
  const [bannerTitle, setBannerTitle] = useState(welcomeBanner.title);
  const [bannerSubtitle, setBannerSubtitle] = useState(welcomeBanner.subtitle);
  const [bannerTone, setBannerTone] = useState<WelcomeBannerTone>(welcomeBanner.tone);
  const [savingBanner, setSavingBanner] = useState(false);

  useEffect(() => {
    setBannerEnabled(welcomeBanner.enabled);
    setBannerBadge(welcomeBanner.badgeText);
    setBannerTitle(welcomeBanner.title);
    setBannerSubtitle(welcomeBanner.subtitle);
    setBannerTone(welcomeBanner.tone);
  }, [welcomeBanner]);

  const [loading, setLoading] = useState(false);
  const [usersList, setUsersList] = useState<OwnerManagedUserRow[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'admins' | 'adult' | 'vidrift' | 'deleted'>(
    'all'
  );
  const [adultRequestFilter, setAdultRequestFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'all'
  >('pending');
  const [pkgOrderFilter, setPkgOrderFilter] = useState<'submitted' | 'verified' | 'rejected' | 'all'>(
    'submitted'
  );
  const [withdrawalFilter, setWithdrawalFilter] = useState<'pending' | 'paid' | 'rejected' | 'all'>(
    'pending'
  );
  const [activitySearch, setActivitySearch] = useState('');
  const [activitySort, setActivitySort] = useState<'activeMinutes' | 'gold' | 'silver' | 'bronze'>(
    'activeMinutes'
  );
  const [busyUserKey, setBusyUserKey] = useState<string | null>(null);
  const [busyAdultUid, setBusyAdultUid] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyWithdrawalId, setBusyWithdrawalId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [rawUsers, setRawUsers] = useState<Array<Record<string, unknown> & { id: string }>>([]);
  const [profileMap, setProfileMap] = useState<
    Map<string, { displayName: string; avatarUrl: string }>
  >(new Map());
  const [adminMap, setAdminMap] = useState<Map<string, AdminRecord>>(new Map());
  const [walletMap, setWalletMap] = useState<Map<string, OwnerWalletSummary>>(new Map());
  const [adultRequests, setAdultRequests] = useState<AdultAccessRequest[]>([]);
  const [adultReviewNoteByUid, setAdultReviewNoteByUid] = useState<Record<string, string>>({});
  const [silverTxs, setSilverTxs] = useState<SilverTransaction[]>([]);
  const [packageOrders, setPackageOrders] = useState<SilverPackageOrder[]>([]);
  const [goldWithdrawals, setGoldWithdrawals] = useState<GoldWithdrawalRequest[]>([]);

  const [silverAmountByUid, setSilverAmountByUid] = useState<Record<string, string>>({});
  const [silverNoteByUid, setSilverNoteByUid] = useState<Record<string, string>>({});
  const [activeDaysByUid, setActiveDaysByUid] = useState<Record<string, string>>({});

  const [deletedUsers, setDeletedUsers] = useState<DeletedUserEntry[]>([]);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);

  const [seedStats, setSeedStats] = useState<SeededCommunityStats | null>(null);
  const [seedingBusy, setSeedingBusy] = useState<'populate' | 'clear' | 'refresh' | null>(null);
  const [seedingProgress, setSeedingProgress] = useState<SeedCommunityProgress | null>(null);

  const refreshSeedStats = useCallback(async () => {
    if (!user?.uid || !isSuperAdmin) return;
    try {
      const stats = await getSeededCommunityStats(user.uid);
      setSeedStats(stats);
    } catch (err) {
      console.warn('Could not load seeded community stats:', err);
    }
  }, [isSuperAdmin, user?.uid]);

  useEffect(() => {
    if (authReady && isSuperAdmin && user?.uid) {
      void refreshSeedStats();
    }
  }, [authReady, isSuperAdmin, refreshSeedStats, user?.uid]);

  const handlePopulateFollowers = async () => {
    if (!user?.uid) return;
    setSeedingBusy('populate');
    setSeedingProgress({ stage: 'preparing', done: 0, total: 1 });
    setFeedback(null);
    try {
      const res = await populateOwnerCommunity({
        ownerUid: user.uid,
        ownerDisplayName: user.displayName || user.email?.split('@')[0] || 'App Owner',
        postsCount: 12,
        onProgress: setSeedingProgress,
      });
      await refreshSeedStats();
      setFeedback({
        type: 'ok',
        text: `Generated ${res.profilesCreated.toLocaleString()} users and added ${res.ownerFollowersAdded.toLocaleString()} random followers (${res.followsCreated.toLocaleString()} total follow links, ${res.postsCreated} posts across Anime, TV Series, Movies & AI Dramas).`,
      });
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Failed to populate community followers.';
      try {
        const parsed = JSON.parse(msg) as { error?: string; path?: string; operationType?: string };
        if (parsed?.error) {
          msg = parsed.path
            ? `${parsed.error} (${parsed.operationType || 'write'} on ${parsed.path})`
            : parsed.error;
        }
      } catch {
        // Plain error message
      }
      setFeedback({
        type: 'err',
        text: msg,
      });
    } finally {
      setSeedingBusy(null);
      setSeedingProgress(null);
    }
  };

  const handleClearSeededCommunity = async () => {
    if (!user?.uid) return;
    setSeedingBusy('clear');
    setFeedback(null);
    try {
      const res = await clearSeededCommunity(user.uid);
      await refreshSeedStats();
      setFeedback({
        type: 'ok',
        text: `Cleared ${res.profilesDeleted} seeded follower profiles, ${res.followsDeleted} follow links, and ${res.postsDeleted} seeded posts.`,
      });
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Failed to reset seeded community.';
      try {
        const parsed = JSON.parse(msg) as { error?: string; path?: string; operationType?: string };
        if (parsed?.error) {
          msg = parsed.path
            ? `${parsed.error} (${parsed.operationType || 'delete'} on ${parsed.path})`
            : parsed.error;
        }
      } catch {
        // Plain error message
      }
      setFeedback({
        type: 'err',
        text: msg,
      });
    } finally {
      setSeedingBusy(null);
    }
  };

  useEffect(() => {
    const merged: OwnerManagedUserRow[] = rawUsers.map((data) => {
      const uid = String(data.uid || data.id);
      const email = String(data.email || '');
      const prof = profileMap.get(uid);
      const isOwnerEmail = email.toLowerCase() === 'kuenstein@gmail.com';
      return {
        uid,
        email,
        displayName:
          prof?.displayName ||
          adminMap.get(uid)?.displayName ||
          email.split('@')[0] ||
          'Member',
        avatarUrl: prof?.avatarUrl || '',
        adultContentEnabled: Boolean(data.adultContentEnabled),
        vidriftDownloadEnabled: Boolean(data.vidriftDownloadEnabled),
        isGrantedAdmin: adminMap.has(uid),
        isOwnerEmail,
      };
    });

    merged.sort((a, b) => {
      if (a.isOwnerEmail !== b.isOwnerEmail) return a.isOwnerEmail ? -1 : 1;
      if (a.isGrantedAdmin !== b.isGrantedAdmin) return a.isGrantedAdmin ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });

    setUsersList(merged);
  }, [rawUsers, profileMap, adminMap]);

  useEffect(() => {
    if (!authReady || !isSuperAdmin) return;
    setLoading(true);

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        setRawUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubProfiles = onSnapshot(
      collection(db, 'publicProfiles'),
      (snap) => {
        const next = new Map<string, { displayName: string; avatarUrl: string }>();
        snap.docs.forEach((d) => {
          const data = d.data();
          next.set(d.id, {
            displayName: String(data.displayName || ''),
            avatarUrl: String(data.avatarUrl || ''),
          });
        });
        setProfileMap(next);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
    );

    const unsubAdmins = onSnapshot(
      collection(db, 'admins'),
      (snap) => {
        const next = new Map<string, AdminRecord>();
        snap.docs.forEach((d) => {
          const data = d.data();
          next.set(d.id, {
            uid: String(data.uid || d.id),
            email: String(data.email || ''),
            displayName: String(data.displayName || ''),
            grantedBy: String(data.grantedBy || ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          });
        });
        setAdminMap(next);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'admins')
    );

    const unsubWallets = onSnapshot(
      collection(db, 'cosmeticWallets'),
      (snap) => {
        const next = new Map<string, OwnerWalletSummary>();
        snap.docs.forEach((d) => {
          const data = d.data();
          const createdMs = toMillis(data.createdAt);
          const checkInMs = toMillis(data.lastCheckInAt);
          const pingMs = data.lastActivityPingAt
            ? toMillis(data.lastActivityPingAt)
            : checkInMs || createdMs;
          const silver = Math.max(0, Math.floor(Number(data.silverBalance) || 0));
          const earnedSilver = Math.min(
            silver,
            Math.max(0, Math.floor(Number(data.earnedSilverBalance) || 0))
          );
          next.set(d.id, {
            bronzeBalance: Math.max(0, Math.floor(Number(data.bronzeBalance) || 0)),
            silverBalance: silver,
            earnedSilverBalance: earnedSilver,
            goldBalance: Math.max(0, Math.floor(Number(data.goldBalance) || 0)),
            activeMinutes: Math.max(0, Math.floor(Number(data.activeMinutes) || 0)),
            activeDays: Math.max(1, Math.floor(Number(data.activeDays) || 1)),
            lastActivityPingAtMs: pingMs,
          });
        });
        setWalletMap(next);
      },
      (err) => {
        console.warn('Could not subscribe cosmeticWallets:', err);
      }
    );

    const unsubSilverTxs = subscribeSilverTransactions(user?.uid || null, true, setSilverTxs);
    const unsubPackageOrders = subscribeSilverPackageOrders(user?.uid || null, true, setPackageOrders);
    const unsubWithdrawals = subscribeGoldWithdrawals(user?.uid || null, true, setGoldWithdrawals);
    const unsubDeletedUsers = subscribeDeletedUsers(isSuperAdmin, setDeletedUsers);
    const unsubAdultRequests = subscribeAllAdultAccessRequests(isSuperAdmin, setAdultRequests);

    return () => {
      unsubUsers();
      unsubProfiles();
      unsubAdmins();
      unsubWallets();
      unsubSilverTxs();
      unsubPackageOrders();
      unsubWithdrawals();
      unsubDeletedUsers();
      unsubAdultRequests();
    };
  }, [authReady, isSuperAdmin, user?.uid]);

  const loadDashboardData = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    try {
      const [usersSnap, profilesSnap, adminsSnap] = await Promise.all([
        getDocs(collection(db, 'users')).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'users')
        ),
        getDocs(collection(db, 'publicProfiles')).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
        ),
        getDocs(collection(db, 'admins')).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'admins')
        ),
      ]);

      setRawUsers(usersSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

      const nextProfiles = new Map<string, { displayName: string; avatarUrl: string }>();
      profilesSnap.docs.forEach((d) => {
        const data = d.data();
        nextProfiles.set(d.id, {
          displayName: String(data.displayName || ''),
          avatarUrl: String(data.avatarUrl || ''),
        });
      });
      setProfileMap(nextProfiles);

      const nextAdmins = new Map<string, AdminRecord>();
      adminsSnap.docs.forEach((d) => {
        const data = d.data();
        nextAdmins.set(d.id, {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          grantedBy: String(data.grantedBy || ''),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        });
      });
      setAdminMap(nextAdmins);
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  const handleToggleAdmin = async (row: OwnerManagedUserRow) => {
    if (!user || !isSuperAdmin || row.isOwnerEmail) return;
    const actionKey = `admin:${row.uid}`;
    setBusyUserKey(actionKey);
    setFeedback(null);
    const path = `admins/${row.uid}`;
    try {
      if (row.isGrantedAdmin) {
        await deleteDoc(doc(db, 'admins', row.uid));
        await syncStaffDirectoryEntry({
          uid: row.uid,
          displayName: row.displayName,
          avatarUrl: row.avatarUrl,
          role: 'moderator',
          active: false,
        });
        setUsersList((prev) =>
          prev.map((u) => (u.uid === row.uid ? { ...u, isGrantedAdmin: false } : u))
        );
        setFeedback({
          type: 'ok',
          text: `Removed Admin access for ${row.displayName} (${row.email}).`,
        });
      } else {
        await setDoc(doc(db, 'admins', row.uid), {
          uid: row.uid,
          email: row.email.slice(0, 320),
          displayName: (row.displayName || row.email.split('@')[0] || 'Admin').slice(0, 60),
          grantedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await syncStaffDirectoryEntry({
          uid: row.uid,
          displayName: row.displayName,
          avatarUrl: row.avatarUrl,
          role: 'owner',
          active: true,
        });
        setUsersList((prev) =>
          prev.map((u) => (u.uid === row.uid ? { ...u, isGrantedAdmin: true } : u))
        );
        setFeedback({
          type: 'ok',
          text: `${row.displayName} (${row.email}) is now an App Admin.`,
        });
      }
    } catch (err) {
      handleFirestoreError(err, row.isGrantedAdmin ? OperationType.DELETE : OperationType.CREATE, path);
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleToggleUserFlag = async (
    row: OwnerManagedUserRow,
    field: 'vidriftDownloadEnabled'
  ) => {
    if (!user || !isSuperAdmin) return;
    const actionKey = `${field}:${row.uid}`;
    setBusyUserKey(actionKey);
    setFeedback(null);
    const nextValue = !row[field];
    const path = `users/${row.uid}`;
    try {
      await updateDoc(doc(db, 'users', row.uid), {
        [field]: nextValue,
        updatedAt: serverTimestamp(),
      });
      setUsersList((prev) =>
        prev.map((u) => (u.uid === row.uid ? { ...u, [field]: nextValue } : u))
      );
      setFeedback({
        type: 'ok',
        text: `Player Download ${nextValue ? 'enabled' : 'disabled'} for ${row.displayName}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleToggleUserAdultAccess = async (row: OwnerManagedUserRow) => {
    if (!user || !isSuperAdmin || row.isOwnerEmail) return;
    const actionKey = `adult:${row.uid}`;
    const nextEnabled = !row.adultContentEnabled;
    setBusyUserKey(actionKey);
    setFeedback(null);
    try {
      await setUserAdultAccessByOwner({
        targetUid: row.uid,
        enabled: nextEnabled,
        ownerUid: user.uid,
      });
      setUsersList((prev) =>
        prev.map((u) => (u.uid === row.uid ? { ...u, adultContentEnabled: nextEnabled } : u))
      );
      setFeedback({
        type: 'ok',
        text: nextEnabled
          ? `Enabled 18+ tab access for ${row.displayName} (${row.email}).`
          : `Disabled 18+ tab access for ${row.displayName} (${row.email}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update user 18+ access.',
      });
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleReviewAdultRequest = async (
    req: AdultAccessRequest,
    decision: 'approved' | 'rejected'
  ) => {
    if (!user || !isSuperAdmin) return;
    setBusyAdultUid(req.uid);
    setFeedback(null);
    try {
      const note = adultReviewNoteByUid[req.uid] || '';
      await reviewAdultAccessRequest({
        targetUid: req.uid,
        decision,
        reviewNote: note,
        ownerUid: user.uid,
      });
      setAdultReviewNoteByUid((prev) => ({ ...prev, [req.uid]: '' }));
      setFeedback({
        type: 'ok',
        text:
          decision === 'approved'
            ? `Approved and enabled 18+ tab access for ${req.displayName} (${req.email}).`
            : `Declined 18+ access request from ${req.displayName} (${req.email}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update 18+ access request.',
      });
    } finally {
      setBusyAdultUid(null);
    }
  };

  const handleAdjustSilver = async (row: OwnerManagedUserRow, mode: 'add' | 'deduct') => {
    if (!user || !isSuperAdmin) return;
    const rawAmt = Number(silverAmountByUid[row.uid] || 0);
    if (!Number.isFinite(rawAmt) || rawAmt < 1 || rawAmt > 100000) {
      setFeedback({
        type: 'err',
        text: `Enter a valid Silver amount (1 – 100,000) for ${row.displayName}.`,
      });
      return;
    }
    const amt = Math.floor(rawAmt);
    const delta = mode === 'add' ? amt : -amt;
    const defaultNote =
      mode === 'add' ? 'Silver added by App Owner' : 'Silver deducted by App Owner';
    const cleanNote = (silverNoteByUid[row.uid] || '').trim() || defaultNote;
    setBusyUserKey(`silver:${row.uid}`);
    setFeedback(null);
    try {
      const { nextBalance } = await adjustUserSilver({
        targetUserId: row.uid,
        targetDisplayName: row.displayName,
        actorId: user.uid,
        actorDisplayName: user.displayName || 'App Owner',
        deltaSilver: delta,
        note: cleanNote,
      });
      setSilverAmountByUid((prev) => ({ ...prev, [row.uid]: '' }));
      setSilverNoteByUid((prev) => ({ ...prev, [row.uid]: '' }));
      setFeedback({
        type: 'ok',
        text:
          mode === 'add'
            ? `Added +${amt.toLocaleString()} Silver to ${row.displayName}. New balance: ${nextBalance.toLocaleString()} Silver.`
            : `Deducted -${amt.toLocaleString()} Silver from ${row.displayName}. New balance: ${nextBalance.toLocaleString()} Silver.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update Silver balance.',
      });
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleConfirmClearAllSilver = async () => {
    if (!user || !isSuperAdmin) return;
    setClearingSilver(true);
    setFeedback(null);
    try {
      const displayNameByUid = new Map<string, string>();
      usersList.forEach((u) => {
        if (u.displayName) displayNameByUid.set(u.uid, u.displayName);
      });
      profileMap.forEach((p, uid) => {
        if (!displayNameByUid.has(uid) && p.displayName) {
          displayNameByUid.set(uid, p.displayName);
        }
      });

      const res = await deleteAllSilverInCirculation({
        actorId: user.uid,
        actorDisplayName: user.displayName || 'App Owner',
        displayNameByUid,
        note: 'Global Silver wipe by App Owner',
      });

      setFeedback({
        type: 'ok',
        text:
          res.walletsUpdated > 0
            ? `Deleted ${res.totalSilverCleared.toLocaleString()} Silver across ${res.walletsUpdated} member wallet${res.walletsUpdated === 1 ? '' : 's'}. Total Silver in circulation is now 0.`
            : 'No Silver balances were found in circulation.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not clear Silver in circulation.',
      });
    } finally {
      setClearingSilver(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!user || !isSuperAdmin || !pendingDeleteUser) return;
    if (pendingDeleteUser.isOwnerEmail || pendingDeleteUser.uid === user.uid) {
      setFeedback({ type: 'err', text: 'The permanent App Owner account cannot be deleted.' });
      setPendingDeleteUser(null);
      return;
    }

    setDeletingUser(true);
    setFeedback(null);
    const target = pendingDeleteUser;
    try {
      await deleteUserAccountByOwner({
        targetUid: target.uid,
        targetEmail: target.email,
        targetDisplayName: target.displayName,
        ownerUid: user.uid,
        reason: deleteReason,
      });
      setRawUsers((prev) => prev.filter((u) => String(u.uid || u.id) !== target.uid));
      setPendingDeleteUser(null);
      setDeleteReason('');
      setFeedback({
        type: 'ok',
        text: `Deleted user ${target.displayName} (${target.email}) and revoked active access.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete user account.',
      });
    } finally {
      setDeletingUser(false);
    }
  };

  const handleRestoreDeletedUser = async (entry: DeletedUserEntry) => {
    if (!user || !isSuperAdmin) return;
    setBusyUserKey(`restore:${entry.uid}`);
    setFeedback(null);
    try {
      await restoreDeletedUserByOwner(entry.uid);
      setFeedback({
        type: 'ok',
        text: `Removed deletion block for ${entry.displayName} (${entry.email || entry.uid}). They can sign in again as a fresh account.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not restore sign-in eligibility.',
      });
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleSetActiveDays = async (row: OwnerManagedUserRow) => {
    if (!user || !isSuperAdmin) return;
    const rawDays = Number(activeDaysByUid[row.uid] || 0);
    if (!Number.isFinite(rawDays) || rawDays < 1) {
      setFeedback({ type: 'err', text: `Enter active days (>= 1) for ${row.displayName}.` });
      return;
    }
    const days = Math.floor(rawDays);
    setBusyUserKey(`days:${row.uid}`);
    setFeedback(null);
    try {
      await grantUserActiveDays({
        targetUserId: row.uid,
        targetDisplayName: row.displayName,
        activeDays: days,
        actorId: user.uid,
        actorDisplayName: user.displayName || 'App Owner',
      });
      setActiveDaysByUid((prev) => ({ ...prev, [row.uid]: '' }));
      setFeedback({
        type: 'ok',
        text: `Updated ${row.displayName}'s active tenure to ${days} days.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update active days.',
      });
    } finally {
      setBusyUserKey(null);
    }
  };

  const handleApproveSilverOrder = async (order: SilverPackageOrder) => {
    if (!user || !isSuperAdmin) return;
    setBusyOrderId(order.orderId);
    setFeedback(null);
    try {
      const nextBal = await approveSilverPackageOrder({
        order,
        actorId: user.uid,
        actorDisplayName: user.displayName || 'App Owner',
      });
      setFeedback({
        type: 'ok',
        text: `Verified ${order.packageName} (₱${order.amountPhp}) for ${order.payerName} and credited +${order.silverAmount.toLocaleString()} Silver (balance: ${nextBal.toLocaleString()}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not verify Silver package order.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectSilverOrder = async (order: SilverPackageOrder) => {
    if (!user || !isSuperAdmin) return;
    setBusyOrderId(order.orderId);
    setFeedback(null);
    try {
      await rejectSilverPackageOrder(order);
      setFeedback({
        type: 'ok',
        text: `Marked Silver package order ${order.orderId} (${order.referenceNumber}) as rejected.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not reject package order.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleResolveWithdrawal = async (
    req: GoldWithdrawalRequest,
    decision: 'paid' | 'rejected'
  ) => {
    if (!user || !isSuperAdmin) return;
    setBusyWithdrawalId(req.withdrawalId);
    setFeedback(null);
    try {
      await resolveGoldWithdrawal({ request: req, decision });
      setFeedback({
        type: 'ok',
        text:
          decision === 'paid'
            ? `Marked ₱${req.amountPhp.toLocaleString()} (${req.goldAmount} Gold) payout to ${req.displayName} as PAID.`
            : `Rejected cashout ${req.withdrawalId} and refunded ${req.goldAmount} Gold Coins back to ${req.displayName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update cashout request.',
      });
    } finally {
      setBusyWithdrawalId(null);
    }
  };

  const handleToggleCategoryVisibility = async (
    field:
      | 'aiDramasEnabled'
      | 'moviesEnabled'
      | 'tvSeriesEnabled'
      | 'animeEnabled'
      | 'karaokeEnabled'
      | 'publicStreamingEnabled',
    label: string
  ) => {
    if (!isSuperAdmin) return;
    const nextVal = !categoryVisibility[field];
    setBusyCategoryKey(field);
    setFeedback(null);
    try {
      await saveCategoryVisibility({ [field]: nextVal });

      setFeedback({
        type: 'ok',
        text:
          field === 'publicStreamingEnabled'
            ? nextVal
              ? 'Public Streaming Access is now ON — guests can browse and stream Anime, Movies, TV Series, AI Dramas, and Karaoke without logging in (18+ remains private).'
              : 'Public Streaming Access is now OFF — users must sign in to access Anime, Movies, TV Series, AI Dramas, and Karaoke.'
            : nextVal
              ? `${label} is now ON for all users across the app.`
              : `${label} is now OFF for regular users (Admin retains access).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Could not update ${label} visibility.`,
      });
    } finally {
      setBusyCategoryKey(null);
    }
  };

  const handleToggleSeasonalField = async (
    field: 'christmasEnabled' | 'snowfallEnabled' | 'countdownEnabled',
    label: string
  ) => {
    if (!isSuperAdmin || busySeasonalKey) return;
    const nextVal = !seasonalConfig[field];
    setBusySeasonalKey(field);
    setFeedback(null);
    try {
      await saveSeasonalConfig({ [field]: nextVal });
      setFeedback({
        type: 'ok',
        text:
          field === 'christmasEnabled'
            ? nextVal
              ? 'Christmas Theme is now ON globally — Midnight Pine, Crimson & Warm Gold palette and holiday accents are live.'
              : 'Christmas Theme is now OFF globally — your saved global branding palette has been restored.'
            : `${label} is now ${nextVal ? 'ON' : 'OFF'} globally.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Could not update ${label}.`,
      });
    } finally {
      setBusySeasonalKey(null);
    }
  };

  const handleSaveWelcomeBanner = async () => {
    if (!isSuperAdmin) return;
    const cleanTitle = bannerTitle.trim();
    if (!cleanTitle) {
      setFeedback({ type: 'err', text: 'Banner headline is required (e.g. Welcome to ZeoStream!).' });
      return;
    }
    setSavingBanner(true);
    setFeedback(null);
    try {
      await saveWelcomeBanner({
        enabled: bannerEnabled,
        badgeText: bannerBadge.trim().slice(0, 32),
        title: cleanTitle.slice(0, 100),
        subtitle: bannerSubtitle.trim().slice(0, 300),
        tone: bannerTone,
      });
      setFeedback({
        type: 'ok',
        text: bannerEnabled
          ? `Homepage banner updated to "${cleanTitle.slice(0, 100)}" and published live.`
          : 'Homepage welcome banner saved and currently hidden (OFF).',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update homepage welcome banner.',
      });
    } finally {
      setSavingBanner(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (userFilter === 'deleted') return [];
    const q = searchTerm.trim().toLowerCase();
    return usersList.filter((u) => {
      if (userFilter === 'admins' && !u.isGrantedAdmin && !u.isOwnerEmail) return false;
      if (userFilter === 'adult' && !u.adultContentEnabled && !u.isOwnerEmail) return false;
      if (userFilter === 'vidrift' && !u.vidriftDownloadEnabled && !u.isOwnerEmail) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [usersList, searchTerm, userFilter]);

  const filteredDeletedUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return deletedUsers;
    return deletedUsers.filter(
      (d) =>
        d.displayName.toLowerCase().includes(q) ||
        (d.email || '').toLowerCase().includes(q) ||
        d.uid.toLowerCase().includes(q)
    );
  }, [deletedUsers, searchTerm]);

  const filteredAdultRequests = useMemo(() => {
    if (adultRequestFilter === 'all') return adultRequests;
    return adultRequests.filter((r) => r.status === adultRequestFilter);
  }, [adultRequests, adultRequestFilter]);

  const filteredPackageOrders = useMemo(() => {
    if (pkgOrderFilter === 'all') return packageOrders;
    return packageOrders.filter((o) => o.status === pkgOrderFilter);
  }, [packageOrders, pkgOrderFilter]);

  const filteredWithdrawals = useMemo(() => {
    if (withdrawalFilter === 'all') return goldWithdrawals;
    return goldWithdrawals.filter((w) => w.status === withdrawalFilter);
  }, [goldWithdrawals, withdrawalFilter]);

  const activityRows = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    const list = usersList
      .map((u) => {
        const w = walletMap.get(u.uid);
        return {
          ...u,
          bronzeBalance: w?.bronzeBalance || 0,
          silverBalance: w?.silverBalance || 0,
          earnedSilverBalance: w?.earnedSilverBalance || 0,
          goldBalance: w?.goldBalance || 0,
          activeMinutes: w?.activeMinutes || 0,
          activeDays: w?.activeDays || 1,
          lastActivityPingAtMs: w?.lastActivityPingAtMs || 0,
        };
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.displayName.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.uid.toLowerCase().includes(q)
        );
      });

    list.sort((a, b) => {
      if (activitySort === 'gold') return b.goldBalance - a.goldBalance;
      if (activitySort === 'silver') return b.silverBalance - a.silverBalance;
      if (activitySort === 'bronze') return b.bronzeBalance - a.bronzeBalance;
      return b.activeMinutes - a.activeMinutes;
    });
    return list;
  }, [usersList, walletMap, activitySearch, activitySort]);

  const stats = useMemo(() => {
    const adminCount = usersList.filter((u) => u.isGrantedAdmin || u.isOwnerEmail).length;
    let totalMinutes = 0;
    let totalBronze = 0;
    let totalSilver = 0;
    let totalGold = 0;
    let silverHoldersCount = 0;
    walletMap.forEach((w) => {
      totalMinutes += w.activeMinutes;
      totalBronze += w.bronzeBalance;
      totalSilver += w.silverBalance;
      totalGold += w.goldBalance;
      if (w.silverBalance > 0 || w.earnedSilverBalance > 0) {
        silverHoldersCount += 1;
      }
    });
    const pendingPackagesCount = packageOrders.filter((o) => o.status === 'submitted').length;
    const pendingCashoutsCount = goldWithdrawals.filter((w) => w.status === 'pending').length;
    const pendingAdultRequestsCount = adultRequests.filter((r) => r.status === 'pending').length;
    const adultEnabledUsersCount = usersList.filter((u) => u.adultContentEnabled && !u.isOwnerEmail).length;

    return {
      totalUsers: usersList.length,
      adminCount,
      totalMinutes,
      totalBronze,
      totalSilver,
      silverHoldersCount,
      totalGold,
      pendingPackagesCount,
      pendingCashoutsCount,
      pendingAdultRequestsCount,
      adultEnabledUsersCount,
      totalPendingReviews: pendingPackagesCount + pendingCashoutsCount + pendingAdultRequestsCount,
    };
  }, [usersList, walletMap, packageOrders, goldWithdrawals, adultRequests]);

  // Live modal targets derived from state
  const activeManageUser = useMemo(
    () => (manageUserUid ? usersList.find((u) => u.uid === manageUserUid) || null : null),
    [manageUserUid, usersList]
  );
  const activeWalletUser = useMemo(
    () => (walletUserUid ? usersList.find((u) => u.uid === walletUserUid) || null : null),
    [walletUserUid, usersList]
  );
  const activeAdultRequest = useMemo(
    () => (reviewAdultUid ? adultRequests.find((r) => r.uid === reviewAdultUid) || null : null),
    [reviewAdultUid, adultRequests]
  );
  const activePackageOrder = useMemo(
    () => (inspectOrderId ? packageOrders.find((o) => o.orderId === inspectOrderId) || null : null),
    [inspectOrderId, packageOrders]
  );
  const activeWithdrawal = useMemo(
    () =>
      processWithdrawalId
        ? goldWithdrawals.find((w) => w.withdrawalId === processWithdrawalId) || null
        : null,
    [processWithdrawalId, goldWithdrawals]
  );

  const navItems: Array<{
    id: OwnerSectionId;
    label: string;
    icon: typeof LayoutGrid;
    count?: number;
  }> = [
    { id: 'overview', label: 'Catalog & Tools', icon: LayoutGrid },
    { id: 'users', label: 'Users & Access', icon: Users, count: stats.totalUsers },
    {
      id: 'adult',
      label: '18+ Requests',
      icon: Flame,
      count: stats.pendingAdultRequestsCount,
    },
    {
      id: 'economy',
      label: 'Economy & Orders',
      icon: Coins,
      count: stats.pendingPackagesCount + stats.pendingCashoutsCount,
    },
    {
      id: 'promo',
      label: 'Social Auto-Post',
      icon: Share2,
    },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary pb-16 md:pb-0">
      <Header />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-5 md:px-6 py-5 sm:py-7 space-y-5">
        {/* Top Bar Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-subtle pb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-accent">
              Admin Governance
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary mt-0.5">
              Owner Dashboard
            </h1>
            <p className="text-xs sm:text-sm text-secondary mt-0.5">
              Catalog visibility, member permissions, 18+ approvals, and coin economy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/ads_dashboard"
              className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-surface border border-subtle hover:border-strong text-xs font-semibold text-primary whitespace-nowrap shrink-0"
            >
              <Megaphone className="w-3.5 h-3.5 text-accent" />
              Ads Studio
            </Link>
            <Link
              to="/rebrand"
              className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-surface border border-subtle hover:border-strong text-xs font-semibold text-primary whitespace-nowrap shrink-0"
            >
              <Palette className="w-3.5 h-3.5 text-accent" />
              Rebranding
            </Link>
            <Link
              to="/account?tab=store"
              className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-surface border border-subtle hover:border-strong text-xs font-semibold text-primary whitespace-nowrap shrink-0"
            >
              <Store className="w-3.5 h-3.5 text-accent" />
              Store
            </Link>
            {isSuperAdmin && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadDashboardData()}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            )}
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 text-xs sm:text-sm text-secondary">
            Checking session…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-8 text-center space-y-4 max-w-lg mx-auto my-6">
            <Lock className="w-8 h-8 text-accent mx-auto" />
            <h2 className="font-display text-xl font-bold text-primary">Admin Sign-In Required</h2>
            <p className="text-xs sm:text-sm text-secondary">
              Login as admin to show and manage category access, App Admins, moderators, and Silver orders.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[42px] px-5 rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              Sign in with Google
            </button>
          </div>
        ) : !isSuperAdmin ? (
          <div className="rounded-2xl bg-surface border border-subtle p-8 text-center space-y-4 max-w-lg mx-auto my-6">
            <ShieldAlert className="w-8 h-8 text-cta mx-auto" />
            <h2 className="font-display text-xl font-bold text-primary">
              Restricted to Admin
            </h2>
            <p className="text-xs sm:text-sm text-secondary">
              Login as admin to show and manage App Admins, moderators, category access, and store controls.
            </p>
            <Link
              to="/"
              className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary whitespace-nowrap"
            >
              Back to Home
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Compact 4-Metric Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => setActiveSection('users')}
                className="rounded-xl bg-surface border border-subtle hover:border-strong p-3.5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-muted font-medium">Members &amp; Staff</p>
                <p className="font-display text-2xl font-bold text-primary mt-0.5 tabular-nums">
                  {stats.totalUsers.toLocaleString()}
                </p>
                <p className="text-xs text-secondary mt-0.5 tabular-nums">
                  {stats.adminCount} Admins · {stats.adultEnabledUsersCount} 18+ enabled
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (stats.pendingAdultRequestsCount > 0) setActiveSection('adult');
                  else {
                    setActiveSection('economy');
                    setEconomySubTab(stats.pendingPackagesCount > 0 ? 'orders' : 'cashouts');
                  }
                }}
                className="rounded-xl bg-surface border border-subtle hover:border-strong p-3.5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-muted font-medium">Pending Reviews</p>
                <p
                  className={`font-display text-2xl font-bold mt-0.5 tabular-nums ${
                    stats.totalPendingReviews > 0 ? 'text-accent' : 'text-primary'
                  }`}
                >
                  {stats.totalPendingReviews}
                </p>
                <p className="text-xs text-secondary mt-0.5 tabular-nums">
                  {stats.pendingAdultRequestsCount} 18+ · {stats.pendingPackagesCount} Orders ·{' '}
                  {stats.pendingCashoutsCount} Cashouts
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSection('economy');
                  setEconomySubTab('activity');
                }}
                className="rounded-xl bg-surface border border-subtle hover:border-strong p-3.5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-muted font-medium">Coin Circulation</p>
                <p className="font-display text-2xl font-bold text-[#95DDC2] mt-0.5 tabular-nums">
                  {stats.totalSilver.toLocaleString()} <span className="text-sm font-semibold">Silver</span>
                </p>
                <p className="text-xs text-secondary mt-0.5 tabular-nums">
                  {stats.totalGold.toLocaleString()} Zeo · {stats.totalBronze.toLocaleString()} Bronze
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSection('economy');
                  setEconomySubTab('activity');
                }}
                className="rounded-xl bg-surface border border-subtle hover:border-strong p-3.5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-muted font-medium">Total Active Time</p>
                <p className="font-display text-2xl font-bold text-primary mt-0.5 tabular-nums">
                  {formatActiveDuration(stats.totalMinutes)}
                </p>
                <p className="text-xs text-secondary mt-0.5">Tracked across member wallets</p>
              </button>
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                  feedback.type === 'ok'
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                }`}
              >
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  aria-label="Dismiss message"
                  className="p-1 rounded-lg hover:bg-black/20 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Mobile Horizontal Section Switcher */}
            <nav
              aria-label="Dashboard sections"
              className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-accent border-accent text-accent-contrast'
                        : 'bg-surface border-subtle text-secondary hover:text-primary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active ? 'opacity-80' : 'text-accent'
                        }`}
                      >
                        ({item.count})
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Workspace Layout: Sidebar + Active Content Panel */}
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              {/* Desktop Sidebar Navigation */}
              <aside className="hidden lg:block w-60 shrink-0 sticky top-20 space-y-4">
                <nav
                  aria-label="Owner workspace sections"
                  className="rounded-2xl bg-surface border border-subtle p-2 space-y-1"
                >
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
                        className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          active
                            ? 'bg-accent text-accent-contrast font-bold'
                            : 'text-secondary hover:text-primary hover:bg-elevated/70'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 truncate">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {typeof item.count === 'number' && item.count > 0 && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              active ? 'text-accent-contrast/80' : 'text-accent'
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>

                {/* Quick Banner Status & Popup Trigger in Sidebar */}
                <div className="rounded-2xl bg-surface border border-subtle p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-primary">Welcome Banner</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        welcomeBanner.enabled ? 'text-[#95DDC2]' : 'text-muted'
                      }`}
                    >
                      {welcomeBanner.enabled ? 'Live' : 'Hidden'}
                    </span>
                  </div>
                  <p className="text-xs text-secondary line-clamp-2">
                    {welcomeBanner.title || 'Welcome to ZeoStream!'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setBannerModalOpen(true)}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
                  >
                    Edit Banner
                  </button>
                </div>
              </aside>

              {/* Main Workspace Panel */}
              <div className="flex-1 min-w-0 w-full space-y-5">
                {/* TAB 1: OVERVIEW, CATALOG VISIBILITY, BANNER & SEEDER */}
                {activeSection === 'overview' && (
                  <>
                    {/* Seasonal Theme (Christmas Mode) Controls */}
                    <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3.5">
                        <div>
                          <div className="flex items-center gap-2">
                            <Snowflake className="w-4 h-4 text-accent shrink-0" />
                            <h2 className="font-display text-lg font-bold text-primary">
                              Seasonal Theme (Christmas Mode)
                            </h2>
                          </div>
                          <p className="text-xs text-secondary mt-0.5">
                            Owner-only global holiday overlay. Turning Christmas Mode off restores your saved custom branding intact.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={seasonalConfig.christmasEnabled}
                          disabled={busySeasonalKey === 'christmasEnabled'}
                          onClick={() =>
                            void handleToggleSeasonalField('christmasEnabled', 'Christmas Theme')
                          }
                          className={`min-h-[38px] px-4 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                            seasonalConfig.christmasEnabled
                              ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                              : 'bg-elevated border-strong text-secondary hover:text-primary'
                          }`}
                        >
                          {busySeasonalKey === 'christmasEnabled'
                            ? 'Updating…'
                            : seasonalConfig.christmasEnabled
                              ? 'ON · Christmas Live'
                              : 'OFF · Standard Theme'}
                        </button>
                      </div>

                      <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                        <div className="px-4 py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-primary">
                              Background Snowfall
                            </p>
                            <p className="text-xs text-secondary">
                              Gentle snowflakes across browse pages, automatically paused on video players and Karaoke.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={seasonalConfig.snowfallEnabled}
                            disabled={
                              !seasonalConfig.christmasEnabled ||
                              busySeasonalKey === 'snowfallEnabled'
                            }
                            onClick={() =>
                              void handleToggleSeasonalField('snowfallEnabled', 'Background Snowfall')
                            }
                            className={`min-h-[34px] px-3.5 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0 ${
                              seasonalConfig.snowfallEnabled && seasonalConfig.christmasEnabled
                                ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                                : 'bg-elevated border-strong text-secondary'
                            }`}
                          >
                            {busySeasonalKey === 'snowfallEnabled'
                              ? '…'
                              : seasonalConfig.snowfallEnabled
                                ? 'ON'
                                : 'OFF'}
                          </button>
                        </div>

                        <div className="px-4 py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-primary">
                              Christmas Day Countdown Bar
                            </p>
                            <p className="text-xs text-secondary">
                              Shows the live Days / Hours / Minutes / Seconds countdown to Dec 25 at the top of Home.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={seasonalConfig.countdownEnabled}
                            disabled={
                              !seasonalConfig.christmasEnabled ||
                              busySeasonalKey === 'countdownEnabled'
                            }
                            onClick={() =>
                              void handleToggleSeasonalField(
                                'countdownEnabled',
                                'Christmas Day Countdown Bar'
                              )
                            }
                            className={`min-h-[34px] px-3.5 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0 ${
                              seasonalConfig.countdownEnabled && seasonalConfig.christmasEnabled
                                ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                                : 'bg-elevated border-strong text-secondary'
                            }`}
                          >
                            {busySeasonalKey === 'countdownEnabled'
                              ? '…'
                              : seasonalConfig.countdownEnabled
                                ? 'ON'
                                : 'OFF'}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Catalog Categories & Guest Access */}
                    <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3.5">
                        <div>
                          <h2 className="font-display text-lg font-bold text-primary">
                            Catalog Visibility &amp; Public Access
                          </h2>
                          <p className="text-xs text-secondary mt-0.5">
                            Toggle sections globally. Hidden sections remain accessible when you login as admin.
                          </p>
                        </div>
                      </div>

                      {/* Public Streaming Switch Row */}
                      <div className="py-3 px-4 rounded-xl bg-canvas border border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-primary">
                            {categoryVisibility.publicStreamingEnabled ? (
                              <Globe className="w-4 h-4 text-accent shrink-0" />
                            ) : (
                              <Lock className="w-4 h-4 text-cta shrink-0" />
                            )}
                            <span>Public Streaming Access (Guests Allowed)</span>
                            <span className="text-xs font-medium text-secondary">
                              ·{' '}
                              {categoryVisibility.publicStreamingEnabled
                                ? 'Open without sign-in'
                                : 'Login required'}
                            </span>
                          </div>
                          <p className="text-xs text-secondary">
                            Controls whether visitors can stream standard sections without an account. 18+ stays private.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={categoryVisibility.publicStreamingEnabled}
                          disabled={busyCategoryKey === 'publicStreamingEnabled'}
                          onClick={() =>
                            void handleToggleCategoryVisibility(
                              'publicStreamingEnabled',
                              'Public Streaming Access'
                            )
                          }
                          className={`min-h-[38px] px-4 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                            categoryVisibility.publicStreamingEnabled
                              ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                              : 'bg-[#28151F] border-cta/60 text-[#FFD1D9]'
                          }`}
                        >
                          {busyCategoryKey === 'publicStreamingEnabled'
                            ? 'Updating…'
                            : categoryVisibility.publicStreamingEnabled
                              ? 'ON · Public'
                              : 'OFF · Private'}
                        </button>
                      </div>

                      {/* Clean Category Toggle List */}
                      <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                        {CATALOG_TOGGLES.map((cat) => {
                          const enabled = categoryVisibility[cat.field];
                          const busy = busyCategoryKey === cat.field;
                          const Icon = cat.icon;
                          return (
                            <div
                              key={cat.field}
                              className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-surface/40 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <Icon className="w-4 h-4 text-accent shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-primary truncate">
                                    {cat.label}
                                  </p>
                                  <p className="text-xs text-secondary truncate">{cat.description}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span
                                  className={`hidden sm:inline text-xs font-medium ${
                                    enabled ? 'text-[#95DDC2]' : 'text-muted'
                                  }`}
                                >
                                  {enabled ? 'Visible' : 'Owner only'}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={enabled}
                                  aria-label={`Toggle ${cat.label}`}
                                  disabled={busy}
                                  onClick={() => void handleToggleCategoryVisibility(cat.field, cat.label)}
                                  className={`min-h-[34px] min-w-[74px] px-3 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                    enabled
                                      ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                                      : 'bg-surface border-strong text-secondary hover:text-primary'
                                  }`}
                                >
                                  {busy ? 'Saving…' : enabled ? 'ON' : 'OFF'}
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        {/* 18+ Per-User Link Row */}
                        <div className="px-4 py-3 flex items-center justify-between gap-4 bg-surface/30">
                          <div className="flex items-center gap-3 min-w-0">
                            <Flame className="w-4 h-4 text-[#FF8599] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-primary truncate">
                                18+ Sensitive Content
                              </p>
                              <p className="text-xs text-secondary truncate tabular-nums">
                                Approved per account · {stats.adultEnabledUsersCount} enabled ·{' '}
                                {stats.pendingAdultRequestsCount} pending
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveSection('adult')}
                            className="min-h-[34px] px-3.5 rounded-lg bg-[#28151F] border border-cta/45 hover:border-cta text-xs font-semibold text-[#FFD1D9] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Review Queue
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Welcome Banner & Community Seeder Side-by-Side */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {/* Homepage Banner Summary Card */}
                      <section className="rounded-2xl bg-surface border border-subtle p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h2 className="font-display text-base font-bold text-primary flex items-center gap-2">
                              <Megaphone className="w-4 h-4 text-accent" />
                              Homepage Welcome Banner
                            </h2>
                            <span
                              className={`text-xs font-semibold ${
                                welcomeBanner.enabled ? 'text-[#95DDC2]' : 'text-muted'
                              }`}
                            >
                              {welcomeBanner.enabled ? 'Active' : 'Hidden'}
                            </span>
                          </div>
                          <p className="text-xs text-secondary">
                            Scrolling announcement bar shown at the top of the home catalog.
                          </p>
                          <div className="pt-2 border-t border-subtle space-y-1">
                            <p className="text-xs font-semibold text-primary truncate">
                              {welcomeBanner.badgeText ? `${welcomeBanner.badgeText} · ` : ''}
                              {welcomeBanner.title || 'Welcome to ZeoStream!'}
                            </p>
                            <p className="text-xs text-secondary line-clamp-2">
                              {welcomeBanner.subtitle || 'No subtitle set.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-subtle">
                          <button
                            type="button"
                            onClick={() => setBannerModalOpen(true)}
                            className="min-h-[38px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer whitespace-nowrap"
                          >
                            Edit Banner
                          </button>
                          <Link
                            to="/ads_dashboard"
                            className="min-h-[38px] px-3.5 inline-flex items-center rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary hover:border-accent whitespace-nowrap"
                          >
                            Ads Studio
                          </Link>
                        </div>
                      </section>

                      {/* Community Seeder Card */}
                      <section className="rounded-2xl bg-surface border border-subtle p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h2 className="font-display text-base font-bold text-primary flex items-center gap-2">
                              <Sparkles className="w-4 h-4 text-accent" />
                              Community Seeder
                            </h2>
                            <button
                              type="button"
                              disabled={seedingBusy !== null}
                              onClick={() => {
                                setSeedingBusy('refresh');
                                void refreshSeedStats().finally(() => setSeedingBusy(null));
                              }}
                              className="min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-elevated border border-strong text-xs font-medium text-secondary hover:text-primary cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${seedingBusy === 'refresh' ? 'animate-spin' : ''}`}
                              />
                              Refresh
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-subtle">
                            <div>
                              <p className="text-[11px] text-muted">Followers</p>
                              <p className="font-mono text-lg font-bold text-primary tabular-nums">
                                {seedStats ? seedStats.ownerFollowersCount.toLocaleString() : '—'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-muted">Profiles</p>
                              <p className="font-mono text-lg font-bold text-accent tabular-nums">
                                {seedStats ? seedStats.seededProfilesCount.toLocaleString() : '—'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-muted">Posts</p>
                              <p className="font-mono text-lg font-bold text-[#95DDC2] tabular-nums">
                                {seedStats ? seedStats.seededPostsCount.toLocaleString() : '—'}
                              </p>
                            </div>
                          </div>
                          <p className="text-xs text-secondary">
                            Seeds {SEEDER_MIN_GENERATED_USERS}–{SEEDER_MAX_GENERATED_USERS} member profiles,{' '}
                            {SEEDER_MIN_FOLLOWERS}–{SEEDER_MAX_FOLLOWERS} random followers, and 12 cross-catalog posts in small Firestore-safe batches.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-subtle">
                          <button
                            type="button"
                            disabled={seedingBusy !== null}
                            onClick={() => void handlePopulateFollowers()}
                            className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Users className="w-3.5 h-3.5" />
                            {seedingBusy === 'populate'
                              ? seedingProgress?.stage === 'profiles'
                                ? `Creating Users (${seedingProgress.done.toLocaleString()}/${seedingProgress.total.toLocaleString()})…`
                                : seedingProgress?.stage === 'follows'
                                  ? `Adding Followers (${seedingProgress.done.toLocaleString()}/${seedingProgress.total.toLocaleString()})…`
                                  : seedingProgress?.stage === 'posts'
                                    ? `Creating Posts (${seedingProgress.done.toLocaleString()}/${seedingProgress.total.toLocaleString()})…`
                                    : 'Preparing…'
                              : `+${SEEDER_MIN_FOLLOWERS}–${SEEDER_MAX_FOLLOWERS} Followers (${SEEDER_MIN_GENERATED_USERS}–${SEEDER_MAX_GENERATED_USERS} Users)`}
                          </button>
                          <button
                            type="button"
                            disabled={
                              seedingBusy !== null ||
                              (seedStats?.seededProfilesCount === 0 &&
                                seedStats?.seededPostsCount === 0)
                            }
                            onClick={() => setResetSeederModalOpen(true)}
                            className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#28151F] border border-cta/50 hover:border-cta text-[#FFD1D9] text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Reset Seeded
                          </button>
                        </div>
                      </section>
                    </div>
                  </>
                )}

                {/* TAB 2: USERS, ROLES & PER-USER ECONOMY */}
                {activeSection === 'users' && (
                  <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-subtle pb-4">
                      <div>
                        <h2 className="font-display text-lg font-bold text-primary">
                          User Accounts &amp; Permissions
                        </h2>
                        <p className="text-xs text-secondary mt-0.5">
                          Search members, manage admin/mod/18+/download roles, or adjust wallet balances via popup controls.
                        </p>
                      </div>

                      <div className="relative w-full md:w-64 shrink-0">
                        <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          placeholder="Search name, email, UID…"
                          className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-canvas border border-strong text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                        />
                      </div>
                    </div>

                    {/* User Filter Segmented Control */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                      {(
                        [
                          ['all', `All (${usersList.length})`],
                          ['admins', 'Admins'],
                          ['adult', '18+ Enabled'],
                          ['vidrift', 'Player DL'],
                          ['deleted', `Deleted (${deletedUsers.length})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setUserFilter(key)}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
                            userFilter === key
                              ? 'bg-accent border-accent text-accent-contrast'
                              : 'bg-canvas border-subtle text-secondary hover:text-primary'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {userFilter === 'deleted' ? (
                      filteredDeletedUsers.length === 0 ? (
                        <p className="text-xs text-muted py-8 text-center">
                          No deleted user records match your search.
                        </p>
                      ) : (
                        <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                          {filteredDeletedUsers.map((entry) => (
                            <div
                              key={entry.uid}
                              className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-semibold text-primary truncate">
                                  {entry.displayName}{' '}
                                  {entry.email && (
                                    <span className="font-normal text-secondary">({entry.email})</span>
                                  )}
                                </p>
                                <p className="text-[11px] text-muted truncate">
                                  UID: <span className="font-mono">{entry.uid}</span> · Deleted{' '}
                                  {new Date(entry.deletedAtMs).toLocaleString()}
                                  {entry.reason ? ` · ${entry.reason}` : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={busyUserKey === `restore:${entry.uid}`}
                                onClick={() => void handleRestoreDeletedUser(entry)}
                                className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-elevated border border-strong text-xs font-semibold text-primary hover:border-accent cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <RotateCcw className="w-3.5 h-3.5 text-accent" />
                                Allow Re-Sign-In
                              </button>
                            </div>
                          ))}
                        </div>
                      )
                    ) : filteredUsers.length === 0 ? (
                      <p className="text-xs text-muted py-8 text-center">
                        {loading ? 'Loading users…' : 'No users match the current filter.'}
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-subtle bg-canvas">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-subtle text-[11px] font-semibold text-muted">
                              <th className="py-2.5 px-3.5">Member</th>
                              <th className="py-2.5 px-3.5">Access &amp; Roles</th>
                              <th className="py-2.5 px-3.5 text-right">Silver</th>
                              <th className="py-2.5 px-3.5 text-right">Streak</th>
                              <th className="py-2.5 px-3.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-subtle">
                            {filteredUsers.map((row) => {
                              const wallet = walletMap.get(row.uid);
                              const silverBal = wallet?.silverBalance ?? 0;
                              const daysActive = wallet?.activeDays ?? 1;
                              const flags: string[] = [];
                              if (row.isOwnerEmail) flags.push('Root Owner');
                              else if (row.isGrantedAdmin) flags.push('App Admin');
                              if (row.adultContentEnabled) flags.push('18+');
                              if (row.vidriftDownloadEnabled) flags.push('Player DL');

                              return (
                                <tr key={row.uid} className="hover:bg-surface/50 transition-colors">
                                  <td className="py-3 px-3.5">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-8 h-8 rounded-full bg-elevated border border-strong flex items-center justify-center overflow-hidden shrink-0">
                                        {row.avatarUrl ? (
                                          <img
                                            src={row.avatarUrl}
                                            alt=""
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <span className="font-display text-xs font-bold text-accent">
                                            {(row.displayName[0] || 'U').toUpperCase()}
                                          </span>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-primary truncate max-w-[180px] sm:max-w-[240px]">
                                          {row.displayName}
                                        </p>
                                        <p className="text-[11px] text-muted truncate max-w-[180px] sm:max-w-[240px]">
                                          {row.email || row.uid}
                                        </p>
                                      </div>
                                    </div>
                                  </td>

                                  <td className="py-3 px-3.5">
                                    {flags.length > 0 ? (
                                      <span className="text-xs text-secondary">
                                        {flags.join(' · ')}
                                      </span>
                                    ) : (
                                      <span className="text-xs text-muted">Member</span>
                                    )}
                                  </td>

                                  <td className="py-3 px-3.5 text-right font-mono font-semibold text-primary tabular-nums whitespace-nowrap">
                                    {silverBal.toLocaleString()}
                                  </td>

                                  <td className="py-3 px-3.5 text-right font-mono text-secondary tabular-nums whitespace-nowrap">
                                    {daysActive}d
                                  </td>

                                  <td className="py-3 px-3.5 text-right">
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setManageUserUid(row.uid)}
                                        className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
                                      >
                                        <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
                                        Access
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setWalletUserUid(row.uid)}
                                        className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
                                      >
                                        <Coins className="w-3.5 h-3.5 text-accent" />
                                        Wallet
                                      </button>
                                      {!row.isOwnerEmail && row.uid !== user?.uid && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDeleteReason('');
                                            setPendingDeleteUser(row);
                                          }}
                                          aria-label={`Delete ${row.displayName}`}
                                          title="Delete user account"
                                          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#28151F] border border-cta/45 hover:bg-cta/20 text-[#FFD1D9] cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                )}

                {/* TAB 3: 18+ ACCESS REQUESTS */}
                {activeSection === 'adult' && (
                  <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-subtle pb-4">
                      <div>
                        <h2 className="font-display text-lg font-bold text-primary flex items-center gap-2">
                          <Flame className="w-4 h-4 text-[#FF8599]" />
                          <span>18+ Access Requests</span>
                        </h2>
                        <p className="text-xs text-secondary mt-0.5">
                          Approve or decline private 18+ tab requests. You can also toggle per-user access in Users &amp; Access.
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setAdultRequestFilter(tab)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold capitalize cursor-pointer border whitespace-nowrap shrink-0 ${
                              adultRequestFilter === tab
                                ? 'bg-accent border-accent text-accent-contrast'
                                : 'bg-canvas border-subtle text-secondary hover:text-primary'
                            }`}
                          >
                            {tab}
                            {tab === 'pending' && stats.pendingAdultRequestsCount > 0
                              ? ` (${stats.pendingAdultRequestsCount})`
                              : ''}
                          </button>
                        ))}
                      </div>
                    </div>

                    {filteredAdultRequests.length === 0 ? (
                      <p className="text-xs text-muted py-8 text-center">
                        No 18+ access requests in this filter.
                      </p>
                    ) : (
                      <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                        {filteredAdultRequests.map((req) => (
                          <div
                            key={req.uid}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="text-sm font-bold text-primary">
                                  {req.displayName}
                                </span>
                                <span className="text-secondary">{req.email}</span>
                                <span aria-hidden="true" className="text-muted">
                                  ·
                                </span>
                                <span
                                  className={`font-semibold uppercase ${
                                    req.status === 'approved'
                                      ? 'text-[#95DDC2]'
                                      : req.status === 'rejected'
                                        ? 'text-[#FFD1D9]'
                                        : 'text-accent'
                                  }`}
                                >
                                  {req.status}
                                </span>
                                {req.confirmedAdultAge && (
                                  <>
                                    <span aria-hidden="true" className="text-muted">
                                      ·
                                    </span>
                                    <span className="text-secondary">Age 18+ Confirmed</span>
                                  </>
                                )}
                              </div>
                              <p className="text-[11px] text-muted font-mono truncate">
                                Updated {new Date(req.updatedAtMs).toLocaleString()}
                                {req.reason ? ` · "${req.reason}"` : ''}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => setReviewAdultUid(req.uid)}
                              className="min-h-[36px] px-4 rounded-xl bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {req.status === 'pending' ? 'Review Request' : 'View / Update'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* TAB 4: ECONOMY, PACKAGES, CASHOUTS & LEDGER */}
                {activeSection === 'economy' && (
                  <section className="rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-subtle pb-4">
                      <div>
                        <h2 className="font-display text-lg font-bold text-primary flex items-center gap-2">
                          <Activity className="w-4 h-4 text-accent" />
                          <span>Economy, Orders &amp; Payouts</span>
                        </h2>
                        <p className="text-xs text-secondary mt-0.5">
                          Verify Silver QR Ph orders, settle Zeo cashouts, and audit member balances.
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {(
                          [
                            ['orders', `QR Ph Orders (${stats.pendingPackagesCount})`],
                            ['cashouts', `Cashouts (${stats.pendingCashoutsCount})`],
                            ['activity', 'Member Balances'],
                            ['ledger', 'Silver Ledger'],
                          ] as const
                        ).map(([tabKey, tabLabel]) => (
                          <button
                            key={tabKey}
                            type="button"
                            onClick={() => setEconomySubTab(tabKey)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
                              economySubTab === tabKey
                                ? 'bg-accent border-accent text-accent-contrast'
                                : 'bg-canvas border-subtle text-secondary hover:text-primary'
                            }`}
                          >
                            {tabLabel}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sub-view 1: Silver Package QR Ph Orders */}
                    {economySubTab === 'orders' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                            <Coins className="w-4 h-4 text-[#CBD5E1]" />
                            Silver Package QR Ph Orders
                          </p>
                          <div className="flex items-center gap-1.5">
                            {(['submitted', 'verified', 'rejected', 'all'] as const).map((tab) => (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setPkgOrderFilter(tab)}
                                className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold capitalize border cursor-pointer whitespace-nowrap ${
                                  pkgOrderFilter === tab
                                    ? 'bg-accent border-accent text-accent-contrast'
                                    : 'bg-canvas border-subtle text-secondary hover:text-primary'
                                }`}
                              >
                                {tab}
                              </button>
                            ))}
                          </div>
                        </div>

                        {filteredPackageOrders.length === 0 ? (
                          <p className="text-xs text-muted py-8 text-center">
                            No Silver package orders in this filter.
                          </p>
                        ) : (
                          <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                            {filteredPackageOrders.map((ord) => (
                              <div
                                key={ord.orderId}
                                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5 text-xs">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-primary">{ord.payerName}</span>
                                    <span className="text-secondary">{ord.userEmail}</span>
                                    <span aria-hidden="true" className="text-muted">
                                      ·
                                    </span>
                                    <span className="font-mono font-semibold text-[#95DDC2] tabular-nums">
                                      +{ord.silverAmount.toLocaleString()} Silver (₱{ord.amountPhp})
                                    </span>
                                    <span aria-hidden="true" className="text-muted">
                                      ·
                                    </span>
                                    <span
                                      className={`uppercase font-semibold ${
                                        ord.status === 'verified'
                                          ? 'text-[#95DDC2]'
                                          : ord.status === 'rejected'
                                            ? 'text-[#FFD1D9]'
                                            : 'text-accent'
                                      }`}
                                    >
                                      {ord.status}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-muted font-mono truncate">
                                    {ord.packageName} · {ord.method} · Ref: {ord.referenceNumber} ·{' '}
                                    {new Date(ord.createdAtMs).toLocaleString()}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setInspectOrderId(ord.orderId)}
                                  className="min-h-[34px] px-3.5 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {ord.status === 'submitted' ? 'Inspect & Verify' : 'View Details'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sub-view 2: Gold / Zeo Cashouts */}
                    {economySubTab === 'cashouts' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                            <Banknote className="w-4 h-4 text-[#F59E0B]" />
                            Zeo Cashout Requests (1 Gold = ₱{PHP_PER_GOLD})
                          </p>
                          <div className="flex items-center gap-1.5">
                            {(['pending', 'paid', 'rejected', 'all'] as const).map((tab) => (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setWithdrawalFilter(tab)}
                                className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold capitalize border cursor-pointer whitespace-nowrap ${
                                  withdrawalFilter === tab
                                    ? 'bg-accent border-accent text-accent-contrast'
                                    : 'bg-canvas border-subtle text-secondary hover:text-primary'
                                }`}
                              >
                                {tab}
                              </button>
                            ))}
                          </div>
                        </div>

                        {filteredWithdrawals.length === 0 ? (
                          <p className="text-xs text-muted py-8 text-center">
                            No Gold cashout requests in this filter.
                          </p>
                        ) : (
                          <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                            {filteredWithdrawals.map((req) => (
                              <div
                                key={req.withdrawalId}
                                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5 text-xs">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-primary">{req.displayName}</span>
                                    <span className="text-secondary">{req.userEmail}</span>
                                    <span aria-hidden="true" className="text-muted">
                                      ·
                                    </span>
                                    <span className="font-mono font-bold text-[#F59E0B] tabular-nums">
                                      {req.goldAmount.toLocaleString()} Zeo → ₱
                                      {req.amountPhp.toLocaleString()}
                                    </span>
                                    <span aria-hidden="true" className="text-muted">
                                      ·
                                    </span>
                                    <span
                                      className={`uppercase font-semibold ${
                                        req.status === 'paid'
                                          ? 'text-[#95DDC2]'
                                          : req.status === 'rejected'
                                            ? 'text-[#FFD1D9]'
                                            : 'text-accent'
                                      }`}
                                    >
                                      {req.status}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-muted font-mono truncate">
                                    {req.method} · {req.accountName} · {req.accountNumber} ·{' '}
                                    {new Date(req.createdAtMs).toLocaleString()}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setProcessWithdrawalId(req.withdrawalId)}
                                  className="min-h-[34px] px-3.5 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {req.status === 'pending' ? 'Process Payout' : 'View Details'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sub-view 3: Per-User Activity & Coin Balances */}
                    {economySubTab === 'activity' && (
                      <div className="space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-accent" />
                            Member Activity &amp; Coin Balances
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1 sm:flex-none">
                              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={activitySearch}
                                onChange={(e) => setActivitySearch(e.target.value)}
                                placeholder="Filter member…"
                                className="min-h-[34px] pl-8 pr-3 rounded-lg bg-canvas border border-strong text-xs text-primary w-full sm:w-44"
                              />
                            </div>
                            <select
                              value={activitySort}
                              onChange={(e) =>
                                setActivitySort(
                                  e.target.value as 'activeMinutes' | 'gold' | 'silver' | 'bronze'
                                )
                              }
                              className="min-h-[34px] px-2.5 rounded-lg bg-canvas border border-strong text-xs text-primary"
                            >
                              <option value="activeMinutes">Sort: Active Time</option>
                              <option value="gold">Sort: Zeo Currency</option>
                              <option value="silver">Sort: Silver</option>
                              <option value="bronze">Sort: Bronze Coins</option>
                            </select>
                            <button
                              type="button"
                              disabled={clearingSilver || (stats.totalSilver <= 0 && stats.silverHoldersCount <= 0)}
                              onClick={() => setClearSilverModalOpen(true)}
                              className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-[#FFD1D9] text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete All Silver
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-subtle bg-canvas">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-subtle text-[11px] font-semibold text-muted">
                                <th className="py-2.5 px-3">User</th>
                                <th className="py-2.5 px-3">Role</th>
                                <th className="py-2.5 px-3 text-right">Active Time</th>
                                <th className="py-2.5 px-3 text-right">Streak</th>
                                <th className="py-2.5 px-3 text-right">Bronze</th>
                                <th className="py-2.5 px-3 text-right">Silver (Earned / Total)</th>
                                <th className="py-2.5 px-3 text-right">Zeo</th>
                                <th className="py-2.5 px-3 text-right">Adjust</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-subtle">
                              {activityRows.map((row) => (
                                <tr key={row.uid} className="hover:bg-surface/60">
                                  <td className="py-2.5 px-3">
                                    <p className="font-semibold text-primary">{row.displayName}</p>
                                    <p className="text-[11px] text-muted">{row.email}</p>
                                  </td>
                                  <td className="py-2.5 px-3 text-secondary">
                                    {row.isOwnerEmail
                                      ? 'Owner'
                                      : row.isGrantedAdmin
                                        ? 'App Admin'
                                        : 'Member'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-primary whitespace-nowrap">
                                    {formatActiveDuration(row.activeMinutes)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-secondary">
                                    {row.activeDays}d
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#E2A97E]">
                                    {row.bronzeBalance.toLocaleString()}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-primary whitespace-nowrap">
                                    <span className="text-[#95DDC2]">
                                      {row.earnedSilverBalance.toLocaleString()}
                                    </span>
                                    <span className="text-muted font-normal">
                                      {' '}
                                      / {row.silverBalance.toLocaleString()}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#F59E0B]">
                                    {row.goldBalance.toLocaleString()}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setWalletUserUid(row.uid)}
                                      className="min-h-[30px] px-2.5 rounded-lg bg-elevated border border-strong hover:border-accent text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
                                    >
                                      Wallet
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Sub-view 4: Silver Transactions Ledger */}
                    {economySubTab === 'ledger' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-primary">
                            Recent Silver Transactions (Latest 25)
                          </p>
                          <button
                            type="button"
                            disabled={clearingSilver || (stats.totalSilver <= 0 && stats.silverHoldersCount <= 0)}
                            onClick={() => setClearSilverModalOpen(true)}
                            className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#28151F] border border-cta/50 hover:bg-cta/20 text-[#FFD1D9] text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete All Silver ({stats.totalSilver.toLocaleString()})
                          </button>
                        </div>
                        {silverTxs.length === 0 ? (
                          <p className="text-xs text-muted py-8 text-center">
                            No Silver transactions recorded yet.
                          </p>
                        ) : (
                          <div className="divide-y divide-subtle border border-subtle rounded-xl bg-canvas overflow-hidden">
                            {silverTxs.slice(0, 25).map((tx) => (
                              <div
                                key={tx.txId}
                                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="font-semibold text-primary">
                                    {tx.targetDisplayName} · {tx.note}
                                  </p>
                                  <p className="text-[11px] text-muted">
                                    By {tx.actorDisplayName} ({tx.actorRole}) ·{' '}
                                    {new Date(tx.createdAtMs).toLocaleString()}
                                  </p>
                                </div>
                                <span
                                  className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                                    tx.amountSilver >= 0 ? 'text-[#95DDC2]' : 'text-[#FFD1D9]'
                                  }`}
                                >
                                  {tx.amountSilver >= 0
                                    ? `+${tx.amountSilver.toLocaleString()}`
                                    : tx.amountSilver.toLocaleString()}{' '}
                                  Silver
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {/* TAB 5: FACEBOOK / ZAPIER MARKETING AUTOMATION */}
                {activeSection === 'promo' && (
                  <PromoAutomationPanel onFeedback={setFeedback} />
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* POPUP MODALS */}
      <WelcomeBannerModal
        open={bannerModalOpen}
        onClose={() => setBannerModalOpen(false)}
        bannerEnabled={bannerEnabled}
        setBannerEnabled={setBannerEnabled}
        bannerBadge={bannerBadge}
        setBannerBadge={setBannerBadge}
        bannerTitle={bannerTitle}
        setBannerTitle={setBannerTitle}
        bannerSubtitle={bannerSubtitle}
        setBannerSubtitle={setBannerSubtitle}
        bannerTone={bannerTone}
        setBannerTone={setBannerTone}
        savingBanner={savingBanner}
        onSave={handleSaveWelcomeBanner}
      />

      <ManageUserAccessModal
        userRow={activeManageUser}
        currentOwnerUid={user?.uid}
        busyUserKey={busyUserKey}
        onClose={() => setManageUserUid(null)}
        onToggleAdmin={handleToggleAdmin}
        onToggleUserFlag={handleToggleUserFlag}
        onToggleAdultAccess={handleToggleUserAdultAccess}
        onOpenWallet={(row) => setWalletUserUid(row.uid)}
        onRequestDelete={(row) => {
          setDeleteReason('');
          setPendingDeleteUser(row);
        }}
      />

      <AdjustUserWalletModal
        userRow={activeWalletUser}
        wallet={activeWalletUser ? walletMap.get(activeWalletUser.uid) : undefined}
        silverAmount={activeWalletUser ? silverAmountByUid[activeWalletUser.uid] || '' : ''}
        silverNote={activeWalletUser ? silverNoteByUid[activeWalletUser.uid] || '' : ''}
        activeDaysInput={activeWalletUser ? activeDaysByUid[activeWalletUser.uid] || '' : ''}
        busyUserKey={busyUserKey}
        onChangeSilverAmount={(val) => {
          if (!activeWalletUser) return;
          setSilverAmountByUid((prev) => ({ ...prev, [activeWalletUser.uid]: val }));
        }}
        onChangeSilverNote={(val) => {
          if (!activeWalletUser) return;
          setSilverNoteByUid((prev) => ({ ...prev, [activeWalletUser.uid]: val }));
        }}
        onChangeActiveDays={(val) => {
          if (!activeWalletUser) return;
          setActiveDaysByUid((prev) => ({ ...prev, [activeWalletUser.uid]: val }));
        }}
        onAdjustSilver={handleAdjustSilver}
        onSetActiveDays={handleSetActiveDays}
        onClose={() => setWalletUserUid(null)}
      />

      <ReviewAdultRequestModal
        request={activeAdultRequest}
        noteValue={activeAdultRequest ? adultReviewNoteByUid[activeAdultRequest.uid] || '' : ''}
        busy={Boolean(activeAdultRequest && busyAdultUid === activeAdultRequest.uid)}
        onChangeNote={(val) => {
          if (!activeAdultRequest) return;
          setAdultReviewNoteByUid((prev) => ({ ...prev, [activeAdultRequest.uid]: val }));
        }}
        onDecision={handleReviewAdultRequest}
        onClose={() => setReviewAdultUid(null)}
      />

      <InspectSilverOrderModal
        order={activePackageOrder}
        busy={Boolean(activePackageOrder && busyOrderId === activePackageOrder.orderId)}
        onApprove={handleApproveSilverOrder}
        onReject={handleRejectSilverOrder}
        onClose={() => setInspectOrderId(null)}
      />

      <ProcessWithdrawalModal
        withdrawal={activeWithdrawal}
        busy={Boolean(activeWithdrawal && busyWithdrawalId === activeWithdrawal.withdrawalId)}
        onResolve={handleResolveWithdrawal}
        onClose={() => setProcessWithdrawalId(null)}
      />

      <DeleteUserModal
        userRow={pendingDeleteUser}
        deleteReason={deleteReason}
        deletingUser={deletingUser}
        onChangeReason={setDeleteReason}
        onConfirm={handleConfirmDeleteUser}
        onClose={() => setPendingDeleteUser(null)}
      />

      <ConfirmResetSeederModal
        open={resetSeederModalOpen}
        busy={seedingBusy === 'clear'}
        profilesCount={seedStats?.seededProfilesCount ?? 0}
        postsCount={seedStats?.seededPostsCount ?? 0}
        onConfirm={handleClearSeededCommunity}
        onClose={() => setResetSeederModalOpen(false)}
      />

      <ConfirmClearSilverModal
        open={clearSilverModalOpen}
        busy={clearingSilver}
        totalSilver={stats.totalSilver}
        affectedWalletsCount={stats.silverHoldersCount}
        onConfirm={handleConfirmClearAllSilver}
        onClose={() => setClearSilverModalOpen(false)}
      />

      <SupportFooter />
    </div>
  );
}
