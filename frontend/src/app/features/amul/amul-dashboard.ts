import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth';
import {
  AmulInventorySummary,
  AmulReport,
  AmulReportPeriod,
  AmulSale,
  AmulService
} from '../../core/services/amul';

@Component({
  selector: 'app-amul-dashboard',
  standalone: true,
  imports: [CommonModule, MatSnackBarModule, MatTabsModule, RouterLink],
  templateUrl: './amul-dashboard.html'
})
export class AmulDashboard implements OnInit {
  period: AmulReportPeriod = 'daily';
  report: AmulReport | null = null;
  sales: AmulSale[] = [];
  products: AmulInventorySummary[] = [];
  fromDate = '';
  toDate = '';
  customRangeApplied = false;
  loading = true;
  salesLoading = false;

  get canManageAmul(): boolean {
    return this.authService.canManageAmul();
  }

  constructor(
    private amulService: AmulService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadReport();
    this.amulService.getInventorySummary().subscribe({
      next: products => {
        this.products = products;
        this.cdr.markForCheck();
      },
      error: error => {
        this.snackBar.open(error.error?.message || 'Could not load inventory alerts', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  selectPeriod(period: AmulReportPeriod): void {
    if (this.period === period && !this.customRangeApplied) return;
    this.period = period;
    this.customRangeApplied = false;
    this.loadReport();
  }

  get lowStockProducts(): AmulInventorySummary[] {
    return this.products.filter(product =>
      product.isActive && product.currentStock > 0 && product.currentStock <= product.minStock
    );
  }

  get outOfStockProducts(): AmulInventorySummary[] {
    return this.products.filter(product => product.isActive && product.currentStock === 0);
  }

  get displayedTotalSales(): number {
    return this.customRangeApplied ? this.sales.reduce((sum, sale) => sum + sale.totalAmount, 0) : this.report?.totalSales || 0;
  }

  get displayedBills(): number {
    return this.customRangeApplied ? this.sales.length : this.report?.totalBills || 0;
  }

  get displayedProductsSold(): number {
    return this.customRangeApplied
      ? this.sales.reduce((sum, sale) => sum + sale.items.reduce((quantity, item) => quantity + item.quantity, 0), 0)
      : this.report?.productsSold || 0;
  }

  get displayedGrossProfit(): number {
    return this.customRangeApplied
      ? this.sales.reduce((sum, sale) => sum + sale.grossProfit, 0)
      : this.report?.grossProfit || 0;
  }

  get displayedCashSales(): number {
    return this.customRangeApplied
      ? this.sales.filter(sale => sale.paymentMethod === 'cash').reduce((sum, sale) => sum + sale.totalAmount, 0)
      : this.report?.cashSales || 0;
  }

  get displayedUpiSales(): number {
    return this.customRangeApplied
      ? this.sales.filter(sale => sale.paymentMethod === 'upi').reduce((sum, sale) => sum + sale.totalAmount, 0)
      : this.report?.upiSales || 0;
  }

  get displayedCardSales(): number {
    return this.customRangeApplied
      ? this.sales.filter(sale => sale.paymentMethod === 'card').reduce((sum, sale) => sum + sale.totalAmount, 0)
      : this.report?.cardSales || 0;
  }

  get displayedTopProducts(): Array<{ name: string; quantity: number; revenue: number }> {
    if (!this.customRangeApplied) return this.report?.topProducts || [];
    const products = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const sale of this.sales) {
      for (const item of sale.items) {
        const row = products.get(item.productId) || { name: item.name, quantity: 0, revenue: 0 };
        row.quantity += item.quantity;
        row.revenue += item.lineTotal;
        products.set(item.productId, row);
      }
    }
    return Array.from(products.values()).sort((a, b) => b.quantity - a.quantity);
  }

  get productStockRows(): Array<AmulInventorySummary & { periodSold: number }> {
    const sold = new Map<string, number>();
    for (const sale of this.sales) {
      for (const item of sale.items) {
        sold.set(item.productId, (sold.get(item.productId) || 0) + item.quantity);
      }
    }
    return this.products.map(product => ({ ...product, periodSold: sold.get(product.productId) || 0 }));
  }

  applyDateRange(): void {
    if (!this.fromDate || !this.toDate || this.fromDate > this.toDate) {
      this.snackBar.open('Choose a valid date range with the start date on or before the end date.', 'Close', { duration: 3500 });
      return;
    }
    this.customRangeApplied = true;
    this.sales = [];
    this.loadSales(this.fromDate, this.toDate);
  }

  exportSales(): void {
    if (!this.sales.length) {
      this.snackBar.open('There are no sales in this date range to export.', 'Close', { duration: 3000 });
      return;
    }
    const rows = [
      ['Invoice', 'Date', 'Items', 'Units', 'Payment', 'Subtotal', 'Discount', 'Total'],
      ...this.sales.map(sale => [
        sale.invoiceNumber,
        new Date(sale.createdAt).toISOString(),
        String(sale.items.length),
        String(sale.items.reduce((sum, item) => sum + item.quantity, 0)),
        sale.paymentMethod,
        sale.subtotal.toFixed(2),
        sale.discountAmount.toFixed(2),
        sale.totalAmount.toFixed(2)
      ])
    ];
    const csv = rows.map(row => row.map(value => `"${value.replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `amul-sales-${this.fromDate}-to-${this.toDate}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  deleteBill(sale: AmulSale): void {
    if (!this.canManageAmul || sale.syncState && sale.syncState !== 'synced') return;
    if (!window.confirm(
      `Delete invoice ${sale.invoiceNumber}? Its items will be removed from sales and stock history, and stock will be restored.`
    )) return;

    this.amulService.deleteSale(sale).subscribe({
      next: response => {
        this.snackBar.open(response.message, 'Close', { duration: 3500 });
        if (this.customRangeApplied) this.loadSales(this.fromDate, this.toDate);
        else this.loadReport();
      },
      error: error => {
        this.snackBar.open(error.error?.message || 'Could not delete this bill.', 'Close', { duration: 5000 });
      }
    });
  }

  private loadReport(): void {
    this.loading = true;
    this.salesLoading = true;
    this.amulService.getReport(this.period).subscribe({
      next: report => {
        this.report = report;
        this.fromDate = report.from;
        this.toDate = report.to;
        this.loading = false;
        this.cdr.markForCheck();
        this.loadSales(report.from, report.to);
      },
      error: error => {
        this.loading = false;
        this.salesLoading = false;
        this.snackBar.open(error.error?.message || 'Could not load Amul sales report', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private loadSales(from: string, to: string): void {
    this.salesLoading = true;
    this.amulService.getSales(from, to).subscribe({
      next: sales => {
        this.sales = sales;
        this.salesLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.salesLoading = false;
        this.snackBar.open(error.error?.message || 'Could not load sales history', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }
}
