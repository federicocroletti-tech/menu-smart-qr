import type { PoolClient } from "pg";

export async function lockReservationTables(
  client: PoolClient,
  restaurantId: string,
  tableIds: readonly string[],
): Promise<void> {
  const sortedTableIds = [...new Set(tableIds)].sort();
  for (const tableId of sortedTableIds) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [JSON.stringify(["reservation-table", restaurantId, tableId])],
    );
  }
}
