import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, map, of, tap } from 'rxjs';

import type {
  LocalizedText,
  SupportedLanguage,
  TranslationDictionary,
  TranslationValue,
} from '../models/i18n.model';

@Injectable({
  providedIn: 'root',
})
export class TranslationService {
  private static readonly storageKey = 'menu-smart-qr-language';

  private readonly document = inject(DOCUMENT);

  private readonly supportedLanguages: SupportedLanguage[] = ['it', 'en', 'fr', 'de'];

  private readonly defaultLanguage: SupportedLanguage = 'it';

  private hasStoredPreference = this.readStoredLanguage() !== null;

  private readonly languageSubject = new BehaviorSubject<SupportedLanguage>(
    this.readInitialLanguage(),
  );

  readonly currentLanguage = this.languageSubject.asObservable();

  private readonly language = signal(this.languageSubject.value);
  private readonly translations = signal<TranslationDictionary>({});
  private readonly availableLanguages = signal<SupportedLanguage[]>([
    ...this.supportedLanguages,
  ]);

  constructor(private readonly http: HttpClient) {
    this.updateDocumentLanguage(this.languageSubject.value);
    this.loadTranslations(this.languageSubject.value).subscribe();
  }

  setLanguage(language: SupportedLanguage): void {
    this.changeLanguage(language, true);
  }

  /**
   * Restricts the selectable languages to the ones enabled by the restaurant
   * and switches to its default language when the visitor has no saved choice
   * or the current language is not offered by this restaurant.
   */
  applyClientLanguages(
    enabledLanguages: readonly string[] | undefined,
    clientDefaultLanguage: string | undefined,
  ): void {
    const enabled = (enabledLanguages ?? []).filter(
      (language): language is SupportedLanguage => this.isSupportedLanguage(language),
    );
    const available = enabled.length > 0 ? enabled : [...this.supportedLanguages];
    this.availableLanguages.set(available);

    const preferredDefault =
      clientDefaultLanguage && this.isSupportedLanguage(clientDefaultLanguage) &&
      available.includes(clientDefaultLanguage)
        ? clientDefaultLanguage
        : available[0];
    const current = this.getCurrentLanguage();
    if (!available.includes(current) || (!this.hasStoredPreference && current !== preferredDefault)) {
      this.changeLanguage(preferredDefault, false);
    }
  }

  getCurrentLanguage(): SupportedLanguage {
    return this.language();
  }

  getSupportedLanguages(): SupportedLanguage[] {
    return [...this.supportedLanguages];
  }

  getAvailableLanguages(): SupportedLanguage[] {
    return this.availableLanguages();
  }

  loadTranslations(language: SupportedLanguage = this.getCurrentLanguage()): Observable<void> {
    const languageToLoad = this.isSupportedLanguage(language)
      ? language
      : this.defaultLanguage;

    return this.http
      .get<TranslationDictionary>(`assets/i18n/${languageToLoad}.json`)
      .pipe(
        tap((dictionary) => {
          if (languageToLoad === this.getCurrentLanguage()) {
            this.translations.set(dictionary ?? {});
          }
        }),
        map(() => undefined),
        catchError((error: unknown) => {
          console.error(`Failed to load translations for "${languageToLoad}":`, error);
          if (languageToLoad === this.getCurrentLanguage()) {
            this.translations.set({});
          }
          return of(undefined);
        }),
      );
  }

  translate(key: string): string {
    const value = this.resolveNestedValue(this.translations(), key);
    if (typeof value === 'string') {
      return value;
    }

    return key;
  }

  getLocalizedValue(value: LocalizedText | undefined): string {
    if (!value) {
      return '';
    }

    const current = this.getCurrentLanguage();
    if (value[current]) {
      return value[current] ?? '';
    }

    if (value.it) {
      return value.it;
    }

    if (value.en) {
      return value.en;
    }

    const firstAvailable = Object.values(value).find(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
    );
    return firstAvailable ?? '';
  }

  private readInitialLanguage(): SupportedLanguage {
    return this.readStoredLanguage() ?? this.defaultLanguage;
  }

  private readStoredLanguage(): SupportedLanguage | null {
    try {
      const storedLanguage =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem(TranslationService.storageKey)
          : null;
      return storedLanguage && this.isSupportedLanguage(storedLanguage)
        ? storedLanguage
        : null;
    } catch {
      return null;
    }
  }

  private changeLanguage(language: SupportedLanguage, persist: boolean): void {
    if (!this.isSupportedLanguage(language)) {
      return;
    }

    if (persist) {
      this.hasStoredPreference = true;
      this.saveLanguage(language);
    }
    if (language === this.getCurrentLanguage()) {
      return;
    }

    this.language.set(language);
    this.languageSubject.next(language);
    this.updateDocumentLanguage(language);
    this.loadTranslations(language).subscribe();
  }

  private updateDocumentLanguage(language: SupportedLanguage): void {
    this.document?.documentElement?.setAttribute('lang', language);
  }

  private saveLanguage(language: SupportedLanguage): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TranslationService.storageKey, language);
      }
    } catch {
      // Storage can be unavailable (private mode, blocked cookies): keep the in-memory choice.
    }
  }

  private isSupportedLanguage(language: string): language is SupportedLanguage {
    return this.supportedLanguages.includes(language as SupportedLanguage);
  }

  private resolveNestedValue(
    dictionary: TranslationDictionary,
    key: string,
  ): TranslationValue | undefined {
    const parts = key.split('.');
    let current: TranslationValue | undefined = dictionary;

    for (const part of parts) {
      if (!current || typeof current === 'string') {
        return undefined;
      }

      current = current[part];
    }

    return current;
  }
}
