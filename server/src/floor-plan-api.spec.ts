import { once } from "node:events";
import type { Server } from "node:http";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "./app";
import type { AccessTokenVerifier } from "./auth";
import type { RestaurantContentStore } from "./content-database";
import { TenantStoreError, type AdminFloorPlan, type TenantStore } from "./tenant-database";

describe("admin floor plan API", () => {
  const owner = "c84c21a7-bca6-481a-bffd-469db59d18b7";
  const staff = "f9c10b1e-e664-4c7f-9f2b-6e16d8d344a0";
  const verifier: AccessTokenVerifier = {
    async verify(token) {
      return token === "owner" ? { id: owner } : token === "staff" ? { id: staff } : null;
    },
  };
  const plan: AdminFloorPlan = {
    version: "a".repeat(64),
    areas: [{
      id: "c84c21a7-bca6-481a-bffd-469db59d18b7",
      name: "Sala", onlineBookable: true,
      tables: [{
        id: "f9c10b1e-e664-4c7f-9f2b-6e16d8d344a0",
        name: "A1", shape: "square", x: 0.1, y: 0.2, width: 0.2, height: 0.2,
        rotation: 0, minCapacity: 1, standardCapacity: 2, maxCapacity: 4,
        combinable: false, onlineBookable: true, active: true,
      }],
    }],
  };
  const getFloorPlan = vi.fn(async (userId: string, restaurantId: string) =>
    userId === owner && restaurantId === "one" ? plan : null);
  const saveFloorPlan = vi.fn(async (userId: string, restaurantId: string, input: AdminFloorPlan) => {
    if (userId !== owner || restaurantId !== "one") return null;
    if (input.version !== plan.version) throw new TenantStoreError(409, "Floor plan changed");
    return input;
  });
  let server: Server;
  let url: string;

  beforeAll(async () => {
    server = createApp(
      {} as Pool, verifier, { getFloorPlan, saveFloorPlan } as unknown as TenantStore,
      {} as RestaurantContentStore,
    ).listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test address");
    url = `http://127.0.0.1:${address.port}/api/v1/admin/restaurants/one/floor-plan`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  function put(body: unknown, token = "owner", target = url): Promise<Response> {
    return fetch(target, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("requires authentication and confines reads and writes to a tenant manager", async () => {
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: "Bearer bad" } })).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: "Bearer staff" } })).status).toBe(404);
    expect((await put(plan, "staff")).status).toBe(404);
    expect((await put(plan, "owner", url.replace("/one/", "/other/"))).status).toBe(404);
    const response = await fetch(url, { headers: { Authorization: "Bearer owner" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(plan);
  });

  it("saves normalized input and rejects stale versions", async () => {
    const input = structuredClone(plan);
    input.areas[0].name = "  Sala  ";
    expect((await put(input)).status).toBe(200);
    expect(saveFloorPlan).toHaveBeenLastCalledWith(owner, "one", plan);
    expect((await put({ ...plan, version: "b".repeat(64) })).status).toBe(409);
  });

  it("rejects malformed, duplicate and out-of-bounds geometry before writing", async () => {
    const invalid: unknown[] = [];
    for (const change of [
      { x: 0.9 }, { width: 0 }, { y: -0.1 }, { x: 0.123456 },
      { rotation: 360 }, { minCapacity: 3 }, { maxCapacity: 101 }, { shape: "triangle" },
      { active: "true" }, { extra: true },
    ]) {
      const body = structuredClone(plan);
      Object.assign(body.areas[0].tables[0], change);
      invalid.push(body);
    }
    const duplicate = structuredClone(plan);
    duplicate.areas[0].tables.push({ ...duplicate.areas[0].tables[0] });
    invalid.push(duplicate, { ...plan, version: "invalid" }, { ...plan, extra: true });
    const count = saveFloorPlan.mock.calls.length;
    for (const body of invalid) expect((await put(body)).status).toBe(400);
    expect(saveFloorPlan).toHaveBeenCalledTimes(count);
  });
});
