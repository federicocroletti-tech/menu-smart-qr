import { Component } from '@angular/core';

import type { Client } from '../../core/models/client.model';
import { TranslationService } from '../../core/services/translation.service';
import { LanguageSelectorComponent } from '../menu/components/language-selector/language-selector.component';
import { ReservationPanelComponent } from '../menu/components/reservation-panel/reservation-panel.component';

@Component({
  selector: 'app-demo-test',
  standalone: true,
  imports: [LanguageSelectorComponent, ReservationPanelComponent],
  template: `
    <main>
      <header>
        <h1>{{ translationService.translate('demoTestTitle') }}</h1>
        <app-language-selector />
      </header>
      <p>{{ translationService.translate('demoTestDescription') }}</p>
      <p>{{ translationService.translate('demoTestScenario') }}</p>
      <app-reservation-panel
        [client]="client"
        [availabilityPreviewOnly]="true"
        [demoAvailability]="true"
        [enableWhatsappFallback]="false"
      />
      <p><a href="/r/pizzeria-vesuvio">{{ translationService.translate('demoTestMenuLink') }}</a></p>
    </main>
  `,
  styles: [`
    main { max-width: 46rem; margin: 3rem auto; padding: 1.5rem; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; }
    h1 { margin: 0; }
    p { line-height: 1.6; }
  `],
})
export class DemoTestComponent {
  readonly client: Client = {
    id: 'demo-test',
    name: 'Demo test',
    type: 'restaurant',
    timeZone: 'Europe/Rome',
    description: {},
    theme: {},
    contacts: {},
    openingHours: [],
    seo: { title: {}, description: {} },
    settings: { defaultLanguage: 'it', enabledLanguages: ['it', 'en', 'fr', 'de'], featureFlags: {} },
    notes: {},
    reservations: { minimumPartySize: 1, maximumPartySize: 12 },
  };

  constructor(readonly translationService: TranslationService) {}
}
