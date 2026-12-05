import type { Pool, PoolClient, QueryResultRow } from "pg";

import {
  findAvailableTableSets,
  isActiveOccupancy,
  overlaps,
  type Occupancy,
  type TableCapacity,
  type TableCombination,
} from "./domain/reservations";

export type ReservationQueryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

interface ScheduleRow extends QueryResultRow {
  starts_at: Date;
  ends_at: Date;
  duration_minutes: number;
  cleanup_minutes: number;
  hold_minutes: number;
  maximum_party_size: number;
  booking_terms_version: string;
  privacy_notice_version: string;
  cancellation_notice_minutes: number | null;
}

interface TableRow extends QueryResultRow {
  id: string;
  name: string;
  min_capacity: number;
  standard_capacity: number;
  max_capacity: number;
  online_bookable: boolean;
  area_online_bookable: boolean;
  closed: boolean;
  dining_area_id: string;
  area_name: string;
  shape: FloorPlanTable["shape"];
  x: string;
  y: string;
  width: string;
  height: string;
  rotation: number;
}

interface OccupancyRow extends QueryResultRow {
  table_id: string;
  starts_at: Date;
  ends_at: Date;
  status: Occupancy["status"];
  hold_expires_at: Date | null;
}

interface CombinationRow extends QueryResultRow {
  id: string;
  table_ids: string[];
}

export interface AvailabilityRequest {
  restaurantId: string;
  date: string;
  time: string;
  partySize: number;
}

export type AvailableTableSet = ReturnType<typeof findAvailableTableSets>[number] & {
  tableNames: string[];
};

export interface ReservationTiming {
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  cleanupMinutes: number;
  holdMinutes: number;
  maximumPartySize: number;
  bookingTermsVersion: string;
  privacyNoticeVersion: string;
  cancellationNoticeMinutes: number | null;
}

export interface ReservationLegalConfiguration {
  onlineBookingEnabled: boolean;
  clientBookingEnabled: boolean;
  bookingTermsVersion: string;
  privacyNoticeVersion: string;
  bookingTermsUrl: string | null;
  privacyNoticeUrl: string | null;
  clientBookingTermsVersion: string | null;
  clientPrivacyNoticeVersion: string | null;
  legalDocumentsConfigured: boolean;
}

export interface FloorPlanTable {
  id: string;
  name: string;
  areaId: string;
  shape: "rectangular" | "square" | "round";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  minCapacity: number;
  maxCapacity: number;
  status: "available" | "held" | "occupied" | "blocked" | "closed" | "not_bookable" | "unsuitable";
  /** Id of the single-table set selecting this table, or null if it cannot be booked alone now. */
  tableSetId: string | null;
}

export interface FloorPlan {
  areas: { id: string; name: string }[];
  tables: FloorPlanTable[];
}

export interface AvailabilityResult {
  timing: ReservationTiming;
  tableSets: AvailableTableSet[];
  floorPlan: FloorPlan;
}

export interface FindAvailabilityOptions {
  allowWhenBookingDisabled?: boolean;
  excludeReservationId?: string;
}

export class AvailabilityError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function isHttpsDocumentUrl(value: string | null): boolean {
  if (!value) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password;
  } catch {
    return false;
  }
}

function isConfiguredDocumentVersion(value: string | null): boolean {
  const version = value?.trim();
  return Boolean(version && !/^demo(?:[-_ ]|$)/i.test(version));
}

