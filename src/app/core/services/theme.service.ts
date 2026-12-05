import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

import type { ClientTheme } from '../models/client.model';
import {
  ensureContrast,
  isDarkColor,
  parseHexColor,
  readableTextColor,
  toHexColor,
  toRgbTriplet,
} from '../utils/color.util';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly document = inject(DOCUMENT);

  applyTheme(theme: ClientTheme): void {
    const root = this.document.documentElement;

    const primary = theme.primary ?? theme.primaryColor ?? '#C62828';
    const secondary = theme.secondary ?? theme.secondaryColor ?? theme.accentColor ?? '#F9A825';
    const background = theme.background ?? theme.backgroundColor ?? '#FFF8F2';
    const surface = theme.surface ?? '#FFFFFF';
    const text = theme.text ?? theme.textColor ?? '#212121';
    const muted = theme.muted ?? '#6B7280';
    const border = theme.border ?? '#E5E7EB';

    root.style.setProperty('--color-primary', primary);
    root.style.setProperty('--color-secondary', secondary);
    root.style.setProperty('--color-background', background);
    root.style.setProperty('--color-surface', surface);
    root.style.setProperty('--color-text', text);
    root.style.setProperty('--color-muted', muted);
    root.style.setProperty('--color-border', border);
    this.applyDerivedColors(root, { primary, background, surface, text, muted });

    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', primary);
  }

  private applyDerivedColors(
    root: HTMLElement,
    colors: {
      primary: string;
      background: string;
      surface: string;
      text: string;
      muted: string;
    },
  ): void {
    const primary = parseHexColor(colors.primary);
    const background = parseHexColor(colors.background);
    const surface = parseHexColor(colors.surface);
    const text = parseHexColor(colors.text);
    const muted = parseHexColor(colors.muted);

    if (primary && surface) {
      const onPrimary = readableTextColor(primary);
      root.style.setProperty(
        '--color-accent-text',
        toHexColor(ensureContrast(primary, surface)),
      );
      root.style.setProperty('--color-on-primary', toHexColor(onPrimary));
      root.style.setProperty('--ion-color-primary-rgb', toRgbTriplet(primary));
      root.style.setProperty('--ion-color-primary-contrast-rgb', toRgbTriplet(onPrimary));
    } else {
      root.style.removeProperty('--color-accent-text');
      root.style.removeProperty('--color-on-primary');
      root.style.removeProperty('--ion-color-primary-rgb');
      root.style.removeProperty('--ion-color-primary-contrast-rgb');
    }

    if (muted && surface) {
      root.style.setProperty(
        '--color-muted',
        toHexColor(ensureContrast(muted, surface)),
      );
    }

    if (surface) {
      root.style.setProperty('--ion-background-color-rgb', toRgbTriplet(surface));
    } else {
      root.style.removeProperty('--ion-background-color-rgb');
    }

    if (text) {
      root.style.setProperty('--ion-text-color-rgb', toRgbTriplet(text));
    } else {
      root.style.removeProperty('--ion-text-color-rgb');
    }

    root.style.colorScheme = background && isDarkColor(background) ? 'dark' : 'light';
  }
}
