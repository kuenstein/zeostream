import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  commitProfileCosmeticsViaRest,
  commitPublicProfileViaRest,
  db,
  ensureFirestoreNetwork,
  fetchFirestoreDocViaRest,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CatalogItem,
  CosmeticWallet,
  ProfileCosmetics,
  PublicProfile,
  RebrandPass,
  RebrandPaymentMethod,
  SavedTitleItem,
  UserAccount,
  WatchHistoryEntry,
} from '../types/anime';
import {
  ensureCosmeticWalletAndCheckIn,
  PERSONAL_BRAND_UNLOCK_ID,
  recordActiveMinuteHeartbeat,
  subscribeCosmeticWallet,
  syncStaffDirectoryEntry,
} from '../services/cosmeticWallet';
import { normalizeProfileCosmetics } from '../services/profileCosmetics';

const ADMIN_EMAIL = 'kuenstein@gmail.com';
const LOCAL_HISTORY_KEY = 'as.watch.history.v1';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  accountLoaded: boolean;
  userAccount: UserAccount | null;
  publicProfile: PublicProfile | null;
  rebrandPass: RebrandPass | null;
  cosmeticWallet: CosmeticWallet | null;
  hasPremiumAccess: boolean;
  hasRebrandAccess: boolean;
  hasPersonalBrandAccess: boolean;
  savedTitles: SavedTitleItem[];
  watchHistory: WatchHistoryEntry[];
  authModalOpen: boolean;
  deletedAccountNotice: string | null;
  clearDeletedAccountNotice: () => void;
  externalAuthNotice: string | null;
  clearExternalAuthNotice: () => void;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  sendVerificationEmailAction: () => Promise<void>;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isModerator: boolean;
  isPlaybackReviewer: boolean;
  canDownloadVidrift: boolean;
  isSaved: (titleId: string) => boolean;
  toggleSavedTitle: (item: CatalogItem) => Promise<boolean>;
  recordWatchHistory: (item: CatalogItem, season: number, episode: number) => Promise<void>;
  clearWatchHistory: () => Promise<void>;
  getLastEpisode: (titleId: string) => { season: number; episode: number } | null;
  updatePublicProfile: (updates: {
    displayName: string;
    bio: string;
    avatarUrl: string;
    isPublic: boolean;
  }) => Promise<void>;
  updateProfileCosmetics: (cosmetics: ProfileCosmetics) => Promise<void>;
  refreshDailyCheckIn: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function readLocalHistory(): WatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalHistory(entries: WatchHistoryEntry[]): void {
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(entries.slice(0, 24)));
  } catch {
    // Ignore storage error
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timerId: ReturnType<typeof globalThis.setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = globalThis.setTimeout(() => {
          const err = new Error(`${label} timed out`) as Error & { code?: string };
          err.code = 'timeout';
          reject(err);
        }, ms);
      }),
    ]);
  } finally {
    if (timerId !== undefined) globalThis.clearTimeout(timerId);
  }
}

