import { describe, expect, it } from "vitest";

import { isReservationAvailabilityPreviewEnabled } from "./reservation-availability-preview";

describe("reservation availability preview configuration", () => {
  const testEnvironment = {
    RESERVATION_AVAILABILITY_PREVIEW: "true",
    NODE_ENV: "development",
    DATABASE_URL: "postgres://test@ep-test.eu-central-1.aws.neon.tech/menu",
    RESERVATION_TEST_DATABASE_URL:
      "postgres://test@ep-test.eu-central-1.aws.neon.tech/menu",
  };

  it("enables only for an explicit flag and local or Neon test database URLs", () => {
    expect(isReservationAvailabilityPreviewEnabled(testEnvironment)).toBe(true);
    expect(isReservationAvailabilityPreviewEnabled({
      ...testEnvironment,
      RESERVATION_AVAILABILITY_PREVIEW: "false",
    })).toBe(false);
  });

  it("rejects production and non-test database configurations", () => {
    expect(() => isReservationAvailabilityPreviewEnabled({
      ...testEnvironment,
      NODE_ENV: "production",
    })).toThrow("cannot run in production");
    expect(() => isReservationAvailabilityPreviewEnabled({
      ...testEnvironment,
      DATABASE_URL: "postgres://user@db.example.com/menu",
    })).toThrow("restricted to local PostgreSQL or Neon");
  });
});
