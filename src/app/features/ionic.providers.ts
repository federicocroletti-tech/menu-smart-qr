import { DOCUMENT } from "@angular/common";
import {
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
  type EnvironmentProviders,
} from "@angular/core";
import { provideIonicAngular } from "@ionic/angular";
import { initialize, type IonicConfig } from "@ionic/core/components";

/**
 * provideIonicAngular() initializes Ionic through APP_INITIALIZER, which Angular
 * only runs for root providers. Ionic is lazy-loaded with the feature routes, so
 * its global configuration (mode and platform classes) is initialized when the
 * route injector is created. Without it, Ionic components render without their
 * mode stylesheets and overlays such as the select popover are unstyled.
 */
export function provideLazyIonicAngular(
  config: IonicConfig = {},
): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideIonicAngular(config),
    provideEnvironmentInitializer(() => {
      inject(DOCUMENT).documentElement.classList.add("ion-ce");
      initialize(config);
    }),
  ]);
}
