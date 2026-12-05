import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";

import { createTenantStore } from "./tenant-database";

describe("floor plan tenant store", () => {
  const owner = "c84c21a7-bca6-481a-bffd-469db59d18b7";
  const areaId = "52fdfc07-2182-454f-963f-5f0f9a621d72";
  const tableId = "f9c10b1e-e664-4c7f-9f2b-6e16d8d344a0";
  const foreignId = "2981d35f-0076-40d1-92d4-0b72211379f2";

  function fixture() {
    let manager = true;
    let failTable = false;
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("FROM restaurant_memberships")) return { rows: manager ? [{}] : [], rowCount: manager ? 1 : 0 };
      if (sql.includes("FROM dining_areas") && sql.includes("ORDER BY id")) {
        return { rows: [{ id: areaId, name: "Sala", online_bookable: true }], rowCount: 1 };
      }
      if (sql.includes("FROM restaurant_tables t JOIN dining_areas")) {
        return { rows: [{
          id: tableId, dining_area_id: areaId, name: "A1", shape: "square",
          x: "0.10000", y: "0.10000", width: "0.20000", height: "0.20000",
          rotation: 0, min_capacity: 1, standard_capacity: 2, max_capacity: 4,
          combinable: false, online_bookable: true, active: true,
        }], rowCount: 1 };
      }
      if (sql.includes("UPDATE restaurant_tables") && failTable) throw { code: "23505" };
      return { rows: [], rowCount: 1 };
    });
    const release = vi.fn();
    const pool = { connect: async () => ({ query, release }) } as unknown as Pool;
    return {
      store: createTenantStore(pool), query, release,
      setManager: (value: boolean) => { manager = value; },
      setFailTable: (value: boolean) => { failTable = value; },
    };
  }

  it("denies staff and foreign tenant IDs without writes", async () => {
    const f = fixture();
    f.setManager(false);
    expect(await f.store.getFloorPlan!(owner, "one")).toBeNull();
    expect(f.query.mock.calls.some(([sql]) => sql.startsWith("SELECT pg_advisory"))).toBe(false);
    f.setManager(true);
    const plan = (await f.store.getFloorPlan!(owner, "one"))!;
    const spoof = structuredClone(plan);
    spoof.areas[0].tables[0].id = foreignId;
    f.query.mockClear();
    await expect(f.store.saveFloorPlan!(owner, "one", spoof)).rejects.toMatchObject({ statusCode: 400 });
    expect(f.query.mock.calls.some(([sql]) => sql.startsWith("UPDATE ") || sql.startsWith("INSERT "))).toBe(false);
    expect(f.query.mock.calls.some(([sql]) => sql === "ROLLBACK")).toBe(true);
  });

  it("uses a version check, scopes updates and rolls back an unsuccessful save", async () => {
    const f = fixture();
    const plan = (await f.store.getFloorPlan!(owner, "one"))!;
    f.query.mockClear();
    await f.store.saveFloorPlan!(owner, "one", plan);
    const tableUpdate = f.query.mock.calls.find(([sql]) => sql.startsWith("UPDATE restaurant_tables"));
    expect(tableUpdate?.[0]).toContain("a.restaurant_id = $16");
    expect(tableUpdate?.[1]?.slice(-2)).toEqual([tableId, "one"]);
    expect(f.query.mock.calls.some(([sql]) => sql.startsWith("DELETE"))).toBe(false);
    expect(f.query.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(true);

    f.query.mockClear();
    await expect(f.store.saveFloorPlan!(owner, "one", { ...plan, version: "b".repeat(64) }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(f.query.mock.calls.some(([sql]) => sql.startsWith("UPDATE "))).toBe(false);

    f.setFailTable(true);
    f.query.mockClear();
    await expect(f.store.saveFloorPlan!(owner, "one", plan)).rejects.toMatchObject({ statusCode: 409 });
    expect(f.query.mock.calls.some(([sql]) => sql === "ROLLBACK")).toBe(true);
    expect(f.query.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(false);
    expect(f.release).toHaveBeenCalled();
  });
});
