import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  Input,
  inject,
} from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';

import type { Client, ClientLocation } from '../../../../core/models/client.model';
import { TranslationService } from '../../../../core/services/translation.service';

@Component({
  selector: 'app-restaurant-map',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './restaurant-map.component.html',
  styleUrl: './restaurant-map.component.scss',
})
export class RestaurantMapComponent {
  @Input({ required: true }) client!: Client;

  mapExpanded = false;
  mapLoading = false;
  mapError = false;

  private cachedMapSource: string | null = null;
  private cachedSafeMapUrl: SafeResourceUrl | null = null;
  private readonly cdr = inject(ChangeDetectorRef);

  constructor(
    public readonly translationService: TranslationService,
    private readonly sanitizer: DomSanitizer,
  ) {}

  get isAvailable(): boolean {
    return (
      this.client?.settings.featureFlags.enableMap === true &&
      Boolean(this.location && this.googleMapsUrl)
    );
  }

  get directionsUrl(): string | null {
    if (!this.isAvailable) {
      return null;
    }

    const destination = this.destination;
    if (!destination) {
      return this.googleMapsUrl?.toString() ?? null;
    }

    const url = new URL('https://www.google.com/maps/dir/');
    url.searchParams.set('api', '1');
    url.searchParams.set('destination', destination);
    if (this.location?.placeId) {
      url.searchParams.set('destination_place_id', this.location.placeId);
    }
    return url.toString();
  }

  get mapEmbedUrl(): SafeResourceUrl | null {
    const source = this.mapEmbedSource;
    if (source !== this.cachedMapSource) {
      this.cachedMapSource = source;
      this.cachedSafeMapUrl = source
        ? this.sanitizer.bypassSecurityTrustResourceUrl(source)
        : null;
    }
    return this.cachedSafeMapUrl;
  }

  toggleMap(): void {
    this.mapExpanded = !this.mapExpanded;
    this.mapLoading = this.mapExpanded;
    this.mapError = false;
    this.cdr.markForCheck();
  }

  onMapLoad(): void {
    this.mapLoading = false;
    this.mapError = false;
    this.cdr.markForCheck();
  }

  onMapError(): void {
    this.mapLoading = false;
    this.mapError = true;
    this.cdr.markForCheck();
  }

  private get location(): ClientLocation | undefined {
    return this.client?.contacts.location;
  }

  private get googleMapsUrl(): URL | null {
    const value = this.location?.mapsUrl;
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

      return isGoogleMaps ? url : null;
    } catch {
      return null;
    }
  }

  private get destination(): string | null {
    const { lat, lng, placeId } = this.location ?? {};
    if (
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      return `${lat},${lng}`;
    }

    if (placeId) {
      return `place_id:${placeId}`;
    }

    const address = this.translationService
      .getLocalizedValue(this.location?.address ?? this.client.contacts.address)
      .trim();
    return address || null;
  }

  private get mapEmbedSource(): string | null {
    if (!this.isAvailable) {
      return null;
    }

    const destination = this.destination;
    if (destination) {
      const url = new URL('https://www.google.com/maps');
      url.searchParams.set('output', 'embed');
      url.searchParams.set('q', destination);
      return url.toString();
    }

    const url = this.googleMapsUrl;
    if (!url) {
      return null;
    }
    url.searchParams.set('output', 'embed');
    return url.toString();
  }
}
