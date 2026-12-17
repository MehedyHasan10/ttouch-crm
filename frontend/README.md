# Centralized CRM — Web app

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui (Radix) · TanStack Query & Table · React Hook Form + Zod · Recharts · React Toastify · Lucide icons · next-themes.

## Setup

```bash
cp .env.example .env.local      # PowerShell: Copy-Item .env.example .env.local
npm install
npm run dev                     # http://localhost:3000 (the API must be running)
```

| Variable | Default | Notes |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:5000` | Where the Next.js server proxies `/api/v1/*`. The browser never calls the API directly, so auth cookies are first-party and no CORS setup is needed. |
| `NEXT_PUBLIC_APP_NAME` | `Centralized CRM` | Shown before the organisation name (from Settings) loads |

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server (port 3000) |
| `npm run typecheck` | TypeScript check |

## Structure

```
src/
  app/
    login/                 sign-in page
    (app)/                 authenticated area (layout = auth guard + sidebar + header)
      dashboard/  main-data/  customers/[id]  customers/duplicates  sales/  issues/
      imports/[id]  reports/  users/  roles/  activity-logs/  settings/  profile/
  components/
    ui/                    shadcn/ui primitives
    data-table/            generic server-side DataTable (TanStack Table)
    shared/                page header, filters, export menu, import wizard, badges, forms, pickers
    layout/                sidebar, header, global search, theme toggle
    main-data/ customers/ sales/ issues/ dashboard/ admin/ …   module components
  hooks/                   table state, persistent preferences, debounce, filter options
  services/                api-client (fetch wrapper with token refresh) and typed endpoint modules
  providers/               React Query, theme, toasts, auth context
  lib/                     formatting, money (COD), phone normalisation, Bangladesh geography, navigation
  types/                   API response types
```

## Conventions

- **Data**: pages call the typed services in `src/services/modules.ts` through TanStack Query; lists use server-side pagination, sorting and filtering.
- **Tables**: `DataTable` + `useTableState`. Columns declare `meta.label`, `meta.align` and optionally `meta.editor` (text, textarea, number, money, date, select, phone, with validation) to enable inline editing. Column visibility, width, order and frozen columns are saved per browser.
- **Forms**: React Hook Form with Zod schemas; server validation errors (`422 details`) are mapped back onto fields with `applyFieldErrors`.
- **Feedback**: every success, error, warning and info message uses React Toastify (`toast`).
- **Permissions**: `useAuth().can('module.action')` hides actions a role can't perform; the API enforces the same rules.
- **Money**: values arrive as exact 2-decimal strings; the COD preview uses integer paisa so it matches the server.
