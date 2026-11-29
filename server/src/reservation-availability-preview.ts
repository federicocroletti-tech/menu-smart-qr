function isTestDatabaseHost(hostname: string): boolean {
  const normalizedHostname = hostname.toLowerCase();
  return normalizedHostname === "localhost" ||
    normalizedHostname === "127.0.0.1" ||
    normalizedHostname === "::1" ||
    normalizedHostname === "[::1]" ||
    normalizedHostname.endsWith(".neon.tech");
}

export function isReservationAvailabilityPreviewEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  if (environment["RESERVATION_AVAILABILITY_PREVIEW"] !== "true") {
    return false;
  }
  if (environment["NODE_ENV"] === "production") {
    throw new Error("Availability preview cannot run in production");
  }

  for (const key of ["DATABASE_URL", "RESERVATION_TEST_DATABASE_URL"]) {
    const connectionString = environment[key];
    if (!connectionString) {
      throw new Error(
        "Availability preview requires DATABASE_URL and RESERVATION_TEST_DATABASE_URL",
      );
    }

    let hostname: string;
    try {
      hostname = new URL(connectionString).hostname;
    } catch {
      throw new Error(`${key} must be a valid test database URL`);
    }
    if (!isTestDatabaseHost(hostname)) {
      throw new Error("Availability preview is restricted to local PostgreSQL or Neon");
    }
  }

  return true;
}
