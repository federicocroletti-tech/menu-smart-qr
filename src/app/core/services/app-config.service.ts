import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import {
  Observable,
  catchError,
  combineLatest,
  distinctUntilChanged,
  filter,
  map,
  of,
  shareReplay,
  startWith,
} from 'rxjs';

interface AppConfig {
  activeClient: string;
}

function getRestaurantSlug(router: Router): string | null {
  const primarySegments =
    router.parseUrl(router.url).root.children['primary']?.segments ?? [];

  return primarySegments.length === 2 && primarySegments[0].path === 'r'
    ? primarySegments[1].path
    : null;
}

@Injectable({
  providedIn: 'root',
})
export class AppConfigService {
  private readonly appConfigUrl = 'assets/app-config.json';
  private readonly appConfig$: Observable<AppConfig>;
  private readonly activeClient$: Observable<string>;

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
  ) {
    this.appConfig$ = this.http.get<AppConfig>(this.appConfigUrl).pipe(
      map((config) => ({
        activeClient: config?.activeClient?.trim() || 'pizzeria-vesuvio',
      })),
      catchError((error: unknown) => {
        console.error('Failed to load app config:', error);
        return of({ activeClient: 'pizzeria-vesuvio' });
      }),
      shareReplay(1),
    );

    const restaurantSlug$ = this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(null),
      map(() => getRestaurantSlug(this.router)),
      distinctUntilChanged(),
    );

    this.activeClient$ = combineLatest([
      this.appConfig$,
      restaurantSlug$,
    ]).pipe(
      map(([config, restaurantSlug]) => restaurantSlug ?? config.activeClient),
      distinctUntilChanged(),
      shareReplay(1),
    );
  }

  getActiveClient(): Observable<string> {
    return this.activeClient$;
  }
}
