import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { PaginatedResponse, PaginationParams } from './pagination';

export type RetailLocale = 'en' | 'hi' | 'gu';
export type CustomerOrderStatus = 'placed' | 'accepted' | 'ready' | 'completed' | 'cancelled';

export interface StoreProduct {
  id: string;
  name: string;
  category: string;
  sellingPrice: number;
  currentStock: number;
  variant: string;
  packSize: string;
  coldStorage: 'ambient' | 'chiller' | 'freezer';
}

export interface StoreAssistantResponse {
  reply: string;
  query: string;
  cartItems: Array<{ productId: string; quantity: number }>;
  products: Array<{
    id: string;
    name: string;
    variant: string;
    price: number;
    inStock: number;
    category: string;
  }>;
}

export interface AmulAiOverview {
  season: string;
  festival: { name: string; date: string };
  weather: { temperatureC: number; condition: string } | null;
  forecast: Array<{
    productId: string;
    name: string;
    category: string;
    currentStock: number;
    dailyAverage: number;
    suggestedReorder: number;
    marginPercent: number;
    coldStorage: string;
    storageLitres: number;
  }>;
  expiryAlerts: Array<{
    batchId?: string;
    productId: string;
    product: string;
    quantity: number;
    expiryDate: string;
    daysRemaining: number;
    suggestedDiscountPercent: number;
    batchUntracked?: boolean;
  }>;
  coldStorage: Record<string, { used: number; capacity: number; available: number }>;
  volumeLeaders: Array<{ productId: string; name: string; quantity: number }>;
  marginLeaders: Array<{ productId: string; name: string; quantity: number; margin: number; marginPercent: number }>;
  repeatCustomers: Array<{
    _id: string;
    name: string;
    phone: string;
    count: number;
    latest: string;
    averageValue: number;
    expectedReorderDays: number;
  }>;
}

export interface CustomerOrder {
  _id: string;
  customerId: { name: string; phone: string; locale: RetailLocale };
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
  subtotal: number;
  fulfilment: 'pickup' | 'delivery';
  deliveryAddress: string;
  status: CustomerOrderStatus;
  createdAt: string;
  note: string;
}

@Injectable({ providedIn: 'root' })
export class AmulRetailAiService {
  private readonly managerApi = `${getApiBaseUrl()}/amul/ai`;
  private readonly storeApi = `${getApiBaseUrl()}/amul-store`;

  constructor(private readonly http: HttpClient) {}

  getOverview(): Observable<AmulAiOverview> {
    return this.http.get<AmulAiOverview>(`${this.managerApi}/overview`);
  }

  getRecommendations(ids: string[], occasion?: string): Observable<{
    suggestions: Array<{ id: string; name: string; category: string; price: number; currentStock: number }>;
  }> {
    const params: Record<string, string> = {};
    if (ids.length) params['ids'] = ids.join(',');
    if (occasion) params['occasion'] = occasion;
    return this.http.get<{ suggestions: Array<{ id: string; name: string; category: string; price: number; currentStock: number }> }>(
      `${this.managerApi}/recommendations`, { params }
    );
  }

  generatePromotion(product: string, deal: string, locale: RetailLocale): Observable<{ message: string; locale: RetailLocale }> {
    return this.http.post<{ message: string; locale: RetailLocale }>(`${this.managerApi}/promotion`, { product, deal, locale });
  }

  getOrders(params: PaginationParams & { status?: CustomerOrderStatus }): Observable<PaginatedResponse<CustomerOrder>> {
    return this.http.get<PaginatedResponse<CustomerOrder>>(`${this.managerApi}/orders`, {
      params: {
        page: params.page,
        limit: params.limit,
        ...(params.status ? { status: params.status } : {})
      }
    });
  }

  updateOrder(orderId: string, status: CustomerOrderStatus): Observable<{ orderId: string; status: CustomerOrderStatus }> {
    return this.http.patch<{ orderId: string; status: CustomerOrderStatus }>(
      `${this.managerApi}/orders/${encodeURIComponent(orderId)}/status`, { status }
    );
  }

  searchStore(query = '', maxPrice?: number): Observable<StoreProduct[]> {
    return this.http.get<StoreProduct[]>(`${this.storeApi}/products`, {
      params: { q: query, ...(maxPrice === undefined ? {} : { maxPrice }) }
    });
  }

  askAssistant(message: string, locale: RetailLocale): Observable<StoreAssistantResponse> {
    return this.http.post<StoreAssistantResponse>(`${this.storeApi}/assistant`, { message, locale });
  }

  placeOrder(payload: {
    clientOrderId: string;
    customer: { name: string; phone: string; locale: RetailLocale; marketingOptIn: boolean };
    items: Array<{ productId: string; quantity: number }>;
    fulfilment: 'pickup' | 'delivery';
    deliveryAddress?: string;
    paymentMethod: 'cash' | 'upi' | 'card';
    note?: string;
  }): Observable<{ orderId: string; status: CustomerOrderStatus; subtotal: number }> {
    return this.http.post<{ orderId: string; status: CustomerOrderStatus; subtotal: number }>(
      `${this.storeApi}/orders`, payload
    );
  }
}
