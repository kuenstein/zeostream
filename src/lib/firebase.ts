import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

function cleanEnvOverride(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return undefined;
  return trimmed;
}

function cleanFirestoreDatabaseIdOverride(value: unknown): string | undefined {
  const cleaned = cleanEnvOverride(value);
  if (!cleaned) return undefined;
  // Guard against Google Analytics Measurement IDs (e.g. G-XXXXXXXXXX) placed in VITE_FIREBASE_DATABASE_ID
  if (/^g-[a-z0-9]{6,14}$/i.test(cleaned)) {
    console.warn(
      `Ignoring invalid VITE_FIREBASE_DATABASE_ID "${cleaned}" (looks like a Google Analytics Measurement ID, not a Cloud Firestore database ID). Using "${defaultFirebaseConfig.firestoreDatabaseId}".`
    );
    return undefined;
  }
  const isValidFirestoreDbId =
    cleaned === '(default)' || /^[a-z][a-z0-9-]{2,62}$/.test(cleaned);
  if (!isValidFirestoreDbId) {
    console.warn(
      `Ignoring invalid VITE_FIREBASE_DATABASE_ID "${cleaned}". Using "${defaultFirebaseConfig.firestoreDatabaseId}".`
    );
    return undefined;
  }
  return cleaned;
}

const envApiKey = cleanEnvOverride(import.meta.env.VITE_FIREBASE_API_KEY);
const envAuthDomain = cleanEnvOverride(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
const envProjectId = cleanEnvOverride(import.meta.env.VITE_FIREBASE_PROJECT_ID);
const envStorageBucket = cleanEnvOverride(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);
const envMessagingSenderId = cleanEnvOverride(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);
const envAppId = cleanEnvOverride(import.meta.env.VITE_FIREBASE_APP_ID);
const envDatabaseId = cleanFirestoreDatabaseIdOverride(import.meta.env.VITE_FIREBASE_DATABASE_ID);

const firebaseConfig = {
  ...defaultFirebaseConfig,
  ...(envApiKey ? { apiKey: envApiKey } : {}),
  ...(envAuthDomain ? { authDomain: envAuthDomain } : {}),
  ...(envProjectId ? { projectId: envProjectId } : {}),
  ...(envStorageBucket ? { storageBucket: envStorageBucket } : {}),
  ...(envMessagingSenderId ? { messagingSenderId: envMessagingSenderId } : {}),
  ...(envAppId ? { appId: envAppId } : {}),
  ...(envDatabaseId ? { firestoreDatabaseId: envDatabaseId } : {}),
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
function createFirestoreClient() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 30 },
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = createFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

type RestCheckStatus = 'reachable' | 'misconfigured' | 'network-blocked';

async function verifyFirestoreRestEndpoint(): Promise<RestCheckStatus> {
  if (
    !firebaseConfig.projectId ||
    !firebaseConfig.apiKey ||
    !firebaseConfig.firestoreDatabaseId ||
    firebaseConfig.projectId === 'remixed-project-id'
  ) {
    return 'misconfigured';
  }
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/appConfig/branding?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (res.status === 200 || res.status === 403) {
      return 'reachable';
    }
    if (res.status === 404) {
      const text = await res.text();
      return text.includes('Document ') || text.includes('NOT_FOUND') ? 'reachable' : 'misconfigured';
    }
    if (res.status === 400) {
      return 'misconfigured';
    }
    return 'network-blocked';
  } catch {
    return 'network-blocked';
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

export async function ensureFirestoreNetwork(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore enable errors
  }
}

function getFirestoreDocBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('timestampValue' in v) return Date.parse(String(v.timestampValue)) || Date.now();
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return undefined;
}

export async function fetchFirestoreDocViaRest(
  collectionPath: string,
  docId: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  const baseUrl = `${getFirestoreDocBaseUrl()}/${collectionPath}/${encodeURIComponent(docId)}`;
  const url = idToken ? baseUrl : `${baseUrl}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetch(url, {
    ...(idToken ? { headers: { Authorization: `Bearer ${idToken}` } } : {}),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(errText || `Firestore REST GET failed (${res.status})`) as Error & {
      code?: string;
    };
    if (res.status === 403) err.code = 'permission-denied';
    throw err;
  }
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  const fields = json.fields || {};
  const out: Record<string, unknown> = {};
  for (const [k, fv] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(fv);
  }
  return out;
}

async function runFirestoreCommit(
  idToken: string,
  writes: Record<string, unknown>[]
): Promise<void> {
  const url = `${getFirestoreDocBaseUrl()}:commit`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const text = await res.text();
    let message = `Firestore REST commit failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string; status?: string } };
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
      if (
        res.status === 404 ||
        parsed?.error?.status === 'NOT_FOUND' ||
        parsed?.error?.status === 'FAILED_PRECONDITION'
      ) {
        const err = new Error(message) as Error & { code?: string };
        err.code = 'not-found';
        throw err;
      }
      if (res.status === 403 || parsed?.error?.status === 'PERMISSION_DENIED') {
        const err = new Error(message) as Error & { code?: string };
        err.code = 'permission-denied';
        throw err;
      }
    } catch (e) {
      if (e instanceof Error && (e as Error & { code?: string }).code) throw e;
    }
    throw new Error(message);
  }
}

