# Pyrex Distribution Pro — Shared Data Contract

Version 0.1 (proposed) · Audience: web (Next.js) and mobile (Flutter) developers, backend reviewers.

The web demo implements this contract in the browser (`src/types/domain.ts`, `src/lib/domain/*`). Production moves the same entities to Supabase (PostgreSQL) using `supabase/migrations/*.sql`. Field names below are **snake_case in the database / API** and camelCase in TypeScript.

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Identifiers | UUID v4 primary keys (`gen_random_uuid()`); human document numbers (`SO-000123`) are separate, unique, gap-free per sequence. |
| Timestamps | `timestamptz`, ISO 8601 in UTC over the API (`2026-11-30T10:15:00Z`). Calendar dates are `YYYY-MM-DD`. Display uses the company time zone (default `Asia/Dubai`). |
| Money | Integer **minor units** (`bigint`; fils for AED) + explicit `currency` (`char(3)`, default `AED`). Never floats. |
| Tax | Basis points (`500` = 5.00 %). Rounding: half away from zero per line, to whole minor units. |
| Status values | Lower-snake-case enums (Section 4). Unknown values must be rejected, not coerced. |
| Audit | Every business transaction generates one `txn_id` that is stamped on all rows it writes (movements, payments, audit_log). |
| Timestamps on rows | `created_at`, `updated_at` (trigger-maintained). |
| Soft deletes | Master data is deactivated (`active=false` / `status='inactive'`), never hard-deleted once referenced. |

## 2. Entities

| Entity | Purpose | Key fields | Relationships |
|---|---|---|---|
| `users` | App login identity (= `auth.users`) | `role app_role`, `employee_id`, `active` | → employees |
| `employees` | Staff, reps, drivers | `code` (unique), `role`, `territory_id`, `vehicle_id`, `status` | → territories, vehicles |
| `warehouses` | Stock locations | `code` (unique), `lat/lng` | |
| `vehicles` | Sales vans / trucks | `registration_number` (unique), `type`, `driver_id`, `sales_rep_id`, `home_warehouse_id`, `status`, `last_lat/lng/at` | → employees, warehouses, territories |
| `customers` | Accounts | `code`, `category`, `segment`, `trn`, address, `lat/lng`, `credit_limit`, `payment_terms_days`, `opening_balance`, `opening_balance_as_of`, `status` | → territories, employees (rep) |
| `products` | Catalog | `sku`, `barcode` (unique), prices (minor), `tax_rate_bps`, `units_per_carton`, stock thresholds | |
| `product_batches` | Lots | `batch_number` (unique per product), `manufactured_on`, `expires_on`, `unit_cost` | → products |
| `inventory_balances` | Qty per batch × location × condition | `location_type`, `location_id`, `condition`, `quantity ≥ 0`, `reserved ≤ quantity` | → batches |
| `van_inventory` (view) | Balances where `location_type='vehicle'` | | → vehicles |
| `inventory_movements` | Append-only stock ledger | `txn_id`, `type`, `quantity > 0`, from/to location+condition, `reference_type/id`, `unit_cost` | → batches |
| `stock_transfers` (+ `_items`) | Van loading/unloading, warehouse transfers | `number`, `type`, from/to | → movements via `txn_id` |
| `routes` / `route_stops` | Daily plan per van | `date`, `vehicle_id`, `status`; stops: `sequence`, `planned_arrival`, `status`, mock leg distance/duration | → vehicles, customers |
| `customer_visits` | Field activity | `scheduled_at`, `check_in_at`, `check_out_at`, `status`, `follow_up_required` | → route_stops, customers, employees |
| `sales_orders` / `sales_order_items` | Orders | `type`, `source_type/id`, `price_tier`, `payment_method`, `status`, `payment_status`, `delivery_status`, totals; items: price, discount, tax, `unit_cost`, FEFO `allocations` | → customers, vehicles |
| `invoices` (+ `invoice_lines`) | One per order | `issue_date`, `due_date`, totals, `amount_paid`, `amount_credited`, `status` | → sales_orders |
| `payments` | Receipts | `amount > 0`, `method` (≠ credit), `reference` (required for transfer/cheque), `collected_by`, `vehicle_id`, `status` | → invoices (nullable = opening balance) |
| `deliveries` (+ items, history) | Fulfilment of pre-orders | `scheduled_for`, `vehicle_id`, `driver_id`, `status`, `failure_reason`, `completed_at` | → sales_orders |
| `delivery_proofs` | POD | `received_by`, `signature_path`, `photo_paths[]`, `lat/lng`, `captured_at` | → deliveries |
| `product_returns` | Returns workflow | `invoice_id`, `product_id`, `quantity`, `reason`, `status`, `credit_amount`, `credit_applied`, `refund_amount`, `restock_condition` | → invoices, customers |
| `settlements` (+ lines, events) | End-of-day reconciliation | stock lines (opening…counted), cash figures, `status`, review events | → vehicles, employees |
| `sales_targets` | Targets | `period`, `scope`, `scope_id`, `period_start`, `amount` | |
| `location_events` | GPS pings from Flutter | `vehicle_id`, `lat`, `lng`, `speed_kmh`, `heading`, `accuracy_m`, `recorded_at`, `device_id` | → vehicles |
| `notifications` | Per-user alerts | `key` (dedupe), `category`, `severity`, `read_at` | → users |

## 3. Business rules & validation

