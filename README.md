# Centralized CRM

A customer, sales and issue management system for a clothing e-commerce business. It replaces the Google Sheets-based **Customer Care Support System (CSS)** with one PostgreSQL database while keeping separate modules for customers, sales and issues.

```
centralized-crm/
├── backend/    REST API — Node.js, Express 5, TypeScript, Prisma 6, PostgreSQL, Zod, JWT
├── frontend/   Web app — Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui
└── samples/    Synthetic Excel/CSV files for testing bulk uploads
```

The two applications are fully separate (each has its own `package.json`, environment file and README). The browser only talks to the frontend; the frontend proxies `/api/v1/*` to the API, so authentication cookies stay first-party.

---

## Features

| Module | Highlights |
|---|---|
| **Main Data Management** | The 18 spreadsheet fields in their original order (Customer ID, Date, Invoice, Name, Address, Phone No, Quantity, Price, COD, LD, CR, Issue, Risk Check, ISD/OSD, District, Division, Note, Discount) plus hidden DC and Advance. Spreadsheet-style grid with inline editing, sticky header, frozen/resizable/reorderable/hideable columns (saved per user), multi-column search, date range and advanced filters, server-side sorting and pagination (custom page size, jump to page), bulk delete, export (all / filtered / selected, Excel or CSV), bulk upload with column mapping and preview. Creating or uploading a row creates or links the customer, the sale and the issue in one transaction. |
| **Customers** | One profile per customer. Customer IDs are generated (`CID100001`, `CID100002`, …; prefix and start number configurable) and legacy IDs are preserved. Phone numbers are normalised (`017…`, `+88017…`, `88017…` → `017…`). Profile with Overview, Sales History, Issue History, Address History and Activity History tabs, lifetime totals, history export, duplicate detection and audited merge with preview. |
| **Sales** | One row per invoice linked to a customer, unique invoice validation, automatic COD, customer search by phone, optional customer creation during entry, summary totals, filters, export, bulk upload. Each order keeps its original delivery address. |
| **Issues** | Issues linked to a customer and optionally an invoice, with status, priority, assignee, resolution, filters, export and bulk upload. |
| **Dashboard & Reports** | KPIs with period-over-period change, sales trend, districts, divisions, ISD/OSD split, recent activity; eight exportable reports (sales by period/district/division/zone, top customers, issues by status/period, customer growth). |
| **Bulk Upload** | Excel (.xlsx) and CSV, templates with instructions, automatic header-row detection (title rows in legacy exports are skipped), column mapping with header aliases, a dry-run preview showing what will be created/updated/skipped/conflicting, Skip or Update mode, background processing with progress, import history and downloadable error rows. Re-uploading a file in Skip mode never creates duplicates. Up to **30,000 rows / 25 MB per file**: on a 4-core PC a new 30,000-row sheet saves in about 4–7 minutes and a re-upload of it in about 30 seconds. |
| **Administration** | Users, roles with a per-action permission matrix, activity (audit) logs with field-level changes, settings, profile, password change and session management. |

Notifications use React Toastify throughout. Light, dark and system themes are supported.

---

## Quick start (Windows, macOS or Linux)

**Requirements:** Node.js 20.18+ (22 LTS recommended), npm, PostgreSQL 14+ (16/17 recommended).

### 1. Create the database

In `psql` or pgAdmin, connected as a PostgreSQL superuser (run once; choose your own password):

```sql
CREATE ROLE crm_user WITH LOGIN PASSWORD 'choose-a-strong-password';
CREATE DATABASE centralized_crm OWNER crm_user;
```

The schema enables the `pg_trgm` extension (fast "contains" search). It is a trusted extension, so the database owner can create it.

**Alternative without admin access to your PostgreSQL server:** this machine is set up with a private database for the CRM in `.local-db/` (port 5434; its superuser password is in `.local-db/superuser-password.txt`, which is not committed). It does not start automatically after a reboot — run `.\scripts\local-db.ps1 start` (PowerShell, from the project root) before starting the API. `stop` and `status` are also available.

### 2. Start the API

```bash
cd backend
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
```

Edit `backend/.env`:

