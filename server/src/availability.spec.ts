import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { expect, it, vi } from "vitest";

import { findAvailability } from "./availability";

function result<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
}

it("reports availability reasons without offering restricted or occupied tables", async () => {
  const pool = new Pool();
  const startsAt = new Date("2099-12-31T19:00:00Z");
  const endsAt = new Date("2099-12-31T20:00:00Z");
  const now = new Date("2099-12-31T18:00:00Z");
  const table = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, min_capacity: 1, standard_capacity: 2, max_capacity: 4,
    online_bookable: true, area_online_bookable: true, closed: false,
    dining_area_id: "area", area_name: "Sala", shape: "square",
    x: "0.1", y: "0.2", width: "0.2", height: "0.2", rotation: 0,
    ...extra,
  });
  const query = vi.spyOn(pool, "query");
  query.mockResolvedValueOnce(result([{
    starts_at: startsAt, ends_at: endsAt, duration_minutes: 60, cleanup_minutes: 0,
    hold_minutes: 5, maximum_party_size: 10, booking_terms_version: "v1",
    privacy_notice_version: "v1", cancellation_notice_minutes: null,
  }]));
  query.mockResolvedValueOnce(result([
    table("t1"), table("t2"), table("blocked"), table("occupied"), table("held"),
    table("closed", { closed: true }), table("offline", { online_bookable: false }),
    table("unsuitable"), table("expired", { max_capacity: 6 }),
  ]));
  query.mockResolvedValueOnce(result([
    { table_id: "blocked", starts_at: startsAt, ends_at: endsAt, status: "blocked", hold_expires_at: null },
    { table_id: "occupied", starts_at: startsAt, ends_at: endsAt, status: "confirmed", hold_expires_at: null },
    { table_id: "held", starts_at: startsAt, ends_at: endsAt, status: "holding", hold_expires_at: new Date("2099-12-31T18:05:00Z") },
    { table_id: "expired", starts_at: startsAt, ends_at: endsAt, status: "holding", hold_expires_at: new Date("2099-12-31T17:00:00Z") },
  ]));
  query.mockResolvedValueOnce(result([{ id: "pair", table_ids: ["t1", "t2"] }]));

  const availability = await findAvailability(
    pool, { restaurantId: "demo", date: "2099-12-31", time: "20:00", partySize: 5 }, now,
  );
  expect(availability.tableSets.map((set) => set.id)).toEqual(["expired", "pair"]);
  const statuses = Object.fromEntries(availability.floorPlan.tables.map((row) => [row.id, row.status]));
  expect(statuses).toEqual({
    t1: "available", t2: "available", blocked: "blocked", occupied: "occupied", held: "held",
    closed: "closed", offline: "not_bookable", unsuitable: "unsuitable", expired: "available",
  });
  expect(availability.floorPlan.tables.find((row) => row.id === "t1")?.tableSetId).toBeNull();
  expect(availability.floorPlan.tables.find((row) => row.id === "expired")?.tableSetId).toBe("expired");
  expect(JSON.stringify(availability.floorPlan)).not.toMatch(/guest|phone|email/i);
});
