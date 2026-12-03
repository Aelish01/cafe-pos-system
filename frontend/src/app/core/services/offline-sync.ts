import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable, catchError, defer, firstValueFrom, from, map, of, switchMap, throwError } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { AuthService } from './auth';
import { OfflineDatabase, OfflineEntityType, OfflineOperation, OfflineOperationStatus } from './offline-database';

interface QueueRequest<T> {
  entityType: OfflineEntityType;
  endpoint: string;
  payload: Record<string, unknown>;
  createLocalRecord: (clientOperationId: string, status: OfflineOperationStatus, error?: string) => Promise<T>;
}

@Injectable({ providedIn: 'root' })
export class OfflineSyncService {
  private readonly database = inject(OfflineDatabase);
  private readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly apiUrl = getApiBaseUrl();
  private readonly onlineState = new BehaviorSubject<boolean>(this.readOnlineState());
  private readonly syncingState = new BehaviorSubject(false);
  private readonly pendingCountState = new BehaviorSubject(0);
  private readonly reviewCountState = new BehaviorSubject(0);
  private readonly operationsState = new BehaviorSubject<OfflineOperation[]>([]);
  private readonly storageErrorState = new BehaviorSubject('');
  private listenersRegistered = false;

  readonly online$ = this.onlineState.asObservable();
  readonly syncing$ = this.syncingState.asObservable();
  readonly pendingCount$ = this.pendingCountState.asObservable();
  readonly reviewCount$ = this.reviewCountState.asObservable();
  readonly operations$ = this.operationsState.asObservable().pipe(
    map(operations => operations.filter(operation => !operation.isSynced).slice(0, 20))
  );
  readonly storageError$ = this.storageErrorState.asObservable();

  constructor() {
    this.registerNetworkListeners();
    void this.refreshQueue().catch(error => this.storageErrorState.next(this.errorMessage(error)));
  }

  get isOnline(): boolean {
    return this.onlineState.value;
  }

  get canTrySyncNow(): boolean {
    return this.readBrowserNetworkState();
  }

  submit<T>(request: QueueRequest<T>): Observable<T> {
    return defer(() => {
      const user = this.authService.getUser();
      if (!user?.id) return throwError(() => new Error('Sign in before saving a sale'));
      const clientOperationId = this.createId();
      const payload = { ...request.payload, clientOperationId };
      const createLocal = (status: OfflineOperationStatus, error?: string) =>
        from(request.createLocalRecord(clientOperationId, status, error)).pipe(
          switchMap(localRecord => from(this.enqueue({
            id: clientOperationId,
            clientOperationId,
            ownerId: user.id,
            entityType: request.entityType,
            endpoint: request.endpoint,
            method: 'POST',
            payload: { ...payload, offlineSnapshot: true },
            localRecord,
            isSynced: false,
            retryCount: 0,
            createdAt: new Date().toISOString(),
            status,
            ...(error ? { lastError: error } : {})
          })).pipe(map(() => localRecord)))
        );

      if (!this.isOnline) return createLocal('pending');
      return this.http.post<T>(`${this.apiUrl}${request.endpoint}`, payload).pipe(
        catchError((error: HttpErrorResponse) => {
          if (this.shouldQueue(error, request.entityType)) {
            if (this.isTransientError(error)) this.onlineState.next(false);
            const review = error.status === 409;
            return createLocal(
              review ? 'needsReview' : 'pending',
              review ? error.error?.message || 'Stock conflict. Manager review is required.' : undefined
            );
          }
          return throwError(() => error);
        })
      );
    });
  }

  async refreshQueue(): Promise<void> {
    if (!this.database.available) return;
    const userId = this.authService.getUser()?.id;
    const operations = await this.database.getOperations();
    const ownOperations = operations
      .filter(operation => operation.ownerId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.operationsState.next(ownOperations);
    this.pendingCountState.next(ownOperations.filter(operation => !operation.isSynced).length);
    this.reviewCountState.next(ownOperations.filter(operation => operation.status === 'needsReview').length);
    this.storageErrorState.next('');
  }

  async syncNow(): Promise<void> {
    if (!this.canTrySyncNow || this.syncingState.value) return;
    this.onlineState.next(true);
    const userId = this.authService.getUser()?.id;
    if (!userId) return;
    this.syncingState.next(true);
    try {
      const operations = (await this.database.getOperations())
        .filter(operation => operation.ownerId === userId && !operation.isSynced)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const operation of operations) {
        if (operation.status === 'needsReview') break;
        try {
          const response = await firstValueFrom(
            this.http.post<unknown>(`${this.apiUrl}${operation.endpoint}`, operation.payload)
          );
          await this.database.saveOperation({
            ...operation,
            localRecord: this.withSyncState(response, 'synced'),
            isSynced: true,
            status: 'synced',
            lastError: undefined
          });
        } catch (error) {
          const httpError = error instanceof HttpErrorResponse ? error : undefined;
          const needsReview = !!httpError && httpError.status >= 400 && httpError.status < 500 &&
            httpError.status !== 408 && httpError.status !== 429;
          if (!needsReview) this.onlineState.next(false);
          const lastError = this.errorMessage(error);
          await this.database.saveOperation({
            ...operation,
            retryCount: operation.retryCount + 1,
            status: needsReview ? 'needsReview' : 'pending',
            lastError,
            localRecord: this.withSyncState(operation.localRecord, needsReview ? 'needsReview' : 'pending', lastError)
          });
          break;
        }
      }
    } finally {
      this.syncingState.next(false);
      await this.refreshQueue();
    }
  }

