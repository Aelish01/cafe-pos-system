import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { getApiBaseUrl } from './api-url';

export type BusinessUnit = 'cafe' | 'amul' | 'both';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: 'admin' | 'seller' | 'amulAdmin';
  businessUnit: BusinessUnit;
}

interface LoginResponse {
  token: string;
  user: AuthUser;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly API = getApiBaseUrl();

  constructor(private http: HttpClient, private router: Router) {}

  login(username: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.API}/auth/login`, { username, password }).pipe(
      tap(response => {
        localStorage.setItem('token', response.token);
        localStorage.setItem('user', JSON.stringify(response.user));
      })
    );
  }

  logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    this.router.navigate(['/login']);
  }

  getToken(): string | null {
    return localStorage.getItem('token');
  }

  getUser(): AuthUser | null {
    const user = localStorage.getItem('user');
    if (!user) return null;
    const parsed = JSON.parse(user) as Partial<AuthUser>;
    return {
      id: parsed.id || '',
      name: parsed.name || '',
      username: parsed.username || '',
      role: parsed.role || 'seller',
      businessUnit: parsed.businessUnit || 'cafe'
    };
  }

  updateCurrentUser(user: Partial<AuthUser>): void {
    const currentUser = this.getUser();
    if (currentUser) localStorage.setItem('user', JSON.stringify({ ...currentUser, ...user }));
  }

  isLoggedIn(): boolean {
    return !!this.getToken();
  }

  isAdmin(): boolean {
    const user = this.getUser();
    return user?.role === 'admin';
  }

  canAccessUnit(unit: 'cafe' | 'amul'): boolean {
    const user = this.getUser();
    return user?.role === 'admin' ||
      (unit === 'amul' && user?.role === 'amulAdmin') ||
      user?.businessUnit === 'both' ||
      user?.businessUnit === unit;
  }

  canManageAmul(): boolean {
    const user = this.getUser();
    return user?.role === 'admin' || user?.role === 'amulAdmin';
  }

  getHomePath(): string {
    const user = this.getUser();
    if (user?.role === 'admin') return '/admin/dashboard';
    if (user?.role === 'amulAdmin') return '/amul/manager';
    return user?.businessUnit === 'amul' ? '/amul/billing' : '/pos/billing';
  }
}
