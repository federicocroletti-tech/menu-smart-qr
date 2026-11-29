import { TestBed, type ComponentFixture } from '@angular/core/testing';

import type { Client } from '../../../../core/models/client.model';
import { TranslationService } from '../../../../core/services/translation.service';
import { RestaurantMapComponent } from './restaurant-map.component';

function createClient(): Client {
  return {
    id: 'demo',
    name: 'Demo',
    type: 'restaurant',
    description: { it: 'Descrizione' },
    theme: {},
    contacts: {
      location: {
        address: { it: 'Via Toledo 120, Napoli' },
        mapsUrl: 'https://maps.google.com/?q=Via+Toledo+120+Napoli',
      },
    },
    openingHours: [],
    seo: { title: { it: 'Demo' }, description: { it: 'Demo SEO' } },
    settings: {
      defaultLanguage: 'it',
      enabledLanguages: ['it', 'en', 'fr', 'de'],
      featureFlags: { enableMap: true },
    },
    notes: {},
  };
}

describe('RestaurantMapComponent', () => {
  let intersectionCallback: IntersectionObserverCallback | null;
  let observedWindow: (Window & typeof globalThis) | null;
  let previousIntersectionObserver: PropertyDescriptor | undefined;

  beforeEach(async () => {
    intersectionCallback = null;
    observedWindow = null;
    previousIntersectionObserver = undefined;

    await TestBed.configureTestingModule({
      imports: [RestaurantMapComponent],
      providers: [
        {
          provide: TranslationService,
          useValue: {
            translate: (key: string) => key,
            getLocalizedValue: (value?: { it?: string }) => value?.it ?? '',
          },
        },
      ],
    }).compileComponents();
  });

  function installIntersectionObserverMock(
    fixture: ComponentFixture<RestaurantMapComponent>,
  ): void {
    const view = fixture.nativeElement.ownerDocument.defaultView as
      | (Window & typeof globalThis)
      | null;
    if (!view) {
      throw new Error('Expected the component fixture to have a window.');
    }

    observedWindow = view;
    previousIntersectionObserver = Object.getOwnPropertyDescriptor(
      view,
      'IntersectionObserver',
    );
    Object.defineProperty(view, 'IntersectionObserver', {
      configurable: true,
      value: class {
        constructor(callback: IntersectionObserverCallback) {
          intersectionCallback = callback;
        }

        observe(): void {}
        disconnect(): void {}
      },
    });
  }

  afterEach(() => {
    if (previousIntersectionObserver && observedWindow) {
      Object.defineProperty(
        observedWindow,
        'IntersectionObserver',
        previousIntersectionObserver,
      );
    } else if (observedWindow) {
      Reflect.deleteProperty(observedWindow, 'IntersectionObserver');
    }
  });

  it('only embeds the map after the viewport approaches and exposes directions', () => {
    const fixture = TestBed.createComponent(RestaurantMapComponent);
    installIntersectionObserverMock(fixture);
    fixture.componentRef.setInput('client', createClient());
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('iframe')).toBeNull();
    const directionsLink: HTMLAnchorElement =
      fixture.nativeElement.querySelector('.directions-link');
    const directionsUrl = new URL(directionsLink.href);
    expect(directionsUrl.origin).toBe('https://www.google.com');
    expect(directionsUrl.pathname).toBe('/maps/dir/');
    expect(directionsUrl.searchParams.get('destination')).toBe('Via Toledo 120, Napoli');
    expect(directionsLink.getAttribute('target')).toBe('_blank');
    expect(directionsLink.getAttribute('rel')).toContain('noopener');

    const section = fixture.nativeElement.querySelector('.restaurant-map');
    expect(intersectionCallback).not.toBeNull();
    intersectionCallback?.(
      [{ isIntersecting: true, target: section } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    expect(fixture.componentInstance.mapRequested).toBe(true);
    expect(fixture.componentInstance.mapError).toBe(false);
    expect(fixture.componentInstance.mapEmbedUrl).not.toBeNull();
    fixture.detectChanges();

    const frame: HTMLIFrameElement = fixture.nativeElement.querySelector('iframe');
    expect(frame).not.toBeNull();
    expect(frame.getAttribute('loading')).toBe('lazy');
    expect(frame.title).toBe('mapTitle');
    expect(new URL(frame.src).searchParams.get('q')).toBe('Via Toledo 120, Napoli');
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
      'mapLoading',
    );
  });

  it('announces an embed error and keeps the Google Maps directions available', () => {
    const fixture = TestBed.createComponent(RestaurantMapComponent);
    installIntersectionObserverMock(fixture);
    fixture.componentRef.setInput('client', createClient());
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('.restaurant-map');
    expect(intersectionCallback).not.toBeNull();
    intersectionCallback?.(
      [{ isIntersecting: true, target: section } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    expect(fixture.componentInstance.mapRequested).toBe(true);
    expect(fixture.componentInstance.mapEmbedUrl).not.toBeNull();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('iframe').dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('iframe')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
      'mapError',
    );
    expect(fixture.nativeElement.querySelector('.directions-link')).not.toBeNull();
  });

  it('hides the map when the flag, location, or valid maps URL is missing', () => {
    const fixture = TestBed.createComponent(RestaurantMapComponent);
    installIntersectionObserverMock(fixture);
    const baseClient = createClient();
    fixture.componentRef.setInput('client', baseClient);
    fixture.detectChanges();

    fixture.componentRef.setInput('client', {
      ...baseClient,
      settings: {
        ...baseClient.settings,
        featureFlags: {},
      },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.restaurant-map')).toBeNull();

    fixture.componentRef.setInput('client', {
      ...baseClient,
      contacts: {},
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.restaurant-map')).toBeNull();

    fixture.componentRef.setInput('client', {
      ...baseClient,
      contacts: { location: { address: { it: 'Via Toledo 120, Napoli' } } },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.restaurant-map')).toBeNull();

    fixture.componentRef.setInput('client', {
      ...baseClient,
      contacts: {
        location: {
          address: { it: 'Via Toledo 120, Napoli' },
          mapsUrl: 'javascript:alert(1)',
        },
      },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.restaurant-map')).toBeNull();
  });
});
