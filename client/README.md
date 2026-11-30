# Pyrex Distribution Pro — web application

Foodstuff distribution, van sales, fleet tracking and CRM platform for a UAE distributor that currently runs on Excel. This is a **demo-ready** build: it runs entirely in the browser with realistic, relationally consistent data, and is structured so the data layer can be replaced by Supabase (PostgreSQL) without rewriting the UI.

> **Demo scope.** GPS tracking is **simulated**; authentication and role permissions are **UI-only**; invoices are **not certified tax documents**; route distances are **mock estimates**. Each of these is labelled in the app.

---

## 1. Installation

Requirements: Node.js 20+ (tested on 24), npm 10+.

```bash
cd client
npm install
npm run dev            # http://localhost:3000
```

Production build:

```bash
npm run build
npm start              # http://localhost:3000
```

No environment variables, API keys or backend are required. On first load the app generates ~30 days of operational history in the browser (takes 2–3 seconds) and stores it in IndexedDB. **Settings → Demo & backend → Reset demo data** regenerates it for the current date.

Map tiles come from OpenStreetMap. Without internet (or if tiles are blocked) the maps fall back automatically to an **offline schematic view**; you can also switch manually with the *Street map / Offline view* toggle.

## 2. Demo credentials

All accounts use the password **`demo1234`** (also one-click on the login page). Switch role at any time from the account menu (top right).

| Role | Email |
|---|---|
| Super Administrator | admin@pyrex.demo |
| General Manager | gm@pyrex.demo |
| Sales Manager | sales.manager@pyrex.demo |
| Warehouse Manager | warehouse@pyrex.demo |
| Accountant | accounts@pyrex.demo |
| Dispatcher | dispatch@pyrex.demo |
| Sales Representative | rep@pyrex.demo |
| Delivery Driver | driver@pyrex.demo |

## 3. Demo walkthrough (≈10 minutes)

The walkthrough below is also automated: with a production server running on port 3124, `npm run demo-flow` drives all 13 steps through the UI.

1. **Import from Excel** — *Administration → Excel Import / Export*. Pick **Customers**, click *Use sample customers file* (or upload your own), review the auto-mapped columns, *Validate rows* (the sample deliberately contains a duplicate and an invalid row), then *Import*. Repeat for **Products** and **Opening inventory**.
2. **Load a van** — *Inventory → Van Inventory*, choose **Van 03** (stocked, no route today), *Load / replenish*, add products (FEFO batches or a specific batch), *Confirm transfer*. Warehouse stock decreases, van stock increases and the ledger records the movements.
3. **Plan a route** — *Distribution → Route Planning → New route*, choose Van 03 (its representative is preselected), tick customers, create. Drag stops to reorder; ETAs and mock distances recalculate.
4. **Track** — *Overview → Live Fleet*. Vans drive their routes (simulated, adjustable 10×–120×), dwell at customers and check visits in/out. Select a van for details, its route, stops and **history playback**.
5. **Create an order** — *Sales → Sales Orders → New order*: customer → source (Van 03) → products (stock validated live) → discount & VAT → payment → *Confirm order*.
6. **Invoice** — van sales are invoiced on confirmation (open it from the order; *PDF* / *Print*).
7. **Van stock** — the sold quantities are deducted from Van 03 (see *Van Inventory*).
8. **Collect a payment** — *Sales → Payments & Collections → Outstanding invoices → Collect* (partial payments supported).
9. **Complete a delivery** — *Distribution → Delivery Management* (board or table): dispatch, then *Complete* with recipient, signature, photos and optional partial quantities.
10. **Dashboard** — *Overview → Dashboard* reflects the new revenue, collections, deliveries and stock.
11. **Daily settlement** — *Management → Daily Settlements → Generate settlement* for Van 03; enter cash and counted stock, *Submit for review*.
12. **Approve** — as a manager/accountant: *Start review* → *Approve* (variances are booked as stock adjustments) or *Reject* with a comment.
13. **Export** — *Management → Reports & Analytics*, choose a report, filter, *Export to Excel* or *Print*.

## 4. Implemented features

