import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, concatMap, defer, from, map, of, switchMap, throwError } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { OfflineDatabase } from './offline-database';
import { OfflineSyncService } from './offline-sync';
import { PaginatedResponse, PaginationParams } from './pagination';

export interface MenuItem {
  _id?: string;
  name: string;
  category: string;
  price: number;
  discountPrice?: number | null;
  description?: string;
  image?: string;
  available: boolean;
}

@Injectable({ providedIn: 'root' })
export class MenuService {
  private readonly API = getApiBaseUrl();

  constructor(
    private http: HttpClient,
    private offlineDatabase: OfflineDatabase,
    private offlineSync: OfflineSyncService
  ) {}

  getAll(): Observable<MenuItem[]> {
    if (!this.offlineDatabase.available) return this.http.get<MenuItem[]>(`${this.API}/menu`);
    return defer(() => from(this.offlineDatabase.getMaster<MenuItem[]>('cafe-menu'))).pipe(
      switchMap(cached => {
        if (!this.offlineSync.isOnline) {
          return cached ? of(cached) : throwError(() => new Error('Menu is not cached on this device yet'));
        }
        return this.http.get<MenuItem[]>(`${this.API}/menu`).pipe(
          catchError(error => {
            if (this.offlineSync.isTransientError(error)) this.offlineSync.markConnectionUnavailable();
            return cached && this.offlineSync.isTransientError(error) ? of(cached) : throwError(() => error);
          })
        );
      }),
      switchMap(items => from(this.offlineDatabase.saveMaster('cafe-menu', items)).pipe(
        switchMap(() => of(items))
      ))
    );
  }

  getAllPage(params: PaginationParams): Observable<PaginatedResponse<MenuItem>> {
    return this.http.get<PaginatedResponse<MenuItem>>(`${this.API}/menu`, { params: {
      page: params.page,
      limit: params.limit
    } });
  }

  create(item: Partial<MenuItem>): Observable<MenuItem> {
    return this.http.post<MenuItem>(`${this.API}/menu`, item).pipe(
      concatMap(saved => from(this.updateCachedItems(items => [...items, saved])).pipe(map(() => saved)))
    );
  }

  update(id: string, item: Partial<MenuItem>): Observable<MenuItem> {
    return this.http.put<MenuItem>(`${this.API}/menu/${id}`, item).pipe(
      concatMap(saved => from(this.updateCachedItems(items =>
        items.map(current => current._id === id ? saved : current)
      )).pipe(map(() => saved)))
    );
  }

  delete(id: string): Observable<any> {
    return this.http.delete(`${this.API}/menu/${id}`).pipe(
      concatMap(result => from(this.updateCachedItems(items => items.filter(item => item._id !== id)))
        .pipe(map(() => result)))
    );
  }

  private async updateCachedItems(update: (items: MenuItem[]) => MenuItem[]): Promise<void> {
    if (!this.offlineDatabase.available) return;
    try {
      const current = await this.offlineDatabase.getMaster<MenuItem[]>('cafe-menu');
      if (current) await this.offlineDatabase.saveMaster('cafe-menu', update(current));
    } catch (error) {
      this.offlineSync.reportStorageError(error);
    }
  }
}
