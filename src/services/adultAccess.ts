import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AdultAccessRequest, AdultAccessRequestStatus } from '../types/anime';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function normalizeAdultAccessRequest(
  raw: Record<string, unknown>,
  fallbackUid: string
): AdultAccessRequest {
  const statusRaw = String(raw.status || 'pending');
  const status: AdultAccessRequestStatus =
    statusRaw === 'approved' || statusRaw === 'rejected' ? statusRaw : 'pending';
  return {
    uid: String(raw.uid || fallbackUid),
    email: String(raw.email || ''),
    displayName: String(raw.displayName || 'Member'),
    confirmedAdultAge: Boolean(raw.confirmedAdultAge),
    reason: String(raw.reason || ''),
    status,
    reviewNote: String(raw.reviewNote || ''),
    reviewedBy: String(raw.reviewedBy || ''),
    createdAtMs: toMillis(raw.createdAt),
    updatedAtMs: toMillis(raw.updatedAt),
  };
}

export function subscribeMyAdultAccessRequest(
  uid: string | null | undefined,
  onChange: (req: AdultAccessRequest | null) => void
): () => void {
  if (!uid) {
    onChange(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'adultAccessRequests', uid),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange(normalizeAdultAccessRequest(snap.data(), uid));
    },
    (err) => {
      const code = String((err as { code?: string })?.code || '').toLowerCase();
      if (code === 'permission-denied') {
        onChange(null);
        return;
      }
      handleFirestoreError(err, OperationType.GET, `adultAccessRequests/${uid}`);
    }
  );
}

export function subscribeAllAdultAccessRequests(
  isSuperAdmin: boolean,
  onChange: (reqs: AdultAccessRequest[]) => void
): () => void {
  if (!isSuperAdmin) {
    onChange([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'adultAccessRequests'),
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeAdultAccessRequest(d.data(), d.id))
        .sort((a, b) => {
          const orderRank = (s: AdultAccessRequestStatus) =>
            s === 'pending' ? 0 : s === 'approved' ? 1 : 2;
          const rankDiff = orderRank(a.status) - orderRank(b.status);
          if (rankDiff !== 0) return rankDiff;
          return b.updatedAtMs - a.updatedAtMs;
        });
      onChange(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'adultAccessRequests')
  );
}

export async function submitAdultAccessRequest(params: {
  uid: string;
  email: string;
  displayName: string;
  reason: string;
  confirmedAdultAge: boolean;
}): Promise<void> {
  if (!params.confirmedAdultAge) {
    throw new Error('You must confirm you are 18+ and acknowledge sensitive content.');
  }
  const cleanDisplayName =
    params.displayName.trim().slice(0, 60) ||
    params.email.split('@')[0]?.slice(0, 60) ||
    'Member';
  const cleanEmail = params.email.trim().slice(0, 320);
  const cleanReason = params.reason.trim().slice(0, 300);
  const ref = doc(db, 'adultAccessRequests', params.uid);
  const path = `adultAccessRequests/${params.uid}`;

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: params.uid,
        email: cleanEmail,
        displayName: cleanDisplayName,
        confirmedAdultAge: true,
        reason: cleanReason,
        status: 'pending',
        reviewNote: '',
        reviewedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: cleanEmail,
        displayName: cleanDisplayName,
        confirmedAdultAge: true,
        reason: cleanReason,
        status: 'pending',
        reviewNote: '',
        reviewedBy: '',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cancelAdultAccessRequest(uid: string): Promise<void> {
  const path = `adultAccessRequests/${uid}`;
  try {
    await deleteDoc(doc(db, 'adultAccessRequests', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function reviewAdultAccessRequest(params: {
  targetUid: string;
  decision: 'approved' | 'rejected';
  reviewNote?: string;
  ownerUid: string;
}): Promise<void> {
  const cleanNote = (params.reviewNote || '').trim().slice(0, 200);
  const userRef = doc(db, 'users', params.targetUid);
  const reqRef = doc(db, 'adultAccessRequests', params.targetUid);
  try {
    const batch = writeBatch(db);
    batch.update(userRef, {
      adultContentEnabled: params.decision === 'approved',
      updatedAt: serverTimestamp(),
    });
    batch.update(reqRef, {
      status: params.decision,
      reviewNote: cleanNote,
      reviewedBy: params.ownerUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `adultAccessRequests/${params.targetUid}`);
  }
}

export async function setUserAdultAccessByOwner(params: {
  targetUid: string;
  enabled: boolean;
  ownerUid: string;
}): Promise<void> {
  const userRef = doc(db, 'users', params.targetUid);
  const reqRef = doc(db, 'adultAccessRequests', params.targetUid);
  try {
    const reqSnap = await getDoc(reqRef).catch(() => null);
    const batch = writeBatch(db);
    batch.update(userRef, {
      adultContentEnabled: params.enabled,
      updatedAt: serverTimestamp(),
    });
    if (reqSnap && reqSnap.exists()) {
      const currentStatus = String(reqSnap.data()?.status || '');
      if (params.enabled && currentStatus !== 'approved') {
        batch.update(reqRef, {
          status: 'approved',
          reviewNote: 'Enabled directly by App Owner',
          reviewedBy: params.ownerUid,
          updatedAt: serverTimestamp(),
        });
      } else if (!params.enabled && currentStatus === 'approved') {
        batch.update(reqRef, {
          status: 'rejected',
          reviewNote: '18+ access disabled by App Owner',
          reviewedBy: params.ownerUid,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.targetUid}`);
  }
}
