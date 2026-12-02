import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { getApiBaseUrl } from './api-url';

export const AMUL_CATEGORIES = [
  'Amul Gold Milk',
  'Amul Taaza Milk',
  'Amul Butter',
  'Amul Cheese',
  'Amul Ice Cream',
  'Amul Paneer',
  'Amul Curd',
  'Amul Lassi',
  'Amul Chocolates',
  'Other Amul Products'
] as const;

export type AmulCategory = typeof AMUL_CATEGORIES[number];
export type AmulPaymentMethod = 'cash' | 'upi' | 'card';
export type AmulReportPeriod = 'daily' | 'weekly' | 'monthly';

export interface AmulProduct {
  _id: string;
  name: string;
  barcode: string;
  purchasePrice: number;
  sellingPrice: number;
  currentStock: number;
  minStock: number;
  expiryDate: string | null;
  category: AmulCategory;
  isActive: boolean;
  createdAt: string;
}

export interface AmulCartLine {
  product: AmulProduct;
  quantity: number;
}

export interface AmulSaleItem {
  productId: string;
  name: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  purchasePrice: number;
  lineTotal: number;
}

export interface AmulSale {
  _id: string;
  invoiceNumber: string;
  items: AmulSaleItem[];
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  grossProfit: number;
  paymentMethod: AmulPaymentMethod;
  paymentStatus: 'paid';
  createdByName: string;
  createdAt: string;
}

export interface AmulMovement {
  _id: string;
  type: 'opening' | 'purchase' | 'sale' | 'adjustment';
  direction: 'in' | 'out' | null;
  reason: string;
  productId: string;
  productName: string;
  barcode: string;
  quantity: number;
  unitCost: number;
  createdAt: string;
}

export interface AmulStockHistoryEntry extends AmulMovement {
  stockBefore: number;
  stockAfter: number;
}

export interface AmulTodayStockSummary {
  productId: string;
  stockBeforeToday: number;
  quantityAddedToday: number;
}

export interface AmulReport {
  period: AmulReportPeriod;
  from: string;
  to: string;
  totalSales: number;
  totalBills: number;
  productsSold: number;
  grossProfit: number;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
}

export interface AmulTodaySummary {
  date: string;
  totalSales: number;
  totalBills: number;
  productsSold: number;
  sales: AmulSale[];
}

export interface AmulInventorySummary {
  productId: string;
  name: string;
  barcode: string;
  category: AmulCategory;
  isActive: boolean;
  purchasePrice: number;
  sellingPrice: number;
  currentStock: number;
  minStock: number;
  purchasedQuantity: number;
  soldQuantity: number;
  suggestedOrderQuantity: number;
}

export interface ExternalBarcodeProduct {
  product_name?: string;
  brands?: string;
  categories_tags?: string[];
  quantity?: string;
}

export interface ExternalBarcodeLookupResponse {
  status?: number;
  product?: ExternalBarcodeProduct;
}

export type AmulProductInput = Omit<AmulProduct, '_id' | 'createdAt'>;
export type AmulProductCreate = Omit<AmulProductInput, 'currentStock' | 'isActive' | 'expiryDate'> & {
  initialQuantity: number;
};
export type AmulProductUpdate = Omit<AmulProductInput, 'currentStock' | 'expiryDate'>;

@Injectable({ providedIn: 'root' })
export class AmulService {
  private readonly API = `${getApiBaseUrl()}/amul`;

  constructor(private http: HttpClient) {}

  getProducts(): Observable<AmulProduct[]> {
    return this.http.get<AmulProduct[]>(`${this.API}/products`);
  }

  getProductByBarcode(barcode: string): Observable<AmulProduct> {
    return this.http.get<AmulProduct>(`${this.API}/products/barcode/${encodeURIComponent(barcode)}`);
  }

  lookupExternalBarcode(barcode: string): Observable<ExternalBarcodeLookupResponse> {
    return this.http.get<ExternalBarcodeLookupResponse>(
      `${this.API}/products/barcode/${encodeURIComponent(barcode)}/external`
    );
  }

  createProduct(product: AmulProductCreate): Observable<AmulProduct> {
    return this.http.post<AmulProduct>(`${this.API}/products`, product);
  }

  updateProduct(id: string, product: Partial<AmulProductUpdate>): Observable<AmulProduct> {
    return this.http.put<AmulProduct>(`${this.API}/products/${id}`, product);
  }

  createPurchase(purchase: {
    productId: string;
    quantity: number;
    purchasePrice?: number;
  }): Observable<AmulMovement> {
    return this.http.post<AmulMovement>(`${this.API}/purchases`, purchase);
  }

  createStockAdjustment(adjustment: {
    productId: string;
    quantityChange: number;
    reason: string;
  }): Observable<AmulMovement> {
    return this.http.post<AmulMovement>(`${this.API}/inventory/adjustments`, adjustment);
  }

  getMovements(): Observable<AmulMovement[]> {
    return this.http.get<AmulMovement[]>(`${this.API}/movements`);
  }

  getTodayStockSummary(): Observable<AmulTodayStockSummary[]> {
    return this.http.get<AmulTodayStockSummary[]>(`${this.API}/stock-receipts/today`);
  }

  getProductStockHistory(
    productId: string,
    from: string,
    to: string
  ): Observable<AmulStockHistoryEntry[]> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<AmulStockHistoryEntry[]>(
      `${this.API}/products/${encodeURIComponent(productId)}/stock-history`,
      { params }
    );
  }

  getInventorySummary(): Observable<AmulInventorySummary[]> {
    return this.http.get<AmulInventorySummary[]>(`${this.API}/inventory/summary`);
  }

  createSale(sale: {
    items: Array<{ productId: string; quantity: number }>;
    discountAmount: number;
    paymentMethod: AmulPaymentMethod;
  }): Observable<AmulSale> {
    return this.http.post<AmulSale>(`${this.API}/sales`, sale);
  }

  getReport(period: AmulReportPeriod): Observable<AmulReport> {
    return this.http.get<AmulReport>(`${this.API}/reports`, {
      params: new HttpParams().set('period', period)
    });
  }

  getTodaySales(): Observable<AmulTodaySummary> {
    return this.http.get<AmulTodaySummary>(`${this.API}/sales/today`);
  }

  getSales(from: string, to: string): Observable<AmulSale[]> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<AmulSale[]>(`${this.API}/sales`, { params });
  }
}
