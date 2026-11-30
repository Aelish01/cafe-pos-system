import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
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

  constructor(
    private amulService: AmulService,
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
}
