import type { DbState, Delivery, OrderType, PaymentMethod, PriceTier, SalesOrder, SalesOrderItem, StockLocation } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { audit, type Ctx, DomainError, findOrThrow, invariant, nextNumber } from "./context";
import { allocateFefo, availableQty, locationName, moveStock, releaseReservation, reserveStock } from "./inventory";
import { calcLine, combineDiscountBps, sumLines, unitPriceFor } from "./pricing";
import { applyCredit, createInvoiceForOrder } from "./invoices";
import { availableCredit, recordPayment } from "./payments";

export interface OrderLineInput {
  productId: string;
  quantity: number;
  /** Override price (minor units); defaults to the tier price. */
  unitPrice?: number;
  discountBps?: number;
}

export interface OrderInput {
  type: OrderType;
  customerId: string;
  salesRepId?: string;
  vehicleId?: string;
  source: StockLocation;
  priceTier: PriceTier;
  paymentMethod: PaymentMethod;
  orderDiscountBps?: number;
  items: OrderLineInput[];
  notes?: string;
  orderDate?: string;
}

export interface ConfirmOptions {
  /** Immediate payment collected at confirmation (cash / card / transfer). */
  payment?: { amount: number; method: Exclude<PaymentMethod, "credit">; reference?: string };
  /** Delivery slot for pre-orders and wholesale orders. */
  scheduledFor?: string;
  /** Generate the invoice now. Defaults to true for van sales or when a payment is taken. */
  invoiceNow?: boolean;
}

/** Prices every line and the order totals from current product data and tax settings. */
export function priceOrder(db: DbState, input: Pick<OrderInput, "items" | "priceTier" | "orderDiscountBps">) {
  const tax = { enabled: db.settings.tax.enabled, pricesIncludeTax: db.settings.tax.pricesIncludeTax };
  const lines = input.items.map((line) => {
    const product = findOrThrow(db.products, line.productId, "Product");
    invariant(product.status === "active", `${product.name} is discontinued`);
    const unitPrice = line.unitPrice ?? unitPriceFor(product, input.priceTier);
    invariant(unitPrice >= 0, "Unit price cannot be negative");
    const discountBps = combineDiscountBps(line.discountBps ?? 0, input.orderDiscountBps ?? 0);
    const amounts = calcLine({ quantity: line.quantity, unitPrice, discountBps, taxRateBps: product.taxRateBps }, tax);
    return { product, unitPrice, discountBps, amounts, quantity: line.quantity };
  });
  return { lines, totals: sumLines(lines.map((l) => l.amounts)) };
}

function validateInput(db: DbState, input: OrderInput) {
  const customer = findOrThrow(db.customers, input.customerId, "Customer");
  invariant(customer.status === "active", `${customer.businessName} is ${customer.status.replace("_", " ")} and cannot place orders`, "customer_inactive");
  invariant(input.items.length > 0, "Add at least one product");
  const seen = new Set<string>();
  for (const item of input.items) {
    invariant(Number.isInteger(item.quantity) && item.quantity > 0, "Quantities must be positive whole numbers", "invalid_quantity");
    invariant(!seen.has(item.productId), "Each product can appear only once per order");
    seen.add(item.productId);
  }
  if (input.source.type === "vehicle") {
    const v = findOrThrow(db.vehicles, input.source.id, "Vehicle");
    invariant(v.active, `${v.name} is deactivated`);
  } else {
    findOrThrow(db.warehouses, input.source.id, "Warehouse");
  }
  if (input.type === "van_sale") invariant(input.source.type === "vehicle", "Van sales must be fulfilled from a sales van", "invalid_source");
  invariant(input.paymentMethod === "credit" || db.settings.paymentMethods[input.paymentMethod], "Selected payment method is disabled");
  invariant(input.paymentMethod !== "credit" || db.settings.paymentMethods.credit, "Credit sales are disabled in settings");
  invariant((input.orderDiscountBps ?? 0) >= 0 && (input.orderDiscountBps ?? 0) <= 5000, "Order discount must be between 0% and 50%");
  return customer;
}