- **Stock** changes only through movements; `inventory_balances.quantity` must always equal the ledger sum. No negative quantities; reserved never exceeds quantity.
- **Saleable stock** excludes `damaged`, `expired`, `quarantine` and any batch with `expires_on < today`. Allocation is **FEFO** (earliest expiry first).
- **Transfers**: `van_loading` warehouse→vehicle, `van_unloading` vehicle→warehouse, `warehouse_transfer` warehouse→warehouse; source ≠ destination; expired batches rejected.
- **Orders**: `van_sale` must source from a vehicle and deducts stock at confirmation; `pre_order`/`wholesale` reserve stock at confirmation and deduct at delivery. Confirmation is allowed **once** (draft → confirmed/completed). Credit orders require `total ≤ credit_limit − outstanding`.
- **Invoices**: `overdue` is derived (`due_date < today` and balance > 0). Balance = `total − amount_paid − amount_credited`. Demo invoices are not certified tax documents.
- **Payments**: amount > 0; ≤ invoice balance (no silent overpayment); bank transfer/cheque need a reference; voiding restores the balance.
- **Partial delivery**: delivered qty consumed, remainder released; invoice issued for delivered qty or credited for undelivered.
- **Returns**: qty ≤ invoiced − previously returned; approval required; damaged/expired/quality-issue goods cannot be restocked as saleable; credit applied to the invoice, excess refunded in cash (counted in the settlement).
- **Settlements**: expected closing = opening + loaded + returned − sold − damaged − unloaded; expected cash = cash collected − cash refunds. Workflow `draft → submitted → under_review → approved | rejected` (rejected → draft on edit). Approval books stock variances as `adjustment` movements.
- **Imports** never overwrite silently: duplicates are skipped unless the user explicitly chooses update; each import is one transaction.

## 4. Status enums

| Enum | Values |
|---|---|
| `vehicle_status` | active, on_delivery, at_customer, idle, offline, returning |
| `order_status` | draft, confirmed, completed, cancelled |
| `payment_status` | unpaid, partially_paid, paid |
| `delivery_status` | not_required, pending, assigned, loaded, out_for_delivery, delivered, partially_delivered, failed, returned |
| `invoice_status` (stored) | draft, unpaid, partially_paid, paid, cancelled (+ derived `overdue`) |
| `route_status` / `route_stop_status` | planned, in_progress, completed, cancelled / pending, arrived, completed, skipped |
| `visit_status` | scheduled, in_progress, completed, missed |
| `return status` | pending, approved, rejected |
| `settlement_status` | draft, submitted, under_review, approved, rejected |
| `stock_condition` | saleable, damaged, expired, quarantine |
| `movement_type` | stock_received, stock_issued, van_loading, van_unloading, warehouse_transfer, sale, customer_return, damaged, expired, adjustment |

## 5. API contracts (Supabase)

Reads use PostgREST (`supabase.from('…').select()`) under row-level security. **All stock, money and approval writes go through RPC functions** (one database transaction each, row-locked):

| RPC | Arguments | Effect |
|---|---|---|
| `transfer_stock` | `p_type, p_from_type, p_from, p_to_type, p_to, p_items[{product_id, batch_id?, quantity}], p_note` | Validates route/expiry/stock, FEFO-allocates, writes movements + transfer. Returns transfer id. |
| `confirm_sales_order` | `p_order, p_payment?{amount, method, reference}, p_scheduled_for?` | Draft → confirmed/completed; deducts or reserves stock; creates delivery; invoices van sales; records payment. Fails with `duplicate_confirmation` on repeat. |
| `record_payment` | `p_customer, p_invoice?, p_amount, p_method, p_reference, p_collected_by, p_vehicle` | Updates invoice + order payment status; rejects `overpayment`. |
| `approve_product_return` | `p_return, p_condition?, p_note?` | Books stock in the right condition, applies credit, computes refund. |
| `approve_settlement` | `p_settlement, p_comment?` | Books variance adjustments, locks the settlement. |
| `ingest_location_events` | `p_events[{lat, lng, speed_kmh, heading, accuracy_m, recorded_at, device_id}]` | Batch insert of GPS pings for the caller's assigned vehicle; updates `vehicles.last_*`. |

Error codes surface as Postgres exception messages (`insufficient_stock`, `credit_limit`, `duplicate_confirmation`, `overpayment`, `invalid_transition`, `forbidden`, …) and must be shown to users verbatim-mapped to friendly text.

## 6. Synchronisation (Flutter ⇄ Supabase ⇄ Web)

- **Location**: the app buffers pings locally (every `tracking.ping_interval_sec`, only during shift if configured) and flushes batches via `ingest_location_events`. The web subscribes to `location_events` inserts through **Supabase Realtime** and feeds them to the fleet store (`useFleetSim().ingestLocation`) — a vehicle receiving real pings leaves simulation.
- **Offline-first mobile**: orders are created as `draft` rows with a client-generated UUID (idempotent upsert), then confirmed online with `confirm_sales_order`. Because confirmation is idempotent-by-status, retries are safe.
- **Conflict policy**: server is the source of truth for stock and money. Master data uses last-write-wins on `updated_at`; clients send `updated_at` they edited and the server rejects stale updates (optimistic concurrency).
- **Realtime channels**: `deliveries`, `route_stops`, `customer_visits`, `notifications` (per user) for live UI.
- **Files**: signatures and photos upload to private Storage buckets (`delivery-proofs`, `return-evidence`); rows store object paths, not data URLs.
- **Time**: devices send UTC `recorded_at`; the server stamps `received_at` for latency monitoring.

## 7. Security

- Browser/mobile hold only the anon key + user JWT. **Service-role keys never ship to clients.**
- RLS (`0002_rls.sql`): reps/drivers see only their vehicle, customers, orders and settlements; managers see all; writes to stock/money only via `SECURITY DEFINER` RPCs that check roles.
- The demo's in-browser role switching is UI-only and **not** a security control.
