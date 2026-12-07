import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AmulRetailAiService, RetailLocale, StoreAssistantResponse, StoreProduct } from '../../core/services/amul-retail-ai';

interface StoreCartLine {
  product: Pick<StoreProduct, 'id' | 'name' | 'category' | 'sellingPrice' | 'currentStock' | 'variant' | 'packSize'>;
  quantity: number;
}

interface SpeechRecognitionResultLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
  onresult: ((event: SpeechRecognitionResultLike) => void) | null;
  onerror: (() => void) | null;
  start(): void;
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionResultLike & { lang: string };
  webkitSpeechRecognition?: new () => SpeechRecognitionResultLike & { lang: string };
}

@Component({
  selector: 'app-amul-storefront',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './amul-storefront.html',
  styleUrl: './amul-retail.scss'
})
export class AmulStorefront implements OnInit {
  locale: RetailLocale = 'en';
  query = '';
  maxPrice: number | null = null;
  products: StoreProduct[] = [];
  cart: StoreCartLine[] = [];
  assistant: StoreAssistantResponse | null = null;
  assistantText = '';
  customerName = '';
  customerPhone = '';
  fulfilment: 'pickup' | 'delivery' = 'pickup';
  deliveryAddress = '';
  marketingOptIn = false;
  loading = false;
  ordering = false;
  error = '';
  orderMessage = '';
  private pendingClientOrderId = '';
  private pendingOrderFingerprint = '';

  constructor(private readonly retailAi: AmulRetailAiService, private readonly cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.search();
  }

  get cartTotal(): number {
    return this.cart.reduce((total, line) => total + line.product.sellingPrice * line.quantity, 0);
  }

  get itemCount(): number {
    return this.cart.reduce((total, line) => total + line.quantity, 0);
  }

  text(english: string, hindi: string, gujarati: string): string {
    return this.locale === 'hi' ? hindi : this.locale === 'gu' ? gujarati : english;
  }

  setLocale(locale: RetailLocale): void {
    this.locale = locale;
    this.assistant = null;
  }