export async function commitProfileCosmeticsViaRest(params: {
  uid: string;
  idToken: string;
  cosmetics: Record<string, string>;
  defaultDisplayName: string;
}): Promise<'updated' | 'created'> {
  const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/publicProfiles/${params.uid}`;
  try {
    await runFirestoreCommit(params.idToken, [
      {
        currentDocument: { exists: true },
        update: {
          name: docName,
          fields: {
            cosmetics: toFirestoreValue(params.cosmetics),
          },
        },
        updateMask: {
          fieldPaths: ['cosmetics'],
        },
        updateTransforms: [
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ]);
    return 'updated';
  } catch (err) {
    if ((err as { code?: string })?.code !== 'not-found') throw err;
    await runFirestoreCommit(params.idToken, [
      {
        currentDocument: { exists: false },
        update: {
          name: docName,
          fields: {
            profileId: toFirestoreValue(params.uid),
            ownerId: toFirestoreValue(params.uid),
            displayName: toFirestoreValue(params.defaultDisplayName),
            bio: toFirestoreValue(''),
            avatarUrl: toFirestoreValue(''),
            isPublic: toFirestoreValue(false),
            isHidden: toFirestoreValue(false),
            postingSuspended: toFirestoreValue(false),
            moderationNote: toFirestoreValue(''),
            cosmetics: toFirestoreValue(params.cosmetics),
          },
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ]);
    return 'created';
  }
}

export async function commitPublicProfileViaRest(params: {
  uid: string;
  idToken: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  isPublic: boolean;
}): Promise<'updated' | 'created'> {
  const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/publicProfiles/${params.uid}`;
  try {
    await runFirestoreCommit(params.idToken, [
      {
        currentDocument: { exists: true },
        update: {
          name: docName,
          fields: {
            displayName: toFirestoreValue(params.displayName),
            bio: toFirestoreValue(params.bio),
            avatarUrl: toFirestoreValue(params.avatarUrl),
            isPublic: toFirestoreValue(params.isPublic),
          },
        },
        updateMask: {
          fieldPaths: ['displayName', 'bio', 'avatarUrl', 'isPublic'],
        },
        updateTransforms: [
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ]);
    return 'updated';
  } catch (err) {
    if ((err as { code?: string })?.code !== 'not-found') throw err;
    await runFirestoreCommit(params.idToken, [
      {
        currentDocument: { exists: false },
        update: {
          name: docName,
          fields: {
            profileId: toFirestoreValue(params.uid),
            ownerId: toFirestoreValue(params.uid),
            displayName: toFirestoreValue(params.displayName),
            bio: toFirestoreValue(params.bio),
            avatarUrl: toFirestoreValue(params.avatarUrl),
            isPublic: toFirestoreValue(params.isPublic),
            isHidden: toFirestoreValue(false),
            postingSuspended: toFirestoreValue(false),
            moderationNote: toFirestoreValue(''),
          },
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ]);
    return 'created';
  }
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (
    !firebaseConfig.projectId ||
    !firebaseConfig.apiKey ||
    !firebaseConfig.firestoreDatabaseId ||
    firebaseConfig.projectId === 'remixed-project-id'
  ) {
    console.error('Please check your Firebase configuration.');
    return;
  }

  const delays = [0, 1500, 3000];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[i]));
    }
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const code = String((error as { code?: string })?.code || '').toLowerCase();
      const msg = (error instanceof Error ? error.message : '').toLowerCase();
      const isOfflineOrUnavailable =
        msg.includes('the client is offline') ||
        msg.includes('unavailable') ||
        code === 'unavailable';
      if (!isOfflineOrUnavailable) {
        return;
      }
    }
  }

  const restStatus = await verifyFirestoreRestEndpoint();
  if (restStatus === 'reachable') {
    await ensureFirestoreNetwork();
    return;
  }
  if (restStatus === 'misconfigured') {
    console.error('Please check your Firebase configuration.');
    return;
  }
  console.warn(
    'Cloud Firestore could not be reached from this browser session (check network, VPN, or content blockers).'
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void ensureFirestoreNetwork();
  });
}

void testConnection();
