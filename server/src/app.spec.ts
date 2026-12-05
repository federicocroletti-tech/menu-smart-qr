import { once } from "node:events";
import type { Server } from "node:http";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createSupabaseTokenVerifier,
  type AccessTokenVerifier,
} from "./auth";
import type { RestaurantContentStore } from "./content-database";
import { createApp } from "./app";
import type {
  ReservationListFilters,
  TenantStore,
} from "./tenant-database";

describe("reservation API request handling", () => {
  const pool = new Pool({
    connectionString: "postgres://localhost:5432/not-used-by-validation-tests",
    connectionTimeoutMillis: 100,
  });
  let server: Server;
  let previewServer: Server;
  let baseUrl: string;
  let previewBaseUrl: string;
  let queriedUserId: string | null = null;
  let queriedRestaurantId: string | null = null;
  let queriedFilters: ReservationListFilters | null = null;
  const testUserId = "c84c21a7-bca6-481a-bffd-469db59d18b7";
  const otherUserId = "f9c10b1e-e664-4c7f-9f2b-6e16d8d344a0";
  const tokenVerifier: AccessTokenVerifier = {
    async verify(accessToken) {
      if (accessToken === "valid-token") {
        return { id: testUserId };
      }
      if (accessToken === "other-valid-token") {
        return { id: otherUserId };
      }
      return null;
    },
  };
  const tenantStore: TenantStore = {
    async listRestaurantsForUser(userId) {
      queriedUserId = userId;
      return userId === testUserId
        ? [{
          restaurantId: "restaurant-one",
          name: "Restaurant One",
          timeZone: "Europe/Rome",
          role: "owner",
        }]
        : userId === otherUserId
        ? [{
          restaurantId: "restaurant-two",
          name: "Restaurant Two",
          timeZone: "Europe/Rome",
          role: "staff",
        }]
        : [];
    },
    async listReservationsForRestaurant(userId, restaurantId, filters) {
      queriedUserId = userId;
      queriedRestaurantId = restaurantId;
      queriedFilters = filters;
      if (
        !(
          (userId === testUserId && restaurantId === "restaurant-one") ||
          (userId === otherUserId && restaurantId === "restaurant-two")
        )
      ) {
        return null;
      }
      return {
        reservations: userId === testUserId ? [
          {
            id: "reservation-one",
            status: "confirmed",
            revision: 1,
            startsAt: new Date("2030-01-01T18:00:00.000Z"),
            endsAt: new Date("2030-01-01T20:00:00.000Z"),
            partySize: 2,
            guestName: "Ada Guest",
            guestPhone: "+393331234567",
            tables: ["A1"],
            tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
          },
        ] : [],
        hasMore: false,
      };
    },
    async listRestaurantTables(userId, restaurantId) {
      if (
        !(
          (userId === testUserId && restaurantId === "restaurant-one") ||
          (userId === otherUserId && restaurantId === "restaurant-two")
        )
      ) {
        return null;
      }
      return [{
        id: "52fdfc07-2182-454f-963f-5f0f9a621d72",
        name: "A1",
        minCapacity: 1,
        standardCapacity: 2,
        maxCapacity: 4,
      }];
    },
    async canManageRestaurant(userId, restaurantId) {
      return userId === testUserId && restaurantId === "restaurant-one";
    },
    async getEditableContent(userId, restaurantId) {
      if (userId !== testUserId || restaurantId !== "restaurant-one") {
        return null;
      }
      return {
        revision: 1,
        status: "published",
        clientData: { id: restaurantId, name: "Restaurant One" },
        allergens: [],
        menuIndex: { categories: [] },
        menuCategories: {},
      };
    },
    async saveEditableContent() {
      return { revision: 2 };
    },
    async publishEditableContent() {
      return { revision: 2 };
    },
    async listMemberships(userId, restaurantId) {
      if (userId !== testUserId || restaurantId !== "restaurant-one") {
        return null;
      }
      return [{ userId: testUserId, role: "owner" as const }];
    },
    async upsertMembership() {
      return true;
    },
    async removeMembership() {
      return true;
    },
    async getAvailabilityRules() {
      return {
        holdMinutes: 7,
        maximumPartySize: 8,
        onlineBookingEnabled: true,
        cancellationNoticeMinutes: null,
        bookingTermsVersion: "terms-v1",
        privacyNoticeVersion: "privacy-v1",
      };
    },
    async listAvailabilityExceptions() {
      return [];
    },
    async deleteAvailabilityException() {
      return false;
    },
    async listTableBlocks() {
      return [];
    },
    async createStaffReservation() {
      return { id: "staff-reservation-one", status: "confirmed", reused: false };
    },
    async updateReservationForStaff() {
      return null;
    },
    async createTableBlock() {
      return { id: "table-block-one" };
    },
    async deleteTableBlock() {
      return false;
    },
    async updateAvailabilityRules() {
      return true;
    },
    async upsertAvailabilityException() {
      return null;
    },
    async listNotifications() {
      return [];
    },
    async exportReservations() {
      return [{
        id: "reservation-one",
        status: "confirmed",
        revision: 1,
        startsAt: new Date("2030-01-01T18:00:00.000Z"),
        endsAt: new Date("2030-01-01T20:00:00.000Z"),
        partySize: 2,
        guestName: "=HYPERLINK(\"https://example.test\")",
        guestPhone: "+393331234567",
        tables: ["A1"],
        tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
      }];
    },
  };
  const contentStore: RestaurantContentStore = {
    async getRestaurantContent(restaurantId) {
      if (restaurantId !== "restaurant-one") {
        return null;
      }
      return {
        client: { id: restaurantId, name: "Restaurant One" },
        allergens: [{ id: "gluten" }],
        menuIndex: { currency: "EUR", categories: [] },
        menuCategories: {},
      };
    },
  };

  beforeAll(async () => {
    server = createApp(pool, tokenVerifier, tenantStore, contentStore).listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not bind to a TCP port");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;

    previewServer = createApp(
      pool,
      tokenVerifier,
      tenantStore,
      contentStore,
      { availabilityPreviewEnabled: true },
    ).listen(0);
    await once(previewServer, "listening");
    const previewAddress = previewServer.address();
    if (!previewAddress || typeof previewAddress === "string") {
      throw new Error("Preview test server did not bind to a TCP port");
    }
    previewBaseUrl = `http://127.0.0.1:${previewAddress.port}`;
  });

  afterAll(async () => {
    await Promise.all([server, previewServer].map((currentServer) =>
      new Promise<void>((resolve, reject) => {
        currentServer.close((error) => (error ? reject(error) : resolve()));
      }),
    ));
    await pool.end();
  });

  it("serves an isolated read-only demo with capacity-dependent availability", async () => {
    const url = `${baseUrl}/api/v1/demo/availability?date=2099-12-31&time=20%3A00&partySize=`;
    const response = await fetch(`${url}6`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const availability = await response.json();
    expect(availability.available).toBe(true);
    expect(availability.tableSets).toMatchObject([{ tableIds: ["t1", "t2"] }]);
    expect(availability.floorPlan.tables).toMatchObject([
      { id: "t1", status: "available" },
      { id: "t2", status: "available" },
      { id: "t3", status: "occupied" },
      { id: "t4", status: "blocked" },
    ]);

    const unavailable = await fetch(`${url}9`);
    expect(await unavailable.json()).toMatchObject({ available: false, tableSets: [] });
    expect((await fetch(`${baseUrl}/api/v1/demo/availability?date=2099-02-31&time=20%3A00&partySize=2`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/v1/demo/availability`, { method: "POST" })).status).toBe(404);
  });

  it("reports database outages as unavailable to readiness probes", async () => {
    let databaseAvailable = true;
    const healthPool = {
      async query() {
        if (!databaseAvailable) {
          throw new Error("database unavailable");
        }
        return { rows: [] };
      },
    } as unknown as Pool;
    const healthServer = createApp(
      healthPool,
      tokenVerifier,
      tenantStore,
      contentStore,
    ).listen(0);
    await once(healthServer, "listening");
    const address = healthServer.address();
    if (!address || typeof address === "string") {
      throw new Error("Health test server did not bind to a TCP port");
    }

    try {
      const readyResponse = await fetch(
        `http://127.0.0.1:${address.port}/health/ready`,
      );
      expect(readyResponse.status).toBe(200);
      await expect(readyResponse.json()).resolves.toEqual({ status: "ready" });

      databaseAvailable = false;
      const unavailableResponse = await fetch(
        `http://127.0.0.1:${address.port}/health/ready`,
      );
      expect(unavailableResponse.status).toBe(503);
      await expect(unavailableResponse.json()).resolves.toEqual({
        status: "unavailable",
      });
    } finally {
      await new Promise<void>((resolve, reject) => {
        healthServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("rejects malformed availability query values before database access", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/demo/availability?date=2026-02-31&time=25%3A99&partySize=2`,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid availability request",
    });
  });

  it("blocks guest reservation operations in availability preview mode", async () => {
    const requests: Array<{ method: string; path: string }> = [
      { method: "POST", path: "/api/v1/restaurants/demo/reservation-holds" },
      { method: "POST", path: "/api/v1/reservations" },
      { method: "GET", path: "/api/v1/reservations/confirmation-code-1234567890" },
      { method: "PATCH", path: "/api/v1/reservations/confirmation-code-1234567890" },
      { method: "POST", path: "/api/v1/reservation-holds/release" },
      {
        method: "POST",
        path: "/api/v1/reservations/confirmation-code-1234567890/cancellation",
      },
      {
        method: "POST",
        path: "/api/v1/admin/restaurants/demo/reservations",
      },
      {
        method: "PATCH",
        path: "/api/v1/admin/reservations/c84c21a7-bca6-481a-bffd-469db59d18b7",
      },
      {
        method: "POST",
        path: "/api/v1/admin/restaurants/demo/table-blocks",
      },
      {
        method: "DELETE",
        path: "/api/v1/admin/restaurants/demo/table-blocks/c84c21a7-bca6-481a-bffd-469db59d18b7",
      },
      {
        method: "PUT",
        path: "/api/v1/admin/restaurants/demo/availability-rules",
      },
      {
        method: "PUT",
        path: "/api/v1/admin/restaurants/demo/availability-exceptions",
      },
    ];

    for (const { method, path } of requests) {
      const response = await fetch(`${previewBaseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      });

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        error: "Reservation operations are disabled in availability preview",
      });
    }
  });

  it("serves restaurant content from the content store", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/restaurant-one/content`,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      client: { id: "restaurant-one", name: "Restaurant One" },
      allergens: [{ id: "gluten" }],
      menuIndex: { currency: "EUR", categories: [] },
      menuCategories: {},
    });
  });

  it("returns not found for restaurants without imported content", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/unknown/content`,
    );

    expect(response.status).toBe(404);
  });

  it("allows the Capacitor origin to call the reservation API", async () => {
    const response = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "OPTIONS",
      headers: {
        Origin: "capacitor://localhost",
        "Access-Control-Request-Method": "POST",
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "capacitor://localhost",
    );
  });

  it("requires a selected table when the guest chooses allocation", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/demo/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "reservation-request-1",
        },
        body: JSON.stringify({
          date: "2030-01-01",
          time: "19:00",
          partySize: 2,
          allocationMode: "guest_selected",
        }),
      },
    );

    expect(response.status).toBe(400);
  });

  it("rejects table identifiers when the restaurant assigns the table", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/demo/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "reservation-request-2",
        },
        body: JSON.stringify({
          date: "2030-01-01",
          time: "19:00",
          partySize: 2,
          allocationMode: "restaurant_assigned",
          tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
        }),
      },
    );

    expect(response.status).toBe(400);
  });

  it("requires explicit booking and privacy acceptance", async () => {
    const response = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        holdToken: "a".repeat(32),
        bookingTermsVersion: "terms-v1",
        privacyNoticeVersion: "privacy-v1",
        guest: { name: "Ada Guest", phone: "+393331234567" },
        acceptTerms: false,
        acceptPrivacy: true,
        marketingConsent: false,
      }),
    });

    expect(response.status).toBe(400);
  });

  it("rejects malformed reservation hold release tokens before database access", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/reservation-holds/release`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ holdToken: "short-token" }),
      },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Reservation hold not found",
    });
  });

  it("validates guest names, phone numbers, and notes before database access", async () => {
    const invalidGuests = [
      { name: "--", phone: "+393331234567", notes: "Window seat" },
      { name: "Ada Guest", phone: "abcdef", notes: "Window seat" },
      { name: "Ada Guest", phone: "+393331234567", notes: "x".repeat(1001) },
    ];

    for (const guest of invalidGuests) {
      const response = await fetch(`${baseUrl}/api/v1/reservations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdToken: "a".repeat(32),
          bookingTermsVersion: "terms-v1",
          privacyNoticeVersion: "privacy-v1",
          guest,
          acceptTerms: true,
          acceptPrivacy: true,
          marketingConsent: false,
        }),
      });

      expect(response.status).toBe(400);
    }
  });

  it("requires versions for both legal documents before confirming", async () => {
    const response = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        holdToken: "a".repeat(32),
        guest: { name: "Ada Guest", phone: "+393331234567" },
        acceptTerms: true,
        acceptPrivacy: true,
        marketingConsent: false,
      }),
    });

    expect(response.status).toBe(400);
  });

  it("requires a verified access token for restaurant memberships", async () => {
    const response = await fetch(`${baseUrl}/api/v1/me/restaurants`);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Authentication required",
    });
  });

  it("returns memberships resolved for the verified user", async () => {
    queriedUserId = null;
    const response = await fetch(`${baseUrl}/api/v1/me/restaurants`, {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      restaurants: [
        {
          restaurantId: "restaurant-one",
          name: "Restaurant One",
          timeZone: "Europe/Rome",
          role: "owner",
        },
      ],
    });
    expect(queriedUserId).toBe(testUserId);
  });

  it("requires the provisioning secret and validates tenant provisioning data", async () => {
    const denied = await fetch(`${baseUrl}/api/v1/platform/restaurants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        restaurantId: "restaurant-three",
        name: "Restaurant Three",
        timeZone: "Europe/Rome",
        ownerUserId: testUserId,
      }),
    });
    expect(denied.status).toBe(401);

    process.env["PLATFORM_PROVISIONING_KEY"] =
      "test-provisioning-secret-with-at-least-32-characters";
    const invalid = await fetch(`${baseUrl}/api/v1/platform/restaurants`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Provisioning-Key":
          "test-provisioning-secret-with-at-least-32-characters",
      },
      body: JSON.stringify({
        restaurantId: "INVALID_SLUG",
        name: "",
        timeZone: "",
        ownerUserId: "not-a-uuid",
      }),
    });
    expect(invalid.status).toBe(400);
    delete process.env["PLATFORM_PROVISIONING_KEY"];
  });

  it("loads and saves editable tenant content only for managers", async () => {
    const denied = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-two/content`,
      { headers: { Authorization: "Bearer other-valid-token" } },
    );
    expect(denied.status).toBe(404);

    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/content`,
      { headers: { Authorization: "Bearer valid-token" } },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      revision: 1,
      status: "published",
    });

    const saved = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/content`,
      {
        method: "PUT",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clientData: { id: "restaurant-one", name: "Restaurant One" },
          allergens: [],
          menuIndex: { categories: [] },
          menuCategories: {},
        }),
      },
    );
    expect(saved.status).toBe(201);
    await expect(saved.json()).resolves.toEqual({ revision: 2 });
  });

  it("lists and updates tenant memberships only for managers", async () => {
    const memberships = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/memberships`,
      { headers: { Authorization: "Bearer valid-token" } },
    );
    expect(memberships.status).toBe(200);
    await expect(memberships.json()).resolves.toEqual({
      memberships: [{ userId: testUserId, role: "owner" }],
    });

    const updated = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/memberships`,
      {
        method: "PUT",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: otherUserId,
          role: "staff",
          reason: "Add temporary operator",
        }),
      },
    );
    expect(updated.status).toBe(200);
  });

  it("rejects an invalid or expired access token", async () => {
    const response = await fetch(`${baseUrl}/api/v1/me/restaurants`, {
      headers: { Authorization: "Bearer invalid-token" },
    });

    expect(response.status).toBe(401);
  });

  it("lists reservations only for the authenticated restaurant member", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations?date=2030-01-01&status=confirmed&limit=1`,
      { headers: { Authorization: "Bearer valid-token" } },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      restaurantId: "restaurant-one",
      date: "2030-01-01",
      reservations: [
        {
          id: "reservation-one",
          status: "confirmed",
          revision: 1,
          startsAt: "2030-01-01T18:00:00.000Z",
          endsAt: "2030-01-01T20:00:00.000Z",
          partySize: 2,
          guestName: "Ada Guest",
          guestPhone: "+393331234567",
          tables: ["A1"],
          tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
        },
      ],
      hasMore: false,
    });
    expect(queriedUserId).toBe(testUserId);
    expect(queriedRestaurantId).toBe("restaurant-one");
    expect(queriedFilters).toEqual({
      date: "2030-01-01",
      status: "confirmed",
      limit: 1,
      offset: 0,
    });
  });

  it("isolates staff reservation lists and table choices across users and tenants", async () => {
    const otherTenantResponse = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations?date=2030-01-01`,
      { headers: { Authorization: "Bearer other-valid-token" } },
    );
    expect(otherTenantResponse.status).toBe(404);

    const ownTenantResponse = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-two/reservations?date=2030-01-01`,
      { headers: { Authorization: "Bearer other-valid-token" } },
    );
    expect(ownTenantResponse.status).toBe(200);
    expect(await ownTenantResponse.json()).toMatchObject({
      restaurantId: "restaurant-two",
      reservations: [],
    });

    const tablesResponse = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-two/tables`,
      { headers: { Authorization: "Bearer other-valid-token" } },
    );
    expect(tablesResponse.status).toBe(200);
    expect(await tablesResponse.json()).toMatchObject({
      tables: [{ name: "A1", maxCapacity: 4 }],
    });

    const deniedWrite = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-two/reservations`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer other-valid-token",
          "Content-Type": "application/json",
          "Idempotency-Key": "staff-role-cannot-write",
        },
        body: JSON.stringify({
          startsAt: "2030-01-01T18:00:00.000Z",
          endsAt: "2030-01-01T20:00:00.000Z",
          partySize: 2,
          tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
          guest: { name: "Ada Guest", phone: "+393331234567" },
          reason: "Phone booking",
        }),
      },
    );
    expect(deniedWrite.status).toBe(404);
  });

  it("validates table assignment IDs and reservation status fields before updating", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/reservations/52fdfc07-2182-454f-963f-5f0f9a621d72`,
      {
        method: "PATCH",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
          "If-Match": '"1"',
        },
        body: JSON.stringify({
          status: "not-a-reservation-status",
          tableIds: ["not-a-uuid"],
          reason: "Change request",
        }),
      },
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid reservation update request",
    });
  });

  it("requires authentication for the admin reservation list", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations?date=2030-01-01`,
    );

    expect(response.status).toBe(401);
  });

  it("requires staff authentication for administrative writes", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/availability-rules`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdMinutes: 7,
          maximumPartySize: 8,
          onlineBookingEnabled: true,
          cancellationNoticeMinutes: null,
        }),
      },
    );

    expect(response.status).toBe(401);
  });

  it("allows an authenticated manager to update availability rules", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/availability-rules`,
      {
        method: "PUT",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          holdMinutes: 7,
          maximumPartySize: 8,
          onlineBookingEnabled: true,
          cancellationNoticeMinutes: null,
        }),
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "updated" });
  });

  it("reads availability rules only through staff authentication", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/availability-rules`,
      { headers: { Authorization: "Bearer valid-token" } },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      holdMinutes: 7,
      maximumPartySize: 8,
      onlineBookingEnabled: true,
    });
  });

  it("creates manual reservations with validated data and an idempotency key", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
          "Idempotency-Key": "manual-booking-1",
        },
        body: JSON.stringify({
          startsAt: "2030-01-01T18:00:00.000Z",
          endsAt: "2030-01-01T20:00:00.000Z",
          partySize: 2,
          tableIds: ["52fdfc07-2182-454f-963f-5f0f9a621d72"],
          guest: { name: "Ada Guest", phone: "+393331234567" },
          reason: "Phone booking",
        }),
      },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      id: "staff-reservation-one",
      status: "confirmed",
    });
  });

  it("exports CSV with formula-leading guest data neutralized", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations/export?from=2030-01-01&to=2030-01-02`,
      { headers: { Authorization: "Bearer valid-token" } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    const csv = await response.text();
    expect(csv).toContain("'=HYPERLINK");
    expect(response.headers.get("content-disposition")).toContain("attachment");
  });

  it("validates availability exception bodies before database access", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/availability-exceptions`,
      {
        method: "PUT",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          date: "2030-02-31",
          closed: false,
          opensAt: "19:00",
          closesAt: "18:00",
          reason: "Private event",
        }),
      },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid availability exception",
    });
  });

  it("returns a client error for malformed JSON instead of an internal error", async () => {
    const response = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid JSON request body",
    });
  });

  it("returns a consistent client error when a JSON request exceeds the body limit", async () => {
    const response = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "x".repeat(17_000) }),
    });

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: "Request body is too large",
    });
  });

  it("validates guest modification idempotency and payload", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/reservations/${"a".repeat(32)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: "2030-01-01", time: "19:00", partySize: 2 }),
      },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Idempotency-Key is required",
    });
  });

  it("requires a reservation revision before guest modifications", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/reservations/${"a".repeat(32)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "guest-modification-1",
        },
        body: JSON.stringify({ date: "2030-01-01", time: "19:00", partySize: 2 }),
      },
    );

    expect(response.status).toBe(428);
    await expect(response.json()).resolves.toEqual({
      error: "If-Match reservation revision is required",
    });
  });

  it("requires a reservation revision before staff modifications", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/reservations/52fdfc07-2182-454f-963f-5f0f9a621d72`,
      {
        method: "PATCH",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "seated", reason: "Guest arrived" }),
      },
    );

    expect(response.status).toBe(428);
  });

  it("hides restaurants for which the authenticated user has no membership", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-two/reservations?date=2030-01-01`,
      { headers: { Authorization: "Bearer valid-token" } },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Restaurant not found",
    });
  });

  it("rejects invalid calendar dates for the admin reservation list", async () => {
    queriedRestaurantId = null;
    const response = await fetch(
      `${baseUrl}/api/v1/admin/restaurants/restaurant-one/reservations?date=2030-02-31`,
      { headers: { Authorization: "Bearer valid-token" } },
    );

    expect(response.status).toBe(400);
    expect(queriedRestaurantId).toBeNull();
  });

  it("fails startup when Supabase Auth configuration is missing", () => {
    expect(() => createSupabaseTokenVerifier({})).toThrow(
      "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured",
    );
  });
});
