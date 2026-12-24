import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  setDoc,
  terminate,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  SEED_ALL_DOCUMENTS,
  SEED_BATCHES,
  SEED_BRANCHES,
  SEED_CASH_MOVEMENTS,
  SEED_CATEGORIES,
  SEED_ENTITIES,
  SEED_HELD_ORDERS,
  SEED_PRODUCTS,
  SEED_PROMOTIONS,
  SEED_SETTINGS,
  SEED_STAFF,
  SEED_STORES,
  SEED_Z_REPORTS,
} from '../data/seedData';
import type {
  AIConfig,
  AIQuotaHistoryEntry,
  AroniumDocument,
  AttendanceRecord,
  AuditLogEntry,
  Branch,
  CashMovement,
  Category,
  ClientFirebaseConfig,
  CreditLedgerEntry,
  DocumentLineItem,
  DocumentType,
  Entity,
  ExpenseRecord,
  HeldOrder,
  LicenseAuditLog,
  LicenseStatus,
  PaymentSplit,
  Product,
  ProductBatch,
  Promotion,
  RegisteredDevice,
  StaffMember,
  StoreSettings,
  StoreTenant,
  ZReportArchive,
} from '../types/pos';
import { normalizeAIConfig } from '../utils/aiImportEngine';
import {
  deductBatchesFEFO,
  formatDocumentNumber,
  getNextDocumentSequence,
  roundMoney,
  roundWeight,
} from '../utils/posEngine';

// ============================================================================
// 1. MASTER FIREBASE CONFIGURATION (SUPERADMIN & LICENSING ONLY)
// ============================================================================
export const masterFirebaseConfig = {
  apiKey:
    (import.meta.env.VITE_MASTER_FIREBASE_API_KEY as string | undefined) ||
    'AIzaSyCIOq7jMwg0C3a5SWH0us3JIwflB0JApA4',
  authDomain:
    (import.meta.env.VITE_MASTER_FIREBASE_AUTH_DOMAIN as string | undefined) ||
    'grafinopos.firebaseapp.com',
  projectId:
    (import.meta.env.VITE_MASTER_FIREBASE_PROJECT_ID as string | undefined) ||
    'grafinopos',
  storageBucket:
    (import.meta.env.VITE_MASTER_FIREBASE_STORAGE_BUCKET as string | undefined) ||
    'grafinopos.firebasestorage.app',
  messagingSenderId:
    (import.meta.env.VITE_MASTER_FIREBASE_MESSAGING_SENDER_ID as string | undefined) ||
    '791236818536',
  appId:
    (import.meta.env.VITE_MASTER_FIREBASE_APP_ID as string | undefined) ||
    '1:791236818536:web:72df9839ddb80463856ddd',
};

export const isMasterFirebaseConfigured = Boolean(
  masterFirebaseConfig.apiKey &&
    masterFirebaseConfig.projectId &&
    masterFirebaseConfig.authDomain &&
    masterFirebaseConfig.appId
);

// Preserve legacy export name for backwards compatibility
export const isFirebaseConfigured = isMasterFirebaseConfigured;

function createFirestoreWithCache(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    try {
      return initializeFirestore(firebaseApp, {
        localCache: persistentLocalCache(),
      });
    } catch {
      return getFirestore(firebaseApp);
    }
  }
}

let masterApp: FirebaseApp | null = null;
let masterAuth: Auth | null = null;
let masterDb: Firestore | null = null;

if (isMasterFirebaseConfigured) {
  try {
    const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
    masterApp = existingDefault ?? initializeApp(masterFirebaseConfig);
    masterAuth = getAuth(masterApp);
    masterDb = createFirestoreWithCache(masterApp);
  } catch (err) {
    console.warn('Grafino POS Master Firebase initialization warning:', err);
    masterApp = null;
    masterAuth = null;
    masterDb = null;
  }
}

export { masterApp, masterAuth, masterDb };
// Backwards-compatible aliases
export { masterApp as app, masterAuth as auth, masterDb as db };

// ============================================================================
// 2. DYNAMIC CLIENT FIREBASE INITIALIZER (100% OF OPERATIONAL SHOP DATA)
// ============================================================================
export const CLIENT_APP_NAME = 'client-pos';
const CLIENT_SHOP_CODE_KEY = 'grafino_pos_active_shop_code';
const CLIENT_CONFIG_STORAGE_KEY = 'grafino_pos_client_firebase_config';
const CLIENT_SHOP_META_STORAGE_KEY = 'grafino_pos_active_shop_meta';

export let clientApp: FirebaseApp | null = null;
export let clientDb: Firestore | null = null;
export let clientAuth: Auth | null = null;
let activeClientProjectId: string | null = null;

export function getClientApp(): FirebaseApp | null {
  return clientApp;
}

export function getClientDb(): Firestore | null {
  return clientDb;
}

export function getClientAuth(): Auth | null {
  return clientAuth;
}

export function getActiveClientProjectId(): string | null {
  return activeClientProjectId;
}

export function isClientFirebaseConnected(): boolean {
  return Boolean(clientApp && clientDb);
}

export interface SavedClientBinding {
  shopCode: string;
  clientConfig: ClientFirebaseConfig | null;
  shopMeta?: StoreTenant | null;
}

