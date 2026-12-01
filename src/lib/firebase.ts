import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  setDoc,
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
  AroniumDocument,
  Branch,
  CashMovement,
  Category,
  CreditLedgerEntry,
  DocumentLineItem,
  DocumentType,
  Entity,
  HeldOrder,
  PaymentSplit,
  Product,
  ProductBatch,
  Promotion,
  StaffMember,
  StoreSettings,
  StoreTenant,
  ZReportArchive,
} from '../types/pos';
import {
  deductBatchesFEFO,
  formatDocumentNumber,
  getNextDocumentSequence,
  roundMoney,
  roundWeight,
} from '../utils/posEngine';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.authDomain &&
    firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);

    try {
      db = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      try {
        db = initializeFirestore(app, {
          localCache: persistentLocalCache(),
        });
      } catch {
        db = getFirestore(app);
      }
    }
  } catch (err) {
    console.warn('Grafino POS Firebase initialization fell back to local Demo Mode:', err);
    app = null;
    auth = null;
    db = null;
  }
}

export { app, auth, db };

export async function signInAdminWithEmail(email: string, password: string): Promise<User> {
  if (!auth) {
    throw new Error(
      'Firebase credentials (VITE_FIREBASE_*) are not configured in this environment. Use Launch Demo Mode to start immediately.'
    );
  }
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function signOutAdmin(): Promise<void> {
  if (auth) {
    await signOut(auth);
  }
}

// --- Offline-First Demo / Fallback Storage Provider (v8 Credit/Udhar & Reports Schema) ---
const STORAGE_PREFIX = 'grafino_pos_v8_';

export type CollectionName =
  | 'stores'
  | 'products'
  | 'productBatches'
  | 'categories'
  | 'entities'
  | 'staff'
  | 'held_orders'
  | 'documents'
  | 'cash_movements'
  | 'promotions'
  | 'z_reports'
  | 'branches'
  | 'settings';

const SEED_MAP: Record<CollectionName, unknown[]> = {
  stores: SEED_STORES,
  products: SEED_PRODUCTS,
  productBatches: SEED_BATCHES,
  categories: SEED_CATEGORIES,
  entities: SEED_ENTITIES,
  staff: SEED_STAFF,
  held_orders: SEED_HELD_ORDERS,
  documents: SEED_ALL_DOCUMENTS,
  cash_movements: SEED_CASH_MOVEMENTS,
  promotions: SEED_PROMOTIONS,
  z_reports: SEED_Z_REPORTS,
  branches: SEED_BRANCHES,
  settings: [SEED_SETTINGS],
};

function readLocalCollection<T>(name: CollectionName): T[] {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${name}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as T[];
      }
    }
  } catch {
    // Fallback to seed data if storage is unavailable
  }
  const seeded = structuredClone(SEED_MAP[name]) as T[];
  writeLocalCollection(name, seeded);
  return seeded;
}

function writeLocalCollection<T>(name: CollectionName, data: T[]): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${name}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

type LocalListener<T> = (items: T[], hasPendingWrites: boolean) => void;
const localListeners: Record<CollectionName, Set<LocalListener<any>>> = {
  stores: new Set(),
  products: new Set(),
  productBatches: new Set(),
  categories: new Set(),
  entities: new Set(),
  staff: new Set(),
  held_orders: new Set(),
  documents: new Set(),
  cash_movements: new Set(),
  promotions: new Set(),
  z_reports: new Set(),
  branches: new Set(),
  settings: new Set(),
};

function notifyLocalListeners<T>(name: CollectionName, items: T[]) {
  for (const listener of localListeners[name]) {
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
  restockItems: Array<{ productId: string; quantity: number; isWeighed: boolean }>;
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
  subscribe<T extends { id: string }>(
    collectionName: CollectionName,
    onData: (items: T[], hasPendingWrites: boolean) => void
  ): Unsubscribe;
  upsert<T extends { id: string }>(collectionName: CollectionName, item: T): Promise<void>;
  remove(collectionName: CollectionName, id: string): Promise<void>;
  executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument>;
  executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument>;
  executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument>;
  executeInventoryCountTransaction(payload: InventoryCountPayload): Promise<AroniumDocument>;
  executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument>;
  seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }>;
  resetDemoData(): void;
}

function normalizeProductStock(prod: Product, nextQty: number): Product {
  const safe = prod.isWeighed ? roundWeight(Math.max(0, nextQty)) : Math.max(0, Math.round(nextQty * 100) / 100);
  return { ...prod, stock: safe, stockQty: safe };
}

