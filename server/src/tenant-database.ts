import type { Pool, PoolClient, QueryResultRow } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";

import {
  canTransitionReservation,
  reservationStatuses,
  type ReservationStatus,
} from "./domain/reservations";
import { lockReservationTables } from "./reservation-table-lock";

export const restaurantMemberRoleSchema = z.enum(["owner", "admin", "staff"]);
export type RestaurantMemberRole = z.infer<typeof restaurantMemberRoleSchema>;

const reservationStatusSchema = z.enum(reservationStatuses);

export interface RestaurantMembership {
  restaurantId: string;
  name: string;
  timeZone: string;
  role: RestaurantMemberRole;
}

export interface ReservationListFilters {
  date: string;
  status?: ReservationStatus;
  limit: number;
  offset: number;
}

export interface RestaurantReservation {
  id: string;
  status: ReservationStatus;
  revision: number;
  startsAt: Date;
  endsAt: Date;
  partySize: number;
  guestName: string | null;
  guestPhone: string | null;
  tables: string[];
}

export interface ReservationPage {
  reservations: RestaurantReservation[];
  hasMore: boolean;
}

export interface StaffReservationInput {
  startsAt: Date;
  endsAt: Date;
  partySize: number;
  tableIds: string[];
  guest: { name: string; phone: string; email?: string };
  reason: string;
  idempotencyKey: string;
}

export interface StaffReservationUpdate {
  status?: ReservationStatus;
  startsAt?: Date;
  endsAt?: Date;
  partySize?: number;
  tableIds?: string[];
  reason: string;
  expectedRevision: number;
}

export interface RestaurantTableRecord {
  id: string;
  name: string;
  minCapacity: number;
  standardCapacity: number;
  maxCapacity: number;
}

export interface FloorPlanTable {
  id?: string;
  name: string;
  shape: "rectangular" | "square" | "round";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  minCapacity: number;
  standardCapacity: number;
  maxCapacity: number;
  combinable: boolean;
  onlineBookable: boolean;
  active: boolean;
}

export interface FloorPlanArea {
  id?: string;
  name: string;
  onlineBookable: boolean;
  tables: FloorPlanTable[];
}

export interface AdminFloorPlan {
  version: string;
  areas: FloorPlanArea[];
}

export interface AvailabilityRuleUpdate {
  holdMinutes: number;
  maximumPartySize: number;
  onlineBookingEnabled: boolean;
  cancellationNoticeMinutes: number | null;
}

export interface AvailabilityExceptionInput {
  date: string;
  closed: boolean;
  opensAt?: string;
  closesAt?: string;
  reason: string;
}

export interface AvailabilityRuleRecord extends AvailabilityRuleUpdate {
  bookingTermsVersion: string;
  privacyNoticeVersion: string;
}

export interface AvailabilityExceptionRecord extends AvailabilityExceptionInput {
  id: string;
}

export interface TableBlockRecord {
  id: string;
  tableId: string;
  tableName: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
}

export interface EditableTenantContent {
  revision: number;
  status: "draft" | "published" | "archived";
  clientData: Record<string, unknown>;
  allergens: unknown[];
  menuIndex: Record<string, unknown>;
  menuCategories: Record<string, unknown>;
}

export interface TenantMembershipRecord {
  userId: string;
  role: RestaurantMemberRole;
}

export class TenantStoreError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

export interface TenantStore {
  listRestaurantsForUser(userId: string): Promise<RestaurantMembership[]>;
  canManageRestaurant(userId: string, restaurantId: string): Promise<boolean>;
  getAvailabilityRules(
    userId: string,
    restaurantId: string,
  ): Promise<AvailabilityRuleRecord | null>;
  listAvailabilityExceptions(
    userId: string,
    restaurantId: string,
    fromDate: string,
    toDate: string,
  ): Promise<AvailabilityExceptionRecord[] | null>;
  listTableBlocks(
    userId: string,
    restaurantId: string,
    fromDate: string,
    toDate: string,
  ): Promise<TableBlockRecord[] | null>;
  listReservationsForRestaurant(
    userId: string,
    restaurantId: string,
    filters: ReservationListFilters,
  ): Promise<ReservationPage | null>;
  listRestaurantTables(
    userId: string,
    restaurantId: string,
  ): Promise<RestaurantTableRecord[] | null>;
  getFloorPlan?(userId: string, restaurantId: string): Promise<AdminFloorPlan | null>;
  saveFloorPlan?(
    userId: string,
    restaurantId: string,
    plan: AdminFloorPlan,
  ): Promise<AdminFloorPlan | null>;
  createStaffReservation(
    userId: string,
    restaurantId: string,
    input: StaffReservationInput,
  ): Promise<{ id: string; status: ReservationStatus; reused: boolean } | null>;
  updateReservationForStaff(
    userId: string,
    reservationId: string,
    input: StaffReservationUpdate,
  ): Promise<{ restaurantId: string; status: ReservationStatus; revision: number } | null>;
  createTableBlock(
    userId: string,
    restaurantId: string,
    tableId: string,
    startsAt: Date,
    endsAt: Date,
    reason: string,
  ): Promise<{ id: string } | null>;
  deleteTableBlock(userId: string, restaurantId: string, blockId: string): Promise<boolean>;
  updateAvailabilityRules(
    userId: string,
    restaurantId: string,
    input: AvailabilityRuleUpdate,
  ): Promise<boolean>;
  upsertAvailabilityException(
    userId: string,
    restaurantId: string,
    input: AvailabilityExceptionInput,
  ): Promise<{ id: string } | null>;
  deleteAvailabilityException(
    userId: string,
    restaurantId: string,
    exceptionId: string,
  ): Promise<boolean>;
  listNotifications(
    userId: string,
    restaurantId: string,
    limit: number,
  ): Promise<Array<{ id: string; eventType: string; status: string; createdAt: Date }> | null>;
  exportReservations(
    userId: string,
    restaurantId: string,
    fromDate: string,
    toDate: string,
  ): Promise<RestaurantReservation[] | null>;
  getEditableContent?(
    userId: string,
    restaurantId: string,
  ): Promise<EditableTenantContent | null>;
  saveEditableContent?(
    userId: string,
    restaurantId: string,
    content: Omit<EditableTenantContent, "revision" | "status">,
  ): Promise<{ revision: number } | null>;
  publishEditableContent?(
    userId: string,
    restaurantId: string,
    revision: number,
  ): Promise<{ revision: number } | null>;
  listMemberships?(
    userId: string,
    restaurantId: string,
  ): Promise<TenantMembershipRecord[] | null>;
  upsertMembership?(
    actorUserId: string,
    restaurantId: string,
    targetUserId: string,
    role: RestaurantMemberRole,
    reason: string,
  ): Promise<boolean>;
  removeMembership?(
    actorUserId: string,
    restaurantId: string,
    targetUserId: string,
    reason: string,
  ): Promise<boolean>;
}

