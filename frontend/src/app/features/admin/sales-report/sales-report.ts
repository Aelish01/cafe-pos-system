import { ChangeDetectorRef, Component, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatTableModule } from '@angular/material/table';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatExpansionModule } from '@angular/material/expansion';
import { RouterModule } from '@angular/router';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { Subscription } from 'rxjs';
import { BillService, Bill } from '../../../core/services/bill';
import { AuthService } from '../../../core/services/auth';
import { PageChange, PaginationControls } from '../../../shared/pagination-controls/pagination-controls';
import { TranslatePipe } from '../../../core/services/language';

@Component({
  selector: 'app-sales-report',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, DatePipe,
    MatTableModule, MatButtonModule, MatIconModule, MatCardModule,
    MatFormFieldModule, MatInputModule, MatDatepickerModule, MatNativeDateModule,
    MatSidenavModule, MatToolbarModule, MatListModule, MatDividerModule,
    MatProgressSpinnerModule, MatExpansionModule, RouterModule, PaginationControls, TranslatePipe
  ],
  templateUrl: './sales-report.html',
  styleUrl: './sales-report.scss'
})
export class SalesReport implements OnInit, OnDestroy {
  @ViewChild('sidenav') sidenav!: MatSidenav;

  bills: Bill[] = [];
  filteredBills: Bill[] = [];
  displayedColumns = ['createdAt', 'createdByName', 'itemCount', 'paymentMethod', 'totalAmount'];
  loading = true;
  filterForm: FormGroup;
  isMobile = false;
  private bpSub!: Subscription;
  page = 1;
  pageSize = 10;
  totalItems = 0;
  totalRevenue = 0;

  constructor(
    private billService: BillService,
    private fb: FormBuilder,
    public authService: AuthService,
    private bp: BreakpointObserver,
    private cdr: ChangeDetectorRef
  ) {
    this.filterForm = this.fb.group({ startDate: [''], endDate: [''] });
  }

  ngOnInit() {
    this.bpSub = this.bp.observe([Breakpoints.Handset, Breakpoints.TabletPortrait])
      .subscribe(r => {
        this.isMobile = r.matches;
        this.cdr.markForCheck();
      });
    this.loadBills();
  }

  ngOnDestroy() { this.bpSub?.unsubscribe(); }

  loadBills() {
    this.loading = true;
    const { startDate, endDate } = this.filterForm.getRawValue();
    this.billService.getAllBillsPage({
      page: this.page,
      limit: this.pageSize,
      ...(startDate ? { from: this.toDateOnly(startDate) } : {}),
      ...(endDate ? { to: this.toDateOnly(endDate) } : {})
    }).subscribe({
      next: (result) => {
        this.bills = result.items;
        this.filteredBills = result.items;
        this.totalItems = result.total;
        this.totalRevenue = result.totalAmount || 0;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  applyFilter() {
    this.page = 1;
    this.loadBills();
  }

  resetFilter() { this.filterForm.reset(); this.page = 1; this.loadBills(); }

  getTotalRevenue() { return this.totalRevenue; }

  onPageChange(event: PageChange): void {
    this.page = event.page;
    this.pageSize = event.pageSize;
    this.loadBills();
  }

  private toDateOnly(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  toggleSidenav() { this.sidenav.toggle(); }
  closeSidenavIfMobile() { if (this.isMobile) this.sidenav.close(); }
}
