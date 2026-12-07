import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BusinessUnit } from './auth';
import { getApiBaseUrl } from './api-url';
import { PaginatedResponse, PaginationParams } from './pagination';

export interface User {
  _id?: string;
  username: string;
  name: string;
  role: 'admin' | 'seller' | 'amulAdmin';
  businessUnit: BusinessUnit;
  isActive: boolean;
}

export interface OfflineDevice {
  _id: string;
  deviceId: string;
  deviceName: string;
  status: 'pending' | 'approved' | 'revoked';
  requestedAt: string;
  approvedAt: string | null;
  lastSeenAt: string;
  userId: { _id: string; name: string; username: string; role: string; businessUnit: BusinessUnit } | null;
  approvedBy: { name: string; username: string } | null;
}

@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly API = getApiBaseUrl();

  constructor(private http: HttpClient) {}

  getAll(): Observable<User[]> {
    return this.http.get<User[]>(`${this.API}/users`);
  }

  getAllPage(params: PaginationParams): Observable<PaginatedResponse<User>> {
    return this.http.get<PaginatedResponse<User>>(`${this.API}/users`, { params: {
      page: params.page,
      limit: params.limit
    } });
  }

  getOfflineDevices(): Observable<OfflineDevice[]> {
    return this.http.get<OfflineDevice[]>(`${this.API}/users/offline-devices`);
  }

  updateOfflineDevice(id: string, status: 'approved' | 'revoked'): Observable<OfflineDevice> {
    return this.http.patch<OfflineDevice>(`${this.API}/users/offline-devices/${encodeURIComponent(id)}`, { status });
  }

  create(user: {
    username: string;
    password: string;
    name: string;
    role: 'admin' | 'seller' | 'amulAdmin';
    businessUnit: BusinessUnit;
  }): Observable<User> {
    return this.http.post<User>(`${this.API}/users`, user);
  }

  update(id: string, user: {
    username: string;
    name: string;
    role: 'admin' | 'seller' | 'amulAdmin';
    businessUnit: BusinessUnit;
  }): Observable<User> {
    return this.http.put<User>(`${this.API}/users/${id}`, user);
  }

  resetPassword(id: string, password: string): Observable<any> {
    return this.http.put(`${this.API}/users/${id}/reset-password`, { password });
  }

  toggleStatus(id: string): Observable<User> {
    return this.http.put<User>(`${this.API}/users/${id}/toggle-status`, {});
  }

  delete(id: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.API}/users/${id}`);
  }
}
