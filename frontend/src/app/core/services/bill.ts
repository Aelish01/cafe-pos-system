import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { getApiBaseUrl } from './api-url';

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
}

export interface CreateBillRequest {
  items: Array<{
    menuItemId: string;
    quantity: number;
  }>;
  paymentMethod: PaymentMethod;
}

@Injectable({ providedIn: 'root' })
export class BillService {
  private readonly API = getApiBaseUrl();

  constructor(private http: HttpClient) {}

  createBill(bill: CreateBillRequest): Observable<Bill> {
    return this.http.post<Bill>(`${this.API}/bills`, bill);
  }

  getAllBills(params?: any): Observable<Bill[]> {
    return this.http.get<Bill[]>(`${this.API}/bills`, { params });
  }

  getTodayBills(): Observable<Bill[]> {
    return this.http.get<Bill[]>(`${this.API}/bills/today`);
  }
}