export function saveClientBinding(
  shopCode: string,
  clientConfig: ClientFirebaseConfig | null,
  shopMeta?: StoreTenant | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const cleanCode = normalizeShopCode(shopCode);
    window.localStorage.setItem(CLIENT_SHOP_CODE_KEY, cleanCode);
    if (clientConfig) {
      window.localStorage.setItem(CLIENT_CONFIG_STORAGE_KEY, JSON.stringify(clientConfig));
    } else {
      window.localStorage.removeItem(CLIENT_CONFIG_STORAGE_KEY);
    }
    if (shopMeta) {
      window.localStorage.setItem(CLIENT_SHOP_META_STORAGE_KEY, JSON.stringify(shopMeta));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getSavedClientBinding(): SavedClientBinding | null {
  if (typeof window === 'undefined') return null;
  try {
    const shopCode = window.localStorage.getItem(CLIENT_SHOP_CODE_KEY);
    if (!shopCode || !shopCode.trim()) return null;
    const rawConfig = window.localStorage.getItem(CLIENT_CONFIG_STORAGE_KEY);
    const rawMeta = window.localStorage.getItem(CLIENT_SHOP_META_STORAGE_KEY);
    const clientConfig = rawConfig ? (JSON.parse(rawConfig) as ClientFirebaseConfig) : null;
    const shopMeta = rawMeta ? (JSON.parse(rawMeta) as StoreTenant) : null;
    return {
      shopCode: normalizeShopCode(shopCode),
      clientConfig,
      shopMeta,
    };
  } catch {
    return null;
  }
}

export const LICENSE_OFFLINE_GRACE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
export const LICENSE_CLOCK_SKEW_TOLERANCE_MS = 60_000; // 60 seconds
export const LICENSE_LAST_ONLINE_VERIFIED_KEY = 'lastOnlineVerifiedAt';
export const LICENSE_LAST_SEEN_KEY = 'lastSeenAt';
export const LICENSE_INTERNET_REQUIRED_MESSAGE =
  'Internet connection required to verify license';

export interface LicenseVerificationTimestamps {
  lastOnlineVerifiedAt: number | null;
  lastSeenAt: number | null;
}

export interface OfflineLicensePolicyResult {
  ok: boolean;
  locked: boolean;
  code?: 'missing_verification' | 'offline_expired' | 'clock_rollback';
  reason?: string;
}

export function getLicenseVerificationTimestamps(): LicenseVerificationTimestamps {
  if (typeof window === 'undefined') {
    return { lastOnlineVerifiedAt: null, lastSeenAt: null };
  }
  try {
    const rawVerified = window.localStorage.getItem(LICENSE_LAST_ONLINE_VERIFIED_KEY);
    const rawSeen = window.localStorage.getItem(LICENSE_LAST_SEEN_KEY);
    const parsedVerified = rawVerified !== null ? Number(rawVerified) : Number.NaN;
    const parsedSeen = rawSeen !== null ? Number(rawSeen) : Number.NaN;
    return {
      lastOnlineVerifiedAt:
        Number.isFinite(parsedVerified) && parsedVerified > 0 ? parsedVerified : null,
      lastSeenAt: Number.isFinite(parsedSeen) && parsedSeen > 0 ? parsedSeen : null,
    };
  } catch {
    return { lastOnlineVerifiedAt: null, lastSeenAt: null };
  }
}

export function recordLicenseOnlineVerified(nowMs: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    const safeNow = Math.floor(nowMs);
    window.localStorage.setItem(LICENSE_LAST_ONLINE_VERIFIED_KEY, String(safeNow));
    window.localStorage.setItem(LICENSE_LAST_SEEN_KEY, String(safeNow));
  } catch {
    // Ignore storage errors
  }
}

export function touchLicenseLastSeen(nowMs: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    const safeNow = Math.floor(nowMs);
    const { lastSeenAt } = getLicenseVerificationTimestamps();
    if (lastSeenAt === null || safeNow > lastSeenAt) {
      window.localStorage.setItem(LICENSE_LAST_SEEN_KEY, String(safeNow));
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearLicenseVerificationTimestamps(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LICENSE_LAST_ONLINE_VERIFIED_KEY);
    window.localStorage.removeItem(LICENSE_LAST_SEEN_KEY);
  } catch {
    // Ignore
  }
}

export function checkOfflineLicensePolicy(
  nowMs: number = Date.now()
): OfflineLicensePolicyResult {
  const { lastOnlineVerifiedAt, lastSeenAt } = getLicenseVerificationTimestamps();

  if (lastOnlineVerifiedAt === null) {
    return {
      ok: false,
      locked: true,
      code: 'missing_verification',
      reason: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. Connect to the internet to verify this terminal against the licensing server.`,
    };
  }

  if (lastSeenAt !== null && nowMs < lastSeenAt - LICENSE_CLOCK_SKEW_TOLERANCE_MS) {
    return {
      ok: false,
      locked: true,
      code: 'clock_rollback',
      reason: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. System clock moved backwards — restore the device date/time and reconnect online to verify your license.`,
    };
  }

  if (nowMs - lastOnlineVerifiedAt > LICENSE_OFFLINE_GRACE_MS) {
    return {
      ok: false,
      locked: true,
      code: 'offline_expired',
      reason: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. This terminal has been offline for more than 3 days.`,
    };
  }

  touchLicenseLastSeen(nowMs);
  return { ok: true, locked: false };
}

export function clearClientBinding(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CLIENT_SHOP_CODE_KEY);
    window.localStorage.removeItem(CLIENT_CONFIG_STORAGE_KEY);
    window.localStorage.removeItem(CLIENT_SHOP_META_STORAGE_KEY);
    clearLicenseVerificationTimestamps();
  } catch {
    // Ignore
  }
}

/**
 * Validates and normalizes a client's Firebase config JSON (also accepts pasted
 * JS snippets like `const firebaseConfig = { apiKey: "...", ... };`).
 */
export function parseClientFirebaseConfigJson(rawInput: string): {
  ok: boolean;
  config?: ClientFirebaseConfig;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste the client Firebase config JSON first.' };
  }

  let candidate = trimmed;
  // Allow pasting directly from Firebase Console SDK snippet
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidate = candidate.slice(firstBrace, lastBrace + 1);
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    // Try normalizing unquoted JS keys / single quotes / trailing commas
    try {
      const jsonified = candidate
        .replace(/\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(['"])?([a-zA-Z0-9_]+)(['"])?\s*:/g, '"$2":')
        .replace(/'([^']*)'/g, '"$1"')
        .replace(/,\s*([}\]])/g, '$1');
      parsed = JSON.parse(jsonified) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: 'Invalid JSON format. Paste a valid firebaseConfig JSON object with apiKey, authDomain, projectId, and appId.',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Firebase config must be a JSON object.' };
  }

  const requiredKeys: Array<keyof ClientFirebaseConfig> = [
    'apiKey',
    'authDomain',
    'projectId',
    'appId',
  ];
  const missing = requiredKeys.filter(
    (k) => typeof parsed![k] !== 'string' || !String(parsed![k]).trim()
  );
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required Firebase config fields: ${missing.join(', ')}`,
    };
  }

  const config: ClientFirebaseConfig = {
    apiKey: String(parsed.apiKey).trim(),
    authDomain: String(parsed.authDomain).trim(),
    projectId: String(parsed.projectId).trim(),
    storageBucket:
      typeof parsed.storageBucket === 'string' && parsed.storageBucket.trim()
        ? parsed.storageBucket.trim()
        : undefined,
    messagingSenderId:
      typeof parsed.messagingSenderId === 'string' && parsed.messagingSenderId.trim()
        ? parsed.messagingSenderId.trim()
        : undefined,
    appId: String(parsed.appId).trim(),
    measurementId:
      typeof parsed.measurementId === 'string' && parsed.measurementId.trim()
        ? parsed.measurementId.trim()
        : undefined,
  };

  return { ok: true, config };
}

/**
 * Dynamically initializes the named 'client-pos' Firebase app for the connected shop.
 * If 'client-pos' already exists (e.g. when switching shops), cleanly deletes and re-initializes it.
 * Also persists shopCode & clientConfig in localStorage when shopCode is provided.
 */
export async function initClientFirebase(
  clientConfig: ClientFirebaseConfig,
  shopCode?: string,
  shopMeta?: StoreTenant | null
): Promise<{
  clientApp: FirebaseApp;
  clientDb: Firestore;
  clientAuth: Auth;
}> {
  // Reuse active app if already initialized with identical projectId + apiKey
  const existing = getApps().find((a) => a.name === CLIENT_APP_NAME);
  if (
    existing &&
    clientApp === existing &&
    clientDb &&
    clientAuth &&
    activeClientProjectId === clientConfig.projectId &&
    existing.options.apiKey === clientConfig.apiKey
  ) {
    if (shopCode) {
      saveClientBinding(shopCode, clientConfig, shopMeta);
    }
    return { clientApp, clientDb, clientAuth };
  }

  if (existing) {
    try {
      await deleteApp(existing);
    } catch (err) {
      console.warn('Warning deleting previous client-pos Firebase app:', err);
    }
    clientApp = null;
    clientDb = null;
    clientAuth = null;
    activeClientProjectId = null;
  }

  const nextApp = initializeApp(clientConfig, CLIENT_APP_NAME);
  const nextAuth = getAuth(nextApp);
  const nextDb = createFirestoreWithCache(nextApp);

  // Sign in anonymously on the client project when enabled (allows secure request.auth != null client rules)
  try {
    if (!nextAuth.currentUser) {
      await signInAnonymously(nextAuth);
    }
  } catch {
    // Non-fatal: client project may use custom rules or Email/Password auth
  }

  clientApp = nextApp;
  clientAuth = nextAuth;
  clientDb = nextDb;
  activeClientProjectId = clientConfig.projectId;

  if (shopCode) {
    saveClientBinding(shopCode, clientConfig, shopMeta);
  }

  return { clientApp: nextApp, clientDb: nextDb, clientAuth: nextAuth };
}

export async function disconnectClientFirebase(clearSaved = false): Promise<void> {
  const existing = getApps().find((a) => a.name === CLIENT_APP_NAME);
  if (existing) {
    try {
      await deleteApp(existing);
    } catch {
      // ignore
    }
  }
  clientApp = null;
  clientDb = null;
  clientAuth = null;
  activeClientProjectId = null;
  if (clearSaved) {
    clearClientBinding();
  }
}

const TERMINAL_SESSION_STORAGE_KEYS = [
  'shopCode',
  'clientFirebaseConfig',
  'grafino_pos_active_cashier',
  'grafino_pos_active_staff',
  'grafino_pos_staff_session',
  'grafino_pos_pin_session',
  'activeStaff',
  'activeCashier',
  'pinSession',
];

/**
 * Cleanly terminates and deletes the named 'client-pos' Firebase app and clears
 * shopCode, clientFirebaseConfig, lastOnlineVerifiedAt, and active staff/PIN session keys
 * from localStorage.
 */
export async function unbindClientTerminal(): Promise<void> {
  const prevBinding = getSavedClientBinding();

  if (clientDb) {
    try {
      await terminate(clientDb);
    } catch {
      // Ignore if Firestore instance was already terminated
    }
  }

  const existing = getApps().find((a) => a.name === CLIENT_APP_NAME);
  if (existing) {
    try {
      await deleteApp(existing);
    } catch {
      // Ignore cleanup errors
    }
  }

  clientApp = null;
  clientDb = null;
  clientAuth = null;
  activeClientProjectId = null;

  clearClientBinding();

  if (prevBinding?.shopCode) {
    clearLocalAIUsedFloor(prevBinding.shopCode);
  }

  if (typeof window !== 'undefined') {
    try {
      for (const key of TERMINAL_SESSION_STORAGE_KEYS) {
        window.localStorage.removeItem(key);
        window.sessionStorage?.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

/**
 * Verifies live Firestore connectivity for a client's Firebase config before saving in SuperAdmin.
 */
export async function testClientFirebaseConnection(
  clientConfig: ClientFirebaseConfig
): Promise<{ ok: boolean; message: string }> {
  const tempName = `client-test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let tempApp: FirebaseApp | null = null;
  try {
    tempApp = initializeApp(clientConfig, tempName);
    const tempAuth = getAuth(tempApp);
    try {
      await signInAnonymously(tempAuth);
    } catch {
      // Proceed to test Firestore even if Anonymous Auth is disabled
    }
    const tempDb = getFirestore(tempApp);

    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Connection timed out after 8 seconds.')), 8000)
    );
    await Promise.race([
      getDocs(query(collection(tempDb, 'settings'), limit(1))),
      timeoutPromise,
    ]);

    return {
      ok: true,
      message: `Connected to Firestore project "${clientConfig.projectId}" successfully.`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/permission-denied|Missing or insufficient permissions/i.test(rawMsg)) {
      return {
        ok: false,
        message: `Reached project "${clientConfig.projectId}", but Firestore rules denied access. Publish firestore.client.rules and enable Anonymous Auth on this client project.`,
      };
    }
    if (/not-found|does not exist|database/i.test(rawMsg)) {
      return {
        ok: false,
        message: `Project "${clientConfig.projectId}" has no Firestore database created yet. Create a Firestore Database in Firebase Console first.`,
      };
    }
    return {
      ok: false,
      message: `Connection failed for "${clientConfig.projectId}": ${rawMsg}`,
    };
  } finally {
    if (tempApp) {
      try {
        await deleteApp(tempApp);
      } catch {
        // ignore cleanup error
      }
    }
  }
}

// ============================================================================
// 3. MASTER AUTH HELPERS (SUPERADMIN LOGIN)
// ============================================================================
export async function signInAdminWithEmail(email: string, password: string): Promise<User> {
  if (!masterAuth) {
    throw new Error('Master Firebase Auth is not initialized.');
  }
  const credential = await signInWithEmailAndPassword(masterAuth, email.trim(), password);
  return credential.user;
}

export async function signOutAdmin(): Promise<void> {
  if (masterAuth?.currentUser) {
    await signOut(masterAuth);
  }
}

/**
 * Ensures the terminal has a signed-in Firebase Auth session on the Master project
 * (anonymous auth when not already signed in as Super Admin) so tightened
 * `isSignedIn()` Master Firestore rules succeed for Shop Code verification.
 */
async function ensureMasterAuthSession(): Promise<void> {
  if (!masterAuth || masterAuth.currentUser) return;
  try {
    await signInAnonymously(masterAuth);
  } catch {
    // Non-fatal if Anonymous Auth is disabled on Master project
  }
}

async function ensureClientAuthSession(): Promise<void> {
  if (!clientAuth || clientAuth.currentUser) return;
  try {
    await signInAnonymously(clientAuth);
  } catch {
    // Non-fatal if Anonymous Auth is disabled on Client project
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') return true;
  const message = err instanceof Error ? err.message : String(err);
  return /Missing or insufficient permissions|permission-denied/i.test(message);
}

// ============================================================================
// 4. MASTER FIREBASE DATA ROUTING (SHOPS / TENANTS & LICENSING LOGS ONLY)
// ============================================================================
export const MASTER_SHOPS_COLLECTION = 'shops';
export const MASTER_LOGS_COLLECTION = 'licensing_logs';
const MASTER_LOCAL_SHOPS_KEY = 'grafino_pos_master_shops_v1';
const MASTER_LOCAL_LOGS_KEY = 'grafino_pos_master_logs_v1';

export function normalizeShopCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

export function generateUniqueShopCode(existingShops: StoreTenant[]): string {
  const used = new Set(
    existingShops.flatMap((s) => [
      normalizeShopCode(s.code || ''),
      normalizeShopCode(s.shopCode || ''),
    ])
  );
  for (let num = 101; num < 9999; num += 1) {
    const candidate = `SHOP-${num}`;
    if (!used.has(candidate)) return candidate;
  }
  return `SHOP-${Date.now().toString().slice(-4)}`;
}

export function isShopTrialExpired(
  shop?: Pick<StoreTenant, 'licenseStatus' | 'trialEndsAt'> | null
): boolean {
  if (!shop || shop.licenseStatus !== 'trial' || !shop.trialEndsAt) return false;
  const endMs = new Date(shop.trialEndsAt).getTime();
  return Number.isFinite(endMs) && Date.now() > endMs;
}

export function getTrialDaysRemaining(
  shop?: Pick<StoreTenant, 'licenseStatus' | 'trialEndsAt'> | null
): number | null {
  if (!shop || shop.licenseStatus !== 'trial' || !shop.trialEndsAt) return null;
  const endMs = new Date(shop.trialEndsAt).getTime();
  if (!Number.isFinite(endMs)) return null;
  const diffMs = endMs - Date.now();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

function normalizeStoreTenant(raw: StoreTenant): StoreTenant {
  const code = normalizeShopCode(raw.shopCode || raw.code || raw.id);
  const licenseStatus: LicenseStatus =
    raw.licenseStatus || (raw.status === 'suspended' ? 'suspended' : 'active');
  const status: 'active' | 'suspended' =
    licenseStatus === 'active' || licenseStatus === 'trial' ? 'active' : 'suspended';
  const trialEndsAt =
    typeof raw.trialEndsAt === 'string' && raw.trialEndsAt.trim()
      ? raw.trialEndsAt.trim()
      : undefined;
  const supportWhatsApp =
    typeof raw.supportWhatsApp === 'string' && raw.supportWhatsApp.trim()
      ? raw.supportWhatsApp.trim()
      : undefined;
  return {
    ...raw,
    code,
    shopCode: code,
    licenseStatus,
    status,
    ...(trialEndsAt ? { trialEndsAt } : { trialEndsAt: undefined }),
    ...(supportWhatsApp ? { supportWhatsApp } : { supportWhatsApp: undefined }),
    maxBranches: Math.max(1, Number(raw.maxBranches) || 1),
    maxCashiers: Math.max(0, Number(raw.maxCashiers) || 0),
    maxDevices: Math.max(1, Number(raw.maxDevices) || Math.max(1, Number(raw.maxCashiers) || 1)),
    registeredDevices: Array.isArray(raw.registeredDevices) ? raw.registeredDevices : [],
    clientFirebaseConfig: raw.clientFirebaseConfig ?? null,
    aiConfig: raw.aiConfig ? normalizeAIConfig(raw.aiConfig) : undefined,
    registers: Array.isArray(raw.registers) ? raw.registers : [],
  };
}

function readLocalMasterShops(): StoreTenant[] {
  try {
    const raw = window.localStorage.getItem(MASTER_LOCAL_SHOPS_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((s) => normalizeStoreTenant(s as StoreTenant));
      }
    }
  } catch {
    // ignore
  }
  const seeded = SEED_STORES.map((s) => normalizeStoreTenant(structuredClone(s)));
  writeLocalMasterShops(seeded);
  return seeded;
}

function writeLocalMasterShops(shops: StoreTenant[]): void {
  try {
    window.localStorage.setItem(MASTER_LOCAL_SHOPS_KEY, JSON.stringify(shops));
  } catch {
    // ignore
  }
}

function readLocalMasterLogs(): LicenseAuditLog[] {
  try {
    const raw = window.localStorage.getItem(MASTER_LOCAL_LOGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as LicenseAuditLog[];
    }
  } catch {
    // ignore
  }
  return [];
}

function writeLocalMasterLogs(logs: LicenseAuditLog[]): void {
  try {
    window.localStorage.setItem(MASTER_LOCAL_LOGS_KEY, JSON.stringify(logs.slice(0, 100)));
  } catch {
    // ignore
  }
}

const masterShopListeners = new Set<(shops: StoreTenant[]) => void>();
const masterLogListeners = new Set<(logs: LicenseAuditLog[]) => void>();

function notifyMasterShopListeners(shops: StoreTenant[]): void {
  for (const fn of masterShopListeners) fn(shops);
}

function notifyMasterLogListeners(logs: LicenseAuditLog[]): void {
  for (const fn of masterLogListeners) fn(logs);
}

/**
 * Strips undefined values cleanly before writing to Firestore.
 */
function sanitizeForFirestore<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function subscribeMasterShops(
  onData: (shops: StoreTenant[]) => void,
  enableCloud = true
): Unsubscribe {
  const localInitial = readLocalMasterShops().map(applyLocalAIUsedFloor);
  onData(localInitial);
  masterShopListeners.add(onData);

  let cloudUnsub: Unsubscribe | null = null;
  if (enableCloud && masterDb) {
    const firestore = masterDb;
    cloudUnsub = onSnapshot(
      collection(firestore, MASTER_SHOPS_COLLECTION),
      (snapshot) => {
        if (!snapshot.empty) {
          const pendingReconciles: Array<{ code: string; nextUsed: number; baseCfg: AIConfig; hasRemoteAI: boolean }> = [];
          const cloudShops = snapshot.docs.map((d) => {
            const rawData = d.data() as StoreTenant;
            const code = normalizeShopCode(rawData.shopCode || rawData.code || d.id);
            const normalized = normalizeStoreTenant({
              ...rawData,
              code,
              shopCode: code,
            });
            const withFloor = applyLocalAIUsedFloor(normalized);
            const remoteUsed = normalized.aiConfig ? normalized.aiConfig.usedCredits : 0;
            const flooredUsed = withFloor.aiConfig ? withFloor.aiConfig.usedCredits : 0;
            if (flooredUsed > remoteUsed && withFloor.aiConfig) {
              pendingReconciles.push({
                code: d.id,
                nextUsed: flooredUsed,
                baseCfg: withFloor.aiConfig,
                hasRemoteAI: Boolean(rawData.aiConfig),
              });
            }
            return withFloor;
          });
          writeLocalMasterShops(cloudShops);
          notifyMasterShopListeners(cloudShops);

          // When Super Admin connects with full Master DB write access, reconcile any local
          // credit deductions that could not previously write from a terminal session.
          if (pendingReconciles.length > 0 && masterAuth?.currentUser && !masterAuth.currentUser.isAnonymous) {
            const nowIso = new Date().toISOString();
            for (const item of pendingReconciles) {
              const shopRef = doc(firestore, MASTER_SHOPS_COLLECTION, item.code);
              if (item.hasRemoteAI) {
                void updateDoc(shopRef, {
                  'aiConfig.usedCredits': item.nextUsed,
                  updatedAt: nowIso,
                }).catch((err) => {
                  console.warn('Super Admin AI usage reconcile warning:', err);
                });
              } else {
                void setDoc(
                  shopRef,
                  {
                    aiConfig: sanitizeForFirestore(item.baseCfg),
                    updatedAt: nowIso,
                  },
                  { merge: true }
                ).catch((err) => {
                  console.warn('Super Admin AI config reconcile warning:', err);
                });
              }
            }
          }
        } else if (!snapshot.metadata.fromCache) {
          writeLocalMasterShops([]);
          notifyMasterShopListeners([]);
        }
      },
      (err) => {
        console.warn('Master Firestore shops listener using local cache:', err.message);
      }
    );
  }

  return () => {
    masterShopListeners.delete(onData);
    if (cloudUnsub) cloudUnsub();
  };
}

export async function upsertMasterShop(shop: StoreTenant): Promise<StoreTenant> {
  const normalized = normalizeStoreTenant({
    ...shop,
    updatedAt: new Date().toISOString(),
  });
  const docId = normalizeShopCode(normalized.shopCode || normalized.code);

  // Update local cache immediately for instant UI responsiveness
  const current = readLocalMasterShops();
  const idx = current.findIndex(
    (s) => s.id === normalized.id || normalizeShopCode(s.code) === docId
  );
  const next =
    idx >= 0
      ? current.map((s, i) => (i === idx ? normalized : s))
      : [normalized, ...current];
  writeLocalMasterShops(next);
  notifyMasterShopListeners(next);

  // Persist strictly lightweight tenant/licensing document to Master Firestore (`shops/{shopCode}`)
  if (masterDb) {
    try {
      const payload = sanitizeForFirestore({
        id: normalized.id,
        name: normalized.name,
        code: docId,
        shopCode: docId,
        address: normalized.address,
        phone: normalized.phone,
        taxNumber: normalized.taxNumber,
        ownerName: normalized.ownerName,
        ownerEmail: normalized.ownerEmail,
        licenseStatus: normalized.licenseStatus,
        status: normalized.status,
        trialEndsAt: normalized.trialEndsAt ?? null,
        supportWhatsApp: normalized.supportWhatsApp ?? null,
        maxBranches: normalized.maxBranches,
        maxCashiers: normalized.maxCashiers,
        maxDevices: normalized.maxDevices,
        registeredDevices: normalized.registeredDevices ?? [],
        clientFirebaseConfig: normalized.clientFirebaseConfig ?? null,
        ...(normalized.aiConfig ? { aiConfig: normalizeAIConfig(normalized.aiConfig) } : {}),
        registers: normalized.registers ?? [],
        createdAt: normalized.createdAt,
        updatedAt: normalized.updatedAt,
      });
      await setDoc(doc(masterDb, MASTER_SHOPS_COLLECTION, docId), payload, { merge: true });
    } catch (err) {
      console.warn('Master Firestore upsertShop warning (cached locally):', err);
    }
  }

  return normalized;
}

/**
 * Permanently deletes a shop document from Master Firestore (`shops/{shopCode}`),
 * removes it from local cache, and logs a `shop_deleted` entry to `licensing_logs`.
 */
export async function deleteShopFromMaster(
  shopCode: string,
  shopName?: string,
  actor?: string
): Promise<void> {
  const code = normalizeShopCode(shopCode);
  if (!code) {
    throw new Error('Invalid Shop Code.');
  }

  const existingLocal = readLocalMasterShops();
  const matched = existingLocal.find(
    (s) => normalizeShopCode(s.shopCode || s.code) === code
  );
  const resolvedName = shopName?.trim() || matched?.name || code;

  if (masterDb) {
    try {
      await deleteDoc(doc(masterDb, MASTER_SHOPS_COLLECTION, code));
    } catch (err) {
      if (masterAuth?.currentUser && !masterAuth.currentUser.isAnonymous) {
        throw err;
      }
      console.warn('Master Firestore deleteShopFromMaster warning (removing locally):', err);
    }
  }

  clearLocalAIUsedFloor(code);

  const remaining = existingLocal.filter(
    (s) => normalizeShopCode(s.shopCode || s.code) !== code
  );
  writeLocalMasterShops(remaining);
  notifyMasterShopListeners(remaining);

  const deletedLog: LicenseAuditLog = {
    id: `lic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    shopCode: code,
    shopName: resolvedName,
    action: 'shop_deleted' as unknown as LicenseAuditLog['action'],
    detail: `Shop ${code} (${resolvedName}) permanently deleted by Super Admin; all terminals unbound.`,
    actor: actor || masterAuth?.currentUser?.email || 'SuperAdmin',
    createdAt: new Date().toISOString(),
  };

  const nextLogs = [deletedLog, ...readLocalMasterLogs()].slice(0, 100);
  writeLocalMasterLogs(nextLogs);
  notifyMasterLogListeners(nextLogs);

  if (masterDb) {
    try {
      await ensureMasterAuthSession();
      await setDoc(
        doc(masterDb, MASTER_LOGS_COLLECTION, deletedLog.id),
        sanitizeForFirestore(deletedLog)
      );
    } catch {
      // Non-fatal if Master rules disallow log write
    }
  }
}

function matchesRegisteredDeviceId(entry: unknown, targetDeviceId: string): boolean {
  if (!targetDeviceId) return false;
  if (typeof entry === 'string') return entry === targetDeviceId;
  if (entry && typeof entry === 'object') {
    const rec = entry as { deviceId?: unknown; id?: unknown };
    return rec.deviceId === targetDeviceId || rec.id === targetDeviceId;
  }
  return false;
}

/**
 * Removes a single registered terminal from `doc(masterDb, 'shops', shopCode)` without
 * affecting other registered devices, updates `registeredDevices` + `updatedAt` via `updateDoc`,
 * and records a `device_removed` entry in `licensing_logs`.
 */
export async function removeDeviceFromShop(
  shopCode: string,
  deviceIdToRemove: string,
  actor?: string
): Promise<RegisteredDevice[]> {
  const code = normalizeShopCode(shopCode);
  const targetId = deviceIdToRemove.trim();
  if (!code || !targetId) {
    throw new Error('Shop Code and Device ID are required.');
  }

  const nowIso = new Date().toISOString();
  const localMatch = readLocalMasterShops().find(
    (s) => normalizeShopCode(s.shopCode || s.code) === code
  );
  let resolvedShopName = localMatch?.name || code;
  let nextDevices: RegisteredDevice[] = (localMatch?.registeredDevices ?? []).filter(
    (entry) => !matchesRegisteredDeviceId(entry, targetId)
  );

  if (masterDb) {
    const shopRef = doc(masterDb, MASTER_SHOPS_COLLECTION, code);
    try {
      const snap = await getDoc(shopRef);
      if (snap.exists()) {
        const data = snap.data() as Partial<StoreTenant> & {
          registeredDevices?: unknown[];
        };
        if (typeof data.name === 'string' && data.name.trim()) {
          resolvedShopName = data.name.trim();
        }
        const currentDevices = Array.isArray(data.registeredDevices)
          ? data.registeredDevices
          : [];
        nextDevices = currentDevices.filter(
          (entry) => !matchesRegisteredDeviceId(entry, targetId)
        ) as RegisteredDevice[];
        await updateDoc(shopRef, {
          registeredDevices: sanitizeForFirestore(nextDevices),
          updatedAt: nowIso,
        });
      }
    } catch (err) {
      if (masterAuth?.currentUser && !masterAuth.currentUser.isAnonymous) {
        throw err;
      }
      console.warn('Master Firestore removeDeviceFromShop warning (updating locally):', err);
    }
  }

  updateLocalMasterShopCache(code, (shop) => ({
    ...shop,
    registeredDevices: nextDevices,
  }));

  await logMasterLicenseEvent({
    shopCode: code,
    shopName: resolvedShopName,
    action: 'device_removed',
    detail: `Terminal ${targetId} removed and logged out by Super Admin`,
    actor: actor || masterAuth?.currentUser?.email || 'SuperAdmin',
  });

  return nextDevices;
}

const AI_USED_FLOOR_PREFIX = 'grafino_pos_ai_used_floor_v1_';

function readLocalAIUsedFloor(shopCode: string, month: string): number {
  try {
    const raw = window.localStorage.getItem(`${AI_USED_FLOOR_PREFIX}${normalizeShopCode(shopCode)}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { month?: string; usedCredits?: number };
    if (parsed?.month === month && typeof parsed.usedCredits === 'number' && parsed.usedCredits > 0) {
      return Math.floor(parsed.usedCredits);
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function writeLocalAIUsedFloor(shopCode: string, month: string, usedCredits: number): void {
  try {
    const code = normalizeShopCode(shopCode);
    const prev = readLocalAIUsedFloor(code, month);
    const next = Math.max(prev, Math.max(0, Math.floor(usedCredits)));
    window.localStorage.setItem(
      `${AI_USED_FLOOR_PREFIX}${code}`,
      JSON.stringify({ month, usedCredits: next })
    );
  } catch {
    // ignore storage errors
  }
}

function setLocalAIUsedFloorExact(shopCode: string, month: string, usedCredits: number): void {
  try {
    const code = normalizeShopCode(shopCode);
    const clean = Math.max(0, Math.floor(usedCredits));
    if (clean <= 0) {
      window.localStorage.removeItem(`${AI_USED_FLOOR_PREFIX}${code}`);
    } else {
      window.localStorage.setItem(
        `${AI_USED_FLOOR_PREFIX}${code}`,
        JSON.stringify({ month, usedCredits: clean })
      );
    }
  } catch {
    // ignore storage errors
  }
}

function clearLocalAIUsedFloor(shopCode: string): void {
  try {
    window.localStorage.removeItem(`${AI_USED_FLOOR_PREFIX}${normalizeShopCode(shopCode)}`);
  } catch {
    // ignore storage errors
  }
}

function applyLocalAIUsedFloor(shop: StoreTenant): StoreTenant {
  const cfg = normalizeAIConfig(shop.aiConfig);
  const code = normalizeShopCode(shop.shopCode || shop.code || shop.id);
  const floor = readLocalAIUsedFloor(code, cfg.quotaResetMonth);
  if (floor <= cfg.usedCredits) return shop;
  return {
    ...shop,
    aiConfig: {
      ...cfg,
      usedCredits: Math.min(cfg.monthlyCredits, floor),
    },
  };
}

function updateLocalMasterShopCache(
  shopCode: string,
  updater: (shop: StoreTenant) => StoreTenant,
  fallbackShop?: StoreTenant
): StoreTenant | null {
  const code = normalizeShopCode(shopCode);
  const current = readLocalMasterShops();
  let updatedShop: StoreTenant | null = null;
  const next = current.map((s) => {
    if (normalizeShopCode(s.shopCode || s.code) === code) {
      updatedShop = normalizeStoreTenant({ ...updater(s), updatedAt: new Date().toISOString() });
      return updatedShop;
    }
    return s;
  });
  if (!updatedShop && fallbackShop) {
    updatedShop = normalizeStoreTenant({
      ...updater(fallbackShop),
      code,
      shopCode: code,
      updatedAt: new Date().toISOString(),
    });
    next.unshift(updatedShop);
  }
  if (updatedShop) {
    writeLocalMasterShops(next);
    notifyMasterShopListeners(next);
  }
  return updatedShop;
}

/**
 * Live listener on a single tenant's `shops/{shopCode}` document in Master DB so
 * Super Admin quota top-ups and Grafino AI 2.0 config updates sync immediately without re-login.
 */
export function subscribeMasterShopByCode(
  shopCode: string,
  onData: (shop: StoreTenant) => void
): Unsubscribe {
  const code = normalizeShopCode(shopCode);
  if (!code) return () => {};

  const localMatch = readLocalMasterShops().find(
    (s) => normalizeShopCode(s.shopCode || s.code) === code
  );
  if (localMatch) {
    onData(applyLocalAIUsedFloor(localMatch));
  }

  const localListener = (shops: StoreTenant[]) => {
    const found = shops.find((s) => normalizeShopCode(s.shopCode || s.code) === code);
    if (found) onData(applyLocalAIUsedFloor(found));
  };
  masterShopListeners.add(localListener);

  let active = true;
  let cloudUnsub: Unsubscribe | null = null;

  if (masterDb) {
    const firestore = masterDb;
    void ensureMasterAuthSession()
      .then(() => {
        if (!active) return;
        cloudUnsub = onSnapshot(
          doc(firestore, MASTER_SHOPS_COLLECTION, code),
          (snap) => {
            if (!snap.exists()) return;
            const shop = applyLocalAIUsedFloor(
              normalizeStoreTenant({
                ...(snap.data() as StoreTenant),
                code,
                shopCode: code,
              })
            );
            updateLocalMasterShopCache(code, () => shop, shop);
            onData(shop);
          },
          (err) => {
            console.warn('Master shop live listener warning:', err.message);
          }
        );
      })
      .catch(() => {
        // Offline or auth unavailable; rely on local cache listener
      });
  }

  return () => {
    active = false;
    masterShopListeners.delete(localListener);
    if (cloudUnsub) cloudUnsub();
  };
}

/**
 * Real-time listener on `doc(masterDb, 'shops', shopCode)` so bound terminals
 * receive instant updates and immediate deletion notifications (`null` when `!snap.exists()`).
 */
export function subscribeToMasterShop(
  shopCode: string,
  onUpdate: (shopData: StoreTenant | null) => void
): Unsubscribe {
  const code = normalizeShopCode(shopCode);
  if (!code) return () => {};

  let active = true;
  let cloudUnsub: Unsubscribe | null = null;

  const attachSnapshot = (firestore: Firestore) => {
    if (!active) return;
    cloudUnsub = onSnapshot(
      doc(firestore, MASTER_SHOPS_COLLECTION, code),
      (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          // Wait for authoritative server confirmation before treating as deleted
          if (snap.metadata.fromCache) return;
          const remaining = readLocalMasterShops().filter(
            (s) => normalizeShopCode(s.shopCode || s.code) !== code
          );
          writeLocalMasterShops(remaining);
          notifyMasterShopListeners(remaining);
          onUpdate(null);
          return;
        }

        const shop = applyLocalAIUsedFloor(
          normalizeStoreTenant({
            ...(snap.data() as StoreTenant),
            code,
            shopCode: code,
          })
        );
        updateLocalMasterShopCache(code, () => shop, shop);
        onUpdate(shop);
      },
      (err) => {
        console.warn('Master shop real-time listener warning:', err.message);
      }
    );
  };

  if (masterDb) {
    const firestore = masterDb;
    if (!masterAuth || masterAuth.currentUser) {
      attachSnapshot(firestore);
    } else {
      void ensureMasterAuthSession()
        .then(() => {
          attachSnapshot(firestore);
        })
        .catch(() => {
          // Offline or anonymous auth unavailable
        });
    }
  } else {
    const localListener = (shops: StoreTenant[]) => {
      if (!active) return;
      const found = shops.find((s) => normalizeShopCode(s.shopCode || s.code) === code);
      onUpdate(found ? applyLocalAIUsedFloor(found) : null);
    };
    masterShopListeners.add(localListener);
    return () => {
      active = false;
      masterShopListeners.delete(localListener);
    };
  }

  return () => {
    active = false;
    if (cloudUnsub) cloudUnsub();
  };
}

/**
 * Super Admin atomic quota increase on `masterDb` `shops/{shopCode}` using
 * `updateDoc` with `increment(creditsToAdd)` and `arrayUnion(historyEntry)`.
 */
export async function increaseShopAIQuotaInMaster(
  shopCode: string,
  params: {
    creditsToAdd: number;
    resetUsedCredits: boolean;
    note?: string;
    adminEmail: string;
    currentConfig?: AIConfig;
  }
): Promise<AIConfig> {
  const code = normalizeShopCode(shopCode);
  const creditsToAdd = Math.max(1, Math.floor(params.creditsToAdd));
  const baseConfig = normalizeAIConfig(params.currentConfig);
  const newMonthlyLimit = baseConfig.monthlyCredits + creditsToAdd;
  const nowIso = new Date().toISOString();

  const historyEntry: AIQuotaHistoryEntry = {
    addedCredits: creditsToAdd,
    newMonthlyLimit,
    ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    timestamp: nowIso,
    adminEmail: params.adminEmail || 'fkid.hnd11@gmail.com',
  };

  const nextLocalConfig: AIConfig = {
    ...baseConfig,
    monthlyCredits: newMonthlyLimit,
    usedCredits: params.resetUsedCredits ? 0 : baseConfig.usedCredits,
    quotaHistory: [...(baseConfig.quotaHistory ?? []), historyEntry],
  };

  if (params.resetUsedCredits) {
    clearLocalAIUsedFloor(code);
  }

  updateLocalMasterShopCache(code, (shop) => ({
    ...shop,
    aiConfig: nextLocalConfig,
  }));

  if (masterDb) {
    const shopRef = doc(masterDb, MASTER_SHOPS_COLLECTION, code);
    try {
      const snap = await getDoc(shopRef);
      const existingData = snap.exists() ? (snap.data() as StoreTenant) : null;
      if (!existingData?.aiConfig) {
        // Ensure complete aiConfig map exists before atomic increment
        await setDoc(
          shopRef,
          { aiConfig: sanitizeForFirestore(baseConfig), updatedAt: nowIso },
          { merge: true }
        );
      }

      const atomicUpdate: Record<string, unknown> = {
        'aiConfig.monthlyCredits': increment(creditsToAdd),
        'aiConfig.quotaHistory': arrayUnion(sanitizeForFirestore(historyEntry)),
        updatedAt: nowIso,
      };
      if (params.resetUsedCredits) {
        atomicUpdate['aiConfig.usedCredits'] = 0;
      }
      await updateDoc(shopRef, atomicUpdate);
    } catch (err) {
      console.warn('Master Firestore increaseShopAIQuota warning (cached locally):', err);
    }
  }

  return nextLocalConfig;
}

/**
 * Super Admin full Grafino AI 2.0 configuration save (including Reset Monthly Usage).
 */
export async function updateShopAIConfigInMaster(
  shopCode: string,
  aiConfig: AIConfig
): Promise<AIConfig> {
  const code = normalizeShopCode(shopCode);
  const normalized = normalizeAIConfig(aiConfig);
  const nowIso = new Date().toISOString();

  setLocalAIUsedFloorExact(code, normalized.quotaResetMonth, normalized.usedCredits);

  updateLocalMasterShopCache(code, (shop) => ({
    ...shop,
    aiConfig: normalized,
  }));

  if (masterDb) {
    try {
      await setDoc(
        doc(masterDb, MASTER_SHOPS_COLLECTION, code),
        { aiConfig: sanitizeForFirestore(normalized), updatedAt: nowIso },
        { merge: true }
      );
    } catch (err) {
      console.warn('Master Firestore updateShopAIConfig warning (cached locally):', err);
    }
  }

  return normalized;
}

/**
 * Atomic credit deduction ONLY after a successful HTTP 200 response from Grafino AI 2.0.
 * Uses Firestore `updateDoc` with `increment(creditsPerAction)` so multiple terminals stay in sync,
 * and persists a monotonic local usage floor so credits never snap back to 100/100 if rules lag.
 */
export async function deductShopAICreditsInMaster(
  shopCode: string,
  creditsToDeduct: number,
  currentConfig?: AIConfig,
  fallbackShop?: StoreTenant
): Promise<number> {
  const code = normalizeShopCode(shopCode);
  const numericCost = Number(creditsToDeduct);
  const delta = Math.min(5, Math.max(1, Number.isFinite(numericCost) ? Math.floor(numericCost) : 1));
  const nowIso = new Date().toISOString();
  const baseCfg = normalizeAIConfig(currentConfig);
  const currentFloor = readLocalAIUsedFloor(code, baseCfg.quotaResetMonth);
  const effectivePrevUsed = Math.max(baseCfg.usedCredits, currentFloor);
  const remainingCredits = Math.max(0, baseCfg.monthlyCredits - effectivePrevUsed);
  if (currentConfig && remainingCredits < delta) {
    return effectivePrevUsed;
  }
  const nextUsed = Math.min(baseCfg.monthlyCredits, effectivePrevUsed + delta);

  writeLocalAIUsedFloor(code, baseCfg.quotaResetMonth, nextUsed);

  updateLocalMasterShopCache(
    code,
    (shop) => {
      const cfg = normalizeAIConfig(shop.aiConfig ?? baseCfg);
      return {
        ...shop,
        aiConfig: {
          ...cfg,
          usedCredits: Math.min(cfg.monthlyCredits, Math.max(cfg.usedCredits + delta, nextUsed)),
        },
      };
    },
    fallbackShop
  );

  if (masterDb) {
    const ref = doc(masterDb, MASTER_SHOPS_COLLECTION, code);
    try {
      await ensureMasterAuthSession();
      await updateDoc(ref, {
        'aiConfig.usedCredits': increment(delta),
        updatedAt: nowIso,
      });
    } catch (err) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const remoteData = snap.data() as StoreTenant;
          if (remoteData.aiConfig) {
            const remoteCfg = normalizeAIConfig(remoteData.aiConfig);
            const exactNext = Math.min(
              remoteCfg.monthlyCredits,
              Math.max(remoteCfg.usedCredits + delta, nextUsed)
            );
            await updateDoc(ref, {
              'aiConfig.usedCredits': exactNext,
              updatedAt: nowIso,
            });
          } else {
            await setDoc(
              ref,
              {
                aiConfig: sanitizeForFirestore({
                  ...baseCfg,
                  usedCredits: nextUsed,
                }),
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }
        }
      } catch (fallbackErr) {
        console.warn(
          'Master Firestore deductShopAICredits warning (tracked in local credit floor):',
          err,
          fallbackErr
        );
      }
    }
  }

  return nextUsed;
}

/**
 * Automatic monthly credit reset when a new calendar month (YYYY-MM) starts.
 */
export async function resetShopAIMonthlyQuotaInMaster(
  shopCode: string,
  currentMonth: string
): Promise<void> {
  const code = normalizeShopCode(shopCode);
  const nowIso = new Date().toISOString();

  clearLocalAIUsedFloor(code);

  updateLocalMasterShopCache(code, (shop) => {
    const cfg = normalizeAIConfig(shop.aiConfig);
    return {
      ...shop,
      aiConfig: {
        ...cfg,
        usedCredits: 0,
        quotaResetMonth: currentMonth,
      },
    };
  });

  if (masterDb) {
    try {
      await ensureMasterAuthSession();
      await updateDoc(doc(masterDb, MASTER_SHOPS_COLLECTION, code), {
        'aiConfig.usedCredits': 0,
        'aiConfig.quotaResetMonth': currentMonth,
        updatedAt: nowIso,
      });
    } catch (err) {
      console.warn('Master Firestore resetShopAIMonthlyQuota warning (cached locally):', err);
    }
  }
}

/**
 * Terminal-side Owner API key override (allowed ONLY when aiConfig.allowOwnerOverride === true).
 */
export async function updateShopAIApiKeyOverrideInMaster(
  shopCode: string,
  newApiKey: string
): Promise<void> {
  const code = normalizeShopCode(shopCode);
  const cleanKey = newApiKey.trim();
  const nowIso = new Date().toISOString();

  updateLocalMasterShopCache(code, (shop) => {
    const cfg = normalizeAIConfig(shop.aiConfig);
    return {
      ...shop,
      aiConfig: {
        ...cfg,
        apiKey: cleanKey,
      },
    };
  });

  if (masterDb) {
    await ensureMasterAuthSession();
    await updateDoc(doc(masterDb, MASTER_SHOPS_COLLECTION, code), {
      'aiConfig.apiKey': cleanKey,
      updatedAt: nowIso,
    });
  }
}

export async function logMasterLicenseEvent(
  entry: Omit<LicenseAuditLog, 'id' | 'createdAt'>
): Promise<void> {
  const full: LicenseAuditLog = {
    ...entry,
    id: `lic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };

  const next = [full, ...readLocalMasterLogs()].slice(0, 100);
  writeLocalMasterLogs(next);
  notifyMasterLogListeners(next);

  if (masterDb) {
    try {
      await ensureMasterAuthSession();
      await setDoc(doc(masterDb, MASTER_LOGS_COLLECTION, full.id), sanitizeForFirestore(full));
    } catch {
      // Non-fatal if Master rules disallow log write
    }
  }
}

export function subscribeMasterLicenseLogs(
  onData: (logs: LicenseAuditLog[]) => void,
  enableCloud = true
): Unsubscribe {
  onData(readLocalMasterLogs());
  masterLogListeners.add(onData);

  let cloudUnsub: Unsubscribe | null = null;
  if (enableCloud && masterDb) {
    cloudUnsub = onSnapshot(
      collection(masterDb, MASTER_LOGS_COLLECTION),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudLogs = snapshot.docs
            .map((d) => ({ ...(d.data() as LicenseAuditLog), id: d.id }))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, 100);
          writeLocalMasterLogs(cloudLogs);
          notifyMasterLogListeners(cloudLogs);
        }
      },
      () => {
        // Fallback to local logs silently
      }
    );
  }

  return () => {
    masterLogListeners.delete(onData);
    if (cloudUnsub) cloudUnsub();
  };
}

/**
 * Queries Master Firebase LIVE from server (`getDocFromServer`) for a single shop
 * by its unique Shop Code. Never falls back to local/offline cached shop records.
 */
export async function fetchShopByCodeFromMaster(shopCode: string): Promise<{
  shop: StoreTenant | null;
  source: 'master' | 'none';
  networkError?: string;
}> {
  const code = normalizeShopCode(shopCode);
  if (!code) return { shop: null, source: 'none' };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      shop: null,
      source: 'none',
      networkError: LICENSE_INTERNET_REQUIRED_MESSAGE,
    };
  }

  if (!masterDb) {
    return {
      shop: null,
      source: 'none',
      networkError: 'Master licensing server is unavailable.',
    };
  }

  try {
    await ensureMasterAuthSession();
    const snap = await getDocFromServer(doc(masterDb, MASTER_SHOPS_COLLECTION, code));
    if (snap.exists()) {
      const shop = applyLocalAIUsedFloor(
        normalizeStoreTenant({
          ...(snap.data() as StoreTenant),
          code,
          shopCode: code,
        })
      );
      return { shop, source: 'master' };
    }
    return { shop: null, source: 'none' };
  } catch (err) {
    const networkError = err instanceof Error ? err.message : String(err);
    return { shop: null, source: 'none', networkError };
  }
}