export function createPOSDataProvider(useCloud: boolean): POSDataProvider {
  const activeCloud = Boolean(useCloud && isFirebaseConfigured && db);

  if (activeCloud && db) {
    const firestore = db;

    const getNextDocNumberInTx = async (
      tx: Parameters<Parameters<typeof runTransaction>[1]>[0],
      type: DocumentType
    ): Promise<string> => {
      const counterRef = doc(firestore, 'counters', `doc_${type}`);
      const snap = await tx.get(counterRef);
      const currentSeq = snap.exists() ? Number((snap.data() as { seq?: number }).seq ?? 0) : 0;
      const nextSeq = currentSeq + 1;
      tx.set(counterRef, { seq: nextSeq, updatedAt: new Date().toISOString() }, { merge: true });
      return formatDocumentNumber(type, nextSeq);
    };

    return {
      mode: 'firebase',
      subscribe<T extends { id: string }>(
        collectionName: CollectionName,
        onData: (items: T[], hasPendingWrites: boolean) => void
      ): Unsubscribe {
        const colRef = collection(firestore, collectionName);
        return onSnapshot(
          colRef,
          { includeMetadataChanges: true },
          (snapshot) => {
            if (snapshot.empty && !snapshot.metadata.fromCache) {
              const defaults = SEED_MAP[collectionName] as T[];
              for (const item of defaults) {
                void setDoc(doc(firestore, collectionName, item.id), item);
              }
              onData(defaults, true);
              return;
            }
            const docs = snapshot.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
            onData(docs, snapshot.metadata.hasPendingWrites);
          },
          (error) => {
            console.warn(`Firestore listener error on ${collectionName}, using local fallback:`, error);
            onData(readLocalCollection<T>(collectionName), false);
          }
        );
      },

      async upsert<T extends { id: string }>(collectionName: CollectionName, item: T): Promise<void> {
        const current = readLocalCollection<T>(collectionName);
        const idx = current.findIndex((x) => x.id === item.id);
        const next = idx >= 0 ? current.map((x) => (x.id === item.id ? item : x)) : [item, ...current];
        writeLocalCollection(collectionName, next);
        await setDoc(doc(firestore, collectionName, item.id), item, { merge: true });
      },

      async remove(collectionName: CollectionName, id: string): Promise<void> {
        const current = readLocalCollection<{ id: string }>(collectionName);
        writeLocalCollection(
          collectionName,
          current.filter((x) => x.id !== id)
        );
        await deleteDoc(doc(firestore, collectionName, id));
      },

      async executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument> {
        // Pre-query active batches per involved product so we can lock & update them inside runTransaction
        const qtyByProduct = new Map<string, number>();
        for (const line of payload.draftDocument.items) {
          qtyByProduct.set(line.productId, roundWeight((qtyByProduct.get(line.productId) ?? 0) + line.quantity));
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
          // 1. Sequential Aronium document number (200-00001...)
          const documentNumber = await getNextDocNumberInTx(tx, '200');

          // 2. Read all affected products
          const productSnaps = new Map<string, Product>();
          for (const productId of qtyByProduct.keys()) {
            const pSnap = await tx.get(doc(firestore, 'products', productId));
            if (pSnap.exists()) {
              productSnaps.set(productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          // 3. Read all active batches for FEFO deduction
          const batchesList: ProductBatch[] = [];
          for (const ids of batchIdsByProduct.values()) {
            for (const bid of ids) {
              const bSnap = await tx.get(doc(firestore, 'productBatches', bid));
              if (bSnap.exists()) {
                batchesList.push({ ...(bSnap.data() as ProductBatch), id: bSnap.id });
              }
            }
          }

          // 4. Read customer entity if attached
          let entityData: Entity | null = null;
          if (payload.draftDocument.customerId) {
            const eSnap = await tx.get(doc(firestore, 'entities', payload.draftDocument.customerId));
            if (eSnap.exists()) {
              entityData = { ...(eSnap.data() as Entity), id: eSnap.id };
            }
          }

          // 5. Write Aronium Sales Document (200-XXXXX)
          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), finalDoc);

          // 6. Decrement product stockQty & deduct oldest active batches (FEFO)
          let workingBatches = [...batchesList];
          const allTouchedBatchIds = new Set<string>();
          for (const [productId, deducted] of qtyByProduct.entries()) {
            const prod = productSnaps.get(productId);
            if (prod) {
              const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              const updatedProd = normalizeProductStock(prod, currentQty - deducted);
              tx.set(doc(firestore, 'products', productId), updatedProd, { merge: true });
            }
            const fefo = deductBatchesFEFO(workingBatches, productId, deducted);
            workingBatches = fefo.updatedBatches;
            fefo.touchedBatchIds.forEach((id) => allTouchedBatchIds.add(id));
          }

          for (const batch of workingBatches) {
            if (allTouchedBatchIds.has(batch.id)) {
              tx.set(doc(firestore, 'productBatches', batch.id), batch, { merge: true });
            }
          }

          // 7. Update customer's creditBalance & loyaltyPoints in entities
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
              {
                ...entityData,
                creditBalance: nextCredit,
                loyaltyPoints: nextPoints,
                creditHistory: nextHistory,
              },
              { merge: true }
            );
          }

          return finalDoc;
        });
      },

      async executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument> {
        return runTransaction(firestore, async (tx) => {
          const documentNumber = await getNextDocNumberInTx(tx, '220');

          const prodSnaps = new Map<string, Product>();
          for (const item of payload.restockItems) {
            const pSnap = await tx.get(doc(firestore, 'products', item.productId));
            if (pSnap.exists()) {
              prodSnaps.set(item.productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          let entityData: Entity | null = null;
          if (payload.draftDocument.customerId && payload.creditReversed > 0) {
            const eSnap = await tx.get(doc(firestore, 'entities', payload.draftDocument.customerId));
            if (eSnap.exists()) {
              entityData = { ...(eSnap.data() as Entity), id: eSnap.id };
            }
          }

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), finalDoc);

          for (const item of payload.restockItems) {
            const prod = prodSnaps.get(item.productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              tx.set(
                doc(firestore, 'products', item.productId),
                normalizeProductStock(prod, curr + item.quantity),
                { merge: true }
              );
            }
          }

          if (entityData && payload.creditReversed > 0) {
            const nextCredit = roundMoney(Math.max(0, entityData.creditBalance - payload.creditReversed));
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
              { ...entityData, creditBalance: nextCredit, creditHistory: nextHistory },
              { merge: true }
            );
          }

          return finalDoc;
        });
      },

      async executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument> {
        return runTransaction(firestore, async (tx) => {
          const documentNumber = await getNextDocNumberInTx(tx, '100');

          const prodSnaps = new Map<string, Product>();
          for (const line of payload.receivedLines) {
            const pSnap = await tx.get(doc(firestore, 'products', line.productId));
            if (pSnap.exists()) {
              prodSnaps.set(line.productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), finalDoc);

          for (const line of payload.receivedLines) {
            const prod = prodSnaps.get(line.productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              const updated = {
                ...normalizeProductStock(prod, curr + line.quantity),
                costPrice: line.costPrice > 0 ? roundMoney(line.costPrice) : prod.costPrice,
              };
              tx.set(doc(firestore, 'products', line.productId), updated, { merge: true });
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
            tx.set(doc(firestore, 'productBatches', batchId), newBatch);
          }

          return finalDoc;
        });
      },

      async executeInventoryCountTransaction(payload: InventoryCountPayload): Promise<AroniumDocument> {
        return runTransaction(firestore, async (tx) => {
          const documentNumber = await getNextDocNumberInTx(tx, '300');
          const prodSnaps = new Map<string, Product>();
          for (const adj of payload.adjustments) {
            const pSnap = await tx.get(doc(firestore, 'products', adj.productId));
            if (pSnap.exists()) {
              prodSnaps.set(adj.productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), finalDoc);

          for (const adj of payload.adjustments) {
            const prod = prodSnaps.get(adj.productId);
            if (prod) {
              tx.set(
                doc(firestore, 'products', adj.productId),
                normalizeProductStock(prod, adj.countedQty),
                { merge: true }
              );
            }
          }

          return finalDoc;
        });
      },

      async executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument> {
        return runTransaction(firestore, async (tx) => {
          const documentNumber = await getNextDocNumberInTx(tx, '400');
          const prodSnaps = new Map<string, Product>();
          for (const ded of payload.deductions) {
            const pSnap = await tx.get(doc(firestore, 'products', ded.productId));
            if (pSnap.exists()) {
              prodSnaps.set(ded.productId, { ...(pSnap.data() as Product), id: pSnap.id });
            }
          }

          const finalDoc: AroniumDocument = {
            ...payload.draftDocument,
            documentNumber,
            receiptNumber: documentNumber,
          };
          tx.set(doc(firestore, 'documents', finalDoc.id), finalDoc);

          for (const ded of payload.deductions) {
            const prod = prodSnaps.get(ded.productId);
            if (prod) {
              const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
              tx.set(
                doc(firestore, 'products', ded.productId),
                normalizeProductStock(prod, curr - ded.quantity),
                { merge: true }
              );
            }
          }

          return finalDoc;
        });
      },

      async seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }> {
        const batch = writeBatch(firestore);
        let totalRecords = 0;
        const keys = Object.keys(SEED_MAP) as CollectionName[];
        for (const colName of keys) {
          const items = SEED_MAP[colName] as Array<{ id: string }>;
          for (const item of items) {
            batch.set(doc(firestore, colName, item.id), item, { merge: true });
            totalRecords += 1;
          }
        }
        // Seed initial counters matching seed documents
        batch.set(doc(firestore, 'counters', 'doc_100'), { seq: 1 }, { merge: true });
        batch.set(doc(firestore, 'counters', 'doc_200'), { seq: 2 }, { merge: true });
        batch.set(doc(firestore, 'counters', 'doc_220'), { seq: 0 }, { merge: true });
        batch.set(doc(firestore, 'counters', 'doc_230'), { seq: 0 }, { merge: true });
        batch.set(doc(firestore, 'counters', 'doc_300'), { seq: 0 }, { merge: true });
        batch.set(doc(firestore, 'counters', 'doc_400'), { seq: 1 }, { merge: true });

        await batch.commit();
        return { seededCollections: keys.length, totalRecords };
      },

      resetDemoData() {
        // Use seedDemoDataToDatabase in cloud mode
      },
    };
  }

  // --- Automatic Demo / Offline-First Fallback Provider with Atomic Local Transactions ---
  return {
    mode: 'demo',
    subscribe<T extends { id: string }>(
      collectionName: CollectionName,
      onData: (items: T[], hasPendingWrites: boolean) => void
    ): Unsubscribe {
      const initial = readLocalCollection<T>(collectionName);
      onData(initial, false);
      localListeners[collectionName].add(onData);
      return () => {
        localListeners[collectionName].delete(onData);
      };
    },

    async upsert<T extends { id: string }>(collectionName: CollectionName, item: T): Promise<void> {
      const current = readLocalCollection<T>(collectionName);
      const idx = current.findIndex((x) => x.id === item.id);
      const next = idx >= 0 ? current.map((x) => (x.id === item.id ? item : x)) : [item, ...current];
      writeLocalCollection(collectionName, next);
      notifyLocalListeners(collectionName, next);
    },

    async remove(collectionName: CollectionName, id: string): Promise<void> {
      const current = readLocalCollection<{ id: string }>(collectionName);
      const next = current.filter((x) => x.id !== id);
      writeLocalCollection(collectionName, next);
      notifyLocalListeners(collectionName, next);
    },

    async executeSaleTransaction(payload: SaleTransactionPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents');
      const nextSeq = getNextDocumentSequence(docs, '200');
      const documentNumber = formatDocumentNumber('200', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };

      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs);

      // Decrement products stockQty + FEFO deduct batches
      const products = readLocalCollection<Product>('products');
      let batches = readLocalCollection<ProductBatch>('productBatches');

      const qtyByProduct = new Map<string, number>();
      for (const line of finalDoc.items) {
        qtyByProduct.set(line.productId, roundWeight((qtyByProduct.get(line.productId) ?? 0) + line.quantity));
      }

      const nextProducts = products.map((prod) => {
        const deducted = qtyByProduct.get(prod.id);
        if (!deducted) return prod;
        const fefo = deductBatchesFEFO(batches, prod.id, deducted);
        batches = fefo.updatedBatches;
        const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return normalizeProductStock(prod, currentQty - deducted);
      });

      writeLocalCollection('products', nextProducts);
      writeLocalCollection('productBatches', batches);

      // Update entity Khata creditBalance and loyaltyPoints
      if (finalDoc.customerId) {
        const entities = readLocalCollection<Entity>('entities');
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
        writeLocalCollection('entities', nextEntities);
        notifyLocalListeners('entities', nextEntities);
      }

      notifyLocalListeners('documents', nextDocs);
      notifyLocalListeners('products', nextProducts);
      notifyLocalListeners('productBatches', batches);

      return finalDoc;
    },

    async executeRefundTransaction(payload: RefundTransactionPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents');
      const nextSeq = getNextDocumentSequence(docs, '220');
      const documentNumber = formatDocumentNumber('220', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs);

      // Add undamaged returned items back into stock
      const products = readLocalCollection<Product>('products');
      const restockMap = new Map<string, number>();
      for (const item of payload.restockItems) {
        restockMap.set(item.productId, roundWeight((restockMap.get(item.productId) ?? 0) + item.quantity));
      }

      const nextProducts = products.map((prod) => {
        const added = restockMap.get(prod.id);
        if (!added) return prod;
        const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return normalizeProductStock(prod, currentQty + added);
      });
      writeLocalCollection('products', nextProducts);

      if (finalDoc.customerId && payload.creditReversed > 0) {
        const entities = readLocalCollection<Entity>('entities');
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
        writeLocalCollection('entities', nextEntities);
        notifyLocalListeners('entities', nextEntities);
      }

      notifyLocalListeners('documents', nextDocs);
      notifyLocalListeners('products', nextProducts);

      return finalDoc;
    },

    async executePurchaseGRNTransaction(payload: PurchaseGRNPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents');
      const nextSeq = getNextDocumentSequence(docs, '100');
      const documentNumber = formatDocumentNumber('100', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs);

      const products = readLocalCollection<Product>('products');
      const batches = readLocalCollection<ProductBatch>('productBatches');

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
      writeLocalCollection('products', nextProducts);
      writeLocalCollection('productBatches', nextBatches);

      notifyLocalListeners('documents', nextDocs);
      notifyLocalListeners('products', nextProducts);
      notifyLocalListeners('productBatches', nextBatches);

      return finalDoc;
    },

    async executeInventoryCountTransaction(payload: InventoryCountPayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents');
      const nextSeq = getNextDocumentSequence(docs, '300');
      const documentNumber = formatDocumentNumber('300', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs);

      const adjMap = new Map(payload.adjustments.map((a) => [a.productId, a.countedQty]));
      const products = readLocalCollection<Product>('products');
      const nextProducts = products.map((prod) => {
        if (!adjMap.has(prod.id)) return prod;
        return normalizeProductStock(prod, adjMap.get(prod.id)!);
      });

      writeLocalCollection('products', nextProducts);
      notifyLocalListeners('documents', nextDocs);
      notifyLocalListeners('products', nextProducts);

      return finalDoc;
    },

    async executeLossDamageTransaction(payload: LossDamagePayload): Promise<AroniumDocument> {
      const docs = readLocalCollection<AroniumDocument>('documents');
      const nextSeq = getNextDocumentSequence(docs, '400');
      const documentNumber = formatDocumentNumber('400', nextSeq);

      const finalDoc: AroniumDocument = {
        ...payload.draftDocument,
        documentNumber,
        receiptNumber: documentNumber,
      };
      const nextDocs = [finalDoc, ...docs];
      writeLocalCollection('documents', nextDocs);

      const dedMap = new Map(payload.deductions.map((d) => [d.productId, d.quantity]));
      const products = readLocalCollection<Product>('products');
      let batches = readLocalCollection<ProductBatch>('productBatches');

      const nextProducts = products.map((prod) => {
        const ded = dedMap.get(prod.id);
        if (!ded) return prod;
        const fefo = deductBatchesFEFO(batches, prod.id, ded);
        batches = fefo.updatedBatches;
        const curr = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
        return normalizeProductStock(prod, curr - ded);
      });

      writeLocalCollection('products', nextProducts);
      writeLocalCollection('productBatches', batches);
      notifyLocalListeners('documents', nextDocs);
      notifyLocalListeners('products', nextProducts);
      notifyLocalListeners('productBatches', batches);

      return finalDoc;
    },

    async seedDemoDataToDatabase(): Promise<{ seededCollections: number; totalRecords: number }> {
      let totalRecords = 0;
      const keys = Object.keys(SEED_MAP) as CollectionName[];
      keys.forEach((key) => {
        const fresh = structuredClone(SEED_MAP[key]);
        totalRecords += fresh.length;
        writeLocalCollection(key, fresh);
        notifyLocalListeners(key, fresh);
      });
      return { seededCollections: keys.length, totalRecords };
    },

    resetDemoData() {
      (Object.keys(SEED_MAP) as CollectionName[]).forEach((key) => {
        const fresh = structuredClone(SEED_MAP[key]);
        writeLocalCollection(key, fresh);
        notifyLocalListeners(key, fresh);
      });
    },
  };
}

export type TypedCollections = {
  stores: StoreTenant[];
  products: Product[];
  productBatches: ProductBatch[];
  categories: Category[];
  entities: Entity[];
  staff: StaffMember[];
  held_orders: HeldOrder[];
  documents: AroniumDocument[];
  cash_movements: CashMovement[];
  promotions: Promotion[];
  z_reports: ZReportArchive[];
  branches: Branch[];
  settings: StoreSettings[];
};

export type { DocumentLineItem, PaymentSplit };
