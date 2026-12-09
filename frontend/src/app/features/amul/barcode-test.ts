import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AmulProduct, AmulService } from '../../core/services/amul';
import { TranslatePipe } from '../../core/services/language';

interface ScanRecord {
  barcode: string;
  product: AmulProduct | null;
  scannedAt: Date;
}

@Component({
  selector: 'app-barcode-test',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule, TranslatePipe],
  templateUrl: './barcode-test.html'
})
export class BarcodeTest implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('scannerInput') scannerInput?: ElementRef<HTMLInputElement>;
  readonly barcodeControl = new FormControl('', { nonNullable: true });
  products: AmulProduct[] = [];
  scans: ScanRecord[] = [];
  latestScan: ScanRecord | null = null;
  loading = true;
  private focusTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private amulService: AmulService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.amulService.getProducts().subscribe({
      next: products => {
        this.products = products;
        this.loading = false;
        this.cdr.markForCheck();
        this.focusScanner();
      },
      error: error => {
        this.loading = false;
        this.snackBar.open(error.error?.message || 'Could not load registered barcodes', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  ngAfterViewInit(): void {
    this.focusScanner();
  }

  ngOnDestroy(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
  }

  verifyBarcode(event: Event): void {
    event.preventDefault();
    const barcode = this.barcodeControl.value.trim().toUpperCase();
    this.barcodeControl.setValue('');
    if (!barcode) {
      this.focusScanner();
      return;
    }
    const product = this.products.find(item => item.barcode === barcode && item.isActive) ?? null;
    const scan: ScanRecord = { barcode, product, scannedAt: new Date() };
    this.latestScan = scan;
    this.scans = [scan, ...this.scans].slice(0, 20);
    this.cdr.markForCheck();
    this.focusScanner();
  }

  private focusScanner(): void {
    this.focusTimer = setTimeout(() => this.scannerInput?.nativeElement.focus(), 0);
  }
}
