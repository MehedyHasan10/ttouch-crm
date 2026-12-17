# Centralized CRM — API

REST API for the Centralized CRM: Node.js, Express 5, TypeScript, Prisma 6, PostgreSQL, Zod validation, JWT authentication, Multer uploads, ExcelJS and csv-parse.

## Setup

```bash
cp .env.example .env            # then edit DATABASE_URL, JWT_SECRET and SEED_ADMIN_*
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev                     # http://127.0.0.1:5000/api/v1
```

| Script | Purpose |
|---|---|
| `npm run dev` | Start with reload (tsx watch) |
| `npm run build` / `npm start` | Compile to `dist/` and run in production |
| `npm run typecheck` | Type-check sources and tests |
| `npm test` | Unit + integration tests (needs `.env.test`, see below) |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:migrate:dev` | Create a new migration after editing `schema.prisma` (development only) |
| `npm run db:seed` | Default roles, settings and the first Super Admin. Safe to re-run; never resets passwords |
| `npm run db:studio` | Prisma Studio |

## Configuration (`.env`)

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | — | PostgreSQL connection string |
| `JWT_SECRET` | — | ≥ 32 random characters |
| `HOST` / `PORT` | `127.0.0.1` / `5000` | Bind address |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated browser origins allowed to call the API (also used for the CSRF origin check) |
| `COOKIE_SECURE` | `false` | `true` behind HTTPS |
| `TRUST_PROXY` | `1` | Trusted proxy hops (the Next.js proxy counts as one) used to read client IPs for rate limiting and audit logs |
| `ACCESS_TOKEN_TTL_MINUTES` | `15` | Access-token lifetime |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | "Keep me signed in" lifetime (otherwise 1 day, browser-session cookie) |
| `BCRYPT_ROUNDS` | `12` | Password hashing cost |
| `IMPORT_MAX_FILE_MB` / `IMPORT_MAX_ROWS` | `25` / `30000` | Upload limits per file |
| `IMPORT_CONCURRENCY` | `6` | Rows saved in parallel per import (rows of one customer stay in order) |
| `DATABASE_POOL_SIZE` | `20` | Database connections per API process (ignored if `DATABASE_URL` sets `connection_limit`) |
| `EXPORT_MAX_ROWS` | `100000` | Largest export |
| `SEED_ADMIN_*` | — | First Super Admin created by the seed |

The process validates its configuration on start and exits with a readable message if something is missing.

## Structure

```
prisma/          schema.prisma, migrations/, seed.ts
src/
  config/        env (validated), prisma client, permissions catalog, import field definitions, constants
  routes/        one router per module, mounted at /api/v1 in routes/index.ts
  controllers/   thin HTTP handlers: parse input with Zod, call a service, shape the response
  services/      business logic (customer identity & merge, sales, issues, main data, imports, exports, reports, auth, users, audit)
  validators/    Zod schemas shared by JSON endpoints and spreadsheet rows
  middlewares/   authentication, authorization, origin check, rate limits, uploads, error handling
  utils/         phone/date/money normalisation, Bangladesh geography, spreadsheet I/O, serializers, errors
  app.ts         Express app;  server.ts  process entry point
