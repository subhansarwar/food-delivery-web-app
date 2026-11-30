-- =============================================================================
-- Pyrex Distribution Pro — shared schema (PROPOSED, for review)
-- Shared by the Next.js web app and the Flutter mobile app via Supabase.
--
-- Conventions
--   * UUID primary keys (gen_random_uuid()).
--   * timestamptz in UTC for all timestamps (ISO 8601 over the API).
--   * Money: bigint minor units (fils) + explicit char(3) currency code.
--   * Tax rates in basis points (500 = 5.00%).
--   * Every business transaction stamps txn_id on all rows it writes.
--   * created_at / updated_at on every mutable table (trigger below).
-- =============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- enums
create type app_role as enum ('super_admin','general_manager','sales_manager','warehouse_manager','accountant','dispatcher','sales_rep','driver');
create type employee_status as enum ('active','on_leave','inactive');
create type vehicle_status as enum ('active','on_delivery','at_customer','idle','offline','returning');
create type vehicle_type as enum ('chiller_van','dry_van','pickup','light_truck');
create type customer_category as enum ('supermarket','grocery','restaurant','cafeteria','hotel','wholesaler','retail');
create type customer_segment as enum ('key_account','growth','standard','at_risk');
create type customer_status as enum ('active','inactive','on_hold');
create type product_category as enum ('rice_grains','cooking_oils','beverages','dairy','snacks','biscuits_confectionery','canned_foods','frozen_foods','spices','flour_sugar');
create type location_type as enum ('warehouse','vehicle');
create type stock_condition as enum ('saleable','damaged','expired','quarantine');
create type movement_type as enum ('stock_received','stock_issued','van_loading','van_unloading','warehouse_transfer','sale','customer_return','damaged','expired','adjustment');
create type transfer_type as enum ('van_loading','van_unloading','warehouse_transfer');
create type order_type as enum ('van_sale','pre_order','wholesale');
create type payment_method as enum ('cash','credit','bank_transfer','card','cheque');
create type price_tier as enum ('retail','wholesale');
create type order_status as enum ('draft','confirmed','completed','cancelled');
create type payment_status as enum ('unpaid','partially_paid','paid');
create type delivery_status as enum ('not_required','pending','assigned','loaded','out_for_delivery','delivered','partially_delivered','failed','returned');
create type invoice_status as enum ('draft','unpaid','partially_paid','paid','cancelled'); -- 'overdue' is derived at read time
create type route_status as enum ('planned','in_progress','completed','cancelled');
create type route_stop_status as enum ('pending','arrived','completed','skipped');
create type visit_status as enum ('scheduled','in_progress','completed','missed');
create type return_reason as enum ('damaged','expired','incorrect_product','customer_rejection','unsold_inventory','quality_issue');
create type approval_status as enum ('pending','approved','rejected');
create type settlement_status as enum ('draft','submitted','under_review','approved','rejected');
create type target_period as enum ('daily','monthly');
create type target_scope as enum ('sales_rep','vehicle','territory');
create type notification_severity as enum ('info','warning','critical');

-- ---------------------------------------------------------------- helpers
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- organisation
create table territories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  emirate text not null,
  color text not null default '#10b981',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table warehouses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  address text not null,
  emirate text not null,
  lat double precision not null,
  lng double precision not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  photo_url text,
  phone text not null,
  email text not null unique,
  role app_role not null,
  territory_id uuid references territories(id),
  status employee_status not null default 'active',
  joined_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- App users = Supabase auth users + role. Never store service keys client-side.
create table users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  role app_role not null,
  employee_id uuid references employees(id),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  registration_number text not null unique,
  name text not null,
  type vehicle_type not null,
  make text not null,
  model text not null,
  year int not null check (year between 2000 and 2100),
  driver_id uuid references employees(id),
  sales_rep_id uuid references employees(id),
  territory_id uuid references territories(id),
  home_warehouse_id uuid not null references warehouses(id),
  capacity_kg int not null check (capacity_kg > 0),
  status vehicle_status not null default 'idle',
  active boolean not null default true,
  last_lat double precision,
  last_lng double precision,
  last_location_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table employees add column vehicle_id uuid references vehicles(id);

