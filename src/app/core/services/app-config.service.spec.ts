import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppConfigService } from './app-config.service';

describe('AppConfigService', () => {
  let service: AppConfigService;
  let httpTestingController: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'r/:restaurantSlug', children: [] },
          { path: '**', children: [] },
        ]),
        AppConfigService,
      ],
    });

    service = TestBed.inject(AppConfigService);
    httpTestingController = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTestingController.verify();
  });

  it('uses the configured default restaurant outside a tenant route', () => {
    let activeClient = '';
    service.getActiveClient().subscribe((client) => {
      activeClient = client;
    });

    httpTestingController
      .expectOne('assets/app-config.json')
      .flush({ activeClient: 'pizzeria-vesuvio' });

    expect(activeClient).toBe('pizzeria-vesuvio');
  });

  it('uses the route slug as the restaurant id and updates it on navigation', async () => {
    let activeClient = '';
    service.getActiveClient().subscribe((client) => {
      activeClient = client;
    });

    httpTestingController
      .expectOne('assets/app-config.json')
      .flush({ activeClient: 'pizzeria-vesuvio' });

    await router.navigateByUrl('/r/bar-milano');
    expect(activeClient).toBe('bar-milano');

    await router.navigateByUrl('/r/the-corner-pub');
    expect(activeClient).toBe('the-corner-pub');

    await router.navigateByUrl('/admin');
    expect(activeClient).toBe('pizzeria-vesuvio');
  });
});
