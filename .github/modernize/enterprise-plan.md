# Menu Smart QR Enterprise Consolidation Plan

## Scope

Convert the verified existing application into a stable, multi-tenant SaaS product without
creating a parallel application. The plan covers tenant isolation, provisioning, content
editing, QR and SEO, operational notifications, environment separation, security, privacy,
accessibility and commercial demo readiness.

## Verified Baseline

- Angular 22 standalone frontend, Ionic controls and Capacitor Android/iOS packaging.
- Express 5 API and PostgreSQL persistence.
- Supabase Auth, tenant memberships and RLS migrations.
- Reservation holds, confirmations, modifications, cancellation, revision checks and idempotency.
- Staff dashboard for reservations, rules, exceptions and table blocks.
- Pizzeria Vesuvio is explicitly a disabled fictional demo.
- 81 frontend unit tests, 45 server unit tests, 3 Playwright tests and a production build pass.
- npm audit reports 0 vulnerabilities.

## Known Blockers

- Live cross-tenant RLS verification is incomplete.
- Production provisioning and owner bootstrap are manual or absent.
- Menu, profile, hours and legal configuration lack an authenticated editor.
- Slug routing exists; custom domains and tenant-specific QR/SEO are incomplete.
- Notification outbox delivery is not implemented.
- No staging environment is declared.
- Patch updates are available, while major framework upgrades require separate compatibility work.

## Requirements

| REQ | Requirement |
|---|---|
| REQ-001 | Preserve the existing public menu and demo fallback behavior. |
| REQ-002 | Enforce tenant isolation for every staff API and database operation. |
| REQ-003 | Restrict mutations to owner/admin and staff reads to staff/owner/admin. |
| REQ-004 | Provide a protected owner bootstrap and membership invitation/removal workflow. |
| REQ-005 | Provide authenticated editing for profile, menu, allergens and operating configuration. |
| REQ-006 | Separate draft, published and previous tenant content with rollback. |
| REQ-007 | Generate tenant-specific QR URLs and expose tenant-aware SEO metadata. |
| REQ-008 | Deliver queued reservation notifications through a configured provider. |
| REQ-009 | Separate local, staging and production configuration. |
| REQ-010 | Add cross-tenant, privacy, security, availability and accessibility tests. |
| REQ-011 | Keep the demo permanently safe and visibly non-operational until real data/legal approval exist. |
| REQ-012 | Apply available patch dependency updates after testing. |

## Implementation Tranches

### P1: Isolation and CI

1. Extend PostgreSQL integration tests with two tenants and two staff users.
2. Verify membership reads, cross-tenant reads/writes, missing membership and role boundaries.
3. Add an API test mode that executes all existing HTTP contracts against PostgreSQL.
4. Add local/staging production guards for migration and seed commands.

### P2: Provisioning and Membership

1. Add owner bootstrap and tenant provisioning APIs.
2. Add invitation, role update and removal operations.
3. Add audit events for membership changes.
4. Expose only authorized membership operations in the admin UI.

### P3: Tenant Content Editor

1. Add owner/admin profile and contact editing.
2. Add category/menu/allergen editing with validation.
3. Add opening-hours, reservation rules and legal-link editing.
4. Implement draft publication and previous-version rollback.
5. Keep public endpoints read-only and tenant-scoped.

### P4: QR and Tenant Navigation

1. Support canonical host/slug resolution.
2. Generate QR links and tenant-specific metadata.
3. Validate custom-domain configuration before publication.
4. Add browser tests for two tenants and mobile navigation.

### P5: Notifications

1. Implement a bounded notification worker.
2. Use provider configuration only from server secrets.
3. Retry safely with dedupe and outbox status.
4. Add no-PII logs and provider credential redaction.

### P6: Environment and Operations

1. Add staging configuration and deployment parity.
2. Add migration backup/check/rollback documentation.
3. Add health, readiness and startup configuration validation.
4. Add restore and backup verification procedures.

### P7: Commercial and Legal Demo

1. Keep demo reservations disabled in every public runtime.
2. Add explicit demo labels and remove any draft legal documents from collection flows.
3. Add tenant publication checklist and legal owner signoff.
4. Add privacy retention and deletion procedures.

