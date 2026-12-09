import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable, catchError, concatMap, defer, from, map, of, switchMap, throwError } from 'rxjs';
import { getApiBaseUrl } from './api-url';
import { OfflineDatabase, OfflineOperationStatus } from './offline-database';
import { OfflineSyncService } from './offline-sync';
import { PaginatedResponse, PaginationParams } from './pagination';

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
  paymentStatus: 'paid' | 'pendingSync';
  createdByName: string;
  createdAt: string;
  returnStatus?: 'active' | 'partial' | 'returned';
  refundAmount?: number;
  returns?: Array<{
    returnInvoiceNumber: string;
    returnedAt: string;
    returnedByName: string;
    refundAmount: number;
    items: Array<{
      productId: string;
      name: string;
      barcode: string;
      quantity: number;
      unitPrice: number;
      purchasePrice: number;
      lineTotal: number;
    }>;
  }>;
  clientOperationId?: string;
  syncState?: OfflineOperationStatus;
  syncError?: string;
}

export interface AmulMovement {
  _id: string;
  type: 'opening' | 'purchase' | 'sale' | 'return' | 'adjustment';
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

export interface AmulSalesSummary {
  totalSales: number;
  totalBills: number;
  productsSold: number;
  grossProfit: number;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
  productSales: Array<{ productId: string; quantity: number }>;
}

export interface AmulTodaySummary {
  date: string;
  totalSales: number;
  cashSales: number;
  onlineSales: number;
  totalBills: number;
  productsSold: number;
  totalDiscount: number;
  sales: AmulSale[];
}

export interface AmulTodaySalesPage extends PaginatedResponse<AmulSale> {
  date: string;
  totalSales: number;
  cashSales: number;
  onlineSales: number;
  totalBills: number;
  productsSold: number;
  totalDiscount: number;
  sales: AmulSale[];
}

export interface AmulReturnCandidate {
  saleId: string;
  invoiceNumber: string;
  createdAt: string;
  paymentMethod: AmulPaymentMethod;
  item: {
    productId: string;
    name: string;
    barcode: string;
    unitPrice: number;
    quantity: number;
    returnedQuantity: number;
    remainingQuantity: number;
  };
}

export interface AmulReturnBill {
  returnInvoiceNumber: string;
  invoiceNumber: string;
  originalSaleId: string;
  createdAt: string;
  createdByName: string;
  paymentMethod: AmulPaymentMethod;
  refundAmount: number;
  items: Array<{
    productId: string;
    name: string;
    barcode: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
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

  constructor(
    private http: HttpClient,
    private offlineDatabase: OfflineDatabase,
    private offlineSync: OfflineSyncService
  ) {}

  getProducts(): Observable<AmulProduct[]> {
    if (!this.offlineDatabase.available) return this.http.get<AmulProduct[]>(`${this.API}/products`);
    return defer(() => from(this.offlineDatabase.getMaster<AmulProduct[]>('amul-products'))).pipe(
      switchMap(cached => {
        if (!this.offlineSync.isOnline) {
          return cached ? of(cached) : throwError(() => new Error('Amul products are not cached on this device yet'));
        }
        return this.http.get<AmulProduct[]>(`${this.API}/products`).pipe(
          catchError((error: HttpErrorResponse) => {
            if (this.offlineSync.isTransientError(error)) this.offlineSync.markConnectionUnavailable();
            return cached && this.offlineSync.isTransientError(error) ? of(cached) : throwError(() => error);
          })
        );
      }),
      switchMap(products => from(this.offlineDatabase.saveMaster('amul-products', products)).pipe(
        switchMap(() => of(products))
      ))
    );
  }

  getProductsPage(params: PaginationParams & { search?: string; stock?: string; sort?: string }): Observable<PaginatedResponse<AmulProduct>> {
    return this.http.get<PaginatedResponse<AmulProduct>>(`${this.API}/products`, {
      params: {
        page: params.page,
        limit: params.limit,
        ...(params.search ? { search: params.search } : {}),
        ...(params.stock && params.stock !== 'all' ? { stock: params.stock } : {}),
        ...(params.sort ? { sort: params.sort } : {})
      }
    });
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
    return this.http.post<AmulProduct>(`${this.API}/products`, product).pipe(
      concatMap(saved => from(this.updateCachedProducts(products => [...products, saved])).pipe(map(() => saved)))
    );
  }

  updateProduct(id: string, product: Partial<AmulProductUpdate>): Observable<AmulProduct> {
    return this.http.put<AmulProduct>(`${this.API}/products/${id}`, product).pipe(
      concatMap(saved => from(this.updateCachedProducts(products =>
        products.map(current => current._id === id ? saved : current)
      )).pipe(map(() => saved)))
    );
  }

  deleteProduct(id: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.API}/products/${id}`).pipe(
      concatMap(response => from(this.updateCachedProducts(products =>
        products.filter(product => product._id !== id)
      )).pipe(map(() => response)))
    );
  }

  createPurchase(purchase: {
    productId: string;
    quantity: number;
    purchasePrice?: number;
  }): Observable<AmulMovement> {
    return this.http.post<AmulMovement>(`${this.API}/purchases`, purchase).pipe(
      concatMap(movement => from(this.updateCachedProducts(products =>
        products.map(product => product._id === movement.productId
          ? {
              ...product,
              currentStock: product.currentStock + movement.quantity,
              purchasePrice: movement.unitCost
            }
          : product)
      )).pipe(map(() => movement)))
    );
  }

  createStockAdjustment(adjustment: {
    productId: string;
    quantityChange: number;
    reason: string;
  }): Observable<AmulMovement> {
    return this.http.post<AmulMovement>(`${this.API}/inventory/adjustments`, adjustment).pipe(
      concatMap(movement => from(this.updateCachedProducts(products =>
        products.map(product => product._id === movement.productId
          ? {
              ...product,
              currentStock: product.currentStock +
                (movement.direction === 'out' ? -movement.quantity : movement.quantity)
            }
          : product)
      )).pipe(map(() => movement)))
    );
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

  getProductStockHistoryPage(
    productId: string,
    from: string,
    to: string,
    params: PaginationParams
  ): Observable<PaginatedResponse<AmulStockHistoryEntry>> {
    const httpParams = new HttpParams()
      .set('from', from)
      .set('to', to)
      .set('page', params.page)
      .set('limit', params.limit);
    return this.http.get<PaginatedResponse<AmulStockHistoryEntry>>(
      `${this.API}/products/${encodeURIComponent(productId)}/stock-history`,
      { params: httpParams }
    );
  }

  getInventorySummary(): Observable<AmulInventorySummary[]> {
    return this.http.get<AmulInventorySummary[]>(`${this.API}/inventory/summary`);
  }

  createSale(sale: {
    items: Array<{
      productId: string;
      quantity: number;
      name?: string;
      barcode?: string;
      unitPrice?: number;
      purchasePrice?: number;
    }>;
    discountAmount: number;
    paymentMethod: AmulPaymentMethod;
  }): Observable<AmulSale> {
    return this.offlineSync.submit<AmulSale>({
      entityType: 'amul-sale',
      endpoint: '/amul/sales',
      payload: sale,
      createLocalRecord: async (clientOperationId, status, error) => {
        const products = await this.offlineDatabase.getMaster<AmulProduct[]>('amul-products');
        if (!products) throw new Error('Amul products are not cached on this device yet; connect and load them before billing offline');
        const productById = new Map(products.map(product => [product._id, product]));
        const items = sale.items.map(line => {
          const product = productById.get(line.productId);
          if (!product) throw new Error('A cart product is missing from the cached catalogue; refresh before billing offline');
          return {
            productId: line.productId,
            name: product.name,
            barcode: product.barcode,
            quantity: line.quantity,
            unitPrice: product.sellingPrice,
            purchasePrice: product.purchasePrice,
            lineTotal: product.sellingPrice * line.quantity
          };
        });
        const subtotal = items.reduce((total, item) => total + item.lineTotal, 0);
        return {
          _id: `local-${clientOperationId}`,
          invoiceNumber: `PENDING-${clientOperationId.slice(0, 8).toUpperCase()}`,
          items,
          subtotal,
          discountAmount: sale.discountAmount,
          totalAmount: Math.max(0, subtotal - sale.discountAmount),
          grossProfit: items.reduce((total, item) => total + (item.unitPrice - item.purchasePrice) * item.quantity, 0) - sale.discountAmount,
          paymentMethod: sale.paymentMethod,
          paymentStatus: 'pendingSync',
          createdByName: '',
          createdAt: new Date().toISOString(),
          clientOperationId,
          syncState: status,
          ...(error ? { syncError: error } : {})
        };
      }
    }).pipe(
      concatMap(sale => sale.syncState
        ? of(sale)
        : from(this.updateCachedProducts(products => products.map(product => {
            const sold = sale.items.find(item => item.productId === product._id)?.quantity || 0;
            return sold ? { ...product, currentStock: Math.max(0, product.currentStock - sold) } : product;
          }))).pipe(map(() => sale))
    ));
  }

  deleteSale(sale: AmulSale): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.API}/sales/${sale._id}`).pipe(
      concatMap(response => from(Promise.all([
        this.updateCachedProducts(products => products.map(product => {
          const restored = sale.items
            .filter(item => item.productId === product._id)
            .reduce((total, item) => total + item.quantity, 0);
          return restored ? { ...product, currentStock: product.currentStock + restored } : product;
        })),
        this.removeSaleFromCachedToday(sale._id),
        sale.clientOperationId
          ? this.offlineSync.removeSyncedAmulSale(sale.clientOperationId)
          : Promise.resolve()
      ])).pipe(map(() => response)))
    );
  }

