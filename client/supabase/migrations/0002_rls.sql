-- =============================================================================
-- Row-level security (PROPOSED, for review)
-- The browser only ever holds the anon key + the user's session JWT.
-- All writes to stock, invoices, payments and settlements go through the
-- SECURITY DEFINER functions in 0003_functions.sql; direct table writes for
-- those entities are not granted to `authenticated`.
-- =============================================================================

create or replace function public.current_role_name() returns app_role
language sql stable security definer set search_path = public as $$
  select role from users where id = auth.uid() and active
$$;

create or replace function public.current_employee_id() returns uuid
language sql stable security definer set search_path = public as $$
  select employee_id from users where id = auth.uid() and active
$$;

create or replace function public.has_role(variadic roles app_role[]) returns boolean
language sql stable as $$ select current_role_name() = any(roles) $$;

create or replace function public.is_manager() returns boolean
language sql stable as $$ select has_role('super_admin','general_manager','sales_manager') $$;

create or replace function public.my_vehicle_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from vehicles where sales_rep_id = current_employee_id() or driver_id = current_employee_id() limit 1
$$;

-- Enable RLS everywhere.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- reference data: everyone signed in may read
create policy read_all on territories for select to authenticated using (true);
create policy read_all on warehouses for select to authenticated using (true);
create policy read_all on products for select to authenticated using (true);
create policy read_all on product_batches for select to authenticated using (true);
create policy read_all on employees for select to authenticated using (true);
create policy read_all on vehicles for select to authenticated using (true);
create policy read_all on app_settings for select to authenticated using (true);

create policy manage on products for all to authenticated using (has_role('super_admin','general_manager','warehouse_manager')) with check (has_role('super_admin','general_manager','warehouse_manager'));
create policy manage on vehicles for all to authenticated using (has_role('super_admin','general_manager','dispatcher')) with check (has_role('super_admin','general_manager','dispatcher'));
create policy manage on employees for all to authenticated using (is_manager()) with check (is_manager());
create policy manage on app_settings for all to authenticated using (has_role('super_admin','general_manager')) with check (has_role('super_admin','general_manager'));
create policy self_read on users for select to authenticated using (id = auth.uid() or has_role('super_admin'));
create policy admin_manage on users for all to authenticated using (has_role('super_admin')) with check (has_role('super_admin'));

-- ---------------------------------------------------------------- customers: reps see their own book
create policy read_customers on customers for select to authenticated
  using (not has_role('sales_rep') or sales_rep_id = current_employee_id());
create policy manage_customers on customers for all to authenticated
  using (is_manager()) with check (is_manager());
create policy notes_rw on customer_notes for all to authenticated
  using (exists (select 1 from customers c where c.id = customer_id))
  with check (exists (select 1 from customers c where c.id = customer_id));
create policy followups_rw on customer_follow_ups for all to authenticated
  using (exists (select 1 from customers c where c.id = customer_id))
  with check (exists (select 1 from customers c where c.id = customer_id));

-- ---------------------------------------------------------------- stock: read-only to clients (writes via RPC)
create policy read_balances on inventory_balances for select to authenticated
  using (not has_role('sales_rep','driver') or (location_type = 'vehicle' and location_id = my_vehicle_id()) or location_type = 'warehouse');
create policy read_movements on inventory_movements for select to authenticated
  using (not has_role('sales_rep','driver') or from_id = my_vehicle_id() or to_id = my_vehicle_id());
create policy read_transfers on stock_transfers for select to authenticated using (true);
create policy read_transfer_items on stock_transfer_items for select to authenticated using (true);

-- ---------------------------------------------------------------- sales documents: reps limited to their own
create policy read_orders on sales_orders for select to authenticated
  using (not has_role('sales_rep','driver') or sales_rep_id = current_employee_id() or vehicle_id = my_vehicle_id());
create policy read_order_items on sales_order_items for select to authenticated
  using (exists (select 1 from sales_orders o where o.id = order_id));
create policy draft_orders on sales_orders for insert to authenticated
  with check (status = 'draft' and has_role('super_admin','general_manager','sales_manager','sales_rep'));
create policy read_invoices on invoices for select to authenticated
  using (not has_role('sales_rep','driver') or sales_rep_id = current_employee_id());
create policy read_invoice_lines on invoice_lines for select to authenticated
  using (exists (select 1 from invoices i where i.id = invoice_id));
create policy read_payments on payments for select to authenticated
  using (not has_role('sales_rep','driver') or collected_by = current_employee_id());

-- ---------------------------------------------------------------- operations
create policy read_deliveries on deliveries for select to authenticated
  using (not has_role('driver','sales_rep') or vehicle_id = my_vehicle_id());
create policy read_delivery_items on delivery_items for select to authenticated using (exists (select 1 from deliveries d where d.id = delivery_id));
create policy read_delivery_history on delivery_status_history for select to authenticated using (exists (select 1 from deliveries d where d.id = delivery_id));
create policy read_proofs on delivery_proofs for select to authenticated using (exists (select 1 from deliveries d where d.id = delivery_id));
create policy read_routes on routes for select to authenticated
  using (not has_role('sales_rep','driver') or vehicle_id = my_vehicle_id());
create policy manage_routes on routes for all to authenticated
  using (has_role('super_admin','general_manager','sales_manager','dispatcher')) with check (has_role('super_admin','general_manager','sales_manager','dispatcher'));
create policy read_stops on route_stops for select to authenticated using (exists (select 1 from routes r where r.id = route_id));
create policy manage_stops on route_stops for all to authenticated
  using (has_role('super_admin','general_manager','sales_manager','dispatcher')) with check (has_role('super_admin','general_manager','sales_manager','dispatcher'));
create policy visits_rw on customer_visits for all to authenticated
  using (not has_role('sales_rep') or sales_rep_id = current_employee_id())
  with check (not has_role('sales_rep') or sales_rep_id = current_employee_id());
create policy read_returns on product_returns for select to authenticated
  using (not has_role('sales_rep','driver') or vehicle_id = my_vehicle_id());
create policy read_settlements on settlements for select to authenticated
  using (not has_role('sales_rep') or sales_rep_id = current_employee_id());
create policy read_settlement_lines on settlement_lines for select to authenticated using (exists (select 1 from settlements s where s.id = settlement_id));
create policy read_settlement_events on settlement_events for select to authenticated using (exists (select 1 from settlements s where s.id = settlement_id));
create policy read_targets on sales_targets for select to authenticated using (true);
create policy manage_targets on sales_targets for all to authenticated using (is_manager()) with check (is_manager());

-- ---------------------------------------------------------------- telemetry
-- Devices may only insert pings for the vehicle their user is assigned to.
create policy insert_own_location on location_events for insert to authenticated
  with check (vehicle_id = my_vehicle_id() and source = 'mobile_app');
create policy read_locations on location_events for select to authenticated
  using (not has_role('sales_rep','driver') or vehicle_id = my_vehicle_id());

-- ---------------------------------------------------------------- notifications & audit
create policy own_notifications on notifications for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy read_audit on audit_log for select to authenticated using (has_role('super_admin','general_manager','accountant'));

-- Storage (configure in dashboard): bucket `delivery-proofs` and `return-evidence`
-- private; objects readable by managers and by the uploading driver/rep.
