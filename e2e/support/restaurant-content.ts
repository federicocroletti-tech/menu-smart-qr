import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";

interface MenuIndex {
  categories?: Array<{ file?: string }>;
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

export async function mockRestaurantContent(restaurantId = "pizzeria-vesuvio") {
  const directory = join(
    process.cwd(),
    "src",
    "assets",
    "clients",
    restaurantId,
  );
  const client = await readJson<Record<string, unknown>>(
    join(directory, "client.json"),
  );
  const allergens = await readJson<unknown[]>(
    join(directory, "allergens.json"),
  );
  const menuIndex = await readJson<MenuIndex>(
    join(directory, "menu", "index.json"),
  );
  const files = Array.from(
    new Set(
      (menuIndex.categories ?? [])
        .map((category) => category.file)
        .filter((file): file is string => Boolean(file)),
    ),
  );
  const menuCategories = Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        file,
        await readJson(join(directory, "menu", file)),
      ]),
    ),
  );
  const settings = client["settings"] as Record<string, unknown>;
  const reservations = client["reservations"] as
    Record<string, unknown> | undefined;

  return {
    client: {
      ...client,
      settings: {
        ...settings,
        featureFlags: {
          ...(settings["featureFlags"] as Record<string, boolean>),
          enableReservations: true,
        },
      },
      reservations: {
        ...reservations,
        enabled: true,
        bookingTermsVersion: "booking-terms-v1",
        privacyNoticeVersion: "privacy-notice-v1",
      },
    },
    allergens,
    menuIndex,
    menuCategories,
  };
}

export async function configureTestApi(page: Page): Promise<void> {
  await page.route("**/runtime-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.menuSmartQrRuntime = Object.freeze({ apiBaseUrl: "https://api.e2e.test" });',
    }),
  );
}

export async function serveRestaurant(
  page: Page,
  restaurantId = "pizzeria-vesuvio",
): Promise<void> {
  const content = await mockRestaurantContent(restaurantId);
  await configureTestApi(page);
  await page.route(
    `https://api.e2e.test/api/v1/restaurants/${restaurantId}/content`,
    (route) => route.fulfill({ json: content }),
  );
}
