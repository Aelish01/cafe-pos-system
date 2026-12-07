import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, defer, from, map, of, switchMap, throwError } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { AuthService } from './auth';
import { MenuItem } from './menu';
import { OfflineDatabase, OfflineOperationStatus } from './offline-database';
import { OfflineSyncService } from './offline-sync';
import { PaginatedResponse, PaginationParams } from './pagination';

export type PaymentMethod = 'cash' | 'online';

export interface Bill {
  _id?: string;
  items: Array<{
    menuItemId: string;
    name: string;
    price: number;
    originalPrice?: number;
    image?: string;
    quantity: number;
  }>;
  totalAmount: number;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  paymentMethod?: PaymentMethod;
  clientOperationId?: string;
  syncState?: OfflineOperationStatus;
  syncError?: string;
}

export interface CreateBillRequest {
  items: Array<{
    menuItemId: string;
    quantity: number;
    name?: string;
    price?: number;
    originalPrice?: number;
    image?: string;
  }>;
  paymentMethod: PaymentMethod;
}

@Injectable({ providedIn: 'root' })
export class BillService {
  private readonly API = getApiBaseUrl();

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private offlineDatabase: OfflineDatabase,
    private offlineSync: OfflineSyncService
  ) {}

  createBill(bill: CreateBillRequest): Observable<Bill> {
    return this.offlineSync.submit<Bill>({
      entityType: 'cafe-bill',
      endpoint: '/bills',
      payload: { items: bill.items, paymentMethod: bill.paymentMethod },
      createLocalRecord: async (clientOperationId, status, error) => {
        const menuItems = await this.offlineDatabase.getMaster<MenuItem[]>('cafe-menu') || [];
        if (!menuItems.length) throw new Error('The menu is not cached on this device yet; connect and load it before billing offline');
        const items = bill.items.map(line => {
          const item = menuItems.find(candidate => candidate._id === line.menuItemId);
          if (!item) throw new Error('A cart item is missing from the cached menu; refresh the menu before billing');
          const price = item.discountPrice ?? item.price;
          return {
            menuItemId: line.menuItemId,
            name: item.name,
            price,
            ...(item.discountPrice != null ? { originalPrice: item.price } : {}),
            image: item.image || '',
            quantity: line.quantity
          };
        });
        return {
          _id: `local-${clientOperationId}`,
          clientOperationId,
          items,
          totalAmount: items.reduce((total, item) => total + item.price * item.quantity, 0),
          createdBy: this.authService.getUser()?.id || '',
          createdByName: this.authService.getUser()?.name || '',
          createdAt: new Date(),
          paymentMethod: bill.paymentMethod,
          syncState: status,
          ...(error ? { syncError: error } : {})
        };
      }
    });
  }

  getAllBills(params?: Record<string, string | number>): Observable<Bill[] | PaginatedResponse<Bill>> {
    return this.http.get<Bill[] | PaginatedResponse<Bill>>(`${this.API}/bills`, { params });
  }

  getAllBillsPage(params: PaginationParams & { from?: string; to?: string }): Observable<PaginatedResponse<Bill>> {
    return this.http.get<PaginatedResponse<Bill>>(`${this.API}/bills`, { params: {
      page: params.page,
      limit: params.limit,
      ...(params.from ? { from: params.from } : {}),
      ...(params.to ? { to: params.to } : {})
    } });
  }

  getTodayBills(): Observable<Bill[]>;
  getTodayBills(params: PaginationParams): Observable<PaginatedResponse<Bill>>;
  getTodayBills(params?: PaginationParams): Observable<Bill[] | PaginatedResponse<Bill>> {
    if (!this.offlineDatabase.available) {
      return params
        ? this.http.get<PaginatedResponse<Bill>>(`${this.API}/bills/today`, { params: {
            page: params.page,
            limit: params.limit
          } })
        : this.http.get<Bill[]>(`${this.API}/bills/today`);
    }
    if (params) return this.getTodayBillsPage(params);
    const remoteBills = this.offlineSync.isOnline
      ? this.http.get<Bill[]>(`${this.API}/bills/today`).pipe(
          catchError(error => this.offlineSync.isTransientError(error)
            ? from(this.offlineDatabase.getMaster<Bill[]>('cafe-today-bills-v2')).pipe(map(bills => bills || []))
            : throwError(() => error))
        )
      : from(this.offlineDatabase.getMaster<Bill[]>('cafe-today-bills-v2')).pipe(map(bills => bills || []));

    return remoteBills.pipe(
      switchMap(bills => from(this.offlineDatabase.saveMaster('cafe-today-bills-v2', bills)).pipe(
        map(() => bills)
      )),
      switchMap(bills => from(this.offlineSync.localRecords<Bill>('cafe-bill')).pipe(
        map(localBills => this.mergeTodayBills(bills, localBills))
      ))
    );
  }

  private getTodayBillsPage(params: PaginationParams): Observable<PaginatedResponse<Bill>> {
    const cacheKey = `cafe-today-bills-page-v2-${params.page}-${params.limit}`;
    const remotePage = this.offlineSync.isOnline
      ? this.http.get<PaginatedResponse<Bill>>(`${this.API}/bills/today`, { params: {
          page: params.page,
          limit: params.limit
        } }).pipe(
          catchError(error => this.offlineSync.isTransientError(error)
            ? this.getCachedTodayBillsPage(params, cacheKey)
            : throwError(() => error))
        )
      : this.getCachedTodayBillsPage(params, cacheKey);
    return remotePage.pipe(
      switchMap(result => from(this.offlineDatabase.saveMaster(cacheKey, result)).pipe(
        map(() => result)
      )),
      switchMap(result => from(this.offlineSync.localRecords<Bill>('cafe-bill')).pipe(
        map(localBills => {
          const local = localBills.filter(bill =>
            (!bill.syncState || bill.syncState !== 'synced') &&
            (params.page !== 1 || !bill.clientOperationId ||
              !result.items.some(remote => remote.clientOperationId === bill.clientOperationId))
          );
          const merged = params.page === 1 ? [...result.items, ...local].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          ).slice(0, params.limit) : result.items;
          const paymentCounts = local.reduce(
            (counts, bill) => {
              if (bill.paymentMethod === 'cash' || bill.paymentMethod === 'online') {
                counts[bill.paymentMethod] += 1;
              }
              return counts;
            },
            { cash: result.paymentCounts?.cash || 0, online: result.paymentCounts?.online || 0 }
          );
          return {
            ...result,
            items: merged,
            total: result.total + local.length,
            totalPages: Math.ceil((result.total + local.length) / params.limit),
            totalAmount: (result.totalAmount || 0) + local.reduce((total, bill) => total + bill.totalAmount, 0),
            paymentCounts
          };
        })
      ))
    );
  }

  private getCachedTodayBillsPage(
    params: PaginationParams,
    cacheKey: string
  ): Observable<PaginatedResponse<Bill>> {
    return from(this.offlineDatabase.getMaster<PaginatedResponse<Bill>>(cacheKey)).pipe(
      switchMap(cached => cached
        ? of(cached)
        : from(this.offlineDatabase.getMaster<Bill[]>('cafe-today-bills-v2')).pipe(
            map(bills => {
              const sorted = (bills || []).slice().sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              );
              const paymentCounts = sorted.reduce(
                (counts, bill) => {
                  if (bill.paymentMethod === 'cash' || bill.paymentMethod === 'online') {
                    counts[bill.paymentMethod] += 1;
                  }
                  return counts;
                },
                { cash: 0, online: 0 }
              );
              return {
                items: sorted.slice((params.page - 1) * params.limit, params.page * params.limit),
                total: sorted.length,
                page: params.page,
                limit: params.limit,
                totalPages: Math.ceil(sorted.length / params.limit),
                totalAmount: sorted.reduce((total, bill) => total + bill.totalAmount, 0),
                paymentCounts
              };
            })
          ))
    );
  }

  private mergeTodayBills(remote: Bill[], local: Bill[]): Bill[] {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const remoteIds = new Set(remote.map(bill => bill.clientOperationId).filter(Boolean));
    const localToday = local.filter(bill =>
      new Date(bill.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today &&
      (!bill.clientOperationId || !remoteIds.has(bill.clientOperationId))
    );
    return [...remote, ...localToday].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
}