  private async removeSaleFromCachedToday(saleId: string): Promise<void> {
    if (!this.offlineDatabase.available) return;
    try {
      const summary = await this.offlineDatabase.getMaster<AmulTodaySummary>('amul-today-sales');
      if (!summary) return;
      const sales = summary.sales.filter(sale => sale._id !== saleId);
      await this.offlineDatabase.saveMaster('amul-today-sales', {
        ...summary,
        sales,
        totalSales: sales.reduce((total, sale) => total + sale.totalAmount, 0),
        cashSales: sales.reduce(
          (total, sale) => total + (sale.paymentMethod === 'cash' ? sale.totalAmount : 0),
          0
        ),
        onlineSales: sales.reduce(
          (total, sale) => total + (sale.paymentMethod === 'upi' || sale.paymentMethod === 'card' ? sale.totalAmount : 0),
          0
        ),
        totalBills: sales.length,
        productsSold: sales.reduce(
          (total, sale) => total + sale.items.reduce((quantity, item) => quantity + item.quantity, 0),
          0
        )
      });
    } catch (error) {
      this.offlineSync.reportStorageError(error);
    }
  }

  getReport(period: AmulReportPeriod): Observable<AmulReport> {
    return this.http.get<AmulReport>(`${this.API}/reports`, {
      params: new HttpParams().set('period', period)
    });
  }

