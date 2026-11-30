# Staging Runbook

## Purpose

Use one isolated staging Supabase project and one staging database for pre-release
validation. Never point staging at the production database or reuse production PII.

## Before deployment

1. Create separate Supabase staging Auth and PostgreSQL resources.
2. Configure synthetic users and restaurant memberships.
3. Set `ENVIRONMENT=staging` in both Render services.
4. Set `DATABASE_URL`, `DATABASE_PASSWORD`, `DATABASE_SSL=verify-full`,
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ALLOWED_ORIGINS`,
   `API_BASE_URL` and the notification values only through provider secrets.
5. Verify the staging API host differs from the production API host.
6. Apply migrations and seed only synthetic tenant content.

## Deploy

Deploy `render.staging.yaml` only after the provider's staging service names and
environment secrets have been reviewed.

## Verification

- Run the production build and unit suites.
- Run the browser E2E suite against synthetic tenant routes.
- Run the PostgreSQL reservation suite with synthetic two-tenant fixtures.
- Verify owner, admin and staff permissions.
- Verify hold, confirmation, modification and cancellation end-to-end.
- Verify notification outbox delivery with a non-production webhook.
- Verify no production reservation or guest data exists in staging.

## Promotion

Promotion is permitted only after CI is green, migrations are additive and
backup/rollback steps are documented. Do not copy database dumps containing PII
from production to staging.
