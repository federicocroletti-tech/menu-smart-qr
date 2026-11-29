import { TestBed } from '@angular/core/testing';

import type { Client } from '../../../../core/models/client.model';
import { TranslationService } from '../../../../core/services/translation.service';
import { ContactBarComponent } from './contact-bar.component';

function createClient(): Client {
  return {
    id: 'demo',
    name: 'Demo',
    type: 'restaurant',
    description: { it: 'Descrizione' },
    theme: {},
    contacts: {
      mapsUrl: 'https://maps.google.com/?q=Legacy',
      location: {
        mapsUrl: 'https://maps.google.com/?q=Demo',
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

describe('ContactBarComponent map link', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContactBarComponent],
      providers: [
        {
          provide: TranslationService,
          useValue: {
            translate: (key: string) => key,
          },
        },
      ],
    }).compileComponents();
  });

  it('only shows a valid location map link when the map feature is enabled', () => {
    const fixture = TestBed.createComponent(ContactBarComponent);
    const client = createClient();
    fixture.componentRef.setInput('client', client);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('a[aria-label="map"]')?.href).toContain(
      'https://maps.google.com/?q=Demo',
    );

    fixture.componentRef.setInput('client', {
      ...client,
      settings: { ...client.settings, featureFlags: {} },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a[aria-label="map"]')).toBeNull();

    fixture.componentRef.setInput('client', {
      ...client,
      contacts: { mapsUrl: client.contacts.mapsUrl },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a[aria-label="map"]')).toBeNull();
  });

  it('uses the configured WhatsApp number and reports when it is unavailable', () => {
    const fixture = TestBed.createComponent(ContactBarComponent);
    const client = createClient();
    fixture.componentRef.setInput('client', {
      ...client,
      contacts: { whatsapp: '+39 333 1234567', phone: '+39 02 1234567' },
    });
    fixture.detectChanges();

    const whatsappLink = fixture.nativeElement.querySelector(
      'a[aria-label="whatsapp"]',
    ) as HTMLAnchorElement;
    expect(new URL(whatsappLink.href).pathname).toBe('/393331234567');

    fixture.componentRef.setInput('client', {
      ...client,
      contacts: { phone: '+39 02 1234567' },
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('a[aria-label="whatsapp"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent)
      .toContain('whatsappUnavailable');
  });
});