  getTodaySales(): Observable<AmulTodaySummary> {
    if (!this.offlineDatabase.available) return this.http.get<AmulTodaySummary>(`${this.API}/sales/today`);
    const remoteSummary = this.offlineSync.isOnline
      ? this.http.get<AmulTodaySummary>(`${this.API}/sales/today`).pipe(
          catchError((error: HttpErrorResponse) => this.offlineSync.isTransientError(error)
            ? from(this.offlineDatabase.getMaster<AmulTodaySummary>('amul-today-sales')).pipe(
                map(summary => summary || this.emptyTodaySummary())
              )
            : throwError(() => error))
        )
      : from(this.offlineDatabase.getMaster<AmulTodaySummary>('amul-today-sales')).pipe(
          map(summary => summary || this.emptyTodaySummary())
        );

    return remoteSummary.pipe(
      switchMap(summary => from(this.offlineSync.localRecords<AmulSale>('amul-sale')).pipe(
        map(localSales => this.mergeTodaySales(summary, localSales))
      )),
      switchMap(summary => from(this.offlineDatabase.saveMaster('amul-today-sales', summary)).pipe(
        switchMap(() => of(summary))
      ))
    );
  }

  getTodaySalesPage(params: PaginationParams): Observable<AmulTodaySalesPage> {
    return this.http.get<AmulTodaySummary & { pagination: PaginatedResponse<AmulSale> }>(`${this.API}/sales/today`, {
      params: { page: params.page, limit: params.limit }
    }).pipe(
      map(({ pagination, ...summary }) => ({
        ...summary,
        items: pagination.items,
        total: pagination.total,
        page: pagination.page,
        limit: pagination.limit,
        totalPages: pagination.totalPages,
        sales: pagination.items
      })),
      switchMap(summary => from(this.offlineSync.localRecords<AmulSale>('amul-sale')).pipe(
        map(localSales => {
          const remoteIds = new Set(summary.sales.map(sale => sale.clientOperationId).filter(Boolean));
          const localToday = localSales.filter(sale =>
            sale.syncState !== 'synced' &&
            new Date(sale.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === summary.date &&
            (!sale.clientOperationId || !remoteIds.has(sale.clientOperationId))
          );
          const localTotals = localToday.reduce((totals, sale) => {
            totals.totalSales += sale.totalAmount;
            totals.totalDiscount += sale.discountAmount;
            totals.totalBills += 1;
            totals.productsSold += sale.items.reduce((quantity, item) => quantity + item.quantity, 0);
            if (sale.paymentMethod === 'cash') totals.cashSales += sale.totalAmount;
            if (sale.paymentMethod === 'upi' || sale.paymentMethod === 'card') totals.onlineSales += sale.totalAmount;
            return totals;
          }, { totalSales: 0, cashSales: 0, onlineSales: 0, totalDiscount: 0, totalBills: 0, productsSold: 0 });
          const sales = params.page === 1
            ? [...summary.sales, ...localToday].sort((a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              ).slice(0, params.limit)
            : summary.sales;
          const total = summary.total + localToday.length;
          return {
            ...summary,
            totalSales: summary.totalSales + localTotals.totalSales,
            cashSales: summary.cashSales + localTotals.cashSales,
            onlineSales: summary.onlineSales + localTotals.onlineSales,
            totalDiscount: summary.totalDiscount + localTotals.totalDiscount,
            totalBills: summary.totalBills + localTotals.totalBills,
            productsSold: summary.productsSold + localTotals.productsSold,
            items: sales,
            sales,
            total,
            totalPages: Math.ceil(total / params.limit)
          };
        })
      ))
    );
  }

  lookupReturnBarcode(barcode: string): Observable<AmulReturnCandidate[]> {
    return this.http.get<AmulReturnCandidate[]>(
      `${this.API}/returns/lookup/${encodeURIComponent(barcode)}`
    );
  }

  createReturn(saleId: string, items: Array<{ productId: string; quantity: number }>): Observable<{
    message: string;
    returnInvoiceNumber: string;
    invoiceNumber: string;
    refundAmount: number;
    paymentMethod: AmulPaymentMethod;
  }> {
    return this.http.post<{
      message: string;
      returnInvoiceNumber: string;
      invoiceNumber: string;
      refundAmount: number;
      paymentMethod: AmulPaymentMethod;
    }>(`${this.API}/returns`, { saleId, items });
  }

  getReturns(): Observable<AmulReturnBill[]> {
    return this.http.get<AmulReturnBill[]>(`${this.API}/returns`);
  }

  getSales(from: string, to: string): Observable<AmulSale[]> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<AmulSale[]>(`${this.API}/sales`, { params });
  }

  getSalesPage(from: string, to: string, params: PaginationParams): Observable<PaginatedResponse<AmulSale>> {
    return this.http.get<PaginatedResponse<AmulSale>>(`${this.API}/sales`, {
      params: { from, to, page: params.page, limit: params.limit }
    });
  }

  getSalesSummary(from: string, to: string): Observable<AmulSalesSummary> {
    return this.http.get<AmulSalesSummary>(`${this.API}/sales/summary`, { params: { from, to } });
  }

  getInventorySummaryPage(params: PaginationParams): Observable<PaginatedResponse<AmulInventorySummary>> {
    return this.http.get<PaginatedResponse<AmulInventorySummary>>(`${this.API}/inventory/summary`, {
      params: { page: params.page, limit: params.limit }
    });
  }

  getMovementsPage(params: PaginationParams & { search?: string; type?: string }): Observable<PaginatedResponse<AmulMovement>> {
    return this.http.get<PaginatedResponse<AmulMovement>>(`${this.API}/movements`, {
      params: {
        page: params.page,
        limit: params.limit,
        ...(params.search ? { search: params.search } : {}),
        ...(params.type ? { type: params.type } : {})
      }
    });
  }

  private async updateCachedProducts(update: (products: AmulProduct[]) => AmulProduct[]): Promise<void> {
    if (!this.offlineDatabase.available) return;
    try {
      const current = await this.offlineDatabase.getMaster<AmulProduct[]>('amul-products');
      if (current) await this.offlineDatabase.saveMaster('amul-products', update(current));
    } catch (error) {
      this.offlineSync.reportStorageError(error);
    }
  }

  private emptyTodaySummary(): AmulTodaySummary {
    return {
      date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
      totalSales: 0,
      cashSales: 0,
      onlineSales: 0,
      totalBills: 0,
      productsSold: 0,
      totalDiscount: 0,
      sales: []
    };
  }

  private mergeTodaySales(summary: AmulTodaySummary, localSales: AmulSale[]): AmulTodaySummary {
    const remoteIds = new Set(summary.sales.map(sale => sale.clientOperationId).filter(Boolean));
    const localToday = localSales.filter(sale =>
      new Date(sale.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === summary.date &&
      (!sale.clientOperationId || !remoteIds.has(sale.clientOperationId))
    );
    const sales = [...summary.sales, ...localToday].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return {
      ...summary,
      sales,
      totalSales: sales.reduce((total, sale) => total + sale.totalAmount, 0),
      cashSales: sales.reduce((total, sale) => total + (sale.paymentMethod === 'cash' ? sale.totalAmount : 0), 0),
      onlineSales: sales.reduce(
        (total, sale) => total + (sale.paymentMethod === 'upi' || sale.paymentMethod === 'card' ? sale.totalAmount : 0),
        0
      ),
      totalBills: sales.length,
      totalDiscount: sales.reduce((total, sale) => total + sale.discountAmount, 0),
      productsSold: sales.reduce(
        (total, sale) => total + sale.items.reduce((quantity, item) => quantity + item.quantity, 0),
        0
      )
    };
  }
}