export async function resolveReservationLegalConfiguration(
  queryable: ReservationQueryable,
  restaurantId: string,
): Promise<ReservationLegalConfiguration | null> {
  const result = await queryable.query<{
    online_booking_enabled: boolean;
    booking_terms_version: string;
    privacy_notice_version: string;
    booking_terms_url: string | null;
    privacy_notice_url: string | null;
    client_reservations_enabled: string | null;
    client_reservations_flag: string | null;
    client_booking_terms_version: string | null;
    client_privacy_notice_version: string | null;
  }>(
    `SELECT ar.online_booking_enabled,
            ar.booking_terms_version,
            ar.privacy_notice_version,
            rc.client_data #>> '{reservations,bookingTermsUrl}' AS booking_terms_url,
            rc.client_data #>> '{reservations,privacyNoticeUrl}' AS privacy_notice_url,
            rc.client_data #>> '{reservations,enabled}'
              AS client_reservations_enabled,
            rc.client_data #>> '{settings,featureFlags,enableReservations}'
              AS client_reservations_flag,
            rc.client_data #>> '{reservations,bookingTermsVersion}'
              AS client_booking_terms_version,
            rc.client_data #>> '{reservations,privacyNoticeVersion}'
              AS client_privacy_notice_version
     FROM availability_rules ar
     LEFT JOIN restaurant_content rc ON rc.restaurant_id = ar.restaurant_id
     WHERE ar.restaurant_id = $1`,
    [restaurantId],
  );
  const configuration = result.rows[0];
  if (!configuration) {
    return null;
  }

  const legalDocumentsConfigured =
    isHttpsDocumentUrl(configuration.booking_terms_url) &&
    isHttpsDocumentUrl(configuration.privacy_notice_url) &&
    isConfiguredDocumentVersion(configuration.booking_terms_version) &&
    isConfiguredDocumentVersion(configuration.privacy_notice_version) &&
    configuration.client_booking_terms_version ===
      configuration.booking_terms_version &&
    configuration.client_privacy_notice_version ===
      configuration.privacy_notice_version;

  return {
    onlineBookingEnabled: configuration.online_booking_enabled,
    clientBookingEnabled:
      configuration.client_reservations_enabled === "true" &&
      configuration.client_reservations_flag === "true",
    bookingTermsVersion: configuration.booking_terms_version,
    privacyNoticeVersion: configuration.privacy_notice_version,
    bookingTermsUrl: configuration.booking_terms_url,
    privacyNoticeUrl: configuration.privacy_notice_url,
    clientBookingTermsVersion: configuration.client_booking_terms_version,
    clientPrivacyNoticeVersion: configuration.client_privacy_notice_version,
    legalDocumentsConfigured,
  };
}

export async function resolveReservationTiming(
  queryable: ReservationQueryable,
  request: AvailabilityRequest,
  allowWhenBookingDisabled = false,
): Promise<ReservationTiming> {
  const result = await queryable.query<ScheduleRow>(
    `SELECT
       (($2::date + $3::time) AT TIME ZONE r.time_zone) AS starts_at,
       (($2::date + $3::time) AT TIME ZONE r.time_zone)
         + make_interval(mins => s.duration_minutes + s.cleanup_minutes) AS ends_at,
       s.duration_minutes,
       s.cleanup_minutes,
       ar.hold_minutes,
       ar.maximum_party_size,
       ar.booking_terms_version,
       ar.privacy_notice_version,
       ar.cancellation_notice_minutes
     FROM restaurants r
     JOIN availability_rules ar ON ar.restaurant_id = r.id
     JOIN service_shifts s
       ON s.restaurant_id = r.id
       AND s.day_of_week = EXTRACT(DOW FROM $2::date)::smallint
       AND s.enabled
       AND $3::time >= s.starts_at
       AND $3::time < s.ends_at
       AND make_interval(mins => s.duration_minutes + s.cleanup_minutes)
         <= (s.ends_at - $3::time)
       AND mod(
         extract(epoch FROM ($3::time - s.starts_at)) / 60,
         s.slot_interval_minutes
       ) = 0
     WHERE r.id = $1
       AND ($5::boolean OR ar.online_booking_enabled)
       AND $4::smallint <= ar.maximum_party_size
       AND (($2::date + $3::time) AT TIME ZONE r.time_zone) > now()
       AND (
         (($2::date + $3::time) AT TIME ZONE r.time_zone)
           AT TIME ZONE r.time_zone
       ) = ($2::date + $3::time)
       AND (
         EXISTS (
           SELECT 1
           FROM availability_exceptions exception
           WHERE exception.restaurant_id = r.id
             AND exception.service_date = $2::date
             AND NOT exception.closed
             AND $3::time >= exception.opens_at
             AND $3::time < exception.closes_at
         )
         OR (
           NOT EXISTS (
             SELECT 1
             FROM availability_exceptions exception
             WHERE exception.restaurant_id = r.id
               AND exception.service_date = $2::date
           )
           AND EXISTS (
             SELECT 1
             FROM opening_hours oh
             WHERE oh.restaurant_id = r.id
               AND oh.day_of_week = s.day_of_week
               AND NOT oh.closed
               AND $3::time >= oh.opens_at
               AND $3::time < oh.closes_at
           )
         )
       )
       AND NOT EXISTS (
         SELECT 1
         FROM availability_exceptions exception
         WHERE exception.restaurant_id = r.id
           AND exception.service_date = $2::date
           AND exception.closed
       )
       AND NOT EXISTS (
         SELECT 1
         FROM closures c
         WHERE c.restaurant_id = r.id
           AND c.dining_area_id IS NULL
           AND c.table_id IS NULL
           AND c.starts_at < (
             (($2::date + $3::time) AT TIME ZONE r.time_zone)
               + make_interval(mins => s.duration_minutes + s.cleanup_minutes)
           )
           AND c.ends_at > (($2::date + $3::time) AT TIME ZONE r.time_zone)
       )
     LIMIT 1`,
    [
      request.restaurantId,
      request.date,
      request.time,
      request.partySize,
      allowWhenBookingDisabled,
    ],
  );

  const schedule = result.rows[0];
  if (!schedule) {
    throw new AvailabilityError(404, "No service is available at that time");
  }
  if (
    !Number.isInteger(request.partySize) ||
    request.partySize < 1 ||
    request.partySize > schedule.maximum_party_size
  ) {
    throw new AvailabilityError(400, "Party size is outside the allowed range");
  }

  return {
    startsAt: schedule.starts_at,
    endsAt: schedule.ends_at,
    durationMinutes: schedule.duration_minutes,
    cleanupMinutes: schedule.cleanup_minutes,
    holdMinutes: schedule.hold_minutes,
    maximumPartySize: schedule.maximum_party_size,
    bookingTermsVersion: schedule.booking_terms_version,
    privacyNoticeVersion: schedule.privacy_notice_version,
    cancellationNoticeMinutes: schedule.cancellation_notice_minutes,
  };
}

