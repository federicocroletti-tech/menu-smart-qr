import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { Pool } from "pg";
import { expect, test } from "@playwright/test";

import { createApp } from "../server/src/app";
import { createRestaurantContentStore } from "../server/src/content-database";
import { createTenantStore } from "../server/src/tenant-database";
import { mockRestaurantContent } from "./support/restaurant-content";

test("guest reservation persists from the browser through Express to PostgreSQL", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const databaseUrl = process.env["RESERVATION_TEST_DATABASE_URL"];
  if (!databaseUrl) {
    if (process.env["REQUIRE_RESERVATION_TEST_DATABASE"] === "true") {
      throw new Error(
        "RESERVATION_TEST_DATABASE_URL is required for PostgreSQL browser integration",
      );
    }
    test.skip(true, "Requires the isolated RESERVATION_TEST_DATABASE_URL");
    return;
  }
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  if (
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname) &&
    !hostname.endsWith(".neon.tech")
  ) {
    throw new Error(
      "Browser integration tests require local PostgreSQL or an isolated Neon test database",
    );
  }
  if (!baseURL) {
    throw new Error("The frontend baseURL must be configured");
  }
  const originalSecret = process.env["IDEMPOTENCY_SECRET"];
  const originalOrigins = process.env["ALLOWED_ORIGINS"];
  process.env["IDEMPOTENCY_SECRET"] =
    "browser-only-isolated-test-secret-at-least-32-characters";
  process.env["ALLOWED_ORIGINS"] = new URL(baseURL).origin;
  const pool = new Pool({ connectionString: databaseUrl, max: 3 });
  const restaurantId = `browser-test-${randomUUID()}`;
  let server: Server | undefined;
  try {
    const seed = await mockRestaurantContent();
    const client = {
      ...seed.client,
      id: restaurantId,
      name: "Browser integration test",
      timeZone: "UTC",
      reservations: {
        ...seed.client.reservations,
        bookingTermsUrl: "https://legal.example.test/terms",
        privacyNoticeUrl: "https://legal.example.test/privacy",
      },
    };
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 14);
    const reservationDate = date.toISOString().slice(0, 10);
    await pool.query(
      "INSERT INTO restaurants (id, name, time_zone) VALUES ($1, $2, 'UTC')",
      [restaurantId, client.name],
    );
    await pool.query(
      `INSERT INTO restaurant_content
      (restaurant_id, client_data, allergens, menu_index, menu_categories)
      VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb)`,
      [
        restaurantId,
        JSON.stringify(client),
        JSON.stringify(seed.allergens),
        JSON.stringify(seed.menuIndex),
        JSON.stringify(seed.menuCategories),
      ],
    );
    const area = await pool.query<{ id: string }>(
      "INSERT INTO dining_areas (restaurant_id, name) VALUES ($1, 'Browser test area') RETURNING id",
      [restaurantId],
    );
    await pool.query(
      `INSERT INTO restaurant_tables
      (dining_area_id, name, shape, x, y, width, height, min_capacity, standard_capacity, max_capacity)
      VALUES ($1, 'Browser test table', 'square', 0.1, 0.1, 0.2, 0.2, 1, 2, 4)`,
      [area.rows[0].id],
    );
    await pool.query(
      `INSERT INTO opening_hours (restaurant_id, day_of_week, opens_at, closes_at)
      VALUES ($1, $2, '18:00', '23:00')`,
      [restaurantId, date.getUTCDay()],
    );
    await pool.query(
      `INSERT INTO service_shifts
      (restaurant_id, day_of_week, starts_at, ends_at, duration_minutes, cleanup_minutes, slot_interval_minutes)
      VALUES ($1, $2, '18:00', '23:00', 60, 0, 30)`,
      [restaurantId, date.getUTCDay()],
    );
    await pool.query(
      `INSERT INTO availability_rules
      (restaurant_id, maximum_party_size, online_booking_enabled, booking_terms_version, privacy_notice_version)
      VALUES ($1, 4, true, 'booking-terms-v1', 'privacy-notice-v1')`,
      [restaurantId],
    );
    server = createApp(
      pool,
      {
        async verify() {
          return null;
        },
      },
      createTenantStore(pool),
      createRestaurantContentStore(pool),
      { availabilityPreviewEnabled: false },
    ).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("The isolated API failed to bind");
    }
    const apiUrl = `http://127.0.0.1:${address.port}`;
    expect((await page.request.get(`${apiUrl}/health/ready`)).status()).toBe(
      200,
    );
    expect(
      (await page.request.get(`${apiUrl}/api/v1/me/restaurants`)).status(),
    ).toBe(401);
    await page.route("**/runtime-config.js", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.menuSmartQrRuntime = Object.freeze({ apiBaseUrl: ${JSON.stringify(apiUrl)} });`,
      }),
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/r/${restaurantId}`);
    await expect(
      page.getByRole("heading", { name: client.name, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Prenota un tavolo", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Data", { exact: true }).fill(reservationDate);
    await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
    await dialog
      .getByRole("button", { name: "Verifica disponibilità", exact: true })
      .click();
    await expect(
      dialog.getByText("Disponibilità trovata.", { exact: false }),
    ).toBeVisible();
    await dialog.getByLabel("Nome", { exact: true }).fill("Browser Test Guest");
    await dialog.getByLabel("Telefono", { exact: true }).fill("+390000000000");
    await dialog.getByRole("checkbox", { name: "Accetto i termini" }).check();
    await dialog.getByRole("checkbox", { name: "Ho letto" }).check();
    await dialog
      .getByRole("button", { name: "Continua con la prenotazione online" })
      .click();
    await expect(
      dialog.getByText("Browser test table", { exact: false }),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "Conferma prenotazione", exact: true })
      .click();
    await expect(
      dialog.locator(".reservation-confirmation-code"),
    ).toBeVisible();
    const stored = await pool.query<{
      status: string;
      party_size_current: number;
    }>(
      "SELECT status, party_size_current FROM reservations WHERE restaurant_id = $1",
      [restaurantId],
    );
    expect(stored.rows).toEqual([
      { status: "confirmed", party_size_current: 2 },
    ]);
    await dialog
      .getByRole("button", { name: "Gestisci prenotazione", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Recupera prenotazione", exact: true })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "Dettagli della prenotazione" }),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "Cancella prenotazione", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Conferma cancellazione", exact: true })
      .click();
    await expect(
      dialog.getByText("Prenotazione cancellata.", { exact: true }),
    ).toBeVisible();
    const cancelled = await pool.query<{ status: string }>(
      "SELECT status FROM reservations WHERE restaurant_id = $1",
      [restaurantId],
    );
    expect(cancelled.rows).toEqual([{ status: "cancelled_by_guest" }]);
    expect(errors).toEqual([]);
  } finally {
    try {
      const runningServer = server;
      if (runningServer) {
        await new Promise<void>((resolve, reject) => {
          runningServer.close((error) => (error ? reject(error) : resolve()));
        });
      }
      for (const table of [
        "reservation_events",
        "consent_records",
        "payment_guarantees",
        "notifications",
        "reservation_tables",
      ]) {
        await pool.query(
          `DELETE FROM ${table} WHERE reservation_id IN
          (SELECT id FROM reservations WHERE restaurant_id = $1)`,
          [restaurantId],
        );
      }
      await pool.query("DELETE FROM reservations WHERE restaurant_id = $1", [
        restaurantId,
      ]);
      await pool.query("DELETE FROM guests WHERE restaurant_id = $1", [
        restaurantId,
      ]);
      await pool.query(
        `DELETE FROM restaurant_tables WHERE dining_area_id IN
        (SELECT id FROM dining_areas WHERE restaurant_id = $1)`,
        [restaurantId],
      );
      for (const table of [
        "opening_hours",
        "service_shifts",
        "availability_rules",
        "dining_areas",
      ]) {
        await pool.query(`DELETE FROM ${table} WHERE restaurant_id = $1`, [
          restaurantId,
        ]);
      }
      await pool.query("DELETE FROM restaurants WHERE id = $1", [restaurantId]);
    } finally {
      if (originalSecret === undefined)
        delete process.env["IDEMPOTENCY_SECRET"];
      else process.env["IDEMPOTENCY_SECRET"] = originalSecret;
      if (originalOrigins === undefined) delete process.env["ALLOWED_ORIGINS"];
      else process.env["ALLOWED_ORIGINS"] = originalOrigins;
      await pool.end();
    }
  }
});
