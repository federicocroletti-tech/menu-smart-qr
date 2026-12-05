import { CommonModule, DOCUMENT } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
} from "@angular/core";
import {
  Subject,
  Subscription,
  combineLatest,
  distinctUntilChanged,
  filter,
  switchMap,
  take,
  takeUntil,
  tap,
  timeout,
} from "rxjs";

import type { Allergen } from "../../../../core/models/allergen.model";
import type { Client } from "../../../../core/models/client.model";
import type { MenuCategory } from "../../../../core/models/menu.model";
import { AllergenService } from "../../../../core/services/allergen.service";
import { AppConfigService } from "../../../../core/services/app-config.service";
import { ClientService } from "../../../../core/services/client.service";
import { MenuService } from "../../../../core/services/menu.service";
import { RestaurantContentApiService } from "../../../../core/services/restaurant-content-api.service";
import { SeoService } from "../../../../core/services/seo.service";
import { ThemeService } from "../../../../core/services/theme.service";
import { TranslationService } from "../../../../core/services/translation.service";
import { LocalizedTextPipe } from "../../../../shared/pipes/localized-text.pipe";
import {
  filterMenuItems,
  normalizeSearchText,
  type MenuFilter,
} from "../../../../shared/utils/menu-filter.util";
import { CategoryNavComponent } from "../../components/category-nav/category-nav.component";
import { ContactBarComponent } from "../../components/contact-bar/contact-bar.component";
import { EmptyStateComponent } from "../../components/empty-state/empty-state.component";
import { ErrorStateComponent } from "../../components/error-state/error-state.component";
import { FooterInfoComponent } from "../../components/footer-info/footer-info.component";
import { LanguageSelectorComponent } from "../../components/language-selector/language-selector.component";
import { LoadingStateComponent } from "../../components/loading-state/loading-state.component";
import { MenuSectionComponent } from "../../components/menu-section/menu-section.component";
import { RecommendedSectionComponent } from "../../components/recommended-section/recommended-section.component";
import { RestaurantHeaderComponent } from "../../components/restaurant-header/restaurant-header.component";
import { SearchFilterComponent } from "../../components/search-filter/search-filter.component";
import { OrderCartComponent } from "../../components/order-cart/order-cart.component";
import { ReservationPanelComponent } from "../../components/reservation-panel/reservation-panel.component";
import { PromotionBannerComponent } from "../../components/promotion-banner/promotion-banner.component";
import { RestaurantMapComponent } from "../../components/restaurant-map/restaurant-map.component";
import { OrderCartService } from "../../../../core/services/order-cart.service";