  search(): void {
    this.loading = true;
    this.error = '';
    this.retailAi.searchStore(this.query, this.maxPrice ?? undefined).subscribe({
      next: products => {
        this.products = products;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.error = error.error?.message || this.text(
          'Could not load live products.',
          'उपलब्ध उत्पाद लोड नहीं हो सके।',
          'લાઈવ ઉત્પાદનો લોડ થઈ શક્યા નથી.'
        );
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  askAssistant(): void {
    const message = this.assistantText.trim() || this.query.trim();
    if (!message) return;
    this.loading = true;
    this.retailAi.askAssistant(message, this.locale).subscribe({
      next: response => {
        this.assistant = response;
        const orderIntent = /\b(add|order|i need|i want|send)\b|મોકલો|જોઈએ|આપો|चाहिए|मुझे|दे दो/i.test(message);
        const requestedItems = response.cartItems.length
          ? response.cartItems
          : orderIntent && response.products.length === 1
            ? [{ productId: response.products[0].id, quantity: 1 }]
            : [];
        const addedCount = requestedItems.filter(item => this.addAssistantOrderItem(item)).length;
        if (addedCount) {
          response.reply = `${response.reply} ${this.text(
            `Added ${addedCount} item(s) to your cart.`,
            `कार्ट में ${addedCount} आइटम जोड़े।`,
            `કાર્ટમાં ${addedCount} વસ્તુઓ ઉમેરી.`
          )}`;
        }
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.error = error.error?.message || this.text(
          'The ordering assistant is temporarily unavailable.',
          'ऑर्डरिंग सहायक अभी उपलब्ध नहीं है।',
          'ઓર્ડરિંગ સહાયક અત્યારે ઉપલબ્ધ નથી.'
        );
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  startVoiceSearch(): void {
    const browserWindow = window as SpeechRecognitionWindow;
    const Recognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!Recognition) {
      this.error = this.text(
        'Voice search is not supported in this browser.',
        'इस ब्राउज़र में आवाज़ से खोज उपलब्ध नहीं है।',
        'આ બ્રાઉઝરમાં વૉઇસ શોધ ઉપલબ્ધ નથી.'
      );
      return;
    }
    const recognition = new Recognition();
    recognition.lang = this.locale === 'gu' ? 'gu-IN' : this.locale === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) {
        this.assistantText = transcript;
        this.askAssistant();
      }
    };
    recognition.onerror = () => {
      this.error = this.text('Could not recognize speech. Try typing your order.', 'आवाज़ समझ नहीं आई। ऑर्डर लिखकर देखें।', 'અવાજ સમજાયો નથી. ઓર્ડર લખીને જુઓ.');
      this.cdr.markForCheck();
    };
    recognition.start();
  }

  addProduct(product: StoreProduct): void {
    const line = this.cart.find(item => item.product.id === product.id);
    if (line) {
      if (line.quantity >= product.currentStock) return;
      line.quantity += 1;
    } else {
      this.cart.push({ product, quantity: 1 });
    }
    this.orderMessage = '';
  }

  addAssistantProduct(product: StoreAssistantResponse['products'][number]): void {
    this.addAssistantOrderItem({ productId: product.id, quantity: 1 });
  }

  private addAssistantOrderItem(item: { productId: string; quantity: number }): boolean {
    const suggested = this.assistant?.products.find(product => product.id === item.productId);
    if (!suggested) return false;
    const match = this.products.find(product => product.id === suggested.id) || {
      id: suggested.id,
      name: suggested.name,
      category: suggested.category,
      sellingPrice: suggested.price,
      currentStock: suggested.inStock,
      variant: suggested.variant,
      packSize: '',
      coldStorage: 'ambient' as const
    };
    const line = this.cart.find(cartLine => cartLine.product.id === match.id);
    const updatedQuantity = (line?.quantity || 0) + item.quantity;
    if (item.quantity < 1 || updatedQuantity > match.currentStock) {
      this.error = this.text(
        `Only ${match.currentStock} ${match.name} are in stock.`,
        `${match.name} के केवल ${match.currentStock} उपलब्ध हैं।`,
        `${match.name}ના ફક્ત ${match.currentStock} ઉપલબ્ધ છે.`
      );
      return false;
    }
    if (line) line.quantity = updatedQuantity;
    else this.cart.push({ product: match, quantity: item.quantity });
    this.orderMessage = '';
    return true;
  }

  changeQuantity(line: StoreCartLine, quantity: number): void {
    if (quantity < 1) {
      this.cart = this.cart.filter(item => item !== line);
      return;
    }
    line.quantity = Math.min(quantity, line.product.currentStock);
  }

  placeOrder(): void {
    if (this.ordering || !this.cart.length) return;
    this.ordering = true;
    this.error = '';
    const orderDetails = {
      customer: {
        name: this.customerName.trim(),
        phone: this.customerPhone.trim(),
        locale: this.locale,
        marketingOptIn: this.marketingOptIn
      },
      items: this.cart.map(line => ({ productId: line.product.id, quantity: line.quantity })),
      fulfilment: this.fulfilment,
      ...(this.fulfilment === 'delivery' ? { deliveryAddress: this.deliveryAddress.trim() } : {}),
      paymentMethod: 'cash' as const
    };
    const fingerprint = JSON.stringify(orderDetails);
    if (fingerprint !== this.pendingOrderFingerprint) {
      this.pendingOrderFingerprint = fingerprint;
      this.pendingClientOrderId = crypto.randomUUID();
    }
    this.retailAi.placeOrder({
      ...orderDetails,
      clientOrderId: this.pendingClientOrderId
    }).subscribe({
      next: result => {
        this.orderMessage = this.text(
          `Order #${String(result.orderId).slice(-6)} placed. We’ll confirm it shortly.`,
          `ऑर्डर #${String(result.orderId).slice(-6)} दर्ज हुआ। हम जल्द पुष्टि करेंगे।`,
          `ઓર્ડર #${String(result.orderId).slice(-6)} નોંધાયો. અમે ટૂંક સમયમાં પુષ્ટિ કરીશું.`
        );
        this.cart = [];
        this.pendingClientOrderId = '';
        this.pendingOrderFingerprint = '';
        this.ordering = false;
        this.search();
        this.cdr.markForCheck();
      },
      error: error => {
        this.error = error.error?.message || this.text(
          'Order failed. Please review stock and try again.',
          'ऑर्डर नहीं हुआ। स्टॉक जाँचकर फिर कोशिश करें।',
          'ઓર્ડર નિષ્ફળ. સ્ટોક તપાસી ફરી પ્રયાસ કરો.'
        );
        this.ordering = false;
        this.search();
        this.cdr.markForCheck();
      }
    });
  }
}
