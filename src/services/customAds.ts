import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CustomAd,
  CustomAdFloatingPosition,
  CustomAdPlacement,
  CustomAdSideSlot,
  CustomAdTargetPages,
  CustomAdThemeTone,
} from '../types/anime';
import { makeId } from './firestoreData';

export interface CustomAdDraft {
  adId?: string;
  title: string;
  sponsorLabel: string;
  body: string;
  ctaLabel: string;
  targetUrl: string;
  openInNewTab: boolean;
  imageUrl: string;
  placement: CustomAdPlacement;
  floatingPosition: CustomAdFloatingPosition;
  targetPages: CustomAdTargetPages;
  themeTone: CustomAdThemeTone;
  accentColor: string;
  dismissible: boolean;
  hideForSubscribers: boolean;
  enabled: boolean;
  priority: number;
}

export const AD_PLACEMENT_OPTIONS: Array<{
  value: CustomAdPlacement;
  label: string;
  description: string;
}> = [
  {
    value: 'floating_corner',
    label: 'Floating Ad',
    description: 'Floats over the app corner across pages with minimize & close controls',
  },
  {
    value: 'side_floating',
    label: 'Side Floating Slots',
    description: '6 fixed side-gutter cards (left_1-3, right_1-3) visible on wide desktop screens',
  },
  {
    value: 'top_banner',
    label: 'Top App Banner',
    description: 'Slim horizontal banner bar directly beneath the main header',
  },
  {
    value: 'home_inline',
    label: 'Home Feed Banner',
    description: 'Editorial promo card placed inside the Home catalog shelves',
  },
  {
    value: 'watch_sidebar',
    label: 'Watch & Details Slot',
    description: 'Contextual sponsor card below the player and on Title Details',
  },
  {
    value: 'footer_banner',
    label: 'Footer Banner',
    description: 'Wide promotional banner anchored right above the page footer',
  },
];

export const AD_FLOATING_POSITION_OPTIONS: Array<{
  value: 'bottom_right' | 'bottom_left' | 'top_right';
  label: string;
}> = [
  { value: 'bottom_right', label: 'Bottom Right' },
  { value: 'bottom_left', label: 'Bottom Left' },
  { value: 'top_right', label: 'Top Right' },
];

export const SIDE_AD_SLOTS_LEFT: CustomAdSideSlot[] = ['left_1', 'left_2', 'left_3'];
export const SIDE_AD_SLOTS_RIGHT: CustomAdSideSlot[] = ['right_1', 'right_2', 'right_3'];

export const AD_SIDE_SLOT_OPTIONS: Array<{
  value: CustomAdSideSlot;
  label: string;
}> = [
  { value: 'left_1', label: 'Left 1 (Top)' },
  { value: 'left_2', label: 'Left 2 (Middle)' },
  { value: 'left_3', label: 'Left 3 (Bottom)' },
  { value: 'right_1', label: 'Right 1 (Top)' },
  { value: 'right_2', label: 'Right 2 (Middle)' },
  { value: 'right_3', label: 'Right 3 (Bottom)' },
];

export function isSideAdSlot(val: unknown): val is CustomAdSideSlot {
  return (
    val === 'left_1' ||
    val === 'left_2' ||
    val === 'left_3' ||
    val === 'right_1' ||
    val === 'right_2' ||
    val === 'right_3'
  );
}

export function isCornerFloatingPosition(
  val: unknown
): val is 'bottom_right' | 'bottom_left' | 'top_right' {
  return val === 'bottom_right' || val === 'bottom_left' || val === 'top_right';
}

export const AD_TARGET_PAGE_OPTIONS: Array<{
  value: CustomAdTargetPages;
  label: string;
}> = [
  { value: 'all', label: 'All App Pages' },
  { value: 'home', label: 'Home & Catalog' },
  { value: 'watch', label: 'Watch & Title Details' },
  { value: 'community', label: 'Community Forum' },
  { value: 'karaoke', label: 'Karaoke Room' },
];

