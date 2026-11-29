import { randomBytes } from "node:crypto";

if (process.env.NODE_ENV === "production") {
  throw new Error("Availability preview cannot run in production");
}

process.env.RESERVATION_AVAILABILITY_PREVIEW = "true";
process.env.IDEMPOTENCY_SECRET = randomBytes(32).toString("base64url");