/**
 * Strict First-Time Shopkeeper Terminal Binding Flow:
 * 1. Requires a live internet connection & live Master DB (`masterDb`) lookup (NO offline/local fallback).
 * 2. Verifies licenseStatus === 'active' (or 'trial').
 * 3. Checks device blocklist & device quota (maxDevices).
 * 4. Strictly persists this terminal's deviceId registration to Master DB.
 * 5. Records `lastOnlineVerifiedAt` and `lastSeenAt` in localStorage upon success.
 */
export async function verifyAndRegisterTerminalDevice(
  rawShopCode: string,
  deviceId: string,
  deviceLabel: string
): Promise<{
  ok: boolean;
  shop?: StoreTenant;
  error?: string;
  trialExpired?: boolean;
}> {
  const code = normalizeShopCode(rawShopCode);
  if (!code) {
    return { ok: false, error: 'Please enter a valid Shop Code (e.g. SHOP-101).' };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      error: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. Connect to the internet to register this terminal.`,
    };
  }

  if (!masterDb) {
    return {
      ok: false,
      error: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. Master licensing database is not connected.`,
    };
  }

  const lookup = await fetchShopByCodeFromMaster(code);
  if (!lookup.shop || lookup.source !== 'master') {
    if (lookup.networkError) {
      if (isPermissionDeniedError(new Error(lookup.networkError))) {
        return {
          ok: false,
          error:
            'License registration blocked by Master Firebase rules (permission-denied). Please contact POS Administrator.',
        };
      }
      const isNetworkIssue =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        /unavailable|network-request-failed|failed to fetch|offline/i.test(lookup.networkError);
      return {
        ok: false,
        error: isNetworkIssue
          ? `${LICENSE_INTERNET_REQUIRED_MESSAGE}: ${lookup.networkError}`
          : `Could not verify Shop Code "${code}": ${lookup.networkError}`,
      };
    }
    return {
      ok: false,
      error: `Shop Code "${code}" was not found on the Master Licensing Server. Double-check the code provided by your administrator.`,
    };
  }

  const shop = lookup.shop;
  const licStatus: LicenseStatus =
    shop.licenseStatus || (shop.status === 'active' ? 'active' : 'suspended');

  if (licStatus === 'suspended') {
    return {
      ok: false,
      error: `License for "${shop.name}" (${code}) is currently SUSPENDED. Contact Super Admin to reactivate.`,
    };
  }
  if (licStatus === 'expired') {
    return {
      ok: false,
      error: `License for "${shop.name}" (${code}) has EXPIRED. Contact Super Admin to renew your subscription.`,
      shop,
    };
  }
  if (isShopTrialExpired(shop)) {
    return {
      ok: false,
      trialExpired: true,
      shop,
      error: `Your 7-Day Free Trial for "${shop.name}" (${code}) has ended. Contact Admin on WhatsApp to activate your full license.`,
    };
  }

  const nowIso = new Date().toISOString();
  const existingDevices = Array.isArray(shop.registeredDevices)
    ? [...shop.registeredDevices].filter(Boolean)
    : [];
  const existingIdx = existingDevices.findIndex((d) => d.deviceId === deviceId);

  if (existingIdx >= 0 && existingDevices[existingIdx].blocked) {
    return {
      ok: false,
      error: `This terminal (${deviceId}) has been blocked by the administrator for "${shop.name}".`,
    };
  }

  const maxDevices = Math.max(1, shop.maxDevices || Math.max(1, shop.maxCashiers || 1));
  const activeDevices = existingDevices.filter((d) => !d.blocked);

  if (existingIdx < 0 && activeDevices.length >= maxDevices) {
    return {
      ok: false,
      error: `Device quota reached for "${shop.name}" (${activeDevices.length}/${maxDevices} terminals registered). Ask Super Admin to remove an unused device or increase your device quota.`,
    };
  }

  let nextDevices: RegisteredDevice[];
  if (existingIdx >= 0) {
    nextDevices = existingDevices.map((d, i) =>
      i === existingIdx ? { ...d, label: deviceLabel, lastSeenAt: nowIso } : d
    );
  } else {
    nextDevices = [
      ...existingDevices,
      {
        deviceId,
        label: deviceLabel,
        registeredAt: nowIso,
        lastSeenAt: nowIso,
        blocked: false,
      },
    ];
  }

  const updatedShop: StoreTenant = {
    ...shop,
    registeredDevices: nextDevices,
    updatedAt: nowIso,
  };

  // Strictly persist device registration to live Master DB (no silent offline fallback)
  try {
    await ensureMasterAuthSession();
    await updateDoc(
      doc(masterDb, MASTER_SHOPS_COLLECTION, code),
      sanitizeForFirestore({
        registeredDevices: nextDevices,
        updatedAt: nowIso,
      })
    );
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return {
        ok: false,
        error:
          'License registration blocked by Master Firebase rules (permission-denied). Please contact POS Administrator.',
      };
    }
    const detail = err instanceof Error ? err.message : String(err);
    const codeStr =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const isNetworkIssue =
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      /unavailable|network-request-failed|failed to fetch|offline/i.test(`${codeStr} ${detail}`);
    return {
      ok: false,
      error: isNetworkIssue
        ? `${LICENSE_INTERNET_REQUIRED_MESSAGE}. Failed to register this device on Master server: ${detail}`
        : `Failed to register this device on Master server: ${detail}`,
    };
  }

  // Record fresh online verification timestamps in localStorage
  recordLicenseOnlineVerified(Date.now());

  // Update local cache copy of master shops too
  const localShops = readLocalMasterShops();
  const lIdx = localShops.findIndex((s) => normalizeShopCode(s.shopCode || s.code) === code);
  const nextLocal =
    lIdx >= 0
      ? localShops.map((s, i) => (i === lIdx ? updatedShop : s))
      : [updatedShop, ...localShops];
  writeLocalMasterShops(nextLocal);
  notifyMasterShopListeners(nextLocal);

  if (existingIdx < 0) {
    void logMasterLicenseEvent({
      shopCode: code,
      shopName: shop.name,
      action: 'device_registered',
      detail: `Registered terminal ${deviceId} (${deviceLabel}) — ${nextDevices.length}/${maxDevices} devices`,
      actor: deviceLabel,
    });
  }

  return { ok: true, shop: updatedShop };
}