- `DATABASE_URL` — your password in place of `CHANGE_ME` (URL-encode special characters).
- `JWT_SECRET` — generate one: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `SEED_ADMIN_EMAIL`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` — the first Super Admin (password: 10+ characters with letters and numbers).

```bash
npm install
npx prisma migrate deploy       # creates the tables
npm run db:seed                 # roles, default settings, first Super Admin
npm run dev                     # http://127.0.0.1:5000/api/v1/health
```

### 3. Start the web app (second terminal)

```bash
cd frontend
cp .env.example .env.local      # PowerShell: Copy-Item .env.example .env.local
npm install
npm run dev                     # http://localhost:3000
```

Sign in with the seeded email or username and password. To try bulk uploads, use the files in [`samples/`](samples/README.md).

---

## How the data fits together

```
Customer 1 ──< Sale (invoice) 1 ──< Issue
    │                └─ delivery address snapshot (original address of that order)
    ├──< CustomerPhone   (every number ever used; a number belongs to one customer)
    ├──< CustomerAddress (address history)
    └──< CustomerIdAlias (IDs retired by a merge keep resolving)
```

- **Main Data is a view, not a copy.** Each row is one invoice joined with its customer and its first issue. Editing name, phone, LD or Risk Check in a row updates the shared customer profile; editing price changes only that sale.
- **One customer, many orders.** A customer who orders five times has one profile, five sales and all their issues.
- **COD = Price + DC − Advance − Discount.** Calculated live in forms and authoritatively on the server with exact decimal arithmetic (`NUMERIC(14,2)`). A COD value in an upload is ignored and the row notes the recalculation. Negative COD is rejected.
- **Customer matching** uses the Customer ID (including retired IDs) and the normalised phone number. When both are given and point to different customers, the record is flagged as a **conflict** and never merged automatically; merges are a separate, previewed, audited action.
- **Address history.** Each order stores the address it was delivered to. The most recent order's address becomes the customer's current address; older addresses stay in the history.

---

## Business-rule assumptions

The specification did not define every field, so these choices were made — change them if they don't match how the team works:

- **LD, CR and Risk Check** are free-text fields (Risk Check values get colour hints: "risky/fraud/blocked" red, "safe/ok/verified" green). LD and Risk Check belong to the customer; CR belongs to the issue.
- **ISD/OSD** accepts ISD (inside Dhaka) or OSD (outside Dhaka). Forms suggest it from the district; it is never forced.
- **District/Division** accept any text; the 64 districts and 8 divisions are suggested, legacy spellings (Chittagong, Comilla, Bogra, …) are standardised and a known district fills in its division.
- **Phone numbers** must be Bangladeshi mobile numbers (`01[3-9]XXXXXXXX`). Landlines and foreign numbers are rejected.
- **Issue module** (the provided specification ended after the Sales section): issues have an ID (`ISU-000001`), date, CR, description, status (Open, In progress, Resolved, Closed), priority (Low–Urgent), assignee, resolution and note.
- **Deleting an invoice** also deletes its issues (with a warning); a customer can be deleted only when they have no orders or issues — otherwise merge them.
- **Roles** seeded: Super Admin (everything, protected), Admin, Manager, Customer Care Executive, Viewer. Permissions are per action (view/create/update/delete/import/export/merge) and fully editable.
- There is no public sign-up and no email-based password reset (no mail server is configured); administrators reset passwords in User Management.

---

## Testing

```bash
cd backend
cp .env.test.example .env.test  # point it at a separate, disposable database whose name contains "test"
npm test                        # 72 unit + integration tests
npm run typecheck

cd ../frontend
npm run typecheck
npm run build
```

The integration tests exercise the real API against PostgreSQL: record creation and linking, phone formats, conflicts, COD, inline edits, history, exports, the full upload flow (preview accuracy, idempotent re-upload, Update mode, Excel parsing, error download), authentication (lockout, refresh-token rotation and reuse detection, origin checks), permissions and privilege escalation, the Customer ID sequence, and customer merge.

---

## Production deployment

1. **Database** — a managed or self-hosted PostgreSQL with automated backups; keep it on a private network.
2. **API** — set `NODE_ENV=production`, `COOKIE_SECURE=true`, `CORS_ORIGINS=https://crm.example.com`, `TRUST_PROXY=1` (the Next.js proxy; have Nginx set `X-Forwarded-For $remote_addr`) and a strong `JWT_SECRET`. Then `npm ci && npx prisma migrate deploy && npm run build && npm start` (seed once on first deploy). Bind it to `127.0.0.1` or a private interface.
3. **Web app** — set `BACKEND_URL` to the API's private address, then `npm ci && npm run build && npm start`.
4. **Reverse proxy** — terminate HTTPS (e.g. Nginx or Caddy) in front of the web app only; allow uploads up to ~12 MB and requests up to 5 minutes for large exports.
5. Run both processes under a supervisor (PM2, systemd or containers) and monitor logs.

See [`backend/README.md`](backend/README.md) for the API reference and configuration, and [`frontend/README.md`](frontend/README.md) for frontend structure and conventions.
