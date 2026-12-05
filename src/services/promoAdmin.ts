import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';

export type PromoCategory = 'Anime' | 'TV Series' | 'Movies';

export interface PromoConfigDto {
  dashboardEnabled: boolean;
  emergencyStop: boolean;
  categories: PromoCategory[];
  intervalMinutes: number;
  cooldownDays: number;
  updatedAtMs: number;
  updatedBy: string;
}

export interface PromoCatalogEntryDto {
  contentId: string;
  title: string;
  category: PromoCategory;
  releaseYear: string;
  genres: string[];
  genresText: string;
  synopsis: string;
  rating: string | null;
  originalPosterUrl: string;
  destinationUrl: string;
  slug: string;
  promotionalImagePermissionStatus: string;
  requiredSourceAttribution: string;
  approved: boolean;
  blocked: boolean;
  lastPromotedAtMs: number | null;
  cooldownActive: boolean;
  cooldownEndsAt: string | null;
  reservedUntil: string | null;
}

export interface PromoHistoryEntryDto {
  historyId: string;
  titleId: string;
  title: string;
  category: PromoCategory;
  releaseYear: string;
  reservationId: string;
  facebookPostId: string;
  destinationUrl: string;
  sourceAttribution: string;
  publishedAtMs: number;
}

export interface PromoLogEntryDto {
  logId: string;
  action: string;
  level: 'info' | 'warn' | 'error';
  titleId: string;
  reservationId: string;
  message: string;
  step?: string;
  createdAtMs: number;
}

export interface PromoPreviewSampleDto {
  contentId: string;
  title: string;
  category: PromoCategory;
  originalPosterUrl: string;
  previewPosterUrl: string | null;
}

export interface PromoAdminOverviewResponse {
  success: boolean;
  envStatus: {
    promoEnabledEnv: boolean;
    secretsConfigured: boolean;
    isOperational: boolean;
    environment?: string;
    baseUrl: string;
    persistenceBackend: string;
    redisNamespace?: string;
    tmdbConfigured: boolean;
    logoAssetReady: boolean;
  };
  config: PromoConfigDto;
  rotationCursor: number;
  stats: {
    eligibleCount: number;
    totalCatalogCount: number;
    activeReservationsCount: number;
    publishedTotal: number;
    publishedLast24h: number;
    failedLogsCount: number;
  };
  catalog: PromoCatalogEntryDto[];
  history: PromoHistoryEntryDto[];
  logs: PromoLogEntryDto[];
  previewSamplesByCategory: PromoPreviewSampleDto[];
}

async function getOwnerIdToken(): Promise<string> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Owner authentication required.');
  }
  return current.getIdToken();
}

async function fetchPromoAdminJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getOwnerIdToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const rawText = await res.text();
  let parsed: (T & { success?: boolean; message?: string }) | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as T & { success?: boolean; message?: string };
    } catch {
      parsed = null;
    }
  }
  if (!res.ok || !parsed || parsed.success !== true) {
    throw new Error(parsed?.message || `Promotional admin request failed (${res.status}).`);
  }
  return parsed;
}

export async function fetchPromoAdminOverview(refresh = false): Promise<PromoAdminOverviewResponse> {
  const suffix = refresh ? '?refresh=1' : '';
  const data = await fetchPromoAdminJson<PromoAdminOverviewResponse>(`/api/promo/admin/overview${suffix}`);
  const cfg = data.config;
  const env = data.envStatus;
  const stats = data.stats;
  if (!cfg || !env || !stats) {
    throw new Error('Promotional overview response is missing required configuration data.');
  }
  return {
    ...data,
    config: {
      ...cfg,
      categories: Array.isArray(cfg.categories) && cfg.categories.length > 0
        ? cfg.categories
        : ['Anime', 'TV Series', 'Movies'],
    },
    catalog: Array.isArray(data.catalog) ? data.catalog : [],
    history: Array.isArray(data.history) ? data.history : [],
    logs: Array.isArray(data.logs) ? data.logs : [],
    previewSamplesByCategory: Array.isArray(data.previewSamplesByCategory)
      ? data.previewSamplesByCategory
      : [],
  };
}

function isNonProductionPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host !== 'www.zeoz.me' && host !== 'zeoz.me' && (host.endsWith('.vercel.app') || host === 'localhost' || host === '127.0.0.1');
}

export async function updatePromoAdminConfig(input: {
  dashboardEnabled?: boolean;
  emergencyStop?: boolean;
  categories?: PromoCategory[];
  intervalMinutes?: number;
  cooldownDays?: number;
}): Promise<PromoConfigDto> {
  const res = await fetchPromoAdminJson<{ success: boolean; config: PromoConfigDto }>(
    '/api/promo/admin/config',
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );

  // Mirror owner automation config cleanly to Firestore under strict isSuperAdmin rules (production host only)
  const uid = auth.currentUser?.uid;
  if (uid && !isNonProductionPreviewHost()) {
    try {
      await setDoc(doc(db, 'appConfig', 'promo'), {
        configId: 'promo',
        enabled: res.config.dashboardEnabled,
        emergencyStop: res.config.emergencyStop,
        categories: res.config.categories,
        intervalMinutes: res.config.intervalMinutes,
        cooldownDays: res.config.cooldownDays,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/promo');
    }
  }

  return res.config;
}

export async function triggerPromoEmergencyStop(): Promise<{ config: PromoConfigDto; released: number }> {
  const res = await fetchPromoAdminJson<{ success: boolean; config: PromoConfigDto; released: number }>(
    '/api/promo/admin/emergency-stop',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );

  const uid = auth.currentUser?.uid;
  if (uid && !isNonProductionPreviewHost()) {
    try {
      await setDoc(doc(db, 'appConfig', 'promo'), {
        configId: 'promo',
        enabled: res.config.dashboardEnabled,
        emergencyStop: true,
        categories: res.config.categories,
        intervalMinutes: res.config.intervalMinutes,
        cooldownDays: res.config.cooldownDays,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/promo');
    }
  }

  return { config: res.config, released: res.released };
}

export async function setPromoCatalogOverride(
  item: PromoCatalogEntryDto,
  nextApproved: boolean,
  nextBlocked: boolean
): Promise<void> {
  await fetchPromoAdminJson<{ success: boolean }>(
    '/api/promo/admin/catalog-override',
    {
      method: 'POST',
      body: JSON.stringify({
        titleId: item.contentId,
        approved: nextApproved,
        blocked: nextBlocked,
      }),
    }
  );

  const uid = auth.currentUser?.uid;
  if (uid && !isNonProductionPreviewHost()) {
    try {
      await setDoc(doc(db, 'promoCatalog', item.contentId), {
        titleId: item.contentId,
        title: item.title.slice(0, 250),
        category: item.category,
        releaseYear: item.releaseYear.slice(0, 16),
        originalPosterUrl: item.originalPosterUrl.slice(0, 1000),
        zeoUrl: item.destinationUrl.slice(0, 500),
        sourceAttribution: item.requiredSourceAttribution.slice(0, 300),
        promotionalPermissionStatus: nextBlocked ? 'blocked' : 'owner_approved',
        approved: nextBlocked ? false : nextApproved,
        blocked: nextBlocked,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `promoCatalog/${item.contentId}`);
    }
  }
}

export async function generatePromoPreviewPosterUrl(item: {
  contentId: string;
  category: PromoCategory;
  originalPosterUrl: string;
}): Promise<string> {
  const res = await fetchPromoAdminJson<{ success: boolean; previewPosterUrl: string }>(
    '/api/promo/admin/preview-poster',
    {
      method: 'POST',
      body: JSON.stringify({
        titleId: item.contentId,
        category: item.category,
        originalPosterUrl: item.originalPosterUrl,
      }),
    }
  );
  return res.previewPosterUrl;
}