/**
 * Re-verifies a previously bound terminal's license & device lock against live Master DB.
 * - When online & Master DB responds: enforces active status & device registration, then updates
 *   `lastOnlineVerifiedAt` and `lastSeenAt` in localStorage.
 * - When offline or Master DB unreachable: enforces the 3-day offline grace limit and backwards
 *   system clock check via `checkOfflineLicensePolicy()`.
 */
export async function reverifySavedTerminalLicense(
  shopCode: string,
  deviceId: string
): Promise<{
  ok: boolean;
  locked?: boolean;
  reason?: string;
  offline?: boolean;
  trialExpired?: boolean;
  shop?: StoreTenant;
}> {
  const code = normalizeShopCode(shopCode);
  if (!code) {
    return {
      ok: false,
      locked: true,
      reason: `${LICENSE_INTERNET_REQUIRED_MESSAGE}. No Shop Code is registered on this terminal.`,
    };
  }

  const evaluateOfflineFallback = () => {
    const policy = checkOfflineLicensePolicy(Date.now());
    if (policy.locked) {
      return {
        ok: false,
        locked: true,
        offline: true,
        reason: policy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE,
      };
    }
    return { ok: true, offline: true };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return evaluateOfflineFallback();
  }

  const lookup = await fetchShopByCodeFromMaster(code);
  if (!lookup.shop || lookup.source !== 'master') {
    if (lookup.networkError) {
      return evaluateOfflineFallback();
    }
    return {
      ok: false,
      locked: true,
      reason: `Shop Code "${code}" is no longer registered on the Grafino POS licensing server.`,
    };
  }

  const shop = lookup.shop;
  const licStatus: LicenseStatus =
    shop.licenseStatus || (shop.status === 'active' ? 'active' : 'suspended');

  if (licStatus === 'suspended') {
    return {
      ok: false,
      locked: true,
      reason: `Your Grafino POS license for "${shop.name}" (${code}) has been SUSPENDED. Please contact Super Admin.`,
      shop,
    };
  }
  if (licStatus === 'expired') {
    return {
      ok: false,
      locked: true,
      reason: `Your Grafino POS license for "${shop.name}" (${code}) has EXPIRED. Please renew your license with Super Admin.`,
      shop,
    };
  }
  if (isShopTrialExpired(shop)) {
    return {
      ok: false,
      locked: true,
      trialExpired: true,
      reason: `Your 7-Day Free Trial for "${shop.name}" (${code}) has ended. Contact Admin on WhatsApp to activate your full license.`,
      shop,
    };
  }

  const devices = Array.isArray(shop.registeredDevices) ? shop.registeredDevices : [];
  const devRecord = devices.find((d) => d.deviceId === deviceId);
  if (devRecord?.blocked) {
    return {
      ok: false,
      locked: true,
      reason: `This terminal (${deviceId}) has been blocked by the administrator. Contact Super Admin to unblock it.`,
      shop,
    };
  }

  if (!devRecord) {
    return {
      ok: false,
      locked: true,
      reason: `This terminal (${deviceId}) is not registered for "${shop.name}". Re-connect with your Shop Code while online.`,
      shop,
    };
  }

  // Live online verification succeeded against masterDb — refresh both timestamps in localStorage
  recordLicenseOnlineVerified(Date.now());

  return { ok: true, offline: false, shop };
}