  async retryOperation(id: string): Promise<void> {
    const operations = await this.database.getOperations();
    const operation = operations.find(item => item.id === id && item.ownerId === this.authService.getUser()?.id);
    if (!operation || operation.isSynced) return;
    await this.database.saveOperation({
      ...operation,
      status: 'pending',
      lastError: undefined,
      localRecord: this.withSyncState(operation.localRecord, 'pending')
    });
    await this.refreshQueue();
    await this.syncNow();
  }

  isTransientError(error: unknown): error is HttpErrorResponse {
    return error instanceof HttpErrorResponse &&
      (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500);
  }

  markConnectionUnavailable(): void {
    this.onlineState.next(false);
  }

  reportStorageError(error: unknown): void {
    this.storageErrorState.next(this.errorMessage(error));
  }

  async localRecords<T>(entityType: OfflineEntityType): Promise<T[]> {
    const ownerId = this.authService.getUser()?.id;
    if (!this.database.available) return [];
    const operations = await this.database.getOperations();
    return operations
      .filter(operation => operation.ownerId === ownerId && operation.entityType === entityType)
      .map(operation => operation.localRecord as T);
  }

  async removeSyncedAmulSale(clientOperationId: string): Promise<void> {
    if (!this.database.available) return;
    try {
      const operation = (await this.database.getOperations()).find(item =>
        item.id === clientOperationId && item.entityType === 'amul-sale' && item.isSynced
      );
      if (!operation) return;
      await this.database.deleteOperation(operation.id);
      await this.refreshQueue();
    } catch (error) {
      this.reportStorageError(error);
    }
  }

  private async enqueue(operation: OfflineOperation): Promise<void> {
    if (operation.entityType === 'amul-sale') {
      await this.database.saveAmulSaleOperation(operation);
    } else {
      await this.database.saveOperation(operation);
    }
    await this.refreshQueue();
  }

  private shouldQueue(error: HttpErrorResponse, entityType: OfflineEntityType): boolean {
    if (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500) return true;
    return entityType === 'amul-sale' && error.status === 409;
  }

  private withSyncState<T>(record: T, status: OfflineOperationStatus, lastError?: string): T {
    if (!record || typeof record !== 'object') return record;
    return { ...record, syncState: status, ...(lastError ? { syncError: lastError } : {}) };
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { message?: unknown } | null;
      if (typeof body?.message === 'string') return body.message;
      return error.status ? `Sync failed with HTTP ${error.status}` : 'Network unavailable. Will retry when online.';
    }
    return error instanceof Error ? error.message : 'Sync failed. The sale remains saved on this device.';
  }

  private createId(): string {
    if (!isPlatformBrowser(this.platformId) || !globalThis.crypto?.randomUUID) {
      throw new Error('Secure UUID generation is not available in this browser');
    }
    return globalThis.crypto.randomUUID();
  }

  private readOnlineState(): boolean {
    return !isPlatformBrowser(this.platformId) || globalThis.navigator?.onLine !== false;
  }

  private registerNetworkListeners(): void {
    if (!isPlatformBrowser(this.platformId) || this.listenersRegistered) return;
    this.listenersRegistered = true;
    globalThis.addEventListener('online', () => {
      this.onlineState.next(true);
      void this.syncNow().catch(error => this.storageErrorState.next(this.errorMessage(error)));
    });
    globalThis.addEventListener('offline', () => this.onlineState.next(false));
  }

  private readBrowserNetworkState(): boolean {
    return !isPlatformBrowser(this.platformId) || globalThis.navigator?.onLine !== false;
  }
}
