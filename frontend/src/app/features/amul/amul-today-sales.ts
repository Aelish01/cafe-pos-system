import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth';
import { AmulTodaySummary, AmulService } from '../../core/services/amul';

@Component({
  selector: 'app-amul-today-sales',
  standalone: true,
  imports: [CommonModule, RouterLink, MatSnackBarModule],
  templateUrl: './amul-today-sales.html'
})
export class AmulTodaySales implements OnInit {
  summary: AmulTodaySummary | null = null;
  loading = true;

  get canManageAmul(): boolean {
    return this.authService.canManageAmul();
  }

  get totalDiscount(): number {
    const discountCents = this.summary?.sales.reduce(
      (total, sale) => total + Math.round(sale.discountAmount * 100),
      0
    ) ?? 0;
    return discountCents / 100;
  }

  constructor(
    private amulService: AmulService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadSales();
  }

  loadSales(): void {
    this.loading = true;
    this.amulService.getTodaySales().subscribe({
      next: summary => {
        this.summary = summary;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        this.snackBar.open(error.error?.message || 'Could not load today’s Amul sales', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  deleteBill(sale: AmulTodaySummary['sales'][number]): void {
    if (!this.canManageAmul || sale.syncState && sale.syncState !== 'synced') return;
    if (!window.confirm(
      `Delete invoice ${sale.invoiceNumber}? Its items will be removed from sales and stock history, and stock will be restored.`
    )) return;

    this.amulService.deleteSale(sale).subscribe({
      next: response => {
        this.snackBar.open(response.message, 'Close', { duration: 3500 });
        this.loadSales();
      },
      error: error => {
        this.snackBar.open(error.error?.message || 'Could not delete this bill.', 'Close', { duration: 5000 });
      }
    });
  }
}
