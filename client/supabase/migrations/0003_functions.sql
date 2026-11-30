-- =============================================================================
-- Atomic business transactions (PROPOSED, for review)
-- Each function runs in a single transaction, locks the balance rows it
-- touches (SELECT … FOR UPDATE) and re-validates every rule server-side, so two
-- devices cannot sell or transfer the same stock twice. Mirrors the TypeScript
-- domain services in src/lib/domain (the demo's reference implementation).
-- =============================================================================

create or replace function next_doc_number(p_key text) returns text
language plpgsql as $$
declare v_prefix text; v_n bigint;
begin
  update doc_sequences set next_value = next_value + 1 where key = p_key returning prefix, next_value - 1 into v_prefix, v_n;
  if not found then raise exception 'Unknown sequence %', p_key; end if;
  return v_prefix || lpad(v_n::text, 6, '0');
end $$;

-- Low-level stock move with row locks. Raises on insufficient/negative stock.
create or replace function move_stock(
  p_txn uuid, p_type movement_type, p_product uuid, p_batch uuid, p_qty int,
  p_from_type location_type, p_from_id uuid, p_from_cond stock_condition,
  p_to_type location_type, p_to_id uuid, p_to_cond stock_condition,
  p_ref_type text, p_ref_id uuid, p_consume_reserved boolean default false
) returns void language plpgsql as $$
declare v_bal inventory_balances; v_cost bigint;
begin
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  select unit_cost into v_cost from product_batches where id = p_batch and product_id = p_product;
  if not found then raise exception 'Batch % does not belong to product', p_batch; end if;

  if p_from_id is not null then
    select * into v_bal from inventory_balances
      where batch_id = p_batch and location_type = p_from_type and location_id = p_from_id and condition = p_from_cond
      for update;
    if not found or (v_bal.quantity - case when p_consume_reserved then 0 else v_bal.reserved end) < p_qty then
      raise exception 'insufficient_stock' using detail = format('batch %s at %s', p_batch, p_from_id);
    end if;
    update inventory_balances set quantity = quantity - p_qty,
      reserved = case when p_consume_reserved then greatest(0, reserved - p_qty) else reserved end,
      updated_at = now()
      where id = v_bal.id;
  end if;

  if p_to_id is not null then
    insert into inventory_balances (product_id, batch_id, location_type, location_id, condition, quantity)
      values (p_product, p_batch, p_to_type, p_to_id, p_to_cond, p_qty)
      on conflict (batch_id, location_type, location_id, condition)
      do update set quantity = inventory_balances.quantity + excluded.quantity, updated_at = now();
  end if;

  insert into inventory_movements (txn_id, type, product_id, batch_id, quantity, from_type, from_id, from_condition, to_type, to_id, to_condition, reference_type, reference_id, unit_cost, created_by)
  values (p_txn, p_type, p_product, p_batch, p_qty, p_from_type, p_from_id, p_from_cond, p_to_type, p_to_id, p_to_cond, p_ref_type, p_ref_id, v_cost, auth.uid());
end $$;

-- FEFO allocation of saleable, non-expired, unreserved stock.
create or replace function allocate_fefo(p_product uuid, p_type location_type, p_loc uuid, p_qty int)
returns table (batch_id uuid, quantity int) language plpgsql as $$
declare r record; v_left int := p_qty;
begin
  for r in
    select b.batch_id, b.quantity - b.reserved as free
    from inventory_balances b join product_batches pb on pb.id = b.batch_id
    where b.product_id = p_product and b.location_type = p_type and b.location_id = p_loc
      and b.condition = 'saleable' and pb.expires_on >= current_date and b.quantity - b.reserved > 0
    order by pb.expires_on
    for update of b
  loop
    exit when v_left <= 0;
    batch_id := r.batch_id; quantity := least(v_left, r.free); v_left := v_left - quantity;
    return next;
  end loop;
  if v_left > 0 then raise exception 'insufficient_stock' using detail = format('product %s short by %s', p_product, v_left); end if;
end $$;

-- ---------------------------------------------------------------- transfer_stock
-- p_items: [{"product_id": uuid, "batch_id": uuid|null, "quantity": int}]
create or replace function transfer_stock(p_type transfer_type, p_from_type location_type, p_from uuid, p_to_type location_type, p_to uuid, p_items jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_txn uuid := gen_random_uuid(); v_id uuid := gen_random_uuid(); it jsonb; a record; v_mt movement_type := p_type::text::movement_type;
begin
  if not has_role('super_admin','general_manager','warehouse_manager','dispatcher') then raise exception 'forbidden'; end if;
  if (p_type = 'van_loading' and (p_from_type, p_to_type) <> ('warehouse','vehicle'))
     or (p_type = 'van_unloading' and (p_from_type, p_to_type) <> ('vehicle','warehouse'))
     or (p_type = 'warehouse_transfer' and (p_from_type, p_to_type) <> ('warehouse','warehouse'))
     or p_from = p_to then raise exception 'invalid_transfer'; end if;
  insert into stock_transfers (id, number, txn_id, type, from_type, from_id, to_type, to_id, note, created_by)
    values (v_id, next_doc_number('transfer'), v_txn, p_type, p_from_type, p_from, p_to_type, p_to, p_note, auth.uid());
  for it in select * from jsonb_array_elements(p_items) loop
    if it->>'batch_id' is not null then
      if exists (select 1 from product_batches where id = (it->>'batch_id')::uuid and expires_on < current_date) then raise exception 'expired_batch'; end if;
      perform move_stock(v_txn, v_mt, (it->>'product_id')::uuid, (it->>'batch_id')::uuid, (it->>'quantity')::int, p_from_type, p_from, 'saleable', p_to_type, p_to, 'saleable', 'stock_transfer', v_id);
      insert into stock_transfer_items values (v_id, (it->>'product_id')::uuid, (it->>'batch_id')::uuid, (it->>'quantity')::int);
    else
      for a in select * from allocate_fefo((it->>'product_id')::uuid, p_from_type, p_from, (it->>'quantity')::int) loop
        perform move_stock(v_txn, v_mt, (it->>'product_id')::uuid, a.batch_id, a.quantity, p_from_type, p_from, 'saleable', p_to_type, p_to, 'saleable', 'stock_transfer', v_id);
        insert into stock_transfer_items values (v_id, (it->>'product_id')::uuid, a.batch_id, a.quantity)
          on conflict (transfer_id, batch_id) do update set quantity = stock_transfer_items.quantity + excluded.quantity;
      end loop;
    end if;
  end loop;
  insert into audit_log (txn_id, action, entity_type, entity_id, actor, summary) values (v_txn, 'stock.' || p_type, 'stock_transfer', v_id, auth.uid(), 'Transfer');
  return v_id;
end $$;

-- ---------------------------------------------------------------- confirm_sales_order
-- Idempotency: status must be 'draft' (row-locked), so a second call fails.
create or replace function confirm_sales_order(p_order uuid, p_payment jsonb default null, p_scheduled_for timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare o sales_orders; it sales_order_items; a record; v_txn uuid := gen_random_uuid(); v_cost bigint; v_alloc jsonb;
        v_outstanding bigint; v_limit bigint;
begin
  select * into o from sales_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  if o.status <> 'draft' then raise exception 'duplicate_confirmation'; end if;
  if has_role('sales_rep') and o.sales_rep_id <> current_employee_id() then raise exception 'forbidden'; end if;

  if o.payment_method = 'credit' then
    select credit_limit into v_limit from customers where id = o.customer_id for update;
    select coalesce(sum(total - amount_paid - amount_credited), 0) into v_outstanding
      from invoices where customer_id = o.customer_id and status in ('unpaid','partially_paid');
    if o.total > v_limit - v_outstanding then raise exception 'credit_limit'; end if;
  end if;

  for it in select * from sales_order_items where order_id = o.id loop
    v_cost := 0; v_alloc := '[]'::jsonb;
    for a in select * from allocate_fefo(it.product_id, o.source_type, o.source_id, it.quantity) loop
      if o.type = 'van_sale' then
        perform move_stock(v_txn, 'sale', it.product_id, a.batch_id, a.quantity, o.source_type, o.source_id, 'saleable', null, null, null, 'sales_order', o.id);
      else
        update inventory_balances set reserved = reserved + a.quantity
          where batch_id = a.batch_id and location_type = o.source_type and location_id = o.source_id and condition = 'saleable';
      end if;
      v_cost := v_cost + a.quantity * (select unit_cost from product_batches where id = a.batch_id);
      v_alloc := v_alloc || jsonb_build_object('batch_id', a.batch_id, 'quantity', a.quantity);
    end loop;
    update sales_order_items set unit_cost = round(v_cost::numeric / it.quantity), allocations = v_alloc where id = it.id;
  end loop;

  update sales_orders set status = case when type = 'van_sale' then 'completed' else 'confirmed' end,
    delivery_status = case when type = 'van_sale' then 'not_required' else 'pending' end,
    confirmed_at = now(), txn_id = v_txn where id = o.id;

  if o.type <> 'van_sale' then
    insert into deliveries (delivery_number, order_id, customer_id, vehicle_id, scheduled_for, status)
      values (next_doc_number('delivery'), o.id, o.customer_id, o.vehicle_id, coalesce(p_scheduled_for, now()), case when o.vehicle_id is null then 'pending' else 'assigned' end);
  end if;
  if o.type = 'van_sale' or p_payment is not null then
    perform create_invoice_for_order(o.id, v_txn);
    if p_payment is not null then
      perform record_payment(o.customer_id, (select id from invoices where order_id = o.id), (p_payment->>'amount')::bigint, (p_payment->>'method')::payment_method, p_payment->>'reference', o.sales_rep_id, o.vehicle_id);
    end if;
  end if;
  insert into audit_log (txn_id, action, entity_type, entity_id, actor, summary) values (v_txn, 'order.confirmed', 'sales_order', o.id, auth.uid(), o.order_number);
  return v_txn;
end $$;

create or replace function create_invoice_for_order(p_order uuid, p_txn uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare o sales_orders; v_id uuid := gen_random_uuid(); v_terms int;
begin
  select * into o from sales_orders where id = p_order for update;
  if exists (select 1 from invoices where order_id = p_order) then raise exception 'duplicate'; end if;
  select case when o.payment_method = 'credit' then payment_terms_days else 0 end into v_terms from customers where id = o.customer_id;
  insert into invoices (id, invoice_number, order_id, customer_id, sales_rep_id, vehicle_id, issue_date, due_date, currency, subtotal, discount_total, tax_total, total, payment_method)
    values (v_id, next_doc_number('invoice'), o.id, o.customer_id, o.sales_rep_id, o.vehicle_id, current_date, current_date + v_terms, o.currency, o.subtotal, o.discount_total, o.tax_total, o.total, o.payment_method);
  insert into invoice_lines select v_id, i.product_id, p.name, i.quantity, i.unit_price, i.line_discount, i.tax_rate_bps, i.line_tax, i.line_total
    from sales_order_items i join products p on p.id = i.product_id where i.order_id = o.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- record_payment
create or replace function record_payment(p_customer uuid, p_invoice uuid, p_amount bigint, p_method payment_method, p_reference text, p_collected_by uuid, p_vehicle uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invoices; v_id uuid := gen_random_uuid(); v_txn uuid := gen_random_uuid(); v_balance bigint;
begin
  if not has_role('super_admin','general_manager','sales_manager','accountant','sales_rep','driver') then raise exception 'forbidden'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  if p_method = 'credit' then raise exception 'invalid_method'; end if;
  if p_invoice is not null then
    select * into inv from invoices where id = p_invoice for update;
    if inv.customer_id <> p_customer then raise exception 'customer_mismatch'; end if;
    if inv.status = 'cancelled' then raise exception 'invalid_state'; end if;
    v_balance := inv.total - inv.amount_paid - inv.amount_credited;
    if p_amount > v_balance then raise exception 'overpayment'; end if;
    update invoices set amount_paid = amount_paid + p_amount,
      status = case when amount_paid + p_amount + amount_credited >= total then 'paid' else 'partially_paid' end
      where id = p_invoice;
    update sales_orders set amount_paid = amount_paid + p_amount,
      payment_status = case when amount_paid + p_amount >= total then 'paid' else 'partially_paid' end
      where id = inv.order_id;
  else
    select opening_balance - coalesce((select sum(amount) from payments where customer_id = p_customer and invoice_id is null and status = 'completed'), 0)
      into v_balance from customers where id = p_customer for update;
    if p_amount > v_balance then raise exception 'overpayment'; end if;
  end if;
  insert into payments (id, receipt_number, txn_id, customer_id, invoice_id, amount, method, reference, collected_by, vehicle_id)
    values (v_id, next_doc_number('receipt'), v_txn, p_customer, p_invoice, p_amount, p_method, p_reference, p_collected_by, p_vehicle);
  insert into audit_log (txn_id, action, entity_type, entity_id, actor, summary) values (v_txn, 'payment.recorded', 'payment', v_id, auth.uid(), p_amount::text);
  return v_id;
end $$;

-- ---------------------------------------------------------------- approve_product_return
create or replace function approve_product_return(p_return uuid, p_condition stock_condition default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r product_returns; v_cond stock_condition; v_txn uuid := gen_random_uuid(); v_loc_type location_type; v_loc uuid; v_batch uuid; v_applied bigint := 0; inv invoices;
begin
  if not has_role('super_admin','general_manager','sales_manager','warehouse_manager','accountant') then raise exception 'forbidden'; end if;
  select * into r from product_returns where id = p_return for update;
  if r.status <> 'pending' then raise exception 'invalid_state'; end if;
  v_cond := coalesce(p_condition, case when r.reason in ('damaged','quality_issue') then 'damaged'::stock_condition when r.reason = 'expired' then 'expired' else 'saleable' end);
  if r.reason in ('damaged','expired','quality_issue') and v_cond = 'saleable' then raise exception 'invalid_condition'; end if;
  if r.vehicle_id is not null then v_loc_type := 'vehicle'; v_loc := r.vehicle_id; else v_loc_type := 'warehouse'; v_loc := (select id from warehouses order by created_at limit 1); end if;
  v_batch := coalesce(r.batch_id, (select id from product_batches where product_id = r.product_id order by expires_on desc limit 1));
  perform move_stock(v_txn, 'customer_return', r.product_id, v_batch, r.quantity, null, null, null, v_loc_type, v_loc, v_cond, 'product_return', r.id);
  if r.invoice_id is not null then
    select * into inv from invoices where id = r.invoice_id for update;
    v_applied := least(r.credit_amount, inv.total - inv.amount_paid - inv.amount_credited);
    update invoices set amount_credited = amount_credited + v_applied,
      status = case when amount_paid + amount_credited + v_applied >= total then 'paid' else status end where id = inv.id;
  end if;
  update product_returns set status = 'approved', restock_condition = v_cond, batch_id = v_batch, credit_applied = v_applied,
    refund_amount = credit_amount - v_applied, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note, txn_id = v_txn where id = r.id;
end $$;

-- ---------------------------------------------------------------- approve_settlement
create or replace function approve_settlement(p_settlement uuid, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s settlements; l settlement_lines; v_txn uuid := gen_random_uuid(); v_delta int; a record;
begin
  if not has_role('super_admin','general_manager','sales_manager','accountant') then raise exception 'forbidden'; end if;
  select * into s from settlements where id = p_settlement for update;
  if s.status not in ('submitted','under_review') then raise exception 'invalid_transition'; end if;
  for l in select * from settlement_lines where settlement_id = s.id loop
    v_delta := l.counted_closing - l.expected_closing;
    if v_delta < 0 then
      for a in select * from allocate_fefo(l.product_id, 'vehicle', s.vehicle_id, -v_delta) loop
        perform move_stock(v_txn, 'adjustment', l.product_id, a.batch_id, a.quantity, 'vehicle', s.vehicle_id, 'saleable', null, null, null, 'settlement', s.id);
      end loop;
    elsif v_delta > 0 then
      perform move_stock(v_txn, 'adjustment', l.product_id, (select id from product_batches where product_id = l.product_id order by expires_on desc limit 1), v_delta, null, null, null, 'vehicle', s.vehicle_id, 'saleable', 'settlement', s.id);
    end if;
  end loop;
  update settlements set status = 'approved' where id = s.id;
  insert into settlement_events (settlement_id, action, text, by) values (s.id, 'approved', p_comment, auth.uid());
end $$;

-- ---------------------------------------------------------------- location ingest (Flutter)
create or replace function ingest_location_events(p_events jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; n int := 0; v_vehicle uuid := my_vehicle_id();
begin
  if v_vehicle is null then raise exception 'no_vehicle_assigned'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    insert into location_events (vehicle_id, lat, lng, speed_kmh, heading, accuracy_m, recorded_at, device_id)
      values (v_vehicle, (e->>'lat')::float8, (e->>'lng')::float8, coalesce((e->>'speed_kmh')::real, 0), coalesce((e->>'heading')::real, 0), (e->>'accuracy_m')::real, (e->>'recorded_at')::timestamptz, e->>'device_id');
    n := n + 1;
  end loop;
  update vehicles set last_lat = (p_events->-1->>'lat')::float8, last_lng = (p_events->-1->>'lng')::float8, last_location_at = (p_events->-1->>'recorded_at')::timestamptz where id = v_vehicle;
  return n;
end $$;

-- Expose RPCs to signed-in users only.
revoke all on function move_stock, allocate_fefo, create_invoice_for_order from public, authenticated;
grant execute on function transfer_stock, confirm_sales_order, record_payment, approve_product_return, approve_settlement, ingest_location_events to authenticated;
