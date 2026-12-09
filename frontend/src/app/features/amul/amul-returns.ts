import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  AmulReturnBill,
  AmulReturnCandidate,
  AmulService
} from '../../core/services/amul';
import { TranslatePipe } from '../../core/services/language';

interface ScannedReturnItem {
  productId: string;
  name: string;
  barcode: string;
  unitPrice: number;
  quantity: number;
  maxQuantity: number;
}

@Component({
  selector: 'app-amul-returns',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule, MatTabsModule, TranslatePipe],
  templateUrl: './amul-returns.html'
})
export class AmulReturns implements OnInit, AfterViewInit {
  @ViewChild('barcodeInput') barcodeInput?: ElementRef<HTMLInputElement>;
  readonly barcodeControl = new FormControl('', { nonNullable: true });
  candidates: AmulReturnCandidate[] = [];
  scannedItems: ScannedReturnItem[] = [];
  returnBills: AmulReturnBill[] = [];
  selectedSaleId = '';
  selectedInvoice = '';
  loadingReturns = false;
  scanning = false;
  saving = false;
  scanMessage = '';
  activeTab = 0;

  constructor(
    private amulService: AmulService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadReturns();
  }

  ngAfterViewInit(): void {
    this.focusScanner();
  }

  onTabChange(index: number): void {
    this.activeTab = index;
    if (index === 0) this.focusScanner();
    else this.loadReturns();
  }

  scanBarcode(event: Event): void {
    event.preventDefault();
    if (this.scanning || this.saving) return;
    const barcode = this.barcodeControl.value.trim().toUpperCase();
    this.barcodeControl.setValue('');
    if (!barcode) {
      this.scanMessage = 'Scan or enter a product barcode first.';
      this.focusScanner();
      return;
    }

    this.scanning = true;
    this.scanMessage = '';
    this.amulService.lookupReturnBarcode(barcode).subscribe({
      next: matches => {
        this.scanning = false;
        const eligible = matches.filter(match => match.item.remainingQuantity > 0);
        if (this.selectedSaleId) {
          const match = eligible.find(candidate => candidate.saleId === this.selectedSaleId);
          if (!match) {
            this.scanMessage = `Barcode ${barcode} is not available to return on invoice ${this.selectedInvoice}.`;
          } else {
            this.addScannedItem(match);
          }
        } else if (eligible.length === 1) {
          this.selectCandidate(eligible[0]);
          this.addScannedItem(eligible[0]);
        } else if (eligible.length > 1) {
          this.candidates = eligible;
          this.scanMessage = 'This barcode appears on multiple eligible bills. Select the bill for this return.';
        } else {
          this.scanMessage = `No eligible sold item found for barcode ${barcode}.`;
        }
        this.cdr.markForCheck();
        this.focusScanner();
      },
      error: error => {
        this.scanning = false;
        this.scanMessage = error.error?.message || 'Could not find a matching sold item.';
        this.cdr.markForCheck();
        this.focusScanner();
      }
    });
  }

  selectCandidate(candidate: AmulReturnCandidate): void {
    if (this.selectedSaleId && this.selectedSaleId !== candidate.saleId) return;
    this.selectedSaleId = candidate.saleId;
    this.selectedInvoice = candidate.invoiceNumber;
    this.candidates = [];
    this.addScannedItem(candidate);
    this.focusScanner();
  }

  addScannedItem(candidate: AmulReturnCandidate): void {
    if (this.selectedSaleId && this.selectedSaleId !== candidate.saleId) {
      this.scanMessage = 'One return bill can contain items from only one original invoice.';
      return;
    }
    this.selectedSaleId = candidate.saleId;
    this.selectedInvoice = candidate.invoiceNumber;
    const existing = this.scannedItems.find(item => item.productId === candidate.item.productId);
    const quantity = (existing?.quantity || 0) + 1;
    if (quantity > candidate.item.remainingQuantity) {
      this.scanMessage = `All remaining ${candidate.item.name} from this bill are already scanned.`;
      return;
    }
    if (existing) existing.quantity = quantity;
    else {
      this.scannedItems.push({
        productId: candidate.item.productId,
        name: candidate.item.name,
        barcode: candidate.item.barcode,
        unitPrice: candidate.item.unitPrice,
        quantity: 1,
        maxQuantity: candidate.item.remainingQuantity
      });
    }
    const quantityInCart = this.scannedItems.reduce((sum, item) => sum + item.quantity, 0);
    this.scanMessage = `${candidate.item.name} scanned · ${quantityInCart} item(s) in return`;
  }

  removeScannedItem(productId: string): void {
    this.scannedItems = this.scannedItems.filter(item => item.productId !== productId);
    if (!this.scannedItems.length) this.resetReturn();
  }

  get returnTotal(): number {
    return this.scannedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  }

  completeReturn(): void {
    if (this.saving || !this.selectedSaleId || !this.scannedItems.length) return;
    const saleId = this.selectedSaleId;
    const items = this.scannedItems.map(({ productId, quantity }) => ({ productId, quantity }));
    this.saving = true;
    this.amulService.createReturn(saleId, items).subscribe({
      next: result => {
        this.saving = false;
        this.snackBar.open(
          `${result.returnInvoiceNumber} created. Refund ₹${result.refundAmount.toFixed(2)} recorded; process actual payment separately.`,
          'Close',
          { duration: 6500 }
        );
        this.resetReturn();
        this.loadReturns();
        this.cdr.markForCheck();
      },
      error: error => {
        this.saving = false;
        this.snackBar.open(error.error?.message || 'Could not create return bill.', 'Close', { duration: 5000 });
        this.cdr.markForCheck();
      }
    });
  }

  resetReturn(): void {
    this.selectedSaleId = '';
    this.selectedInvoice = '';
    this.scannedItems = [];
    this.candidates = [];
    this.scanMessage = '';
    this.focusScanner();
  }

  loadReturns(): void {
    this.loadingReturns = true;
    this.amulService.getReturns().subscribe({
      next: bills => {
        this.returnBills = bills;
        this.loadingReturns = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loadingReturns = false;
        this.snackBar.open(error.error?.message || 'Could not load return bills.', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  private focusScanner(): void {
    setTimeout(() => this.barcodeInput?.nativeElement.focus(), 0);
  }
}
