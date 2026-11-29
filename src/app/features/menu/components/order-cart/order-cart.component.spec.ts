import { TestBed } from '@angular/core/testing';

import type { Client } from '../../../../core/models/client.model';
import type { MenuItem } from '../../../../core/models/menu.model';
import { OrderCartService } from '../../../../core/services/order-cart.service';
import { TranslationService } from '../../../../core/services/translation.service';
import { OrderCartComponent } from './order-cart.component';

const client: Client = {
  id: 'demo',
  name: 'Demo',
  type: 'restaurant',
  description: { it: 'Demo' },
  theme: {},
  contacts: { whatsapp: '+390000000000' },
  openingHours: [],
  seo: { title: { it: 'Demo' }, description: { it: 'Demo' } },
  settings: {
    defaultLanguage: 'it',
    enabledLanguages: ['it'],
    featureFlags: {},
  },
  notes: { it: '' },
};

const item: MenuItem = {
  id: 'pizza',
  name: { it: 'Pizza' },
  description: { it: 'Demo pizza' },
  price: 5,
  currency: 'EUR',
  allergens: [],
  available: true,
  recommended: false,
  vegetarian: false,
  vegan: false,
  spicy: false,
  glutenFree: false,
  order: 0,
};

describe('OrderCartComponent', () => {
  beforeEach(async () => {
    localStorage.removeItem('menu-smart-qr:order-cart:demo');
    await TestBed.configureTestingModule({
      imports: [OrderCartComponent],
      providers: [
        OrderCartService,
        {
          provide: TranslationService,
          useValue: {
            getCurrentLanguage: () => 'it',
            getLocalizedValue: (value: { it?: string }) => value.it ?? '',
            translate: (key: string) =>
              ({ orderWhatsappIntro: 'Ordine', total: 'Totale', unitPrice: 'cad.' }[key] ?? key),
          },
        },
      ],
    }).compileComponents();
  });

  it('shows an empty state and no WhatsApp checkout after the last item is removed', () => {
    const fixture = TestBed.createComponent(OrderCartComponent);
    const cart = TestBed.inject(OrderCartService);
    fixture.componentInstance.client = client;
    expect(fixture.componentInstance.whatsappUrl).toBeNull();
    fixture.componentInstance.isOpen = true;
    fixture.detectChanges();
    cart.add(item);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.checkout')).not.toBeNull();

    cart.remove(item.id);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.checkout')).toBeNull();
    expect(fixture.nativeElement.querySelector('.cart-empty')?.textContent)
      .toContain('emptyCart');
    expect(fixture.nativeElement.textContent).not.toContain('whatsappUnavailable');
  });

  it('includes localized item names, quantities, unit prices, and a total in the WhatsApp order', () => {
    const fixture = TestBed.createComponent(OrderCartComponent);
    const cart = TestBed.inject(OrderCartService);
    fixture.componentInstance.client = client;
    fixture.detectChanges();
    cart.add(item);
    cart.add(item);

    const whatsappUrl = new URL(fixture.componentInstance.whatsappUrl!);
    const message = whatsappUrl.searchParams.get('text')!;

    expect(whatsappUrl.hostname).toBe('wa.me');
    expect(whatsappUrl.pathname).toBe('/390000000000');
    expect(message).toContain('2x Pizza');
    expect(message).toContain('5,00');
    expect(message).toContain('cad.');
    expect(message).toContain('Totale: 10,00');
  });

  it('shows an explicit unavailable state when WhatsApp is not configured', () => {
    const fixture = TestBed.createComponent(OrderCartComponent);
    const cart = TestBed.inject(OrderCartService);
    fixture.componentInstance.client = { ...client, contacts: {} };
    fixture.componentInstance.isOpen = true;
    fixture.detectChanges();
    cart.add(item);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.checkout')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent)
      .toContain('whatsappUnavailable');
  });

  it('shows the computed order total and clears the cart from its action button', () => {
    const fixture = TestBed.createComponent(OrderCartComponent);
    const cart = TestBed.inject(OrderCartService);
    fixture.componentInstance.client = client;
    fixture.componentInstance.isOpen = true;
    fixture.detectChanges();
    cart.add(item);
    cart.add(item);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('10,00');
    fixture.nativeElement.querySelector('.clear-cart').click();
    fixture.detectChanges();

    expect(cart.getEntries()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.cart-empty')?.textContent)
      .toContain('emptyCart');
  });

  it('traps keyboard focus and restores it to the cart trigger on Escape', async () => {
    const fixture = TestBed.createComponent(OrderCartComponent);
    const cart = TestBed.inject(OrderCartService);
    fixture.componentInstance.client = client;
    fixture.detectChanges();
    cart.add(item);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('.cart-trigger') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href]',
    );
    expect(dialog.contains(document.activeElement)).toBe(true);

    focusable[focusable.length - 1]?.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(focusable[0]);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
