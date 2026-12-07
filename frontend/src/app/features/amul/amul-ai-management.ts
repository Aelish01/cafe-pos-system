import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  AmulAiOverview,
  AmulRetailAiService,
  CustomerOrder,
  CustomerOrderStatus,
  RetailLocale
} from '../../core/services/amul-retail-ai';

@Component({
  selector: 'app-amul-ai-management',
  standalone: true,
  imports: [CommonModule, FormsModule, MatSnackBarModule],
  templateUrl: './amul-ai-management.html',
  styleUrl: './amul-retail.scss'
})
export class AmulAiManagement implements OnInit {
  overview: AmulAiOverview | null = null;
  orders: CustomerOrder[] = [];
  bundles: Array<{ id: string; name: string; category: string; price: number; currentStock: number }> = [];
  locale: RetailLocale = 'en';
  promotionProduct = '';
  promotionDeal = '';
  promotionText = '';
  orderStatusFilter: CustomerOrderStatus | '' = '';
  loading = true;
  loadingOrders = true;
  generating = false;
  page = 1;
  readonly pageSize = 10;

  constructor(
    private readonly retailAi: AmulRetailAiService,
    private readonly snackBar: MatSnackBar,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadOverview();
    this.loadOrders();
  }

  loadOverview(): void {
    this.loading = true;
    this.retailAi.getOverview().subscribe({
      next: overview => {
        this.overview = overview;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.snackBar.open(error.error?.message || 'Could not load live AI retail insights', 'Close', { duration: 5000 });
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  loadOrders(): void {
    this.loadingOrders = true;
    this.retailAi.getOrders({
      page: this.page,
      limit: this.pageSize,
      ...(this.orderStatusFilter ? { status: this.orderStatusFilter } : {})
    }).subscribe({
      next: result => {
        this.orders = result.items;
        this.loadingOrders = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loadingOrders = false;
        this.snackBar.open(error.error?.message || 'Could not load online orders', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  updateOrder(order: CustomerOrder, status: CustomerOrderStatus): void {
    this.retailAi.updateOrder(order._id, status).subscribe({
      next: () => {
        this.snackBar.open(`Order updated: ${status}`, 'Close', { duration: 2500 });
        this.loadOrders();
        if (status === 'completed' || status === 'cancelled') this.loadOverview();
      },
      error: error => this.snackBar.open(error.error?.message || 'Order status update failed', 'Close', { duration: 4500 })
    });
  }

  onOrderFilterChanged(): void {
    this.page = 1;
    this.loadOrders();
  }

  generateBundles(occasion: string): void {
    this.retailAi.getRecommendations([], occasion).subscribe({
      next: result => {
        this.bundles = result.suggestions;
        this.cdr.markForCheck();
      },
      error: error => this.snackBar.open(error.error?.message || 'Could not build a bundle', 'Close', { duration: 4000 })
    });
  }

  generatePromotion(product?: string, deal?: string): void {
    const selectedProduct = product || this.promotionProduct;
    const selectedDeal = deal || this.promotionDeal;
    if (!selectedProduct.trim() || !selectedDeal.trim()) {
      this.snackBar.open('Enter a product and a truthful offer or stock message first.', 'Close', { duration: 3500 });
      return;
    }
    this.generating = true;
    this.retailAi.generatePromotion(selectedProduct, selectedDeal, this.locale).subscribe({
      next: response => {
        this.promotionText = response.message;
        this.generating = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.generating = false;
        this.snackBar.open(error.error?.message || 'Could not generate promotion copy', 'Close', { duration: 4500 });
        this.cdr.markForCheck();
      }
    });
  }

  whatsappLink(text: string, phone?: string): string {
    const recipient = phone ? phone.replace(/\D/g, '') : '';
    return `https://wa.me/${recipient}?text=${encodeURIComponent(text)}`;
  }

  expiryDeal(alert: AmulAiOverview['expiryAlerts'][number]): void {
    const deal = `Flash deal: ${alert.suggestedDiscountPercent}% off until ${new Date(alert.expiryDate).toLocaleDateString()}`;
    this.promotionProduct = alert.product;
    this.promotionDeal = deal;
    this.generatePromotion(alert.product, deal);
  }

  reminderText(customer: AmulAiOverview['repeatCustomers'][number]): string {
    return this.locale === 'gu'
      ? `નમસ્તે ${customer.name}, તમારા મનપસંદ અમૂલ ઉત્પાદનો ફરીથી ઉપલબ્ધ છે. ઓર્ડર કરવા મેસેજ કરો!`
      : this.locale === 'hi'
        ? `नमस्ते ${customer.name}, आपके पसंदीदा अमूल उत्पाद फिर से उपलब्ध हैं। ऑर्डर के लिए संदेश करें!`
        : `Hi ${customer.name}, your Amul favourites are ready to reorder. Message us and we’ll prepare your order!`;
  }

  orderNextStatus(order: CustomerOrder): CustomerOrderStatus | null {
    if (order.status === 'placed') return 'accepted';
    if (order.status === 'accepted') return 'ready';
    if (order.status === 'ready') return 'completed';
    return null;
  }
}
