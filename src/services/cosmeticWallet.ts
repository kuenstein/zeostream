import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CosmeticCategory,
  CosmeticWallet,
  GoldWithdrawalRequest,
  PayoutMethod,
  ProfileCosmeticItem,
  ProfileCosmetics,
  RebrandPaymentMethod,
  SilverPackage,
  SilverPackageOrder,
  SilverTransaction,
  StaffDirectoryEntry,
} from '../types/anime';
import { makeId } from './firestoreData';
import {
  EMPTY_PROFILE_COSMETICS,
  getCosmeticById,
  getEffectiveLoyaltyMinutes,
  meetsLoyaltyRequirement,
  normalizeProfileCosmetics,
} from './profileCosmetics';

const CHECKIN_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const ACTIVITY_PING_COOLDOWN_MS = 50 * 1000;

export const BRONZE_VALUE_BENCHMARK_COUNT = 1000;
export const BRONZE_VALUE_BENCHMARK_PHP = 10;
export const BRONZE_PER_SILVER = 100;
export const SILVER_PER_ZEO = 1000;
export const SILVER_PER_GOLD = SILVER_PER_ZEO;
export const PHP_PER_GOLD = 5;
export const PERSONAL_BRAND_UNLOCK_ID = 'personal-brand';
export const PERSONAL_BRAND_ZEO_PRICE = 10;
// Internal earning cadence (never expose this ratio in user-facing UI)
const ACTIVITY_MINUTES_PER_BRONZE = 5;

export const SILVER_MAINTENANCE_NOTE =
  'Store Silver packages unlock Store profile cosmetics and themes at budget prices while supporting server maintenance (Store Silver cannot convert to Zeo Currency).';

export const SILVER_PACKAGES: SilverPackage[] = [
  {
    id: 'pkg-10',
    name: 'Starter Pack',
    silverAmount: 300,
    amountPhp: 10,
    description: 'Store Silver for profile name colors, badges & starter Store cosmetics.',
  },
  {
    id: 'pkg-25',
    name: 'Supporter Pack',
    silverAmount: 800,
    amountPhp: 25,
    description: 'Unlock Rare & Epic profile frames, badges, titles, or themes in the Store.',
  },
  {
    id: 'pkg-49',
    name: 'Popular Pack',
    silverAmount: 1800,
    amountPhp: 49,
    badgeText: 'Most Popular',
    description: 'Enough Store Silver for multiple Legendary effects, frames, and themes.',
  },
  {
    id: 'pkg-99',
    name: 'Patron Pack',
    silverAmount: 4000,
    amountPhp: 99,
    badgeText: 'Best Value',
    description: 'Build a complete multi-slot Legendary Store loadout and support the platform.',
  },
];

export function getSilverPackageById(packageId: string): SilverPackage | null {
  return SILVER_PACKAGES.find((p) => p.id === packageId) || null;
}

function toMillis(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return fallback;
}

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function normalizeCosmeticWallet(
  raw: Record<string, unknown> | null | undefined,
  ownerId: string
): CosmeticWallet {
  const src = raw || {};
  const unlockedRaw = Array.isArray(src.unlockedIds) ? src.unlockedIds : [];
  const unlockedIds = Array.from(
    new Set(unlockedRaw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
  ).slice(0, 300);

  const createdMs = toMillis(src.createdAt);
  const checkInMs = toMillis(src.lastCheckInAt, createdMs);
  const pingMs = toMillis(src.lastActivityPingAt, checkInMs);
  const silverBalance = Math.max(0, Math.floor(Number(src.silverBalance) || 0));
  const rawEarnedSilver = Math.max(0, Math.floor(Number(src.earnedSilverBalance) || 0));

  return {
    ownerId: String(src.ownerId || ownerId),
    bronzeBalance: Math.max(0, Math.floor(Number(src.bronzeBalance) || 0)),
    silverBalance,
    earnedSilverBalance: Math.min(silverBalance, rawEarnedSilver),
    goldBalance: Math.max(0, Math.floor(Number(src.goldBalance) || 0)),
    activeMinutes: Math.max(0, Math.floor(Number(src.activeMinutes) || 0)),
    lastActivityPingAtMs: pingMs,
    unlockedIds,
    basicPicks: normalizeProfileCosmetics(src.basicPicks as Partial<ProfileCosmetics> | undefined),
    lastClaimedId: String(src.lastClaimedId || '').slice(0, 48),
    activeDays: Math.max(1, Math.floor(Number(src.activeDays) || 1)),
    lastActiveDay: String(src.lastActiveDay || getUtcDateKey()).slice(0, 16),
    lastCheckInAtMs: checkInMs,
    createdAtMs: createdMs,
    updatedAtMs: toMillis(src.updatedAt, createdMs),
  };
}

class WalletActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WalletActionError';
  }
}

function readRawUnlockedIds(raw: Record<string, unknown>): string[] {
  if (!Array.isArray(raw.unlockedIds)) return [];
  return raw.unlockedIds.filter((v): v is string => typeof v === 'string');
}

