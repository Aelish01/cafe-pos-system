import { ChangeDetectorRef, Component, ElementRef, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, timeout } from 'rxjs';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth';
import {
  AMUL_CATEGORIES,
  AmulCategory,
  AmulInventorySummary,
  AmulTodayStockSummary,
  AmulMovement,
  AmulProduct,
  AmulProductCreate,
  AmulStockHistoryEntry,
  AmulProductUpdate,
  AmulService,
  ExternalBarcodeProduct
} from '../../core/services/amul';
import { PageChange, PaginationControls } from '../../shared/pagination-controls/pagination-controls';

type StockFilter = 'all' | 'available' | 'low' | 'out';
type ProductSort = 'name' | 'sold-high' | 'sold-low' | 'stock-high' | 'stock-low';

@Component({
  selector: 'app-amul-products',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule, PaginationControls],
  templateUrl: './amul-products.html'
})
export class AmulProducts implements OnInit {
  @ViewChild('barcodeInput') barcodeInput?: ElementRef<HTMLInputElement>;
  private readonly fb = inject(FormBuilder);
  readonly categories = AMUL_CATEGORIES;
  readonly form = this.fb.group({
    name: this.fb.nonNullable.control('', Validators.required),
    barcode: this.fb.nonNullable.control('', Validators.required),
    purchasePrice: this.fb.nonNullable.control(0, Validators.min(0)),
    sellingPrice: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0.01)]),
    initialQuantity: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0)]),
    minStock: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0)]),
    variant: this.fb.nonNullable.control('', Validators.maxLength(60)),
    packSize: this.fb.nonNullable.control('', Validators.maxLength(40)),
    coldStorage: this.fb.nonNullable.control<'ambient' | 'chiller' | 'freezer'>('ambient'),
    storageLitres: this.fb.nonNullable.control(0, Validators.min(0)),
    leadTimeDays: this.fb.nonNullable.control(2, [Validators.min(0), Validators.max(90)]),
    expiryDate: this.fb.nonNullable.control(''),
    batchNumber: this.fb.nonNullable.control('', Validators.maxLength(80)),
    category: this.fb.nonNullable.control<AmulCategory>(AMUL_CATEGORIES[0]),
    isActive: this.fb.nonNullable.control(true)
  });
  readonly receiveForm = this.fb.group({
    quantity: this.fb.nonNullable.control(1, [
      Validators.required,
      Validators.min(1),
      Validators.pattern(/^[1-9]\d*$/)
    ]),
    purchasePrice: this.fb.control<number | null>(null, Validators.min(0.01)),
    expiryDate: this.fb.nonNullable.control(''),
    batchNumber: this.fb.nonNullable.control('', Validators.maxLength(80))
  });
  products: AmulProduct[] = [];
  inventory: AmulInventorySummary[] = [];
  todayStockSummary = new Map<string, AmulTodayStockSummary>();
  editingId: string | null = null;
  editingProduct: AmulProduct | null = null;
  matchedBarcodeProduct: AmulProduct | null = null;
  stockHistoryProduct: AmulProduct | null = null;
  stockHistory: AmulStockHistoryEntry[] = [];
  stockHistoryLoading = false;
  stockHistoryTotal = 0;
  stockHistoryPage = 1;
  stockHistoryPageSize = 10;
  stockHistoryFrom = '';
  stockHistoryTo = '';
  searchText = '';
  stockFilter: StockFilter = 'all';
  sortBy: ProductSort = 'name';
  loading = true;
  saving = false;
  deletingProductId: string | null = null;
  showProductModal = false;
  formError = '';
  barcodeLookupMessage = '';
  barcodeLookupLoading = false;
  barcodeApiUnavailable = false;
  page = 1;
  pageSize = 10;
  totalProducts = 0;

  constructor(
    private amulService: AmulService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadProducts();
  }

  get visibleProducts(): AmulProduct[] {
    const inventoryById = new Map(this.inventory.map(item => [item.productId, item]));
    return this.products.filter(product => !this.canManageAmul || inventoryById.has(product._id)).sort((a, b) => {
      const first = inventoryById.get(a._id);
      const second = inventoryById.get(b._id);
      if (!first || !second) return 0;
      if (this.sortBy === 'sold-high') return second.soldQuantity - first.soldQuantity;
      if (this.sortBy === 'sold-low') return first.soldQuantity - second.soldQuantity;
      if (this.sortBy === 'stock-high') return second.currentStock - first.currentStock;
      if (this.sortBy === 'stock-low') return first.currentStock - second.currentStock;
      return a.name.localeCompare(b.name);
    });
  }

  onProductFiltersChanged(): void {
    this.page = 1;
    this.loadProducts();
  }

  onSortChanged(): void {
    this.page = 1;
    this.loadProducts();
  }

  onPageChange(event: PageChange): void {
    this.page = event.page;
    this.pageSize = event.pageSize;
    this.loadProducts();
  }

  get canManageAmul(): boolean {
    return this.authService.canManageAmul();
  }

  get projectedStockAfterReceive(): number {
    return (this.editingProduct?.currentStock || 0) + Number(this.receiveForm.controls.quantity.value || 0);
  }

  inventoryFor(product: AmulProduct): AmulInventorySummary | undefined {
    return this.inventory.find(item => item.productId === product._id);
  }

  stockSummaryFor(product: AmulProduct): AmulTodayStockSummary {
    return this.todayStockSummary.get(product._id) || {
      productId: product._id,
      stockBeforeToday: product.currentStock,
      quantityAddedToday: 0
    };
  }

  openAddProduct(): void {
    if (!this.canManageAmul) return;
    this.resetForm();
    this.showProductModal = true;
    setTimeout(() => this.barcodeInput?.nativeElement.focus(), 0);
  }

  closeProductModal(): void {
    if (this.saving) return;
    this.showProductModal = false;
    this.resetForm();
  }

  checkScannedBarcode(event: Event): void {
    event.preventDefault();
    if (!this.canManageAmul) return;
    const barcode = this.form.controls.barcode.value.trim().toUpperCase();
    this.form.controls.barcode.setValue(barcode);
    this.matchedBarcodeProduct = null;
    this.formError = '';
    this.barcodeLookupMessage = '';
    this.barcodeApiUnavailable = false;
    if (!barcode) return;

    this.form.patchValue({
      name: '',
      purchasePrice: 0,
      sellingPrice: 0,
      initialQuantity: 0,
      minStock: 0,
      variant: '',
      packSize: '',
      coldStorage: 'ambient',
      storageLitres: 0,
      leadTimeDays: 2,
      expiryDate: '',
      batchNumber: '',
      category: AMUL_CATEGORIES[0],
      isActive: true
    });
    this.barcodeLookupLoading = true;
    this.amulService.getProductByBarcode(barcode).subscribe({
      next: product => {
        if (this.editingId === product._id) {
          this.form.patchValue({
            name: product.name,
            barcode: product.barcode,
            purchasePrice: product.purchasePrice,
            sellingPrice: product.sellingPrice,
            minStock: product.minStock,
            category: product.category,
            isActive: product.isActive
          });
          this.barcodeLookupMessage = 'This barcode belongs to the product you are editing.';
        } else {
          this.matchedBarcodeProduct = product;
          this.form.patchValue({
            name: product.name,
            barcode: product.barcode,
            purchasePrice: product.purchasePrice,
            sellingPrice: product.sellingPrice,
            minStock: product.minStock,
            category: product.category,
            isActive: product.isActive
          });
          this.receiveForm.reset({
            quantity: 1,
            purchasePrice: product.purchasePrice
          });
          this.barcodeLookupMessage = `${product.name} is already registered. Receive stock against this product instead of creating a duplicate.`;
        }
        this.barcodeLookupLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (error.status === 404) {
          if (this.isProductNotFound(error)) {
            this.lookupExternalProduct(barcode);
          } else {
            this.barcodeApiUnavailable = true;
            this.lookupExternalProduct(barcode);
          }
        } else {
          this.barcodeLookupLoading = false;
          this.formError = error.error?.message || 'Could not check this barcode.';
          this.barcodeLookupMessage = 'The scanned barcode is kept. You can fill in the product details manually.';
        }
        this.cdr.markForCheck();
      }
    });
  }

  receiveMatchedStock(): void {
    if (!this.canManageAmul && !this.editingProduct) return;
    this.receiveForm.markAllAsTouched();
    const product = this.matchedBarcodeProduct || this.editingProduct;
    if (this.receiveForm.invalid || this.saving || !product) return;
    const value = this.receiveForm.getRawValue();
    this.saving = true;
    this.amulService.createPurchase({
      productId: product._id,
      quantity: Number(value.quantity),
      ...(this.canManageAmul && value.purchasePrice !== null
        ? { purchasePrice: Number(value.purchasePrice) }
        : {}),
      ...(value.expiryDate ? { expiryDate: value.expiryDate } : {}),
      ...(value.batchNumber.trim() ? { batchNumber: value.batchNumber.trim() } : {})
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(`${movement.quantity} units added to ${movement.productName}`, 'Close', { duration: 3500 });
        if (this.matchedBarcodeProduct || !this.canManageAmul) {
          this.showProductModal = false;
          this.resetForm();
        } else {
          this.editingProduct = { ...product, currentStock: product.currentStock + movement.quantity };
          this.receiveForm.reset({ quantity: 0, purchasePrice: null, expiryDate: '', batchNumber: '' });
        }
        this.loadProducts();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.formError = error.error?.message || 'Could not receive stock.';
        this.cdr.markForCheck();
      }
    });
  }

  editProduct(product: AmulProduct): void {
    this.editingId = product._id;
    this.editingProduct = product;
    this.formError = '';
    this.matchedBarcodeProduct = null;
    if (!this.canManageAmul) {
      this.receiveForm.reset({ quantity: 0, purchasePrice: null, expiryDate: '', batchNumber: '' });
      this.showProductModal = true;
      return;
    }
    this.form.patchValue({
      name: product.name,
      barcode: product.barcode,
      purchasePrice: product.purchasePrice,
      sellingPrice: product.sellingPrice,
      initialQuantity: 0,
      minStock: product.minStock,
      variant: product.variant || '',
      packSize: product.packSize || '',
      coldStorage: product.coldStorage || 'ambient',
      storageLitres: product.storageLitres || 0,
      leadTimeDays: product.leadTimeDays ?? 2,
      expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : '',
      batchNumber: '',
      category: product.category,
      isActive: product.isActive
    });
    this.receiveForm.reset({ quantity: 0, purchasePrice: null, expiryDate: '', batchNumber: '' });
    this.showProductModal = true;
    setTimeout(() => this.barcodeInput?.nativeElement.focus(), 0);
  }

  deleteProduct(product: AmulProduct): void {
    if (!this.canManageAmul || this.deletingProductId) return;
    const confirmed = window.confirm(
      `Delete "${product.name}" from the catalogue? Historical sales and stock records will be retained. Products with remaining stock cannot be deleted.`
    );
    if (!confirmed) return;

    this.deletingProductId = product._id;
    this.amulService.deleteProduct(product._id).subscribe({
      next: () => {
        this.deletingProductId = null;
        this.products = this.products.filter(item => item._id !== product._id);
        this.inventory = this.inventory.filter(item => item.productId !== product._id);
        this.snackBar.open(`${product.name} deleted`, 'Close', { duration: 3500 });
        this.cdr.markForCheck();
      },
      error: error => {
        this.deletingProductId = null;
        this.snackBar.open(
          error.error?.message || 'Could not delete product.',
          'Close',
          { duration: 5000 }
        );
        this.cdr.markForCheck();
      }
    });
  }

  saveProduct(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving || this.matchedBarcodeProduct) return;
    if (!this.canManageAmul && !this.editingId) return;

    const value = this.form.getRawValue();
    const productFields: Omit<AmulProductUpdate, 'isActive'> = {
      name: value.name.trim(),
      barcode: value.barcode.trim().toUpperCase(),
      purchasePrice: Number(value.purchasePrice),
      sellingPrice: Number(value.sellingPrice),
      minStock: Number(value.minStock),
      category: value.category,
      variant: value.variant.trim(),
      packSize: value.packSize.trim(),
      coldStorage: value.coldStorage,
      storageLitres: Number(value.storageLitres),
      leadTimeDays: Number(value.leadTimeDays),
      expiryDate: value.expiryDate || null
    };
    const payload: Partial<AmulProductUpdate> = {
      ...productFields,
      ...(this.canManageAmul ? { isActive: value.isActive } : {})
    };
    this.saving = true;
    this.formError = '';
    const request = this.editingId
      ? this.amulService.updateProduct(this.editingId, payload)
      : this.amulService.createProduct({
          ...productFields,
          initialQuantity: Number(value.initialQuantity),
          batchNumber: value.batchNumber.trim()
        } satisfies AmulProductCreate);
    request.subscribe({
      next: product => {
        this.saving = false;
        this.snackBar.open(`${product.name} saved`, 'Close', { duration: 3000 });
        this.showProductModal = false;
        this.resetForm();
        this.loadProducts();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.formError = this.isApiRouteMissing(error)
          ? 'The Amul product API is missing on the server. Deploy the latest backend, then try again.'
          : error.error?.message || 'Could not save product.';
        this.snackBar.open(this.formError, 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private resetForm(): void {
    this.editingId = null;
    this.formError = '';
    this.barcodeLookupMessage = '';
    this.barcodeApiUnavailable = false;
    this.matchedBarcodeProduct = null;
    this.form.reset({
      name: '',
      barcode: '',
      purchasePrice: 0,
      sellingPrice: 0,
      initialQuantity: 0,
      minStock: 0,
      variant: '',
      packSize: '',
      coldStorage: 'ambient',
      storageLitres: 0,
      leadTimeDays: 2,
      expiryDate: '',
      batchNumber: '',
      category: AMUL_CATEGORIES[0],
      isActive: true
    });
    this.editingProduct = null;
    this.receiveForm.reset({ quantity: 0, purchasePrice: null, expiryDate: '', batchNumber: '' });
  }

  openStockHistory(product: AmulProduct): void {
    if (!this.canManageAmul) return;
    this.stockHistoryProduct = product;
    this.stockHistory = [];
    this.setRecentStockHistoryRange();
    this.loadStockHistory();
  }

  applyStockHistoryRange(): void {
    if (!this.stockHistoryProduct) return;
    if (!this.stockHistoryFrom || !this.stockHistoryTo || this.stockHistoryFrom > this.stockHistoryTo) {
      this.snackBar.open('Choose a valid date range with the start date on or before the end date.', 'Close', { duration: 3500 });
      return;
    }
    this.stockHistoryPage = 1;
    this.loadStockHistory();
  }

  resetStockHistoryRange(): void {
    this.setRecentStockHistoryRange();
    this.stockHistoryPage = 1;
    this.loadStockHistory();
  }

  private setRecentStockHistoryRange(): void {
    const today = new Date();
    const from = new Date(today);
    from.setDate(today.getDate() - 4);
    this.stockHistoryFrom = this.toLocalDateInputValue(from);
    this.stockHistoryTo = this.toLocalDateInputValue(today);
  }

  private toLocalDateInputValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private loadStockHistory(): void {
    if (!this.stockHistoryProduct) return;
    this.stockHistoryLoading = true;
    this.stockHistory = [];
    this.stockHistoryTotal = 0;
    this.amulService.getProductStockHistoryPage(
      this.stockHistoryProduct._id,
      this.stockHistoryFrom,
      this.stockHistoryTo,
      { page: this.stockHistoryPage, limit: this.stockHistoryPageSize }
    ).subscribe({
      next: result => {
        this.stockHistory = result.items;
        this.stockHistoryTotal = result.total;
        this.stockHistoryLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.stockHistoryLoading = false;
        this.stockHistoryProduct = null;
        this.snackBar.open(error.error?.message || 'Could not load product stock history', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  closeStockHistory(): void {
    this.stockHistoryProduct = null;
    this.stockHistory = [];
  }

  onStockHistoryPageChange(event: PageChange): void {
    this.stockHistoryPage = event.page;
    this.stockHistoryPageSize = event.pageSize;
    this.loadStockHistory();
  }

  loadProducts(): void {
    this.loading = true;
    const pageParams = {
      page: this.page,
      limit: this.pageSize,
      search: this.searchText.trim(),
      stock: this.stockFilter,
      sort: this.sortBy
    };
    if (this.canManageAmul) {
      forkJoin({
        products: this.amulService.getProductsPage(pageParams),
        inventory: this.amulService.getInventorySummary()
      }).subscribe({
        next: ({ products, inventory }) => {
          this.products = products.items;
          this.totalProducts = products.total;
          this.inventory = inventory;
          this.loading = false;
          this.cdr.markForCheck();
        },
        error: error => this.handleProductLoadError(error)
      });
      return;
    }
    forkJoin({
      products: this.amulService.getProductsPage(pageParams),
      receipts: this.amulService.getTodayStockSummary()
    }).subscribe({
      next: ({ products, receipts }) => {
        this.products = products.items;
        this.totalProducts = products.total;
        this.inventory = [];
        this.todayStockSummary = new Map(receipts.map(summary => [summary.productId, summary]));
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => this.handleProductLoadError(error)
    });
  }

  private handleProductLoadError(error: HttpErrorResponse): void {
    this.loading = false;
    const message = this.isApiRouteMissing(error)
      ? 'Amul product API is not deployed on the server. Deploy the latest backend.'
      : error.error?.message || 'Could not load products';
    this.snackBar.open(message, 'Close', { duration: 6000 });
    this.cdr.markForCheck();
  }

  private isProductNotFound(error: HttpErrorResponse): boolean {
    const body: unknown = error.error;
    return typeof body === 'object' && body !== null && 'message' in body &&
      body.message === 'Product not found';
  }

  private isApiRouteMissing(error: HttpErrorResponse): boolean {
    return error.status === 404 && typeof error.error === 'string' &&
      /<!doctype html|<html|cannot (get|post|put)/i.test(error.error);
  }

  private isAmulApiRouteMissing(error: HttpErrorResponse): boolean {
    const body: unknown = error.error;
    return typeof body === 'object' && body !== null && 'message' in body &&
      typeof body.message === 'string' && body.message.startsWith('Amul API route not found:');
  }

  private lookupExternalProduct(barcode: string): void {
    this.barcodeLookupLoading = true;
    this.barcodeLookupMessage = 'Not in your Amul catalogue. Searching Open Food Facts...';
    this.amulService.lookupExternalBarcode(barcode).pipe(timeout({ first: 8000 })).subscribe({
      next: response => {
        this.barcodeLookupLoading = false;
        const externalProduct = response.status === 1 ? response.product : undefined;
        if (externalProduct && this.applyExternalProductDetails(externalProduct)) {
          this.barcodeLookupMessage = this.barcodeApiUnavailable
            ? 'Product details found in Open Food Facts and filled in. Verify them; prices must be entered manually. Your Amul server API also needs deployment before saving.'
            : 'Product details found in Open Food Facts and filled in. Verify them and enter selling/purchase prices before saving.';
        } else {
          this.barcodeLookupMessage = this.barcodeApiUnavailable
            ? 'Product Not Found in either catalogue. Enter details manually; your Amul server API needs deployment before saving.'
            : 'Product Not Found in either catalogue. Enter the product details manually.';
        }
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.barcodeLookupLoading = false;
        if (error.status === 404 && this.isAmulApiRouteMissing(error)) {
          this.barcodeApiUnavailable = true;
        }
        this.barcodeLookupMessage = this.barcodeApiUnavailable
          ? 'External lookup route is not deployed on your Amul server. Enter details manually; deploy the latest backend before saving.'
          : 'External lookup is unavailable. The barcode is saved in the form; enter product details manually.';
        this.cdr.markForCheck();
      }
    });
  }

  private applyExternalProductDetails(product: ExternalBarcodeProduct): boolean {
    const productName = product.product_name?.trim();
    if (!productName) return false;

    const brands = product.brands?.split(',').map(brand => brand.trim()).filter(Boolean) || [];
    const brandedName = brands.some(brand => /amul/i.test(brand)) && !/amul/i.test(productName)
      ? `Amul ${productName}`
      : productName;
    const packageSize = product.quantity?.trim();
    const normalizedName = productName.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
    const normalizedPackageSize = packageSize?.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
    const name = packageSize && normalizedPackageSize && !normalizedName.includes(normalizedPackageSize)
      ? `${brandedName} ${packageSize}`
      : brandedName;
    this.form.patchValue({
      name,
      category: this.getAmulCategory(`${name} ${product.categories_tags?.join(' ') || ''}`)
    });
    return true;
  }

  private getAmulCategory(details: string): AmulCategory {
    const value = details.toLocaleLowerCase();
    if (value.includes('gold milk') || value.includes('amul gold')) return 'Amul Gold Milk';
    if (value.includes('taaza')) return 'Amul Taaza Milk';
    if (value.includes('ghee') || value.includes('clarified-butter')) return 'Other Amul Products';
    if (value.includes('butter')) return 'Amul Butter';
    if (value.includes('cheese')) return 'Amul Cheese';
    if (value.includes('ice cream') || value.includes('ice-cream')) return 'Amul Ice Cream';
    if (value.includes('paneer')) return 'Amul Paneer';
    if (value.includes('curd') || value.includes('yogurt') || value.includes('dahi')) return 'Amul Curd';
    if (value.includes('lassi')) return 'Amul Lassi';
    if (value.includes('chocolate')) return 'Amul Chocolates';
    if (value.includes('milk')) return 'Amul Gold Milk';
    return 'Other Amul Products';
  }
}