function shouldFallbackToRest(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (code === 'permission-denied' || msg.includes('permission')) return false;
  return (
    code === 'timeout' ||
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('offline') ||
    msg.includes('timed out') ||
    msg.includes('network') ||
    msg.includes('unavailable')
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountLoaded, setAccountLoaded] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [rebrandPass, setRebrandPass] = useState<RebrandPass | null>(null);
  const [cosmeticWallet, setCosmeticWallet] = useState<CosmeticWallet | null>(null);
  const [savedTitles, setSavedTitles] = useState<SavedTitleItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>(() => readLocalHistory());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [deletedAccountNotice, setDeletedAccountNotice] = useState<string | null>(null);
  const [externalAuthNotice, setExternalAuthNotice] = useState<string | null>(null);
  const [isGrantedAdmin, setIsGrantedAdmin] = useState(false);
  const ownerSeedTriggeredRef = useRef<string | null>(null);
  const handledAndroidPayloadRef = useRef<string>('');

  const formatDeletedNotice = useCallback((reason?: unknown) => {
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    return cleanReason
      ? `This account was deleted by the App Owner (${cleanReason}). Contact support if you need access restored.`
      : 'This account was deleted by the App Owner. Contact support if you need access restored.';
  }, []);

  const ensureUserProvisioned = useCallback(
    async (firebaseUser: User): Promise<boolean> => {
      if (!firebaseUser.emailVerified) return false;
      const uid = firebaseUser.uid;

      try {
        const deletedSnap = await getDoc(doc(db, 'deletedUsers', uid));
        if (deletedSnap.exists()) {
          setDeletedAccountNotice(formatDeletedNotice(deletedSnap.data()?.reason));
          setAuthModalOpen(true);
          await signOut(auth);
          return false;
        }
      } catch (error) {
        console.warn('Deleted user check note:', error);
      }

      const userRef = doc(db, 'users', uid);
      const profileRef = doc(db, 'publicProfiles', uid);

      try {
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid,
            email: (firebaseUser.email || '').slice(0, 320),
            publicProfileId: uid,
            canReviewPlaybackReports: false,
            canModerateCommunity: false,
            isPremium: false,
            canRebrandAccount: false,
            adultContentEnabled: false,
            vidriftDownloadEnabled: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        console.warn('User account provisioning note:', error);
      }

      try {
        const profileSnap = await getDoc(profileRef);
        if (!profileSnap.exists()) {
          const defaultName =
            (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Anime Fan')
              .trim()
              .slice(0, 40) || 'Anime Fan';
          await setDoc(profileRef, {
            profileId: uid,
            ownerId: uid,
            displayName: defaultName,
            bio: '',
            avatarUrl: '',
            isPublic: false,
            isHidden: false,
            postingSuspended: false,
            moderationNote: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        console.warn('Public profile provisioning note:', error);
      }
      return true;
    },
    [formatDeletedNotice]
  );

  useEffect(() => {
    const win = window as Window & {
      ZeoStreamAndroid?: {
        openGoogleAuth?: (url: string) => void;
        clearPendingAuth?: () => void;
      };
      __ZEO_ANDROID_AUTH_PAYLOAD__?: {
        idToken?: string;
        accessToken?: string;
        error?: string;
      };
    };

    const handleAndroidAuthPayload = async (payload?: {
      idToken?: string;
      accessToken?: string;
      error?: string;
    }) => {
      if (!payload) return;
      const sig = `${payload.idToken || ''}|${payload.accessToken || ''}|${payload.error || ''}`;
      if (!sig || sig === '||' || handledAndroidPayloadRef.current === sig) return;
      handledAndroidPayloadRef.current = sig;

      win.ZeoStreamAndroid?.clearPendingAuth?.();
      delete win.__ZEO_ANDROID_AUTH_PAYLOAD__;

      if (payload.error) {
        setExternalAuthNotice(payload.error);
        setAuthModalOpen(true);
        return;
      }

      if (!payload.idToken && !payload.accessToken) return;
      try {
        const credential = GoogleAuthProvider.credential(
          payload.idToken || null,
          payload.accessToken || null
        );
        const cred = await signInWithCredential(auth, credential);
        try {
          const deletedSnap = await getDoc(doc(db, 'deletedUsers', cred.user.uid));
          if (deletedSnap.exists()) {
            const notice = formatDeletedNotice(deletedSnap.data()?.reason);
            setDeletedAccountNotice(notice);
            await signOut(auth);
            setAuthModalOpen(true);
            return;
          }
        } catch {
          // Ignore transient deletedUsers check errors on credential return
        }
        setExternalAuthNotice(null);
        setAuthModalOpen(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not complete Google Sign-In.';
        setExternalAuthNotice(msg);
        setAuthModalOpen(true);
      }
    };

    const onAndroidAuthEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ idToken?: string; accessToken?: string; error?: string }>)
        ?.detail;
      void handleAndroidAuthPayload(detail);
    };

    window.addEventListener('zeostream-android-auth', onAndroidAuthEvent);
    if (win.__ZEO_ANDROID_AUTH_PAYLOAD__) {
      void handleAndroidAuthPayload(win.__ZEO_ANDROID_AUTH_PAYLOAD__);
    }

    void getRedirectResult(auth)
      .then(async (cred) => {
        if (!cred?.user) return;
        try {
          const deletedSnap = await getDoc(doc(db, 'deletedUsers', cred.user.uid));
          if (deletedSnap.exists()) {
            const notice = formatDeletedNotice(deletedSnap.data()?.reason);
            setDeletedAccountNotice(notice);
            await signOut(auth);
            setAuthModalOpen(true);
            return;
          }
        } catch {
          // Ignore transient deletedUsers check errors on redirect completion
        }
        setAuthModalOpen(false);
      })
      .catch((err) => {
        console.warn('Redirect sign-in note:', err);
      });

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setAccountLoaded(false);
        void (async () => {
          const allowed = await ensureUserProvisioned(firebaseUser);
          if (allowed && firebaseUser.emailVerified) {
            await ensureCosmeticWalletAndCheckIn(firebaseUser.uid);
          }
        })();
      } else {
        ownerSeedTriggeredRef.current = null;
        setAccountLoaded(true);
        setUserAccount(null);
        setPublicProfile(null);
        setRebrandPass(null);
        setCosmeticWallet(null);
        setIsGrantedAdmin(false);
        setSavedTitles([]);
        setWatchHistory(readLocalHistory());
      }
    });
    return () => {
      window.removeEventListener('zeostream-android-auth', onAndroidAuthEvent);
      unsub();
    };
  }, [ensureUserProvisioned, formatDeletedNotice]);

  useEffect(() => {
    if (!authReady || !user) return;

    let active = true;
    let profileSettled = false;
    let accountSettled = false;

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        accountSettled = true;
        if (snap.exists()) {
          const d = snap.data();
          setUserAccount({
            uid: d.uid,
            email: d.email,
            publicProfileId: d.publicProfileId,
            canReviewPlaybackReports: Boolean(d.canReviewPlaybackReports),
            canModerateCommunity: Boolean(d.canModerateCommunity),
            isPremium: Boolean(d.isPremium),
            canRebrandAccount: Boolean(d.canRebrandAccount),
            adultContentEnabled: Boolean(d.adultContentEnabled),
            vidriftDownloadEnabled: Boolean(d.vidriftDownloadEnabled),
            rebrandExpiresAtMs:
              d.rebrandExpiresAt instanceof Timestamp ? d.rebrandExpiresAt.toMillis() : undefined,
            rebrandPlanId: typeof d.rebrandPlanId === 'string' ? d.rebrandPlanId : undefined,
            lastCommunityPostAt: d.lastCommunityPostAt,
            lastCommunityReportAt: d.lastCommunityReportAt,
          });
        }
        setAccountLoaded(true);
      },
      (err) => {
        accountSettled = true;
        setAccountLoaded(true);
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }
    );

    const unsubAdmin = onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => {
        setIsGrantedAdmin(snap.exists());
      },
      (err) => handleFirestoreError(err, OperationType.GET, `admins/${user.uid}`)
    );

    const unsubProfile = onSnapshot(
      doc(db, 'publicProfiles', user.uid),
      (snap) => {
        profileSettled = true;
        if (snap.exists()) {
          const d = snap.data();
          setPublicProfile({
            profileId: d.profileId,
            ownerId: d.ownerId,
            displayName: d.displayName,
            bio: d.bio || '',
            avatarUrl: d.avatarUrl || '',
            isPublic: Boolean(d.isPublic),
            isHidden: Boolean(d.isHidden),
            postingSuspended: Boolean(d.postingSuspended),
            moderationNote: d.moderationNote || '',
            cosmetics: d.cosmetics ? normalizeProfileCosmetics(d.cosmetics) : undefined,
            createdAtMs: toMillis(d.createdAt),
            updatedAtMs: toMillis(d.updatedAt),
          });
        }
      },
      (err) => {
        profileSettled = true;
        handleFirestoreError(err, OperationType.GET, `publicProfiles/${user.uid}`);
      }
    );

    const restHydrateTimer = globalThis.setTimeout(() => {
      if (!active || (profileSettled && accountSettled)) return;
      void (async () => {
        try {
          const token = await user.getIdToken();
          if (!active) return;
          if (!accountSettled) {
            const u = await fetchFirestoreDocViaRest('users', user.uid, token);
            if (active && u) {
              setUserAccount({
                uid: String(u.uid || user.uid),
                email: String(u.email || user.email || ''),
                publicProfileId: String(u.publicProfileId || user.uid),
                canReviewPlaybackReports: Boolean(u.canReviewPlaybackReports),
                canModerateCommunity: Boolean(u.canModerateCommunity),
                isPremium: Boolean(u.isPremium),
                canRebrandAccount: Boolean(u.canRebrandAccount),
                adultContentEnabled: Boolean(u.adultContentEnabled),
                vidriftDownloadEnabled: Boolean(u.vidriftDownloadEnabled),
                rebrandExpiresAtMs:
                  typeof u.rebrandExpiresAt === 'number' ? u.rebrandExpiresAt : undefined,
                rebrandPlanId: typeof u.rebrandPlanId === 'string' ? u.rebrandPlanId : undefined,
                lastCommunityPostAt:
                  typeof u.lastCommunityPostAt === 'number' ? u.lastCommunityPostAt : undefined,
                lastCommunityReportAt:
                  typeof u.lastCommunityReportAt === 'number' ? u.lastCommunityReportAt : undefined,
              });
            }
            if (active) setAccountLoaded(true);
          }
          if (!profileSettled) {
            const p = await fetchFirestoreDocViaRest('publicProfiles', user.uid, token);
            if (active && p) {
              setPublicProfile({
                profileId: String(p.profileId || user.uid),
                ownerId: String(p.ownerId || user.uid),
                displayName: String(p.displayName || user.displayName || 'Anime Fan'),
                bio: String(p.bio || ''),
                avatarUrl: String(p.avatarUrl || ''),
                isPublic: Boolean(p.isPublic),
                isHidden: Boolean(p.isHidden),
                postingSuspended: Boolean(p.postingSuspended),
                moderationNote: String(p.moderationNote || ''),
                cosmetics: p.cosmetics
                  ? normalizeProfileCosmetics(p.cosmetics as Partial<ProfileCosmetics>)
                  : undefined,
                createdAtMs: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
                updatedAtMs: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
              });
            }
          }
        } catch {
          if (active) setAccountLoaded(true);
        }
      })();
    }, 2500);

    const unsubSaved = onSnapshot(
      query(collection(db, 'users', user.uid, 'savedTitles'), where('ownerId', '==', user.uid)),
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              titleId: data.titleId,
              ownerId: data.ownerId,
              category: data.category,
              externalId: Number(data.externalId),
              name: data.name,
              poster: data.poster || '',
              backdrop: data.backdrop || '',
              year: data.year || '',
              synopsis: data.synopsis || '',
              genres: data.genres || '',
              embedBase: data.embedBase || '',
              createdAtMs: toMillis(data.createdAt),
            } as SavedTitleItem;
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setSavedTitles(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/savedTitles`)
    );

    const unsubHistory = onSnapshot(
      query(collection(db, 'users', user.uid, 'watchHistory'), where('ownerId', '==', user.uid)),
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              titleId: data.titleId,
              ownerId: data.ownerId,
              category: data.category,
              externalId: Number(data.externalId),
              name: data.name,
              poster: data.poster || '',
              backdrop: data.backdrop || '',
              year: data.year || '',
              synopsis: data.synopsis || '',
              genres: data.genres || '',
              embedBase: data.embedBase || '',
              season: Number(data.season) || 1,
              episode: Number(data.episode) || 1,
              updatedAtMs: toMillis(data.updatedAt),
            } as WatchHistoryEntry;
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setWatchHistory(items);
        writeLocalHistory(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/watchHistory`)
    );

    const unsubRebrandPass = onSnapshot(
      doc(db, 'users', user.uid, 'rebrandPass', 'active'),
      (snap) => {
        if (!snap.exists()) {
          setRebrandPass(null);
          return;
        }
        const d = snap.data();
        setRebrandPass({
          passId: String(d.passId || 'active'),
          ownerId: String(d.ownerId || user.uid),
          paymentId: String(d.paymentId || ''),
          method: (d.method || 'GCash') as RebrandPaymentMethod,
          referenceNumber: String(d.referenceNumber || ''),
          amountPhp: Number(d.amountPhp || 0),
          unlocked: Boolean(d.unlocked),
          status: d.status === 'revoked' ? 'revoked' : 'active',
          unlockedAtMs: toMillis(d.unlockedAt),
        });
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}/rebrandPass/active`)
    );

    const unsubWallet = user.emailVerified
      ? subscribeCosmeticWallet(user.uid, setCosmeticWallet)
      : () => {};

    const unsubDeleted = onSnapshot(
      doc(db, 'deletedUsers', user.uid),
      (snap) => {
        if (snap.exists()) {
          setDeletedAccountNotice(formatDeletedNotice(snap.data()?.reason));
          setAuthModalOpen(true);
          void signOut(auth);
        }
      },
      () => {
        // Ignore transient permission errors during sign-out transition
      }
    );

    return () => {
      active = false;
      globalThis.clearTimeout(restHydrateTimer);
      unsubUser();
      unsubAdmin();
      unsubProfile();
      unsubSaved();
      unsubHistory();
      unsubRebrandPass();
      unsubWallet();
      unsubDeleted();
    };
  }, [authReady, formatDeletedNotice, user]);

  const signInWithGoogle = useCallback(async () => {
    setDeletedAccountNotice(null);
    setExternalAuthNotice(null);
    const win = window as Window & {
      ZeoStreamAndroid?: {
        openGoogleAuth?: (url: string) => void;
      };
    };
    const bridge = win.ZeoStreamAndroid;
    const isAndroidWebView =
      Boolean(bridge?.openGoogleAuth) ||
      (typeof navigator !== 'undefined' && /ZeoStreamAndroid/i.test(navigator.userAgent || ''));

    if (isAndroidWebView) {
      const authPageUrl = `${window.location.origin}/android-auth`;
      if (bridge?.openGoogleAuth) {
        bridge.openGoogleAuth(authPageUrl);
      } else {
        window.location.href = authPageUrl;
      }
      setExternalAuthNotice(
        'Opening Chrome for Google Sign-In. Sign in or create an account there to return to ZeoStream.'
      );
      return;
    }

    let cred;
    try {
      cred = await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = String((err as { code?: string })?.code || '');
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }

    try {
      const deletedSnap = await getDoc(doc(db, 'deletedUsers', cred.user.uid));
      if (deletedSnap.exists()) {
        const notice = formatDeletedNotice(deletedSnap.data()?.reason);
        setDeletedAccountNotice(notice);
        await signOut(auth);
        setAuthModalOpen(true);
        throw new Error(notice);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('deleted by the App Owner')) {
        throw err;
      }
    }
    setAuthModalOpen(false);
  }, [formatDeletedNotice]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const sendVerificationEmailAction = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Sign in first.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const isSaved = useCallback(
    (titleId: string) => savedTitles.some((item) => item.titleId === titleId),
    [savedTitles]
  );

  const toggleSavedTitle = useCallback(
    async (item: CatalogItem): Promise<boolean> => {
      if (!user) {
        setAuthModalOpen(true);
        return false;
      }
      const docRef = doc(db, 'users', user.uid, 'savedTitles', item.titleId);
      const path = `users/${user.uid}/savedTitles/${item.titleId}`;
      const currentlySaved = savedTitles.some((s) => s.titleId === item.titleId);
      try {
        if (currentlySaved) {
          await deleteDoc(docRef);
          return false;
        } else {
          await setDoc(docRef, {
            titleId: item.titleId,
            ownerId: user.uid,
            category: item.category,
            externalId: item.externalId,
            name: item.name.slice(0, 250),
            poster: (item.poster || '').slice(0, 1000),
            backdrop: (item.backdrop || '').slice(0, 1000),
            year: (item.year || '').slice(0, 16),
            synopsis: (item.synopsis || '').slice(0, 4000),
            genres: (item.genres || '').slice(0, 400),
            embedBase: (item.embedBase || '').slice(0, 500),
            createdAt: serverTimestamp(),
          });
          return true;
        }
      } catch (error) {
        handleFirestoreError(
          error,
          currentlySaved ? OperationType.DELETE : OperationType.CREATE,
          path
        );
      }
    },
    [savedTitles, user]
  );

  const recordWatchHistory = useCallback(
    async (item: CatalogItem, season: number, episode: number) => {
      const nextEntry: WatchHistoryEntry = {
        titleId: item.titleId,
        ownerId: user?.uid || 'guest',
        category: item.category,
        externalId: item.externalId,
        name: item.name,
        poster: item.poster || '',
        backdrop: item.backdrop || '',
        year: item.year || '',
        synopsis: item.synopsis || '',
        genres: item.genres || '',
        embedBase: item.embedBase || '',
        season,
        episode,
        updatedAtMs: Date.now(),
      };
      const merged = [
        nextEntry,
        ...watchHistory.filter((entry) => entry.titleId !== item.titleId),
      ].slice(0, 24);
      setWatchHistory(merged);
      writeLocalHistory(merged);

      if (!user || !user.emailVerified) return;
      const path = `users/${user.uid}/watchHistory/${item.titleId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'watchHistory', item.titleId), {
          titleId: item.titleId,
          ownerId: user.uid,
          category: item.category,
          externalId: item.externalId,
          name: item.name.slice(0, 250),
          poster: (item.poster || '').slice(0, 1000),
          backdrop: (item.backdrop || '').slice(0, 1000),
          year: (item.year || '').slice(0, 16),
          synopsis: (item.synopsis || '').slice(0, 4000),
          genres: (item.genres || '').slice(0, 400),
          embedBase: (item.embedBase || '').slice(0, 500),
          season,
          episode,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [user, watchHistory]
  );

  const clearWatchHistory = useCallback(async () => {
    setWatchHistory([]);
    writeLocalHistory([]);
    if (!user) return;
    try {
      const batch = writeBatch(db);
      for (const entry of watchHistory) {
        batch.delete(doc(db, 'users', user.uid, 'watchHistory', entry.titleId));
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/watchHistory`);
    }
  }, [user, watchHistory]);

  const getLastEpisode = useCallback(
    (titleId: string): { season: number; episode: number } | null => {
      const found = watchHistory.find((entry) => entry.titleId === titleId);
      return found ? { season: found.season, episode: found.episode } : null;
    },
    [watchHistory]
  );

  const updatePublicProfile = useCallback(
    async (updates: {
      displayName: string;
      bio: string;
      avatarUrl: string;
      isPublic: boolean;
    }) => {
      if (!user) throw new Error('Sign in required.');
      if (!user.emailVerified) {
        throw new Error('Please verify your email address before updating your profile.');
      }
      const cleanName = updates.displayName.trim().slice(0, 40);
      if (!cleanName) throw new Error('Display name is required.');
      const cleanBio = updates.bio.trim().slice(0, 300);
      const cleanAvatar = updates.avatarUrl.slice(0, 100000);
      const path = `publicProfiles/${user.uid}`;
      let opType = OperationType.UPDATE;
      try {
        try {
          await withTimeout(ensureFirestoreNetwork(), 1500, 'Firestore network');
          const ref = doc(db, 'publicProfiles', user.uid);
          let docExists = Boolean(publicProfile);
          if (!docExists) {
            const existingSnap = await withTimeout(getDocFromServer(ref), 3500, 'Profile lookup').catch(
              () => getDoc(ref)
            );
            docExists = existingSnap.exists();
          }

          if (!docExists) {
            opType = OperationType.CREATE;
            await withTimeout(
              setDoc(ref, {
                profileId: user.uid,
                ownerId: user.uid,
                displayName: cleanName,
                bio: cleanBio,
                avatarUrl: cleanAvatar,
                isPublic: updates.isPublic,
                isHidden: false,
                postingSuspended: false,
                moderationNote: '',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
              4500,
              'Profile create'
            );
          } else {
            try {
              opType = OperationType.UPDATE;
              await withTimeout(
                updateDoc(ref, {
                  displayName: cleanName,
                  bio: cleanBio,
                  avatarUrl: cleanAvatar,
                  isPublic: updates.isPublic,
                  updatedAt: serverTimestamp(),
                }),
                4500,
                'Profile update'
              );
            } catch (err) {
              const code = (err as { code?: string })?.code;
              if (code === 'not-found') {
                opType = OperationType.CREATE;
                await withTimeout(
                  setDoc(ref, {
                    profileId: user.uid,
                    ownerId: user.uid,
                    displayName: cleanName,
                    bio: cleanBio,
                    avatarUrl: cleanAvatar,
                    isPublic: updates.isPublic,
                    isHidden: false,
                    postingSuspended: false,
                    moderationNote: '',
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  }),
                  4500,
                  'Profile create'
                );
              } else {
                throw err;
              }
            }
          }
        } catch (sdkErr) {
          if (!shouldFallbackToRest(sdkErr)) throw sdkErr;
          const idToken = await user.getIdToken();
          const restMode = await commitPublicProfileViaRest({
            uid: user.uid,
            idToken,
            displayName: cleanName,
            bio: cleanBio,
            avatarUrl: cleanAvatar,
            isPublic: updates.isPublic,
          });
          opType = restMode === 'created' ? OperationType.CREATE : OperationType.UPDATE;
        }

        const now = Date.now();
        setPublicProfile((prev) => ({
          profileId: prev?.profileId || user.uid,
          ownerId: prev?.ownerId || user.uid,
          displayName: cleanName,
          bio: cleanBio,
          avatarUrl: cleanAvatar,
          isPublic: updates.isPublic,
          isHidden: prev?.isHidden ?? false,
          postingSuspended: prev?.postingSuspended ?? false,
          moderationNote: prev?.moderationNote ?? '',
          cosmetics: prev?.cosmetics,
          createdAtMs: prev?.createdAtMs || now,
          updatedAtMs: now,
        }));
      } catch (error) {
        handleFirestoreError(error, opType, path);
      }
    },
    [publicProfile, user]
  );

  const updateProfileCosmetics = useCallback(
    async (cosmetics: ProfileCosmetics) => {
      if (!user) throw new Error('Sign in required.');
      if (!user.emailVerified) {
        throw new Error('Please verify your email address before customizing your profile.');
      }
      const clean = normalizeProfileCosmetics(cosmetics);
      const defaultName =
        (
          publicProfile?.displayName ||
          user.displayName ||
          user.email?.split('@')[0] ||
          'Anime Fan'
        )
          .trim()
          .slice(0, 40) || 'Anime Fan';
      const path = `publicProfiles/${user.uid}`;
      let opType = OperationType.UPDATE;
      try {
        try {
          await withTimeout(ensureFirestoreNetwork(), 1500, 'Firestore network');
          const ref = doc(db, 'publicProfiles', user.uid);
          let docExists = Boolean(publicProfile);
          if (!docExists) {
            const existingSnap = await withTimeout(getDocFromServer(ref), 3500, 'Profile lookup').catch(
              () => getDoc(ref)
            );
            docExists = existingSnap.exists();
          }

          if (!docExists) {
            opType = OperationType.CREATE;
            await withTimeout(
              setDoc(ref, {
                profileId: user.uid,
                ownerId: user.uid,
                displayName: defaultName,
                bio: '',
                avatarUrl: '',
                isPublic: false,
                isHidden: false,
                postingSuspended: false,
                moderationNote: '',
                cosmetics: clean,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
              4500,
              'Profile create'
            );
          } else {
            try {
              opType = OperationType.UPDATE;
              await withTimeout(
                updateDoc(ref, {
                  cosmetics: clean,
                  updatedAt: serverTimestamp(),
                }),
                4500,
                'Cosmetics update'
              );
            } catch (err) {
              const code = (err as { code?: string })?.code;
              if (code === 'not-found') {
                opType = OperationType.CREATE;
                await withTimeout(
                  setDoc(ref, {
                    profileId: user.uid,
                    ownerId: user.uid,
                    displayName: defaultName,
                    bio: '',
                    avatarUrl: '',
                    isPublic: false,
                    isHidden: false,
                    postingSuspended: false,
                    moderationNote: '',
                    cosmetics: clean,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  }),
                  4500,
                  'Profile create'
                );
              } else {
                throw err;
              }
            }
          }
        } catch (sdkErr) {
          if (!shouldFallbackToRest(sdkErr)) throw sdkErr;
          const idToken = await user.getIdToken();
          const restMode = await commitProfileCosmeticsViaRest({
            uid: user.uid,
            idToken,
            cosmetics: clean as unknown as Record<string, string>,
            defaultDisplayName: defaultName,
          });
          opType = restMode === 'created' ? OperationType.CREATE : OperationType.UPDATE;
        }

        const now = Date.now();
        setPublicProfile((prev) => ({
          profileId: prev?.profileId || user.uid,
          ownerId: prev?.ownerId || user.uid,
          displayName: prev?.displayName || defaultName,
          bio: prev?.bio || '',
          avatarUrl: prev?.avatarUrl || '',
          isPublic: prev?.isPublic ?? false,
          isHidden: prev?.isHidden ?? false,
          postingSuspended: prev?.postingSuspended ?? false,
          moderationNote: prev?.moderationNote ?? '',
          cosmetics: clean,
          createdAtMs: prev?.createdAtMs || now,
          updatedAtMs: now,
        }));
      } catch (error) {
        try {
          const diagSnap = await getDoc(doc(db, 'publicProfiles', user.uid)).catch(() => null);
          const raw = diagSnap?.exists() ? (diagSnap.data() as Record<string, unknown>) : null;
          console.error(
            'PublicProfile cosmetics update diagnostic:',
            JSON.stringify({
              opType,
              docExists: Boolean(raw),
              keys: raw ? Object.keys(raw).sort() : [],
              fieldTypes: raw
                ? Object.fromEntries(
                    Object.entries(raw).map(([k, v]) => [
                      k,
                      v === null
                        ? 'null'
                        : v instanceof Timestamp
                          ? 'timestamp'
                          : typeof v === 'string'
                            ? `string(${v.length})`
                            : typeof v,
                    ])
                  )
                : null,
              incomingCosmetics: clean,
            })
          );
        } catch {
          // Ignore diagnostic failure
        }
        handleFirestoreError(error, opType, path);
      }
    },
    [publicProfile, user]
  );

  const isSuperAdmin = Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
  const isAdmin = Boolean(isSuperAdmin || (user && user.emailVerified && isGrantedAdmin));
  const isModerator = Boolean(
    isAdmin || (user && user.emailVerified && userAccount?.canModerateCommunity)
  );
  const isPlaybackReviewer = Boolean(
    isAdmin || (user && user.emailVerified && userAccount?.canReviewPlaybackReports)
  );
  const canDownloadVidrift = Boolean(
    authReady &&
      accountLoaded &&
      user?.emailVerified &&
      (isSuperAdmin || userAccount?.vidriftDownloadEnabled === true)
  );

  useEffect(() => {
    if (!authReady || !accountLoaded || !user || !user.emailVerified) return;
    if (!isSuperAdmin && !isAdmin && !isModerator) return;
    const role: 'owner' | 'moderator' = isSuperAdmin || isAdmin ? 'owner' : 'moderator';
    const staffName =
      publicProfile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      (role === 'owner' ? 'App Owner' : 'Moderator');
    void syncStaffDirectoryEntry({
      uid: user.uid,
      displayName: staffName,
      avatarUrl: publicProfile?.avatarUrl || '',
      role,
      active: true,
    });
  }, [
    authReady,
    accountLoaded,
    user,
    isSuperAdmin,
    isAdmin,
    isModerator,
    publicProfile?.displayName,
    publicProfile?.avatarUrl,
  ]);

  useEffect(() => {
    if (!authReady || !accountLoaded || !user || !user.emailVerified || !isSuperAdmin) return;
    if (ownerSeedTriggeredRef.current === user.uid) return;
    ownerSeedTriggeredRef.current = user.uid;

    const ownerName =
      publicProfile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'App Owner';

    void import('../services/communitySeeder')
      .then(({ ensureOwnerCommunitySeeded }) =>
        ensureOwnerCommunitySeeded({
          ownerUid: user.uid,
          ownerDisplayName: ownerName,
          ownerAvatarUrl: publicProfile?.avatarUrl || '',
        })
      )
      .catch((err) => {
        console.warn('Owner community seed note:', err);
      });
  }, [
    authReady,
    accountLoaded,
    user,
    isSuperAdmin,
    publicProfile?.displayName,
    publicProfile?.avatarUrl,
  ]);

  const refreshDailyCheckIn = useCallback(async () => {
    if (!user || !user.emailVerified) return;
    const updated = await ensureCosmeticWalletAndCheckIn(user.uid);
    if (updated) setCosmeticWallet(updated);
  }, [user]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    const timer = globalThis.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void recordActiveMinuteHeartbeat(user.uid);
      }
    }, 60_000);
    return () => globalThis.clearInterval(timer);
  }, [authReady, user]);

  // Rebranding is restricted exclusively to the App Owner; account-locked rebranding and Premium user tiers are removed.
  const hasRebrandAccess = Boolean(isSuperAdmin);
  const hasPersonalBrandAccess = false;
  const hasPremiumAccess = false;

  const clearDeletedAccountNotice = useCallback(() => setDeletedAccountNotice(null), []);
  const clearExternalAuthNotice = useCallback(() => setExternalAuthNotice(null), []);
  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setDeletedAccountNotice(null);
    setExternalAuthNotice(null);
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      accountLoaded,
      userAccount,
      publicProfile,
      rebrandPass,
      cosmeticWallet,
      hasPremiumAccess,
      hasRebrandAccess,
      hasPersonalBrandAccess,
      savedTitles,
      watchHistory,
      authModalOpen,
      deletedAccountNotice,
      clearDeletedAccountNotice,
      externalAuthNotice,
      clearExternalAuthNotice,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signOutUser,
      sendVerificationEmailAction,
      isAdmin,
      isSuperAdmin,
      isModerator,
      isPlaybackReviewer,
      canDownloadVidrift,
      isSaved,
      toggleSavedTitle,
      recordWatchHistory,
      clearWatchHistory,
      getLastEpisode,
      updatePublicProfile,
      updateProfileCosmetics,
      refreshDailyCheckIn,
    }),
    [
      user,
      authReady,
      accountLoaded,
      userAccount,
      publicProfile,
      rebrandPass,
      cosmeticWallet,
      hasPremiumAccess,
      hasRebrandAccess,
      hasPersonalBrandAccess,
      savedTitles,
      watchHistory,
      authModalOpen,
      deletedAccountNotice,
      clearDeletedAccountNotice,
      externalAuthNotice,
      clearExternalAuthNotice,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signOutUser,
      sendVerificationEmailAction,
      isAdmin,
      isSuperAdmin,
      isModerator,
      isPlaybackReviewer,
      canDownloadVidrift,
      isSaved,
      toggleSavedTitle,
      recordWatchHistory,
      clearWatchHistory,
      getLastEpisode,
      updatePublicProfile,
      updateProfileCosmetics,
      refreshDailyCheckIn,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