tests/           unit/ and integration/ (Vitest + Supertest against a real test database)
```

## Key rules implemented in the services

- **Customer identity** (`services/customer-identity.service.ts`): customers are matched by Customer ID (including IDs retired by a merge) and by normalised phone. ID and phone pointing to different customers → `409 CONFLICT`; never auto-merged. A new phone seen with a known ID is added to that customer's contact history.
- **Customer IDs** (`services/customer-id.service.ts`): `PREFIX + number` from a PostgreSQL sequence per prefix (`customer_id_seq_<prefix>`). Sequences never block, so parallel imports can create customers at full speed; IDs already taken (e.g. preserved legacy IDs) are skipped, and a number can be skipped when a save fails.
- **COD** (`services/sale.service.ts`): `price + dc − advance − discount` with `Prisma.Decimal`; negative results are rejected; a supplied COD that differs produces a warning, not a stored value.
- **Address history**: each sale stores its delivery address; the latest order's address becomes the customer's current address.
- **Imports** (`services/import.service.ts`): upload → stored draft → dry-run preview (one batched lookup per identifier type, plus an in-file overlay so later rows see earlier ones) → background commit. Up to 30,000 rows per file. Rows are saved by `IMPORT_CONCURRENCY` parallel workers; rows that share a phone, Customer ID or invoice are grouped onto the same worker and saved in file order, each row in its own transaction. In Skip mode, rows that already exist unchanged are found with bulk lookups and skipped without a transaction, so re-uploading a large sheet takes seconds. Audit entries and row results are written in batches. Interrupted imports are marked failed on restart; re-running in Skip mode completes them without duplicates.
- **Audit**: every create/update/delete/merge/import/export/login is written to `AuditLog` with field-level changes and the related customer (for the profile's activity timeline).

## Authentication & security

- Login with email or username; bcrypt hashes; 5 failed attempts lock the account for 15 minutes; login endpoints are rate-limited.
- Short-lived JWT access token and an opaque, rotating refresh token, both in `HttpOnly`, `SameSite=Lax` cookies (refresh cookie scoped to `/api/v1/auth`). Only a SHA-256 hash of refresh tokens is stored; replaying a rotated token revokes the session. Every request re-checks that the session and user are still active, so revocation is immediate.
- State-changing requests from origins not in `CORS_ORIGINS` are rejected (CSRF defence in addition to SameSite cookies).
- Helmet security headers, JSON body limits, spreadsheet formula-injection protection in CSV exports, server-side permission checks on every route, protection against privilege escalation when assigning roles, and a guard that keeps at least one active Super Admin.

## API reference (`/api/v1`)

Lists accept `page`, `pageSize` (≤ 500), `search`, `sortBy`, `sortDir` and module filters, and return `{ data, meta: { page, pageSize, total, totalPages } }`. Mutations return `{ data, message, warnings? }`. Errors return `{ message, code, details? }` (422 includes `details: [{ field, message }]`). Multi-value filters are comma-separated.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET/PATCH /auth/me`, `POST /auth/change-password`, `GET/DELETE /auth/sessions` |
| Main Data | `GET /main-records`, `GET/PATCH/DELETE /main-records/:id`, `POST /main-records`, `POST /main-records/bulk-delete`, `POST /main-records/export` |
| Customers | `GET /customers`, `GET /customers/search?q=`, `GET /customers/lookup?phone=\|customerId=`, `GET /customers/duplicates`, `POST /customers/duplicates/check`, `GET/PATCH/DELETE /customers/:id`, `GET /customers/:id/{sales,issues,addresses,activity,export}`, `POST /customers`, `POST /customers/bulk-delete`, `POST /customers/export`, `POST /customers/merge/preview`, `POST /customers/merge`, `GET /customers/merges` |
| Sales | `GET /sales`, `GET /sales/summary`, `GET/PATCH/DELETE /sales/:id`, `POST /sales`, `POST /sales/bulk-delete`, `POST /sales/export` |
| Issues | `GET /issues`, `GET /issues/summary`, `GET/PATCH/DELETE /issues/:id`, `POST /issues`, `POST /issues/bulk-delete`, `POST /issues/export` |
| Imports | `GET /imports`, `GET /imports/modules/:module`, `GET /imports/templates/:module?format=xlsx\|csv`, `POST /imports/:module/upload` (multipart `file`), `POST /imports/:id/preview`, `POST /imports/:id/commit`, `GET /imports/:id`, `GET /imports/:id/rows`, `GET /imports/:id/rows/export`, `DELETE /imports/:id` |
| Dashboard & reports | `GET /dashboard?dateFrom=&dateTo=`, `GET /reports/:type`, `GET /reports/:type/export` |
| Administration | `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password`, `GET /users/assignable`, `GET/POST /roles`, `PATCH/DELETE /roles/:id`, `GET /roles/permissions`, `GET /audit-logs`, `GET /audit-logs/filters`, `GET/PATCH /settings`, `GET /meta/filter-options`, `GET /meta/geo`, `GET /health` |

Export bodies: `{ format: "xlsx" | "csv", scope: "all" | "filtered" | "selected", ids?: string[], filters?: {…list query…}, columns?: string[] }`.

## Tests

Create `.env.test` from `.env.test.example`, pointing at a **separate** database whose name contains `test` (the suite refuses to run otherwise, because it deletes all data). `npm test` applies migrations to it and runs every suite.