function buildItems(db: DbState, ctx: Ctx, orderId: string, input: OrderInput): { items: SalesOrderItem[]; totals: ReturnType<typeof sumLines> } {
  const { lines, totals } = priceOrder(db, input);
  const items = lines.map<SalesOrderItem>((l) => ({
    id: ctx.newId(),
    orderId,
    productId: l.product.id,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountBps: l.discountBps,
    taxRateBps: l.product.taxRateBps,
    ...l.amounts,
  }));
  return { items, totals };
}

export function createOrder(db: DbState, ctx: Ctx, input: OrderInput, confirm?: ConfirmOptions | false): SalesOrder {
  validateInput(db, input);
  const id = ctx.newId();
  const { items, totals } = buildItems(db, ctx, id, input);
  const vehicleId = input.vehicleId ?? (input.source.type === "vehicle" ? input.source.id : undefined);
  const salesRepId = input.salesRepId ?? db.vehicles.find((v) => v.id === vehicleId)?.salesRepId;
  const order: SalesOrder = {
    id,
    orderNumber: nextNumber(db, "order"),
    type: input.type,
    customerId: input.customerId,
    salesRepId,
    vehicleId,
    source: { ...input.source },
    priceTier: input.priceTier,
    paymentMethod: input.paymentMethod,
    orderDate: input.orderDate ?? ctx.now.toISOString(),
    status: "draft",
    paymentStatus: "unpaid",
    deliveryStatus: input.type === "van_sale" ? "not_required" : "pending",
    currency: db.settings.currency,
    orderDiscountBps: input.orderDiscountBps ?? 0,
    ...totals,
    amountPaid: 0,
    notes: input.notes,
    items,
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  db.orders.push(order);
  audit(db, ctx, { txnId: id, action: "order.created", entityType: "sales_order", entityId: id, summary: `${order.orderNumber} drafted (${formatMoney(order.total)})` });
  if (confirm) confirmOrder(db, ctx, order.id, confirm);
  return order;
}

export function updateDraftOrder(db: DbState, ctx: Ctx, orderId: string, input: OrderInput) {
  const order = findOrThrow(db.orders, orderId, "Order");
  invariant(order.status === "draft", "Only draft orders can be edited", "invalid_state");
  validateInput(db, input);
  const { items, totals } = buildItems(db, ctx, order.id, input);
  Object.assign(order, {
    type: input.type,
    customerId: input.customerId,
    salesRepId: input.salesRepId ?? order.salesRepId,
    vehicleId: input.vehicleId ?? (input.source.type === "vehicle" ? input.source.id : undefined),
    source: { ...input.source },
    priceTier: input.priceTier,
    paymentMethod: input.paymentMethod,
    orderDiscountBps: input.orderDiscountBps ?? 0,
    deliveryStatus: input.type === "van_sale" ? "not_required" : "pending",
    notes: input.notes,
    items,
    ...totals,
    updatedAt: ctx.now.toISOString(),
  });
  return order;
}

/** Stock check for every line at the order's source; returns shortages (empty when OK). */
export function checkOrderStock(db: DbState, order: Pick<SalesOrder, "items" | "source">, today: Date) {
  return order.items
    .map((i) => ({ productId: i.productId, requested: i.quantity, available: availableQty(db, i.productId, order.source, today) }))
    .filter((s) => s.available < s.requested);
}

/**
 * Confirms a draft order in one atomic step:
 *  1. validates status (prevents double confirmation), credit limit and stock;
 *  2. van sales: deducts stock from the van (FEFO) and completes the order;
 *     pre-orders/wholesale: reserves stock at the source and creates a delivery;
 *  3. optionally generates the invoice and records the immediate payment.
 */
export function confirmOrder(db: DbState, ctx: Ctx, orderId: string, opts: ConfirmOptions = {}) {
  const order = findOrThrow(db.orders, orderId, "Order");
  if (order.status !== "draft") {
    throw new DomainError(`Order ${order.orderNumber} is already ${order.status}`, "duplicate_confirmation");
  }
  const customer = findOrThrow(db.customers, order.customerId, "Customer");
  invariant(customer.status === "active", `${customer.businessName} is not active`, "customer_inactive");

  if (order.paymentMethod === "credit") {
    const credit = availableCredit(db, customer.id);
    invariant(
      order.total <= credit,
      `Credit limit exceeded: order ${formatMoney(order.total)} vs available credit ${formatMoney(Math.max(credit, 0))}`,
      "credit_limit",
    );
  }
  const shortages = checkOrderStock(db, order, ctx.now);
  if (shortages.length) {
    const s = shortages[0];
    const p = db.products.find((x) => x.id === s.productId);
    throw new DomainError(
      `Insufficient stock at ${locationName(db, order.source)} for ${p?.name}: requested ${s.requested}, available ${s.available}`,
      "insufficient_stock",
    );
  }
  if (opts.payment) {
    invariant(opts.payment.amount > 0 && opts.payment.amount <= order.total, "Payment must be between 0 and the order total", "invalid_amount");
  }

  const txnId = ctx.newId();
  order.txnId = txnId;
  const batches = new Map(db.batches.map((b) => [b.id, b]));

  if (order.type === "van_sale") {
    for (const item of order.items) {
      const allocations = allocateFefo(db, item.productId, order.source, item.quantity, ctx.now);
      for (const a of allocations) {
        moveStock(db, ctx, {
          txnId,
          type: "sale",
          productId: item.productId,
          batchId: a.batchId,
          quantity: a.quantity,
          from: { ...order.source, condition: "saleable" },
          referenceType: "sales_order",
          referenceId: order.id,
        });
      }
      item.allocations = allocations;
      item.unitCost = Math.round(allocations.reduce((s, a) => s + a.quantity * (batches.get(a.batchId)?.unitCost ?? 0), 0) / item.quantity);
    }
    order.status = "completed";
    order.deliveryStatus = "not_required";
  } else {
    for (const item of order.items) {
      const allocations = reserveStock(db, ctx, item.productId, order.source, item.quantity, ctx.now);
      item.allocations = allocations;
      item.unitCost = Math.round(allocations.reduce((s, a) => s + a.quantity * (batches.get(a.batchId)?.unitCost ?? 0), 0) / item.quantity);
    }
    order.status = "confirmed";
    const vehicle = order.vehicleId ? db.vehicles.find((v) => v.id === order.vehicleId) : undefined;
    const delivery: Delivery = {
      id: ctx.newId(),
      deliveryNumber: nextNumber(db, "delivery"),
      orderId: order.id,
      customerId: order.customerId,
      vehicleId: vehicle?.id,
      driverId: vehicle?.driverId,
      scheduledFor: opts.scheduledFor ?? ctx.now.toISOString(),
      status: vehicle ? "assigned" : "pending",
      items: order.items.map((i) => ({ productId: i.productId, orderedQty: i.quantity, deliveredQty: 0 })),
      history: [
        { status: "pending", at: ctx.now.toISOString(), by: ctx.actor, note: "Created from order confirmation" },
        ...(vehicle ? [{ status: "assigned" as const, at: ctx.now.toISOString(), by: ctx.actor, note: `Assigned to ${vehicle.name}` }] : []),
      ],
      createdAt: ctx.now.toISOString(),
      updatedAt: ctx.now.toISOString(),
    };
    db.deliveries.push(delivery);
    order.deliveryId = delivery.id;
    order.deliveryStatus = delivery.status;
  }
  order.confirmedAt = ctx.now.toISOString();
  order.updatedAt = ctx.now.toISOString();

  const invoiceNow = opts.invoiceNow ?? (order.type === "van_sale" || !!opts.payment);
  if (invoiceNow) {
    const invoice = createInvoiceForOrder(db, ctx, order);
    if (opts.payment) {
      recordPayment(db, ctx, {
        customerId: order.customerId,
        invoiceId: invoice.id,
        amount: opts.payment.amount,
        method: opts.payment.method,
        reference: opts.payment.reference,
        collectedBy: order.salesRepId,
        vehicleId: order.vehicleId,
      });
    }
  }
  audit(db, ctx, { txnId, action: "order.confirmed", entityType: "sales_order", entityId: order.id, summary: `${order.orderNumber} confirmed (${formatMoney(order.total)})` });
  return order;
}

/** Whether an order can still be cancelled, and why not. */
export function cancellability(db: DbState, order: SalesOrder): { ok: boolean; reason?: string } {
  if (order.status === "cancelled") return { ok: false, reason: "Order is already cancelled" };
  if (order.status === "draft") return { ok: true };
  if (order.type === "van_sale" || order.status === "completed") return { ok: false, reason: "Completed sales must be reversed through a product return" };
  const delivery = db.deliveries.find((d) => d.id === order.deliveryId);
  if (delivery && ["out_for_delivery", "delivered", "partially_delivered"].includes(delivery.status)) {
    return { ok: false, reason: `Delivery is already ${delivery.status.replace(/_/g, " ")}` };
  }
  const paid = db.payments.some((p) => p.invoiceId && p.invoiceId === order.invoiceId && p.status === "completed");
  if (paid) return { ok: false, reason: "Payments exist — void them before cancelling" };
  return { ok: true };
}

export function cancelOrder(db: DbState, ctx: Ctx, orderId: string, reason: string) {
  const order = findOrThrow(db.orders, orderId, "Order");
  const check = cancellability(db, order);
  invariant(check.ok, check.reason ?? "Order cannot be cancelled", "invalid_state");
  invariant(reason.trim().length > 2, "Please give a cancellation reason");
  const txnId = ctx.newId();
  if (order.status === "confirmed") {
    for (const item of order.items) if (item.allocations) releaseReservation(db, ctx, order.source, item.allocations);
    const delivery = db.deliveries.find((d) => d.id === order.deliveryId);
    if (delivery) {
      delivery.status = "returned";
      delivery.history.push({ status: "returned", at: ctx.now.toISOString(), by: ctx.actor, note: `Order cancelled: ${reason}` });
      delivery.updatedAt = ctx.now.toISOString();
    }
    const invoice = db.invoices.find((i) => i.id === order.invoiceId);
    if (invoice) {
      invoice.status = "cancelled";
      invoice.cancelledAt = ctx.now.toISOString();
      invoice.updatedAt = ctx.now.toISOString();
    }
  }
  order.status = "cancelled";
  order.deliveryStatus = order.type === "van_sale" ? "not_required" : "returned";
  order.cancelledAt = ctx.now.toISOString();
  order.cancelReason = reason;
  order.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId, action: "order.cancelled", entityType: "sales_order", entityId: order.id, summary: `${order.orderNumber} cancelled: ${reason}` });
  return order;
}