export async function findAvailability(
  queryable: ReservationQueryable,
  request: AvailabilityRequest,
  now: Date = new Date(),
  options: FindAvailabilityOptions = {},
): Promise<AvailabilityResult> {
  const timing = await resolveReservationTiming(
    queryable,
    request,
    options.allowWhenBookingDisabled,
  );
  const tablesResult = await queryable.query<TableRow>(
    `SELECT t.id,
            t.name,
            t.min_capacity,
            t.standard_capacity,
            t.max_capacity,
            t.online_bookable,
            a.online_bookable AS area_online_bookable,
            EXISTS (
              SELECT 1
              FROM closures c
              WHERE c.restaurant_id = $1
                AND (c.dining_area_id = a.id OR c.table_id = t.id)
                AND c.starts_at < $3
                AND c.ends_at > $2
            ) AS closed,
            t.dining_area_id,
            a.name AS area_name,
            t.shape,
            t.x,
            t.y,
            t.width,
            t.height,
            t.rotation
     FROM restaurant_tables t
     JOIN dining_areas a ON a.id = t.dining_area_id
     WHERE a.restaurant_id = $1
       AND t.active
     ORDER BY t.name, t.id`,
    [request.restaurantId, timing.startsAt, timing.endsAt],
  );

  const tableIds = tablesResult.rows.map((table) => table.id);
  if (tableIds.length === 0) {
    return { timing, tableSets: [], floorPlan: { areas: [], tables: [] } };
  }

  const [occupanciesResult, combinationsResult] = await Promise.all([
    queryable.query<OccupancyRow>(
      `SELECT rt.table_id,
              rt.starts_at,
              rt.ends_at,
              rt.status::text AS status,
              r.hold_expires_at
       FROM reservation_tables rt
       JOIN reservations r ON r.id = rt.reservation_id
       WHERE rt.table_id = ANY($1::uuid[])
         AND rt.starts_at < $3
         AND rt.ends_at > $2
         AND r.id IS DISTINCT FROM $4::uuid
         AND r.status IN ('holding', 'awaiting_guarantee', 'confirmed', 'seated')
         AND (
           r.status NOT IN ('holding', 'awaiting_guarantee')
           OR r.hold_expires_at > now()
         )
       UNION ALL
       SELECT b.table_id,
              b.starts_at,
              b.ends_at,
              'blocked' AS status,
              NULL::timestamptz AS hold_expires_at
       FROM table_blocks b
       WHERE b.table_id = ANY($1::uuid[])
         AND b.starts_at < $3
         AND b.ends_at > $2`,
      [
        tableIds,
        timing.startsAt,
        timing.endsAt,
        options.excludeReservationId ?? null,
      ],
    ),
    queryable.query<CombinationRow>(
      `SELECT c.id,
              array_agg(m.table_id::text ORDER BY m.table_id) AS table_ids
       FROM table_combinations c
       JOIN dining_areas a ON a.id = c.dining_area_id
       JOIN table_combination_members m ON m.combination_id = c.id
       JOIN restaurant_tables t ON t.id = m.table_id
       WHERE a.restaurant_id = $1
         AND t.dining_area_id = a.id
       GROUP BY c.id`,
      [request.restaurantId],
    ),
  ]);

  const tables: TableCapacity[] = tablesResult.rows
    .filter((table) => table.area_online_bookable && table.online_bookable && !table.closed)
    .map((table) => ({
    id: table.id,
    minCapacity: table.min_capacity,
    standardCapacity: table.standard_capacity,
    maxCapacity: table.max_capacity,
    onlineBookable: table.online_bookable,
  }));
  const combinations: TableCombination[] = combinationsResult.rows.map(
    (combination) => ({
      id: combination.id,
      tableIds: combination.table_ids,
    }),
  );
  const occupancies: Occupancy[] = occupanciesResult.rows.map((occupancy) => ({
    tableId: occupancy.table_id,
    startsAt: occupancy.starts_at,
    endsAt: occupancy.ends_at,
    status: occupancy.status,
    holdExpiresAt: occupancy.hold_expires_at,
  }));
  const tableNames = new Map(
    tablesResult.rows.map((table) => [table.id, table.name]),
  );

  const tableSets = findAvailableTableSets(
    tables,
    combinations,
    occupancies,
    request.partySize,
    timing.startsAt,
    timing.endsAt,
    now,
  ).map((tableSet) => ({
    ...tableSet,
    tableNames: tableSet.tableIds.map(
      (tableId) => tableNames.get(tableId) ?? tableId,
    ),
  }));
  const singleTableSets = new Map(
    tableSets
      .filter((tableSet) => tableSet.tableIds.length === 1)
      .map((tableSet) => [tableSet.tableIds[0], tableSet.id]),
  );
  const eligibleTableIds = new Set(tableSets.flatMap((tableSet) => tableSet.tableIds));
  const activeOccupancies = occupancies.filter((occupancy) =>
    isActiveOccupancy(occupancy, now) &&
    overlaps(timing.startsAt, timing.endsAt, occupancy.startsAt, occupancy.endsAt),
  );
  const occupiedIds = new Set(
    activeOccupancies.filter((occupancy) => occupancy.status === "confirmed" || occupancy.status === "seated")
      .map((occupancy) => occupancy.tableId),
  );
  const heldIds = new Set(
    activeOccupancies.filter((occupancy) => occupancy.status === "holding" || occupancy.status === "awaiting_guarantee")
      .map((occupancy) => occupancy.tableId),
  );
  const blockedIds = new Set(
    activeOccupancies.filter((occupancy) => occupancy.status === "blocked")
      .map((occupancy) => occupancy.tableId),
  );
  const areas = new Map<string, string>();
  const floorTables = tablesResult.rows.map((table): FloorPlanTable => {
    areas.set(table.dining_area_id, table.area_name);
    const status: FloorPlanTable["status"] =
      !table.area_online_bookable || !table.online_bookable ? "not_bookable"
        : table.closed ? "closed"
          : blockedIds.has(table.id) ? "blocked"
            : occupiedIds.has(table.id) ? "occupied"
              : heldIds.has(table.id) ? "held"
                : eligibleTableIds.has(table.id) ? "available"
                  : "unsuitable";
    return {
      id: table.id,
      name: table.name,
      areaId: table.dining_area_id,
      shape: table.shape,
      x: Number(table.x),
      y: Number(table.y),
      width: Number(table.width),
      height: Number(table.height),
      rotation: table.rotation,
      minCapacity: table.min_capacity,
      maxCapacity: table.max_capacity,
      status,
      tableSetId: singleTableSets.get(table.id) ?? null,
    };
  });

  return {
    timing,
    tableSets,
    floorPlan: {
      areas: [...areas].map(([id, name]) => ({ id, name })),
      tables: floorTables,
    },
  };
}