interface MembershipRow extends QueryResultRow {
  restaurant_id: string;
  name: string;
  time_zone: string;
  role: string;
}

interface ReservationRow extends QueryResultRow {
  id: string;
  status: string;
  starts_at: Date;
  ends_at: Date;
  party_size_current: number;
  revision: number;
  guest_name: string | null;
  guest_phone: string | null;
  table_names: string[] | null;
  table_ids: string[] | null;
}

const userIdSchema = z.string().uuid();

export async function withAuthenticatedUser<T>(
  pool: Pool,
  userId: string,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const authenticatedUserId = userIdSchema.parse(userId);
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(
      `SELECT set_config('request.jwt.claim.sub', $1, true),
              set_config('request.jwt.claim.role', 'authenticated', true),
              set_config('request.jwt.claims', $2, true)`,
      [
        authenticatedUserId,
        JSON.stringify({
          sub: authenticatedUserId,
          role: "authenticated",
        }),
      ],
    );

    const result = await operation(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function provisionRestaurant(
  pool: Pool,
  input: {
    restaurantId: string;
    name: string;
    timeZone: string;
    ownerUserId: string;
  },
): Promise<{ restaurantId: string }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO restaurants (id, name, time_zone)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, time_zone = EXCLUDED.time_zone`,
      [input.restaurantId, input.name, input.timeZone],
    );
    await client.query(
      `INSERT INTO restaurant_memberships (user_id, restaurant_id, role)
       VALUES ($1, $2, 'owner')
       ON CONFLICT (user_id, restaurant_id) DO UPDATE SET role = 'owner'`,
      [input.ownerUserId, input.restaurantId],
    );
    await client.query(
      `INSERT INTO availability_rules
         (restaurant_id, maximum_party_size, online_booking_enabled,
          booking_terms_version, privacy_notice_version)
       VALUES ($1, 100, false, 'unset', 'unset')
       ON CONFLICT (restaurant_id) DO NOTHING`,
      [input.restaurantId],
    );
    await client.query(
      `INSERT INTO tenant_membership_audit
         (restaurant_id, target_user_id, actor_user_id, action, new_role, reason)
       VALUES ($1, $2, $2, 'provisioned', 'owner', 'Initial tenant provisioning')`,
      [input.restaurantId, input.ownerUserId],
    );
    await client.query("COMMIT");
    return { restaurantId: input.restaurantId };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function loadFloorPlan(client: PoolClient, restaurantId: string): Promise<AdminFloorPlan> {
  const areas = await client.query<{
    id: string; name: string; online_bookable: boolean;
  }>(
    `SELECT id::text, name, online_bookable FROM dining_areas
     WHERE restaurant_id = $1 ORDER BY id`,
    [restaurantId],
  );
  const tables = await client.query<{
    id: string; dining_area_id: string; name: string;
    shape: FloorPlanTable["shape"]; x: string; y: string; width: string; height: string;
    rotation: number; min_capacity: number; standard_capacity: number; max_capacity: number;
    combinable: boolean; online_bookable: boolean; active: boolean;
  }>(
    `SELECT t.id::text, t.dining_area_id::text, t.name, t.shape,
            t.x, t.y, t.width, t.height, t.rotation, t.min_capacity,
            t.standard_capacity, t.max_capacity, t.combinable, t.online_bookable, t.active
     FROM restaurant_tables t JOIN dining_areas a ON a.id = t.dining_area_id
     WHERE a.restaurant_id = $1 ORDER BY t.id`,
    [restaurantId],
  );
  const result: FloorPlanArea[] = areas.rows.map((area) => ({
    id: area.id,
    name: area.name,
    onlineBookable: area.online_bookable,
    tables: tables.rows.filter((table) => table.dining_area_id === area.id).map((table) => ({
      id: table.id,
      name: table.name,
      shape: table.shape,
      x: Number(table.x),
      y: Number(table.y),
      width: Number(table.width),
      height: Number(table.height),
      rotation: table.rotation,
      minCapacity: table.min_capacity,
      standardCapacity: table.standard_capacity,
      maxCapacity: table.max_capacity,
      combinable: table.combinable,
      onlineBookable: table.online_bookable,
      active: table.active,
    })),
  }));
  return { version: createHash("sha256").update(JSON.stringify(result)).digest("hex"), areas: result };
}

async function lockFloorPlan(client: PoolClient, restaurantId: string): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [`admin-floor-plan:${restaurantId}`],
  );
}

async function canEditFloorPlan(client: PoolClient, userId: string, restaurantId: string): Promise<boolean> {
  const membership = await client.query(
    `SELECT 1 FROM restaurant_memberships
     WHERE user_id = $1 AND restaurant_id = $2 AND role IN ('owner', 'admin') LIMIT 1`,
    [userId, restaurantId],
  );
  return membership.rowCount === 1;
}

export function createTenantStore(pool: Pool): TenantStore {
  return {
    async listRestaurantsForUser(
      userId: string,
    ): Promise<RestaurantMembership[]> {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query<MembershipRow>(
          `SELECT r.id AS restaurant_id,
                  r.name,
                  r.time_zone,
                  m.role::text AS role
           FROM restaurant_memberships m
           JOIN restaurants r ON r.id = m.restaurant_id
           WHERE m.user_id = $1
           ORDER BY r.name`,
          [userId],
        );

        return result.rows.map((row) => ({
          restaurantId: row.restaurant_id,
          name: row.name,
          timeZone: row.time_zone,
          role: restaurantMemberRoleSchema.parse(row.role),
        }));
      });
    },
    async canManageRestaurant(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin')
           LIMIT 1`,
          [userId, restaurantId],
        );
        return result.rowCount === 1;
      });
    },
    async getFloorPlan(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        if (!await canEditFloorPlan(client, userId, restaurantId)) return null;
        await lockFloorPlan(client, restaurantId);
        return loadFloorPlan(client, restaurantId);
      });
    },
    async saveFloorPlan(userId, restaurantId, plan) {
      try {
        return await withAuthenticatedUser(pool, userId, async (client) => {
          if (!await canEditFloorPlan(client, userId, restaurantId)) return null;
          await lockFloorPlan(client, restaurantId);
          const current = await loadFloorPlan(client, restaurantId);
          if (current.version !== plan.version) {
            throw new TenantStoreError(409, "Floor plan changed; reload before saving");
          }
          const existingAreas = new Map(current.areas.map((area) => [area.id, area]));
          for (const area of plan.areas) {
            const existing = area.id ? existingAreas.get(area.id.toLowerCase()) : undefined;
            if (area.id && !existing) {
              throw new TenantStoreError(400, "Invalid area identifier");
            }
            const existingTableIds = new Set(existing?.tables.map((table) => table.id));
            if (area.tables.some((table) => table.id && !existingTableIds.has(table.id.toLowerCase()))) {
              throw new TenantStoreError(400, "Invalid table identifier");
            }
          }
          for (const area of plan.areas) {
            let areaId = area.id;
            if (areaId) {
              const updated = await client.query(
                `UPDATE dining_areas SET name = $3, online_bookable = $4
                 WHERE id = $1 AND restaurant_id = $2`,
                [areaId, restaurantId, area.name, area.onlineBookable],
              );
              if (updated.rowCount !== 1) throw new TenantStoreError(409, "Area no longer available");
            } else {
              const inserted = await client.query<{ id: string }>(
                `INSERT INTO dining_areas (restaurant_id, name, online_bookable)
                 VALUES ($1, $2, $3) RETURNING id::text`,
                [restaurantId, area.name, area.onlineBookable],
              );
              areaId = inserted.rows[0].id;
            }
            for (const table of area.tables) {
              const values = [areaId, table.name, table.shape, table.x, table.y, table.width,
                table.height, table.rotation, table.minCapacity, table.standardCapacity,
                table.maxCapacity, table.combinable, table.onlineBookable, table.active];
              if (table.id) {
                const updated = await client.query(
                  `UPDATE restaurant_tables SET name = $2, shape = $3, x = $4, y = $5,
                     width = $6, height = $7, rotation = $8, min_capacity = $9,
                     standard_capacity = $10, max_capacity = $11, combinable = $12,
                     online_bookable = $13, active = $14
                   WHERE dining_area_id = $1 AND id = $15
                     AND EXISTS (SELECT 1 FROM dining_areas a
                                 WHERE a.id = restaurant_tables.dining_area_id AND a.restaurant_id = $16)`,
                  [...values, table.id, restaurantId],
                );
                if (updated.rowCount !== 1) throw new TenantStoreError(409, "Table no longer available");
              } else {
                await client.query(
                  `INSERT INTO restaurant_tables
                     (dining_area_id, name, shape, x, y, width, height, rotation,
                      min_capacity, standard_capacity, max_capacity, combinable, online_bookable, active)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
                  values,
                );
              }
            }
          }
          return loadFloorPlan(client, restaurantId);
        });
      } catch (error: unknown) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
          throw new TenantStoreError(409, "An area or table name already exists");
        }
        throw error;
      }
    },
    async getAvailabilityRules(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query<{
          hold_minutes: number;
          maximum_party_size: number;
          online_booking_enabled: boolean;
          cancellation_notice_minutes: number | null;
          booking_terms_version: string;
          privacy_notice_version: string;
        }>(
          `SELECT ar.hold_minutes, ar.maximum_party_size,
                  ar.online_booking_enabled, ar.cancellation_notice_minutes,
                  ar.booking_terms_version, ar.privacy_notice_version
           FROM availability_rules ar
           JOIN restaurant_memberships m ON m.restaurant_id = ar.restaurant_id
           WHERE m.user_id = $1 AND ar.restaurant_id = $2`,
          [userId, restaurantId],
        );
        const row = result.rows[0];
        return row ? {
          holdMinutes: row.hold_minutes,
          maximumPartySize: row.maximum_party_size,
          onlineBookingEnabled: row.online_booking_enabled,
          cancellationNoticeMinutes: row.cancellation_notice_minutes,
          bookingTermsVersion: row.booking_terms_version,
          privacyNoticeVersion: row.privacy_notice_version,
        } : null;
      });
    },
    async listAvailabilityExceptions(userId, restaurantId, fromDate, toDate) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query<{
          id: string;
          service_date: string;
          closed: boolean;
          opens_at: string | null;
          closes_at: string | null;
          reason: string;
        }>(
          `          SELECT exception.id, exception.service_date::text AS service_date,
                  exception.closed,
                  to_char(exception.opens_at, 'HH24:MI') AS opens_at,
                  to_char(exception.closes_at, 'HH24:MI') AS closes_at,
                  exception.reason
           FROM availability_exceptions exception
           JOIN restaurant_memberships m
             ON m.restaurant_id = exception.restaurant_id
           WHERE m.user_id = $1 AND exception.restaurant_id = $2
             AND exception.service_date BETWEEN $3::date AND $4::date
           ORDER BY exception.service_date`,
          [userId, restaurantId, fromDate, toDate],
        );
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2 LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        return result.rows.map((row) => ({
          id: row.id,
          date: row.service_date,
          closed: row.closed,
          opensAt: row.opens_at ?? undefined,
          closesAt: row.closes_at ?? undefined,
          reason: row.reason,
        }));
      });
    },
    async listTableBlocks(userId, restaurantId, fromDate, toDate) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2 LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        const result = await client.query<{
          id: string;
          table_id: string;
          table_name: string;
          starts_at: Date;
          ends_at: Date;
          reason: string;
        }>(
          `SELECT block.id, block.table_id, t.name AS table_name,
                  block.starts_at, block.ends_at, block.reason
           FROM table_blocks block
           JOIN restaurant_tables t ON t.id = block.table_id
           JOIN dining_areas a ON a.id = t.dining_area_id
           JOIN restaurants rest ON rest.id = a.restaurant_id
           WHERE a.restaurant_id = $1
             AND block.starts_at < ((($3::date + 1)::timestamp) AT TIME ZONE rest.time_zone)
             AND block.ends_at > (($2::date)::timestamp AT TIME ZONE rest.time_zone)
           ORDER BY block.starts_at, block.id`,
          [restaurantId, fromDate, toDate],
        );
        return result.rows.map((row) => ({
          id: row.id,
          tableId: row.table_id,
          tableName: row.table_name,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          reason: row.reason,
        }));
      });
    },
    async listReservationsForRestaurant(
      userId: string,
      restaurantId: string,
      filters: ReservationListFilters,
    ): Promise<ReservationPage | null> {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1
           FROM restaurant_memberships
           WHERE restaurant_id = $1
            AND user_id = $2
           LIMIT 1`,
          [restaurantId, userId],
        );
        if (membership.rows.length === 0) {
          return null;
        }

        const result = await client.query<ReservationRow>(
          `SELECT reservation.id,
                  reservation.status::text AS status,
                  reservation.starts_at,
                  reservation.ends_at,
                  reservation.party_size_current,
                  reservation.revision,
                  guest.name AS guest_name,
                  guest.phone AS guest_phone,
                  array_agg(restaurant_table.name ORDER BY restaurant_table.name)
                    FILTER (WHERE restaurant_table.id IS NOT NULL) AS table_names,
                  array_agg(restaurant_table.id::text ORDER BY restaurant_table.name)
                    FILTER (WHERE restaurant_table.id IS NOT NULL) AS table_ids
           FROM reservations reservation
           JOIN restaurants rest ON rest.id = reservation.restaurant_id
           LEFT JOIN guests guest ON guest.id = reservation.guest_id
           LEFT JOIN reservation_tables assignment
             ON assignment.reservation_id = reservation.id
           LEFT JOIN restaurant_tables restaurant_table
             ON restaurant_table.id = assignment.table_id
           WHERE reservation.restaurant_id = $1
             AND reservation.starts_at >=
               (($2::date)::timestamp AT TIME ZONE rest.time_zone)
             AND reservation.starts_at <
               ((($2::date + 1)::timestamp) AT TIME ZONE rest.time_zone)
             AND ($3::text IS NULL OR reservation.status::text = $3)
           GROUP BY reservation.id, guest.name, guest.phone
           ORDER BY reservation.starts_at, reservation.id
           LIMIT $4 OFFSET $5`,
          [
            restaurantId,
            filters.date,
            filters.status ?? null,
            filters.limit + 1,
            filters.offset,
          ],
        );
        const hasMore = result.rows.length > filters.limit;

        return {
          reservations: result.rows.slice(0, filters.limit).map((row) => ({
            id: row.id,
            status: reservationStatusSchema.parse(row.status),
            revision: row.revision,
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            partySize: row.party_size_current,
            guestName: row.guest_name,
            guestPhone: row.guest_phone,
            tables: row.table_names ?? [],
            tableIds: row.table_ids ?? [],
          })),
          hasMore,
        };
      });
    },
    async listRestaurantTables(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2 LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        const result = await client.query<{
          id: string;
          name: string;
          min_capacity: number;
          standard_capacity: number;
          max_capacity: number;
        }>(
          `SELECT table_record.id, table_record.name, table_record.min_capacity,
                  table_record.standard_capacity, table_record.max_capacity
           FROM restaurant_tables table_record
           JOIN dining_areas area ON area.id = table_record.dining_area_id
           WHERE area.restaurant_id = $1 AND table_record.active
           ORDER BY table_record.name, table_record.id`,
          [restaurantId],
        );
        return result.rows.map((row) => ({
          id: row.id,
          name: row.name,
          minCapacity: row.min_capacity,
          standardCapacity: row.standard_capacity,
          maxCapacity: row.max_capacity,
        }));
      });
    },
    async createStaffReservation(userId, restaurantId, input) {
      return withAuthenticatedUser<{
        id: string;
        status: ReservationStatus;
        reused: boolean;
      } | null>(pool, userId, async (client) => {
        const manager = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin')
           LIMIT 1`,
          [userId, restaurantId],
        );
        if (!manager.rowCount) {
          return null;
        }

        await lockReservationTables(client, restaurantId, input.tableIds);
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [JSON.stringify(["staff-reservation", restaurantId, input.idempotencyKey])],
        );
        const requestHash = createHash("sha256")
          .update(JSON.stringify({
            startsAt: input.startsAt.toISOString(),
            endsAt: input.endsAt.toISOString(),
            partySize: input.partySize,
            tableIds: [...input.tableIds].sort(),
            guest: input.guest,
            reason: input.reason,
          }))
          .digest("hex");
        const prior = await client.query<{
          id: string;
          status: string;
          idempotency_request_hash: string | null;
        }>(
          `SELECT id, status::text, idempotency_request_hash
           FROM reservations
           WHERE restaurant_id = $1 AND idempotency_key = $2
           FOR UPDATE`,
          [restaurantId, input.idempotencyKey],
        );
        if (prior.rowCount) {
          if (prior.rows[0].idempotency_request_hash !== requestHash) {
            throw new TenantStoreError(409, "Idempotency key was already used for a different request");
          }
          return {
            id: prior.rows[0].id,
            status: "confirmed",
            reused: true,
          };
        }

        const tables = await client.query<{
          id: string;
          min_capacity: number;
          max_capacity: number;
        }>(
          `SELECT t.id, t.min_capacity, t.max_capacity
           FROM restaurant_tables t
           JOIN dining_areas a ON a.id = t.dining_area_id
           WHERE a.restaurant_id = $1 AND t.id = ANY($2::uuid[]) AND t.active
           ORDER BY t.id`,
          [restaurantId, input.tableIds],
        );
        if (tables.rowCount !== input.tableIds.length) {
          throw new TenantStoreError(400, "One or more selected tables are invalid");
        }
        const minimumCapacity = tables.rows.reduce((total, table) => total + table.min_capacity, 0);
        const maximumCapacity = tables.rows.reduce((total, table) => total + table.max_capacity, 0);
        if (input.partySize < minimumCapacity || input.partySize > maximumCapacity) {
          throw new TenantStoreError(400, "Party size does not fit the selected tables");
        }
        const blocked = await client.query(
          `SELECT 1 FROM table_blocks
           WHERE table_id = ANY($1::uuid[])
             AND starts_at < $3 AND ends_at > $2
           LIMIT 1`,
          [input.tableIds, input.startsAt, input.endsAt],
        );
        if (blocked.rowCount) {
          throw new TenantStoreError(409, "A selected table is blocked during that time");
        }

        const guest = await client.query<{ id: string }>(
          `INSERT INTO guests (restaurant_id, name, phone, email)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [restaurantId, input.guest.name, input.guest.phone, input.guest.email ?? null],
        );
        const reservation = await client.query<{ id: string }>(
          `INSERT INTO reservations
             (restaurant_id, guest_id, status, allocation_mode,
              party_size_initial, party_size_current, starts_at, ends_at,
              idempotency_key, idempotency_request_hash, cancellation_deadline)
           VALUES (
             $1, $2, 'confirmed', 'restaurant_assigned', $3, $3,
             $4::timestamptz, $5, $6, $7,
             CASE
               WHEN (SELECT cancellation_notice_minutes
                     FROM availability_rules WHERE restaurant_id = $1) IS NULL
                 THEN NULL
               ELSE $4::timestamptz - make_interval(mins => (
                 SELECT cancellation_notice_minutes
                 FROM availability_rules WHERE restaurant_id = $1
               ))
             END
           )
           RETURNING id`,
          [
            restaurantId,
            guest.rows[0].id,
            input.partySize,
            input.startsAt,
            input.endsAt,
            input.idempotencyKey,
            requestHash,
          ],
        );
        const reservationId = reservation.rows[0].id;
        for (const table of tables.rows) {
          await client.query(
            `INSERT INTO reservation_tables
               (reservation_id, table_id, status, starts_at, ends_at)
             VALUES ($1, $2, 'confirmed', $3, $4)`,
            [reservationId, table.id, input.startsAt, input.endsAt],
          );
        }
        await client.query(
          `INSERT INTO reservation_events
             (reservation_id, actor_type, actor_id, new_status, reason)
           VALUES ($1, 'staff', $2, 'confirmed', $3)`,
          [reservationId, userId, input.reason],
        );
        await client.query(
          `INSERT INTO notifications
             (reservation_id, channel, status, event_type, recipient_type, dedupe_key)
           VALUES ($1, 'sms', 'queued', 'reservation_created_by_staff', 'guest', $2)
           ON CONFLICT (dedupe_key) DO NOTHING`,
          [reservationId, `reservation_created_by_staff:sms:${reservationId}`],
        );
        if (input.guest.email) {
          await client.query(
            `INSERT INTO notifications
               (reservation_id, channel, status, event_type, recipient_type, dedupe_key)
             VALUES ($1, 'email', 'queued', 'reservation_created_by_staff', 'guest', $2)
             ON CONFLICT (dedupe_key) DO NOTHING`,
            [reservationId, `reservation_created_by_staff:email:${reservationId}`],
          );
        }
        return { id: reservationId, status: "confirmed", reused: false };
      }).catch((error: unknown) => {
        if (isExclusionViolation(error)) {
          throw new TenantStoreError(409, "A selected table is no longer available");
        }
        throw error;
      });
    },
    async updateReservationForStaff(userId, reservationId, input) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query<{
          restaurant_id: string;
          status: string;
          starts_at: Date;
          ends_at: Date;
          party_size_current: number;
          revision: number;
        }>(
          `SELECT r.restaurant_id, r.status::text AS status, r.starts_at,
                  r.ends_at, r.party_size_current, r.revision
           FROM reservations r
           WHERE r.id = $1
           FOR UPDATE`,
          [reservationId],
        );
        const current = result.rows[0];
        if (!current) {
          return null;
        }
        const manager = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin')
           LIMIT 1`,
          [userId, current.restaurant_id],
        );
        if (!manager.rowCount) {
          return null;
        }
        if (current.revision !== input.expectedRevision) {
          throw new TenantStoreError(412, "Reservation was modified by another request");
        }
        const previousTableIds = await client.query<{ table_id: string }>(
          `SELECT table_id::text
           FROM reservation_tables
           WHERE reservation_id = $1
           ORDER BY table_id`,
          [reservationId],
        );
        await lockReservationTables(client, current.restaurant_id, [
          ...previousTableIds.rows.map(({ table_id }) => table_id),
          ...(input.tableIds ?? []),
        ]);

        const previousStatus = reservationStatusSchema.parse(current.status);
        const nextStatus = input.status ?? previousStatus;
        if (previousStatus !== "confirmed" && previousStatus !== "seated") {
          throw new TenantStoreError(409, "Reservation cannot be modified in its current state");
        }
        if (
          nextStatus !== previousStatus &&
          (
            nextStatus === "cancelled_by_guest" ||
            !canTransitionReservation(previousStatus, nextStatus)
          )
        ) {
          throw new TenantStoreError(409, "Reservation status transition is not allowed");
        }
        const startsAt = input.startsAt ?? current.starts_at;
        const endsAt = input.endsAt ?? current.ends_at;
        const partySize = input.partySize ?? current.party_size_current;
        if (startsAt >= endsAt) {
          throw new TenantStoreError(400, "Reservation end must be after its start");
        }

        let assignedTables: Array<{ id: string; min_capacity: number; max_capacity: number }>;
        if (input.tableIds !== undefined) {
          const tables = await client.query<{
            id: string;
            min_capacity: number;
            max_capacity: number;
          }>(
            `SELECT table_record.id, table_record.min_capacity, table_record.max_capacity
             FROM restaurant_tables table_record
             JOIN dining_areas area ON area.id = table_record.dining_area_id
             WHERE area.restaurant_id = $1
               AND table_record.id = ANY($2::uuid[])
               AND table_record.active
             ORDER BY table_record.id`,
            [current.restaurant_id, input.tableIds],
          );
          if (tables.rowCount !== input.tableIds.length || input.tableIds.length === 0) {
            throw new TenantStoreError(400, "One or more selected tables are invalid");
          }
          assignedTables = tables.rows;
        } else {
          const currentTables = await client.query<{
            id: string;
            min_capacity: number;
            max_capacity: number;
          }>(
            `SELECT t.id, t.min_capacity, t.max_capacity
             FROM reservation_tables rt
             JOIN restaurant_tables t ON t.id = rt.table_id
             WHERE rt.reservation_id = $1
             ORDER BY t.id`,
            [reservationId],
          );
          assignedTables = currentTables.rows;
        }
        const minCapacity = assignedTables.reduce((total, table) => total + table.min_capacity, 0);
        const maxCapacity = assignedTables.reduce((total, table) => total + table.max_capacity, 0);
        if (
          partySize < minCapacity ||
          partySize > maxCapacity
        ) {
          throw new TenantStoreError(400, "Party size does not fit the assigned tables");
        }
        if (
          (nextStatus === "confirmed" || nextStatus === "seated") &&
          (input.tableIds !== undefined ||
            startsAt.getTime() !== current.starts_at.getTime() ||
            endsAt.getTime() !== current.ends_at.getTime())
        ) {
          const blocked = await client.query(
            `SELECT 1 FROM table_blocks
             WHERE table_id = ANY($1::uuid[])
               AND starts_at < $3 AND ends_at > $2
             LIMIT 1`,
            [assignedTables.map(({ id }) => id), startsAt, endsAt],
          );
          if (blocked.rowCount) {
            throw new TenantStoreError(409, "An assigned table is blocked during that time");
          }
        }

        const updated = await client.query<{ revision: number }>(
          `UPDATE reservations
           SET status = $2::reservation_status, starts_at = $3::timestamptz,
               ends_at = $4,
               party_size_current = $5,
               cancellation_deadline = CASE
                 WHEN (SELECT cancellation_notice_minutes
                       FROM availability_rules WHERE restaurant_id = $6) IS NULL
                   THEN NULL
                 ELSE $3::timestamptz - make_interval(mins => (
                   SELECT cancellation_notice_minutes
                   FROM availability_rules WHERE restaurant_id = $6
                 ))
               END,
               updated_at = now()
           WHERE id = $1
           RETURNING revision`,
          [reservationId, nextStatus, startsAt, endsAt, partySize, current.restaurant_id],
        );
        const previousAssignmentIds = await client.query<{ table_id: string }>(
          `SELECT table_id::text FROM reservation_tables WHERE reservation_id = $1`,
          [reservationId],
        );
        if (input.tableIds !== undefined) {
          await client.query(
            "DELETE FROM reservation_tables WHERE reservation_id = $1",
            [reservationId],
          );
          if (nextStatus === "confirmed" || nextStatus === "seated") {
            for (const table of assignedTables) {
              await client.query(
                `INSERT INTO reservation_tables
                   (reservation_id, table_id, status, starts_at, ends_at)
                 VALUES ($1, $2, $3::reservation_status, $4, $5)`,
                [reservationId, table.id, nextStatus, startsAt, endsAt],
              );
            }
          }
        } else {
          await client.query(
            `UPDATE reservation_tables
             SET status = $2::reservation_status, starts_at = $3, ends_at = $4
             WHERE reservation_id = $1`,
            [reservationId, nextStatus, startsAt, endsAt],
          );
        }
        await client.query(
          `INSERT INTO reservation_events
             (reservation_id, actor_type, actor_id, previous_status, new_status, reason, details)
           VALUES ($1, 'staff', $2, $3, $4, $5, $6)`,
          [
            reservationId,
            userId,
            previousStatus,
            nextStatus,
            input.reason,
            JSON.stringify({
              previousStartsAt: current.starts_at,
              startsAt,
              previousPartySize: current.party_size_current,
              partySize,
              previousTableIds: previousAssignmentIds.rows.map(({ table_id }) => table_id),
              tableIds: input.tableIds ?? previousAssignmentIds.rows.map(({ table_id }) => table_id),
            }),
          ],
        );
        const detailsChanged =
          startsAt.getTime() !== current.starts_at.getTime() ||
          endsAt.getTime() !== current.ends_at.getTime() ||
          partySize !== current.party_size_current ||
          (input.tableIds !== undefined &&
            [...input.tableIds].sort().join(",") !==
              previousAssignmentIds.rows.map(({ table_id }) => table_id).sort().join(","));
        if (previousStatus !== nextStatus || detailsChanged) {
          await client.query(
            `INSERT INTO notifications
               (reservation_id, channel, status, event_type, recipient_type, dedupe_key)
             VALUES ($1, 'email', 'queued', $2, 'guest', $3)
             ON CONFLICT (dedupe_key) DO NOTHING`,
            [
              reservationId,
              nextStatus.startsWith("cancelled") ? "reservation_cancelled" : "reservation_modified",
              `staff-update:${reservationId}:${updated.rows[0].revision}`,
            ],
          );
        }
        return {
          restaurantId: current.restaurant_id,
          status: nextStatus,
          revision: updated.rows[0].revision,
        };
      }).catch((error: unknown) => {
        if (isExclusionViolation(error)) {
          throw new TenantStoreError(409, "A table is no longer available for that time");
        }
        throw error;
      });
    },
    async createTableBlock(userId, restaurantId, tableId, startsAt, endsAt, reason) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const table = await client.query(
          `SELECT t.id
           FROM restaurant_tables t
           JOIN dining_areas a ON a.id = t.dining_area_id
           JOIN restaurant_memberships m
             ON m.restaurant_id = a.restaurant_id AND m.user_id = $1
             AND m.role IN ('owner', 'admin')
           WHERE a.restaurant_id = $2 AND t.id = $3`,
          [userId, restaurantId, tableId],
        );
        if (!table.rowCount) {
          return null;
        }
        await lockReservationTables(client, restaurantId, [tableId]);
        const occupied = await client.query(
          `SELECT 1
           FROM reservation_tables rt
           JOIN reservations r ON r.id = rt.reservation_id
           WHERE rt.table_id = $1
             AND rt.starts_at < $3 AND rt.ends_at > $2
             AND r.status IN ('holding', 'awaiting_guarantee', 'confirmed', 'seated')
             AND (
               r.status NOT IN ('holding', 'awaiting_guarantee')
               OR r.hold_expires_at > now()
             )
           LIMIT 1`,
          [tableId, startsAt, endsAt],
        );
        if (occupied.rowCount) {
          throw new TenantStoreError(409, "The table has an active reservation during that time");
        }
        const result = await client.query<{ id: string }>(
          `INSERT INTO table_blocks (table_id, starts_at, ends_at, reason, created_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [tableId, startsAt, endsAt, reason, userId],
        );
        return result.rows[0] ? { id: result.rows[0].id } : null;
      }).catch((error: unknown) => {
        if (isExclusionViolation(error)) {
          throw new TenantStoreError(409, "The table is already blocked during that time");
        }
        throw error;
      });
    },
    async deleteTableBlock(userId, restaurantId, blockId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query(
          `DELETE FROM table_blocks b
           USING restaurant_tables t, dining_areas a, restaurant_memberships m
           WHERE b.id = $1 AND t.id = b.table_id AND a.id = t.dining_area_id
             AND a.restaurant_id = $2
             AND m.restaurant_id = a.restaurant_id AND m.user_id = $3
             AND m.role IN ('owner', 'admin')
           RETURNING b.id`,
          [blockId, restaurantId, userId],
        );
        return result.rowCount === 1;
      });
    },
    async updateAvailabilityRules(userId, restaurantId, input) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query(
          `UPDATE availability_rules ar
           SET hold_minutes = $3, maximum_party_size = $4,
               online_booking_enabled = $5, cancellation_notice_minutes = $6
           FROM restaurant_memberships m
           WHERE ar.restaurant_id = $2 AND m.restaurant_id = ar.restaurant_id
             AND m.user_id = $1 AND m.role IN ('owner', 'admin')
           RETURNING ar.restaurant_id`,
          [
            userId,
            restaurantId,
            input.holdMinutes,
            input.maximumPartySize,
            input.onlineBookingEnabled,
            input.cancellationNoticeMinutes,
          ],
        );
        return result.rowCount === 1;
      });
    },
    async upsertAvailabilityException(userId, restaurantId, input) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO availability_exceptions
             (restaurant_id, service_date, opens_at, closes_at, closed, reason)
           SELECT $2, $3::date, $4::time, $5::time, $6, $7
           WHERE EXISTS (
             SELECT 1 FROM restaurant_memberships
             WHERE user_id = $1 AND restaurant_id = $2 AND role IN ('owner', 'admin')
           )
           ON CONFLICT (restaurant_id, service_date) DO UPDATE
             SET opens_at = EXCLUDED.opens_at,
                 closes_at = EXCLUDED.closes_at,
                 closed = EXCLUDED.closed,
                 reason = EXCLUDED.reason
           RETURNING id`,
          [
            userId,
            restaurantId,
            input.date,
            input.opensAt ?? null,
            input.closesAt ?? null,
            input.closed,
            input.reason,
          ],
        );
        return result.rows[0] ? { id: result.rows[0].id } : null;
      });
    },
    async deleteAvailabilityException(userId, restaurantId, exceptionId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const result = await client.query(
          `DELETE FROM availability_exceptions exception
           USING restaurant_memberships membership
           WHERE exception.id = $1 AND exception.restaurant_id = $2
             AND membership.restaurant_id = exception.restaurant_id
             AND membership.user_id = $3
             AND membership.role IN ('owner', 'admin')
           RETURNING exception.id`,
          [exceptionId, restaurantId, userId],
        );
        return result.rowCount === 1;
      });
    },
    async listNotifications(userId, restaurantId, limit) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2 LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        const result = await client.query<{
          id: string;
          event_type: string;
          status: string;
          created_at: Date;
        }>(
          `SELECT n.id, n.event_type, n.status, n.created_at
           FROM notifications n
           JOIN reservations r ON r.id = n.reservation_id
           WHERE r.restaurant_id = $1
           ORDER BY n.created_at DESC
           LIMIT $2`,
          [restaurantId, limit],
        );
        return result.rows.map((row) => ({
          id: row.id,
          eventType: row.event_type,
          status: row.status,
          createdAt: row.created_at,
        }));
      });
    },
    async getEditableContent(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        const version = await client.query<{
          revision: number;
          status: "draft" | "published" | "archived";
          client_data: Record<string, unknown>;
          allergens: unknown[];
          menu_index: Record<string, unknown>;
          menu_categories: Record<string, unknown>;
        }>(
          `SELECT revision, status, client_data, allergens, menu_index, menu_categories
           FROM tenant_content_versions
           WHERE restaurant_id = $1
           ORDER BY CASE WHEN status = 'draft' THEN 0 ELSE 1 END, revision DESC
           LIMIT 1`,
          [restaurantId],
        );
        if (version.rows[0]) {
          const row = version.rows[0];
          return {
            revision: row.revision,
            status: row.status,
            clientData: row.client_data,
            allergens: row.allergens,
            menuIndex: row.menu_index,
            menuCategories: row.menu_categories,
          };
        }
        const published = await client.query<{
          client_data: Record<string, unknown>;
          allergens: unknown[];
          menu_index: Record<string, unknown>;
          menu_categories: Record<string, unknown>;
        }>(
          `SELECT client_data, allergens, menu_index, menu_categories
           FROM restaurant_content WHERE restaurant_id = $1`,
          [restaurantId],
        );
        const row = published.rows[0];
        return row ? {
          revision: 1,
          status: "published",
          clientData: row.client_data,
          allergens: row.allergens,
          menuIndex: row.menu_index,
          menuCategories: row.menu_categories,
        } : null;
      });
    },
    async saveEditableContent(userId, restaurantId, content) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const canManage = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [userId, restaurantId],
        );
        if (!canManage.rowCount) {
          return null;
        }
        const revisionResult = await client.query<{ revision: number }>(
          `INSERT INTO tenant_content_versions
             (restaurant_id, revision, status, client_data, allergens,
              menu_index, menu_categories, created_by)
           SELECT $1,
                  COALESCE(MAX(revision), 0) + 1,
                  'draft',
                  $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6
           FROM tenant_content_versions
           WHERE restaurant_id = $1
           RETURNING revision`,
          [
            restaurantId,
            JSON.stringify(content.clientData),
            JSON.stringify(content.allergens),
            JSON.stringify(content.menuIndex),
            JSON.stringify(content.menuCategories),
            userId,
          ],
        );
        return revisionResult.rows[0] ? { revision: revisionResult.rows[0].revision } : null;
      });
    },
    async publishEditableContent(userId, restaurantId, revision) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const canManage = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [userId, restaurantId],
        );
        if (!canManage.rowCount) {
          return null;
        }
        await client.query(
          `UPDATE tenant_content_versions SET status = 'archived'
           WHERE restaurant_id = $1 AND status = 'published'`,
          [restaurantId],
        );
        const draft = await client.query<{
          revision: number;
          client_data: Record<string, unknown>;
          allergens: unknown[];
          menu_index: Record<string, unknown>;
          menu_categories: Record<string, unknown>;
        }>(
          `SELECT revision, client_data, allergens, menu_index, menu_categories
           FROM tenant_content_versions
           WHERE restaurant_id = $1 AND revision = $2 AND status = 'draft'
           FOR UPDATE`,
          [restaurantId, revision],
        );
        const row = draft.rows[0];
        if (!row) {
          return null;
        }
        await client.query(
          `INSERT INTO restaurant_content
             (restaurant_id, client_data, allergens, menu_index, menu_categories)
           VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb)
           ON CONFLICT (restaurant_id) DO UPDATE SET
             client_data = EXCLUDED.client_data,
             allergens = EXCLUDED.allergens,
             menu_index = EXCLUDED.menu_index,
             menu_categories = EXCLUDED.menu_categories,
             updated_at = now()`,
          [
            restaurantId,
            JSON.stringify(row.client_data),
            JSON.stringify(row.allergens),
            JSON.stringify(row.menu_index),
            JSON.stringify(row.menu_categories),
          ],
        );
        await client.query(
          `UPDATE tenant_content_versions
           SET status = 'published', published_at = now()
           WHERE restaurant_id = $1 AND revision = $2`,
          [restaurantId, revision],
        );
        return { revision };
      });
    },
    async listMemberships(userId, restaurantId) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const canManage = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [userId, restaurantId],
        );
        if (!canManage.rowCount) {
          return null;
        }
        const result = await client.query<{ user_id: string; role: string }>(
          `SELECT user_id, role::text FROM restaurant_memberships
           WHERE restaurant_id = $1 ORDER BY role, user_id`,
          [restaurantId],
        );
        return result.rows.map((row) => ({
          userId: row.user_id,
          role: restaurantMemberRoleSchema.parse(row.role),
        }));
      });
    },
    async upsertMembership(actorUserId, restaurantId, targetUserId, role, reason) {
      return withAuthenticatedUser(pool, actorUserId, async (client) => {
        const canManage = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [actorUserId, restaurantId],
        );
        if (!canManage.rowCount) {
          return false;
        }
        const previous = await client.query<{ role: string }>(
          `SELECT role::text FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2`,
          [targetUserId, restaurantId],
        );
        await client.query(
          `INSERT INTO restaurant_memberships (user_id, restaurant_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, restaurant_id)
           DO UPDATE SET role = EXCLUDED.role`,
          [targetUserId, restaurantId, role],
        );
        await client.query(
          `INSERT INTO tenant_membership_audit
             (restaurant_id, target_user_id, actor_user_id, action,
              previous_role, new_role, reason)
           VALUES ($1, $2, $3, $4, $5::restaurant_member_role, $6, $7)`,
          [
            restaurantId,
            targetUserId,
            actorUserId,
            previous.rowCount ? "role_updated" : "invited",
            previous.rows[0]?.role ?? null,
            role,
            reason,
          ],
        );
        return true;
      });
    },
    async removeMembership(actorUserId, restaurantId, targetUserId, reason) {
      return withAuthenticatedUser(pool, actorUserId, async (client) => {
        const canManage = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2
             AND role IN ('owner', 'admin') LIMIT 1`,
          [actorUserId, restaurantId],
        );
        if (!canManage.rowCount) {
          return false;
        }
        const target = await client.query<{ role: string }>(
          `SELECT role::text FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2`,
          [targetUserId, restaurantId],
        );
        if (!target.rowCount) {
          return false;
        }
        if (target.rows[0].role === "owner") {
          const owners = await client.query(
            `SELECT 1 FROM restaurant_memberships
             WHERE restaurant_id = $1 AND role = 'owner'
             LIMIT 2`,
            [restaurantId],
          );
          if (owners.rowCount === 1) {
            throw new TenantStoreError(409, "A tenant must retain at least one owner");
          }
        }
        await client.query(
          `DELETE FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2`,
          [targetUserId, restaurantId],
        );
        await client.query(
          `INSERT INTO tenant_membership_audit
             (restaurant_id, target_user_id, actor_user_id, action,
              previous_role, new_role, reason)
           VALUES ($1, $2, $3, 'removed', $4::restaurant_member_role, NULL, $5)`,
          [restaurantId, targetUserId, actorUserId, target.rows[0].role, reason],
        );
        return true;
      });
    },
    async exportReservations(userId, restaurantId, fromDate, toDate) {
      return withAuthenticatedUser(pool, userId, async (client) => {
        const membership = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND restaurant_id = $2 LIMIT 1`,
          [userId, restaurantId],
        );
        if (!membership.rowCount) {
          return null;
        }
        const result = await client.query<ReservationRow>(
          `SELECT reservation.id, reservation.status::text AS status,
                  reservation.starts_at, reservation.ends_at,
                  reservation.party_size_current, reservation.revision,
                  guest.name AS guest_name,
                  guest.phone AS guest_phone,
                  array_agg(restaurant_table.name ORDER BY restaurant_table.name)
                    FILTER (WHERE restaurant_table.id IS NOT NULL) AS table_names,
                  array_agg(restaurant_table.id::text ORDER BY restaurant_table.name)
                    FILTER (WHERE restaurant_table.id IS NOT NULL) AS table_ids
           FROM reservations reservation
           JOIN restaurants rest ON rest.id = reservation.restaurant_id
           LEFT JOIN guests guest ON guest.id = reservation.guest_id
           LEFT JOIN reservation_tables assignment ON assignment.reservation_id = reservation.id
           LEFT JOIN restaurant_tables restaurant_table ON restaurant_table.id = assignment.table_id
           WHERE reservation.restaurant_id = $1
             AND reservation.starts_at >= (($2::date)::timestamp AT TIME ZONE rest.time_zone)
             AND reservation.starts_at < ((($3::date + 1)::timestamp) AT TIME ZONE rest.time_zone)
           GROUP BY reservation.id, guest.name, guest.phone
           ORDER BY reservation.starts_at, reservation.id`,
          [restaurantId, fromDate, toDate],
        );
        return result.rows.map((row) => ({
          id: row.id,
          status: reservationStatusSchema.parse(row.status),
          revision: row.revision,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          partySize: row.party_size_current,
          guestName: row.guest_name,
          guestPhone: row.guest_phone,
          tables: row.table_names ?? [],
          tableIds: row.table_ids ?? [],
        }));
      });
    },
  };
}

function isExclusionViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    error.code === "23P01";
}
