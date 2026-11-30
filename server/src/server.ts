import { createApp } from "./app";
import { createSupabaseTokenVerifier } from "./auth";
import { createRestaurantContentStore } from "./content-database";
import { createPool } from "./database";
import { isReservationAvailabilityPreviewEnabled } from "./reservation-availability-preview";
import { expireExpiredHolds } from "./reservation-service";
import { createTenantStore } from "./tenant-database";
import { processPendingNotifications } from "./notification-worker";

const port = Number(process.env["PORT"] ?? "3000");
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port");
}

const environment = process.env["ENVIRONMENT"] ?? "local";
if (!["local", "staging", "production"].includes(environment)) {
  throw new Error("ENVIRONMENT must be one of: local, staging, production");
}

if (!process.env["IDEMPOTENCY_SECRET"] || process.env["IDEMPOTENCY_SECRET"].length < 32) {
  throw new Error("IDEMPOTENCY_SECRET must contain at least 32 characters");
}

const availabilityPreviewEnabled = isReservationAvailabilityPreviewEnabled();
const tokenVerifier = availabilityPreviewEnabled
  ? { async verify() { return null; } }
  : createSupabaseTokenVerifier();
const pool = createPool();
const app = createApp(
  pool,
  tokenVerifier,
  createTenantStore(pool),
  createRestaurantContentStore(pool),
  { availabilityPreviewEnabled },
);
if (availabilityPreviewEnabled) {
  console.log(
    "Availability-only preview enabled; authenticated routes and reservation operations are disabled",
  );
}
const onListening = () => {
  console.log(`Reservation API listening on port ${port}`);
};
const server = availabilityPreviewEnabled
  ? app.listen(port, "127.0.0.1", onListening)
  : app.listen(port, onListening);

const cleanupTimer = setInterval(() => {
  void expireExpiredHolds(pool).catch(() => {
    console.error("Expired reservation hold cleanup failed");
  });
}, 60_000);
cleanupTimer.unref();
void expireExpiredHolds(pool).catch(() => {
  console.error("Initial expired reservation hold cleanup failed");
});

const notificationTimer = setInterval(() => {
  void processPendingNotifications(pool, {
    webhookUrl: process.env["NOTIFICATION_WEBHOOK_URL"],
    webhookSecret: process.env["NOTIFICATION_WEBHOOK_SECRET"],
  }).catch(() => {
    console.error("Notification outbox processing failed");
  });
}, 30_000);
notificationTimer.unref();
void processPendingNotifications(pool, {
  webhookUrl: process.env["NOTIFICATION_WEBHOOK_URL"],
  webhookSecret: process.env["NOTIFICATION_WEBHOOK_SECRET"],
}).catch(() => {
  console.error("Initial notification outbox processing failed");
});

function shutdown(): void {
  clearInterval(cleanupTimer);
  clearInterval(notificationTimer);
  server.close(() => {
    void pool.end().finally(() => {
      process.exitCode = 0;
    });
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