/**
 * Bootstraps initial Owner account, Main Branch, and Store Settings directly into a shop's
 * OWN Client Firebase project (never into Master DB!) right after SuperAdmin provisions it.
 */
export async function bootstrapShopDataInClientDb(
  clientConfig: ClientFirebaseConfig,
  shop: StoreTenant,
  primaryBranch: Branch,
  ownerAccount: StaffMember
): Promise<{ ok: boolean; error?: string }> {
  const tempName = `client-bootstrap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let tempApp: FirebaseApp | null = null;
  try {
    tempApp = initializeApp(clientConfig, tempName);
    const tempAuth = getAuth(tempApp);
    try {
      await signInAnonymously(tempAuth);
    } catch {
      // ignore if anonymous auth disabled
    }
    const tempDb = getFirestore(tempApp);
    const batch = writeBatch(tempDb);

    batch.set(doc(tempDb, 'branches', primaryBranch.id), sanitizeForFirestore(primaryBranch), {
      merge: true,
    });
    batch.set(doc(tempDb, 'staff', ownerAccount.id), sanitizeForFirestore(ownerAccount), {
      merge: true,
    });
    batch.set(
      doc(tempDb, 'settings', SEED_SETTINGS.id),
      sanitizeForFirestore({
        ...SEED_SETTINGS,
        companyName: shop.name,
        address: shop.address,
        phone: shop.phone,
        email: shop.ownerEmail,
        taxNumber: shop.taxNumber,
      }),
      { merge: true }
    );

    await batch.commit();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (tempApp) {
      try {
        await deleteApp(tempApp);
      } catch {
        // ignore
      }
    }
  }
}

// ============================================================================
// 5. CLIENT FIREBASE DATA PROVIDER (100% OF A-TO-Z OPERATIONAL POS DATA)
// ============================================================================
export type ClientCollectionName =
  | 'products'
  | 'productBatches'
  | 'categories'
  | 'entities'
  | 'staff'
  | 'held_orders'
  | 'documents'
  | 'cash_movements'
  | 'expenses'
  | 'audit_logs'
  | 'attendance'
  | 'promotions'
  | 'z_reports'
  | 'branches'
  | 'settings';

// Backwards-compatible alias
export type CollectionName = ClientCollectionName;

const CLIENT_SEED_MAP: Record<ClientCollectionName, unknown[]> = {
  products: SEED_PRODUCTS,
  productBatches: SEED_BATCHES,
  categories: SEED_CATEGORIES,
  entities: SEED_ENTITIES,
  staff: SEED_STAFF,
  held_orders: SEED_HELD_ORDERS,
  documents: SEED_ALL_DOCUMENTS,
  cash_movements: SEED_CASH_MOVEMENTS,
  expenses: [],
  audit_logs: [],
  attendance: [],
  promotions: SEED_PROMOTIONS,
  z_reports: SEED_Z_REPORTS,
  branches: SEED_BRANCHES,
  settings: [SEED_SETTINGS],
};

function getLocalStoragePrefix(namespace: string): string {
  const clean = normalizeShopCode(namespace || 'DEMO');
  return clean === 'DEMO' ? 'grafino_pos_v8_' : `grafino_pos_shop_${clean}_`;
}

function readLocalCollection<T>(name: ClientCollectionName, namespace = 'DEMO'): T[] {
  const prefix = getLocalStoragePrefix(namespace);
  try {
    const raw = window.localStorage.getItem(`${prefix}${name}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as T[];
      }
    }
  } catch {
    // Fallback to seed data if storage is unavailable
  }
  const seeded = structuredClone(CLIENT_SEED_MAP[name]) as T[];
  writeLocalCollection(name, seeded, namespace);
  return seeded;
}

