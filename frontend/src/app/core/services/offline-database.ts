import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type OfflineEntityType = 'cafe-bill' | 'amul-sale';
export type OfflineOperationStatus = 'pending' | 'needsReview' | 'synced';

export interface OfflineOperation<T = unknown> {
  id: string;
  clientOperationId: string;
  ownerId: string;
  entityType: OfflineEntityType;
  endpoint: string;
  method: 'POST';
  payload: Record<string, unknown>;
  localRecord: T;
  isSynced: boolean;
  retryCount: number;
  createdAt: string;
  status: OfflineOperationStatus;
  lastError?: string;
}

interface CachedMaster<T> {
  key: string;
  value: T;
  updatedAt: string;
}

export interface StoredDeviceKey {
  key: 'terminal';
  deviceId: string;
  publicKey: JsonWebKey;
  privateKey: CryptoKey;
}

export interface StoredOfflineCredential {
  usernameKey: string;
  username: string;
  deviceId: string;
  salt: string;
  iv: string;
  ciphertext: string;
  savedAt: string;
}

@Injectable({ providedIn: 'root' })
export class OfflineDatabase {
  private readonly platformId = inject(PLATFORM_ID);
  private database?: Promise<IDBDatabase>;

  get available(): boolean {
    return isPlatformBrowser(this.platformId) && typeof indexedDB !== 'undefined';
  }

  async getMaster<T>(key: string): Promise<T | undefined> {
    const record = await this.request<CachedMaster<T> | undefined>(
      'masterData',
      'readonly',
      store => store.get(key)
    );
    return record?.value;
  }

  async saveMaster<T>(key: string, value: T): Promise<void> {
    await this.request<IDBValidKey>(
      'masterData',
      'readwrite',
      store => store.put({ key, value, updatedAt: new Date().toISOString() } satisfies CachedMaster<T>)
    );
  }

  async getDeviceKey(): Promise<StoredDeviceKey | undefined> {
    return this.request<StoredDeviceKey | undefined>('deviceKeys', 'readonly', store => store.get('terminal'));
  }

  async saveDeviceKey(value: StoredDeviceKey): Promise<void> {
    await this.request<IDBValidKey>('deviceKeys', 'readwrite', store => store.put(value));
  }

  async getOfflineCredential(username: string): Promise<StoredOfflineCredential | undefined> {
    return this.request<StoredOfflineCredential | undefined>(
      'offlineCredentials',
      'readonly',
      store => store.get(username.trim())
    );
  }

  async saveOfflineCredential(value: StoredOfflineCredential): Promise<void> {
    await this.request<IDBValidKey>('offlineCredentials', 'readwrite', store => store.put(value));
  }

  async getOperations(): Promise<OfflineOperation[]> {
    return this.request<OfflineOperation[]>('pendingOperations', 'readonly', store => store.getAll());
  }

  async saveOperation(operation: OfflineOperation): Promise<void> {
    await this.request<IDBValidKey>('pendingOperations', 'readwrite', store => store.put(operation));
  }

  async deleteOperation(id: string): Promise<void> {
    await this.request<undefined>('pendingOperations', 'readwrite', store => store.delete(id));
  }

  async saveAmulSaleOperation(operation: OfflineOperation): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(['pendingOperations', 'masterData'], 'readwrite');
      const operationStore = transaction.objectStore('pendingOperations');
      const masterStore = transaction.objectStore('masterData');
      const cacheRequest = masterStore.get('amul-products');
      cacheRequest.onsuccess = () => {
        const cached = cacheRequest.result as CachedMaster<Array<{ _id: string; currentStock: number }>> | undefined;
        if (!cached) {
          transaction.abort();
          reject(new Error('Amul products are not cached on this device'));
          return;
        }
        const quantities = new Map<string, number>();
        const items = operation.payload['items'];
        if (!Array.isArray(items)) {
          transaction.abort();
          reject(new Error('Offline sale has invalid items'));
          return;
        }
        for (const rawItem of items) {
          if (typeof rawItem !== 'object' || rawItem === null ||
            !('productId' in rawItem) || !('quantity' in rawItem)) continue;
          if (typeof rawItem.productId !== 'string' || typeof rawItem.quantity !== 'number' ||
            !Number.isInteger(rawItem.quantity) || rawItem.quantity < 1) continue;
          quantities.set(rawItem.productId, (quantities.get(rawItem.productId) || 0) + rawItem.quantity);
        }
        cached.value = cached.value.map(product => {
          const sold = quantities.get(product._id) || 0;
          return sold ? { ...product, currentStock: Math.max(0, product.currentStock - sold) } : product;
        });
        cached.updatedAt = new Date().toISOString();
        masterStore.put(cached);
        operationStore.put(operation);
      };
      cacheRequest.onerror = () => {
        transaction.abort();
        reject(cacheRequest.error || new Error('Could not update cached Amul stock'));
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save offline Amul sale'));
      transaction.onabort = () => reject(transaction.error || new Error('Offline Amul sale transaction aborted'));
    });
  }

  private async request<T>(
    storeName: 'masterData' | 'pendingOperations' | 'deviceKeys' | 'offlineCredentials',
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      let result: T;
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error || new Error('Offline storage request failed'));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error('Offline storage transaction failed'));
      transaction.onabort = () => reject(transaction.error || new Error('Offline storage transaction aborted'));
    });
  }

  private open(): Promise<IDBDatabase> {
    if (!this.available) return Promise.reject(new Error('Offline storage is unavailable in this browser'));
    if (this.database) return this.database;

    this.database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cafe-pos-offline', 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('masterData')) {
          db.createObjectStore('masterData', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('pendingOperations')) {
          const operations = db.createObjectStore('pendingOperations', { keyPath: 'id' });
          operations.createIndex('ownerId', 'ownerId');
          operations.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('deviceKeys')) {
          db.createObjectStore('deviceKeys', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('offlineCredentials')) {
          db.createObjectStore('offlineCredentials', { keyPath: 'usernameKey' });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          this.database = undefined;
        };
        resolve(database);
      };
      request.onerror = () => {
        this.database = undefined;
        reject(request.error || new Error('Could not open offline storage'));
      };
      request.onblocked = () => {
        this.database = undefined;
        reject(new Error('Offline storage upgrade is blocked by another tab. Close other POS tabs and retry.'));
      };
    });
    return this.database;
  }
}
