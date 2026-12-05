import type { Routes } from "@angular/router";

import { provideLazyIonicAngular } from "./ionic.providers";

export const featureRoutes: Routes = [
  {
    path: "",
    providers: [provideLazyIonicAngular()],
    children: [
      {
        path: "demo-test",
        loadComponent: () =>
          import("./demo-test/demo-test.component").then(
            (module) => module.DemoTestComponent,
          ),
      },
      {
        path: "admin",
        loadComponent: () =>
          import("./admin/admin-portal.component").then(
            (module) => module.AdminPortalComponent,
          ),
      },
      {
        path: "r/:restaurantSlug",
        loadComponent: () =>
          import("./menu/pages/menu-page/menu-page.component").then(
            (module) => module.MenuPageComponent,
          ),
      },
      {
        path: "",
        loadComponent: () =>
          import("./menu/pages/menu-page/menu-page.component").then(
            (module) => module.MenuPageComponent,
          ),
      },
      { path: "**", redirectTo: "" },
    ],
  },
];
