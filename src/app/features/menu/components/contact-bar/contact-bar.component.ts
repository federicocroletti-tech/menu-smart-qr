import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

import type { Client } from '../../../../core/models/client.model';
import { TranslationService } from '../../../../core/services/translation.service';
import { createWhatsAppUrl } from '../../../../core/utils/whatsapp.util';

@Component({
  selector: 'app-contact-bar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './contact-bar.component.html',
  styleUrl: './contact-bar.component.scss',
})
export class ContactBarComponent {
  @Input({ required: true }) client!: Client;

  constructor(public readonly translationService: TranslationService) {}

  get whatsappUrl(): string | null {
    return createWhatsAppUrl(
      this.client.contacts,
      this.translationService.translate('infoRequestWhatsappMessage'),
    );
  }

  get phoneUrl(): string | null {
    return this.client.contacts.phone
      ? `tel:${this.client.contacts.phone.replace(/\s+/g, '')}`
      : null;
  }

  get mapUrl(): string | null {
    if (this.client.settings.featureFlags.enableMap !== true) {
      return null;
    }

    const value = this.client.contacts.location?.mapsUrl;
    if (!value) {
      return null;
    }

    try {
      const url = new URL(value);
      const isGoogleMaps =
        url.protocol === 'https:' &&
        url.port === '' &&
        !url.username &&
        !url.password &&
        (url.hostname === 'maps.google.com' ||
          url.hostname === 'google.com' ||
          url.hostname === 'www.google.com') &&
        (url.hostname === 'maps.google.com' || url.pathname.startsWith('/maps'));

      return isGoogleMaps ? url.toString() : null;
    } catch {
      return null;
    }
  }
}