export const AD_THEME_TONE_OPTIONS: Array<{
  value: CustomAdThemeTone;
  label: string;
}> = [
  { value: 'accent', label: 'Brand Accent' },
  { value: 'slate', label: 'Obsidian Slate' },
  { value: 'warm', label: 'Warm Amber' },
  { value: 'emerald', label: 'Emerald Mint' },
];

export const DEFAULT_CUSTOM_AD_DRAFT: CustomAdDraft = {
  title: '',
  sponsorLabel: 'Sponsored',
  body: '',
  ctaLabel: 'Learn More',
  targetUrl: '',
  openInNewTab: true,
  imageUrl: '',
  placement: 'floating_corner',
  floatingPosition: 'bottom_right',
  targetPages: 'all',
  themeTone: 'accent',
  accentColor: '#7C5CFF',
  dismissible: true,
  hideForSubscribers: false,
  enabled: true,
  priority: 10,
};

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return Date.now();
}

export function isValidHexColor(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function sanitizeAdTargetUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, 2000);
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\//i, (m) => m.toLowerCase());
  }
  if (trimmed === '/' || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return '';
  }
  // Auto-prefix https:// if user pasted a domain like "shopee.ph/..." or "www.amazon.com/..."
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`.slice(0, 2000);
  }
  return '';
}

export interface InspectedProductMetadata {
  targetUrl: string;
  title: string;
  description: string;
  imageUrl: string;
  sponsorLabel: string;
  ctaLabel: string;
  priceText: string;
}

export interface InspectProductResponse {
  partial: boolean;
  message: string;
  product: InspectedProductMetadata;
}

export async function inspectProductHyperlink(rawUrl: string): Promise<InspectProductResponse> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email !== 'kuenstein@gmail.com') {
    throw new Error('Only a verified Admin can fetch product info.');
  }
  const token = await user.getIdToken();
  const resp = await fetch('/api/ads/inspect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ url: rawUrl.trim() }),
  });
  const data = (await resp.json().catch(() => null)) as
    | ({ success?: boolean; message?: string; partial?: boolean; product?: InspectedProductMetadata })
    | null;
  if (!resp.ok || !data?.success || !data.product) {
    throw new Error(data?.message || 'Could not inspect product hyperlink.');
  }
  return {
    partial: Boolean(data.partial),
    message: data.message || 'Product metadata loaded.',
    product: data.product,
  };
}

export function sanitizeAdImageUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, 200000);
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function isExternalHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function normalizeCustomAd(raw: Record<string, unknown>, id: string): CustomAd {
  const placement: CustomAdPlacement =
    raw.placement === 'side_floating' ||
    raw.placement === 'top_banner' ||
    raw.placement === 'home_inline' ||
    raw.placement === 'watch_sidebar' ||
    raw.placement === 'footer_banner'
      ? raw.placement
      : 'floating_corner';

  const floatingPosition: CustomAdFloatingPosition =
    placement === 'side_floating'
      ? isSideAdSlot(raw.floatingPosition)
        ? raw.floatingPosition
        : 'left_1'
      : isCornerFloatingPosition(raw.floatingPosition)
        ? raw.floatingPosition
        : 'bottom_right';

  const targetPages: CustomAdTargetPages =
    raw.targetPages === 'home' ||
    raw.targetPages === 'watch' ||
    raw.targetPages === 'community' ||
    raw.targetPages === 'karaoke'
      ? raw.targetPages
      : 'all';

  const themeTone: CustomAdThemeTone =
    raw.themeTone === 'slate' || raw.themeTone === 'warm' || raw.themeTone === 'emerald'
      ? raw.themeTone
      : 'accent';

  const rawAccent = typeof raw.accentColor === 'string' ? raw.accentColor.trim() : '';
  const accentColor = isValidHexColor(rawAccent) ? rawAccent : '#7C5CFF';

  const rawPriority = typeof raw.priority === 'number' && Number.isFinite(raw.priority)
    ? Math.max(0, Math.min(999, Math.round(raw.priority)))
    : 10;

  return {
    adId: typeof raw.adId === 'string' && raw.adId ? raw.adId : id,
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : 'Featured Offer',
    sponsorLabel:
      typeof raw.sponsorLabel === 'string' ? raw.sponsorLabel.trim().slice(0, 32) : 'Sponsored',
    body: typeof raw.body === 'string' ? raw.body.trim().slice(0, 240) : '',
    ctaLabel: typeof raw.ctaLabel === 'string' ? raw.ctaLabel.trim().slice(0, 32) : '',
    targetUrl: typeof raw.targetUrl === 'string' ? sanitizeAdTargetUrl(raw.targetUrl) : '',
    openInNewTab: typeof raw.openInNewTab === 'boolean' ? raw.openInNewTab : true,
    imageUrl: typeof raw.imageUrl === 'string' ? sanitizeAdImageUrl(raw.imageUrl) : '',
    placement,
    floatingPosition,
    targetPages,
    themeTone,
    accentColor,
    dismissible: typeof raw.dismissible === 'boolean' ? raw.dismissible : true,
    hideForSubscribers:
      typeof raw.hideForSubscribers === 'boolean' ? raw.hideForSubscribers : false,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : false,
    priority: rawPriority,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'owner',
    createdAtMs: toMillis(raw.createdAt),
    updatedAtMs: toMillis(raw.updatedAt),
  };
}

export function sortCustomAds(ads: CustomAd[]): CustomAd[] {
  return [...ads].sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    return b.updatedAtMs - a.updatedAtMs;
  });
}

export function doesAdMatchRoute(ad: CustomAd, pathname: string): boolean {
  // Never overlay user-facing ads inside owner/admin governance consoles
  if (
    pathname.startsWith('/ads_dashboard') ||
    pathname.startsWith('/owner_dashboard') ||
    pathname.startsWith('/rebrand') ||
    pathname.startsWith('/admin_branding')
  ) {
    return false;
  }

  if (ad.targetPages === 'all') return true;
  if (ad.targetPages === 'home') return pathname === '/';
  if (ad.targetPages === 'watch') {
    return pathname.startsWith('/watch/') || pathname.startsWith('/title/');
  }
  if (ad.targetPages === 'community') return pathname.startsWith('/community');
  if (ad.targetPages === 'karaoke') return pathname.startsWith('/karaoke');
  return true;
}

export function compressAdImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file (PNG, JPG, WebP, or GIF).'));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      reject(new Error('Image must be under 6 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      // Keep small animated GIFs intact if they already fit under Firestore limit
      if (file.type === 'image/gif' && rawDataUrl.length <= 185000) {
        resolve(rawDataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const maxWidth = 720;
        const maxHeight = 405;
        let targetWidth = img.width || 640;
        let targetHeight = img.height || 360;
        const ratio = Math.min(1, maxWidth / targetWidth, maxHeight / targetHeight);
        targetWidth = Math.max(1, Math.round(targetWidth * ratio));
        targetHeight = Math.max(1, Math.round(targetHeight * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        let quality = 0.84;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 180000 && quality > 0.35) {
          quality -= 0.12;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        if (out.length > 190000) {
          reject(new Error('Compressed image exceeded size limit. Please use a smaller image or HTTPS URL.'));
          return;
        }
        resolve(out);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function subscribeActiveCustomAds(
  callback: (ads: CustomAd[]) => void,
  onReady?: () => void
): () => void {
  const q = query(collection(db, 'customAds'), where('enabled', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeCustomAd(d.data() as Record<string, unknown>, d.id)
      );
      callback(sortCustomAds(list));
      onReady?.();
    },
    (err) => {
      console.warn('Could not subscribe to customAds:', err);
      onReady?.();
    }
  );
}

export function subscribeAllCustomAdsForOwner(
  callback: (ads: CustomAd[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const colRef = collection(db, 'customAds');
  return onSnapshot(
    colRef,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeCustomAd(d.data() as Record<string, unknown>, d.id)
      );
      callback(sortCustomAds(list));
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function saveCustomAd(draft: CustomAdDraft, isExisting = false): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email !== 'kuenstein@gmail.com') {
    throw new Error('Only a verified Admin can manage custom ads.');
  }

  const cleanTitle = draft.title.trim().slice(0, 80);
  if (!cleanTitle) {
    throw new Error('Ad headline is required.');
  }

  const rawTarget = draft.targetUrl.trim();
  const cleanTarget = sanitizeAdTargetUrl(rawTarget);
  if (rawTarget && !cleanTarget) {
    throw new Error('Destination link must be a valid web link (https://...) or internal route (/account?tab=store).');
  }
  if (draft.placement === 'side_floating' && rawTarget && !isExternalHttpUrl(cleanTarget)) {
    throw new Error('Side Floating Slots allow external http:// or https:// links only.');
  }

  const rawImg = draft.imageUrl.trim();
  const cleanImg = sanitizeAdImageUrl(rawImg);
  if (rawImg && !cleanImg) {
    throw new Error('Image URL must be https://, http://, /..., or an uploaded image.');
  }

  const cleanAccent = isValidHexColor(draft.accentColor)
    ? draft.accentColor.trim()
    : '#7C5CFF';

  const adId = draft.adId && /^[a-zA-Z0-9_-]+$/.test(draft.adId) ? draft.adId : makeId('ad');
  const priority = Number.isFinite(draft.priority)
    ? Math.max(0, Math.min(999, Math.round(draft.priority)))
    : 10;

  const resolvedFloatingPosition: CustomAdFloatingPosition =
    draft.placement === 'side_floating'
      ? isSideAdSlot(draft.floatingPosition)
        ? draft.floatingPosition
        : 'left_1'
      : isCornerFloatingPosition(draft.floatingPosition)
        ? draft.floatingPosition
        : 'bottom_right';

  const ref = doc(db, 'customAds', adId);
  const path = `customAds/${adId}`;

  const sharedFields = {
    title: cleanTitle,
    sponsorLabel: draft.sponsorLabel.trim().slice(0, 32),
    body: draft.body.trim().slice(0, 240),
    ctaLabel: draft.ctaLabel.trim().slice(0, 32),
    targetUrl: cleanTarget,
    openInNewTab: draft.placement === 'side_floating' ? true : Boolean(draft.openInNewTab),
    imageUrl: cleanImg,
    placement: draft.placement,
    floatingPosition: resolvedFloatingPosition,
    targetPages: draft.targetPages,
    themeTone: draft.themeTone,
    accentColor: cleanAccent,
    dismissible: Boolean(draft.dismissible),
    hideForSubscribers: Boolean(draft.hideForSubscribers),
    enabled: Boolean(draft.enabled),
    priority,
    updatedBy: user.uid,
    updatedAt: serverTimestamp(),
  };

  try {
    if (isExisting) {
      await updateDoc(ref, sharedFields);
    } else {
      await setDoc(ref, {
        adId,
        ...sharedFields,
        createdAt: serverTimestamp(),
      });
    }
    return adId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return adId;
  }
}

export async function toggleCustomAdEnabled(adId: string, enabled: boolean): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email !== 'kuenstein@gmail.com') {
    throw new Error('Only a verified Admin can toggle custom ads.');
  }
  const path = `customAds/${adId}`;
  try {
    await updateDoc(doc(db, 'customAds', adId), {
      enabled: Boolean(enabled),
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomAd(adId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email !== 'kuenstein@gmail.com') {
    throw new Error('Only a verified Admin can delete custom ads.');
  }
  const path = `customAds/${adId}`;
  try {
    await deleteDoc(doc(db, 'customAds', adId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
