import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { IonSelect } from "@ionic/angular/ion-select";
import { IonSelectOption } from "@ionic/angular/ion-select-option";

import type { SupportedLanguage } from "../../../../core/models/i18n.model";
import { TranslationService } from "../../../../core/services/translation.service";

// Language names are shown in their own language, as recommended for language pickers.
const LANGUAGE_NAMES: Record<SupportedLanguage, string> = {
  it: "Italiano",
  en: "English",
  fr: "Français",
  de: "Deutsch",
};

@Component({
  selector: "app-language-selector",
  standalone: true,
  imports: [CommonModule, FormsModule, IonSelect, IonSelectOption],
  templateUrl: "./language-selector.component.html",
  styleUrl: "./language-selector.component.scss",
})
export class LanguageSelectorComponent {
  readonly languageNames = LANGUAGE_NAMES;
  readonly popoverOptions = { cssClass: "language-popover" };

  constructor(public readonly translationService: TranslationService) {}

  get languages(): SupportedLanguage[] {
    return this.translationService.getAvailableLanguages();
  }

  get selectedLanguage(): SupportedLanguage {
    return this.translationService.getCurrentLanguage();
  }

  set selectedLanguage(language: SupportedLanguage) {
    this.translationService.setLanguage(language);
  }
}
