import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AmulMovement, AmulProduct, AmulService } from '../../core/services/amul';
import { PageChange, PaginationControls } from '../../shared/pagination-controls/pagination-controls';

type MovementFilter = 'all' | 'stock-in' | 'sale' | 'adjustment';

@Component({
  selector: 'app-amul-inventory',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink, MatSnackBarModule, PaginationControls],
  templateUrl: './amul-inventory.html'
})
export class AmulInventory implements OnInit {
  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.group({
    productId: this.fb.nonNullable.control('', Validators.required),
    quantity: this.fb.nonNullable.control(1, [Validators.required, Validators.min(1)]),
    purchasePrice: this.fb.control<number | null>(null, Validators.min(0.01)),
    expiryDate: this.fb.nonNullable.control(''),
    batchNumber: this.fb.nonNullable.control('', Validators.maxLength(80))
  });
  readonly adjustmentForm = this.fb.group({
    productId: this.fb.nonNullable.control('', Validators.required),
    quantityChange: this.fb.nonNullable.control(0, [
      Validators.required,
      Validators.pattern(/^-?[1-9]\d*$/)
    ]),
    reason: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(200)])
  });
  readonly productSearch = new FormControl('', { nonNullable: true });
  movementSearch = '';
  movementFilter: MovementFilter = 'all';
  products: AmulProduct[] = [];
  stockProducts: AmulProduct[] = [];
  movements: AmulMovement[] = [];
  totalStockProducts = 0;
  totalMovements = 0;
  stockPage = 1;
  movementPage = 1;
  stockPageSize = 10;
  movementPageSize = 10;
  loading = true;
  loadError = '';
  saving = false;

  constructor(
    private amulService: AmulService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadInventory();
  }

  selectProduct(): void {
    const product = this.products.find(item => item._id === this.form.controls.productId.value);
    if (product) this.form.controls.purchasePrice.setValue(product.purchasePrice || null);
  }

  get lowStockProducts(): AmulProduct[] {
    return this.products.filter(product => product.isActive && product.currentStock <= product.minStock);
  }

  get activeProducts(): AmulProduct[] {
    return this.products.filter(product => product.isActive);
  }

  get totalAvailableStock(): number {
    return this.activeProducts.reduce((total, product) => total + product.currentStock, 0);
  }

  get filteredProducts(): AmulProduct[] {
    const query = this.productSearch.value.trim().toLocaleLowerCase();
    const selectedIds = new Set([
      this.form.controls.productId.value,
      this.adjustmentForm.controls.productId.value
    ]);
    return this.products.filter(product => selectedIds.has(product._id) || !query ||
      product.name.toLocaleLowerCase().includes(query) ||
      product.barcode.toLocaleLowerCase().includes(query));
  }

  get selectedReceiveProduct(): AmulProduct | undefined {
    return this.products.find(product => product._id === this.form.controls.productId.value);
  }

  get projectedReceiveStock(): number {
    return (this.selectedReceiveProduct?.currentStock || 0) + Number(this.form.controls.quantity.value || 0);
  }

  get selectedAdjustmentProduct(): AmulProduct | undefined {
    return this.products.find(product => product._id === this.adjustmentForm.controls.productId.value);
  }

  get projectedAdjustedStock(): number | null {
    if (!this.selectedAdjustmentProduct) return null;
    return this.selectedAdjustmentProduct.currentStock + Number(this.adjustmentForm.controls.quantityChange.value || 0);
  }

  get visibleProducts(): AmulProduct[] {
    return this.stockProducts;
  }

  get visibleMovements(): AmulMovement[] {
    return this.movements;
  }

  onStockFiltersChanged(): void {
    this.stockPage = 1;
    this.loadInventory();
  }

  onStockPageChange(event: PageChange): void {
    this.stockPage = event.page;
    this.stockPageSize = event.pageSize;
    this.loadInventory();
  }

  onMovementFiltersChanged(): void {
    this.movementPage = 1;
    this.loadMovements();
  }

  onMovementPageChange(event: PageChange): void {
    this.movementPage = event.page;
    this.movementPageSize = event.pageSize;
    this.loadMovements();
  }

  movementLabel(type: AmulMovement['type']): string {
    if (type === 'opening') return 'Opening stock';
    if (type === 'purchase') return 'Stock added';
    if (type === 'sale') return 'Stock sold';
    return 'Stock adjusted';
  }

  receiveStock(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving) return;
    const value = this.form.getRawValue();
    this.saving = true;
    this.amulService.createPurchase({
      productId: value.productId,
      quantity: Number(value.quantity),
      ...(value.purchasePrice ? { purchasePrice: Number(value.purchasePrice) } : {}),
      ...(value.expiryDate ? { expiryDate: value.expiryDate } : {}),
      ...(value.batchNumber.trim() ? { batchNumber: value.batchNumber.trim() } : {})
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(`${movement.quantity} units received for ${movement.productName}`, 'Close', { duration: 3500 });
        this.form.reset({
          productId: value.productId,
          quantity: 1,
          purchasePrice: value.purchasePrice,
          expiryDate: '',
          batchNumber: ''
        });
        this.loadInventory();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.snackBar.open(error.error?.message || 'Could not record stock entry', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  adjustStock(): void {
    this.adjustmentForm.markAllAsTouched();
    if (this.adjustmentForm.invalid || this.saving) return;
    const value = this.adjustmentForm.getRawValue();
    this.saving = true;
    this.amulService.createStockAdjustment({
      productId: value.productId,
      quantityChange: Number(value.quantityChange),
      reason: value.reason.trim()
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(
          `${movement.direction === 'out' ? 'Removed' : 'Added'} ${movement.quantity} units for ${movement.productName}`,
          'Close',
          { duration: 3500 }
        );
        this.adjustmentForm.reset({ productId: value.productId, quantityChange: 0, reason: '' });
        this.loadInventory();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.snackBar.open(error.error?.message || 'Could not adjust stock', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private loadInventory(): void {
    this.loading = true;
    this.loadError = '';
    forkJoin({
      products: this.amulService.getProducts(),
      stock: this.amulService.getProductsPage({
        page: this.stockPage,
        limit: this.stockPageSize,
        search: this.productSearch.value.trim()
      })
    }).subscribe({
      next: ({ products, stock }) => {
        this.products = products;
        this.stockProducts = stock.items;
        this.totalStockProducts = stock.total;
        const selectedReceive = products.find(product => product._id === this.form.controls.productId.value && product.isActive);
        if (!selectedReceive) {
          const firstActive = products.find(product => product.isActive);
          this.form.controls.productId.setValue(firstActive?._id || '');
          this.selectProduct();
        }
        const selectedAdjustment = products.find(product =>
          product._id === this.adjustmentForm.controls.productId.value && product.isActive
        );
        if (!selectedAdjustment) {
          const firstActive = products.find(product => product.isActive);
          this.adjustmentForm.controls.productId.setValue(firstActive?._id || '');
        }
        this.loading = false;
        this.loadMovements();
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        this.loadError = error.error?.message || 'Could not load inventory and stock history.';
        this.snackBar.open(this.loadError, 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private loadMovements(): void {
    this.amulService.getMovementsPage({
      page: this.movementPage,
      limit: this.movementPageSize,
      search: this.movementSearch.trim(),
      type: this.movementFilter
    }).subscribe({
      next: result => {
        this.movements = result.items;
        this.totalMovements = result.total;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loadError = error.error?.message || 'Could not load stock movement history.';
        this.snackBar.open(this.loadError, 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }
}