-- ---------------------------------------------------------------- customers
create table customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  business_name text not null,
  contact_person text not null,
  phone text not null,
  email text,
  category customer_category not null,
  segment customer_segment not null default 'standard',
  trn text check (trn is null or trn ~ '^\d{15}$'),
  address_line1 text not null,
  area text not null,
  city text not null,
  emirate text not null,
  po_box text,
  lat double precision not null,
  lng double precision not null,
  territory_id uuid references territories(id),
  sales_rep_id uuid references employees(id),
  credit_limit bigint not null default 0 check (credit_limit >= 0),
  currency char(3) not null default 'AED',
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 180),
  opening_balance bigint not null default 0 check (opening_balance >= 0),
  opening_balance_as_of date,
  status customer_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_name, phone)
);
create table customer_notes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  text text not null,
  author text not null,
  created_at timestamptz not null default now()
);
create table customer_follow_ups (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  due_date date not null,
  text text not null,
  assigned_to uuid references employees(id),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- products & stock
create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  barcode text not null unique check (barcode ~ '^\d{8,14}$'),
  name text not null,
  category product_category not null,
  supplier text not null,
  image_url text,
  currency char(3) not null default 'AED',
  purchase_price bigint not null check (purchase_price > 0),
  retail_price bigint not null check (retail_price > 0),
  wholesale_price bigint not null check (wholesale_price > 0 and wholesale_price <= retail_price),
  unit text not null,
  units_per_carton int not null check (units_per_carton > 0),
  tax_rate_bps int not null default 500 check (tax_rate_bps between 0 and 10000),
  min_stock_level int not null default 0,
  van_min_stock_level int not null default 0,
  shelf_life_days int not null default 365,
  weight_kg numeric(10,3) not null default 1,
  status text not null default 'active' check (status in ('active','discontinued')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table product_batches (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  batch_number text not null,
  manufactured_on date not null,
  expires_on date not null check (expires_on > manufactured_on),
  received_at timestamptz not null default now(),
  supplier text not null,
  unit_cost bigint not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique (product_id, batch_number)
);

-- One row per batch × location × condition. Quantity can never go negative.
create table inventory_balances (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  batch_id uuid not null references product_batches(id),
  location_type location_type not null,
  location_id uuid not null,
  condition stock_condition not null default 'saleable',
  quantity int not null default 0 check (quantity >= 0),
  reserved int not null default 0 check (reserved >= 0 and reserved <= quantity),
  updated_at timestamptz not null default now(),
  unique (batch_id, location_type, location_id, condition)
);
create index on inventory_balances (product_id, location_type, location_id);

-- Contract entity `van_inventory`.
create view van_inventory as
  select b.*, v.name as vehicle_name, pb.expires_on
  from inventory_balances b
  join vehicles v on v.id = b.location_id
  join product_batches pb on pb.id = b.batch_id
  where b.location_type = 'vehicle';

-- Append-only stock ledger. Balances must always equal the sum of movements.
create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  txn_id uuid not null,
  type movement_type not null,
  product_id uuid not null references products(id),
  batch_id uuid not null references product_batches(id),
  quantity int not null check (quantity > 0),
  from_type location_type, from_id uuid, from_condition stock_condition,
  to_type location_type, to_id uuid, to_condition stock_condition,
  reference_type text,
  reference_id uuid,
  unit_cost bigint not null,
  note text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  check (from_id is not null or to_id is not null)
);
create index on inventory_movements (txn_id);
create index on inventory_movements (product_id, created_at);

create table stock_transfers (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  txn_id uuid not null,
  type transfer_type not null,
  from_type location_type not null, from_id uuid not null,
  to_type location_type not null, to_id uuid not null,
  note text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  check (not (from_type = to_type and from_id = to_id))
);
create table stock_transfer_items (
  transfer_id uuid not null references stock_transfers(id) on delete cascade,
  product_id uuid not null references products(id),
  batch_id uuid not null references product_batches(id),
  quantity int not null check (quantity > 0),
  primary key (transfer_id, batch_id)
);

-- ---------------------------------------------------------------- routes & visits
create table routes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  date date not null,
  vehicle_id uuid not null references vehicles(id),
  sales_rep_id uuid references employees(id),
  territory_id uuid references territories(id),
  start_warehouse_id uuid not null references warehouses(id),
  status route_status not null default 'planned',
  estimated_distance_km numeric(8,1) not null default 0, -- mock estimate, not routing-engine output
  estimated_duration_min int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_route_per_van_per_day on routes (vehicle_id, date) where status in ('planned','in_progress');

create table route_stops (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references routes(id) on delete cascade,
  customer_id uuid not null references customers(id),
  sequence int not null,
  planned_arrival timestamptz not null,
  planned_duration_min int not null default 20,
  status route_stop_status not null default 'pending',
  arrived_at timestamptz,
  departed_at timestamptz,
  leg_distance_km numeric(8,1) not null default 0,
  leg_duration_min int not null default 0,
  unique (route_id, customer_id)
);

create table customer_visits (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id),
  sales_rep_id uuid not null references employees(id),
  vehicle_id uuid references vehicles(id),
  route_stop_id uuid references route_stops(id) on delete set null,
  scheduled_at timestamptz not null,
  check_in_at timestamptz,
  check_out_at timestamptz check (check_out_at is null or check_in_at is null or check_out_at >= check_in_at),
  status visit_status not null default 'scheduled',
  lat double precision, lng double precision,
  notes text,
  follow_up_required boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- sales
create table sales_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  type order_type not null,
  customer_id uuid not null references customers(id),
  sales_rep_id uuid references employees(id),
  vehicle_id uuid references vehicles(id),
  source_type location_type not null,
  source_id uuid not null,
  price_tier price_tier not null,
  payment_method payment_method not null,
  order_date timestamptz not null default now(),
  status order_status not null default 'draft',
  payment_status payment_status not null default 'unpaid',
  delivery_status delivery_status not null default 'pending',
  currency char(3) not null default 'AED',
  order_discount_bps int not null default 0 check (order_discount_bps between 0 and 5000),
  subtotal bigint not null default 0,
  discount_total bigint not null default 0,
  tax_total bigint not null default 0,
  total bigint not null default 0,
  amount_paid bigint not null default 0,
  txn_id uuid,
  external_ref text,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (type <> 'van_sale' or source_type = 'vehicle')
);
create unique index on sales_orders (external_ref) where external_ref is not null;

