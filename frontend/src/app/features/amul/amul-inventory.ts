import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AmulMovement, AmulProduct, AmulService } from '../../core/services/amul';

@Component({
  selector: 'app-amul-inventory',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule],
  templateUrl: './amul-inventory.html'
})
export class AmulInventory implements OnInit {
  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.group({
    productId: this.fb.nonNullable.control('', Validators.required),
    quantity: this.fb.nonNullable.control(1, [Validators.required, Validators.min(1)]),
    purchasePrice: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0.01)]),
    expiryDate: this.fb.control<string | null>(null)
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
  products: AmulProduct[] = [];
  movements: AmulMovement[] = [];
  loading = true;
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
    if (product) this.form.controls.purchasePrice.setValue(product.purchasePrice);
  }

  get lowStockProducts(): AmulProduct[] {
    return this.products.filter(product => product.isActive && product.currentStock <= product.minStock);
  }

  get filteredProducts(): AmulProduct[] {
    const query = this.productSearch.value.trim().toLocaleLowerCase();
    return this.products.filter(product =>
      !query ||
      product.name.toLocaleLowerCase().includes(query) ||
      product.barcode.toLocaleLowerCase().includes(query)
    );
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
      purchasePrice: Number(value.purchasePrice),
      expiryDate: value.expiryDate || null
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(`${movement.quantity} units received for ${movement.productName}`, 'Close', { duration: 3500 });
        this.form.reset({ productId: value.productId, quantity: 1, purchasePrice: value.purchasePrice, expiryDate: null });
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
    this.amulService.getProducts().subscribe({
      next: products => {
        this.products = products;
        if (!this.form.controls.productId.value && products.length) {
          this.form.controls.productId.setValue(products[0]._id);
          this.selectProduct();
        }
        if (!this.adjustmentForm.controls.productId.value) {
          const firstActive = products.find(product => product.isActive);
          if (firstActive) this.adjustmentForm.controls.productId.setValue(firstActive._id);
        }
        this.cdr.markForCheck();
      },
      error: error => {
        this.snackBar.open(error.error?.message || 'Could not load products', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
    this.amulService.getMovements().subscribe({
      next: movements => {
        this.movements = movements;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        this.snackBar.open(error.error?.message || 'Could not load stock history', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }
}
