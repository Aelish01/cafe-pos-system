import { ChangeDetectorRef, Component, ElementRef, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  AMUL_CATEGORIES,
  AmulCategory,
  AmulInventorySummary,
  AmulProduct,
  AmulProductCreate,
  AmulProductUpdate,
  AmulService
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
    if (!barcode) return;

    this.barcodeLookupLoading = true;
    this.amulService.getProductByBarcode(barcode).subscribe({
      next: product => {
        if (this.editingId === product._id) {
          this.barcodeLookupMessage = 'This barcode belongs to the product you are editing.';
        } else {
          this.matchedBarcodeProduct = product;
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
        this.barcodeLookupLoading = false;
        if (error.status === 404) {
          this.barcodeLookupMessage = 'Product Not Found. Complete the details below to register this barcode.';
        } else {
          this.formError = error.error?.message || 'Could not check this barcode.';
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
        this.formError = error.error?.message || 'Could not save product.';
        this.snackBar.open(this.formError, 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private resetForm(): void {
    this.editingId = null;
    this.formError = '';
    this.barcodeLookupMessage = '';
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
        this.snackBar.open(error.error?.message || 'Could not load products', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }
}