## Task Breakdown

- [ ] T001 [P1] Add cross-tenant PostgreSQL fixtures and tenant A/B role fixtures.
- [ ] T002 [P1] Test public tenant content isolation and cross-tenant reservation denial.
- [ ] T003 [P1] Test staff list/read/write/export denial across tenants.
- [ ] T004 [P1] Test owner/admin/staff role boundaries for every mutation.
- [ ] T005 [P1] Add migration and seed environment guard tests.
- [ ] T006 [P2] Implement protected tenant provisioning and owner bootstrap.
- [ ] T007 [P2] Implement invitation, role update and membership removal APIs.
- [ ] T008 [P2] Add membership audit events and UI controls.
- [ ] T009 [P3] Add authenticated profile/content update APIs.
- [ ] T010 [P3] Add menu/allergen/category validation and updates.
- [ ] T011 [P3] Add draft/publish/rollback for tenant content.
- [ ] T012 [P3] Add owner/admin editor UI sections.
- [ ] T013 [P4] Add canonical tenant resolver and tenant-specific QR metadata.
- [ ] T014 [P4] Add cross-tenant browser E2E coverage.
- [ ] T015 [P5] Implement notification worker and provider adapter.
- [ ] T016 [P5] Add retry/dedupe and secret-safe logging tests.
- [ ] T017 [P6] Add staging configuration and deployment runbook.
- [ ] T018 [P6] Add migration backup and restore verification script.
- [ ] T019 [P7] Finalize demo legal safety guards and publication checklist.
- [ ] T020 [P7] Apply and test approved patch dependency updates.

## Stop Conditions

Live provider operations require credentials and owner approval:

- Supabase production/staging projects and service configuration.
- Render staging/production environments.
- Notification provider account and approved templates.
- Real tenant, menu, legal document and QR ownership data.
- Commercial pricing, retention, support and contract decisions.

## Progress

- [x] Assessment report and enterprise plan committed.
- [x] Compatible Capacitor, Ionic, RxJS, tslib, Prettier and package updates applied.
- [x] Explicit PostgreSQL reservation test runner added.
- [x] Notification outbox worker with signature, retries and bounded processing added.
- [x] Staging Render configuration and runbook added.
- [x] Tenant-specific QR URL and downloadable image added to the backoffice.
- [x] Protected platform tenant provisioning API and environment key added.
- [x] Owner/admin tenant content draft, publish and rollback schema added.
- [x] Membership invitation, role update and removal APIs with audit added.
- [x] Backoffice content and membership editor sections added.
- [x] Tenant-specific dynamic canonical and Open Graph URL generated by the Angular SEO service.
- [ ] Live two-tenant RLS verification on Supabase: requires staging/production credentials.
- [ ] Owner invitation/bootstrap and membership UI: requires a provisioning policy decision and Supabase users.
- [ ] Menu/profile/content editor: requires domain schema, UX signoff and publication workflow.
- [ ] Notification provider delivery: requires an approved provider account and webhook secret.
- [ ] Custom domains and canonical tenant SEO: requires real domains and DNS ownership.
- [ ] Real legal documents and tenant data: requires owner approval.

## Requirement Mapping

| REQ | Plan Items | Evidence |
|---|---|---|
| REQ-001 | P1, P4, P7 | Existing menu routes, fallback service and E2E tests |
| REQ-002 | P1, P2, P3 | PostgreSQL RLS, tenant store, cross-tenant tests |
| REQ-003 | P1, P2 | Staff authorization middleware and role tests |
| REQ-004 | P2 | Provisioning/membership APIs and audit records |
| REQ-005 | P3 | Authenticated content APIs and admin UI |
| REQ-006 | P3 | Draft/public/revision content tables and rollback |
| REQ-007 | P4 | Tenant resolver, QR generator and SEO service |
| REQ-008 | P5 | Notification worker, provider adapter and outbox |
| REQ-009 | P6 | Environment schemas and deployment scripts |
| REQ-010 | P1, P4, P7 | PostgreSQL, HTTP, E2E, npm and accessibility suites |
| REQ-011 | P7 | Demo booking guards and publication checklist |
| REQ-012 | P6, P7 | Updated lockfile and passing CI/build |