function readRawInt(raw: Record<string, unknown>, key: string): number {
  const n = Math.floor(Number(raw[key]) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function getWalletSnapFresh(walletRef: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(walletRef);
  } catch {
    return await getDoc(walletRef);
  }
}

export async function ensureCosmeticWalletAndCheckIn(uid: string): Promise<CosmeticWallet | null> {
  if (!uid) return null;
  const walletRef = doc(db, 'cosmeticWallets', uid);
  const todayKey = getUtcDateKey();

  try {
    const snap = await getWalletSnapFresh(walletRef);
    if (!snap.exists()) {
      await setDoc(walletRef, {
        ownerId: uid,
        bronzeBalance: 0,
        silverBalance: 0,
        earnedSilverBalance: 0,
        goldBalance: 0,
        activeMinutes: 0,
        lastActivityPingAt: serverTimestamp(),
        unlockedIds: [],
        basicPicks: { ...EMPTY_PROFILE_COSMETICS },
        lastClaimedId: '',
        activeDays: 1,
        lastActiveDay: todayKey,
        lastCheckInAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return normalizeCosmeticWallet(
        {
          ownerId: uid,
          bronzeBalance: 0,
          silverBalance: 0,
          earnedSilverBalance: 0,
          goldBalance: 0,
          activeMinutes: 0,
          unlockedIds: [],
          basicPicks: { ...EMPTY_PROFILE_COSMETICS },
          lastClaimedId: '',
          activeDays: 1,
          lastActiveDay: todayKey,
        },
        uid
      );
    }

    const wallet = normalizeCosmeticWallet(snap.data() as Record<string, unknown>, uid);
    const elapsedMs = Date.now() - wallet.lastCheckInAtMs;
    if (wallet.lastActiveDay !== todayKey && elapsedMs >= CHECKIN_COOLDOWN_MS) {
      const nextDays = wallet.activeDays + 1;
      try {
        await updateDoc(walletRef, {
          activeDays: nextDays,
          lastActiveDay: todayKey,
          lastCheckInAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          ...wallet,
          activeDays: nextDays,
          lastActiveDay: todayKey,
          lastCheckInAtMs: Date.now(),
        };
      } catch (checkInErr) {
        console.warn('Daily check-in skipped:', checkInErr);
        return wallet;
      }
    }

    return wallet;
  } catch (err) {
    console.warn('Cosmetic wallet check-in note:', err);
    return null;
  }
}

export async function recordActiveMinuteHeartbeat(uid: string): Promise<void> {
  if (!uid) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

  const walletRef = doc(db, 'cosmeticWallets', uid);
  try {
    const snap = await getDoc(walletRef);
    if (!snap.exists()) {
      await ensureCosmeticWalletAndCheckIn(uid);
      return;
    }

    const wallet = normalizeCosmeticWallet(snap.data() as Record<string, unknown>, uid);
    const hasLegacyPing = Boolean((snap.data() as Record<string, unknown>).lastActivityPingAt);
    const lastPingMs = hasLegacyPing ? wallet.lastActivityPingAtMs : wallet.createdAtMs;
    if (Date.now() - lastPingMs < ACTIVITY_PING_COOLDOWN_MS) {
      return;
    }

    const nextMinutes = wallet.activeMinutes + 1;
    const earnedBronze = nextMinutes % ACTIVITY_MINUTES_PER_BRONZE === 0 ? 1 : 0;

    await updateDoc(walletRef, {
      activeMinutes: nextMinutes,
      bronzeBalance: wallet.bronzeBalance + earnedBronze,
      lastActivityPingAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Keep silent on transient cooldown or network slips
    console.debug('Activity heartbeat note:', err);
  }
}

export function subscribeCosmeticWallet(
  uid: string | null,
  callback: (wallet: CosmeticWallet | null) => void
): () => void {
  if (!uid) {
    callback(null);
    return () => {};
  }
  const ref = doc(db, 'cosmeticWallets', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      callback(normalizeCosmeticWallet(snap.data() as Record<string, unknown>, uid));
    },
    (err) => {
      console.warn('Could not subscribe to cosmeticWallet:', err);
      callback(null);
    }
  );
}

export async function convertBronzeToSilver(params: {
  uid: string;
  displayName: string;
  silverAmount: number;
}): Promise<{ nextBronze: number; nextSilver: number; nextEarnedSilver: number }> {
  const silverGain = Math.floor(params.silverAmount);
  if (!Number.isFinite(silverGain) || silverGain < 1 || silverGain > 1000) {
    throw new Error('Choose between 1 and 1,000 Silver to convert at once.');
  }
  const bronzeCost = silverGain * BRONZE_PER_SILVER;
  const cleanName = params.displayName.trim().slice(0, 60) || 'Member';
  const walletRef = doc(db, 'cosmeticWallets', params.uid);
  const txId = makeId('stx');

  let result: { nextBronze: number; nextSilver: number; nextEarnedSilver: number };
  try {
    result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Wallet not ready yet. Please try again.');
      }
      const raw = snap.data() as Record<string, unknown>;
      const rawBronze = readRawInt(raw, 'bronzeBalance');
      const rawSilver = readRawInt(raw, 'silverBalance');
      const rawEarnedSilver = readRawInt(raw, 'earnedSilverBalance');

      if (rawBronze < bronzeCost) {
        throw new WalletActionError(
          `Need ${bronzeCost.toLocaleString()} Bronze Coins to convert into ${silverGain.toLocaleString()} Silver.`
        );
      }

      const nextBronze = rawBronze - bronzeCost;
      const nextSilver = rawSilver + silverGain;
      const nextEarnedSilver = rawEarnedSilver + silverGain;

      tx.update(walletRef, {
        bronzeBalance: nextBronze,
        silverBalance: nextSilver,
        earnedSilverBalance: nextEarnedSilver,
        updatedAt: serverTimestamp(),
      });

      return { nextBronze, nextSilver, nextEarnedSilver };
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `cosmeticWallets/${params.uid}`);
  }

  try {
    await setDoc(doc(db, 'silverTransactions', txId), {
      txId,
      targetUserId: params.uid,
      targetDisplayName: cleanName,
      actorId: params.uid,
      actorDisplayName: cleanName,
      actorRole: 'user',
      type: 'bronze_convert',
      amountSilver: silverGain,
      cosmeticId: '',
      note: `Converted ${bronzeCost.toLocaleString()} Bronze → +${silverGain.toLocaleString()} Earned Silver`.slice(
        0,
        200
      ),
      createdAt: serverTimestamp(),
    });
  } catch (logErr) {
    console.warn('Could not log bronze conversion receipt:', logErr);
  }

  return result;
}

export async function convertSilverToGold(params: {
  uid: string;
  displayName: string;
  goldAmount: number;
}): Promise<{ nextSilver: number; nextEarnedSilver: number; nextGold: number }> {
  const zeoGain = Math.floor(params.goldAmount);
  if (!Number.isFinite(zeoGain) || zeoGain < 1 || zeoGain > 100) {
    throw new Error('Choose between 1 and 100 Zeo Currency to convert at once.');
  }
  const silverCost = zeoGain * SILVER_PER_ZEO;
  const cleanName = params.displayName.trim().slice(0, 60) || 'Member';
  const walletRef = doc(db, 'cosmeticWallets', params.uid);
  const txId = makeId('stx');

  let result: { nextSilver: number; nextEarnedSilver: number; nextGold: number };
  try {
    result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Wallet not ready yet. Please try again.');
      }
      const raw = snap.data() as Record<string, unknown>;
      const rawSilver = readRawInt(raw, 'silverBalance');
      const rawEarnedSilver = readRawInt(raw, 'earnedSilverBalance');
      const rawGold = readRawInt(raw, 'goldBalance');

      if (rawEarnedSilver < silverCost || rawSilver < silverCost) {
        throw new WalletActionError(
          `Need ${silverCost.toLocaleString()} Activity-Earned Silver to convert into ${zeoGain.toLocaleString()} Zeo Currency (Store Silver packages cannot convert to Zeo Currency).`
        );
      }

      const nextSilver = rawSilver - silverCost;
      const nextEarnedSilver = rawEarnedSilver - silverCost;
      const nextGold = rawGold + zeoGain;

      tx.update(walletRef, {
        silverBalance: nextSilver,
        earnedSilverBalance: nextEarnedSilver,
        goldBalance: nextGold,
        updatedAt: serverTimestamp(),
      });

      return { nextSilver, nextEarnedSilver, nextGold };
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `cosmeticWallets/${params.uid}`);
  }

  try {
    await setDoc(doc(db, 'silverTransactions', txId), {
      txId,
      targetUserId: params.uid,
      targetDisplayName: cleanName,
      actorId: params.uid,
      actorDisplayName: cleanName,
      actorRole: 'user',
      type: 'zeo_convert',
      amountSilver: -silverCost,
      cosmeticId: '',
      note: `Converted ${silverCost.toLocaleString()} Earned Silver → +${zeoGain.toLocaleString()} Zeo Currency`.slice(
        0,
        200
      ),
      createdAt: serverTimestamp(),
    });
  } catch (logErr) {
    console.warn('Could not log Zeo conversion receipt:', logErr);
  }

  return result;
}

export const convertSilverToZeo = convertSilverToGold;

export async function submitSilverPackageOrder(params: {
  uid: string;
  userEmail: string;
  payerName: string;
  packageId: string;
  method: RebrandPaymentMethod;
  referenceNumber: string;
}): Promise<string> {
  const pkg = getSilverPackageById(params.packageId);
  if (!pkg) {
    throw new Error('Invalid Silver package selected.');
  }
  const cleanPayer = params.payerName.trim().slice(0, 60);
  const cleanRef = params.referenceNumber.trim().slice(0, 64);
  if (!cleanPayer) throw new Error('Enter your payer / sender name.');
  if (cleanRef.length < 6) {
    throw new Error('Enter a valid QR Ph payment reference number (at least 6 characters).');
  }

  const orderId = makeId('spkg');
  const path = `silverPackageOrders/${orderId}`;
  try {
    await setDoc(doc(db, 'silverPackageOrders', orderId), {
      orderId,
      userId: params.uid,
      userEmail: params.userEmail.trim().slice(0, 320),
      payerName: cleanPayer,
      packageId: pkg.id,
      packageName: pkg.name.slice(0, 60),
      silverAmount: pkg.silverAmount,
      amountPhp: pkg.amountPhp,
      method: params.method,
      referenceNumber: cleanRef,
      status: 'submitted',
      reviewNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function approveSilverPackageOrder(params: {
  order: SilverPackageOrder;
  actorId: string;
  actorDisplayName: string;
}): Promise<number> {
  const { order, actorId, actorDisplayName } = params;
  if (order.status === 'verified') {
    throw new Error('This Silver package order is already verified.');
  }

  const walletRef = doc(db, 'cosmeticWallets', order.userId);
  const existingSnap = await getDoc(walletRef);
  const todayKey = getUtcDateKey();
  const txId = makeId('stx');
  const cleanTargetName = order.payerName.trim().slice(0, 60) || 'Member';
  const cleanActorName = actorDisplayName.trim().slice(0, 60) || 'App Owner';

  const batch = writeBatch(db);
  let nextBalance = order.silverAmount;

  if (!existingSnap.exists()) {
    batch.set(walletRef, {
      ownerId: order.userId,
      bronzeBalance: 0,
      silverBalance: order.silverAmount,
      earnedSilverBalance: 0,
      goldBalance: 0,
      activeMinutes: 0,
      lastActivityPingAt: serverTimestamp(),
      unlockedIds: [],
      basicPicks: { ...EMPTY_PROFILE_COSMETICS },
      lastClaimedId: '',
      activeDays: 1,
      lastActiveDay: todayKey,
      lastCheckInAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const existing = normalizeCosmeticWallet(
      existingSnap.data() as Record<string, unknown>,
      order.userId
    );
    nextBalance = existing.silverBalance + order.silverAmount;
    batch.update(walletRef, {
      silverBalance: nextBalance,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'silverPackageOrders', order.orderId), {
    status: 'verified',
    reviewNote: `Verified by ${cleanActorName}`.slice(0, 500),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'silverTransactions', txId), {
    txId,
    targetUserId: order.userId,
    targetDisplayName: cleanTargetName,
    actorId,
    actorDisplayName: cleanActorName,
    actorRole: 'owner',
    type: 'package',
    amountSilver: order.silverAmount,
    cosmeticId: '',
    note: `${order.packageName} (₱${order.amountPhp} · Ref ${order.referenceNumber})`.slice(0, 200),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return nextBalance;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `silverPackageOrders/${order.orderId}`);
  }
}

export async function rejectSilverPackageOrder(
  order: SilverPackageOrder,
  reason = 'Payment receipt could not be verified'
): Promise<void> {
  if (order.status === 'verified') {
    throw new Error('Verified package orders cannot be rejected.');
  }
  const path = `silverPackageOrders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'silverPackageOrders', order.orderId), {
      status: 'rejected',
      reviewNote: reason.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitGoldWithdrawal(_params: {
  uid: string;
  userEmail: string;
  displayName: string;
  goldAmount: number;
  method: PayoutMethod;
  accountName: string;
  accountNumber: string;
  isPremium?: boolean;
}): Promise<{ withdrawalId: string; nextGold: number; amountPhp: number }> {
  throw new Error(
    'Zeo Currency cashouts will update soon. Keep collecting Zeo Currency!'
  );
}

export async function resolveGoldWithdrawal(params: {
  request: GoldWithdrawalRequest;
  decision: 'paid' | 'rejected';
  note?: string;
}): Promise<void> {
  const { request: req, decision, note } = params;
  if (req.status !== 'pending') {
    throw new Error('This withdrawal request has already been finalized.');
  }

  const batch = writeBatch(db);
  const wRef = doc(db, 'goldWithdrawals', req.withdrawalId);

  if (decision === 'paid') {
    batch.update(wRef, {
      status: 'paid',
      reviewNote: (note || 'Cash payout sent by App Owner').trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } else {
    const walletRef = doc(db, 'cosmeticWallets', req.userId);
    const walletSnap = await getDoc(walletRef);
    const existing = walletSnap.exists()
      ? normalizeCosmeticWallet(walletSnap.data() as Record<string, unknown>, req.userId)
      : null;

    batch.update(wRef, {
      status: 'rejected',
      reviewNote: (note || 'Rejected & Gold Coins refunded by App Owner').trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });

    if (existing) {
      batch.update(walletRef, {
        goldBalance: existing.goldBalance + req.goldAmount,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `goldWithdrawals/${req.withdrawalId}`);
  }
}

export function subscribeSilverPackageOrders(
  uidOrNull: string | null,
  isOwner: boolean,
  callback: (orders: SilverPackageOrder[]) => void
): () => void {
  if (!uidOrNull) {
    callback([]);
    return () => {};
  }
  const ref = isOwner
    ? collection(db, 'silverPackageOrders')
    : query(collection(db, 'silverPackageOrders'), where('userId', '==', uidOrNull));

  return onSnapshot(
    ref,
    (snap) => {
      const list: SilverPackageOrder[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            orderId: String(data.orderId || d.id),
            userId: String(data.userId || ''),
            userEmail: String(data.userEmail || ''),
            payerName: String(data.payerName || 'Member'),
            packageId: String(data.packageId || ''),
            packageName: String(data.packageName || 'Silver Package'),
            silverAmount: Number(data.silverAmount || 0),
            amountPhp: Number(data.amountPhp || 0),
            method: (data.method || 'GCash') as RebrandPaymentMethod,
            referenceNumber: String(data.referenceNumber || ''),
            status: (data.status === 'verified' || data.status === 'rejected'
              ? data.status
              : 'submitted') as SilverPackageOrder['status'],
            reviewNote: String(data.reviewNote || ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Could not subscribe to silverPackageOrders:', err);
      callback([]);
    }
  );
}

export function subscribeGoldWithdrawals(
  uidOrNull: string | null,
  isOwner: boolean,
  callback: (items: GoldWithdrawalRequest[]) => void
): () => void {
  if (!uidOrNull) {
    callback([]);
    return () => {};
  }
  const ref = isOwner
    ? collection(db, 'goldWithdrawals')
    : query(collection(db, 'goldWithdrawals'), where('userId', '==', uidOrNull));

  return onSnapshot(
    ref,
    (snap) => {
      const list: GoldWithdrawalRequest[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            withdrawalId: String(data.withdrawalId || d.id),
            userId: String(data.userId || ''),
            userEmail: String(data.userEmail || ''),
            displayName: String(data.displayName || 'Member'),
            goldAmount: Number(data.goldAmount || 0),
            amountPhp: Number(data.amountPhp || 0),
            method: (data.method === 'Maya' || data.method === 'Bank Transfer'
              ? data.method
              : 'GCash') as PayoutMethod,
            accountName: String(data.accountName || ''),
            accountNumber: String(data.accountNumber || ''),
            status: (data.status === 'paid' || data.status === 'rejected'
              ? data.status
              : 'pending') as GoldWithdrawalRequest['status'],
            reviewNote: String(data.reviewNote || ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Could not subscribe to goldWithdrawals:', err);
      callback([]);
    }
  );
}

export async function claimBasicSubscriberCosmetic(
  uid: string,
  category: CosmeticCategory,
  itemId: string
): Promise<void> {
  const item = getCosmeticById(itemId);
  if (!item || item.category !== category || item.unlockType !== 'basic') {
    throw new Error('This customization is not eligible for the Premium pick.');
  }
  if (category === 'badge' && item.id !== 'premium') {
    throw new Error('Premium members receive the exclusive Premium badge in the badge slot.');
  }

  const walletRef = doc(db, 'cosmeticWallets', uid);
  const path = `cosmeticWallets/${uid}`;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Could not initialize your Store wallet. Please try again.');
      }
      const raw = snap.data() as Record<string, unknown>;
      const rawUnlocked = readRawUnlockedIds(raw);
      const basicPicks = normalizeProfileCosmetics(raw.basicPicks as Partial<ProfileCosmetics> | undefined);

      if (basicPicks[category] && basicPicks[category] !== itemId) {
        const picked = getCosmeticById(basicPicks[category]);
        throw new WalletActionError(
          `Your 1 Premium ${category} pick is already used (${picked?.name || basicPicks[category]}). Unlock more via Loyalty or the Silver Shop.`
        );
      }

      if (rawUnlocked.includes(itemId)) {
        return;
      }
      if (rawUnlocked.length >= 300) {
        throw new WalletActionError('Unlock limit reached on this account.');
      }

      const nextUnlocked = [...rawUnlocked, itemId];
      const nextBasicPicks: ProfileCosmetics = {
        ...basicPicks,
        [category]: itemId,
      };

      tx.update(walletRef, {
        unlockedIds: nextUnlocked,
        basicPicks: nextBasicPicks,
        lastClaimedId: itemId,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimTenureCosmetic(uid: string, item: ProfileCosmeticItem): Promise<void> {
  if (item.unlockType !== 'tenure' || (!item.requiredActiveDays && !item.requiredWatchMinutes)) {
    throw new Error('This item is not a Loyalty milestone reward.');
  }

  const walletRef = doc(db, 'cosmeticWallets', uid);
  const path = `cosmeticWallets/${uid}`;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Could not load your Loyalty wallet.');
      }
      const raw = snap.data() as Record<string, unknown>;
      const rawUnlocked = readRawUnlockedIds(raw);
      const activeMinutes = readRawInt(raw, 'activeMinutes');
      const activeDays = Math.max(1, readRawInt(raw, 'activeDays'));

      if (!meetsLoyaltyRequirement(item, activeMinutes, activeDays)) {
        const effectiveHours = (getEffectiveLoyaltyMinutes(activeMinutes, activeDays) / 60).toFixed(1);
        const reqHours = item.requiredWatchMinutes ? Math.round(item.requiredWatchMinutes / 60) : null;
        throw new WalletActionError(
          reqHours && item.requiredActiveDays
            ? `Requires ${reqHours}h Loyalty Score (Watch Hours + Active Days bonus) or ${item.requiredActiveDays} active days (currently ${effectiveHours}h / ${activeDays}d).`
            : `Requires ${item.requiredActiveDays} active days (currently ${activeDays}d).`
        );
      }

      if (rawUnlocked.includes(item.id)) return;
      if (rawUnlocked.length >= 300) {
        throw new WalletActionError('Unlock limit reached on this account.');
      }

      tx.update(walletRef, {
        unlockedIds: [...rawUnlocked, item.id],
        lastClaimedId: item.id,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export const claimLoyaltyCosmetic = claimTenureCosmetic;

export async function purchaseSilverCosmetic(params: {
  uid: string;
  displayName: string;
  item: ProfileCosmeticItem;
}): Promise<void> {
  const { uid, displayName, item } = params;
  if (item.unlockType !== 'silver' || !item.silverPrice || item.silverPrice <= 0) {
    throw new Error('This Store item cannot be purchased with Silver.');
  }

  const price = Math.floor(item.silverPrice);
  const txId = makeId('stx');
  const cleanName = displayName.trim().slice(0, 60) || 'Member';
  const walletRef = doc(db, 'cosmeticWallets', uid);
  const txRef = doc(db, 'silverTransactions', txId);

  let purchaseDiag: Record<string, unknown> | null = null;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Could not load your Silver wallet. Please refresh and try again.');
      }

      const raw = snap.data() as Record<string, unknown>;
      const rawUnlocked = readRawUnlockedIds(raw);
      if (rawUnlocked.includes(item.id)) {
        throw new WalletActionError(`${item.name} is already unlocked on your account.`);
      }
      if (rawUnlocked.length >= 300) {
        throw new WalletActionError('Cosmetic unlock limit reached on this account.');
      }

      const rawSilver = readRawInt(raw, 'silverBalance');
      const rawEarnedSilver = Math.min(rawSilver, readRawInt(raw, 'earnedSilverBalance'));

      if (rawSilver < price) {
        const deficit = price - rawSilver;
        throw new WalletActionError(
          `Need ${deficit.toLocaleString()} more Silver to buy ${item.name}. Buy a Store Silver package, convert Bronze Coins, or chat with staff.`
        );
      }

      const nextSilver = rawSilver - price;
      const nextEarnedSilver = Math.min(rawEarnedSilver, nextSilver);
      const nextUnlocked = [...rawUnlocked, item.id];

      purchaseDiag = {
        itemId: item.id,
        price,
        rawSilver,
        nextSilver,
        rawEarnedSilver,
        nextEarnedSilver,
        unlockedLen: rawUnlocked.length,
        keys: Object.keys(raw).sort(),
        basicPicksKeys:
          raw.basicPicks && typeof raw.basicPicks === 'object'
            ? Object.keys(raw.basicPicks as Record<string, unknown>).sort()
            : typeof raw.basicPicks,
        fieldTypes: Object.fromEntries(
          Object.entries(raw).map(([k, v]) => [
            k,
            v === null
              ? 'null'
              : v instanceof Timestamp
                ? 'timestamp'
                : Array.isArray(v)
                  ? `array(${v.length})`
                  : typeof v,
          ])
        ),
      };

      tx.update(walletRef, {
        silverBalance: nextSilver,
        earnedSilverBalance: nextEarnedSilver,
        unlockedIds: nextUnlocked,
        lastClaimedId: item.id,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    if (purchaseDiag) {
      console.error('Silver purchase wallet schema diagnostic:', JSON.stringify(purchaseDiag));
    }
    handleFirestoreError(error, OperationType.UPDATE, `cosmeticWallets/${uid}`);
  }

  try {
    await setDoc(txRef, {
      txId,
      targetUserId: uid,
      targetDisplayName: cleanName,
      actorId: uid,
      actorDisplayName: cleanName,
      actorRole: 'user',
      type: 'purchase',
      amountSilver: -price,
      cosmeticId: item.id,
      note: `Purchased ${item.name}`.slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (logErr) {
    console.warn('Could not log purchase receipt:', logErr);
  }
}

export async function purchasePersonalBrandingWithZeo(uid: string): Promise<{ nextGold: number }> {
  if (!uid) throw new Error('Sign in required.');

  const walletRef = doc(db, 'cosmeticWallets', uid);
  const path = `cosmeticWallets/${uid}`;

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new WalletActionError('Could not load your Zeo wallet.');
      }

      const raw = snap.data() as Record<string, unknown>;
      const rawUnlocked = readRawUnlockedIds(raw);
      if (rawUnlocked.includes(PERSONAL_BRAND_UNLOCK_ID)) {
        throw new WalletActionError('Personal Branding is already unlocked on your account.');
      }
      if (rawUnlocked.length >= 300) {
        throw new WalletActionError('Unlock limit reached on this account.');
      }

      const rawGold = readRawInt(raw, 'goldBalance');
      if (rawGold < PERSONAL_BRAND_ZEO_PRICE) {
        const deficit = PERSONAL_BRAND_ZEO_PRICE - rawGold;
        throw new WalletActionError(
          `Need ${deficit.toLocaleString()} more Zeo Coin${deficit === 1 ? '' : 's'} to unlock Personal Branding. Convert Activity-Earned Silver in Coin Hub!`
        );
      }

      const nextGold = rawGold - PERSONAL_BRAND_ZEO_PRICE;
      tx.update(walletRef, {
        goldBalance: nextGold,
        unlockedIds: [...rawUnlocked, PERSONAL_BRAND_UNLOCK_ID],
        lastClaimedId: PERSONAL_BRAND_UNLOCK_ID,
        updatedAt: serverTimestamp(),
      });
      return { nextGold };
    });
  } catch (error) {
    if (error instanceof WalletActionError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function creditUserSilver(params: {
  targetUserId: string;
  targetDisplayName: string;
  actorId: string;
  actorDisplayName: string;
  actorRole: 'owner' | 'moderator';
  amountSilver: number;
  note?: string;
}): Promise<number> {
  const amount = Math.floor(params.amountSilver);
  if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
    throw new Error('Silver top-up amount must be between 1 and 100,000.');
  }
  const targetUid = params.targetUserId.trim();
  if (!targetUid) throw new Error('Target user ID is required.');

  const walletRef = doc(db, 'cosmeticWallets', targetUid);
  const existingSnap = await getDoc(walletRef);
  const todayKey = getUtcDateKey();
  const txId = makeId('stx');
  const cleanTargetName = params.targetDisplayName.trim().slice(0, 60) || 'Member';
  const cleanActorName = params.actorDisplayName.trim().slice(0, 60) || 'Staff';
  const cleanNote = (params.note || 'Silver top-up credited via chat').trim().slice(0, 200);

  const batch = writeBatch(db);
  let nextBalance = amount;

  if (!existingSnap.exists()) {
      batch.set(walletRef, {
        ownerId: targetUid,
        bronzeBalance: 0,
        silverBalance: amount,
        earnedSilverBalance: 0,
        goldBalance: 0,
        activeMinutes: 0,
        lastActivityPingAt: serverTimestamp(),
        unlockedIds: [],
        basicPicks: { ...EMPTY_PROFILE_COSMETICS },
        lastClaimedId: '',
        activeDays: 1,
        lastActiveDay: todayKey,
        lastCheckInAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = normalizeCosmeticWallet(existingSnap.data() as Record<string, unknown>, targetUid);
      nextBalance = existing.silverBalance + amount;
      batch.update(walletRef, {
        silverBalance: nextBalance,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'silverTransactions', txId), {
      txId,
      targetUserId: targetUid,
      targetDisplayName: cleanTargetName,
      actorId: params.actorId,
      actorDisplayName: cleanActorName,
      actorRole: params.actorRole,
      type: 'topup',
      amountSilver: amount,
      cosmeticId: '',
      note: cleanNote,
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      return nextBalance;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `cosmeticWallets/${targetUid}`);
    }
  }

export async function adjustUserSilver(params: {
  targetUserId: string;
  targetDisplayName: string;
  actorId: string;
  actorDisplayName: string;
  deltaSilver: number;
  note?: string;
}): Promise<{ nextBalance: number; delta: number }> {
  const delta = Math.trunc(params.deltaSilver);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('Enter a non-zero Silver amount.');
  }
  if (Math.abs(delta) > 100000) {
    throw new Error('Silver adjustment amount must be between 1 and 100,000.');
  }

  if (delta > 0) {
    const nextBalance = await creditUserSilver({
      targetUserId: params.targetUserId,
      targetDisplayName: params.targetDisplayName,
      actorId: params.actorId,
      actorDisplayName: params.actorDisplayName,
      actorRole: 'owner',
      amountSilver: delta,
      note: (params.note || '').trim() || 'Silver added by App Owner',
    });
    return { nextBalance, delta };
  }

  const deduct = -delta;
  const targetUid = params.targetUserId.trim();
  if (!targetUid) throw new Error('Target user ID is required.');

  const walletRef = doc(db, 'cosmeticWallets', targetUid);
  const existingSnap = await getDoc(walletRef);
  if (!existingSnap.exists()) {
    throw new Error('This user does not have a Silver wallet balance to deduct from yet.');
  }

  const existing = normalizeCosmeticWallet(
    existingSnap.data() as Record<string, unknown>,
    targetUid
  );
  if (existing.silverBalance < deduct) {
    throw new Error(
      `Cannot deduct ${deduct.toLocaleString()} Silver — user only has ${existing.silverBalance.toLocaleString()} Silver.`
    );
  }

  const nextBalance = existing.silverBalance - deduct;
  const nextEarnedSilver = Math.min(existing.earnedSilverBalance, nextBalance);
  const txId = makeId('stx');
  const cleanTargetName = params.targetDisplayName.trim().slice(0, 60) || 'Member';
  const cleanActorName = params.actorDisplayName.trim().slice(0, 60) || 'App Owner';
  const cleanNote = ((params.note || '').trim() || 'Silver deducted by App Owner').slice(0, 200);

  const batch = writeBatch(db);
  batch.update(walletRef, {
    silverBalance: nextBalance,
    earnedSilverBalance: nextEarnedSilver,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'silverTransactions', txId), {
    txId,
    targetUserId: targetUid,
    targetDisplayName: cleanTargetName,
    actorId: params.actorId,
    actorDisplayName: cleanActorName,
    actorRole: 'owner',
    type: 'adjustment',
    amountSilver: -deduct,
    cosmeticId: '',
    note: cleanNote,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { nextBalance, delta: -deduct };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cosmeticWallets/${targetUid}`);
  }
}

export async function deleteAllSilverInCirculation(params: {
  actorId: string;
  actorDisplayName: string;
  displayNameByUid?: Map<string, string>;
  note?: string;
}): Promise<{ walletsUpdated: number; totalSilverCleared: number }> {
  const actorId = params.actorId.trim();
  if (!actorId) throw new Error('App Owner sign-in required.');

  const cleanActorName = (params.actorDisplayName || 'App Owner').trim().slice(0, 60) || 'App Owner';
  const cleanNote = (
    (params.note || '').trim() || 'Global Silver wipe by App Owner'
  ).slice(0, 200);

  let walletsSnap;
  try {
    walletsSnap = await getDocs(collection(db, 'cosmeticWallets'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'cosmeticWallets');
  }

  const targets: Array<{
    uid: string;
    ref: ReturnType<typeof doc>;
    clearedSilver: number;
    targetDisplayName: string;
  }> = [];

  let totalSilverCleared = 0;

  walletsSnap.docs.forEach((d) => {
    const raw = d.data() as Record<string, unknown>;
    const silver = Math.max(0, Math.floor(Number(raw.silverBalance) || 0));
    const earned = Math.max(0, Math.floor(Number(raw.earnedSilverBalance) || 0));
    if (silver > 0 || earned > 0) {
      totalSilverCleared += silver;
      const mappedName = params.displayNameByUid?.get(d.id)?.trim().slice(0, 60);
      targets.push({
        uid: d.id,
        ref: d.ref,
        clearedSilver: silver,
        targetDisplayName: mappedName || 'Member',
      });
    }
  });

  if (targets.length === 0) {
    return { walletsUpdated: 0, totalSilverCleared: 0 };
  }

  // Each wallet update may pair with a ledger entry (2 writes/wallet). Keep batches <= 180 wallets (< 500 writes).
  const CHUNK_SIZE = 180;
  try {
    for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
      const chunk = targets.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((entry) => {
        batch.update(entry.ref, {
          silverBalance: 0,
          earnedSilverBalance: 0,
          updatedAt: serverTimestamp(),
        });
        if (entry.clearedSilver > 0) {
          const txId = makeId('stx');
          batch.set(doc(db, 'silverTransactions', txId), {
            txId,
            targetUserId: entry.uid,
            targetDisplayName: entry.targetDisplayName,
            actorId,
            actorDisplayName: cleanActorName,
            actorRole: 'owner',
            type: 'adjustment',
            amountSilver: -entry.clearedSilver,
            cosmeticId: '',
            note: cleanNote,
            createdAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    }
    return { walletsUpdated: targets.length, totalSilverCleared };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'cosmeticWallets');
  }
}

  export async function grantUserActiveDays(params: {
    targetUserId: string;
    targetDisplayName: string;
    activeDays: number;
    actorId: string;
    actorDisplayName: string;
  }): Promise<void> {
    const days = Math.floor(params.activeDays);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      throw new Error('Active days must be between 1 and 3,650.');
    }
    const targetUid = params.targetUserId.trim();
    const walletRef = doc(db, 'cosmeticWallets', targetUid);
    const snap = await getDoc(walletRef);
    const todayKey = getUtcDateKey();

    try {
      if (!snap.exists()) {
        await setDoc(walletRef, {
          ownerId: targetUid,
          bronzeBalance: 0,
          silverBalance: 0,
          earnedSilverBalance: 0,
          goldBalance: 0,
          activeMinutes: 0,
          lastActivityPingAt: serverTimestamp(),
          unlockedIds: [],
          basicPicks: { ...EMPTY_PROFILE_COSMETICS },
          lastClaimedId: '',
          activeDays: days,
          lastActiveDay: todayKey,
          lastCheckInAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(walletRef, {
          activeDays: days,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `cosmeticWallets/${targetUid}`);
    }
  }

  export function subscribeSilverTransactions(
    uidOrNull: string | null,
    isStaff: boolean,
    callback: (txs: SilverTransaction[]) => void
  ): () => void {
    if (!uidOrNull) {
      callback([]);
      return () => {};
    }

    const ref = isStaff
      ? collection(db, 'silverTransactions')
      : query(collection(db, 'silverTransactions'), where('targetUserId', '==', uidOrNull));

    return onSnapshot(
      ref,
      (snap) => {
        const list: SilverTransaction[] = snap.docs
          .map((d) => {
            const data = d.data();
            const rawType = String(data.type || 'purchase');
            const type: SilverTransaction['type'] =
              rawType === 'topup' ||
              rawType === 'adjustment' ||
              rawType === 'package' ||
              rawType === 'bronze_convert' ||
              rawType === 'gold_convert' ||
              rawType === 'zeo_convert'
                ? rawType
                : 'purchase';
          return {
            txId: String(data.txId || d.id),
            targetUserId: String(data.targetUserId || ''),
            targetDisplayName: String(data.targetDisplayName || 'Member'),
            actorId: String(data.actorId || ''),
            actorDisplayName: String(data.actorDisplayName || 'Staff'),
            actorRole: (data.actorRole === 'owner' || data.actorRole === 'moderator'
              ? data.actorRole
              : 'user') as SilverTransaction['actorRole'],
            type,
            amountSilver: Number(data.amountSilver || 0),
            cosmeticId: String(data.cosmeticId || ''),
            note: String(data.note || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 80);
      callback(list);
    },
    (err) => {
      console.warn('Could not subscribe to silverTransactions:', err);
      callback([]);
    }
  );
}

export async function syncStaffDirectoryEntry(params: {
  uid: string;
  displayName: string;
  avatarUrl: string;
  role: 'owner' | 'moderator';
  active: boolean;
}): Promise<void> {
  if (!params.uid) return;
  const ref = doc(db, 'staffDirectory', params.uid);
  try {
    if (!params.active) {
      await deleteDoc(ref);
      return;
    }
    await setDoc(ref, {
      uid: params.uid,
      displayName: params.displayName.trim().slice(0, 60) || (params.role === 'owner' ? 'App Owner' : 'Moderator'),
      avatarUrl: params.avatarUrl.slice(0, 100000),
      role: params.role,
      acceptsSilverTopup: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Staff directory sync note:', err);
  }
}

export function subscribeStaffDirectory(
  callback: (entries: StaffDirectoryEntry[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'staffDirectory'),
    (snap) => {
      const list: StaffDirectoryEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            displayName: String(data.displayName || 'Staff'),
            avatarUrl: String(data.avatarUrl || ''),
            role: data.role === 'owner' ? 'owner' : 'moderator',
            acceptsSilverTopup: data.acceptsSilverTopup !== false,
            updatedAtMs: toMillis(data.updatedAt),
          } as StaffDirectoryEntry;
        })
        .sort((a, b) => {
          if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
          return a.displayName.localeCompare(b.displayName);
        });
      callback(list);
    },
    (err) => {
      console.warn('Could not subscribe to staffDirectory:', err);
      callback([]);
    }
  );
}

export interface DeletedUserEntry {
  uid: string;
  email: string;
  displayName: string;
  deletedBy: string;
  reason: string;
  deletedAtMs: number;
}

const ROOT_OWNER_EMAIL = 'kuenstein@gmail.com';

async function deleteDocRefsInBatches(
  refs: Array<ReturnType<typeof doc>>
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const chunk = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

export async function deleteUserAccountByOwner(params: {
  targetUid: string;
  targetEmail: string;
  targetDisplayName: string;
  ownerUid: string;
  reason?: string;
}): Promise<void> {
  const targetUid = params.targetUid.trim();
  const cleanEmail = params.targetEmail.trim().toLowerCase();
  if (!targetUid) throw new Error('Target user ID is required.');
  if (targetUid === params.ownerUid || cleanEmail === ROOT_OWNER_EMAIL) {
    throw new Error('The permanent App Owner account cannot be deleted.');
  }

  try {
    // 1. Gather user subcollections (savedTitles, watchHistory)
    const subRefs: Array<ReturnType<typeof doc>> = [];
    const [savedSnap, historySnap] = await Promise.all([
      getDocs(collection(db, 'users', targetUid, 'savedTitles')),
      getDocs(collection(db, 'users', targetUid, 'watchHistory')),
    ]);
    savedSnap.docs.forEach((d) => subRefs.push(d.ref));
    historySnap.docs.forEach((d) => subRefs.push(d.ref));

    // Also include singletons if present
    const [rebrandPassSnap, rebrandSettingsSnap] = await Promise.all([
      getDoc(doc(db, 'users', targetUid, 'rebrandPass', 'active')),
      getDoc(doc(db, 'users', targetUid, 'rebrandSettings', 'branding')),
    ]);
    if (rebrandPassSnap.exists()) subRefs.push(rebrandPassSnap.ref);
    if (rebrandSettingsSnap.exists()) subRefs.push(rebrandSettingsSnap.ref);

    // 2. Gather user playlists and their items
    const playlistsSnap = await getDocs(
      query(collection(db, 'playlists'), where('ownerId', '==', targetUid))
    );
    const playlistRefs: Array<ReturnType<typeof doc>> = [];
    for (const plDoc of playlistsSnap.docs) {
      const itemsSnap = await getDocs(collection(db, 'playlists', plDoc.id, 'items'));
      itemsSnap.docs.forEach((itemDoc) => subRefs.push(itemDoc.ref));
      playlistRefs.push(plDoc.ref);
    }

    if (subRefs.length > 0) {
      await deleteDocRefsInBatches(subRefs);
    }
    if (playlistRefs.length > 0) {
      await deleteDocRefsInBatches(playlistRefs);
    }

    // 3. Check if user currently holds the active Global Brand lease & if tombstone already exists
    const [globalSnap, tombstoneSnap] = await Promise.all([
      getDoc(doc(db, 'globalBrandOwnership', 'current')),
      getDoc(doc(db, 'deletedUsers', targetUid)),
    ]);

    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', targetUid));
    batch.delete(doc(db, 'publicProfiles', targetUid));
    batch.delete(doc(db, 'cosmeticWallets', targetUid));
    batch.delete(doc(db, 'admins', targetUid));
    batch.delete(doc(db, 'staffDirectory', targetUid));

    if (globalSnap.exists()) {
      const gData = globalSnap.data();
      if (gData.ownerId === targetUid && gData.status === 'active') {
        batch.update(globalSnap.ref, {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (!tombstoneSnap.exists()) {
      batch.set(doc(db, 'deletedUsers', targetUid), {
        uid: targetUid,
        email: params.targetEmail.trim().slice(0, 320),
        displayName: (params.targetDisplayName.trim() || 'Deleted User').slice(0, 60),
        deletedBy: params.ownerUid,
        reason: (params.reason || '').trim().slice(0, 300),
        deletedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${targetUid}`);
  }
}

export async function restoreDeletedUserByOwner(targetUid: string): Promise<void> {
  const cleanUid = targetUid.trim();
  if (!cleanUid) throw new Error('User ID is required.');
  const path = `deletedUsers/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'deletedUsers', cleanUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeDeletedUsers(
  isSuperAdmin: boolean,
  callback: (entries: DeletedUserEntry[]) => void
): () => void {
  if (!isSuperAdmin) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'deletedUsers'),
    (snap) => {
      const list: DeletedUserEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            email: String(data.email || ''),
            displayName: String(data.displayName || 'Deleted User'),
            deletedBy: String(data.deletedBy || ''),
            reason: String(data.reason || ''),
            deletedAtMs: toMillis(data.deletedAt),
          };
        })
        .sort((a, b) => b.deletedAtMs - a.deletedAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Could not subscribe to deletedUsers:', err);
      callback([]);
    }
  );
}

