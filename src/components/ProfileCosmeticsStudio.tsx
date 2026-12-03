import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightLeft,
  Banknote,
  Calendar,
  Check,
  Coins,
  Crown,
  Download,
  Eye,
  Lock,
  MessageSquare,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { QR_PH_URL } from '../services/catalog';
import {
  BRONZE_PER_SILVER,
  BRONZE_VALUE_BENCHMARK_COUNT,
  BRONZE_VALUE_BENCHMARK_PHP,
  claimLoyaltyCosmetic,
  convertBronzeToSilver,
  convertSilverToZeo,
  purchaseSilverCosmetic,
  SILVER_MAINTENANCE_NOTE,
  SILVER_PACKAGES,
  SILVER_PER_ZEO,
  submitSilverPackageOrder,
  subscribeGoldWithdrawals,
  subscribeSilverPackageOrders,
  subscribeSilverTransactions,
  subscribeStaffDirectory,
} from '../services/cosmeticWallet';
import {
  COSMETIC_CATEGORY_LABELS,
  COSMETIC_COLLECTIONS,
  countEquippedCosmetics,
  EMPTY_PROFILE_COSMETICS,
  formatLoyaltyRequirementLabel,
  getCosmeticById,
  getEffectiveLoyaltyMinutes,
  hasAnyEquippedCosmetic,
  isCosmeticUnlocked,
  LOYALTY_MILESTONES,
  meetsLoyaltyRequirement,
  normalizeProfileCosmetics,
  PROFILE_COSMETICS_CATALOG,
} from '../services/profileCosmetics';
import {
  CosmeticCategory,
  CosmeticRarity,
  GoldWithdrawalRequest,
  ProfileCosmeticItem,
  ProfileCosmetics,
  RebrandPaymentMethod,
  SilverPackageOrder,
  SilverTransaction,
  StaffDirectoryEntry,
} from '../types/anime';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticDisplayName,
  CosmeticProfileCardShell,
  CosmeticProfileEffectLayer,
  CosmeticTitleTag,
  ProfileIdentityBanner,
} from './ProfileCosmeticDisplay';

type CategoryTab = 'all' | CosmeticCategory | 'equipped';
type SourceFilter = 'all' | 'unlocked' | 'tenure' | 'silver';
type RarityFilter = 'all' | CosmeticRarity;
type SortMode = 'featured' | 'price-asc' | 'price-desc' | 'rarity' | 'name';

const RARITY_WEIGHT: Record<CosmeticRarity, number> = {
  Legendary: 3,
  Epic: 2,
  Rare: 1,
};

const RARITY_COLOR: Record<CosmeticRarity, string> = {
  Legendary: 'text-[#F59E0B]',
  Epic: 'text-[#A78BFA]',
  Rare: 'text-[#38BDF8]',
};

const SLOT_ORDER: CosmeticCategory[] = [
  'nameColor',
  'avatarFrame',
  'profileEffect',
  'badge',
  'title',
  'profileTheme',
];

const TABS: { id: CategoryTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'nameColor', label: 'Name colors' },
  { id: 'avatarFrame', label: 'Avatar frames' },
  { id: 'profileEffect', label: 'Profile effects' },
  { id: 'badge', label: 'Badges' },
  { id: 'title', label: 'Titles' },
  { id: 'profileTheme', label: 'Profile themes' },
  { id: 'equipped', label: 'Equipped' },
];

const SOURCE_FILTERS: { id: SourceFilter; label: string }[] = [
  { id: 'all', label: 'All sources' },
  { id: 'unlocked', label: 'Unlocked' },
  { id: 'tenure', label: 'Loyalty (Watch + Days)' },
  { id: 'silver', label: 'Silver Shop' },
];

function cosmeticsKey(c: ProfileCosmetics): string {
  return [
    c.nameColor,
    c.avatarFrame,
    c.profileEffect,
    c.badge,
    c.title,
    c.profileTheme,
  ].join('|');
}

