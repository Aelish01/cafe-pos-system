import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth';
import { AmulTodaySummary, AmulService } from '../../core/services/amul';
import { PageChange, PaginationControls } from '../../shared/pagination-controls/pagination-controls';
import { TranslatePipe } from '../../core/services/language';

@Component({
  selector: 'app-amul-today-sales',
  standalone: true,
  imports: [CommonModule, RouterLink, MatSnackBarModule, PaginationControls, TranslatePipe],
  templateUrl: './amul-today-sales.html'
})
export class AmulTodaySales implements OnInit {
  summary: AmulTodaySummary | null = null;
  loading = true;
  page = 1;
  pageSize = 10;
  totalItems = 0;

  get canManageAmul(): boolean {
    return this.authService.canManageAmul();
  }

  get totalDiscount(): number {
    return this.summary?.totalDiscount || 0;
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
    this.amulService.getTodaySalesPage({ page: this.page, limit: this.pageSize }).subscribe({
      next: summary => {
        this.summary = summary;
        this.totalItems = summary.total;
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

  onPageChange(event: PageChange): void {
    this.page = event.page;
    this.pageSize = event.pageSize;
    this.loadSales();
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