create table sales_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references sales_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity int not null check (quantity > 0),
  unit_price bigint not null check (unit_price >= 0),
  discount_bps int not null default 0,
  tax_rate_bps int not null,
  line_subtotal bigint not null,
  line_discount bigint not null,
  line_tax bigint not null,
  line_total bigint not null,
  unit_cost bigint,              -- batch cost at confirmation (null = unknown → excluded from gross profit)
  allocations jsonb,             -- [{batch_id, quantity}] FEFO allocation
  unique (order_id, product_id)
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  order_id uuid not null unique references sales_orders(id),
  customer_id uuid not null references customers(id),
  sales_rep_id uuid references employees(id),
  vehicle_id uuid references vehicles(id),
  issue_date date not null,
  due_date date not null check (due_date >= issue_date),
  status invoice_status not null default 'unpaid',
  currency char(3) not null default 'AED',
  subtotal bigint not null,
  discount_total bigint not null,
  tax_total bigint not null,
  total bigint not null,
  amount_paid bigint not null default 0,
  amount_credited bigint not null default 0,
  payment_method payment_method not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (amount_paid >= 0 and amount_credited >= 0 and amount_paid + amount_credited <= total)
);
create table invoice_lines (
  invoice_id uuid not null references invoices(id) on delete cascade,
  product_id uuid not null references products(id),
  description text not null,
  quantity int not null check (quantity > 0),
  unit_price bigint not null,
  discount bigint not null,
  tax_rate_bps int not null,
  tax bigint not null,
  total bigint not null,
  primary key (invoice_id, product_id)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  txn_id uuid not null,
  customer_id uuid not null references customers(id),
  invoice_id uuid references invoices(id),   -- null = settles migrated opening balance
  amount bigint not null check (amount > 0),
  currency char(3) not null default 'AED',
  method payment_method not null check (method <> 'credit'),
  reference text,
  collected_by uuid references employees(id),
  vehicle_id uuid references vehicles(id),
  received_at timestamptz not null default now(),
  status text not null default 'completed' check (status in ('completed','voided')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (method not in ('bank_transfer','cheque') or reference is not null)
);

-- ---------------------------------------------------------------- deliveries
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  delivery_number text not null unique,
  order_id uuid not null unique references sales_orders(id),
  customer_id uuid not null references customers(id),
  vehicle_id uuid references vehicles(id),
  driver_id uuid references employees(id),
  scheduled_for timestamptz not null,
  status delivery_status not null default 'pending' check (status <> 'not_required'),
  notes text,
  failure_reason text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table delivery_items (
  delivery_id uuid not null references deliveries(id) on delete cascade,
  product_id uuid not null references products(id),
  ordered_qty int not null check (ordered_qty > 0),
  delivered_qty int not null default 0 check (delivered_qty between 0 and ordered_qty),
  primary key (delivery_id, product_id)
);
create table delivery_status_history (
  id bigserial primary key,
  delivery_id uuid not null references deliveries(id) on delete cascade,
  status delivery_status not null,
  at timestamptz not null default now(),
  by text not null,
  note text
);
create table delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null unique references deliveries(id) on delete cascade,
  received_by text not null,
  signature_path text,                -- Supabase Storage object path
  photo_paths text[] not null default '{}',
  notes text,
  captured_at timestamptz not null default now(),
  lat double precision, lng double precision
);