export function generateInvoice(db: DbState, ctx: Ctx, orderId: string) {
  const order = findOrThrow(db.orders, orderId, "Order");
  invariant(order.status !== "draft", "Confirm the order before invoicing", "invalid_state");
  invariant(order.status !== "cancelled", "Cancelled orders cannot be invoiced", "invalid_state");
  const delivery = db.deliveries.find((d) => d.id === order.deliveryId);
  if (delivery && delivery.status === "partially_delivered") {
    return createInvoiceForOrder(db, ctx, order, Object.fromEntries(delivery.items.map((i) => [i.productId, i.deliveredQty])));
  }
  return createInvoiceForOrder(db, ctx, order);
}

/** Credits the invoice for undelivered quantities (partial delivery after invoicing). */
export function creditUndelivered(db: DbState, ctx: Ctx, orderId: string, undelivered: Record<string, number>) {
  const order = findOrThrow(db.orders, orderId, "Order");
  const invoice = db.invoices.find((i) => i.id === order.invoiceId);
  if (!invoice) return 0;
  let credit = 0;
  for (const item of order.items) {
    const qty = undelivered[item.productId] ?? 0;
    if (qty > 0) credit += Math.round((item.lineTotal / item.quantity) * qty);
  }
  return applyCredit(db, ctx, invoice, credit);
}
