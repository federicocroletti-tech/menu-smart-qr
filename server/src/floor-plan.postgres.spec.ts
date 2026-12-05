import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTenantStore, withAuthenticatedUser } from "./tenant-database";

const databaseUrl = process.env["RESERVATION_TEST_DATABASE_URL"];
if (databaseUrl) {
  const host = new URL(databaseUrl).hostname.toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host) && !host.endsWith(".neon.tech")) {
    throw new Error("Floor plan integration tests require a local PostgreSQL or Neon test host");
  }
}

describe.skipIf(!databaseUrl)("floor plan PostgreSQL integration", () => {
  const restaurantId = `floor-plan-test-${randomUUID()}`;
  const foreignRestaurantId = `floor-plan-other-${randomUUID()}`;
  const ownerId = randomUUID();
  const staffId = randomUUID();
  const areaId = randomUUID();
  const foreignAreaId = randomUUID();
  const tableId = randomUUID();
  const otherTableId = randomUUID();
  const foreignTableId = randomUUID();
  const reservationId = randomUUID();
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, max: 5 });
    await pool.query(
      `INSERT INTO restaurants (id, name, time_zone) VALUES
       ($1, 'Floor plan test', 'Europe/Rome'), ($2, 'Other test', 'Europe/Rome')`,
      [restaurantId, foreignRestaurantId],
    );
    await pool.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [ownerId, staffId]);
    await pool.query(
      `INSERT INTO restaurant_memberships (user_id, restaurant_id, role)
       VALUES ($1, $2, 'owner'), ($3, $2, 'staff'), ($3, $4, 'owner')`,
      [ownerId, restaurantId, staffId, foreignRestaurantId],
    );
    await pool.query(
      `INSERT INTO dining_areas (id, restaurant_id, name) VALUES
       ($1, $2, 'Sala'), ($3, $4, 'Foreign')`,
      [areaId, restaurantId, foreignAreaId, foreignRestaurantId],
    );
    await pool.query(
      `INSERT INTO restaurant_tables
        (id, dining_area_id, name, shape, x, y, width, height,
         min_capacity, standard_capacity, max_capacity, features)
       VALUES ($1, $4, 'T1', 'square', 0.1, 0.1, 0.2, 0.2, 1, 2, 4, '["window"]'),
              ($2, $4, 'T2', 'square', 0.3, 0.1, 0.2, 0.2, 1, 2, 4, '[]'),
              ($3, $5, 'Foreign', 'square', 0.1, 0.1, 0.2, 0.2, 1, 2, 4, '[]')`,
      [tableId, otherTableId, foreignTableId, areaId, foreignAreaId],
    );
    await pool.query(
      `INSERT INTO reservations
        (id, restaurant_id, status, allocation_mode, party_size_initial,
         party_size_current, starts_at, ends_at)
       VALUES ($1, $2, 'confirmed', 'restaurant_assigned', 2, 2, now(), now() + interval '1 hour')`,
      [reservationId, restaurantId],
    );
    await pool.query(
      `INSERT INTO reservation_tables (reservation_id, table_id, status, starts_at, ends_at)
       SELECT id, $2, status, starts_at, ends_at FROM reservations WHERE id = $1`,
      [reservationId, tableId],
    );
  }, 30_000);

  afterAll(async () => {
    if (!pool) return;
    await pool.query("DELETE FROM reservation_tables WHERE reservation_id = $1", [reservationId]);
    await pool.query("DELETE FROM reservations WHERE id = $1", [reservationId]);
    await pool.query(
      `DELETE FROM restaurant_tables WHERE dining_area_id IN
       (SELECT id FROM dining_areas WHERE restaurant_id = ANY($1::text[]))`,
      [[restaurantId, foreignRestaurantId]],
    );
    await pool.query("DELETE FROM dining_areas WHERE restaurant_id = ANY($1::text[])", [[restaurantId, foreignRestaurantId]]);
    await pool.query("DELETE FROM restaurant_memberships WHERE user_id = ANY($1::uuid[])", [[ownerId, staffId]]);
    await pool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[ownerId, staffId]]);
    await pool.query("DELETE FROM restaurants WHERE id = ANY($1::text[])", [[restaurantId, foreignRestaurantId]]);
    await pool.end();
  });

  it("isolates tenants, preserves reservations and rolls back conflicting edits", async () => {
    const store = createTenantStore(pool);
    const original = (await store.getFloorPlan!(ownerId, restaurantId))!;
    expect(await store.getFloorPlan!(staffId, restaurantId)).toBeNull();
    expect(await store.saveFloorPlan!(staffId, restaurantId, original)).toBeNull();
    await expect(withAuthenticatedUser(pool, staffId, (client) => client.query(
      "INSERT INTO dining_areas (restaurant_id, name) VALUES ($1, 'Denied')", [restaurantId],
    ))).rejects.toMatchObject({ code: "42501" });

    const input = structuredClone(original);
    const area = input.areas.find((item) => item.id === areaId)!;
    area.tables = area.tables.filter((table) => table.id === tableId);
    area.tables[0].x = 0.15;
    area.tables[0].active = false;
    input.areas.push({
      name: "New area", onlineBookable: false, tables: [{
        name: "New table", shape: "round", x: 0, y: 0, width: 0.2, height: 0.2,
        rotation: 30, minCapacity: 1, standardCapacity: 2, maxCapacity: 3,
        combinable: false, onlineBookable: false, active: true,
      }],
    });
    const saved = (await store.saveFloorPlan!(ownerId, restaurantId, input))!;
    expect(saved.areas.find((item) => item.id === areaId)!.tables.map((table) => table.id)).toContain(otherTableId);
    expect(saved.areas.find((item) => item.name === "New area")!.tables[0].id).toBeTruthy();
    const retained = await pool.query<{ features: unknown; assigned: boolean }>(
      `SELECT t.features, EXISTS (SELECT 1 FROM reservation_tables rt
       WHERE rt.table_id = t.id AND rt.reservation_id = $2) AS assigned
       FROM restaurant_tables t WHERE t.id = $1`,
      [tableId, reservationId],
    );
    expect(retained.rows[0]).toEqual({ features: ["window"], assigned: true });
    await expect(store.saveFloorPlan!(ownerId, restaurantId, input)).rejects.toMatchObject({ statusCode: 409 });
    const spoofed = structuredClone(saved);
    spoofed.areas.find((item) => item.id === areaId)!.tables[0].id = foreignTableId;
    await expect(store.saveFloorPlan!(ownerId, restaurantId, spoofed)).rejects.toMatchObject({ statusCode: 400 });
    const duplicate = structuredClone(saved);
    const duplicateArea = duplicate.areas.find((item) => item.id === areaId)!;
    duplicateArea.name = "Should roll back";
    duplicateArea.tables.find((table) => table.id === tableId)!.name = "T2";
    await expect(store.saveFloorPlan!(ownerId, restaurantId, duplicate)).rejects.toMatchObject({ statusCode: 409 });
    expect(await store.getFloorPlan!(ownerId, restaurantId)).toEqual(saved);
    const foreign = await pool.query<{ name: string }>("SELECT name FROM restaurant_tables WHERE id = $1", [foreignTableId]);
    expect(foreign.rows[0].name).toBe("Foreign");
  });
});
