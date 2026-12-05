import { BehaviorSubject, of } from 'rxjs';
import { TestBed } from '@angular/core/testing';

import type { Allergen } from '../../../../core/models/allergen.model';
import type { Client } from '../../../../core/models/client.model';
import type { MenuCategory } from '../../../../core/models/menu.model';
import { AllergenService } from '../../../../core/services/allergen.service';
import { AppConfigService } from '../../../../core/services/app-config.service';
import { ClientService } from '../../../../core/services/client.service';
import { MenuService } from '../../../../core/services/menu.service';
import { SeoService } from '../../../../core/services/seo.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { TranslationService } from '../../../../core/services/translation.service';
import { MenuPageComponent } from './menu-page.component';

function createClient(id = 'demo', name = 'Demo'): Client {
  return {
    id,
    name,
    type: 'restaurant',
    description: { it: 'Descrizione' },
    theme: {},
    contacts: {},
    openingHours: [],
    seo: { title: { it: name }, description: { it: `${name} SEO` } },
    settings: {
      defaultLanguage: 'it',
      enabledLanguages: ['it', 'en', 'fr', 'de'],
      featureFlags: {},
    },
    notes: { it: 'Note' },
  };
}

describe('MenuPageComponent', () => {
  it('should stop loading when data is loaded', async () => {
    const client = createClient();
    const categories: MenuCategory[] = [];
    const allergens: Allergen[] = [];
    const language$ = new BehaviorSubject<'it' | 'en' | 'fr' | 'de'>('it');

    await TestBed.configureTestingModule({
      imports: [MenuPageComponent],
      providers: [
        { provide: AppConfigService, useValue: { getActiveClient: () => of('demo') } },
        { provide: ClientService, useValue: { getClient: () => of(client) } },
        { provide: MenuService, useValue: { getMenuCategories: () => of(categories) } },
        { provide: AllergenService, useValue: { getAllergens: () => of(allergens) } },
        {
          provide: TranslationService,
          useValue: {
            currentLanguage: language$.asObservable(),
            getCurrentLanguage: () => 'it',
            translate: (value: string) => value,
            getLocalizedValue: (value?: Record<string, string>) => value?.['it'] ?? '',
            getSupportedLanguages: () => ['it', 'en', 'fr', 'de'],
            applyClientLanguages: () => undefined,
            setLanguage: () => {},
          },
        },
        { provide: ThemeService, useValue: { applyTheme: () => {} } },
        { provide: SeoService, useValue: { applySeo: () => {} } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MenuPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBe(false);
    expect(fixture.componentInstance.hasError).toBe(false);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState({}, '', '/?reservationPreview=1');
    expect(fixture.componentInstance.isAvailabilityPreviewMode).toBe(true);
    const demoClient = createClient('pizzeria-vesuvio');
    demoClient.settings.featureFlags['enableReservations'] = false;
    demoClient.reservations = {
      enabled: false,
      bookingTermsVersion: 'demo-terms-v1',
      privacyNoticeVersion: 'demo-privacy-v1',
    };
    fixture.componentInstance.client = demoClient;
    expect(fixture.componentInstance.isOrderSimulationMode).toBe(true);
    fixture.componentInstance.client = { ...demoClient, id: 'bar-milano' };
    expect(fixture.componentInstance.isOrderSimulationMode).toBe(false);
    fixture.componentInstance.client = {
      ...demoClient,
      reservations: { ...demoClient.reservations, bookingTermsVersion: 'approved-terms-v1' },
    };
    expect(fixture.componentInstance.isOrderSimulationMode).toBe(false);
    fixture.componentInstance.client = {
      ...demoClient,
      reservations: { ...demoClient.reservations, enabled: true },
    };
    expect(fixture.componentInstance.isOrderSimulationMode).toBe(false);
    fixture.componentInstance.client = {
      ...demoClient,
      settings: { ...demoClient.settings, featureFlags: { enableReservations: true } },
    };
    expect(fixture.componentInstance.isOrderSimulationMode).toBe(false);
    window.history.replaceState({}, '', currentUrl || '/');
  });

  it('should switch to error state if client cannot be loaded', async () => {
    const language$ = new BehaviorSubject<'it' | 'en' | 'fr' | 'de'>('it');

    await TestBed.configureTestingModule({
      imports: [MenuPageComponent],
      providers: [
        { provide: AppConfigService, useValue: { getActiveClient: () => of('demo') } },
        { provide: ClientService, useValue: { getClient: () => of(null) } },
        { provide: MenuService, useValue: { getMenuCategories: () => of([]) } },
        { provide: AllergenService, useValue: { getAllergens: () => of([]) } },
        {
          provide: TranslationService,
          useValue: {
            currentLanguage: language$.asObservable(),
            getCurrentLanguage: () => 'it',
            translate: (value: string) => value,
            getLocalizedValue: (value?: Record<string, string>) => value?.['it'] ?? '',
            getSupportedLanguages: () => ['it', 'en', 'fr', 'de'],
            applyClientLanguages: () => undefined,
            setLanguage: () => {},
          },
        },
        { provide: ThemeService, useValue: { applyTheme: () => {} } },
        { provide: SeoService, useValue: { applySeo: () => {} } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MenuPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBe(false);
    expect(fixture.componentInstance.hasError).toBe(true);
  });

  it('switches menu content when the selected tenant changes', async () => {
    const activeRestaurant$ = new BehaviorSubject('bar-milano');
    const client$ = new BehaviorSubject<Client | null>(
      createClient('bar-milano', 'Bar Milano'),
    );
    const categories$ = new BehaviorSubject<MenuCategory[]>([]);
    const allergens$ = new BehaviorSubject<Allergen[]>([]);
    const language$ = new BehaviorSubject<'it' | 'en' | 'fr' | 'de'>('it');

    await TestBed.configureTestingModule({
      imports: [MenuPageComponent],
      providers: [
        {
          provide: AppConfigService,
          useValue: { getActiveClient: () => activeRestaurant$.asObservable() },
        },
        { provide: ClientService, useValue: { getClient: () => client$.asObservable() } },
        { provide: MenuService, useValue: { getMenuCategories: () => categories$.asObservable() } },
        { provide: AllergenService, useValue: { getAllergens: () => allergens$.asObservable() } },
        {
          provide: TranslationService,
          useValue: {
            currentLanguage: language$.asObservable(),
            getCurrentLanguage: () => 'it',
            translate: (value: string) => value,
            getLocalizedValue: (value?: Record<string, string>) => value?.['it'] ?? '',
            getSupportedLanguages: () => ['it', 'en', 'fr', 'de'],
            applyClientLanguages: () => undefined,
            setLanguage: () => {},
          },
        },
        { provide: ThemeService, useValue: { applyTheme: () => {} } },
        { provide: SeoService, useValue: { applySeo: () => {} } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MenuPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.client?.id).toBe('bar-milano');

    activeRestaurant$.next('the-corner-pub');
    client$.next(createClient('the-corner-pub', 'The Corner Pub'));

    expect(fixture.componentInstance.client?.id).toBe('the-corner-pub');
    expect(fixture.componentInstance.loading).toBe(false);
  });

  it('keeps categories visible when the search matches their localized name', async () => {
    const language$ = new BehaviorSubject<'it' | 'en' | 'fr' | 'de'>('it');
    await TestBed.configureTestingModule({
      imports: [MenuPageComponent],
      providers: [
        { provide: AppConfigService, useValue: { getActiveClient: () => of('demo') } },
        { provide: ClientService, useValue: { getClient: () => of(createClient()) } },
        { provide: MenuService, useValue: { getMenuCategories: () => of([]) } },
        { provide: AllergenService, useValue: { getAllergens: () => of([]) } },
        {
          provide: TranslationService,
          useValue: {
            currentLanguage: language$.asObservable(),
            getCurrentLanguage: () => 'it',
            translate: (value: string) => value,
            getLocalizedValue: (value?: Record<string, string>) => value?.['it'] ?? '',
            getSupportedLanguages: () => ['it', 'en', 'fr', 'de'],
            applyClientLanguages: () => undefined,
            setLanguage: () => {},
          },
        },
        { provide: ThemeService, useValue: { applyTheme: () => {} } },
        { provide: SeoService, useValue: { applySeo: () => {} } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MenuPageComponent);
    const component = fixture.componentInstance;
    component.client = createClient();
    component.categories = [{
      id: 'desserts',
      name: { it: 'Dolci artigianali' },
      order: 1,
      enabled: true,
      items: [{
        id: 'cake',
        name: { it: 'Torta' },
        description: { it: 'Torta del giorno' },
        price: 5,
        currency: 'EUR',
        allergens: [],
        available: true,
        recommended: false,
        vegetarian: false,
        vegan: false,
        spicy: false,
        glutenFree: false,
        order: 1,
      }],
    }];
    component.filter = { query: 'dolci' };

    expect(component.visibleCategories.map(({ id }) => id)).toEqual(['desserts']);
    expect(component.filterForCategory(component.categories[0]).query).toBe('');
  });
});
