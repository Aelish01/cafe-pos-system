import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AmulCartLine, AmulPaymentMethod, AmulProduct, AmulSale, AmulService } from '../../core/services/amul';
import { AuthService } from '../../core/services/auth';
import { OfflineSyncService } from '../../core/services/offline-sync';
import { AmulRetailAiService } from '../../core/services/amul-retail-ai';

@Component({
  selector: 'app-amul-billing',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatSnackBarModule, RouterLink],
  templateUrl: './amul-billing.html'
})
export class AmulBilling implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('barcodeInput') barcodeInput?: ElementRef<HTMLInputElement>;
  readonly barcodeControl = new FormControl('', { nonNullable: true });
  readonly searchControl = new FormControl('', { nonNullable: true });
  readonly discountControl = new FormControl(0, {
    nonNullable: true,
    validators: [Validators.min(0)]
  });
  products: AmulProduct[] = [];
  cart: AmulCartLine[] = [];
  addOnSuggestions: Array<{ id: string; name: string; category: string; price: number; currentStock: number }> = [];
  readonly paymentMethods: AmulPaymentMethod[] = ['cash', 'upi', 'card'];
  paymentMethod: AmulPaymentMethod = 'cash';
  lastSale: AmulSale | null = null;
  scanMessage = '';
  scanIsError = false;
  loading = true;
  submitting = false;
  private focusTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private amulService: AmulService,
    public authService: AuthService,
    public offlineSync: OfflineSyncService,
    private retailAi: AmulRetailAiService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadProducts();
  }

  ngAfterViewInit(): void {
    this.focusScanner();
  }

  ngOnDestroy(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
  }

  get filteredProducts(): AmulProduct[] {
    const query = this.searchControl.value.trim().toLocaleLowerCase();
    return this.products.filter(product =>
      product.isActive &&
      (product.currentStock > 0 || !this.offlineSync.isOnline) &&
      (!query || product.name.toLocaleLowerCase().includes(query) || product.barcode.toLocaleLowerCase().includes(query))
    );
  }

  get subtotal(): number {
    return this.cart.reduce((sum, line) => sum + line.product.sellingPrice * line.quantity, 0);
  }

  get discountAmount(): number {
    return Number(this.discountControl.value) || 0;
  }

  get total(): number {
    return Math.max(0, this.subtotal - this.discountAmount);
  }

  get totalItems(): number {
    return this.cart.reduce((sum, line) => sum + line.quantity, 0);
  }

  scanBarcode(event: Event): void {
    event.preventDefault();
    if (this.submitting) return;
    const barcode = this.barcodeControl.value.trim().toUpperCase();
    this.barcodeControl.setValue('');
    if (!barcode) {
      this.focusScanner();
      return;
    }

    const product = this.products.find(item => item.barcode === barcode && item.isActive);
    if (!product) {
      this.scanMessage = `Barcode ${barcode} is not registered. Register it in Product Management first.`;
      this.scanIsError = true;
    } else if (this.addProduct(product)) {
      this.scanMessage = `${product.name} added to bill.`;
      this.scanIsError = false;
    }
    this.cdr.markForCheck();
    this.focusScanner();
  }

  addProduct(product: AmulProduct): boolean {
    if (this.submitting) return false;
    const line = this.cart.find(item => item.product._id === product._id);
    const requestedQuantity = (line?.quantity ?? 0) + 1;
    if (requestedQuantity > product.currentStock && this.offlineSync.isOnline) {
      this.snackBar.open(`Only ${product.currentStock} ${product.name} in stock`, 'Close', { duration: 3500 });
      this.focusScanner();
      return false;
    }
    if (requestedQuantity > product.currentStock) {
      this.snackBar.open(
        `Cached stock is ${product.currentStock}. Sale is allowed offline and may need manager review after sync.`,
        'Close',
        { duration: 5000 }
      );
    }
    if (line) line.quantity = requestedQuantity;
    else this.cart.push({ product, quantity: 1 });
    this.refreshAddOnSuggestions();
    this.cdr.markForCheck();
    this.focusScanner();
    return true;
  }

  changeQuantity(line: AmulCartLine, event: Event): void {
    if (this.submitting) return;
    const quantity = Number((event.target as HTMLInputElement).value);
    if (!Number.isInteger(quantity) || quantity < 1 ||
      (quantity > line.product.currentStock && this.offlineSync.isOnline)) {
      this.snackBar.open(`Enter a quantity from 1 to ${line.product.currentStock}`, 'Close', { duration: 3000 });
      this.cdr.markForCheck();
      this.focusScanner();
      return;
    }
    if (quantity > line.product.currentStock) {
      this.snackBar.open(
        `Cached stock is ${line.product.currentStock}. Sale is allowed offline and may need manager review after sync.`,
        'Close',
        { duration: 5000 }
      );
    }
    line.quantity = quantity;
    this.refreshAddOnSuggestions();
    this.cdr.markForCheck();
    this.focusScanner();
  }

  removeLine(productId: string): void {
    if (this.submitting) return;
    this.cart = this.cart.filter(line => line.product._id !== productId);
    this.refreshAddOnSuggestions();
    this.focusScanner();
  }

  clearCart(): void {
    if (this.submitting) return;
    if (this.cart.length && !window.confirm('Clear all items from the current bill?')) return;
    this.cart = [];
    this.refreshAddOnSuggestions();
    this.focusScanner();
  }

  printLastReceipt(): void {
    if (this.lastSale) this.printReceipt(this.lastSale);
  }

  selectPayment(method: AmulPaymentMethod): void {
    if (this.submitting) return;
    this.paymentMethod = method;
    this.focusScanner();
  }

  refocusScanner(): void {
    this.focusScanner();
  }

  checkout(): void {
    if (this.submitting || this.cart.length === 0) return;
    if (!Number.isFinite(this.discountAmount) || this.discountAmount < 0 || this.discountAmount > this.subtotal) {
      this.discountControl.setErrors({ discountExceedsSubtotal: true });
      this.snackBar.open('Discount cannot exceed the subtotal', 'Close', { duration: 3500 });
      return;
    }

    this.submitting = true;
    const payload = {
      items: this.cart.map(line => ({
        productId: line.product._id,
        quantity: line.quantity,
        name: line.product.name,
        barcode: line.product.barcode,
        unitPrice: line.product.sellingPrice,
        purchasePrice: line.product.purchasePrice
      })),
      discountAmount: this.discountAmount,
      paymentMethod: this.paymentMethod
    };
    this.amulService.createSale(payload).subscribe({
      next: sale => {
        this.submitting = false;
        this.lastSale = sale;
        this.cart = [];
        this.refreshAddOnSuggestions();
        this.discountControl.setValue(0);
        const queued = sale.syncState && sale.syncState !== 'synced';
        this.scanMessage = queued
          ? sale.syncState === 'needsReview'
            ? `Saved on this device — manager review needed (${sale.syncError || 'stock conflict'})`
            : `Saved offline — invoice ${sale.invoiceNumber} will sync when online`
          : `Sale complete — invoice ${sale.invoiceNumber}`;
        this.scanIsError = false;
        this.snackBar.open(
          queued
            ? sale.syncState === 'needsReview'
              ? 'Sale saved on this device. Manager review is needed before sync.'
              : 'Sale saved on this device and will sync when online.'
            : `Sale completed: ${sale.invoiceNumber}`,
          'Close',
          { duration: 5000 }
        );
        this.loadProducts();
        this.cdr.markForCheck();
        this.printReceipt(sale);
        this.focusScanner();
      },
      error: error => {
        this.submitting = false;
        this.snackBar.open(error.error?.message || 'Sale could not be completed. No payment was recorded.', 'Close', { duration: 5000 });
        this.loadProducts();
        this.cdr.markForCheck();
      }
    });
  }

  private loadProducts(): void {
    this.loading = true;
    this.amulService.getProducts().subscribe({
      next: products => {
        this.products = products;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        this.snackBar.open(error.error?.message || 'Could not load Amul products', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  addSuggestedProduct(id: string): void {
    const product = this.products.find(item => item._id === id);
    if (product) this.addProduct(product);
  }

  private refreshAddOnSuggestions(): void {
    if (!this.cart.length) {
      this.addOnSuggestions = [];
      return;
    }
    this.retailAi.getRecommendations(this.cart.map(line => line.product._id)).subscribe({
      next: result => {
        this.addOnSuggestions = result.suggestions;
        this.cdr.markForCheck();
      },
      error: () => {
        this.addOnSuggestions = [];
        this.cdr.markForCheck();
      }
    });
  }

  private focusScanner(): void {
    this.focusTimer = setTimeout(() => this.barcodeInput?.nativeElement.focus(), 0);
  }

  private printReceipt(sale: AmulSale): void {
    const printWindow = window.open('', '_blank', 'width=420,height=700');
    if (!printWindow) {
      this.snackBar.open('Sale saved. Allow pop-ups to print the receipt.', 'Close', { duration: 5000 });
      return;
    }
    const rows = sale.items.map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}<small>${this.escapeHtml(item.barcode)}</small></td>
        <td class="center">${item.quantity}</td>
        <td class="right">₹${item.unitPrice.toFixed(2)}</td>
        <td class="right">₹${item.lineTotal.toFixed(2)}</td>
      </tr>`).join('');
    printWindow.document.write(`
      <!doctype html>
      <html><head><title>${this.escapeHtml(sale.invoiceNumber)}</title>
      <style>
        @page { size: 80mm auto; margin: 4mm; }
        * { box-sizing: border-box; }
        body { width: 72mm; margin: 0 auto; color: #111; font: 11px/1.4 Arial, sans-serif; }
        header { text-align: center; padding-bottom: 8px; border-bottom: 1px dashed #333; }
        h1 { margin: 0 0 2px; font-size: 19px; color: #146c43; }
        p { margin: 2px 0; }
        table { width: 100%; margin-top: 8px; border-collapse: collapse; }
        th, td { padding: 5px 2px; text-align: left; vertical-align: top; }
        th { border-bottom: 1px solid #333; }
        small { display: block; color: #555; font-size: 9px; }
        .right { text-align: right; white-space: nowrap; }
        .center { text-align: center; }
        .totals { margin-top: 8px; padding-top: 7px; border-top: 1px dashed #333; }
        .grand { font-size: 16px; font-weight: 700; }
        footer { margin-top: 15px; text-align: center; }
      </style></head>
      <body>
        <header><h1>Happiness Garden</h1><p>Sale receipt</p>
        <p>${this.escapeHtml(sale.invoiceNumber)}</p>
        <p>${new Date(sale.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p></header>
        <table><thead><tr><th>Product</th><th>Qty</th><th class="right">Rate</th><th class="right">Amount</th></tr></thead>
        <tbody>${rows}</tbody></table>
        <section class="totals">
          <p>Subtotal <span class="right" style="float:right">₹${sale.subtotal.toFixed(2)}</span></p>
          <p>Discount <span class="right" style="float:right">- ₹${sale.discountAmount.toFixed(2)}</span></p>
          <p class="grand">TOTAL <span style="float:right">₹${sale.totalAmount.toFixed(2)}</span></p>
          <p>Payment: ${sale.paymentMethod.toUpperCase()} · ${sale.paymentStatus.toUpperCase()}</p>
          ${sale.syncState && sale.syncState !== 'synced' ? '<p>OFFLINE SALE · PAYMENT RECORDED, NOT VERIFIED</p>' : ''}
          ${sale.syncState === 'needsReview' ? `<p>MANAGER REVIEW: ${this.escapeHtml(sale.syncError || 'Stock conflict')}</p>` : ''}
        </section>
        <footer><p>Thank you for shopping with us!</p><p>Please visit again.</p></footer>
        <script>window.onload = () => { window.print(); window.close(); };</script>
      </body></html>`);
    printWindow.document.close();
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character] ?? character);
  }
}
