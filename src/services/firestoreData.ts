import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  db,
  fetchFirestoreDocViaRest,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CatalogItem,
  PlaylistItem,
  PublicProfile,
  WatchPlaylist,
} from '../types/anime';
import { normalizeProfileCosmetics } from './profileCosmetics';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export function makeId(prefix = 'id'): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file.'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('Image must be under 5 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 90000) {
          reject(new Error('Compressed image exceeded size limit.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ---------------- PUBLIC PROFILES ----------------

function normalizePublicProfileDoc(d: Record<string, unknown>): PublicProfile {
  return {
    profileId: String(d.profileId || ''),
    ownerId: String(d.ownerId || ''),
    displayName: String(d.displayName || ''),
    bio: String(d.bio || ''),
    avatarUrl: String(d.avatarUrl || ''),
    isPublic: Boolean(d.isPublic),
    isHidden: Boolean(d.isHidden),
    postingSuspended: Boolean(d.postingSuspended),
    moderationNote: String(d.moderationNote || ''),
    cosmetics: d.cosmetics ? normalizeProfileCosmetics(d.cosmetics) : undefined,
    createdAtMs: toMillis(d.createdAt),
    updatedAtMs: toMillis(d.updatedAt),
  };
}

export async function fetchPublicProfile(profileId: string): Promise<PublicProfile | null> {
  const path = `publicProfiles/${profileId}`;
  try {
    const snap = await getDoc(doc(db, 'publicProfiles', profileId));
    if (!snap.exists()) return null;
    return normalizePublicProfileDoc(snap.data() as Record<string, unknown>);
  } catch (error) {
    // Public profile might be private (permission-denied); surface cleanly as null unless owner/mod
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission')) return null;

    const isTransientOffline =
      msg.includes('the client is offline') ||
      msg.toLowerCase().includes('unavailable') ||
      msg.toLowerCase().includes('network');
    if (isTransientOffline) {
      try {
        const idToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => undefined)
          : undefined;
        const restDoc = await fetchFirestoreDocViaRest('publicProfiles', profileId, idToken);
        if (!restDoc) return null;
        return normalizePublicProfileDoc(restDoc);
      } catch (restError) {
        const restCode = (restError as { code?: string })?.code;
        const restMsg = restError instanceof Error ? restError.message : String(restError);
        if (restCode === 'permission-denied' || restMsg.toLowerCase().includes('permission')) {
          return null;
        }
        handleFirestoreError(restError, OperationType.GET, path);
      }
    }

    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPublicProfilesMap(
  profileIds: string[]
): Promise<Record<string, PublicProfile>> {
  const uniqueIds = Array.from(
    new Set(profileIds.map((id) => id.trim()).filter((id) => id.length > 0))
  ).slice(0, 100);
  if (uniqueIds.length === 0) return {};

  const entries = await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        const profile = await fetchPublicProfile(id);
        return profile ? ([id, profile] as const) : null;
      } catch {
        return null;
      }
    })
  );

  const map: Record<string, PublicProfile> = {};
  for (const item of entries) {
    if (item) map[item[0]] = item[1];
  }
  return map;
}

// ---------------- PLAYLISTS ----------------

export async function fetchUserPlaylists(userId: string): Promise<WatchPlaylist[]> {
  const path = 'playlists';
  try {
    const q = query(collection(db, 'playlists'), where('ownerId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          playlistId: d.playlistId,
          ownerId: d.ownerId,
          name: d.name,
          description: d.description || '',
          archived: Boolean(d.archived),
          itemCount: Number(d.itemCount || 0),
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        } as WatchPlaylist;
      })
      .filter((p) => !p.archived)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPlaylist(
  userId: string,
  name: string,
  description: string
): Promise<WatchPlaylist> {
  const cleanName = name.trim().slice(0, 60);
  const cleanDesc = description.trim().slice(0, 160);
  if (!cleanName) throw new Error('Playlist name is required.');

  const existing = await fetchUserPlaylists(userId);
  if (existing.length >= 20) {
    throw new Error('You can create up to 20 playlists.');
  }

  const playlistId = makeId('pl');
  const path = `playlists/${playlistId}`;
  try {
    await setDoc(doc(db, 'playlists', playlistId), {
      playlistId,
      ownerId: userId,
      name: cleanName,
      description: cleanDesc,
      archived: false,
      itemCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      playlistId,
      ownerId: userId,
      name: cleanName,
      description: cleanDesc,
      archived: false,
      itemCount: 0,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePlaylistDetails(
  playlistId: string,
  name: string,
  description: string
): Promise<void> {
  const cleanName = name.trim().slice(0, 60);
  const cleanDesc = description.trim().slice(0, 160);
  if (!cleanName) throw new Error('Playlist name is required.');
  const path = `playlists/${playlistId}`;
  try {
    await updateDoc(doc(db, 'playlists', playlistId), {
      name: cleanName,
      description: cleanDesc,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlaylistAndItems(playlistId: string): Promise<void> {
  const itemsPath = `playlists/${playlistId}/items`;
  try {
    const q = query(
      collection(db, 'playlists', playlistId, 'items'),
      where('ownerId', '==', auth.currentUser?.uid || '')
    );
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'playlists', playlistId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, itemsPath);
  }
}

export async function fetchPlaylistItems(playlistId: string): Promise<PlaylistItem[]> {
  const path = `playlists/${playlistId}/items`;
  try {
    const q = query(collection(db, 'playlists', playlistId, 'items'), where('ownerId', '==', auth.currentUser?.uid || ''));
    const snap = await getDocs(q);
    return snap.docs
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
          genres: data.genres || '',
          embedBase: data.embedBase || '',
          addedAtMs: toMillis(data.addedAt),
        } as PlaylistItem;
      })
      .sort((a, b) => b.addedAtMs - a.addedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addTitleToPlaylist(
  userId: string,
  playlist: WatchPlaylist,
  item: CatalogItem
): Promise<void> {
  const existingItems = await fetchPlaylistItems(playlist.playlistId);
  if (existingItems.some((i) => i.titleId === item.titleId)) {
    throw new Error('This title is already in the selected playlist.');
  }
  if (existingItems.length >= 100) {
    throw new Error('Playlists can hold up to 100 titles.');
  }

  const itemPath = `playlists/${playlist.playlistId}/items/${item.titleId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'playlists', playlist.playlistId, 'items', item.titleId), {
      titleId: item.titleId,
      ownerId: userId,
      category: item.category,
      externalId: item.externalId,
      name: item.name.slice(0, 250),
      poster: (item.poster || '').slice(0, 1000),
      backdrop: (item.backdrop || '').slice(0, 1000),
      year: (item.year || '').slice(0, 16),
      genres: (item.genres || '').slice(0, 400),
      embedBase: (item.embedBase || '').slice(0, 500),
      addedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'playlists', playlist.playlistId), {
      itemCount: existingItems.length + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, itemPath);
  }
}

export async function removeTitleFromPlaylist(playlist: WatchPlaylist, titleId: string): Promise<void> {
  const itemPath = `playlists/${playlist.playlistId}/items/${titleId}`;
  try {
    await deleteDoc(doc(db, 'playlists', playlist.playlistId, 'items', titleId));
    const remaining = Math.max(0, playlist.itemCount - 1);
    await updateDoc(doc(db, 'playlists', playlist.playlistId), {
      itemCount: remaining,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, itemPath);
  }
}