export function ProfileCosmeticsStudio({
  compactHeader = false,
}: {
  compactHeader?: boolean;
}) {
  const {
    user,
    publicProfile,
    cosmeticWallet,
    isAdmin,
    isSuperAdmin,
    openAuthModal,
    updateProfileCosmetics,
    refreshDailyCheckIn,
  } = useAuth();
  const activeDays = cosmeticWallet?.activeDays || 1;
  const activeMinutes = cosmeticWallet?.activeMinutes || 0;
  const effectiveLoyaltyMinutes = getEffectiveLoyaltyMinutes(activeMinutes, activeDays);
  const bronzeBalance = cosmeticWallet?.bronzeBalance || 0;
  const silverBalance = cosmeticWallet?.silverBalance || 0;
  const earnedSilverBalance = cosmeticWallet?.earnedSilverBalance || 0;
  const storeOnlySilverBalance = Math.max(0, silverBalance - earnedSilverBalance);
  const zeoBalance = cosmeticWallet?.goldBalance || 0;

  const savedCosmetics = useMemo(
    () => normalizeProfileCosmetics(publicProfile?.cosmetics),
    [publicProfile?.cosmetics]
  );
  const savedKey = cosmeticsKey(savedCosmetics);

  const [draft, setDraft] = useState<ProfileCosmetics>(savedCosmetics);
  const draftRef = useRef<ProfileCosmetics>(savedCosmetics);
  const savedRef = useRef<ProfileCosmetics>(savedCosmetics);
  const lastSavedKeyRef = useRef<string>(savedKey);
  const inFlightRef = useRef(false);
  const queuedSaveRef = useRef<{
    cosmetics: ProfileCosmetics;
    message: string;
    itemId: string;
    errorPrefix?: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('featured');
  const [searchQuery, setSearchQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [topUpModalOpen, setTopUpModalOpen] = useState(false);
  const [walletTab, setWalletTab] = useState<'packages' | 'convert' | 'cashout'>('packages');
  const [walletFeedback, setWalletFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Silver Packages QR Ph form
  const [selectedPkgId, setSelectedPkgId] = useState<string>(SILVER_PACKAGES[2]?.id || SILVER_PACKAGES[0].id);
  const [pkgPayerName, setPkgPayerName] = useState('');
  const [pkgMethod, setPkgMethod] = useState<RebrandPaymentMethod>('GCash');
  const [pkgReference, setPkgReference] = useState('');
  const [submittingPkg, setSubmittingPkg] = useState(false);
  const [savingQr, setSavingQr] = useState(false);

  // Converters
  const [bronzeConvertSilverAmt, setBronzeConvertSilverAmt] = useState('1');
  const [convertingBronze, setConvertingBronze] = useState(false);
  const [silverConvertZeoAmt, setSilverConvertZeoAmt] = useState('1');
  const [convertingSilver, setConvertingSilver] = useState(false);

  const [staffList, setStaffList] = useState<StaffDirectoryEntry[]>([]);
  const [silverTxs, setSilverTxs] = useState<SilverTransaction[]>([]);
  const [packageOrders, setPackageOrders] = useState<SilverPackageOrder[]>([]);
  const [goldWithdrawals, setGoldWithdrawals] = useState<GoldWithdrawalRequest[]>([]);

  savedRef.current = savedCosmetics;

  useEffect(() => {
    if (savedKey === lastSavedKeyRef.current) return;
    lastSavedKeyRef.current = savedKey;
    if (inFlightRef.current || queuedSaveRef.current) return;
    draftRef.current = savedCosmetics;
    setDraft(savedCosmetics);
  }, [savedCosmetics, savedKey]);

  useEffect(() => {
    return subscribeStaffDirectory(setStaffList);
  }, []);

  useEffect(() => {
    return subscribeSilverTransactions(user?.uid || null, false, setSilverTxs);
  }, [user?.uid]);

  useEffect(() => {
    return subscribeSilverPackageOrders(user?.uid || null, false, setPackageOrders);
  }, [user?.uid]);

  useEffect(() => {
    return subscribeGoldWithdrawals(user?.uid || null, false, setGoldWithdrawals);
  }, [user?.uid]);

  useEffect(() => {
    const defaultName = publicProfile?.displayName || user?.displayName || '';
    if (!pkgPayerName && defaultName) setPkgPayerName(defaultName);
  }, [pkgPayerName, publicProfile?.displayName, user?.displayName]);

  const openCoinHubModal = (tab: 'packages' | 'convert' | 'cashout' = 'packages') => {
    setWalletTab(tab);
    setWalletFeedback(null);
    setTopUpModalOpen(true);
  };

  const handleSubmitSilverPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setWalletFeedback({ type: 'err', text: 'Please verify your email first.' });
      return;
    }
    setSubmittingPkg(true);
    setWalletFeedback(null);
    try {
      await submitSilverPackageOrder({
        uid: user.uid,
        userEmail: user.email || '',
        payerName: pkgPayerName,
        packageId: selectedPkgId,
        method: pkgMethod,
        referenceNumber: pkgReference,
      });
      setPkgReference('');
      setWalletFeedback({
        type: 'ok',
        text: 'Silver package receipt submitted! The App Owner will verify your QR Ph payment and credit your Silver balance.',
      });
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not submit Silver package order.',
      });
    } finally {
      setSubmittingPkg(false);
    }
  };

  const handleSaveQrImage = async () => {
    setSavingQr(true);
    try {
      const response = await fetch(QR_PH_URL);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'silver-package-qrph.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
    } catch {
      setWalletFeedback({
        type: 'err',
        text: 'Could not download automatically — long-press or right-click the QR image to save it.',
      });
    } finally {
      setSavingQr(false);
    }
  };

  const handleConvertBronze = async () => {
    if (!user?.emailVerified) return;
    const amt = Math.floor(Number(bronzeConvertSilverAmt) || 0);
    setConvertingBronze(true);
    setWalletFeedback(null);
    try {
      const res = await convertBronzeToSilver({
        uid: user.uid,
        displayName: previewName,
        silverAmount: amt,
      });
      setWalletFeedback({
        type: 'ok',
        text: `Converted ${(amt * BRONZE_PER_SILVER).toLocaleString()} Bronze Coins into +${amt.toLocaleString()} Activity-Earned Silver! Total Silver: ${res.nextSilver.toLocaleString()}.`,
      });
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Conversion failed.',
      });
    } finally {
      setConvertingBronze(false);
    }
  };

  const handleConvertSilverToZeo = async () => {
    if (!user?.emailVerified) return;
    const amt = Math.floor(Number(silverConvertZeoAmt) || 0);
    setConvertingSilver(true);
    setWalletFeedback(null);
    try {
      const res = await convertSilverToZeo({
        uid: user.uid,
        displayName: previewName,
        goldAmount: amt,
      });
      setWalletFeedback({
        type: 'ok',
        text: `Converted ${(amt * SILVER_PER_ZEO).toLocaleString()} Earned Silver into +${amt.toLocaleString()} Zeo Currency! New Zeo Currency balance: ${res.nextGold.toLocaleString()}.`,
      });
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Conversion failed.',
      });
    } finally {
      setConvertingSilver(false);
    }
  };

  const previewName =
    publicProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Anime Fan';
  const previewAvatar = publicProfile?.avatarUrl || '';
  const previewBio =
    publicProfile?.bio || 'Custom profile cosmetics active across your profile, forum & comments.';

  const equippedCount = countEquippedCosmetics(draft);

  const visibleCatalog = useMemo(() => {
    return PROFILE_COSMETICS_CATALOG.filter((item) => {
      if (item.unlockType === 'owner') return isSuperAdmin;
      if (item.unlockType === 'basic') {
        return Boolean(cosmeticWallet?.basicPicks?.[item.category] === item.id);
      }
      return true;
    });
  }, [isSuperAdmin, cosmeticWallet]);

  const unlockedCount = useMemo(() => {
    return visibleCatalog.filter((item) =>
      isCosmeticUnlocked(item, {
        isAdmin,
        isSuperAdmin,
        wallet: cosmeticWallet,
        equippedCosmetics: savedCosmetics,
      })
    ).length;
  }, [visibleCatalog, isAdmin, isSuperAdmin, cosmeticWallet, savedCosmetics]);

  const nextLoyaltyMilestone = useMemo(
    () =>
      LOYALTY_MILESTONES.find(
        (m) => activeDays < m.days && effectiveLoyaltyMinutes < m.watchMinutes
      ) || null,
    [activeDays, effectiveLoyaltyMinutes]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleCatalog.filter((item) => {
      if (activeTab === 'equipped') {
        if (draft[item.category] !== item.id) return false;
      } else if (activeTab !== 'all' && item.category !== activeTab) {
        return false;
      }

      if (sourceFilter === 'unlocked') {
        if (
          !isCosmeticUnlocked(item, {
            isAdmin,
            isSuperAdmin,
            wallet: cosmeticWallet,
            equippedCosmetics: savedCosmetics,
          })
        ) {
          return false;
        }
      } else if (sourceFilter !== 'all' && item.unlockType !== sourceFilter) {
        return false;
      }

      if (collectionFilter !== 'all' && item.collection !== collectionFilter) {
        return false;
      }

      if (rarityFilter !== 'all' && item.rarity !== rarityFilter) {
        return false;
      }

      if (q) {
        const hay = `${item.name} ${item.description} ${item.collection} ${item.rarity} ${COSMETIC_CATEGORY_LABELS[item.category]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'price-asc') {
        const ap = a.unlockType === 'silver' ? a.silverPrice || 0 : Number.MAX_SAFE_INTEGER;
        const bp = b.unlockType === 'silver' ? b.silverPrice || 0 : Number.MAX_SAFE_INTEGER;
        return ap !== bp ? ap - bp : a.featuredOrder - b.featuredOrder;
      }
      if (sortMode === 'price-desc') {
        const ap = a.unlockType === 'silver' ? a.silverPrice || 0 : -1;
        const bp = b.unlockType === 'silver' ? b.silverPrice || 0 : -1;
        return ap !== bp ? bp - ap : a.featuredOrder - b.featuredOrder;
      }
      if (sortMode === 'rarity') {
        const diff = RARITY_WEIGHT[b.rarity] - RARITY_WEIGHT[a.rarity];
        return diff !== 0 ? diff : a.featuredOrder - b.featuredOrder;
      }
      if (sortMode === 'name') {
        return a.name.localeCompare(b.name);
      }
      return a.featuredOrder - b.featuredOrder;
    });
  }, [
    visibleCatalog,
    activeTab,
    sourceFilter,
    collectionFilter,
    rarityFilter,
    sortMode,
    searchQuery,
    draft,
    isAdmin,
    cosmeticWallet,
    savedCosmetics,
  ]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CosmeticCategory, number> = {
      nameColor: 0,
      avatarFrame: 0,
      profileEffect: 0,
      badge: 0,
      title: 0,
      profileTheme: 0,
    };
    for (const item of visibleCatalog) {
      counts[item.category] += 1;
    }
    return counts;
  }, [visibleCatalog]);

  const formatActionError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {
          error?: string;
          operationType?: string;
          path?: string | null;
        };
        if (parsed?.error) {
          return parsed.path
            ? `${parsed.error} [${parsed.operationType || 'write'} ${parsed.path}]`
            : parsed.error;
        }
      } catch {
        // Ignore parse failure
      }
    }
    return raw || fallback;
  };

  const flushSaveQueue = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      while (queuedSaveRef.current) {
        const pending = queuedSaveRef.current;
        queuedSaveRef.current = null;
        setSavingId(pending.itemId);
        try {
          await updateProfileCosmetics(pending.cosmetics);
          lastSavedKeyRef.current = cosmeticsKey(pending.cosmetics);
          if (!queuedSaveRef.current) {
            setFeedback({ type: 'ok', text: pending.message });
          }
        } catch (err) {
          if (!queuedSaveRef.current) {
            draftRef.current = savedRef.current;
            setDraft(savedRef.current);
            const errDetail = formatActionError(err, 'Could not update profile customization.');
            setFeedback({
              type: 'err',
              text: pending.errorPrefix ? `${pending.errorPrefix}${errDetail}` : errDetail,
            });
          }
        }
      }
    } finally {
      inFlightRef.current = false;
      setSavingId(null);
    }
  };

  const enqueueCosmeticsSave = (
    next: ProfileCosmetics,
    itemId: string,
    message: string,
    errorPrefix?: string
  ) => {
    draftRef.current = next;
    setDraft(next);
    queuedSaveRef.current = { cosmetics: next, itemId, message, errorPrefix };
    void flushSaveQueue();
  };

  const previewItemInBanner = (item: ProfileCosmeticItem) => {
    const current = draftRef.current;
    const isCurrentlySelected = current[item.category] === item.id;
    const next: ProfileCosmetics = {
      ...current,
      [item.category]: isCurrentlySelected ? '' : item.id,
    };
    draftRef.current = next;
    setDraft(next);
    setFeedback({
      type: 'ok',
      text: isCurrentlySelected
        ? `Removed ${item.name} from live preview.`
        : `Previewing ${item.name} in the banner above.`,
    });
  };

  const handleToggleItem = (item: ProfileCosmeticItem) => {
    setFeedback(null);
    const unlocked = isCosmeticUnlocked(item, {
      isAdmin,
      isSuperAdmin,
      wallet: cosmeticWallet,
      equippedCosmetics: savedCosmetics,
    });

    if (!unlocked || !user?.emailVerified) {
      previewItemInBanner(item);
      return;
    }

    const current = draftRef.current;
    const isCurrentlySelected = current[item.category] === item.id;
    const safeNext: ProfileCosmetics = { ...savedRef.current };
    SLOT_ORDER.forEach((cat) => {
      const id = current[cat];
      if (!id) {
        safeNext[cat] = '';
        return;
      }
      const found = getCosmeticById(id);
      if (
        found &&
        isCosmeticUnlocked(found, {
          isAdmin,
          isSuperAdmin,
          wallet: cosmeticWallet,
          equippedCosmetics: savedCosmetics,
        })
      ) {
        safeNext[cat] = id;
      }
    });
    safeNext[item.category] = isCurrentlySelected ? '' : item.id;

    const msg = isCurrentlySelected
      ? `Unequipped ${item.name}.`
      : `Equipped ${item.name} (${COSMETIC_CATEGORY_LABELS[item.category]}).`;
    enqueueCosmeticsSave(safeNext, item.id, msg);
  };

  const handleClaimOrBuy = async (item: ProfileCosmeticItem) => {
    setFeedback(null);
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setFeedback({
        type: 'err',
        text: 'Please verify your email address in My Profile before claiming or buying cosmetics.',
      });
      return;
    }

    setClaimingId(item.id);
    try {
      if (item.unlockType === 'owner') {
        if (!isSuperAdmin) {
          setFeedback({
            type: 'err',
            text: 'This border is reserved exclusively for the App Owner.',
          });
          return;
        }
      } else if (item.unlockType === 'tenure') {
        await claimLoyaltyCosmetic(user.uid, item);
      } else if (item.unlockType === 'silver') {
        await purchaseSilverCosmetic({
          uid: user.uid,
          displayName: previewName,
          item,
        });
      }

      const next: ProfileCosmetics = { ...savedRef.current };
      SLOT_ORDER.forEach((cat) => {
        if (cat === item.category) {
          next[cat] = item.id;
          return;
        }
        const savedId = savedRef.current[cat];
        if (!savedId) {
          next[cat] = '';
          return;
        }
        const found = getCosmeticById(savedId);
        const stillAuthorized =
          found &&
          isCosmeticUnlocked(found, {
            isAdmin,
            isSuperAdmin,
            wallet: cosmeticWallet,
            equippedCosmetics: savedRef.current,
          });
        next[cat] = stillAuthorized ? savedId : '';
      });

      enqueueCosmeticsSave(
        next,
        item.id,
        `Unlocked and equipped ${item.name} (${COSMETIC_CATEGORY_LABELS[item.category]})!`,
        `Unlocked ${item.name}, but auto-equip failed: `
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatActionError(err, `Could not unlock ${item.name}.`),
      });
    } finally {
      setClaimingId(null);
    }
  };

  const handleClearSlot = (category: CosmeticCategory) => {
    const current = draftRef.current;
    if (!current[category]) return;
    const existingItem = getCosmeticById(current[category]);

    if (!user?.emailVerified || !savedRef.current[category]) {
      const previewNext: ProfileCosmetics = { ...current, [category]: '' };
      draftRef.current = previewNext;
      setDraft(previewNext);
      return;
    }

    const safeNext: ProfileCosmetics = { ...savedRef.current, [category]: '' };
    const label = existingItem?.name || COSMETIC_CATEGORY_LABELS[category];
    enqueueCosmeticsSave(safeNext, `slot-${category}`, `Unequipped ${label}.`);
  };

  const handleResetAll = () => {
    setFeedback(null);
    const hasAnySaved = hasAnyEquippedCosmetic(savedRef.current);
    if (!user?.emailVerified || !hasAnySaved) {
      draftRef.current = EMPTY_PROFILE_COSMETICS;
      setDraft(EMPTY_PROFILE_COSMETICS);
      return;
    }
    enqueueCosmeticsSave(
      EMPTY_PROFILE_COSMETICS,
      'reset-all',
      'Cleared all equipped profile cosmetics.'
    );
  };

  const handleRefreshCheckIn = async () => {
    if (!user?.emailVerified) return;
    setCheckingIn(true);
    try {
      await refreshDailyCheckIn();
      setFeedback({
        type: 'ok',
        text: 'Checked daily activity streak! Active days update automatically once per UTC day.',
      });
    } finally {
      setCheckingIn(false);
    }
  };

  const renderCardStage = (item: ProfileCosmeticItem) => {
    switch (item.category) {
      case 'nameColor':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] flex items-center justify-center px-3 overflow-hidden relative">
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] to-transparent pointer-events-none" />
            <CosmeticDisplayName
              name={previewName}
              nameColorId={item.id}
              className="font-display text-lg font-extrabold truncate max-w-full"
            />
          </div>
        );

      case 'avatarFrame':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] flex items-center justify-center overflow-hidden relative">
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] to-transparent pointer-events-none" />
            <CosmeticAvatar
              avatarUrl={previewAvatar}
              displayName={previewName}
              avatarFrameId={item.id}
              size="lg"
            />
          </div>
        );

      case 'profileEffect':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] overflow-hidden relative">
            <CosmeticProfileEffectLayer effectId={item.id} />
          </div>
        );

      case 'badge':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] flex items-center justify-center px-3 overflow-hidden relative">
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] to-transparent pointer-events-none" />
            <CosmeticBadgeChip badgeId={item.id} />
          </div>
        );

      case 'title':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] flex flex-col items-center justify-center gap-1 px-3 overflow-hidden relative">
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] to-transparent pointer-events-none" />
            <span className="font-display text-sm font-bold text-primary truncate max-w-full">
              {previewName}
            </span>
            <CosmeticTitleTag titleId={item.id} className="text-xs truncate max-w-full" />
          </div>
        );

      case 'profileTheme':
        return (
          <div className="h-28 w-full rounded-t-xl bg-[#0B0D14] flex items-center justify-center px-4 overflow-hidden relative">
            <CosmeticProfileCardShell
              themeId={item.id}
              className="w-full max-w-[210px]"
              innerClassName="px-3 py-2 flex items-center gap-2.5"
            >
              <CosmeticAvatar avatarUrl={previewAvatar} displayName={previewName} size="sm" />
              <span className="font-display text-xs font-bold text-primary truncate">
                {previewName}
              </span>
            </CosmeticProfileCardShell>
          </div>
        );
    }
  };

  const renderSourceBadge = (item: ProfileCosmeticItem) => {
    if (item.unlockType === 'owner') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#291C0B] border border-[#FACC15]/55 text-[#FEF08A] text-[10px] font-semibold">
          <Crown className="w-2.5 h-2.5 text-[#FACC15]" />
          Owner Exclusive
        </span>
      );
    }
    if (item.unlockType === 'basic') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent/15 border border-accent/35 text-accent text-[10px] font-semibold">
          <Sparkles className="w-2.5 h-2.5" />
          Legacy Unlock
        </span>
      );
    }
    if (item.unlockType === 'tenure') {
      const reached = meetsLoyaltyRequirement(item, activeMinutes, activeDays);
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
            reached
              ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
              : 'bg-elevated border-strong text-secondary'
          }`}
        >
          <Calendar className="w-2.5 h-2.5" />
          {formatLoyaltyRequirementLabel(item)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-elevated border border-strong text-[#E2E8F0] text-[10px] font-semibold tabular-nums">
        <Coins className="w-2.5 h-2.5 text-[#CBD5E1]" />
        {(item.silverPrice || 0).toLocaleString()} Silver
      </span>
    );
  };

  const renderCardActions = (item: ProfileCosmeticItem) => {
    const selected = draft[item.category] === item.id;
    const savedSelected = savedCosmetics[item.category] === item.id;
    const isSavingThis = savingId === item.id;
    const isClaimingThis = claimingId === item.id;
    const unlocked = isCosmeticUnlocked(item, {
      isAdmin,
      isSuperAdmin,
      wallet: cosmeticWallet,
      equippedCosmetics: savedCosmetics,
    });

    if (unlocked) {
      return (
        <button
          type="button"
          disabled={isSavingThis}
          onClick={() => handleToggleItem(item)}
          className={`w-full min-h-[30px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-lg border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
            savedSelected
              ? 'bg-accent border-accent text-accent-contrast'
              : 'bg-elevated border-strong text-primary hover:border-accent/60'
          }`}
        >
          {savedSelected ? (
            <>
              <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              {isSavingThis ? 'Saving…' : 'Equipped'}
            </>
          ) : isSavingThis ? (
            'Equipping…'
          ) : (
            'Equip'
          )}
        </button>
      );
    }

    if (item.unlockType === 'owner') {
      return (
        <div className="flex items-center justify-center min-h-[30px] sm:min-h-[36px] rounded-lg bg-surface border border-subtle text-[11px] font-semibold text-muted gap-1">
          <Lock className="w-3 h-3" />
          App Owner Only
        </div>
      );
    }

    if (item.unlockType === 'basic') {
      return (
        <button
          type="button"
          onClick={() => previewItemInBanner(item)}
          className="w-full min-h-[30px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer"
        >
          <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
          {selected ? 'Previewing' : 'Preview'}
        </button>
      );
    }

    if (item.unlockType === 'tenure') {
      const reqDays = item.requiredActiveDays || 7;
      const reqHours = item.requiredWatchMinutes ? Math.round(item.requiredWatchMinutes / 60) : null;
      const reached = Boolean(
        user?.emailVerified && meetsLoyaltyRequirement(item, activeMinutes, activeDays)
      );
      const effectiveHours = (effectiveLoyaltyMinutes / 60).toFixed(1);

      if (reached) {
        return (
          <button
            type="button"
            disabled={isClaimingThis || isSavingThis}
            onClick={() => void handleClaimOrBuy(item)}
            className="w-full min-h-[30px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#122620] border border-[#2C6B53] hover:bg-[#19332B] text-[#95DDC2] text-[11px] sm:text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            {isClaimingThis ? 'Unlocking…' : 'Claim Loyalty Reward & Equip'}
          </button>
        );
      }

      return (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => previewItemInBanner(item)}
            className="min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 inline-flex items-center justify-center gap-1 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer"
          >
            <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
            {selected ? 'Previewing' : 'Preview'}
          </button>
          <span className="flex-1 min-h-[30px] sm:min-h-[36px] px-2 inline-flex items-center justify-center gap-1 rounded-lg bg-surface border border-subtle text-[10px] sm:text-[11px] font-semibold text-muted tabular-nums truncate">
            <Lock className="w-3 h-3 shrink-0" />
            {user
              ? reqHours
                ? `${effectiveHours}/${reqHours}h · ${activeDays}/${reqDays}d`
                : `${activeDays}/${reqDays}d`
              : formatLoyaltyRequirementLabel(item)}
          </span>
        </div>
      );
    }

    // Silver Shop item
    const price = item.silverPrice || 0;
    const canAfford = Boolean(user?.emailVerified && silverBalance >= price);

    if (canAfford) {
      return (
        <button
          type="button"
          disabled={isClaimingThis || isSavingThis}
          onClick={() => void handleClaimOrBuy(item)}
          className="w-full min-h-[30px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Coins className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
          {isClaimingThis ? 'Purchasing…' : `Buy ${price.toLocaleString()} Silver & Equip`}
        </button>
      );
    }

    const deficit = Math.max(1, price - silverBalance);
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => previewItemInBanner(item)}
          className="min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 inline-flex items-center justify-center gap-1 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer"
        >
          <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
          {selected ? 'Previewing' : 'Preview'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!user) {
              openAuthModal();
            } else {
              setTopUpModalOpen(true);
            }
          }}
          className="flex-1 min-h-[30px] sm:min-h-[36px] px-2 sm:px-2.5 inline-flex items-center justify-center gap-1 rounded-lg bg-elevated border border-strong hover:border-accent/60 text-[10px] sm:text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer whitespace-nowrap tabular-nums"
        >
          <Coins className="w-3 h-3 text-[#CBD5E1] shrink-0" />
          {user ? `Need ${deficit.toLocaleString()} Silver` : `${price.toLocaleString()} Silver`}
        </button>
      </div>
    );
  };

  return (
    <section className="rounded-2xl bg-surface border border-subtle p-3.5 sm:p-5 md:p-6 space-y-4 sm:space-y-5">
      {/* Studio Heading */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 sm:gap-3.5">
          <img
            src="/assets/aistudio/zeo_logo__1__de92e77a.png"
            alt="Zeo Store logo"
            className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl border border-strong bg-black object-cover shrink-0"
          />
          <div>
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
              Profile Cosmetics, Loyalty &amp; Silver Shop
            </p>
            <h2
              className={`font-display font-bold text-primary ${
                compactHeader ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'
              }`}
            >
              Zeo Store
            </h2>
            <p className="text-[11px] sm:text-xs text-secondary mt-0.5">
              {isAdmin
                ? 'App Owner status active — every name color, frame, effect, badge, title, and profile theme is unlocked.'
                : 'Customize your profile cosmetics and earn & spend Bronze, Silver, or Zeo Coins.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          {hasAnyEquippedCosmetic(draft) && (
            <button
              type="button"
              disabled={savingId === 'reset-all'}
              onClick={handleResetAll}
              className="inline-flex items-center gap-1 min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              {hasAnyEquippedCosmetic(savedCosmetics) ? 'Clear equipped' : 'Reset preview'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openCoinHubModal('packages')}
            className="inline-flex items-center gap-1.5 min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
          >
            <Coins className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#CBD5E1]" />
            Coin Hub &amp; Silver Packs
          </button>
        </div>
      </div>

      {/* 3 Status Cards: Access Tier, Loyalty Progression, Coin Wallet */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Card 1: Access Tier */}
        <div className="rounded-xl bg-canvas border border-subtle p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Membership Tier
              </p>
              <p className="font-display text-sm font-bold text-primary mt-0.5 flex items-center gap-1.5">
                {isAdmin ? (
                  <>
                    <Crown className="w-4 h-4 text-accent" />
                    {isSuperAdmin ? 'App Owner (All Unlocked)' : 'App Admin (All Unlocked)'}
                  </>
                ) : (
                  'Member (Store Unlocked)'
                )}
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-muted">
              {unlockedCount}/{visibleCatalog.length} unlocked
            </span>
          </div>

          <p className="text-[11px] text-secondary leading-relaxed">
            {isAdmin
              ? 'Full Store catalog unlocked automatically across all 6 profile customization categories.'
              : 'Store, Loyalty unlocks & Store Silver spending are open across all 6 profile customization categories.'}
          </p>
        </div>

        {/* Card 2: Watch Hours + Active Days Loyalty */}
        <div className="rounded-xl bg-canvas border border-subtle p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Loyalty Progression
              </p>
              <p className="font-display text-sm font-bold text-primary mt-0.5 flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-4 h-4 text-accent" />
                {user
                  ? `${(effectiveLoyaltyMinutes / 60).toFixed(1)}h Score (${(activeMinutes / 60).toFixed(1)}h watch · ${activeDays}d)`
                  : 'Sign in to track Loyalty'}
              </p>
            </div>
            {user?.emailVerified && (
              <button
                type="button"
                disabled={checkingIn}
                onClick={() => void handleRefreshCheckIn()}
                title="Verify today's UTC daily check-in (+1h Loyalty bonus per active day)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated border border-strong text-[10px] font-semibold text-secondary hover:text-primary cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${checkingIn ? 'animate-spin' : ''}`} />
                Check in
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {LOYALTY_MILESTONES.map((m) => {
              const reached = Boolean(
                user && (activeDays >= m.days || effectiveLoyaltyMinutes >= m.watchMinutes)
              );
              return (
                <span
                  key={m.days}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold tabular-nums border ${
                    reached
                      ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                      : 'bg-surface border-subtle text-muted'
                  }`}
                >
                  {m.shortLabel}
                </span>
              );
            })}
          </div>

          <p className="text-[11px] text-secondary">
            {nextLoyaltyMilestone
              ? `Active Watch Hours + 1h bonus per Active Day unlock Loyalty items. Next: ${nextLoyaltyMilestone.label}.`
              : 'All Loyalty milestone tiers unlocked!'}
          </p>
        </div>

        {/* Card 3: Coin Wallet (Bronze, Silver, Zeo Currency) */}
        <div className="rounded-xl bg-canvas border border-subtle p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Coin Hub &amp; Zeo Currency
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#E2A97E] tabular-nums">
                  <Coins className="w-3.5 h-3.5" />
                  {user ? bronzeBalance.toLocaleString() : 0} Bronze
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-primary tabular-nums">
                  <Coins className="w-3.5 h-3.5 text-[#CBD5E1]" />
                  {user ? silverBalance.toLocaleString() : 0} Silver
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#F59E0B] tabular-nums">
                  <Crown className="w-3.5 h-3.5" />
                  {user ? zeoBalance.toLocaleString() : 0} Zeo
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openCoinHubModal('packages')}
              className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              <Coins className="w-3 h-3" />
              Packages
            </button>
          </div>

          <p className="text-[11px] text-secondary leading-relaxed">
            1,000 Bronze = ₱10 value · 1,000 Earned Silver = 1 Zeo Currency. Buy budget Store Silver packs for cosmetics!
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => openCoinHubModal('convert')}
              className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
            >
              Convert Coins →
            </button>
          </div>
        </div>
      </div>

      {/* Live Banner Preview & Store Catalog (Open to all logged-in & browsing users) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <Eye className="w-3.5 h-3.5 text-accent" />
            {user?.emailVerified ? 'Live Profile Preview & Equipped Look' : 'Interactive Store Preview'}
          </span>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {equippedCount}/6 active in banner
          </span>
        </div>

        <ProfileIdentityBanner
          displayName={previewName}
          avatarUrl={previewAvatar}
          subtitle={
            isAdmin
              ? isSuperAdmin
                ? 'App Owner'
                : 'App Admin'
              : user
                ? `${activeDays}d Active · Store`
                : 'Preview Mode'
          }
          bio={previewBio}
          cosmetics={draft}
          rightAction={
            user ? (
              <Link
                to={`/profile/${encodeURIComponent(user.uid)}`}
                className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-lg bg-surface/85 border border-strong text-xs font-semibold text-primary hover:border-accent/60 whitespace-nowrap"
              >
                View Public Profile
              </Link>
            ) : undefined
          }
        />

        {/* Active 6-Slot Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {SLOT_ORDER.map((cat) => {
            const itemId = draft[cat];
            const equippedItem = getCosmeticById(itemId);
            const isSaved = savedCosmetics[cat] === itemId && Boolean(itemId);
            return (
              <div
                key={cat}
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 min-w-0 ${
                  equippedItem
                    ? isSaved
                      ? 'bg-elevated/80 border-accent/55'
                      : 'bg-elevated/50 border-strong'
                    : 'bg-canvas border-subtle'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(cat)}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted truncate">
                    {COSMETIC_CATEGORY_LABELS[cat]}
                  </span>
                  <span
                    className={`block text-xs font-semibold truncate ${
                      equippedItem ? 'text-primary' : 'text-muted'
                    }`}
                  >
                    {equippedItem ? equippedItem.name : 'None'}
                  </span>
                </button>
                {equippedItem && (
                  <button
                    type="button"
                    onClick={() => handleClearSlot(cat)}
                    aria-label={`Remove ${equippedItem.name}`}
                    title={`Remove ${equippedItem.name}`}
                    className="w-6 h-6 rounded-md bg-surface border border-strong flex items-center justify-center text-secondary hover:text-primary shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
              : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Category Tabs */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          const tabCount =
            tab.id === 'all'
              ? visibleCatalog.length
              : tab.id === 'equipped'
                ? equippedCount
                : categoryCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3.5 rounded-full border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1 sm:gap-1.5 ${
                active
                  ? 'bg-accent border-accent text-accent-contrast'
                  : 'bg-canvas border-subtle text-secondary hover:text-primary hover:border-strong'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`font-mono text-[9.5px] sm:text-[10px] tabular-nums ${
                  active ? 'opacity-85' : 'text-muted'
                }`}
              >
                {tabCount}
              </span>
            </button>
          );
        })}
      </div>

      {/* Unlock Source Filter, Collection, Rarity, Sort & Search Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-3 space-y-1">
          <label
            htmlFor="cosmetic-source"
            className="block text-[10px] font-bold uppercase tracking-wider text-muted"
          >
            Unlock Source
          </label>
          <select
            id="cosmetic-source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            {SOURCE_FILTERS.map((sf) => (
              <option key={sf.id} value={sf.id}>
                {sf.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label
            htmlFor="cosmetic-collection"
            className="block text-[10px] font-bold uppercase tracking-wider text-muted"
          >
            Collection
          </label>
          <select
            id="cosmetic-collection"
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="all">All collections</option>
            {COSMETIC_COLLECTIONS.filter((col) => isSuperAdmin || col !== 'Owner Exclusive').map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label
            htmlFor="cosmetic-rarity"
            className="block text-[10px] font-bold uppercase tracking-wider text-muted"
          >
            Rarity
          </label>
          <select
            id="cosmetic-rarity"
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value as RarityFilter)}
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="all">All rarities</option>
            <option value="Rare">Rare</option>
            <option value="Epic">Epic</option>
            <option value="Legendary">Legendary</option>
          </select>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label
            htmlFor="cosmetic-sort"
            className="block text-[10px] font-bold uppercase tracking-wider text-muted"
          >
            Sort
          </label>
          <select
            id="cosmetic-sort"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="w-full min-h-[40px] px-3 rounded-xl bg-canvas border border-strong text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="featured">Featured</option>
            <option value="price-asc">Silver: Low to High</option>
            <option value="price-desc">Silver: High to Low</option>
            <option value="rarity">Rarity</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label
            htmlFor="cosmetic-search"
            className="block text-[10px] font-bold uppercase tracking-wider text-muted"
          >
            Search
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="cosmetic-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items…"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-canvas border border-strong text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="sm:col-span-1 text-right font-mono text-[11px] tabular-nums text-muted pb-2.5 whitespace-nowrap">
          {filteredItems.length} item{filteredItems.length === 1 ? '' : 's'}
        </div>
      </div>

      {/* Item Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl bg-canvas border border-subtle p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-primary">
            {activeTab === 'equipped'
              ? 'No cosmetics equipped yet'
              : 'No matching cosmetics found'}
          </p>
          <p className="text-xs text-muted">
            {activeTab === 'equipped'
              ? isSuperAdmin
                ? 'Unlock & equip Loyalty rewards, Premium picks, or Silver Shop items above.'
                : 'Unlock & equip Loyalty rewards or Silver Shop items above.'
              : 'Try clearing your search or switching back to All sources & collections.'}
          </p>
          {activeTab !== 'equipped' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('all');
                setSourceFilter('all');
                setCollectionFilter('all');
                setRarityFilter('all');
                setSearchQuery('');
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg bg-elevated border border-strong text-xs font-semibold text-primary hover:border-accent/60 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredItems.map((item) => {
            const selected = draft[item.category] === item.id;
            const unlocked = isCosmeticUnlocked(item, {
              isAdmin,
              isSuperAdmin,
              wallet: cosmeticWallet,
              equippedCosmetics: savedCosmetics,
            });
            return (
              <div
                key={item.id}
                className={`rounded-xl bg-canvas border flex flex-col justify-between transition-colors ${
                  selected ? 'border-accent ring-1 ring-accent/40' : 'border-subtle hover:border-strong'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleToggleItem(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleItem(item);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  {renderCardStage(item)}

                  <div className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-primary leading-snug">
                        {item.name}
                      </h3>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${RARITY_COLOR[item.rarity]}`}
                      >
                        {item.rarity}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderSourceBadge(item)}
                      {unlocked && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#122620] text-[#95DDC2] text-[10px] font-semibold">
                          <Check className="w-2.5 h-2.5" />
                          Unlocked
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-secondary line-clamp-2 min-h-[2rem]">
                      {item.description}
                    </p>
                    <p className="text-[10px] text-muted uppercase tracking-wider pt-0.5">
                      {COSMETIC_CATEGORY_LABELS[item.category]} · {item.collection}
                    </p>
                  </div>
                </div>

                <div className="px-3.5 pb-3.5 pt-1">{renderCardActions(item)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3-Tier Coin Hub Modal: Silver Packages, Conversions & Zeo Currency */}
      {topUpModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Platform Coin Hub & Silver Packages"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-surface border border-strong p-3.5 sm:p-5 md:p-6 space-y-3.5 sm:space-y-4 max-h-[90dvh] flex flex-col">
            <div className="flex items-start justify-between gap-2.5 border-b border-subtle pb-2.5 sm:pb-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                  Store Economy · Bronze, Store Silver &amp; Zeo Currency
                </p>
                <h3 className="font-display text-base sm:text-lg font-bold text-primary flex items-center gap-1.5 sm:gap-2">
                  <Coins className="w-4 h-4 sm:w-5 sm:h-5 text-[#CBD5E1] shrink-0" />
                  Coin Hub, Silver Packages &amp; Cashout
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTopUpModalOpen(false)}
                aria-label="Close Coin Hub dialog"
                className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-elevated border border-strong flex items-center justify-center text-secondary hover:text-primary cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Balance Strip */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <div className="rounded-xl bg-canvas border border-subtle p-2 sm:p-3">
                <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-muted truncate">Bronze</p>
                <p className="font-mono text-sm sm:text-base font-bold text-[#E2A97E] tabular-nums mt-0.5">
                  {bronzeBalance.toLocaleString()}
                </p>
                <p className="text-[9.5px] sm:text-[10px] text-secondary hidden sm:block">
                  {BRONZE_VALUE_BENCHMARK_COUNT.toLocaleString()} Bronze = ₱{BRONZE_VALUE_BENCHMARK_PHP}
                </p>
              </div>
              <div className="rounded-xl bg-canvas border border-subtle p-2 sm:p-3">
                <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-muted truncate">Silver</p>
                <p className="font-mono text-sm sm:text-base font-bold text-primary tabular-nums mt-0.5">
                  {silverBalance.toLocaleString()}
                </p>
                <p className="text-[9.5px] sm:text-[10px] text-secondary tabular-nums hidden sm:block">
                  Earned: {earnedSilverBalance.toLocaleString()} · Store: {storeOnlySilverBalance.toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-canvas border border-subtle p-2 sm:p-3">
                <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-muted truncate">Zeo</p>
                <p className="font-mono text-sm sm:text-base font-bold text-[#F59E0B] tabular-nums mt-0.5">
                  {zeoBalance.toLocaleString()}
                </p>
                <p className="text-[9.5px] sm:text-[10px] text-secondary hidden sm:block">
                  1,000 Earned Silver = 1 Zeo
                </p>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-subtle pb-2.5 sm:pb-3">
              {(
                [
                  { id: 'packages', label: 'Silver Packages', icon: Coins },
                  { id: 'convert', label: 'Convert Coins', icon: ArrowRightLeft },
                  { id: 'cashout', label: 'Zeo Cashout', icon: Banknote },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = walletTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setWalletTab(tab.id);
                      setWalletFeedback(null);
                    }}
                    className={`min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-accent border-accent text-accent-contrast'
                        : 'bg-canvas border-subtle text-secondary hover:text-primary'
                    }`}
                  >
                    <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {walletFeedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  walletFeedback.type === 'ok'
                    ? 'bg-[#122620] border-[#2C6B53] text-[#95DDC2]'
                    : 'bg-[#28151F] border-cta/50 text-[#FFD1D9]'
                }`}
              >
                {walletFeedback.text}
              </div>
            )}

            <div className="overflow-y-auto space-y-4 pr-1">
              {/* TAB 1: CHEAP STORE SILVER PACKAGES + QR PH + STAFF CHAT */}
              {walletTab === 'packages' && (
                <>
                  <div className="rounded-xl bg-[#122620]/70 border border-[#2C6B53]/70 p-3.5 text-xs text-[#95DDC2] flex items-start gap-2.5">
                    <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        {SILVER_MAINTENANCE_NOTE}
                      </p>
                      <p className="text-[11px] text-[#95DDC2]/85 mt-0.5">
                        Cheap Store Silver lets any signed-in member customize their profile. Earn Zeo Currency strictly through active app engagement!
                      </p>
                    </div>
                  </div>

                  {/* Package Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SILVER_PACKAGES.map((pkg) => {
                      const selected = selectedPkgId === pkg.id;
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() => setSelectedPkgId(pkg.id)}
                          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                            selected
                              ? 'bg-elevated border-accent ring-1 ring-accent/40'
                              : 'bg-canvas border-subtle hover:border-strong'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-bold text-primary">
                              {pkg.name}
                            </span>
                            {pkg.badgeText && (
                              <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-semibold">
                                {pkg.badgeText}
                              </span>
                            )}
                          </div>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-mono text-base font-bold text-[#CBD5E1] tabular-nums">
                              {pkg.silverAmount.toLocaleString()} Silver
                            </span>
                            <span className="font-mono text-sm font-bold text-[#95DDC2] tabular-nums">
                              ₱{pkg.amountPhp.toLocaleString()}
                            </span>
                          </div>
                          <p className="text-[11px] text-secondary">{pkg.description}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* QR Ph Payment Submission */}
                  <form
                    onSubmit={handleSubmitSilverPackage}
                    className="rounded-xl bg-canvas border border-strong p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <QrCode className="w-4 h-4 text-accent" />
                        Buy Selected Package via QR Ph
                      </p>
                      <button
                        type="button"
                        disabled={savingQr}
                        onClick={() => void handleSaveQrImage()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        {savingQr ? 'Saving…' : 'Save QR Image'}
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
                      <img
                        src={QR_PH_URL}
                        alt="QR Ph payment code"
                        className="w-36 h-36 rounded-xl bg-white p-1.5 object-contain border border-strong shrink-0"
                      />
                      <div className="flex-1 w-full space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                              Payer Name
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={60}
                              value={pkgPayerName}
                              onChange={(e) => setPkgPayerName(e.target.value)}
                              placeholder="Your full name"
                              className="w-full min-h-[36px] px-3 rounded-lg bg-surface border border-strong text-xs text-primary"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                              Payment Method
                            </label>
                            <select
                              value={pkgMethod}
                              onChange={(e) => setPkgMethod(e.target.value as RebrandPaymentMethod)}
                              className="w-full min-h-[36px] px-3 rounded-lg bg-surface border border-strong text-xs text-primary"
                            >
                              <option value="GCash">GCash</option>
                              <option value="Maya">Maya</option>
                              <option value="Bank QR Ph">Bank QR Ph</option>
                              <option value="Other QR Ph">Other QR Ph</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                            Reference Number
                          </label>
                          <input
                            type="text"
                            required
                            minLength={6}
                            maxLength={64}
                            value={pkgReference}
                            onChange={(e) => setPkgReference(e.target.value)}
                            placeholder="Paste transaction reference number (min 6 chars)"
                            className="w-full min-h-[36px] px-3 rounded-lg bg-surface border border-strong text-xs font-mono text-primary"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={submittingPkg}
                          className="w-full min-h-[38px] px-4 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-xs font-semibold cursor-pointer"
                        >
                          {submittingPkg
                            ? 'Submitting Receipt…'
                            : `Submit ₱${(SILVER_PACKAGES.find((p) => p.id === selectedPkgId)?.amountPhp || 0).toLocaleString()} (${(SILVER_PACKAGES.find((p) => p.id === selectedPkgId)?.silverAmount || 0).toLocaleString()} Silver)`}
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* User's Silver Package Order History */}
                  {packageOrders.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        Your Package Receipts
                      </p>
                      {packageOrders.slice(0, 4).map((ord) => (
                        <div
                          key={ord.orderId}
                          className="rounded-lg bg-canvas border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-primary truncate">
                              {ord.packageName} · {ord.silverAmount.toLocaleString()} Silver (₱{ord.amountPhp})
                            </p>
                            <p className="text-[10px] text-muted font-mono">
                              {ord.method} · Ref {ord.referenceNumber}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                              ord.status === 'verified'
                                ? 'bg-[#122620] text-[#95DDC2]'
                                : ord.status === 'rejected'
                                  ? 'bg-[#28151F] text-[#FFD1D9]'
                                  : 'bg-elevated text-accent'
                            }`}
                          >
                            {ord.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Staff Chat Top-Up Option */}
                  <div className="space-y-2 pt-2 border-t border-subtle">
                    <p className="text-xs font-semibold text-primary">
                      Or message an App Owner / Moderator in chat to top up directly:
                    </p>
                    {staffList.length === 0 ? (
                      <Link
                        to="/messages"
                        onClick={() => setTopUpModalOpen(false)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-elevated border border-strong text-xs font-semibold text-primary"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-accent" />
                        Open Direct Messages
                      </Link>
                    ) : (
                      <div className="space-y-1.5">
                        {staffList.map((staff) => (
                          <div
                            key={staff.uid}
                            className="rounded-xl bg-canvas border border-subtle p-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CosmeticAvatar
                                avatarUrl={staff.avatarUrl}
                                displayName={staff.displayName}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-primary truncate">
                                  {staff.displayName}
                                </p>
                                <span
                                  className={`text-[10px] font-semibold uppercase ${
                                    staff.role === 'owner' ? 'text-accent' : 'text-[#95DDC2]'
                                  }`}
                                >
                                  {staff.role === 'owner' ? 'App Owner' : 'Moderator'}
                                </span>
                              </div>
                            </div>
                            <Link
                              to={`/messages?to=${encodeURIComponent(staff.uid)}&topup=1`}
                              onClick={() => setTopUpModalOpen(false)}
                              className="min-h-[32px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-elevated border border-strong hover:border-accent/60 text-xs font-semibold text-primary whitespace-nowrap shrink-0"
                            >
                              <MessageSquare className="w-3 h-3 text-accent" />
                              Chat →
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TAB 2: COIN CONVERTERS (BRONZE -> EARNED SILVER -> ZEO CURRENCY) */}
              {walletTab === 'convert' && (
                <div className="space-y-4">
                  {/* Bronze -> Earned Silver */}
                  <div className="rounded-xl bg-canvas border border-subtle p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-primary">
                          Convert Bronze Coins → Activity-Earned Silver
                        </p>
                        <p className="text-xs text-secondary mt-0.5">
                          <span className="font-mono text-primary">100 Bronze = 1 Earned Silver</span> · Benchmark:{' '}
                          <span className="font-mono text-[#E2A97E]">
                            {BRONZE_VALUE_BENCHMARK_COUNT.toLocaleString()} Bronze = ₱{BRONZE_VALUE_BENCHMARK_PHP}
                          </span>{' '}
                          value (and scaling up).
                        </p>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#E2A97E] tabular-nums shrink-0">
                        {bronzeBalance.toLocaleString()} Bronze
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 flex-1 min-w-0 w-full sm:w-auto">
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, Math.floor(bronzeBalance / BRONZE_PER_SILVER))}
                          value={bronzeConvertSilverAmt}
                          onChange={(e) => setBronzeConvertSilverAmt(e.target.value)}
                          className="w-24 min-h-[36px] px-3 rounded-lg bg-surface border border-strong text-xs font-mono text-primary shrink-0"
                        />
                        <span className="text-xs text-secondary font-mono truncate">
                          Silver (uses{' '}
                          {((Math.max(0, Math.floor(Number(bronzeConvertSilverAmt) || 0))) * BRONZE_PER_SILVER).toLocaleString()}{' '}
                          Bronze)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBronzeConvertSilverAmt(
                            String(Math.max(1, Math.floor(bronzeBalance / BRONZE_PER_SILVER)))
                          )
                        }
                        className="min-h-[36px] px-2.5 rounded-lg bg-elevated border border-strong text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer"
                      >
                        Max
                      </button>
                      <button
                        type="button"
                        disabled={
                          convertingBronze ||
                          !user?.emailVerified ||
                          bronzeBalance < BRONZE_PER_SILVER
                        }
                        onClick={() => void handleConvertBronze()}
                        className="min-h-[36px] px-4 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-xs font-semibold cursor-pointer"
                      >
                        {convertingBronze ? 'Converting…' : 'Convert to Earned Silver'}
                      </button>
                    </div>
                  </div>

                  {/* Earned Silver -> Zeo Currency */}
                  <div className="rounded-xl bg-canvas border border-subtle p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-primary">
                          Convert Activity-Earned Silver → Zeo Currency
                        </p>
                        <p className="text-xs text-secondary mt-0.5">
                          <span className="font-mono text-[#F59E0B]">1,000 Activity-Earned Silver = 1 Zeo Currency</span>. Store Silver packages stay in the Store and cannot convert to Zeo Currency.
                        </p>
                      </div>
                      <span className="font-mono text-xs font-bold text-primary tabular-nums shrink-0 text-right">
                        {earnedSilverBalance.toLocaleString()} Earned Silver
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 flex-1 min-w-0 w-full sm:w-auto">
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, Math.floor(earnedSilverBalance / SILVER_PER_ZEO))}
                          value={silverConvertZeoAmt}
                          onChange={(e) => setSilverConvertZeoAmt(e.target.value)}
                          className="w-24 min-h-[36px] px-3 rounded-lg bg-surface border border-strong text-xs font-mono text-primary shrink-0"
                        />
                        <span className="text-xs text-secondary font-mono">
                          Zeo (uses{' '}
                          {((Math.max(0, Math.floor(Number(silverConvertZeoAmt) || 0))) * SILVER_PER_ZEO).toLocaleString()}{' '}
                          Earned Silver)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSilverConvertZeoAmt(
                            String(Math.max(1, Math.floor(earnedSilverBalance / SILVER_PER_ZEO)))
                          )
                        }
                        className="min-h-[36px] px-2.5 rounded-lg bg-elevated border border-strong text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer"
                      >
                        Max
                      </button>
                      <button
                        type="button"
                        disabled={
                          convertingSilver ||
                          !user?.emailVerified ||
                          earnedSilverBalance < SILVER_PER_ZEO
                        }
                        onClick={() => void handleConvertSilverToZeo()}
                        className="min-h-[36px] px-4 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-50 text-black text-xs font-bold cursor-pointer"
                      >
                        {convertingSilver ? 'Converting…' : 'Convert to Zeo'}
                      </button>
                    </div>
                  </div>

                  {silverTxs.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        Recent Coin Activity
                      </p>
                      {silverTxs.slice(0, 5).map((tx) => (
                        <div
                          key={tx.txId}
                          className="rounded-lg bg-canvas border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-primary font-medium truncate">{tx.note}</p>
                            <p className="text-[10px] text-muted">
                              {new Date(tx.createdAtMs).toLocaleString()}
                            </p>
                          </div>
                          <span
                            className={`font-mono font-bold tabular-nums shrink-0 ${
                              tx.amountSilver >= 0 ? 'text-[#95DDC2]' : 'text-[#FFD1D9]'
                            }`}
                          >
                            {tx.amountSilver >= 0 ? `+${tx.amountSilver}` : tx.amountSilver} Silver
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: ZEO CURRENCY CASHOUT (WILL UPDATE SOON) */}
              {walletTab === 'cashout' && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-canvas border border-subtle p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-primary">
                        Your Zeo Currency Balance
                      </p>
                      <p className="text-[11px] text-secondary mt-0.5">
                        1,000 Activity-Earned Silver = 1 Zeo Currency · Collect this currency to earn real cash — will update soon.
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-lg font-bold text-[#F59E0B] tabular-nums">
                        {zeoBalance.toLocaleString()} Zeo
                      </p>
                      <p className="font-mono text-[11px] text-secondary tabular-nums">
                        {earnedSilverBalance.toLocaleString()} Earned Silver ready
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#1B1810] border border-[#F59E0B]/40 p-4 space-y-2.5">
                    <p className="text-xs font-bold text-[#F59E0B] flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 shrink-0" />
                      Real Cash Payouts — Will Update Soon
                    </p>
                    <p className="text-xs text-secondary leading-relaxed">
                      1,000 Earned Silver = 1 Zeo Currency. Collect Zeo Currency now from active Bronze conversions so you&apos;re ready as soon as real-cash payouts launch!
                    </p>
                  </div>

                  {goldWithdrawals.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        Your Cashout Requests
                      </p>
                      {goldWithdrawals.slice(0, 6).map((w) => (
                        <div
                          key={w.withdrawalId}
                          className="rounded-lg bg-canvas border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-primary">
                              {w.goldAmount.toLocaleString()} Gold → ₱{w.amountPhp.toLocaleString()} ({w.method})
                            </p>
                            <p className="text-[10px] text-muted font-mono truncate">
                              {w.accountName} · {w.accountNumber}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                              w.status === 'paid'
                                ? 'bg-[#122620] text-[#95DDC2]'
                                : w.status === 'rejected'
                                  ? 'bg-[#28151F] text-[#FFD1D9]'
                                  : 'bg-elevated text-accent'
                            }`}
                          >
                            {w.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