| Area | Highlights |
|---|---|
| Executive dashboard | 12 KPIs (all computed from records, with drill-down links), revenue/profit trend, sales vs targets, by vehicle/rep/category, cash vs credit, delivery completion, customer acquisition, inventory movement, receivables aging, live fleet preview, recent transactions, top reps, best sellers, pending approvals, alerts; date-range filter. |
| Live fleet | Simulated GPS engine (start/pause, speed, reset), status filters & search, selected-vehicle panel (driver, rep, location, timestamp, speed, visits & deliveries progress, stops), planned vs travelled route, history playback, offline map fallback, `ingestLocation` hook for Flutter events. |
| Fleet management | Vehicle CRUD, driver/rep/territory/warehouse assignment with conflict checks, deactivation guard (stock/deliveries), detail tabs: overview, inventory, sales, deliveries, route history, performance. |
| Customers / CRM | 100 customers, search + 6 filters, segmentation, bulk rep/territory assignment, credit utilisation, detail with map, aging, sales/invoices/payments/visits/deliveries/returns, notes and follow-up reminders, activate/deactivate, Excel import/export. |
| Sales orders | Van sale / pre-order / wholesale, cash/credit/card/transfer/cheque, partial payments, live stock & credit validation, line + order discounts, configurable VAT, drafts, single-use confirmation, cancellation rules, invoice generation, export. |
| Invoices | Status (draft, unpaid, partially paid, paid, overdue, cancelled), branded preview, tax breakdown, payment & credit history, PDF download (jsPDF), print layout, export. |
| Payments & AR | Receipts with references, voiding, opening balances, outstanding invoices, aging buckets, customer credit utilisation, collection by rep and by van. |
| Returns | Six reasons, invoice-linked returnable quantities, photos, supervisor approval/rejection, condition-based restocking (damaged/expired kept separate), credit and cash refund. |
| Products | 80 SKUs, category chips, pricing tiers & margins, images (upload), bulk % repricing, Excel import/export. |
| Warehouse inventory | Stock by condition, reserved/available, value, low/expiring/damaged filters, receiving with batches, adjustments, damage and write-off, full movement ledger. |
| Van inventory | Per-van opening/loaded/sold/returned/damaged/closing reconciliation, value, load & return workflows with replenishment suggestions, discrepancy report. |
| Stock transfers | Van loading, van returns, warehouse transfers with batch/FEFO selection and validation; history with line detail. |
| Batch & expiry | Configurable thresholds (7/15/30), expiring/expired reports, FEFO suggestions, expiry sweep, per-batch movement history. |
| Deliveries | Table + drag-and-drop Kanban, assign/reassign/reschedule, loaded → dispatched → delivered/partial/failed/returned, proof of delivery (signature pad, photos, GPS). |
| Route planning | Create routes, drag-and-drop stop order, nearest-neighbour suggestion (labelled heuristic), check-in/complete/skip stops, mock km/minutes, map. |
| Customer visits | Assigned/completed/missed, check-in/out, duration, sales & collections per visit, notes, follow-ups, rep/customer/territory filters. |
| Employees | CRUD, performance dashboard (daily/monthly sales, target achievement, visits, deliveries, collections, returns, shift records). |
| Sales targets | Daily/monthly targets for reps, vehicles, territories; achievement chart; leaderboard. |
| Settlements | Generated from the ledger; cash & counted stock entry; submit → review → approve/reject with comments; variance adjustments; audit trail. |
| Reports | 19 reports (sales by day/month/product/customer/rep/vehicle/territory, gross profit with cost coverage, cash vs credit, collections, balances, inventory valuation & movement, van reconciliation, expiring products, returns, delivery and visit performance, settlements) with filters, charts, totals, Excel export and print. |
| Excel import/export | 7 importers (customers, products, opening inventory, opening balances, historical sales, employees, vehicles): upload → worksheet → column mapping → row validation → duplicate detection → preview → explicit skip/update → atomic import → results & error report. 10 exports + templates and sample files. |
| Users & permissions | 8 roles, permission matrix, mock role switching, clear statement that it is not a security control. |
| Notifications | 12 alert categories derived from live data, unread counts, mark read/unread, preferences. |
| Settings | Company profile & logo, currency, language (Arabic RTL), theme, tax, numbering, warehouses, territories, product categories, payment methods, expiry thresholds, tracking policy, notification preferences, demo reset. |
| UX | Collapsible sidebar, global search (Ctrl K), light/dark mode, responsive desktop/tablet/mobile navigation, skeletons, empty states, toasts, confirmation dialogs, accessible labels. |

## 5. Architecture

```
src/
  app/                    App Router routes — thin wrappers around feature pages
    (app)/…               authenticated shell (sidebar, top bar, data gate)
    login/
  components/
    ui/                   shadcn/ui (Base UI) primitives
    shared/               DataTable (TanStack Table), StatCard, StatusBadge, pickers, charts, dialogs
    layout/               sidebar, top bar, global search, app shell
  features/<module>/      screens and dialogs per business module
  lib/
    domain/               pure, tested business logic (inventory, orders, invoices, payments,
                          deliveries, returns, settlements, routes, analytics, alerts, master data)
    schemas.ts            Zod schemas shared by forms and the Excel importer
    money.ts dates.ts geo.ts excel.ts permissions.ts i18n.ts labels.ts
    supabase/client.ts    optional Supabase client (env-driven)
  repositories/           DataGateway contract, LocalGateway (demo), SupabaseGateway (production sketch)
  stores/                 Zustand: db-store (IndexedDB persistence), session-store, fleet-sim-store
  data/                   seed generator + reference catalog
  types/domain.ts         shared entity types (mirror of the SQL contract)
supabase/migrations/      proposed schema, RLS policies and RPC functions
docs/data-contract.md     shared web/mobile contract
tests/                    Vitest business-logic tests
scripts/                  sample-file generator, smoke test, end-to-end demo flow
public/samples/           sample Excel files
```

