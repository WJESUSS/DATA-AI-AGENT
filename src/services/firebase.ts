import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ThemeMode } from '../types/platform';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

type FirestoreSdk = typeof import('firebase/firestore');

interface FirestoreClient {
  sdk: FirestoreSdk;
  db: Firestore;
}

let firestoreClientPromise: Promise<FirestoreClient> | null = null;

function getFirestoreClient(): Promise<FirestoreClient> {
  if (!firestoreClientPromise) {
    firestoreClientPromise = import('firebase/firestore').then((sdk) => ({
      sdk,
      db: sdk.getFirestore(app, firebaseConfig.firestoreDatabaseId),
    }));
  }
  return firestoreClientPromise;
}

/**
 * Carrega antecipadamente o módulo firebase/firestore para que os dados da
 * nuvem (perfil, workspace items) não fiquem bloqueados no primeiro acesso.
 */
export function preloadFirestore(): void {
  void getFirestoreClient();
}

/**
 * Header Authorization com o ID Token da conta logada (vazio quando anônimo).
 * O backend usa o token para isolar os dados por uid.
 */
export async function getIdTokenHeader(forceRefresh = false): Promise<Record<string, string>> {
  const current = auth.currentUser;
  if (!current) return {};
  try {
    const token = await current.getIdToken(forceRefresh);
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    const { sdk, db } = await getFirestoreClient();
    await sdk.getDocFromServer(sdk.doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor, verifique a configuração do Firebase.');
      return false;
    }
    // Resposta permission-denied confirma que o servidor Firestore está acessível e protegendo dados
    return true;
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  organization: string;
  theme: ThemeMode;
  defaultChartType: 'area' | 'bar';
  autoSaveHistory: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CloudUserProfilePatch {
  displayName?: string;
  email?: string;
  role?: string;
  organization?: string;
  theme?: ThemeMode;
  defaultChartType?: 'area' | 'bar';
  autoSaveHistory?: boolean;
}

export type WorkspaceItemKind = 'analysis' | 'sql' | 'report' | 'dashboard' | 'activity';

export interface CloudWorkspaceItem {
  id: string;
  ownerId: string;
  kind: WorkspaceItemKind;
  title: string;
  summary: string;
  route: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudWorkspaceItemInput {
  id?: string;
  kind: WorkspaceItemKind;
  title: string;
  summary: string;
  route: string;
}

function clampString(value: string, min: number, max: number, fallback = ''): string {
  const trimmed = value.trim();
  if (trimmed.length < min) return fallback.slice(0, max);
  return trimmed.slice(0, max);
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `item-${Date.now()}`;
}

function timestampToIso(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export async function fetchUserProfile(uid: string): Promise<CloudUserProfile | null> {
  const safeUid = sanitizeDocId(uid);
  const path = `users/${safeUid}`;
  try {
    const { sdk, db } = await getFirestoreClient();
    const snap = await sdk.getDoc(sdk.doc(db, 'users', safeUid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid ?? safeUid),
      displayName: String(data.displayName ?? ''),
      email: String(data.email ?? ''),
      role: String(data.role ?? 'Analista de Dados'),
      organization: String(data.organization ?? ''),
      theme: data.theme === 'light' ? 'light' : 'dark',
      defaultChartType: data.defaultChartType === 'bar' ? 'bar' : 'area',
      autoSaveHistory: Boolean(data.autoSaveHistory),
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertUserProfile(
  user: User,
  patch: CloudUserProfilePatch,
  existing?: CloudUserProfile | null
): Promise<CloudUserProfile> {
  const safeUid = sanitizeDocId(user.uid);
  const path = `users/${safeUid}`;
  const { sdk, db } = await getFirestoreClient();
  const ref = sdk.doc(db, 'users', safeUid);

  const nextDisplayName = clampString(
    patch.displayName ?? existing?.displayName ?? user.displayName ?? 'Analista de Dados',
    1,
    120,
    'Analista de Dados'
  );
  const nextEmail = clampString(
    patch.email ?? existing?.email ?? user.email ?? '',
    3,
    200,
    'usuario@dataaiagent.local'
  );
  const nextRole = clampString(
    patch.role ?? existing?.role ?? 'Analista de Dados',
    1,
    80,
    'Analista de Dados'
  );
  const nextOrg = clampString(
    patch.organization ?? existing?.organization ?? 'Data AI Lab',
    0,
    120,
    ''
  );
  const nextTheme: ThemeMode = patch.theme ?? existing?.theme ?? 'dark';
  const nextChart: 'area' | 'bar' =
    patch.defaultChartType ?? existing?.defaultChartType ?? 'area';
  const nextAutoSave = patch.autoSaveHistory ?? existing?.autoSaveHistory ?? true;

  try {
    if (existing) {
      const unchanged =
        existing.displayName === nextDisplayName &&
        existing.email === nextEmail &&
        existing.role === nextRole &&
        existing.organization === nextOrg &&
        existing.theme === nextTheme &&
        existing.defaultChartType === nextChart &&
        existing.autoSaveHistory === nextAutoSave;

      if (unchanged) {
        return existing;
      }

      await sdk.updateDoc(ref, {
        displayName: nextDisplayName,
        email: nextEmail,
        role: nextRole,
        organization: nextOrg,
        theme: nextTheme,
        defaultChartType: nextChart,
        autoSaveHistory: nextAutoSave,
        updatedAt: sdk.serverTimestamp(),
      });

      return {
        ...existing,
        displayName: nextDisplayName,
        email: nextEmail,
        role: nextRole,
        organization: nextOrg,
        theme: nextTheme,
        defaultChartType: nextChart,
        autoSaveHistory: nextAutoSave,
        updatedAt: new Date().toISOString(),
      };
    }

    await sdk.setDoc(ref, {
      uid: safeUid,
      displayName: nextDisplayName,
      email: nextEmail,
      role: nextRole,
      organization: nextOrg,
      theme: nextTheme,
      defaultChartType: nextChart,
      autoSaveHistory: nextAutoSave,
      createdAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp(),
    });

    const nowIso = new Date().toISOString();
    return {
      uid: safeUid,
      displayName: nextDisplayName,
      email: nextEmail,
      role: nextRole,
      organization: nextOrg,
      theme: nextTheme,
      defaultChartType: nextChart,
      autoSaveHistory: nextAutoSave,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, existing ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function listWorkspaceItems(uid: string): Promise<CloudWorkspaceItem[]> {
  const safeUid = sanitizeDocId(uid);
  const path = `users/${safeUid}/workspaceItems`;
  try {
    const { sdk, db } = await getFirestoreClient();
    const q = sdk.query(
      sdk.collection(db, 'users', safeUid, 'workspaceItems'),
      sdk.where('ownerId', '==', safeUid),
      sdk.limit(50)
    );
    const snap = await sdk.getDocs(q);
    const items: CloudWorkspaceItem[] = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        ownerId: String(data.ownerId ?? safeUid),
        kind: (data.kind as WorkspaceItemKind) || 'activity',
        title: String(data.title ?? ''),
        summary: String(data.summary ?? ''),
        route: String(data.route ?? 'overview'),
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      };
    });
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWorkspaceItem(
  uid: string,
  input: CloudWorkspaceItemInput
): Promise<CloudWorkspaceItem> {
  const safeUid = sanitizeDocId(uid);
  const itemId = sanitizeDocId(
    input.id || `${input.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const path = `users/${safeUid}/workspaceItems/${itemId}`;
  const title = clampString(input.title, 1, 200, 'Registro');
  const summary = clampString(input.summary, 0, 2000, '');
  const route = clampString(input.route, 1, 40, 'overview');

  try {
    const { sdk, db } = await getFirestoreClient();
    await sdk.setDoc(sdk.doc(db, 'users', safeUid, 'workspaceItems', itemId), {
      ownerId: safeUid,
      kind: input.kind,
      title,
      summary,
      route,
      createdAt: sdk.serverTimestamp(),
      updatedAt: sdk.serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return {
      id: itemId,
      ownerId: safeUid,
      kind: input.kind,
      title,
      summary,
      route,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteWorkspaceItem(uid: string, itemId: string): Promise<void> {
  const safeUid = sanitizeDocId(uid);
  const safeItemId = sanitizeDocId(itemId);
  const path = `users/${safeUid}/workspaceItems/${safeItemId}`;
  try {
    const { sdk, db } = await getFirestoreClient();
    await sdk.deleteDoc(sdk.doc(db, 'users', safeUid, 'workspaceItems', safeItemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
