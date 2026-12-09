import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../core/services/auth';
import {
  AmulInventorySummary,
  AmulReport,
  AmulReportPeriod,
  AmulSale,
  AmulSalesSummary,
  AmulService
} from '../../core/services/amul';
import { PageChange, PaginationControls } from '../../shared/pagination-controls/pagination-controls';
import { TranslatePipe } from '../../core/services/language';

@Component({
  selector: 'app-amul-dashboard',
  standalone: true,
  imports: [CommonModule, MatSnackBarModule, MatTabsModule, RouterLink, PaginationControls, TranslatePipe],
  templateUrl: './amul-dashboard.html'
})
export class AmulDashboard implements OnInit {
  period: AmulReportPeriod = 'daily';
  report: AmulReport | null = null;
  customSummary: AmulSalesSummary | null = null;
  products: AmulInventorySummary[] = [];
  stockPageItems: AmulInventorySummary[] = [];
  invoicePageSales: AmulSale[] = [];
  totalProducts = 0;
  totalInvoices = 0;
  stockPage = 1;
  stockPageSize = 10;
  invoicePage = 1;
  invoicePageSize = 10;
  fromDate = '';
  toDate = '';
  customRangeApplied = false;
  loading = true;
  salesLoading = false;
  exporting = false;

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
    this.loadStockPage();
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
    return this.customRangeApplied ? this.customSummary?.totalSales || 0 : this.report?.totalSales || 0;
  }

  get displayedBills(): number {
    return this.customRangeApplied ? this.customSummary?.totalBills || 0 : this.report?.totalBills || 0;
  }

  get displayedProductsSold(): number {
    return this.customRangeApplied ? this.customSummary?.productsSold || 0 : this.report?.productsSold || 0;
  }

  get displayedGrossProfit(): number {
    return this.customRangeApplied ? this.customSummary?.grossProfit || 0 : this.report?.grossProfit || 0;
  }

  get displayedCashSales(): number {
    return this.customRangeApplied ? this.customSummary?.cashSales || 0 : this.report?.cashSales || 0;
  }

  get displayedUpiSales(): number {
    return this.customRangeApplied ? this.customSummary?.upiSales || 0 : this.report?.upiSales || 0;
  }

  get displayedCardSales(): number {
    return this.customRangeApplied ? this.customSummary?.cardSales || 0 : this.report?.cardSales || 0;
  }

  get displayedTopProducts(): Array<{ name: string; quantity: number; revenue: number }> {
    return this.customRangeApplied
      ? this.customSummary?.topProducts || []
      : this.report?.topProducts || [];
  }

  get productStockRows(): Array<AmulInventorySummary & { periodSold: number }> {
    const sold = new Map((this.customSummary?.productSales || []).map(item => [item.productId, item.quantity]));
    return this.stockPageItems.map(product => ({ ...product, periodSold: sold.get(product.productId) || 0 }));
  }

  onStockPageChange(event: PageChange): void {
    this.stockPage = event.page;
    this.stockPageSize = event.pageSize;
    this.loadStockPage();
  }

  onInvoicePageChange(event: PageChange): void {
    this.invoicePage = event.page;
    this.invoicePageSize = event.pageSize;
    this.loadInvoicePage();
  }

  applyDateRange(): void {
    if (!this.fromDate || !this.toDate || this.fromDate > this.toDate) {
      this.snackBar.open('Choose a valid date range with the start date on or before the end date.', 'Close', { duration: 3500 });
      return;
    }
    this.customRangeApplied = true;
    this.customSummary = null;
    this.invoicePage = 1;
    this.loadSales(this.fromDate, this.toDate);
  }

  exportSales(): void {
    if (this.exporting) return;
    if (!this.totalInvoices) {
      this.snackBar.open('There are no sales in this date range to export.', 'Close', { duration: 3000 });
      return;
    }
    this.exporting = true;
    this.amulService.getSales(this.fromDate, this.toDate).subscribe({
      next: sales => {
        this.exporting = false;
        this.downloadSalesCsv(sales);
      },
      error: error => {
        this.exporting = false;
        this.snackBar.open(error.error?.message || 'Could not export sales history', 'Close', { duration: 4500 });
      }
    });
  }

  private downloadSalesCsv(sales: AmulSale[]): void {
    if (!sales.length) return;
    const rows = [
      ['Invoice', 'Date', 'Items', 'Units', 'Payment', 'Subtotal', 'Discount', 'Total'],
      ...sales.map(sale => [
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
    forkJoin({
      summary: this.amulService.getSalesSummary(from, to),
      page: this.amulService.getSalesPage(from, to, { page: this.invoicePage, limit: this.invoicePageSize })
    }).subscribe({
      next: ({ summary, page }) => {
        this.customSummary = summary;
        this.invoicePageSales = page.items;
        this.totalInvoices = page.total;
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

  private loadInvoicePage(): void {
    this.amulService.getSalesPage(this.fromDate, this.toDate, {
      page: this.invoicePage,
      limit: this.invoicePageSize
    }).subscribe({
      next: result => {
        this.invoicePageSales = result.items;
        this.totalInvoices = result.total;
        this.cdr.markForCheck();
      },
      error: error => this.snackBar.open(error.error?.message || 'Could not load sales history', 'Close', { duration: 4500 })
    });
  }

  private loadStockPage(): void {
    this.amulService.getInventorySummaryPage({ page: this.stockPage, limit: this.stockPageSize }).subscribe({
      next: result => {
        this.stockPageItems = result.items;
        this.totalProducts = result.total;
        this.cdr.markForCheck();
      },
      error: error => this.snackBar.open(error.error?.message || 'Could not load product stock', 'Close', { duration: 4500 })
    });
  }
}