@Component({
  selector: "app-menu-page",
  standalone: true,
  imports: [
    CommonModule,
    LocalizedTextPipe,
    RestaurantHeaderComponent,
    LanguageSelectorComponent,
    RecommendedSectionComponent,
    SearchFilterComponent,
    OrderCartComponent,
    ReservationPanelComponent,
    PromotionBannerComponent,
    RestaurantMapComponent,
    CategoryNavComponent,
    MenuSectionComponent,
    ContactBarComponent,
    FooterInfoComponent,
    LoadingStateComponent,
    ErrorStateComponent,
    EmptyStateComponent,
  ],
  templateUrl: "./menu-page.component.html",
  styleUrl: "./menu-page.component.scss",
})
export class MenuPageComponent implements OnInit, OnDestroy {
  private readonly destroy$ = new Subject<void>();
  private loadSubscription?: Subscription;
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);

  client: Client | null = null;
  categories: MenuCategory[] = [];
  allergens: Allergen[] = [];

  loading = true;
  hasError = false;
  filter: MenuFilter = {};
  activeCategoryId: string | null = null;
  isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  constructor(
    private readonly appConfigService: AppConfigService,
    private readonly clientService: ClientService,
    private readonly menuService: MenuService,
    private readonly allergenService: AllergenService,
    private readonly translationService: TranslationService,
    private readonly themeService: ThemeService,
    private readonly seoService: SeoService,
    private readonly restaurantContentApiService: RestaurantContentApiService,
    public readonly orderCartService: OrderCartService,
  ) {}

  ngOnInit(): void {
    this.loadPageData();

    this.translationService.currentLanguage
      .pipe(takeUntil(this.destroy$))
      .subscribe((language) => {
        if (this.client) {
          this.seoService.applySeo(this.client, language);
          this.cdr.markForCheck();
        }
      });
  }

  ngOnDestroy(): void {
    this.loadSubscription?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  @HostListener('window:online')
  onOnline(): void {
    this.isOffline = false;
    this.cdr.markForCheck();
  }

  @HostListener('window:offline')
  onOffline(): void {
    this.isOffline = true;
    this.cdr.markForCheck();
  }

  get featureFlags(): Record<string, boolean | undefined> {
    return this.client?.settings.featureFlags ?? {};
  }

  get showLanguageSelector(): boolean {
    return Boolean(this.featureFlags["enableLanguageSelector"]) &&
      this.translationService.getAvailableLanguages().length > 1;
  }

  get showReservationPanel(): boolean {
    return Boolean(
      (this.featureFlags["enableReservations"] && this.client?.reservations?.enabled) ||
      this.isAvailabilityPreviewMode,
    );
  }

  get isEmpty(): boolean {
    return !this.loading && !this.hasError && this.categories.length === 0;
  }

  get visibleCategories(): MenuCategory[] {
    const showUnavailable = this.featureFlags['showUnavailableItems'] ?? true;
    return this.categories.filter((category) =>
      this.matchesCategorySearch(category) ||
      filterMenuItems(category.items, this.filter).some(
          (item) => showUnavailable || item.available,
        ),
    );
  }

  filterForCategory(category: MenuCategory): MenuFilter {
    return this.matchesCategorySearch(category)
      ? { ...this.filter, query: '' }
      : this.filter;
  }

  get hasMobileContactBar(): boolean {
    return Boolean(this.client && this.featureFlags["showContactBar"]);
  }

  get isBundledContentMode(): boolean {
    return this.restaurantContentApiService.isBundledContentMode;
  }

  get isAvailabilityPreviewMode(): boolean {
    const location = this.document.defaultView?.location;
    return Boolean(
      location &&
      ["localhost", "127.0.0.1", "::1", "[::1]"].includes(location.hostname) &&
      new URLSearchParams(location.search).get("reservationPreview") === "1",
    );
  }

  get isOrderSimulationMode(): boolean {
    const reservations = this.client?.reservations;
    return Boolean(
      this.client?.id === "pizzeria-vesuvio" &&
      this.featureFlags["enableReservations"] === false &&
      reservations?.enabled === false &&
      reservations.bookingTermsVersion?.startsWith("demo-") &&
      reservations.privacyNoticeVersion?.startsWith("demo-"),
    );
  }

  get demoModeNotice(): string {
    return this.translationService.translate("demoModeNotice");
  }

  get allergenMap(): Record<string, Allergen> {
    return this.allergens.reduce<Record<string, Allergen>>(
      (accumulator, allergen) => {
        accumulator[allergen.id] = allergen;
        return accumulator;
      },
      {},
    );
  }

  onFilterChange(filter: MenuFilter): void {
    this.filter = filter;
    if (
      this.activeCategoryId &&
      !this.visibleCategories.some((category) => category.id === this.activeCategoryId)
    ) {
      this.activeCategoryId = this.visibleCategories[0]?.id ?? null;
    }
  }

  onCategorySelect(categoryId: string): void {
    this.activeCategoryId = categoryId;
    this.scrollToCategory(categoryId);
  }

  onRetry(): void {
    this.loadPageData();
  }

  @HostListener("window:scroll")
  onWindowScroll(): void {
    if (this.visibleCategories.length === 0) {
      return;
    }

    const viewportOffset = 140;
    let activeCategory: string | null = null;

    for (const category of this.visibleCategories) {
      const section = this.document.getElementById(
        this.toSectionId(category.id),
      );
      if (!section) {
        continue;
      }

      const rect = section.getBoundingClientRect();
      if (rect.top <= viewportOffset) {
        activeCategory = category.id;
      }
    }

    this.activeCategoryId = activeCategory ?? this.visibleCategories[0].id;
  }

  toSectionId(categoryId: string): string {
    return `menu-category-${categoryId}`;
  }

  private loadPageData(): void {
    this.loadSubscription?.unsubscribe();
    this.loadSubscription = this.appConfigService
      .getActiveClient()
      .pipe(
        distinctUntilChanged(),
        tap(() => {
          this.loading = true;
          this.hasError = false;
        }),
        switchMap((restaurantId) =>
          combineLatest({
            client: this.clientService.getClient(),
            categories: this.menuService.getMenuCategories(),
            allergens: this.allergenService.getAllergens(),
          }).pipe(
            filter(
              ({ client }) =>
                client === null || client.id === restaurantId,
            ),
            take(1),
            timeout(135_000),
          ),
        ),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: ({ client, categories, allergens }) => {
          this.loading = false;
          if (!client) {
            this.hasError = true;
            this.cdr.markForCheck();
            return;
          }

          this.client = client;
          this.categories = categories;
          this.allergens = allergens;
          this.activeCategoryId = categories[0]?.id ?? null;

          this.translationService.applyClientLanguages(
            client.settings?.enabledLanguages,
            client.settings?.defaultLanguage,
          );
          this.themeService.applyTheme(client.theme);
          this.seoService.applySeo(
            client,
            this.translationService.getCurrentLanguage(),
          );
          this.cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this.hasError = true;
          this.cdr.markForCheck();
        },
      });
  }

  private scrollToCategory(categoryId: string): void {
    const section = this.document.getElementById(this.toSectionId(categoryId));
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  private matchesCategorySearch(category: MenuCategory): boolean {
    const query = normalizeSearchText(this.filter.query ?? '');
    const categoryTexts = category.description
      ? [category.name, category.description]
      : [category.name];
    return Boolean(query) &&
      categoryTexts.some((value) =>
        Object.values(value).some(
            (text) =>
              typeof text === 'string' &&
              normalizeSearchText(text).includes(query),
          ),
        );
  }
}
