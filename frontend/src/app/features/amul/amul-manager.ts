import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { forkJoin } from 'rxjs';
import { AmulInventorySummary, AmulService, AmulTodaySummary } from '../../core/services/amul';
import { PageChange, PaginationControls } from '../../shared/pagination-controls/pagination-controls';
import { TranslatePipe } from '../../core/services/language';

@Component({
  selector: 'app-amul-manager',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, MatSnackBarModule, PaginationControls, TranslatePipe],
  templateUrl: './amul-manager.html'
})
export class AmulManager implements OnInit {
  private readonly fb = inject(FormBuilder);
  readonly purchaseForm = this.fb.group({
    productId: this.fb.nonNullable.control('', Validators.required),
    quantity: this.fb.nonNullable.control(1, [Validators.required, Validators.min(1)]),
    purchasePrice: this.fb.nonNullable.control(0, [Validators.required, Validators.min(0.01)])
  });
  inventory: AmulInventorySummary[] = [];
  inventoryPageItems: AmulInventorySummary[] = [];
  inventoryTotal = 0;
  page = 1;
  pageSize = 10;
  today: AmulTodaySummary | null = null;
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

  get totalReceived(): number {
    return this.inventory.reduce((sum, product) => sum + product.purchasedQuantity, 0);
  }

  get totalProducts(): number {
    return this.inventory.filter(product => product.isActive).length;
  }

  get totalSold(): number {
    return this.inventory.reduce((sum, product) => sum + product.soldQuantity, 0);
  }

  get totalStock(): number {
    return this.inventory.reduce((sum, product) => sum + product.currentStock, 0);
  }

  get reorderCount(): number {
    return this.inventory.filter(product =>
      product.isActive && product.currentStock > 0 && product.suggestedOrderQuantity > 0
    ).length;
  }

  get outOfStockCount(): number {
    return this.inventory.filter(product => product.isActive && product.currentStock === 0).length;
  }

  get reorderUnits(): number {
    return this.inventory.reduce(
      (sum, product) => sum + (product.isActive ? product.suggestedOrderQuantity : 0),
      0
    );
  }

  selectProduct(): void {
    const product = this.inventory.find(item => item.productId === this.purchaseForm.controls.productId.value);
    if (product) this.purchaseForm.controls.purchasePrice.setValue(product.purchasePrice);
  }

  receiveStock(): void {
    this.purchaseForm.markAllAsTouched();
    if (this.purchaseForm.invalid || this.saving) return;

    const value = this.purchaseForm.getRawValue();
    this.saving = true;
    this.amulService.createPurchase({
      productId: value.productId,
      quantity: Number(value.quantity),
      purchasePrice: Number(value.purchasePrice)
    }).subscribe({
      next: movement => {
        this.saving = false;
        this.snackBar.open(`${movement.quantity} units added to ${movement.productName}`, 'Close', { duration: 3500 });
        this.purchaseForm.reset({
          productId: value.productId,
          quantity: 1,
          purchasePrice: value.purchasePrice
        });
        this.loadInventory();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.snackBar.open(error.error?.message || 'Could not add Amul stock', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  onPageChange(event: PageChange): void {
    this.page = event.page;
    this.pageSize = event.pageSize;
    this.loadInventory();
  }

  loadInventory(): void {
    this.loading = true;
    forkJoin({
      inventory: this.amulService.getInventorySummary(),
      page: this.amulService.getInventorySummaryPage({ page: this.page, limit: this.pageSize }),
      today: this.amulService.getTodaySalesPage({ page: 1, limit: 10 })
    }).subscribe({
      next: ({ inventory, page, today }) => {
        this.inventory = inventory;
        this.inventoryPageItems = page.items;
        this.inventoryTotal = page.total;
        this.today = today;
        if (!this.purchaseForm.controls.productId.value) {
          const firstActive = inventory.find(product => product.isActive);
          if (firstActive) {
            this.purchaseForm.controls.productId.setValue(firstActive.productId);
            this.selectProduct();
          }
        }
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        this.snackBar.open(error.error?.message || 'Could not load Amul inventory summary', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }
}
