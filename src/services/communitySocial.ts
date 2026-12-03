import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CatalogItem,
  ChatConversation,
  ChatMessage,
  CommunityMediaType,
  CommunityPost,
  CommunityPostCategory,
  CommunityReply,
  ProfileCosmetics,
  PublicProfile,
} from '../types/anime';
import { makeId } from './firestoreData';
import { normalizeProfileCosmetics } from './profileCosmetics';

export interface OwnerDirectMessageUser {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  cosmetics?: ProfileCosmetics;
  isPublic: boolean;
  isHidden: boolean;
  isPremium: boolean;
  canRebrandAccount: boolean;
  canModerateCommunity: boolean;
  canReviewPlaybackReports: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CommunityCategoryMeta {
  id: CommunityPostCategory;
  label: string;
  dotColor: string;
  tagBg: string;
  tagText: string;
}

export const COMMUNITY_CATEGORIES: CommunityCategoryMeta[] = [
  {
    id: 'General Discussion',
    label: 'General Discussion',
    dotColor: '#E2E8F0',
    tagBg: 'bg-[#1E2430]',
    tagText: 'text-[#E2E8F0]',
  },
  {
    id: 'Anime Discussion',
    label: 'Anime',
    dotColor: '#F472B6',
    tagBg: 'bg-[#2C1829]',
    tagText: 'text-[#F9A8D4]',
  },
  {
    id: 'Movies Discussion',
    label: 'Movies',
    dotColor: '#F59E0B',
    tagBg: 'bg-[#2B2010]',
    tagText: 'text-[#FCD34D]',
  },
  {
    id: 'TV Series Discussion',
    label: 'TV Series',
    dotColor: '#38BDF8',
    tagBg: 'bg-[#122638]',
    tagText: 'text-[#7DD3FC]',
  },
  {
    id: 'AI Dramas Discussion',
    label: 'AI Dramas',
    dotColor: '#2DD4BF',
    tagBg: 'bg-[#102927]',
    tagText: 'text-[#5EEAD4]',
  },
  {
    id: 'Title Share',
    label: 'Title Share',
    dotColor: '#818CF8',
    tagBg: 'bg-[#1C1E3B]',
    tagText: 'text-[#A5B4FC]',
  },
  {
    id: 'Thoughts & Reviews',
    label: 'Thoughts & Reviews',
    dotColor: '#60A5FA',
    tagBg: 'bg-[#13233A]',
    tagText: 'text-[#93C5FD]',
  },
  {
    id: 'Recommendations',
    label: 'Recommendations',
    dotColor: '#34D399',
    tagBg: 'bg-[#122922]',
    tagText: 'text-[#6EE7B7]',
  },
  {
    id: 'Edits & Clips',
    label: 'Edits & Clips',
    dotColor: '#FBBF24',
    tagBg: 'bg-[#2B2210]',
    tagText: 'text-[#FDE68A]',
  },
  {
    id: 'Title Request',
    label: 'Title Request',
    dotColor: '#FB7185',
    tagBg: 'bg-[#2E161E]',
    tagText: 'text-[#FDA4AF]',
  },
];

const LEGACY_CATEGORY_META: Record<string, CommunityCategoryMeta> = {
  'Anime Share': {
    id: 'Anime Share',
    label: 'Anime Share',
    dotColor: '#F472B6',
    tagBg: 'bg-[#2C1829]',
    tagText: 'text-[#F9A8D4]',
  },
  'AMVs & Edits': {
    id: 'AMVs & Edits',
    label: 'AMVs & Edits',
    dotColor: '#FBBF24',
    tagBg: 'bg-[#2B2210]',
    tagText: 'text-[#FDE68A]',
  },
  'Anime Request': {
    id: 'Anime Request',
    label: 'Anime Request',
    dotColor: '#FB7185',
    tagBg: 'bg-[#2E161E]',
    tagText: 'text-[#FDA4AF]',
  },
};

export function getCommunityCategoryMeta(cat: CommunityPostCategory): CommunityCategoryMeta {
  return (
    COMMUNITY_CATEGORIES.find((c) => c.id === cat) ||
    LEGACY_CATEGORY_META[cat] ||
    COMMUNITY_CATEGORIES[0]
  );
}

export function inferPostMediaType(post: {
  mediaType?: CommunityMediaType;
  attachedTitleCategory?: string;
  category: CommunityPostCategory;
}): CommunityMediaType {
  if (post.mediaType && post.mediaType !== 'All') return post.mediaType;
  if (
    post.attachedTitleCategory === 'Movies' ||
    post.attachedTitleCategory === 'TV Series' ||
    post.attachedTitleCategory === 'Anime' ||
    post.attachedTitleCategory === 'AI Dramas'
  ) {
    return post.attachedTitleCategory;
  }
  if (post.category === 'Movies Discussion') return 'Movies';
  if (post.category === 'TV Series Discussion') return 'TV Series';
  if (post.category === 'AI Dramas Discussion') return 'AI Dramas';
  if (
    post.category === 'Anime Discussion' ||
    post.category === 'Anime Share' ||
    post.category === 'AMVs & Edits' ||
    post.category === 'Anime Request'
  ) {
    return 'Anime';
  }
  return 'All';
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(ms).toLocaleDateString();
}

export function compressPostImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file.'));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      reject(new Error('Image must be under 6 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const maxWidth = 840;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.8;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 180000 && quality > 0.35) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 195000) {
          reject(new Error('Compressed image exceeded the 195 KB post attachment limit.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// 1. FOLLOWS & PUBLIC MEMBERS
// ============================================================================

export function makeFollowId(followerId: string, followingId: string): string {
  return `${followerId}__${followingId}`;
}

export async function followUser(followerId: string, followingId: string): Promise<void> {
  if (!followerId || !followingId || followerId === followingId) return;
  const followId = makeFollowId(followerId, followingId);
  const path = `follows/${followId}`;
  try {
    await setDoc(doc(db, 'follows', followId), {
      followId,
      followerId,
      followingId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unfollowUser(followerId: string, followingId: string): Promise<void> {
  if (!followerId || !followingId || followerId === followingId) return;
  const followId = makeFollowId(followerId, followingId);
  const path = `follows/${followId}`;
  try {
    await deleteDoc(doc(db, 'follows', followId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface ProfileFollowStats {
  followersCount: number;
  followingCount: number;
  followerIds: string[];
  followingIds: string[];
  isFollowing: boolean;
}

export function subscribeFollowStats(
  profileId: string,
  viewerUid: string | null,
  callback: (stats: ProfileFollowStats) => void
): () => void {
  let followerIds: string[] = [];
  let followingIds: string[] = [];

  const emit = () => {
    callback({
      followersCount: followerIds.length,
      followingCount: followingIds.length,
      followerIds,
      followingIds,
      isFollowing: Boolean(viewerUid && followerIds.includes(viewerUid)),
    });
  };

  const qFollowers = query(collection(db, 'follows'), where('followingId', '==', profileId));
  const qFollowing = query(collection(db, 'follows'), where('followerId', '==', profileId));

  const unsubFollowers = onSnapshot(
    qFollowers,
    (snap) => {
      followerIds = snap.docs
        .map((d) => String(d.data().followerId || ''))
        .filter(Boolean);
      emit();
    },
    (err) => {
      console.warn('Followers subscription warning:', err);
    }
  );

  const unsubFollowing = onSnapshot(
    qFollowing,
    (snap) => {
      followingIds = snap.docs
        .map((d) => String(d.data().followingId || ''))
        .filter(Boolean);
      emit();
    },
    (err) => {
      console.warn('Following subscription warning:', err);
    }
  );

  return () => {
    unsubFollowers();
    unsubFollowing();
  };
}

export function subscribeMyFollowingSet(
  viewerUid: string | null,
  callback: (followingSet: Set<string>) => void
): () => void {
  if (!viewerUid) {
    callback(new Set());
    return () => {};
  }
  const q = query(collection(db, 'follows'), where('followerId', '==', viewerUid));
  return onSnapshot(
    q,
    (snap) => {
      const next = new Set<string>();
      snap.docs.forEach((d) => {
        const id = String(d.data().followingId || '');
        if (id) next.add(id);
      });
      callback(next);
    },
    (err) => {
      console.warn('Following set subscription warning:', err);
    }
  );
}

export function subscribeMyFollowersSet(
  viewerUid: string | null,
  callback: (followersSet: Set<string>) => void
): () => void {
  if (!viewerUid) {
    callback(new Set());
    return () => {};
  }
  const q = query(collection(db, 'follows'), where('followingId', '==', viewerUid));
  return onSnapshot(
    q,
    (snap) => {
      const next = new Set<string>();
      snap.docs.forEach((d) => {
        const id = String(d.data().followerId || '');
        if (id) next.add(id);
      });
      callback(next);
    },
    (err) => {
      console.warn('Followers set subscription warning:', err);
    }
  );
}

export function subscribePublicCommunityMembers(
  callback: (members: PublicProfile[]) => void
): () => void {
  const q = query(
    collection(db, 'publicProfiles'),
    where('isPublic', '==', true),
    where('isHidden', '==', false)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            profileId: String(data.profileId || d.id),
            ownerId: String(data.ownerId || d.id),
            displayName: String(data.displayName || 'Community Member'),
            bio: String(data.bio || ''),
            avatarUrl: String(data.avatarUrl || ''),
            isPublic: Boolean(data.isPublic),
            isHidden: Boolean(data.isHidden),
            postingSuspended: Boolean(data.postingSuspended),
            moderationNote: String(data.moderationNote || ''),
            cosmetics: data.cosmetics ? normalizeProfileCosmetics(data.cosmetics) : undefined,
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          } as PublicProfile;
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Public community members subscription warning:', err);
    }
  );
}

export function subscribeAllUsersForOwner(
  isOwner: boolean,
  callback: (users: OwnerDirectMessageUser[]) => void
): () => void {
  if (!isOwner) {
    callback([]);
    return () => {};
  }

  let usersDocs: Array<Record<string, unknown> & { id: string }> = [];
  let profileMap = new Map<string, Record<string, unknown>>();

  const emit = () => {
    const seen = new Set<string>();
    const merged: OwnerDirectMessageUser[] = [];

    usersDocs.forEach((u) => {
      const uid = String(u.uid || u.id || '');
      if (!uid) return;
      seen.add(uid);
      const prof = profileMap.get(uid);
      const email = String(u.email || '');
      const fallbackName = email.split('@')[0] || 'Member';
      merged.push({
        uid,
        email,
        displayName: String(prof?.displayName || fallbackName),
        avatarUrl: String(prof?.avatarUrl || ''),
        cosmetics: prof?.cosmetics
          ? normalizeProfileCosmetics(prof.cosmetics as Partial<ProfileCosmetics>)
          : undefined,
        isPublic: prof ? Boolean(prof.isPublic) : false,
        isHidden: prof ? Boolean(prof.isHidden) : false,
        isPremium: Boolean(u.isPremium),
        canRebrandAccount: Boolean(u.canRebrandAccount),
        canModerateCommunity: Boolean(u.canModerateCommunity),
        canReviewPlaybackReports: Boolean(u.canReviewPlaybackReports),
        createdAtMs: toMillis(u.createdAt),
        updatedAtMs: toMillis(prof?.updatedAt || u.updatedAt),
      });
    });

    profileMap.forEach((prof, uid) => {
      if (seen.has(uid)) return;
      merged.push({
        uid,
        email: '',
        displayName: String(prof.displayName || 'Community Member'),
        avatarUrl: String(prof.avatarUrl || ''),
        cosmetics: prof.cosmetics
          ? normalizeProfileCosmetics(prof.cosmetics as Partial<ProfileCosmetics>)
          : undefined,
        isPublic: Boolean(prof.isPublic),
        isHidden: Boolean(prof.isHidden),
        isPremium: false,
        canRebrandAccount: false,
        canModerateCommunity: false,
        canReviewPlaybackReports: false,
        createdAtMs: toMillis(prof.createdAt),
        updatedAtMs: toMillis(prof.updatedAt),
      });
    });

    merged.sort((a, b) => a.displayName.localeCompare(b.displayName));
    callback(merged);
  };

  const unsubUsers = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      usersDocs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
      emit();
    },
    (err) => {
      console.warn('Owner all-users subscription warning:', err);
    }
  );

  const unsubProfiles = onSnapshot(
    collection(db, 'publicProfiles'),
    (snap) => {
      const next = new Map<string, Record<string, unknown>>();
      snap.docs.forEach((d) => {
        next.set(d.id, d.data() as Record<string, unknown>);
      });
      profileMap = next;
      emit();
    },
    (err) => {
      console.warn('Owner all-profiles subscription warning:', err);
    }
  );

  return () => {
    unsubUsers();
    unsubProfiles();
  };
}

// ============================================================================
// 2. COMMUNITY FORUM POSTS, LIKES & REPLIES
// ============================================================================

function mapPostDoc(id: string, data: Record<string, unknown>): CommunityPost {
  const rawMedia = String(data.mediaType || '');
  const mediaType: CommunityMediaType | undefined =
    rawMedia === 'All' ||
    rawMedia === 'Anime' ||
    rawMedia === 'Movies' ||
    rawMedia === 'TV Series' ||
    rawMedia === 'AI Dramas'
      ? rawMedia
      : undefined;
  return {
    postId: String(data.postId || id),
    authorId: String(data.authorId || ''),
    profileId: String(data.profileId || data.authorId || ''),
    authorDisplayName: String(data.authorDisplayName || 'Community Member'),
    authorAvatarUrl: String(data.authorAvatarUrl || ''),
    mediaType,
    category: (data.category as CommunityPostCategory) || 'General Discussion',
    title: String(data.title || ''),
    body: String(data.body || ''),
    spoiler: Boolean(data.spoiler),
    pinned: Boolean(data.pinned),
    status: (data.status as CommunityPost['status']) || 'published',
    attachedTitleId: String(data.attachedTitleId || ''),
    attachedTitleName: String(data.attachedTitleName || ''),
    attachedTitleCategory: String(data.attachedTitleCategory || ''),
    attachedTitlePoster: String(data.attachedTitlePoster || ''),
    attachedTitleYear: String(data.attachedTitleYear || ''),
    imageUrl: String(data.imageUrl || ''),
    likesCount: Math.max(0, Number(data.likesCount || 0)),
    repliesCount: Math.max(0, Number(data.repliesCount || 0)),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export function subscribeCommunityPosts(
  callback: (posts: CommunityPost[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'communityPosts'), where('status', '==', 'published'));
  return onSnapshot(
    q,
    (snap) => {
      const posts = snap.docs
        .map((d) => mapPostDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      callback(posts);
    },
    (err) => {
      console.warn('Community posts subscription error:', err);
      if (onError) onError(err);
    }
  );
}

export async function fetchUserCommunityPosts(profileId: string): Promise<CommunityPost[]> {
  try {
    const q = query(
      collection(db, 'communityPosts'),
      where('authorId', '==', profileId),
      where('status', '==', 'published')
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapPostDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function fetchUserLikedPostIds(postIds: string[], userId: string): Promise<Set<string>> {
  if (!userId || postIds.length === 0) return new Set();
  const sample = postIds.slice(0, 60);
  const results = await Promise.all(
    sample.map(async (postId) => {
      try {
        const snap = await getDoc(doc(db, 'communityPosts', postId, 'likes', userId));
        return snap.exists() ? postId : null;
      } catch {
        return null;
      }
    })
  );
  const liked = new Set<string>();
  results.forEach((id) => {
    if (id) liked.add(id);
  });
  return liked;
}

export async function createCommunityPost(params: {
  userId: string;
  displayName: string;
  avatarUrl: string;
  mediaType?: CommunityMediaType;
  category: CommunityPostCategory;
  title: string;
  body: string;
  spoiler: boolean;
  attachedTitle?: CatalogItem | null;
  imageUrl?: string;
}): Promise<string> {
  const cleanTitle = params.title.trim().slice(0, 140);
  const cleanBody = params.body.trim().slice(0, 4000);
  if (!cleanTitle) throw new Error('Please enter a post title.');
  if (!cleanBody) throw new Error('Please write something to share.');

  const resolvedMediaType: CommunityMediaType =
    params.mediaType && params.mediaType !== 'All'
      ? params.mediaType
      : params.attachedTitle?.category || inferPostMediaType({ category: params.category });

  const postId = makeId('post');
  const path = `communityPosts/${postId}`;
  try {
    await setDoc(doc(db, 'communityPosts', postId), {
      postId,
      authorId: params.userId,
      profileId: params.userId,
      authorDisplayName: (params.displayName.trim() || 'Community Member').slice(0, 40),
      authorAvatarUrl: (params.avatarUrl || '').slice(0, 100000),
      mediaType: resolvedMediaType,
      category: params.category,
      title: cleanTitle,
      body: cleanBody,
      spoiler: Boolean(params.spoiler),
      pinned: false,
      status: 'published',
      attachedTitleId: params.attachedTitle?.titleId?.slice(0, 128) || '',
      attachedTitleName: params.attachedTitle?.name?.slice(0, 250) || '',
      attachedTitleCategory: params.attachedTitle?.category?.slice(0, 32) || '',
      attachedTitlePoster: params.attachedTitle?.poster?.slice(0, 1000) || '',
      attachedTitleYear: params.attachedTitle?.year?.slice(0, 16) || '',
      imageUrl: (params.imageUrl || '').slice(0, 200000),
      likesCount: 0,
      repliesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return postId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleCommunityPostLike(
  postId: string,
  userId: string,
  currentlyLiked: boolean
): Promise<void> {
  const path = `communityPosts/${postId}/likes/${userId}`;
  const likeRef = doc(db, 'communityPosts', postId, 'likes', userId);
  const postRef = doc(db, 'communityPosts', postId);
  try {
    const batch = writeBatch(db);
    if (currentlyLiked) {
      batch.delete(likeRef);
      batch.update(postRef, { likesCount: increment(-1) });
    } else {
      batch.set(likeRef, {
        userId,
        postId,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, { likesCount: increment(1) });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleCommunityPostPin(postId: string, pinned: boolean): Promise<void> {
  const path = `communityPosts/${postId}`;
  try {
    await updateDoc(doc(db, 'communityPosts', postId), {
      pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softDeleteCommunityPost(postId: string): Promise<void> {
  const path = `communityPosts/${postId}`;
  try {
    await updateDoc(doc(db, 'communityPosts', postId), {
      status: 'deleted',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribePostReplies(
  postId: string,
  callback: (replies: CommunityReply[]) => void
): () => void {
  const q = query(
    collection(db, 'communityPosts', postId, 'replies'),
    where('status', '==', 'published')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            replyId: String(data.replyId || d.id),
            postId: String(data.postId || postId),
            authorId: String(data.authorId || ''),
            profileId: String(data.profileId || data.authorId || ''),
            authorDisplayName: String(data.authorDisplayName || 'Community Member'),
            authorAvatarUrl: String(data.authorAvatarUrl || ''),
            body: String(data.body || ''),
            spoiler: Boolean(data.spoiler),
            status: (data.status as CommunityReply['status']) || 'published',
            replyToId: String(data.replyToId || ''),
            replyToAuthor: String(data.replyToAuthor || ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          } as CommunityReply;
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Post replies subscription error:', err);
    }
  );
}

export async function createPostReply(params: {
  postId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  body: string;
  spoiler: boolean;
  replyTo?: { replyId: string; authorDisplayName: string } | null;
}): Promise<void> {
  const cleanBody = params.body.trim().slice(0, 2000);
  if (!cleanBody) throw new Error('Write a reply before posting.');
  const replyId = makeId('rep');
  const path = `communityPosts/${params.postId}/replies/${replyId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communityPosts', params.postId, 'replies', replyId), {
      replyId,
      postId: params.postId,
      authorId: params.userId,
      profileId: params.userId,
      authorDisplayName: (params.displayName.trim() || 'Anime Fan').slice(0, 40),
      authorAvatarUrl: (params.avatarUrl || '').slice(0, 100000),
      body: cleanBody,
      spoiler: Boolean(params.spoiler),
      status: 'published',
      replyToId: params.replyTo?.replyId || '',
      replyToAuthor: (params.replyTo?.authorDisplayName || '').slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'communityPosts', params.postId), {
      repliesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function softDeletePostReply(postId: string, replyId: string): Promise<void> {
  const path = `communityPosts/${postId}/replies/${replyId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'communityPosts', postId, 'replies', replyId), {
      status: 'deleted',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'communityPosts', postId), {
      repliesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// 3. REAL-TIME 1-ON-1 USER CHAT
// ============================================================================

export function makeConversationId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

export function subscribeUserConversations(
  userId: string | null,
  callback: (conversations: ChatConversation[]) => void
): () => void {
  if (!userId) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'conversations'),
    where('participantIds', 'array-contains', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            conversationId: String(data.conversationId || d.id),
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.map(String)
              : [],
            lastMessageText: String(data.lastMessageText || ''),
            lastSenderId: String(data.lastSenderId || ''),
            unreadBy: Array.isArray(data.unreadBy) ? data.unreadBy.map(String) : [],
            lastMessageAtMs: toMillis(data.lastMessageAt),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          } as ChatConversation;
        })
        .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Conversations subscription error:', err);
    }
  );
}

export function subscribeConversationMessages(
  conversationId: string | null,
  userId: string | null,
  callback: (messages: ChatMessage[]) => void
): () => void {
  if (!conversationId || !userId) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    where('participantIds', 'array-contains', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            messageId: String(data.messageId || d.id),
            conversationId: String(data.conversationId || conversationId),
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.map(String)
              : [],
            senderId: String(data.senderId || ''),
            body: String(data.body || ''),
            sharedTitleId: String(data.sharedTitleId || ''),
            sharedTitleName: String(data.sharedTitleName || ''),
            sharedTitleCategory: String(data.sharedTitleCategory || ''),
            sharedTitlePoster: String(data.sharedTitlePoster || ''),
            createdAtMs: toMillis(data.createdAt),
          } as ChatMessage;
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      callback(list);
    },
    (err) => {
      console.warn('Messages subscription error:', err);
    }
  );
}

export async function sendDirectMessage(params: {
  senderId: string;
  recipientId: string;
  body: string;
  sharedTitle?: CatalogItem | null;
  allowStaffBypass?: boolean;
}): Promise<string> {
  if (!params.senderId || !params.recipientId || params.senderId === params.recipientId) {
    throw new Error('Choose another member to message.');
  }
  const cleanBody =
    params.body.trim().slice(0, 2000) ||
    (params.sharedTitle ? `Shared ${params.sharedTitle.name}` : '');
  if (!cleanBody) throw new Error('Write a message before sending.');

  const conversationId = makeConversationId(params.senderId, params.recipientId);
  const participantIds = [params.senderId, params.recipientId].sort();
  const messageId = makeId('msg');
  const convRef = doc(db, 'conversations', conversationId);
  const msgRef = doc(db, 'conversations', conversationId, 'messages', messageId);

  const preview = (
    params.sharedTitle && !params.body.trim()
      ? `Shared ${params.sharedTitle.category || 'title'}: ${params.sharedTitle.name}`
      : cleanBody
  ).slice(0, 300);

  try {
    const existingConv = await getDoc(convRef);
    if (existingConv.exists() && !params.allowStaffBypass) {
      const [followAB, followBA, staffSender, staffRecipient] = await Promise.all([
        getDoc(doc(db, 'follows', makeFollowId(params.senderId, params.recipientId))),
        getDoc(doc(db, 'follows', makeFollowId(params.recipientId, params.senderId))),
        getDoc(doc(db, 'staffDirectory', params.senderId)),
        getDoc(doc(db, 'staffDirectory', params.recipientId)),
      ]);
      const mutual = followAB.exists() && followBA.exists();
      const staffInvolved = staffSender.exists() || staffRecipient.exists();
      if (!mutual && !staffInvolved) {
        throw new Error('Direct messages require both users to follow each other.');
      }
    }

    const batch = writeBatch(db);
    if (!existingConv.exists()) {
      batch.set(convRef, {
        conversationId,
        participantIds,
        lastMessageText: preview,
        lastSenderId: params.senderId,
        unreadBy: [params.recipientId],
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(convRef, {
        lastMessageText: preview,
        lastSenderId: params.senderId,
        unreadBy: [params.recipientId],
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(msgRef, {
      messageId,
      conversationId,
      participantIds,
      senderId: params.senderId,
      body: cleanBody,
      sharedTitleId: params.sharedTitle?.titleId?.slice(0, 128) || '',
      sharedTitleName: params.sharedTitle?.name?.slice(0, 250) || '',
      sharedTitleCategory: params.sharedTitle?.category?.slice(0, 32) || '',
      sharedTitlePoster: params.sharedTitle?.poster?.slice(0, 1000) || '',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return conversationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${conversationId}/messages/${messageId}`);
  }
}

export async function markConversationRead(
  conversationId: string,
  userId: string
): Promise<void> {
  if (!conversationId || !userId) return;
  try {
    const convRef = doc(db, 'conversations', conversationId);
    const snap = await getDoc(convRef);
    if (!snap.exists()) return;
    const unread: string[] = Array.isArray(snap.data().unreadBy)
      ? snap.data().unreadBy.map(String)
      : [];
    if (!unread.includes(userId)) return;
    await updateDoc(convRef, {
      unreadBy: unread.filter((id) => id !== userId),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical read receipt update
  }
}