function writeLocalCollection<T>(
  name: ClientCollectionName,
  data: T[],
  namespace = 'DEMO'
): void {
  const prefix = getLocalStoragePrefix(namespace);
  try {
    window.localStorage.setItem(`${prefix}${name}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

type LocalListener<T> = (items: T[], hasPendingWrites: boolean) => void;
const localListenersMap = new Map<string, Set<LocalListener<any>>>();

function getLocalListenerSet(namespace: string, name: ClientCollectionName): Set<LocalListener<any>> {
  const key = `${namespace}::${name}`;
  let set = localListenersMap.get(key);
  if (!set) {
    set = new Set();
    localListenersMap.set(key, set);
  }
  return set;
}

function notifyLocalListeners<T>(
  name: ClientCollectionName,
  items: T[],
  namespace = 'DEMO'
): void {
  for (const listener of getLocalListenerSet(namespace, name)) {
    listener(items, false);
  }
}

export interface SaleTransactionPayload {
  draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'>;
  loyaltyEarned: number;
  loyaltyRedeemed: number;
  creditCharged: number;
}

export interface RefundTransactionPayload {
  draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'>;
  restockItems: Array<{ productId: string; quantity: number; isWeighed: boolean; variantId?: string }>;
  creditReversed: number;
}

export interface PurchaseGRNPayload {
  draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'>;
  receivedLines: Array<{
    productId: string;
    quantity: number;
    costPrice: number;
    batchNumber: string;
    expiryDate: string;
    supplierId?: string;
  }>;
}

export interface InventoryCountPayload {
  draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'>;
  adjustments: Array<{ productId: string; countedQty: number; isWeighed: boolean }>;
}

export interface LossDamagePayload {
  draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'>;
  deductions: Array<{ productId: string; quantity: number; isWeighed: boolean }>;
}

export interface POSDataProvider {
  mode: 'firebase' | 'demo';
  namespace: string;
  subscribe<T extends { id: string }>(
    collectionName: ClientCollectionName,
    onData: (items: T[], hasPendingWrites: boolean) => void
  ): Unsubscribe;
  upsert<T extends { id: string }>(collectionName: ClientCollectionName, item: T): Promise<void>;
  bulkUpsert<T extends { id: string }>(
    collectionName: ClientCollectionName,
    items: T[]
  ): Promise<number>;
  remove(collectionName: ClientCollectionName, id: string): Promise<void>;
  executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument>;
  executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument>;
  executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument>;
  executeInventoryCountTransaction(payload: InventoryCountPayload): Promise<AroniumDocument>;
  executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument>;
  seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }>;
  resetDemoData(): void;
}

function normalizeProductStock(prod: Product, nextQty: number): Product {
  const safe = prod.isWeighed
    ? roundWeight(Math.max(0, nextQty))
    : Math.max(0, Math.round(nextQty * 100) / 100);
  return { ...prod, stock: safe, stockQty: safe };
}

function applyVariantStockDeltas(
  prod: Product,
  fallbackNextQty: number,
  variantDeltas?: Map<string, number>
): Product {
  if (
    !variantDeltas ||
    variantDeltas.size === 0 ||
    !Array.isArray(prod.variants) ||
    prod.variants.length === 0
  ) {
    return normalizeProductStock(prod, fallbackNextQty);
  }

  let matchedAny = false;
  const nextVariants = prod.variants.map((v) => {
    const delta = variantDeltas.get(v.id);
    if (delta === undefined || delta === 0) return v;
    matchedAny = true;
    const nextVarStock = Math.max(0, Math.round((v.stock + delta) * 100) / 100);
    return { ...v, stock: nextVarStock };
  });

  if (!matchedAny) {
    return normalizeProductStock(prod, fallbackNextQty);
  }

  const totalVariantStock = nextVariants.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
  return {
    ...normalizeProductStock(prod, totalVariantStock),
    variants: nextVariants,
  };
}

/**
 * Creates the operational POS Data Provider strictly bound to the connected shop's
 * Client Firebase (`clientDb`) — NEVER writes operational shop data to `masterDb`.
 * Falls back cleanly to namespaced localStorage when in Demo Mode or offline without a client DB.
 */
export function createPOSDataProvider(
  useClientCloud: boolean,
  targetClientDb: Firestore | null = clientDb,
  shopNamespace = 'DEMO'
): POSDataProvider {
  const ns = normalizeShopCode(shopNamespace || 'DEMO');
  const activeCloud = Boolean(useClientCloud && targetClientDb);

  if (activeCloud && targetClientDb) {
    const firestore = targetClientDb;

    const readNextDocNumberInTx = async (
      tx: Parameters<Parameters<typeof runTransaction>[1]>[0],
      type: DocumentType
    ): Promise<{ documentNumber: string; commitCounter: () => void }> => {
      const counterRef = doc(firestore, 'counters', `doc_${type}`);
      const snap = await tx.get(counterRef);
      const currentSeq = snap.exists() ? Number((snap.data() as { seq?: number }).seq ?? 0) : 0;
      const nextSeq = currentSeq + 1;
      return {
        documentNumber: formatDocumentNumber(type, nextSeq),
        commitCounter: () => {
          tx.set(
            counterRef,
            { seq: nextSeq, updatedAt: new Date().toISOString() },
            { merge: true }
          );
        },
      };
    };

    return {
      mode: 'firebase',
      namespace: ns,
      subscribe<T extends { id: string }>(
        collectionName: ClientCollectionName,
        onData: (items: T[], hasPendingWrites: boolean) => void
      ): Unsubscribe {
        let active = true;
        let cloudUnsub: Unsubscribe | null = null;
        const colRef = collection(firestore, collectionName);

        const attachListener = () => {
          if (!active) return;
          cloudUnsub = onSnapshot(
            colRef,
            { includeMetadataChanges: true },
            (snapshot) => {
              if (!active) return;
              if (snapshot.empty && !snapshot.metadata.fromCache) {
                // If brand new client Firestore collection is empty, return empty or seed defaults only for settings
                if (collectionName === 'settings') {
                  const defaults = CLIENT_SEED_MAP.settings as T[];
                  for (const item of defaults) {
                    void setDoc(
                      doc(firestore, collectionName, item.id),
                      sanitizeForFirestore(item)
                    ).catch((seedErr) => {
                      console.warn('Client Firestore default settings seed skipped:', seedErr);
                    });
                  }
                  onData(defaults, true);
                  return;
                }
                onData([], false);
                return;
              }
              const docs = snapshot.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
              writeLocalCollection(collectionName, docs, ns);
              onData(docs, snapshot.metadata.hasPendingWrites);
            },
            (error) => {
              if (!active) return;
              console.warn(
                `Client Firestore listener error on ${collectionName}, using local cache:`,
                error
              );
              onData(readLocalCollection<T>(collectionName, ns), false);
            }
          );
        };

        if (clientAuth && !clientAuth.currentUser) {
          void ensureClientAuthSession().finally(() => {
            attachListener();
          });
        } else {
          attachListener();
        }

        return () => {
          active = false;
          if (cloudUnsub) cloudUnsub();
        };
      },

      async upsert<T extends { id: string }>(
        collectionName: ClientCollectionName,
        item: T
      ): Promise<void> {
        const prepared = sanitizeForFirestore(item) as T & { name?: unknown };
        if (typeof prepared.name === 'string') {
          const maxLen =
            collectionName === 'categories'
              ? 115
              : collectionName === 'staff' || collectionName === 'branches'
                ? 145
                : collectionName === 'products' || collectionName === 'entities'
                  ? 195
                  : 0;
          if (maxLen > 0) {
            prepared.name = prepared.name.trim().slice(0, maxLen) || 'Unnamed';
          }
        }
        const current = readLocalCollection<T>(collectionName, ns);
        const idx = current.findIndex((x) => x.id === prepared.id);
        const next =
          idx >= 0 ? current.map((x) => (x.id === prepared.id ? prepared : x)) : [prepared, ...current];
        writeLocalCollection(collectionName, next, ns);
        notifyLocalListeners(collectionName, next, ns);
        try {
          await ensureClientAuthSession();
          await setDoc(doc(firestore, collectionName, prepared.id), prepared, {
            merge: true,
          });
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            console.warn(
              `Client Firestore upsert on "${collectionName}" denied by security rules (saved locally). Publish updated firestore.client.rules to sync:`,
              err
            );
            return;
          }
          throw err;
        }
      },

      async bulkUpsert<T extends { id: string }>(
        collectionName: ClientCollectionName,
        items: T[]
      ): Promise<number> {
        if (items.length === 0) return 0;

        // Deduplicate incoming batch by document ID and clamp product/entity names to <= 195 chars
        // so client Firestore security rules (max 200 chars) never reject an entire writeBatch.
        const uniqueMap = new Map<string, T>();
        for (const rawItem of items) {
          const itemCopy = sanitizeForFirestore(rawItem) as T & { name?: unknown };
          if (
            (collectionName === 'products' || collectionName === 'entities') &&
            typeof itemCopy.name === 'string'
          ) {
            const cleanName = itemCopy.name.trim().slice(0, 195);
            itemCopy.name = cleanName || 'Imported Item';
          }
          uniqueMap.set(itemCopy.id, itemCopy);
        }
        const uniqueItems = Array.from(uniqueMap.values());

        // Persist to local cache immediately
        const current = readLocalCollection<T>(collectionName, ns);
        const byId = new Map<string, T>();
        for (const existing of current) byId.set(existing.id, existing);
        for (const item of uniqueItems) byId.set(item.id, item);
        const nextAll = Array.from(byId.values());
        writeLocalCollection(collectionName, nextAll, ns);
        notifyLocalListeners(collectionName, nextAll, ns);

        try {
          await ensureClientAuthSession();

          // Firestore writeBatch supports up to 500 operations per commit; chunk safely at 450
          const BATCH_SIZE = 450;
          for (let i = 0; i < uniqueItems.length; i += BATCH_SIZE) {
            const slice = uniqueItems.slice(i, i + BATCH_SIZE);
            const batch = writeBatch(firestore);
            for (const item of slice) {
              batch.set(doc(firestore, collectionName, item.id), sanitizeForFirestore(item), {
                merge: true,
              });
            }
            await batch.commit();
          }
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            console.warn(
              `Client Firestore bulkUpsert on "${collectionName}" denied by security rules (saved locally):`,
              err
            );
            return uniqueItems.length;
          }
          throw err;
        }

        return uniqueItems.length;
      },

      async remove(collectionName: ClientCollectionName, id: string): Promise<void> {
        const current = readLocalCollection<{ id: string }>(collectionName, ns);
        const remaining = current.filter((x) => x.id !== id);
        writeLocalCollection(collectionName, remaining, ns);
        notifyLocalListeners(collectionName, remaining, ns);
        try {
          await ensureClientAuthSession();
          await deleteDoc(doc(firestore, collectionName, id));
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            console.warn(
              `Client Firestore delete on "${collectionName}/${id}" denied by security rules (removed locally). Publish updated firestore.client.rules to sync:`,
              err
            );
            return;
          }
          throw err;
        }
      },

      async executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument> {
        await ensureClientAuthSession();
        const qtyByProduct = new Map<string, number>();
        const variantDeltasByProduct = new Map<string, Map<string, number>>();
        for (const line of payload.draftDocument.items) {
          qtyByProduct.set(
            line.productId,
            roundWeight((qtyByProduct.get(line.productId) ?? 0) + line.quantity)
          );
          if (line.variantId) {
            let vMap = variantDeltasByProduct.get(line.productId);
            if (!vMap) {
              vMap = new Map<string, number>();
              variantDeltasByProduct.set(line.productId, vMap);
            }
            vMap.set(
              line.variantId,
              roundWeight((vMap.get(line.variantId) ?? 0) - line.quantity)
            );
          }
        }

        const batchIdsByProduct = new Map<string, string[]>();
        for (const productId of qtyByProduct.keys()) {
          const bSnap = await getDocs(
            query(
              collection(firestore, 'productBatches'),
              where('productId', '==', productId),
              where('status', '==', 'active')
            )
          );
          batchIdsByProduct.set(
            productId,
            bSnap.docs.map((d) => d.id)
          );
        }

        return runTransaction(firestore, async (tx) => {
          // 1. READ PHASE — Firestore requires all tx.get() calls before any tx.set()
          const { documentNumber, commitCounter } = await readNextDocNumberInTx(tx, '200');

          const productSnaps = new Map<string, Product>();
          for (const productId of qtyByProduct.keys()) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              productSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          const uniqueBatchIds = new Set<string>();
          for (const ids of batchIdsByProduct.values()) {
            for (const bid of ids) uniqueBatchIds.add(bid);
          }
          const batchesList: ProductBatch[] = [];
          for (const bid of uniqueBatchIds) {
            const bSnap = await tx.get(doc(firestore, 'productBatches', bid));
            if (bSnap.exists()) {
              batchesList.push({ ...(bSnap.data() as ProductBatch), id: bSnap.id });
            }
          }

          let entityData: Entity | null = null;
          if (payload.draftDocument.customerId) {
            const eSnap = await tx.get(doc(firestore, 'entities', payload.draftDocument.customerId));
            if (eSnap.exists()) {
              entityData = { ...(eSnap.data() as Entity), id: eSnap.id };
            }
          }

          // 2. WRITE PHASE — All reads complete
          commitCounter();

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), sanitizeForFirestore(finalDoc));

          let workingBatches = [...batchesList];
          const allTouchedBatchIds = new Set<string>();
          for (const [productId, deducted] of qtyByProduct.entries()) {
            const prod = productSnaps.get(productId);
            if (prod) {
              const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              const updatedProd = applyVariantStockDeltas(
                prod,
                currentQty - deducted,
                variantDeltasByProduct.get(productId)
              );
              tx.set(doc(firestore, 'products', productId), sanitizeForFirestore(updatedProd), {
                merge: true,
              });
            }
            const fefo = deductBatchesFEFO(workingBatches, productId, deducted);
            workingBatches = fefo.updatedBatches;
            fefo.touchedBatchIds.forEach((id) => allTouchedBatchIds.add(id));
          }

          for (const batch of workingBatches) {
            if (allTouchedBatchIds.has(batch.id)) {
              tx.set(doc(firestore, 'productBatches', batch.id), sanitizeForFirestore(batch), {
                merge: true,
              });
            }
          }

          if (entityData) {
            const nextPoints = Math.max(
              0,
              Math.round(entityData.loyaltyPoints - payload.loyaltyRedeemed + payload.loyaltyEarned)
            );
            const nextCredit = roundMoney(entityData.creditBalance + payload.creditCharged);
            const nextHistory: CreditLedgerEntry[] = [...(entityData.creditHistory ?? [])];
            if (payload.creditCharged > 0) {
              nextHistory.unshift({
                id: `cl-${Date.now()}`,
                date: finalDoc.createdAt,
                type: 'charge',
                amount: payload.creditCharged,
                reference: documentNumber,
                method: 'credit',
                note: `POS Sale ${documentNumber} on Credit/Udhar${
                  finalDoc.dueDate ? ` (Promised ${finalDoc.dueDate})` : ''
                }${finalDoc.note ? ` · ${finalDoc.note}` : ''}`,
              });
            }
            tx.set(
              doc(firestore, 'entities', entityData.id),
              sanitizeForFirestore({
                ...entityData,
                creditBalance: nextCredit,
                loyaltyPoints: nextPoints,
                creditHistory: nextHistory,
              }),
              { merge: true }
            );
          }

          return finalDoc;
        });
      },

      async executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument> {
        await ensureClientAuthSession();
        return runTransaction(firestore, async (tx) => {
          // 1. READ PHASE
          const { documentNumber, commitCounter } = await readNextDocNumberInTx(tx, '220');

          const prodSnaps = new Map<string, Product>();
          const uniqueProductIds = new Set(payload.restockItems.map((i) => i.productId));
          for (const productId of uniqueProductIds) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              prodSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          let entityData: Entity | null = null;
          if (payload.draftDocument.customerId && payload.creditReversed > 0) {
            const eSnap = await tx.get(doc(firestore, 'entities', payload.draftDocument.customerId));
            if (eSnap.exists()) {
              entityData = { ...(eSnap.data() as Entity), id: eSnap.id };
            }
          }

          // 2. WRITE PHASE
          commitCounter();

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), sanitizeForFirestore(finalDoc));

          const restockTotals = new Map<string, number>();
          const restockVariantDeltas = new Map<string, Map<string, number>>();
          for (const item of payload.restockItems) {
            restockTotals.set(
              item.productId,
              roundWeight((restockTotals.get(item.productId) ?? 0) + item.quantity)
            );
            if (item.variantId) {
              let vMap = restockVariantDeltas.get(item.productId);
              if (!vMap) {
                vMap = new Map<string, number>();
                restockVariantDeltas.set(item.productId, vMap);
              }
              vMap.set(
                item.variantId,
                roundWeight((vMap.get(item.variantId) ?? 0) + item.quantity)
              );
            }
          }

          for (const [productId, addedQty] of restockTotals.entries()) {
            const prod = prodSnaps.get(productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              const updatedProd = applyVariantStockDeltas(
                prod,
                curr + addedQty,
                restockVariantDeltas.get(productId)
              );
              tx.set(
                doc(firestore, 'products', productId),
                sanitizeForFirestore(updatedProd),
                { merge: true }
              );
            }
          }

          if (entityData && payload.creditReversed > 0) {
            const nextCredit = roundMoney(
              Math.max(0, entityData.creditBalance - payload.creditReversed)
            );
            const nextHistory: CreditLedgerEntry[] = [
              {
                id: `cl-${Date.now()}`,
                date: finalDoc.createdAt,
                type: 'refund',
                amount: payload.creditReversed,
                reference: documentNumber,
                note: `Refund credit from ${documentNumber}`,
              },
              ...(entityData.creditHistory ?? []),
            ];
            tx.set(
              doc(firestore, 'entities', entityData.id),
              sanitizeForFirestore({
                ...entityData,
                creditBalance: nextCredit,
                creditHistory: nextHistory,
              }),
              { merge: true }
            );
          }

          return finalDoc;
        });
      },

      async executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument> {
        await ensureClientAuthSession();
        return runTransaction(firestore, async (tx) => {
          // 1. READ PHASE
          const { documentNumber, commitCounter } = await readNextDocNumberInTx(tx, '100');

          const prodSnaps = new Map<string, Product>();
          const uniqueProductIds = new Set(payload.receivedLines.map((l) => l.productId));
          for (const productId of uniqueProductIds) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              prodSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          // 2. WRITE PHASE
          commitCounter();

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), sanitizeForFirestore(finalDoc));

          for (const line of payload.receivedLines) {
            const prod = prodSnaps.get(line.productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              const updated = {
                ...normalizeProductStock(prod, curr + line.quantity),
                costPrice: line.costPrice > 0 ? roundMoney(line.costPrice) : prod.costPrice,
              };
              tx.set(doc(firestore, 'products', line.productId), sanitizeForFirestore(updated), {
                merge: true,
              });
            }

            const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const newBatch: ProductBatch = {
              id: batchId,
              productId: line.productId,
              batchNumber: line.batchNumber.trim() || `LOT-${documentNumber}`,
              expiryDate: line.expiryDate,
              quantity: line.quantity,
              costPrice: roundMoney(line.costPrice),
              receivedAt: finalDoc.createdAt,
              supplierId: line.supplierId,
              grnDocumentNumber: documentNumber,
              status: 'active',
            };
            tx.set(doc(firestore, 'productBatches', batchId), sanitizeForFirestore(newBatch));
          }

          return finalDoc;
        });
      },

      async executeInventoryCountTransaction(
        payload: InventoryCountPayload
      ): Promise<AroniumDocument> {
        await ensureClientAuthSession();
        return runTransaction(firestore, async (tx) => {
          // 1. READ PHASE
          const { documentNumber, commitCounter } = await readNextDocNumberInTx(tx, '300');
          const prodSnaps = new Map<string, Product>();
          const uniqueProductIds = new Set(payload.adjustments.map((a) => a.productId));
          for (const productId of uniqueProductIds) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              prodSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          // 2. WRITE PHASE
          commitCounter();

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), sanitizeForFirestore(finalDoc));

          for (const adj of payload.adjustments) {
            const prod = prodSnaps.get(adj.productId);
            if (prod) {
              tx.set(
                doc(firestore, 'products', adj.productId),
                sanitizeForFirestore(normalizeProductStock(prod, adj.countedQty)),
                { merge: true }
              );
            }
          }

          return finalDoc;
        });
      },

      async executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument> {
        await ensureClientAuthSession();
        return runTransaction(firestore, async (tx) => {
          // 1. READ PHASE
          const { documentNumber, commitCounter } = await readNextDocNumberInTx(tx, '400');
          const prodSnaps = new Map<string, Product>();
          const uniqueProductIds = new Set(payload.deductions.map((d) => d.productId));
          for (const productId of uniqueProductIds) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              prodSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          // 2. WRITE PHASE
          commitCounter();

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), sanitizeForFirestore(finalDoc));

          for (const ded of payload.deductions) {
            const prod = prodSnaps.get(ded.productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              tx.set(
                doc(firestore, 'products', ded.productId),
                sanitizeForFirestore(normalizeProductStock(prod, curr - ded.quantity)),
                { merge: true }
              );
            }
          }

          return finalDoc;
        });
      },

      async seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }> {
        const keys = Object.keys(CLIENT_SEED_MAP) as ClientCollectionName[];
        let totalRecords = 0;
        for (const colName of keys) {
          const items = structuredClone(CLIENT_SEED_MAP[colName]) as Array<{ id: string }>;
          totalRecords += items.length;
          writeLocalCollection(colName, items, ns);
          notifyLocalListeners(colName, items, ns);
        }

        try {
          await ensureClientAuthSession();
          const batch = writeBatch(firestore);
          for (const colName of keys) {
            const items = CLIENT_SEED_MAP[colName] as Array<{ id: string }>;
            for (const item of items) {
              batch.set(doc(firestore, colName, item.id), sanitizeForFirestore(item), {
                merge: true,
              });
            }
          }
          batch.set(doc(firestore, 'counters', 'doc_100'), { seq: 1 }, { merge: true });
          batch.set(doc(firestore, 'counters', 'doc_200'), { seq: 2 }, { merge: true });
          batch.set(doc(firestore, 'counters', 'doc_220'), { seq: 0 }, { merge: true });
          batch.set(doc(firestore, 'counters', 'doc_230'), { seq: 0 }, { merge: true });
          batch.set(doc(firestore, 'counters', 'doc_300'), { seq: 0 }, { merge: true });
          batch.set(doc(firestore, 'counters', 'doc_400'), { seq: 1 }, { merge: true });

          await batch.commit();
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            console.warn(
              'Client Firestore seedDemoDataToDatabase denied by security rules (seeded locally). Publish updated firestore.client.rules to sync:',
              err
            );
          } else {
            throw err;
          }
        }
        return { seededCollections: keys.length, totalRecords };
      },

      resetDemoData() {
        // Use seedDemoDataToDatabase in cloud mode
      },
    };
  }

  // --- Offline-First Demo / Local Fallback Provider with Atomic Local Transactions ---
  return {
    mode: 'demo',
    namespace: ns,
    subscribe<T extends { id: string }>(
      collectionName: ClientCollectionName,
      onData: (items: T[], hasPendingWrites: boolean) => void
    ): Unsubscribe {
      const initial = readLocalCollection<T>(collectionName, ns);
      onData(initial, false);
      const set = getLocalListenerSet(ns, collectionName);
      set.add(onData);
      return () => {
        set.delete(onData);
      };
    },

    async upsert<T extends { id: string }>(
      collectionName: ClientCollectionName,
      item: T
    ): Promise<void> {
      const current = readLocalCollection<T>(collectionName, ns);
      const idx = current.findIndex((x) => x.id === item.id);
      const next =
        idx >= 0 ? current.map((x) => (x.id === item.id ? item : x)) : [item, ...current];
      writeLocalCollection(collectionName, next, ns);
      notifyLocalListeners(collectionName, next, ns);
    },

    async bulkUpsert<T extends { id: string }>(
      collectionName: ClientCollectionName,
      items: T[]
    ): Promise<number> {
      if (items.length === 0) return 0;
      const current = readLocalCollection<T>(collectionName, ns);
      const byId = new Map<string, T>();
      for (const existing of current) byId.set(existing.id, existing);
      for (const item of items) byId.set(item.id, item);
      const next = Array.from(byId.values());
      writeLocalCollection(collectionName, next, ns);
      notifyLocalListeners(collectionName, next, ns);
      return items.length;
    },

    async remove(collectionName: ClientCollectionName, id: string): Promise<void> {
      const current = readLocalCollection<{ id: string }>(collectionName, ns);
      const next = current.filter((x) => x.id !== id);
      writeLocalCollection(collectionName, next, ns);
      notifyLocalListeners(collectionName, next, ns);
    },

    async executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents', ns);
      const nextSeq = getNextDocumentSequence(docs, '200');
      const documentNumber = formatDocumentNumber('200', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };

      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs, ns);

      const products = readLocalCollection<Product>('products', ns);
      let batches = readLocalCollection<ProductBatch>('productBatches', ns);

      const qtyByProduct = new Map<string, number>();
      const variantDeltasByProduct = new Map<string, Map<string, number>>();
      for (const line of finalDoc.items) {
        qtyByProduct.set(
          line.productId,
          roundWeight((qtyByProduct.get(line.productId) ?? 0) + line.quantity)
        );
        if (line.variantId) {
          let vMap = variantDeltasByProduct.get(line.productId);
          if (!vMap) {
            vMap = new Map<string, number>();
            variantDeltasByProduct.set(line.productId, vMap);
          }
          vMap.set(
            line.variantId,
            roundWeight((vMap.get(line.variantId) ?? 0) - line.quantity)
          );
        }
      }

      const nextProducts = products.map((prod) => {
        const deducted = qtyByProduct.get(prod.id);
        if (!deducted) return prod;
        const fefo = deductBatchesFEFO(batches, prod.id, deducted);
        batches = fefo.updatedBatches;
        const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return applyVariantStockDeltas(
          prod,
          currentQty - deducted,
          variantDeltasByProduct.get(prod.id)
        );
      });

      writeLocalCollection('products', nextProducts, ns);
      writeLocalCollection('productBatches', batches, ns);

      if (finalDoc.customerId) {
        const entities = readLocalCollection<Entity>('entities', ns);
        const nextEntities = entities.map((ent) => {
          if (ent.id !== finalDoc.customerId) return ent;
          const nextPoints = Math.max(
            0,
            Math.round(ent.loyaltyPoints - payload.loyaltyRedeemed + payload.loyaltyEarned)
          );
          const nextCredit = roundMoney(ent.creditBalance + payload.creditCharged);
          const nextHistory: CreditLedgerEntry[] = [...(ent.creditHistory ?? [])];
          if (payload.creditCharged > 0) {
            nextHistory.unshift({
              id: `cl-${Date.now()}`,
              date: finalDoc.createdAt,
              type: 'charge',
              amount: payload.creditCharged,
              reference: documentNumber,
              method: 'credit',
              note: `POS Sale ${documentNumber} on Credit/Udhar${
                finalDoc.dueDate ? ` (Promised ${finalDoc.dueDate})` : ''
              }${finalDoc.note ? ` · ${finalDoc.note}` : ''}`,
            });
          }
          return {
            ...ent,
            loyaltyPoints: nextPoints,
            creditBalance: nextCredit,
            creditHistory: nextHistory,
          };
        });
        writeLocalCollection('entities', nextEntities, ns);
        notifyLocalListeners('entities', nextEntities, ns);
      }

      notifyLocalListeners('documents', nextDocs, ns);
      notifyLocalListeners('products', nextProducts, ns);
      notifyLocalListeners('productBatches', batches, ns);

      return finalDoc;
    },

    async executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents', ns);
      const nextSeq = getNextDocumentSequence(docs, '220');
      const documentNumber = formatDocumentNumber('220', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs, ns);

      const products = readLocalCollection<Product>('products', ns);
      const restockMap = new Map<string, number>();
      const restockVariantDeltas = new Map<string, Map<string, number>>();
      for (const item of payload.restockItems) {
        restockMap.set(
          item.productId,
          roundWeight((restockMap.get(item.productId) ?? 0) + item.quantity)
        );
        if (item.variantId) {
          let vMap = restockVariantDeltas.get(item.productId);
          if (!vMap) {
            vMap = new Map<string, number>();
            restockVariantDeltas.set(item.productId, vMap);
          }
          vMap.set(
            item.variantId,
            roundWeight((vMap.get(item.variantId) ?? 0) + item.quantity)
          );
        }
      }

      const nextProducts = products.map((prod) => {
        const added = restockMap.get(prod.id);
        if (!added) return prod;
        const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return applyVariantStockDeltas(
          prod,
          currentQty + added,
          restockVariantDeltas.get(prod.id)
        );
      });
      writeLocalCollection('products', nextProducts, ns);

      if (finalDoc.customerId && payload.creditReversed > 0) {
        const entities = readLocalCollection<Entity>('entities', ns);
        const nextEntities = entities.map((ent) => {
          if (ent.id !== finalDoc.customerId) return ent;
          return {
            ...ent,
            creditBalance: roundMoney(Math.max(0, ent.creditBalance - payload.creditReversed)),
            creditHistory: [
              {
                id: `cl-${Date.now()}`,
                date: finalDoc.createdAt,
                type: 'refund' as const,
                amount: payload.creditReversed,
                reference: documentNumber,
                note: `Refund credit from ${documentNumber}`,
              },
              ...(ent.creditHistory ?? []),
            ],
          };
        });
        writeLocalCollection('entities', nextEntities, ns);
        notifyLocalListeners('entities', nextEntities, ns);
      }

      notifyLocalListeners('documents', nextDocs, ns);
      notifyLocalListeners('products', nextProducts, ns);

      return finalDoc;
    },

    async executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents', ns);
      const nextSeq = getNextDocumentSequence(docs, '100');
      const documentNumber = formatDocumentNumber('100', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs, ns);

      const products = readLocalCollection<Product>('products', ns);
      const batches = readLocalCollection<ProductBatch>('productBatches', ns);

      const addedByProduct = new Map<string, { qty: number; costPrice: number }>();
      const newBatches: ProductBatch[] = [];

      for (const line of payload.receivedLines) {
        const prev = addedByProduct.get(line.productId);
        addedByProduct.set(line.productId, {
          qty: roundWeight((prev?.qty ?? 0) + line.quantity),
          costPrice: line.costPrice,
        });

        newBatches.push({
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: line.productId,
          batchNumber: line.batchNumber.trim() || `LOT-${documentNumber}`,
          expiryDate: line.expiryDate,
          quantity: line.quantity,
          costPrice: roundMoney(line.costPrice),
          receivedAt: finalDoc.createdAt,
          supplierId: line.supplierId,
          grnDocumentNumber: documentNumber,
          status: 'active',
        });
      }

      const nextProducts = products.map((prod) => {
        const added = addedByProduct.get(prod.id);
        if (!added) return prod;
        const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return {
          ...normalizeProductStock(prod, curr + added.qty),
          costPrice: added.costPrice > 0 ? roundMoney(added.costPrice) : prod.costPrice,
        };
      });

      const nextBatches = [...newBatches, ...batches];
      writeLocalCollection('products', nextProducts, ns);
      writeLocalCollection('productBatches', nextBatches, ns);

      notifyLocalListeners('documents', nextDocs, ns);
      notifyLocalListeners('products', nextProducts, ns);
      notifyLocalListeners('productBatches', nextBatches, ns);

      return finalDoc;
    },

    async executeInventoryCountTransaction(
      payload: InventoryCountPayload
    ): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents', ns);
      const nextSeq = getNextDocumentSequence(docs, '300');
      const documentNumber = formatDocumentNumber('300', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs, ns);

      const adjMap = new Map(payload.adjustments.map((a) => [a.productId, a.countedQty]));
      const products = readLocalCollection<Product>('products', ns);
      const nextProducts = products.map((prod) => {
        if (!adjMap.has(prod.id)) return prod;
        return normalizeProductStock(prod, adjMap.get(prod.id)!);
      });

      writeLocalCollection('products', nextProducts, ns);
      notifyLocalListeners('documents', nextDocs, ns);
      notifyLocalListeners('products', nextProducts, ns);

      return finalDoc;
    },

    async executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents', ns);
      const nextSeq = getNextDocumentSequence(docs, '400');
      const documentNumber = formatDocumentNumber('400', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs, ns);

      const dedMap = new Map(payload.deductions.map((d) => [d.productId, d.quantity]));
      const products = readLocalCollection<Product>('products', ns);
      let batches = readLocalCollection<ProductBatch>('productBatches', ns);

      const nextProducts = products.map((prod) => {
        const ded = dedMap.get(prod.id);
        if (!ded) return prod;
        const fefo = deductBatchesFEFO(batches, prod.id, ded);
        batches = fefo.updatedBatches;
        const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return normalizeProductStock(prod, curr - ded);
      });

      writeLocalCollection('products', nextProducts, ns);
      writeLocalCollection('productBatches', batches, ns);
      notifyLocalListeners('documents', nextDocs, ns);
      notifyLocalListeners('products', nextProducts, ns);
      notifyLocalListeners('productBatches', batches, ns);

      return finalDoc;
    },

    async seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }> {
      let totalRecords = 0;
      const keys = Object.keys(CLIENT_SEED_MAP) as ClientCollectionName[];
      keys.forEach((key) => {
        const fresh = structuredClone(CLIENT_SEED_MAP[key]);
        totalRecords += fresh.length;
        writeLocalCollection(key, fresh, ns);
        notifyLocalListeners(key, fresh, ns);
      });
      return { seededCollections: keys.length, totalRecords };
    },

    resetDemoData() {
      (Object.keys(CLIENT_SEED_MAP) as ClientCollectionName[]).forEach((key) => {
        const fresh = structuredClone(CLIENT_SEED_MAP[key]);
        writeLocalCollection(key, fresh, ns);
        notifyLocalListeners(key, fresh, ns);
      });
    },
  };
}

// ============================================================================
// 6. CLIENT FIREBASE EXPENSES COLLECTION HELPERS (clientDb ONLY)
// ============================================================================

export function subscribeClientExpenses(
  onData: (items: ExpenseRecord[], hasPendingWrites: boolean) => void,
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Unsubscribe {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const activeDb = useCloud ? clientDb : null;
  const listenerSet = getLocalListenerSet(ns, 'expenses');
  listenerSet.add(onData as LocalListener<any>);
  onData(readLocalCollection<ExpenseRecord>('expenses', ns), false);

  if (activeDb) {
    let active = true;
    let cloudUnsub: Unsubscribe | null = null;

    const attachSnapshot = () => {
      if (!active) return;
      const colRef = collection(activeDb, 'expenses');
      cloudUnsub = onSnapshot(
        colRef,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!active) return;
          if (snapshot.empty && !snapshot.metadata.fromCache) {
            writeLocalCollection('expenses', [], ns);
            onData([], false);
            return;
          }
          const docs = snapshot.docs.map((d) => ({ ...(d.data() as ExpenseRecord), id: d.id }));
          writeLocalCollection('expenses', docs, ns);
          onData(docs, snapshot.metadata.hasPendingWrites);
        },
        (error) => {
          console.warn('Client Firestore listener error on expenses, using local cache:', error);
          onData(readLocalCollection<ExpenseRecord>('expenses', ns), false);
        }
      );
    };

    if (clientAuth && !clientAuth.currentUser) {
      void ensureClientAuthSession()
        .then(() => {
          attachSnapshot();
        })
        .catch(() => {
          attachSnapshot();
        });
    } else {
      attachSnapshot();
    }

    return () => {
      active = false;
      listenerSet.delete(onData as LocalListener<any>);
      if (cloudUnsub) cloudUnsub();
    };
  }

  return () => {
    listenerSet.delete(onData as LocalListener<any>);
  };
}

export async function loadExpensesFromClientDb(
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<ExpenseRecord[]> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const activeDb = useCloud ? clientDb : null;

  if (activeDb) {
    try {
      await ensureClientAuthSession();
      const snapshot = await getDocs(collection(activeDb, 'expenses'));
      const docs = snapshot.docs.map((d) => ({ ...(d.data() as ExpenseRecord), id: d.id }));
      writeLocalCollection('expenses', docs, ns);
      return docs;
    } catch (error) {
      console.warn('Failed to load expenses from Client Firestore, using local cache:', error);
    }
  }

  return readLocalCollection<ExpenseRecord>('expenses', ns);
}

export async function saveExpenseToClientDb(
  expense: ExpenseRecord,
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<void> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const current = readLocalCollection<ExpenseRecord>('expenses', ns);
  const idx = current.findIndex((x) => x.id === expense.id);
  const next =
    idx >= 0 ? current.map((x) => (x.id === expense.id ? expense : x)) : [expense, ...current];
  writeLocalCollection('expenses', next, ns);
  notifyLocalListeners('expenses', next, ns);

  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      await setDoc(doc(activeDb, 'expenses', expense.id), sanitizeForFirestore(expense), {
        merge: true,
      });
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn('Client Firestore expense save denied by security rules (saved locally):', err);
      } else {
        throw err;
      }
    }
  }
}

export async function deleteExpenseFromClientDb(
  expenseId: string,
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<void> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const current = readLocalCollection<ExpenseRecord>('expenses', ns);
  const next = current.filter((x) => x.id !== expenseId);
  writeLocalCollection('expenses', next, ns);
  notifyLocalListeners('expenses', next, ns);

  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      await deleteDoc(doc(activeDb, 'expenses', expenseId));
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore expense delete denied by security rules (removed locally):',
          err
        );
      } else {
        throw err;
      }
    }
  }
}

export async function loadAuditLogsFromClientDb(
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<AuditLogEntry[]> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      const snap = await getDocs(collection(activeDb, 'audit_logs'));
      const items = snap.docs
        .map((d) => ({ ...(d.data() as AuditLogEntry), id: d.id }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      writeLocalCollection('audit_logs', items, ns);
      notifyLocalListeners('audit_logs', items, ns);
      return items;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore audit_logs read denied by security rules (using local cache):',
          err
        );
      } else {
        throw err;
      }
    }
  }

  return readLocalCollection<AuditLogEntry>('audit_logs', ns).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function saveAuditLogToClientDb(
  entry: AuditLogEntry,
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<void> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const current = readLocalCollection<AuditLogEntry>('audit_logs', ns);
  const deduped = [entry, ...current.filter((x) => x.id !== entry.id)].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLocalCollection('audit_logs', deduped, ns);
  notifyLocalListeners('audit_logs', deduped, ns);

  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      await setDoc(doc(activeDb, 'audit_logs', entry.id), sanitizeForFirestore(entry));
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore audit log save denied by security rules (saved locally):',
          err
        );
      } else {
        throw err;
      }
    }
  }
}

export async function loadAttendanceFromClientDb(
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<AttendanceRecord[]> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      const snap = await getDocs(collection(activeDb, 'attendance'));
      const items = snap.docs
        .map((d) => ({ ...(d.data() as AttendanceRecord), id: d.id }))
        .sort((a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime());
      writeLocalCollection('attendance', items, ns);
      notifyLocalListeners('attendance', items, ns);
      return items;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore attendance read denied by security rules (using local cache):',
          err
        );
      } else {
        console.warn('Failed to load attendance from Client Firestore, using local cache:', err);
      }
    }
  }

  return readLocalCollection<AttendanceRecord>('attendance', ns).sort(
    (a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime()
  );
}

export async function saveAttendanceToClientDb(
  record: AttendanceRecord,
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<void> {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const current = readLocalCollection<AttendanceRecord>('attendance', ns);
  const deduped = [record, ...current.filter((x) => x.id !== record.id)].sort(
    (a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime()
  );
  writeLocalCollection('attendance', deduped, ns);
  notifyLocalListeners('attendance', deduped, ns);

  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      await setDoc(doc(activeDb, 'attendance', record.id), sanitizeForFirestore(record), {
        merge: true,
      });
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore attendance save denied by security rules (saved locally):',
          err
        );
      } else {
        console.warn('Failed to save attendance to Client Firestore (cached locally):', err);
      }
    }
  }
}

export function subscribeAttendanceFromClientDb(
  namespace = 'DEMO',
  onData: (items: AttendanceRecord[], hasPendingWrites: boolean) => void,
  useCloud = isClientFirebaseConnected()
): Unsubscribe {
  const ns = normalizeShopCode(namespace || 'DEMO');
  const listenerSet = getLocalListenerSet(ns, 'attendance');
  listenerSet.add(onData as LocalListener<unknown>);
  onData(readLocalCollection<AttendanceRecord>('attendance', ns), false);

  let unsubRemote: Unsubscribe | null = null;
  let cancelled = false;
  const activeDb = useCloud ? clientDb : null;

  if (activeDb) {
    void (async () => {
      try {
        await ensureClientAuthSession();
        if (cancelled) return;
        const colRef = collection(activeDb, 'attendance');
        unsubRemote = onSnapshot(
          colRef,
          (snapshot) => {
            const items = snapshot.docs
              .map((d) => ({ ...(d.data() as AttendanceRecord), id: d.id }))
              .sort((a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime());
            writeLocalCollection('attendance', items, ns);
            onData(items, snapshot.metadata.hasPendingWrites);
          },
          (error) => {
            console.warn(
              'Client Firestore listener error on attendance, using local cache:',
              error
            );
            onData(readLocalCollection<AttendanceRecord>('attendance', ns), false);
          }
        );
      } catch (err) {
        console.warn('Could not attach attendance listener, using local cache:', err);
      }
    })();
  }

  return () => {
    cancelled = true;
    listenerSet.delete(onData as LocalListener<unknown>);
    if (unsubRemote) unsubRemote();
  };
}

/**
 * Deletes archived invoice documents from Client Firebase (`clientDb`) `documents` collection
 * in safe Firestore `writeBatch` chunks (max 400 documents per batch). Never touches `masterDb`.
 */
export async function deleteArchivedDocumentsFromClientDb(
  docIds: string[],
  namespace = 'DEMO',
  useCloud = isClientFirebaseConnected()
): Promise<number> {
  const uniqueIds = Array.from(
    new Set(docIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
  );
  if (uniqueIds.length === 0) return 0;

  const idSet = new Set(uniqueIds);
  const ns = normalizeShopCode(namespace || 'DEMO');
  const currentLocal = readLocalCollection<AroniumDocument>('documents', ns);
  const remainingLocal = currentLocal.filter((item) => !idSet.has(item.id));
  writeLocalCollection('documents', remainingLocal, ns);
  notifyLocalListeners('documents', remainingLocal, ns);

  const activeDb = useCloud ? clientDb : null;
  if (activeDb) {
    try {
      await ensureClientAuthSession();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(activeDb);
        for (const docId of chunk) {
          batch.delete(doc(activeDb, 'documents', docId));
        }
        await batch.commit();
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore invoice archive delete denied by security rules (removed locally). Publish updated firestore.client.rules to sync:',
          err
        );
      } else {
        throw err;
      }
    }
  }

  return uniqueIds.length;
}

const RESTORABLE_CLIENT_COLLECTIONS = new Set<ClientCollectionName>([
  'products',
  'productBatches',
  'categories',
  'entities',
  'documents',
  'expenses',
  'staff',
  'branches',
  'z_reports',
  'cash_movements',
  'promotions',
  'settings',
]);

/**
 * Restores a backup map of Client DB collections (`products`, `productBatches`, `categories`,
 * `entities`, `documents`, `expenses`, `staff`, `branches`, `z_reports`, `cash_movements`,
 * `promotions`, `settings`) into Client Firebase (`clientDb`) in safe `writeBatch` chunks
 * (max 400 writes per batch) using `set(..., { merge: true })`. Never touches `masterDb`.
 */
export async function restoreBackupToClientDb(
  collectionsMap: Record<string, Array<Record<string, any>>>,
  onProgress?: (done: number, total: number) => void,
  namespace?: string,
  useCloud = isClientFirebaseConnected()
): Promise<{ restoredCount: number }> {
  const ns = normalizeShopCode(namespace || getSavedClientBinding()?.shopCode || 'DEMO');
  const preparedByCollection = new Map<ClientCollectionName, Map<string, Record<string, any>>>();
  const operations: Array<{
    collectionName: ClientCollectionName;
    id: string;
    data: Record<string, any>;
  }> = [];

  for (const [rawKey, rawItems] of Object.entries(collectionsMap || {})) {
    if (!RESTORABLE_CLIENT_COLLECTIONS.has(rawKey as ClientCollectionName)) continue;
    if (!Array.isArray(rawItems) || rawItems.length === 0) continue;

    const collectionName = rawKey as ClientCollectionName;
    let dedupMap = preparedByCollection.get(collectionName);
    if (!dedupMap) {
      dedupMap = new Map<string, Record<string, any>>();
      preparedByCollection.set(collectionName, dedupMap);
    }

    for (let idx = 0; idx < rawItems.length; idx++) {
      const rawItem = rawItems[idx];
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;

      const rawId = typeof rawItem.id === 'string' ? rawItem.id.trim() : '';
      const docId =
        rawId ||
        (collectionName === 'settings' ? 'default' : `restored-${collectionName}-${idx + 1}`);

      const prepared = sanitizeForFirestore({
        ...rawItem,
        id: docId,
      }) as Record<string, any>;

      if (typeof prepared.name === 'string') {
        const maxLen =
          collectionName === 'categories'
            ? 115
            : collectionName === 'staff' || collectionName === 'branches'
              ? 145
              : collectionName === 'products' || collectionName === 'entities'
                ? 195
                : 0;
        if (maxLen > 0) {
          prepared.name = prepared.name.trim().slice(0, maxLen) || 'Unnamed';
        }
      }

      if (collectionName === 'documents') {
        if (typeof prepared.type !== 'string' || !prepared.type.trim()) {
          prepared.type = '200';
        } else {
          prepared.type = prepared.type.trim().slice(0, 20);
        }
      }

      dedupMap.set(docId, prepared);
    }
  }

  for (const [collectionName, dedupMap] of preparedByCollection.entries()) {
    for (const [docId, data] of dedupMap.entries()) {
      operations.push({ collectionName, id: docId, data });
    }
  }

  const total = operations.length;
  if (total === 0) {
    onProgress?.(0, 0);
    return { restoredCount: 0 };
  }

  // Merge restored records into local storage cache and notify subscribers immediately
  for (const [collectionName, dedupMap] of preparedByCollection.entries()) {
    const currentLocal = readLocalCollection<{ id: string }>(collectionName, ns);
    if (collectionName === 'settings') {
      const restoredSettings = Array.from(dedupMap.values()) as Array<{ id: string }>;
      const mergedMap = new Map<string, { id: string }>();
      for (const item of restoredSettings) mergedMap.set(item.id, item);
      for (const existing of currentLocal) {
        if (!mergedMap.has(existing.id)) mergedMap.set(existing.id, existing);
      }
      const nextAll = Array.from(mergedMap.values());
      writeLocalCollection(collectionName, nextAll, ns);
      notifyLocalListeners(collectionName, nextAll, ns);
    } else {
      const byId = new Map<string, { id: string }>();
      for (const existing of currentLocal) byId.set(existing.id, existing);
      for (const [docId, item] of dedupMap.entries()) {
        byId.set(docId, item as { id: string });
      }
      const nextAll = Array.from(byId.values());
      writeLocalCollection(collectionName, nextAll, ns);
      notifyLocalListeners(collectionName, nextAll, ns);
    }
  }

  const CHUNK_SIZE = 400;
  const activeDb = useCloud ? clientDb : null;
  let done = 0;
  onProgress?.(0, total);

  if (activeDb) {
    try {
      await ensureClientAuthSession();
      for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
        const chunk = operations.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(activeDb);
        for (const op of chunk) {
          batch.set(doc(activeDb, op.collectionName, op.id), op.data, { merge: true });
        }
        await batch.commit();
        done += chunk.length;
        onProgress?.(done, total);
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn(
          'Client Firestore backup restore denied by security rules (restored locally). Publish updated firestore.client.rules to sync:',
          err
        );
        onProgress?.(total, total);
      } else {
        throw err;
      }
    }
  } else {
    for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
      const chunk = operations.slice(i, i + CHUNK_SIZE);
      await Promise.resolve();
      done += chunk.length;
      onProgress?.(done, total);
    }
  }

  return { restoredCount: total };
}

export type TypedCollections = {
  products: Product[];
  productBatches: ProductBatch[];
  categories: Category[];
  entities: Entity[];
  staff: StaffMember[];
  held_orders: HeldOrder[];
  documents: AroniumDocument[];
  cash_movements: CashMovement[];
  expenses: ExpenseRecord[];
  promotions: Promotion[];
  z_reports: ZReportArchive[];
  branches: Branch[];
  settings: StoreSettings[];
};

export type { DocumentLineItem, PaymentSplit };
