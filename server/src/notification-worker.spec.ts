import { describe, expect, it, vi } from "vitest";

import { processPendingNotifications } from "./notification-worker";

describe("notification worker", () => {
  it("does nothing while no webhook is configured", async () => {
    const pool = { connect: vi.fn() } as never;
    await expect(processPendingNotifications(pool)).resolves.toBe(0);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("posts notification metadata without PII", async () => {
    const rows = [{
      id: "00000000-0000-4000-8000-000000000001",
      reservation_id: "00000000-0000-4000-8000-000000000002",
      event_type: "reservation_confirmed",
      dedupe_key: "confirm:one",
      attempt_count: 0,
    }];
    const client = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("FROM notifications")) {
          return { rows };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = {
      connect: vi.fn(async () => client),
    } as never;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.stringify(JSON.parse(String(init?.body)));
      expect(body).not.toContain("guest");
      expect(body).not.toContain("phone");
      return new Response(null, {
        status: 204,
        headers: { "x-provider-reference": "provider-1" },
      });
    }) as typeof fetch;

    await expect(processPendingNotifications(pool, {
      webhookUrl: "https://provider.example.test/notify",
      webhookSecret: "a-worker-secret-with-at-least-32-characters",
      fetchImpl,
    })).resolves.toBe(1);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
