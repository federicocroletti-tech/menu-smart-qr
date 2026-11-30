# Menu Smart QR Constitution

## Principles

- Existing behavior and documented demo compatibility must be preserved.
- Every private mutation must verify authentication, membership, role and restaurant scope on the server.
- Public APIs must expose no guest PII, staff PII or cross-tenant operational data.
- Database constraints and transactions are mandatory for reservation availability and concurrency.
- Demo data must never be treated as real tenant data or used to accept real bookings.
- Approved legal documents and matching versions are required before online booking is enabled.
- Secrets and production data must remain outside source control.
- Changes require focused tests, build verification and a browser accessibility smoke test.

