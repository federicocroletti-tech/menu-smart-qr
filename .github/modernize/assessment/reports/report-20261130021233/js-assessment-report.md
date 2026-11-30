# JavaScript/TypeScript Dependency Assessment

Assessment timestamp: 2026-11-30 UTC

Repository: `federicocroletti-tech/menu-smart-qr`

Branch: `main`

Project size:

- Total source LOC: 12,780
- Primary language: JavaScript/TypeScript
- Top-level visible directories: 12
- Git repository: yes

## Validation Results

- `npm run server:build`: passed
- Angular unit tests: 20 files and 81 tests passed
- Server tests: 45 passed, 4 skipped
- PostgreSQL integration suite: skipped in this local run because the dedicated test database was not configured
- `npm run build`: passed
- Playwright Chromium E2E: 3 tests passed
- `npm audit --audit-level=high`: 0 vulnerabilities

## npm-check-updates

### Patch updates

- `@capacitor/android`: `^8.6.2` -> `^8.6.3`
- `@capacitor/cli`: `^8.6.2` -> `^8.6.3`
- `@capacitor/core`: `^8.6.2` -> `^8.6.3`
- `@capacitor/ios`: `^8.6.2` -> `^8.6.3`
- `@ionic/angular`: `^9.0.10` -> `^9.0.14`
- `rxjs`: `~7.8.0` -> `~7.8.2`

### Minor updates

- `prettier`: `^3.8.1` -> `^3.10.1`
- `tslib`: `^2.3.0` -> `^2.9.1`

### Major updates

- `@types/node`: `^20.17.19` -> `^26.6.11`
- `jsdom`: `^28.0.0` -> `^31.0.1`
- `typescript`: `~6.0.2` -> `~7.0.2`
- `vitest`: `^4.1.12` -> `^5.1.2`

### Major version-zero update

- `zone.js`: `~0.15.0` -> `~0.16.3`

## Assessment Notes

The repository is a deployable Angular 22/PWA/Capacitor frontend with a Node.js/Express and PostgreSQL backend. The dependency set has no known npm audit vulnerabilities and the patch-level updates should be reviewed together, with major updates deferred because they require separate compatibility validation.

The production blockers are operational and architectural rather than dependency failures:

- Pizzeria Vesuvio and the current demo table data are explicitly non-operational.
- Public booking remains disabled for the demo until approved legal documents and versions are configured.
- PostgreSQL RLS and cross-tenant behavior have not been verified against a live Supabase project.
- The project lacks a protected owner invitation/bootstrap workflow and a menu/profile/editor API.
- QR/tenant routing, tenant-aware SEO, and end-to-end booking across two real tenants are incomplete.
- Notification delivery is represented by an outbox, but no worker/provider integration is implemented.
- Staging is not defined separately from production; only the free-tier production configuration is present.