-- ---------------------------------------------------------------- returns
create table product_returns (
  id uuid primary key default gen_random_uuid(),
  return_number text not null unique,
  invoice_id uuid references invoices(id),
  customer_id uuid not null references customers(id),
  product_id uuid not null references products(id),
  batch_id uuid references product_batches(id),
  quantity int not null check (quantity > 0),
  reason return_reason not null,
  vehicle_id uuid references vehicles(id),
  submitted_by uuid references users(id),
  image_paths text[] not null default '{}',
  status approval_status not null default 'pending',
  credit_amount bigint not null default 0,
  credit_applied bigint not null default 0,
  refund_amount bigint not null default 0,
  restock_condition stock_condition,
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  review_note text,
  txn_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reason not in ('damaged','expired','quality_issue') or restock_condition is distinct from 'saleable')
);

-- ---------------------------------------------------------------- settlements
create table settlements (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  sales_rep_id uuid not null references employees(id),
  vehicle_id uuid not null references vehicles(id),
  date date not null,
  status settlement_status not null default 'draft',
  currency char(3) not null default 'AED',
  total_sales bigint not null default 0,
  cash_sales bigint not null default 0,
  credit_sales bigint not null default 0,
  payments_collected bigint not null default 0,
  cash_collected bigint not null default 0,
  cash_refunds bigint not null default 0,
  expected_cash bigint not null default 0,
  actual_cash bigint not null default 0,
  cash_discrepancy bigint generated always as (actual_cash - expected_cash) stored,
  stock_discrepancy_units int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_settlement_per_van_day on settlements (vehicle_id, date) where status <> 'rejected';
create table settlement_lines (
  settlement_id uuid not null references settlements(id) on delete cascade,
  product_id uuid not null references products(id),
  opening int not null, loaded int not null, sold int not null, returned int not null,
  unloaded int not null, damaged int not null,
  expected_closing int not null, counted_closing int not null check (counted_closing >= 0),
  primary key (settlement_id, product_id)
);
create table settlement_events (
  id bigserial primary key,
  settlement_id uuid not null references settlements(id) on delete cascade,
  action text not null,
  text text,
  by uuid references users(id),
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------- targets, telemetry, notifications, audit
create table sales_targets (
  id uuid primary key default gen_random_uuid(),
  period target_period not null,
  scope target_scope not null,
  scope_id uuid not null,
  period_start date not null,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period, scope, scope_id, period_start)
);

-- Written by the Flutter app (one row per GPS ping); consumed via Realtime.
create table location_events (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references vehicles(id),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  speed_kmh real not null default 0,
  heading real not null default 0,
  accuracy_m real,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null default 'mobile_app' check (source in ('mobile_app','simulator')),
  device_id text
);
create index on location_events (vehicle_id, recorded_at desc);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  user_id uuid references users(id),
  category text not null,
  severity notification_severity not null,
  title text not null,
  message text not null,
  href text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (key, user_id)
);

create table audit_log (
  id bigserial primary key,
  txn_id uuid not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  actor uuid references users(id),
  at timestamptz not null default now(),
  summary text not null
);
create index on audit_log (entity_type, entity_id);

create table app_settings (
  id boolean primary key default true check (id),
  settings jsonb not null,
  updated_at timestamptz not null default now()
);

-- Gap-free document numbering, incremented inside the business transactions.
create table doc_sequences (
  key text primary key,
  prefix text not null,
  next_value bigint not null default 1
);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['territories','warehouses','employees','users','vehicles','customers','products','routes','customer_visits','sales_orders','invoices','payments','deliveries','product_returns','settlements','sales_targets']
  loop
    execute format('create trigger %I_updated before update on %I for each row execute function set_updated_at()', t, t);
  end loop;
end $$;
