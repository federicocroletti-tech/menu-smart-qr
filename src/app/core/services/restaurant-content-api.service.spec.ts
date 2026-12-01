import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RestaurantContentApiService,
  type RestaurantContent,
} from './restaurant-content-api.service';

describe('RestaurantContentApiService', () => {
  let service: RestaurantContentApiService;
  let httpTestingController: HttpTestingController;
  const originalApiBaseUrl = window.menuSmartQrRuntime?.apiBaseUrl;

  beforeEach(() => {
    window.menuSmartQrRuntime = { apiBaseUrl: 'https://api.example.test/' };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        RestaurantContentApiService,
      ],
    });
    service = TestBed.inject(RestaurantContentApiService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.menuSmartQrRuntime = { apiBaseUrl: originalApiBaseUrl };
    httpTestingController.verify();
  });

  it('reads and caches restaurant menu data from the configured API', () => {
    let response: unknown;
    service.getRestaurantContent('restaurant id').subscribe((content) => {
      response = content;
    });
    service.getRestaurantContent('restaurant id').subscribe();

    const request = httpTestingController.expectOne(
      'https://api.example.test/api/v1/restaurants/restaurant%20id/content',
    );
    expect(request.request.method).toBe('GET');
    request.flush({
      client: { id: 'restaurant id' },
      allergens: [],
      menuIndex: { currency: 'EUR', categories: [] },
      menuCategories: {},
    });

    expect(response).toEqual({
      client: { id: 'restaurant id' },
      allergens: [],
      menuIndex: { currency: 'EUR', categories: [] },
      menuCategories: {},
    });
  });

  it('uses bundled menu content as a marked demo with orders and reservations disabled when no API is configured', () => {
    window.menuSmartQrRuntime = { apiBaseUrl: '' };
    let response: RestaurantContent | undefined;

    service
      .getRestaurantContent('pizzeria-vesuvio')
      .subscribe((content) => (response = content));

    httpTestingController
      .expectOne('assets/clients/pizzeria-vesuvio/client.json')
      .flush({
        id: 'pizzeria-vesuvio',
        settings: {
          featureFlags: {
            enableOrders: true,
            enableReservations: true,
          },
        },
        reservations: { enabled: true },
      });
    httpTestingController
      .expectOne('assets/clients/pizzeria-vesuvio/allergens.json')
      .flush([]);
    httpTestingController
      .expectOne('assets/clients/pizzeria-vesuvio/menu/index.json')
      .flush({
        currency: 'EUR',
        categories: [
          {
            id: 'pizzas',
            name: { it: 'Pizze' },
            order: 1,
            enabled: true,
            file: 'pizzas.json',
          },
        ],
      });
    httpTestingController
      .expectOne('assets/clients/pizzeria-vesuvio/menu/pizzas.json')
      .flush({ id: 'pizzas', name: { it: 'Pizze' }, items: [] });

    expect(service.isBundledContentMode).toBe(true);
    expect(response?.menuCategories['pizzas.json']).toEqual({
      id: 'pizzas',
      name: { it: 'Pizze' },
      items: [],
    });
    expect(response?.client.settings.featureFlags['enableOrders']).toBe(false);
    expect(response?.client.settings.featureFlags['enableReservations']).toBe(
      false,
    );
    expect(response?.client.reservations?.enabled).toBe(false);
  });

  it('retries transient API failures while the server is waking up', async () => {
    vi.useFakeTimers();
    let requestFailed = false;
    let response: RestaurantContent | undefined;
    const url =
      'https://api.example.test/api/v1/restaurants/pizzeria-vesuvio/content';

    service.getRestaurantContent('pizzeria-vesuvio').subscribe({
      next: (content) => (response = content),
      error: () => (requestFailed = true),
    });

    httpTestingController
      .expectOne(url)
      .flush('API unavailable', {
        status: 503,
        statusText: 'Service Unavailable',
      });

    await vi.advanceTimersByTimeAsync(1_000);
    httpTestingController.expectOne(url).flush({
      client: { id: 'pizzeria-vesuvio' },
      allergens: [],
      menuIndex: { currency: 'EUR', categories: [] },
      menuCategories: {},
    });

    expect(response?.client.id).toBe('pizzeria-vesuvio');
    expect(requestFailed).toBe(false);
  });

  it('does not use bundled content when a permanent API error occurs', () => {
    let requestFailed = false;
    service.getRestaurantContent('pizzeria-vesuvio').subscribe({
      error: () => (requestFailed = true),
    });

    httpTestingController
      .expectOne(
        'https://api.example.test/api/v1/restaurants/pizzeria-vesuvio/content',
      )
      .flush('Restaurant not found', {
        status: 404,
        statusText: 'Not Found',
      });

    expect(requestFailed).toBe(true);
    httpTestingController.expectNone((request) =>
      request.url.startsWith('assets/clients/'),
    );
  });

  it('allows a failed content request to be retried instead of caching the error', () => {
    const url =
      'https://api.example.test/api/v1/restaurants/pizzeria-vesuvio/content';
    let response: RestaurantContent | undefined;

    service.getRestaurantContent('pizzeria-vesuvio').subscribe({
      error: () => undefined,
    });
    httpTestingController.expectOne(url).flush('Restaurant not found', {
      status: 404,
      statusText: 'Not Found',
    });

    service
      .getRestaurantContent('pizzeria-vesuvio')
      .subscribe((content) => (response = content));
    httpTestingController.expectOne(url).flush({
      client: { id: 'pizzeria-vesuvio' },
      allergens: [],
      menuIndex: { currency: 'EUR', categories: [] },
      menuCategories: {},
    });

    expect(response?.client.id).toBe('pizzeria-vesuvio');
  });
});
