import { createHmac } from "node:crypto";
import type { Pool } from "pg";

export interface NotificationWorkerOptions {
  webhookUrl?: string;
  webhookSecret?: string;
  batchSize?: number;
  maxAttempts?: number;
  fetchImpl?: typeof fetch;
}

interface QueuedNotification {
  id: string;
  reservation_id: string;
  event_type: string;
  dedupe_key: string | null;
  attempt_count: number;
}

export async function processPendingNotifications(
  pool: Pool,
  options: NotificationWorkerOptions = {},
): Promise<number> {
  if (!options.webhookUrl) {
    return 0;
  }

  const batchSize = options.batchSize ?? 20;
  const maxAttempts = options.maxAttempts ?? 5;
  const fetchImpl = options.fetchImpl ?? fetch;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<QueuedNotification>(
      `SELECT id, reservation_id, event_type, dedupe_key, attempt_count
       FROM notifications
       WHERE status IN ('queued', 'retry')
         AND available_at <= now()
         AND attempt_count < $2
       ORDER BY available_at, created_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize, maxAttempts],
    );

    let processed = 0;
    for (const notification of result.rows) {
      const payload = JSON.stringify({
        id: notification.id,
        reservationId: notification.reservation_id,
        eventType: notification.event_type,
        dedupeKey: notification.dedupe_key,
      });
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (options.webhookSecret) {
        headers["x-menu-smart-qr-signature"] = createHmac(
          "sha256",
          options.webhookSecret,
        ).update(payload).digest("hex");
      }

      try {
        const response = await fetchImpl(options.webhookUrl, {
          method: "POST",
          headers,
          body: payload,
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
          throw new Error(`Notification webhook returned ${response.status}`);
        }
        await client.query(
          `UPDATE notifications
           SET status = 'sent',
               sent_at = now(),
               attempt_count = attempt_count + 1,
               provider_reference = $2
           WHERE id = $1`,
          [notification.id, response.headers.get("x-provider-reference")?.slice(0, 255) ?? null],
        );
      } catch {
        const attemptCount = notification.attempt_count + 1;
        await client.query(
          `UPDATE notifications
           SET status = $2,
               attempt_count = $3,
               available_at = now() + make_interval(mins => CASE
                 WHEN $3 >= $4 THEN 60
                 ELSE $3 * 5
               END)
           WHERE id = $1`,
          [
            notification.id,
            attemptCount >= maxAttempts ? "failed" : "retry",
            attemptCount,
            maxAttempts,
          ],
        );
      }
      processed += 1;
    }
    await client.query("COMMIT");
    return processed;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
