import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild,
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
export class RestaurantMapComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) client!: Client;
  @ViewChild('mapViewport') private mapViewport?: ElementRef<HTMLElement>;

  mapRequested = false;
  mapLoading = false;
  mapError = false;

  private observer: IntersectionObserver | null = null;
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

  ngAfterViewInit(): void {
    if (!this.isAvailable || !this.mapViewport) {
      return;
    }

    const observerConstructor =
      this.mapViewport.nativeElement.ownerDocument.defaultView?.IntersectionObserver;
    if (!observerConstructor) {
      this.requestMap();
      return;
    }

    this.observer = new observerConstructor(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.requestMap();
          this.observer?.disconnect();
          this.observer = null;
        }
      },
      { rootMargin: '200px 0px' },
    );
    this.observer.observe(this.mapViewport.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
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

  private requestMap(): void {
    this.mapRequested = true;
    this.mapLoading = true;
    this.cdr.markForCheck();
  }
}
