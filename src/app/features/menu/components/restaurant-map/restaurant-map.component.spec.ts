import { TestBed } from '@angular/core/testing';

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
  beforeEach(async () => {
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

  it('does not request the map until the user opens it and exposes directions', () => {
    const fixture = TestBed.createComponent(RestaurantMapComponent);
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

    const toggle: HTMLButtonElement =
      fixture.nativeElement.querySelector('.map-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();

    const frame: HTMLIFrameElement = fixture.nativeElement.querySelector('iframe');
    expect(frame).not.toBeNull();
    expect(frame.getAttribute('loading')).toBe('lazy');
    expect(frame.title).toBe('mapTitle');
    expect(new URL(frame.src).searchParams.get('q')).toBe('Via Toledo 120, Napoli');
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
      'mapLoading',
    );
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('announces an embed error and keeps the Google Maps directions available', () => {
    const fixture = TestBed.createComponent(RestaurantMapComponent);
    fixture.componentRef.setInput('client', createClient());
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.map-toggle').click();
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