**Data flow.** Screens read from the Zustand store (`useDbState`) and write exclusively through **commands** (`useCommand` → TanStack Query mutation → `DataGateway.execute`). In the demo the `LocalGateway` runs the command against an **immer draft**, so a command either applies completely or not at all — the browser equivalent of a database transaction. Every command carries the name of the production RPC it maps to (e.g. `confirm_sales_order`).

**Consistency.** Stock is only changed by `moveStock`, which writes a ledger row and refuses negative or reserved quantities; balances always equal the ledger (verified by tests). Money is integer fils. Every transaction gets a `txnId` stamped on all rows it writes. The seed generator replays 30 days of operations *through the same commands* the UI uses, so every KPI, chart and report is derived from real records — no hard-coded figures.

**Tech stack.** Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (Base UI), Lucide, Recharts, TanStack Table v8, TanStack Query v5, Zustand, Immer, React Hook Form + Zod 4, SheetJS, Leaflet/react-leaflet, jsPDF, dnd-kit, date-fns, Supabase JS (optional).

## 6. Sample Excel files

In `public/samples/` (also downloadable from *Excel Import / Export → Templates & samples*). Regenerate with `npm run samples`.

| File | Contents |
|---|---|
| `sample-customers.xlsx` | 10 new customers, 1 existing (skipped), 1 invalid, 1 in-file duplicate; spreadsheet-style headers to show auto-mapping |
| `sample-products.xlsx` | 8 new SKUs, 1 existing SKU, 1 invalid row |
| `sample-opening-inventory.xlsx` | Batches for the new SKUs in both warehouses + 1 invalid row (import products first) |
| `sample-opening-balances.xlsx` | Legacy balances with as-of dates (aged in receivables) |
| `sample-sales-history.xlsx` | Historical invoices (no stock movement; excluded from gross profit for lack of cost) |
| `sample-employees.xlsx`, `sample-vehicles.xlsx` | New staff/vans with one duplicate and one invalid row each |

Templates (headers + example + instructions sheet) are generated on demand for each import type.

## 7. Quality checks

```bash
npm run lint         # ESLint (0 errors)
npm run typecheck    # tsc --noEmit
npm test             # Vitest: pricing, stock transfers & FEFO, ledger integrity, orders, payments,
                     # deliveries, returns, settlement reconciliation, seed integrity (39 tests)
npm run build        # production build
# with `npx next start -p 3124` running:
npm run smoke        # opens every page headless, fails on runtime/console errors
npm run demo-flow    # runs the 13-step client walkthrough through the UI
```

`smoke` and `demo-flow` need Playwright's Chromium (`npx playwright install chromium`).

## 8. Shared backend contract

See [`docs/data-contract.md`](docs/data-contract.md): conventions (UUIDs, ISO 8601, minor-unit money with currency codes, basis-point tax), all entities and relationships, status enums, validation rules, RPC API contracts, synchronisation expectations for the Flutter app (location batching, offline drafts, idempotent confirmation, Realtime channels, Storage for proofs) and security model.

## 9. Supabase integration

1. Create a Supabase project and install the CLI.
2. Review and apply `supabase/migrations/0001_schema.sql`, `0002_rls.sql`, `0003_functions.sql` (`supabase db push`). These are **proposed and have not yet been run against a live project** — expect a review pass.
3. Seed reference data (`doc_sequences`, `app_settings`, warehouses, territories); create users in Supabase Auth and matching `users` rows with roles.
4. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. **Never** expose the service-role key to the browser.
5. Replace `localGateway` with `createSupabaseGateway(getSupabaseClient())` (`src/repositories`), move read hooks to TanStack Query queries over Supabase tables, subscribe to Realtime for `location_events`, deliveries and notifications, and swap the demo login for Supabase Auth.

## 10. Production implementation requirements

- **Security:** Supabase Auth (MFA for managers), RLS on every table, writes to stock/money only via `SECURITY DEFINER` RPCs, audit log retention, Storage bucket policies, rate limiting on RPCs.
- **Tax & invoicing:** validate VAT treatment and invoice format with a UAE tax adviser; certified e-invoicing (FTA requirements) is out of scope for the demo.
- **Accounting:** receivables here are operational; integrate with the accounting system (journal export or API) for statutory books.
- **Tracking:** real GPS from the Flutter app (`ingest_location_events`), consent and working-hours policy, data retention per settings, offline buffering.
- **Routing:** replace mock distances/heuristic ordering with a routing engine (OSRM, Google Routes, HERE) for real distances, ETAs and optimisation.
- **Operations:** scheduled expiry sweep and alert generation (pg_cron / Edge Functions), backups, monitoring, error tracking, i18n of all strings for full Arabic support, accessibility audit, load testing for concurrent van confirmations.
- **Data migration:** run imports against a staging project first; keep source files and import audit records.
