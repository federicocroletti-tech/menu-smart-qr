import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { RuntimeConfigService } from './runtime-config.service';
import {
  AdminApiService,
  type RestaurantMembership,
} from './admin-api.service';

describe('AdminApiService', () => {
  let service: AdminApiService;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        AdminApiService,
        {
          provide: RuntimeConfigService,
          useValue: { apiV1BaseUrl: 'https://api.example.test/api/v1' },
        },
      ],
    });
    service = TestBed.inject(AdminApiService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  it('loads restaurant memberships with the authenticated access token', () => {
    const result: { restaurants: RestaurantMembership[] } = {
      restaurants: [],
    };
    let response: typeof result | undefined;

    service.getRestaurants('access-token').subscribe((value) => {
      response = value;
    });

    const request = httpTestingController.expectOne(
      'https://api.example.test/api/v1/me/restaurants',
    );
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer access-token',
    );
    request.flush(result);

    expect(response).toEqual(result);
    httpTestingController.verify();
  });

  it('requests reservations for the selected restaurant and date', () => {
    let response: unknown;

    service
      .getReservations('restaurant one', '2026-11-27', 'access-token')
      .subscribe((value) => {
        response = value;
      });

    const request = httpTestingController.expectOne(
      (candidate) =>
        candidate.url ===
        'https://api.example.test/api/v1/admin/restaurants/restaurant%20one/reservations',
    );
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('date')).toBe('2026-11-27');
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer access-token',
    );
    request.flush({
      restaurantId: 'restaurant one',
      date: '2026-11-27',
      reservations: [],
      hasMore: false,
    });

    expect(response).toEqual({
      restaurantId: 'restaurant one',
      date: '2026-11-27',
      reservations: [],
      hasMore: false,
    });
    httpTestingController.verify();
  });

  it('sends status and page filters to the tenant-scoped reservation endpoint', () => {
    service
      .getReservations(
        'restaurant-one',
        '2026-11-29',
        'staff-token',
        'confirmed',
        25,
      )
      .subscribe();

    const request = httpTestingController.expectOne(
      (candidate) =>
        candidate.url ===
        'https://api.example.test/api/v1/admin/restaurants/restaurant-one/reservations',
    );
    expect(request.request.params.get('date')).toBe('2026-11-29');
    expect(request.request.params.get('status')).toBe('confirmed');
    expect(request.request.params.get('limit')).toBe('25');
    expect(request.request.params.get('offset')).toBe('25');
    expect(request.request.headers.get('Authorization')).toBe('Bearer staff-token');
    request.flush({
      restaurantId: 'restaurant-one',
      date: '2026-11-29',
      reservations: [],
      hasMore: false,
    });
    httpTestingController.verify();
  });

  it('loads and saves the floor plan with the tenant and bearer token', () => {
    const plan = { version: 'a'.repeat(64), areas: [] };
    service.getFloorPlan('restaurant one', 'token').subscribe((response) => expect(response).toEqual(plan));
    const get = httpTestingController.expectOne('https://api.example.test/api/v1/admin/restaurants/restaurant%20one/floor-plan');
    expect(get.request.method).toBe('GET');
    expect(get.request.headers.get('Authorization')).toBe('Bearer token');
    get.flush(plan);
    service.saveFloorPlan('restaurant one', plan, 'token').subscribe();
    const put = httpTestingController.expectOne('https://api.example.test/api/v1/admin/restaurants/restaurant%20one/floor-plan');
    expect(put.request.method).toBe('PUT');
    expect(put.request.headers.get('Authorization')).toBe('Bearer token');
    expect(put.request.body).toEqual(plan);
    put.flush(plan);
    httpTestingController.verify();
  });
});
