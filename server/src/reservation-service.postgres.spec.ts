import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AccessTokenVerifier } from "./auth";
import type { RestaurantContentStore } from "./content-database";
import { createApp } from "./app";
import type { TenantStore } from "./tenant-database";
import { createTenantStore, withAuthenticatedUser } from "./tenant-database";

const databaseUrl = process.env["RESERVATION_TEST_DATABASE_URL"];
const legalClientData = {
  settings: { featureFlags: { enableReservations: true } },
  reservations: {
    enabled: true,
    bookingTermsUrl: "https://legal.example.test/booking-terms",
    privacyNoticeUrl: "https://legal.example.test/privacy",
    bookingTermsVersion: "test-terms-v1",
    privacyNoticeVersion: "test-privacy-v1",
  },
};

function isAllowedReservationTestDatabase(connectionString: string): boolean {
  try {
    const hostname = new URL(connectionString).hostname.toLowerCase();
    return hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]" ||
      hostname.endsWith(".neon.tech");
  } catch {
    return false;
  }
}

function nextLastSundayOfMonth(month: number): string {
  const todayParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const todayValues = Object.fromEntries(
    todayParts.map(({ type, value }) => [type, value]),
  );
  const today = `${todayValues["year"]}-${todayValues["month"]}-${todayValues["day"]}`;
  let year = Number(todayValues["year"]);

  while (true) {
    const lastDay = new Date(Date.UTC(year, month + 1, 0));
    const lastSunday = lastDay.getUTCDate() - lastDay.getUTCDay();
    const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastSunday).padStart(2, "0")}`;
    if (date > today) {
      return date;
    }
    year += 1;
  }
}

if (
  process.env["REQUIRE_RESERVATION_TEST_DATABASE"] === "true" &&
  !databaseUrl
) {
  throw new Error(
    "RESERVATION_TEST_DATABASE_URL is required when PostgreSQL integration tests are mandatory",
  );
}

if (databaseUrl && !isAllowedReservationTestDatabase(databaseUrl)) {
  throw new Error(
    "Reservation integration tests are restricted to local PostgreSQL or Neon test hosts",
  );
}

describe.skipIf(!databaseUrl)("reservation PostgreSQL integration", () => {
  const restaurantId = `reservation-test-${randomUUID()}`;
  const rlsRestaurantId = `reservation-rls-${randomUUID()}`;
  const rlsOwnerId = randomUUID();
  const rlsOtherUserId = randomUUID();
  const rlsReservationId = randomUUID();
  let rlsTableId: string;
  let rlsSecondTableId: string;
  const holdKey = `hold-${randomUUID()}`;
  const releaseHoldKey = `release-${randomUUID()}`;
  const expiredHoldKey = `expired-${randomUUID()}`;
  const expiredReleaseHoldKey = `expired-release-${randomUUID()}`;
  const originalSecret = process.env["IDEMPOTENCY_SECRET"];
  const tokenVerifier: AccessTokenVerifier = { async verify() { return null; } };
  const tenantStore: TenantStore = {
    async listRestaurantsForUser() { return []; },
    async listReservationsForRestaurant() { return null; },
    async listRestaurantTables() { return null; },
    async canManageRestaurant() { return false; },
    async getAvailabilityRules() { return null; },
    async listAvailabilityExceptions() { return null; },
    async listTableBlocks() { return null; },
    async createStaffReservation() { return null; },
    async updateReservationForStaff() { return null; },
    async createTableBlock() { return null; },
    async deleteTableBlock() { return false; },
    async updateAvailabilityRules() { return false; },
    async upsertAvailabilityException() { return null; },
    async deleteAvailabilityException() { return false; },
    async listNotifications() { return null; },
    async exportReservations() { return null; },
  };
  const contentStore: RestaurantContentStore = {
    async getRestaurantContent() { return null; },
  };
  let pool: Pool;
  let server: Server;
  let previewServer: Server;
  let baseUrl: string;
  let previewBaseUrl: string;
  let reservationDate: string;

  beforeAll(async () => {
    process.env["IDEMPOTENCY_SECRET"] =
      "postgres-integration-test-secret-with-at-least-32-characters";
    pool = new Pool({ connectionString: databaseUrl, max: 5 });

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 14);
    reservationDate = date.toISOString().slice(0, 10);
    const dayOfWeek = date.getUTCDay();
    const area = await pool.query<{ id: string }>(
      `INSERT INTO restaurants (id, name, time_zone)
       VALUES ($1, 'Reservation integration test', 'Europe/Rome')
       RETURNING id`,
      [restaurantId],
    );
    await pool.query(
      `INSERT INTO restaurants (id, name, time_zone)
       VALUES ($1, 'RLS isolation test', 'Europe/Rome')`,
      [rlsRestaurantId],
    );
    await pool.query(
      `INSERT INTO auth.users (id) VALUES ($1), ($2)`,
      [rlsOwnerId, rlsOtherUserId],
    );
    await pool.query(
      `INSERT INTO restaurant_memberships (user_id, restaurant_id, role)
       VALUES ($1, $2, 'owner'), ($3, $4, 'staff')`,
      [rlsOwnerId, restaurantId, rlsOtherUserId, rlsRestaurantId],
    );
    const rlsGuest = await pool.query<{ id: string }>(
      `INSERT INTO guests (restaurant_id, name, phone)
       VALUES ($1, 'RLS Guest', '+393331234567')
       RETURNING id`,
      [restaurantId],
    );
    await pool.query(
      `INSERT INTO reservations
         (id, restaurant_id, guest_id, status, allocation_mode,
          party_size_initial, party_size_current, starts_at, ends_at)
       VALUES ($1, $2, $3, 'confirmed', 'restaurant_assigned', 2, 2,
               ($4::date + time '18:00') AT TIME ZONE 'Europe/Rome',
               ($4::date + time '20:00') AT TIME ZONE 'Europe/Rome')`,
      [rlsReservationId, restaurantId, rlsGuest.rows[0].id, reservationDate],
    );
    await pool.query(
      `INSERT INTO restaurant_content
         (restaurant_id, client_data, allergens, menu_index, menu_categories)
       VALUES ($1, $2::jsonb, '[]'::jsonb, '{}'::jsonb, '{}'::jsonb)`,
      [restaurantId, JSON.stringify({
        ...legalClientData,
        id: restaurantId,
      })],
    );
    const diningArea = await pool.query<{ id: string }>(
      `INSERT INTO dining_areas (restaurant_id, name)
       VALUES ($1, 'Test area')
       RETURNING id`,
      [restaurantId],
    );
    const rlsTables = await pool.query<{ id: string; name: string }>(
      `INSERT INTO restaurant_tables
         (dining_area_id, name, shape, x, y, width, height,
          min_capacity, standard_capacity, max_capacity)
       VALUES ($1, 'T1', 'square', 0.1, 0.1, 0.2, 0.2, 1, 2, 4),
              ($1, 'T2', 'square', 0.3, 0.1, 0.2, 0.2, 1, 2, 4)
       RETURNING id, name`,
      [diningArea.rows[0].id],
    );
    rlsTableId = rlsTables.rows.find(({ name }) => name === "T1")!.id;
    rlsSecondTableId = rlsTables.rows.find(({ name }) => name === "T2")!.id;
    await pool.query(
      `INSERT INTO reservation_tables
         (reservation_id, table_id, status, starts_at, ends_at)
       SELECT $1, $2, 'confirmed', reservation.starts_at, reservation.ends_at
       FROM reservations reservation
       WHERE reservation.id = $1`,
      [rlsReservationId, rlsTableId],
    );
    await pool.query(
      `INSERT INTO opening_hours (restaurant_id, day_of_week, opens_at, closes_at)
       VALUES ($1, $2, '10:00', '14:00')`,
      [restaurantId, dayOfWeek],
    );
    await pool.query(
      `INSERT INTO opening_hours (restaurant_id, day_of_week, opens_at, closes_at)
       VALUES ($1, 0, '01:00', '04:00')`,
      [restaurantId],
    );
    await pool.query(
      `INSERT INTO service_shifts
         (restaurant_id, day_of_week, starts_at, ends_at, duration_minutes,
          cleanup_minutes, slot_interval_minutes)
       VALUES ($1, $2, '10:00', '14:00', 60, 0, 30)`,
      [restaurantId, dayOfWeek],
    );
    await pool.query(
      `INSERT INTO service_shifts
         (restaurant_id, day_of_week, starts_at, ends_at, duration_minutes,
          cleanup_minutes, slot_interval_minutes)
       VALUES ($1, 0, '01:00', '04:00', 30, 0, 30)`,
      [restaurantId],
    );
    await pool.query(
      `INSERT INTO availability_rules
         (restaurant_id, maximum_party_size, online_booking_enabled,
          booking_terms_version, privacy_notice_version)
       VALUES ($1, 4, true, 'test-terms-v1', 'test-privacy-v1')`,
      [restaurantId],
    );

    server = createApp(pool, tokenVerifier, tenantStore, contentStore).listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("PostgreSQL integration API failed to bind");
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
      throw new Error("PostgreSQL preview API failed to bind");
    }
    previewBaseUrl = `http://127.0.0.1:${previewAddress.port}`;
  }, 30_000);

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    if (previewServer) {
      await new Promise<void>((resolve, reject) => {
        previewServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
    if (pool) {
      const reservations = await pool.query<{ id: string }>(
        "SELECT id FROM reservations WHERE restaurant_id = $1",
        [restaurantId],
      );
      const reservationIds = reservations.rows.map(({ id }) => id);
      if (reservationIds.length) {
        await pool.query(
          "DELETE FROM reservation_events WHERE reservation_id = ANY($1::uuid[])",
          [reservationIds],
        );
        await pool.query(
          "DELETE FROM consent_records WHERE reservation_id = ANY($1::uuid[])",
          [reservationIds],
        );
        await pool.query(
          "DELETE FROM payment_guarantees WHERE reservation_id = ANY($1::uuid[])",
          [reservationIds],
        );
        await pool.query(
          "DELETE FROM notifications WHERE reservation_id = ANY($1::uuid[])",
          [reservationIds],
        );
        await pool.query(
          "DELETE FROM reservation_tables WHERE reservation_id = ANY($1::uuid[])",
          [reservationIds],
        );
        await pool.query(
          "DELETE FROM reservations WHERE id = ANY($1::uuid[])",
          [reservationIds],
        );
      }
      await pool.query("DELETE FROM guests WHERE restaurant_id = $1", [restaurantId]);
      await pool.query(
        `DELETE FROM table_blocks
         WHERE table_id IN (
           SELECT t.id FROM restaurant_tables t
           JOIN dining_areas a ON a.id = t.dining_area_id
           WHERE a.restaurant_id = $1
         )`,
        [restaurantId],
      );
      await pool.query("DELETE FROM closures WHERE restaurant_id = $1", [restaurantId]);
      await pool.query(
        `DELETE FROM table_combinations
         WHERE dining_area_id IN (
           SELECT id FROM dining_areas WHERE restaurant_id = $1
         )`,
        [restaurantId],
      );
      await pool.query(
        `DELETE FROM restaurant_tables
         WHERE dining_area_id IN (
           SELECT id FROM dining_areas WHERE restaurant_id = $1
         )`,
        [restaurantId],
      );
      await pool.query("DELETE FROM opening_hours WHERE restaurant_id = $1", [restaurantId]);
      await pool.query("DELETE FROM service_shifts WHERE restaurant_id = $1", [restaurantId]);
      await pool.query("DELETE FROM availability_rules WHERE restaurant_id = $1", [restaurantId]);
      await pool.query("DELETE FROM dining_areas WHERE restaurant_id = $1", [restaurantId]);
      await pool.query(
        "DELETE FROM restaurant_memberships WHERE user_id = ANY($1::uuid[])",
        [[rlsOwnerId, rlsOtherUserId]],
      );
      await pool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
        [rlsOwnerId, rlsOtherUserId],
      ]);
      await pool.query("DELETE FROM restaurants WHERE id = $1", [restaurantId]);
      await pool.query("DELETE FROM restaurants WHERE id = $1", [rlsRestaurantId]);
      await pool.end();
    }
    if (originalSecret === undefined) {
      delete process.env["IDEMPOTENCY_SECRET"];
    } else {
      process.env["IDEMPOTENCY_SECRET"] = originalSecret;
    }
  });

  it("enforces real PostgreSQL RLS isolation for authenticated tenant members", async () => {
    const store = createTenantStore(pool);
    const ownerPage = await store.listReservationsForRestaurant(
      rlsOwnerId,
      restaurantId,
      { date: reservationDate, limit: 10, offset: 0 },
    );
    expect(ownerPage?.reservations.map(({ id }) => id)).toContain(rlsReservationId);
    expect(
      ownerPage?.reservations.find(({ id }) => id === rlsReservationId)?.tableIds,
    ).toContain(rlsTableId);

    const otherTenantRows = await withAuthenticatedUser(
      pool,
      rlsOtherUserId,
      (client) => client.query(
        "SELECT id FROM reservations WHERE restaurant_id = $1",
        [restaurantId],
      ),
    );
    expect(otherTenantRows.rows).toEqual([]);
    await expect(store.listReservationsForRestaurant(
      rlsOtherUserId,
      restaurantId,
      { date: reservationDate, limit: 10, offset: 0 },
    )).resolves.toBeNull();
    await expect(store.listRestaurantsForUser(rlsOtherUserId)).resolves.toEqual([
      {
        restaurantId: rlsRestaurantId,
        name: "RLS isolation test",
        timeZone: "Europe/Rome",
        role: "staff",
      },
    ]);

    await expect(withAuthenticatedUser(pool, rlsOtherUserId, (client) =>
      client.query(
        `INSERT INTO reservations
           (restaurant_id, status, allocation_mode, party_size_initial,
            party_size_current, starts_at, ends_at)
         VALUES ($1, 'confirmed', 'restaurant_assigned', 2, 2, now(), now() + interval '1 hour')`,
        [restaurantId],
      ),
    )).rejects.toMatchObject({ code: "42501" });

    const tableUpdate = await withAuthenticatedUser(pool, rlsOwnerId, (client) =>
      client.query(
        "UPDATE restaurant_tables SET id = id WHERE id = $1",
        [rlsTableId],
      ),
    ).then(
      (result) => result.rowCount,
      (error: unknown) => {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "42501"
        ) {
          return 0;
        }
        throw error;
      },
    );
    expect(tableUpdate).toBe(0);

    const manualRequest = {
      startsAt: new Date(`${reservationDate}T21:00:00.000Z`),
      endsAt: new Date(`${reservationDate}T22:00:00.000Z`),
      partySize: 2,
      tableIds: [rlsTableId],
      guest: { name: "Staff Guest", phone: "+393331234568" },
      reason: "Phone booking",
      idempotencyKey: randomUUID(),
    };
    await expect(store.createStaffReservation(
      rlsOtherUserId,
      restaurantId,
      manualRequest,
    )).resolves.toBeNull();
    const created = await store.createStaffReservation(
      rlsOwnerId,
      restaurantId,
      manualRequest,
    );
    expect(created?.status).toBe("confirmed");
    if (!created) {
      throw new Error("Expected an authorized owner to create a reservation");
    }

    const reassigned = await store.updateReservationForStaff(
      rlsOwnerId,
      created.id,
      {
        partySize: 3,
        tableIds: [rlsSecondTableId],
        reason: "Reassigned by staff",
        expectedRevision: 1,
      },
    );
    expect(reassigned).toMatchObject({ status: "confirmed", revision: 2 });
    const assignedTable = await withAuthenticatedUser(pool, rlsOwnerId, (client) =>
      client.query(
        "SELECT table_id::text FROM reservation_tables WHERE reservation_id = $1",
        [created.id],
      ),
    );
    expect(assignedTable.rows).toEqual([{ table_id: rlsSecondTableId }]);
    await expect(store.updateReservationForStaff(
      rlsOwnerId,
      created.id,
      {
        status: "cancelled_by_guest",
        reason: "Invalid staff transition",
        expectedRevision: 2,
      },
    )).rejects.toMatchObject({ statusCode: 409 });
  });

  it("applies valid staff status transitions server-side", async () => {
    const store = createTenantStore(pool);
    const assignedTables = await withAuthenticatedUser(
      pool,
      rlsOwnerId,
      (client) => client.query(
        `SELECT t.id, t.min_capacity, t.max_capacity
         FROM reservation_tables rt
         JOIN restaurant_tables t ON t.id = rt.table_id
         WHERE rt.reservation_id = $1`,
        [rlsReservationId],
      ),
    );
    expect(assignedTables.rows).toHaveLength(1);
    expect(assignedTables.rows[0]).toMatchObject({
      min_capacity: 1,
      max_capacity: 4,
    });
    const reseated = await store.updateReservationForStaff(
      rlsOwnerId,
      rlsReservationId,
      {
        status: "seated",
        reason: "Guest arrived",
        expectedRevision: 1,
      },
    );
    expect(reseated).toMatchObject({ status: "seated", revision: 2 });
    await expect(store.updateReservationForStaff(
      rlsOwnerId,
      rlsReservationId,
      {
        status: "confirmed",
        reason: "Invalid backwards transition",
        expectedRevision: 2,
      },
    )).rejects.toMatchObject({ statusCode: 409 });
  });

  it("returns floor plan geometry with selectable single tables and no guest data", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${reservationDate}&time=12%3A00&partySize=2`,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.floorPlan.tables.map((table: { name: string }) => table.name)).toEqual(
      expect.arrayContaining(["T1", "T2"]),
    );
    const t1 = body.floorPlan.tables.find((table: { name: string }) => table.name === "T1");
    expect(t1).toMatchObject({ shape: "square", x: 0.1, y: 0.1, width: 0.2, height: 0.2 });
    expect(t1.tableSetId).toEqual(expect.any(String));
    expect(JSON.stringify(body.floorPlan)).not.toMatch(/guest|phone|email/i);
  });

  it("reports table restrictions and permits only complete available combinations", async () => {
    const combinationId = randomUUID();
    const blockId = randomUUID();
    const closureId = randomUUID();
    await pool.query(
      `INSERT INTO table_combinations (id, dining_area_id, name)
       SELECT $1, dining_area_id, 'Test pair' FROM restaurant_tables WHERE id = $2`,
      [combinationId, rlsTableId],
    );
    await pool.query(
      `INSERT INTO table_combination_members (combination_id, table_id)
       VALUES ($1, $2), ($1, $3)`,
      [combinationId, rlsTableId, rlsSecondTableId],
    );
    await pool.query(
      "UPDATE availability_rules SET maximum_party_size = 5 WHERE restaurant_id = $1",
      [restaurantId],
    );
    const availability = async (partySize: number) => {
      const response = await fetch(
        `${baseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${reservationDate}&time=12%3A00&partySize=${partySize}`,
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    try {
      let body = await availability(5);
      expect(body.tableSets).toEqual([
        expect.objectContaining({ id: combinationId, tableIds: expect.arrayContaining([rlsTableId, rlsSecondTableId]) }),
      ]);
      expect(body.floorPlan.tables).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: rlsTableId, status: "available", tableSetId: null }),
        expect.objectContaining({ id: rlsSecondTableId, status: "available", tableSetId: null }),
      ]));

      await pool.query(
        `INSERT INTO table_blocks (id, table_id, starts_at, ends_at, reason, created_by)
         VALUES ($1, $2, ($3::date + time '12:00') AT TIME ZONE 'Europe/Rome',
                 ($3::date + time '13:00') AT TIME ZONE 'Europe/Rome', 'test', 'test')`,
        [blockId, rlsTableId, reservationDate],
      );
      body = await availability(5);
      expect(body.available).toBe(false);
      expect(body.floorPlan.tables).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: rlsTableId, status: "blocked" }),
        expect.objectContaining({ id: rlsSecondTableId, status: "unsuitable" }),
      ]));
      await pool.query("DELETE FROM table_blocks WHERE id = $1", [blockId]);

      await pool.query(
        `INSERT INTO closures (id, restaurant_id, table_id, starts_at, ends_at, reason)
         VALUES ($1, $2, $3, ($4::date + time '12:00') AT TIME ZONE 'Europe/Rome',
                 ($4::date + time '13:00') AT TIME ZONE 'Europe/Rome', 'test')`,
        [closureId, restaurantId, rlsTableId, reservationDate],
      );
      body = await availability(2);
      expect(body.floorPlan.tables).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: rlsTableId, status: "closed" }),
      ]));
      await pool.query("DELETE FROM closures WHERE id = $1", [closureId]);
      await pool.query("UPDATE restaurant_tables SET online_bookable = false WHERE id = $1", [rlsTableId]);
      body = await availability(2);
      expect(body.floorPlan.tables).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: rlsTableId, status: "not_bookable" }),
      ]));
      expect(body.tableSets.every((set: { tableIds: string[] }) => !set.tableIds.includes(rlsTableId))).toBe(true);
    } finally {
      await pool.query("DELETE FROM table_blocks WHERE id = $1", [blockId]);
      await pool.query("DELETE FROM closures WHERE id = $1", [closureId]);
      await pool.query("UPDATE restaurant_tables SET online_bookable = true WHERE id = $1", [rlsTableId]);
      await pool.query("DELETE FROM table_combinations WHERE id = $1", [combinationId]);
      await pool.query("UPDATE availability_rules SET maximum_party_size = 4 WHERE restaurant_id = $1", [restaurantId]);
    }
  });

  it("allows availability-only preview while booking is disabled and rejects writes", async () => {
    await pool.query(
      "UPDATE availability_rules SET online_booking_enabled = false WHERE restaurant_id = $1",
      [restaurantId],
    );

    try {
      const previewAvailability = await fetch(
        `${previewBaseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${reservationDate}&time=12%3A00&partySize=2`,
      );
      expect(previewAvailability.status).toBe(200);
      expect((await previewAvailability.json()).available).toBe(true);

      const normalAvailability = await fetch(
        `${baseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${reservationDate}&time=12%3A00&partySize=2`,
      );
      expect(normalAvailability.status).toBe(404);

      const hold = await fetch(
        `${previewBaseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `preview-${randomUUID()}`,
          },
          body: JSON.stringify({
            date: reservationDate,
            time: "12:00",
            partySize: 2,
            allocationMode: "restaurant_assigned",
          }),
        },
      );
      expect(hold.status).toBe(503);
    } finally {
      await pool.query(
        "UPDATE availability_rules SET online_booking_enabled = true WHERE restaurant_id = $1",
        [restaurantId],
      );
    }
  });

  it("holds, confirms idempotently, recovers, cancels, and expires holds in PostgreSQL", async () => {
    const holdRequest = {
      date: reservationDate,
      time: "12:00",
      partySize: 2,
      allocationMode: "restaurant_assigned",
    };
    await pool.query(
      `UPDATE restaurant_content
       SET client_data = jsonb_set(
         client_data,
         '{reservations,privacyNoticeUrl}',
         'null'::jsonb
       )
       WHERE restaurant_id = $1`,
      [restaurantId],
    );
    const missingLegalDocumentHold = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `missing-docs-${randomUUID()}`,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(missingLegalDocumentHold.status).toBe(503);
    await pool.query(
      `UPDATE restaurant_content SET client_data = $2::jsonb
       WHERE restaurant_id = $1`,
      [restaurantId, JSON.stringify({
        ...legalClientData,
        id: restaurantId,
      })],
    );

    const springGap = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${nextLastSundayOfMonth(2)}&time=02%3A30&partySize=2`,
    );
    expect(springGap.status).toBe(404);
    const autumnFold = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/availability?date=${nextLastSundayOfMonth(9)}&time=02%3A30&partySize=2`,
    );
    expect(autumnFold.status).toBe(200);
    expect((await autumnFold.json()).available).toBe(true);

    const hold = await fetch(`${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": holdKey,
      },
      body: JSON.stringify(holdRequest),
    });
    expect(hold.status).toBe(201);
    const holdBody = await hold.json() as { holdToken: string; tableNames: string[] };
    expect(holdBody.tableNames).toHaveLength(1);
    expect(["T1", "T2"]).toContain(holdBody.tableNames[0]);

    const replayedHold = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": holdKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(replayedHold.status).toBe(200);
    expect((await replayedHold.json()).holdToken).toBe(holdBody.holdToken);

    const mismatchedReplay = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": holdKey,
        },
        body: JSON.stringify({ ...holdRequest, partySize: 3 }),
      },
    );
    expect(mismatchedReplay.status).toBe(409);

    const confirmationRequest = {
      holdToken: holdBody.holdToken,
      bookingTermsVersion: "test-terms-v1",
      privacyNoticeVersion: "test-privacy-v1",
      guest: { name: "Ada Lovelace", phone: "+39 333 1234567", notes: "Window" },
      acceptTerms: true,
      acceptPrivacy: true,
      marketingConsent: false,
    };
    const staleLegalVersion = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...confirmationRequest,
        bookingTermsVersion: "stale-terms-v0",
      }),
    });
    expect(staleLegalVersion.status).toBe(412);

    const firstConfirmation = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmationRequest),
    });
    expect(firstConfirmation.status).toBe(200);
    const confirmationBody = await firstConfirmation.json() as {
      confirmationCode: string;
    };

    const repeatedHold = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": holdKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(repeatedHold.status).toBe(200);

    const repeatedConfirmation = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmationRequest),
    });
    expect(repeatedConfirmation.status).toBe(200);
    expect((await repeatedConfirmation.json()).confirmationCode).toBe(
      confirmationBody.confirmationCode,
    );

    const recovered = await fetch(
      `${baseUrl}/api/v1/reservations/${confirmationBody.confirmationCode}`,
    );
    expect(recovered.status).toBe(200);
    const recoveredBody = await recovered.json();
    expect(recoveredBody.status).toBe("confirmed");
    expect(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(recoveredBody.startsAt))).toBe("12:00");
    const reservationRevision = recovered.headers.get("etag");
    expect(reservationRevision).toMatch(/^"\d+"$/);

    const modificationUrl =
      `${baseUrl}/api/v1/reservations/${confirmationBody.confirmationCode}`;
    const modificationHeaders = {
      "Content-Type": "application/json",
      "Idempotency-Key": `modify-${randomUUID()}`,
      "If-Match": reservationRevision as string,
    };
    const modificationBody = {
      date: reservationDate,
      time: "12:30",
      partySize: 2,
    };
    const modified = await fetch(modificationUrl, {
      method: "PATCH",
      headers: modificationHeaders,
      body: JSON.stringify(modificationBody),
    });
    expect(modified.status).toBe(200);
    expect(await modified.json()).toMatchObject({
      status: "confirmed",
      partySize: 2,
    });
    const replayedModification = await fetch(modificationUrl, {
      method: "PATCH",
      headers: modificationHeaders,
      body: JSON.stringify(modificationBody),
    });
    expect(replayedModification.status).toBe(200);
    expect(await replayedModification.json()).toMatchObject({
      status: "confirmed",
      partySize: 2,
    });
    const mismatchedModificationReplay = await fetch(modificationUrl, {
      method: "PATCH",
      headers: modificationHeaders,
      body: JSON.stringify({ ...modificationBody, partySize: 3 }),
    });
    expect(mismatchedModificationReplay.status).toBe(409);
    const staleModification = await fetch(modificationUrl, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `stale-${randomUUID()}`,
        "If-Match": reservationRevision as string,
      },
      body: JSON.stringify({ ...modificationBody, time: "13:00" }),
    });
    expect(staleModification.status).toBe(412);

    const cancellationUrl =
      `${baseUrl}/api/v1/reservations/${confirmationBody.confirmationCode}/cancellation`;
    const cancellation = await fetch(cancellationUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Plans changed" }),
    });
    expect(cancellation.status).toBe(200);
    const repeatedCancellation = await fetch(cancellationUrl, { method: "POST" });
    expect(repeatedCancellation.status).toBe(409);

    const competingHolds = await Promise.all(
      [randomUUID(), randomUUID()].map((key) =>
        fetch(`${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(holdRequest),
        })
      ),
    );
    expect(competingHolds.map((response) => response.status).sort()).toEqual([201, 409]);
    const winningHold = competingHolds.find((response) => response.status === 201);
    if (!winningHold) {
      throw new Error("Expected one competing hold to acquire the table");
    }
    const winningHoldBody = await winningHold.json() as { holdToken: string };
    const cleanupHold = await fetch(`${baseUrl}/api/v1/reservation-holds/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holdToken: winningHoldBody.holdToken }),
    });
    expect(cleanupHold.status).toBe(200);

    const holdToRelease = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": releaseHoldKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(holdToRelease.status).toBe(201);
    const releasableHold = await holdToRelease.json() as { holdToken: string };
    const releaseUrl =
      `${baseUrl}/api/v1/reservation-holds/release`;
    const releaseRequest = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holdToken: releasableHold.holdToken }),
    };
    const released = await fetch(releaseUrl, releaseRequest);
    expect(released.status).toBe(200);
    expect(await released.json()).toEqual({ status: "cancelled_by_guest" });
    const repeatedRelease = await fetch(releaseUrl, releaseRequest);
    expect(repeatedRelease.status).toBe(200);
    expect(await repeatedRelease.json()).toEqual({ status: "cancelled_by_guest" });

    const expiredHold = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": expiredHoldKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(expiredHold.status).toBe(201);
    const expiredHoldBody = await expiredHold.json() as { holdToken: string };
    await pool.query(
      `UPDATE reservations SET hold_expires_at = now() - interval '1 minute'
       WHERE restaurant_id = $1 AND idempotency_key = $2`,
      [restaurantId, expiredHoldKey],
    );

    const expiredConfirmation = await fetch(`${baseUrl}/api/v1/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...confirmationRequest, holdToken: expiredHoldBody.holdToken }),
    });
    expect(expiredConfirmation.status).toBe(410);
    const repeatedExpiredConfirmation = await fetch(
      `${baseUrl}/api/v1/reservations`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...confirmationRequest,
          holdToken: expiredHoldBody.holdToken,
        }),
      },
    );
    expect(repeatedExpiredConfirmation.status).toBe(410);
    const expiredReplay = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": expiredHoldKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(expiredReplay.status).toBe(409);

    const expiringRelease = await fetch(
      `${baseUrl}/api/v1/restaurants/${restaurantId}/reservation-holds`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": expiredReleaseHoldKey,
        },
        body: JSON.stringify(holdRequest),
      },
    );
    expect(expiringRelease.status).toBe(201);
    const expiringReleaseBody = await expiringRelease.json() as {
      holdToken: string;
    };
    await pool.query(
      `UPDATE reservations SET hold_expires_at = now() - interval '1 minute'
       WHERE restaurant_id = $1 AND idempotency_key = $2`,
      [restaurantId, expiredReleaseHoldKey],
    );
    const expiredRelease = await fetch(
      `${baseUrl}/api/v1/reservation-holds/release`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ holdToken: expiringReleaseBody.holdToken }),
      },
    );
    expect(expiredRelease.status).toBe(410);
    const repeatedExpiredRelease = await fetch(
      `${baseUrl}/api/v1/reservation-holds/release`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ holdToken: expiringReleaseBody.holdToken }),
      },
    );
    expect(repeatedExpiredRelease.status).toBe(410);
  }, 30_000);
});
