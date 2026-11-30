import { ChangeDetectorRef, Component, ElementRef, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, timeout } from 'rxjs';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  AMUL_CATEGORIES,
  AmulCategory,
  AmulInventorySummary,
  AmulProduct,
  AmulProductCreate,
  AmulProductUpdate,
  AmulService,
  ExternalBarcodeProduct
} from '../../core/services/amul';

type StockFilter = 'all' | 'available' | 'low' | 'out';
type ProductSort = 'name' | 'sold-high' | 'sold-low' | 'stock-high' | 'stock-low';

@Component({
  selector: 'app-amul-products',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule],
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
    expiryDate: this.fb.control<string | null>(null),
    category: this.fb.nonNullable.control<AmulCategory>(AMUL_CATEGORIES[0]),
    isActive: this.fb.nonNullable.control(true)
  });
  readonly receiveForm = this.fb.group({
    quantity: this.fb.nonNullable.control(1, [Validators.required, Validators.min(1)]),
    purchasePrice: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0.01)]),
    expiryDate: this.fb.control<string | null>(null)
  });
  products: AmulProduct[] = [];
  inventory: AmulInventorySummary[] = [];
  editingId: string | null = null;
  matchedBarcodeProduct: AmulProduct | null = null;
  searchText = '';
  stockFilter: StockFilter = 'all';
  sortBy: ProductSort = 'name';
  loading = true;
  saving = false;
  showProductModal = false;
  formError = '';
  barcodeLookupMessage = '';
  barcodeLookupLoading = false;
  barcodeApiUnavailable = false;

  constructor(
    private amulService: AmulService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadProducts();
  }

  get visibleProducts(): AmulProduct[] {
    const needle = this.searchText.trim().toLocaleLowerCase();
    const inventoryById = new Map(this.inventory.map(item => [item.productId, item]));
    const filtered = this.products.filter(product => {
      const item = inventoryById.get(product._id);
      const matchesSearch = !needle ||
        product.name.toLocaleLowerCase().includes(needle) ||
        product.barcode.toLocaleLowerCase().includes(needle);
      const matchesStock = this.stockFilter === 'all' ||
        (this.stockFilter === 'available' && product.currentStock > 0) ||
        (this.stockFilter === 'low' && product.currentStock > 0 && product.currentStock <= product.minStock) ||
        (this.stockFilter === 'out' && product.currentStock === 0);
      return matchesSearch && matchesStock && !!item;
    });

    return filtered.sort((a, b) => {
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

  inventoryFor(product: AmulProduct): AmulInventorySummary | undefined {
    return this.inventory.find(item => item.productId === product._id);
  }

  openAddProduct(): void {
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
      expiryDate: null,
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
            expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : null,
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
            expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : null,
            category: product.category,
            isActive: product.isActive
          });
          this.receiveForm.reset({
            quantity: 1,
            purchasePrice: product.purchasePrice,
            expiryDate: null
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
    this.receiveForm.markAllAsTouched();
    if (this.receiveForm.invalid || this.saving || !this.matchedBarcodeProduct) return;
    const value = this.receiveForm.getRawValue();
    this.saving = true;
    this.amulService.createPurchase({
      productId: this.matchedBarcodeProduct._id,
      quantity: Number(value.quantity),
      purchasePrice: Number(value.purchasePrice),
      expiryDate: value.expiryDate || null
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(`${movement.quantity} units added to ${movement.productName}`, 'Close', { duration: 3500 });
        this.showProductModal = false;
        this.resetForm();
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
    this.formError = '';
    this.matchedBarcodeProduct = null;
    this.form.patchValue({
      name: product.name,
      barcode: product.barcode,
      purchasePrice: product.purchasePrice,
      sellingPrice: product.sellingPrice,
      initialQuantity: 0,
      minStock: product.minStock,
      expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : null,
      category: product.category,
      isActive: product.isActive
    });
    this.showProductModal = true;
    setTimeout(() => this.barcodeInput?.nativeElement.focus(), 0);
  }

  saveProduct(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving || this.matchedBarcodeProduct) return;

    const value = this.form.getRawValue();
    const payload: AmulProductUpdate = {
      name: value.name.trim(),
      barcode: value.barcode.trim().toUpperCase(),
      purchasePrice: Number(value.purchasePrice),
      sellingPrice: Number(value.sellingPrice),
      minStock: Number(value.minStock),
      expiryDate: value.expiryDate || null,
      category: value.category,
      isActive: value.isActive
    };
    this.saving = true;
    this.formError = '';
    const request = this.editingId
      ? this.amulService.updateProduct(this.editingId, payload)
      : this.amulService.createProduct({
          ...payload,
          initialQuantity: Number(value.initialQuantity)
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
      expiryDate: null,
      category: AMUL_CATEGORIES[0],
      isActive: true
    });
  }

  loadProducts(): void {
    this.loading = true;
    forkJoin({
      products: this.amulService.getProducts(),
      inventory: this.amulService.getInventorySummary()
    }).subscribe({
      next: ({ products, inventory }) => {
        this.products = products;
        this.inventory = inventory;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        const message = this.isApiRouteMissing(error)
          ? 'Amul product API is not deployed on the server. Deploy the latest backend.'
          : error.error?.message || 'Could not load products';
        this.snackBar.open(message, 'Close', { duration: 6000 });
        this.cdr.markForCheck();
      }
    });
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
