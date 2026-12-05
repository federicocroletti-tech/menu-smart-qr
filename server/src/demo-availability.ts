import { findAvailableTableSets, type Occupancy } from "./domain/reservations";

const startsAt = new Date("2030-01-01T20:00:00Z");
const endsAt = new Date("2030-01-01T21:30:00Z");
const tables = [
  { id: "t1", name: "T1", x: 0.12, y: 0.18 },
  { id: "t2", name: "T2", x: 0.62, y: 0.18 },
  { id: "t3", name: "T3", x: 0.12, y: 0.62 },
  { id: "t4", name: "T4", x: 0.62, y: 0.62 },
].map((table) => ({
  ...table,
  minCapacity: 1,
  standardCapacity: 4,
  maxCapacity: 4,
  onlineBookable: true,
}));
const combinations = [{ id: "t1-t2", tableIds: ["t1", "t2"] }];
const occupancies: Occupancy[] = [
  { tableId: "t3", status: "confirmed", startsAt, endsAt },
  { tableId: "t4", status: "blocked", startsAt, endsAt },
];

export function demoAvailability(date: string, time: string, partySize: number) {
  const tableSets = findAvailableTableSets(
    tables, combinations, occupancies, partySize, startsAt, endsAt, startsAt,
  ).map((set) => ({
    ...set,
    tableNames: set.tableIds.map((id) => tables.find((table) => table.id === id)?.name ?? id),
  }));
  const eligible = new Set(tableSets.flatMap((set) => set.tableIds));
  return {
    date,
    time,
    partySize,
    durationMinutes: 90,
    available: tableSets.length > 0,
    tableSets,
    floorPlan: {
      areas: [{ id: "demo-room", name: "Sala demo" }],
      tables: tables.map((table) => ({
        id: table.id,
        name: table.name,
        areaId: "demo-room",
        shape: "square" as const,
        x: table.x,
        y: table.y,
        width: 0.2,
        height: 0.2,
        rotation: 0,
        minCapacity: table.minCapacity,
        maxCapacity: table.maxCapacity,
        status: table.id === "t3" ? "occupied" as const
          : table.id === "t4" ? "blocked" as const
            : eligible.has(table.id) ? "available" as const : "unsuitable" as const,
        tableSetId: tableSets.find((set) =>
          set.tableIds.length === 1 && set.tableIds[0] === table.id,
        )?.id ?? null,
      })),
    },
  };
}
