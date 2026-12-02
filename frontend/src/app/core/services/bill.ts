import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, defer, from, map, of, switchMap, throwError } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { AuthService } from './auth';
import { MenuItem } from './menu';
import { OfflineDatabase, OfflineOperationStatus } from './offline-database';
import { OfflineSyncService } from './offline-sync';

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

  getAllBills(params?: any): Observable<Bill[]> {
    return this.http.get<Bill[]>(`${this.API}/bills`, { params });
  }

  getTodayBills(): Observable<Bill[]> {
    if (!this.offlineDatabase.available) return this.http.get<Bill[]>(`${this.API}/bills/today`);
    const remoteBills = this.offlineSync.isOnline
      ? this.http.get<Bill[]>(`${this.API}/bills/today`).pipe(
          catchError(error => this.offlineSync.isTransientError(error)
            ? from(this.offlineDatabase.getMaster<Bill[]>('cafe-today-bills')).pipe(map(bills => bills || []))
            : throwError(() => error))
        )
      : from(this.offlineDatabase.getMaster<Bill[]>('cafe-today-bills')).pipe(map(bills => bills || []));

    return remoteBills.pipe(
      switchMap(bills => from(this.offlineSync.localRecords<Bill>('cafe-bill')).pipe(
        map(localBills => this.mergeTodayBills(bills, localBills))
      )),
      switchMap(bills => from(this.offlineDatabase.saveMaster('cafe-today-bills', bills)).pipe(
        switchMap(() => of(bills))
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
