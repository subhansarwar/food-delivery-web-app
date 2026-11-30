import type { DbState, Delivery, DeliveryProof, DeliveryStatus } from "@/types/domain";
import { audit, type Ctx, findOrThrow, invariant } from "./context";
import { moveStock, releaseReservation } from "./inventory";
import { createInvoiceForOrder } from "./invoices";
import { creditUndelivered } from "./orders";

type DStatus = Delivery["status"];

/** Allowed manual status transitions. Completion and failure have dedicated commands. */
export const DELIVERY_TRANSITIONS: Record<DStatus, DStatus[]> = {
  pending: ["assigned"],
  assigned: ["loaded", "pending"],
  loaded: ["out_for_delivery", "assigned"],
  out_for_delivery: [],
  delivered: [],
  partially_delivered: [],
  failed: ["assigned", "returned"],
  returned: [],
};

export const DELIVERY_PIPELINE: DStatus[] = ["pending", "assigned", "loaded", "out_for_delivery", "delivered", "partially_delivered", "failed", "returned"];

function setStatus(db: DbState, ctx: Ctx, d: Delivery, status: DStatus, note?: string) {
  d.status = status;
  d.updatedAt = ctx.now.toISOString();
  d.history.push({ status, at: ctx.now.toISOString(), by: ctx.actor, note });
  const order = db.orders.find((o) => o.id === d.orderId);
  if (order) {
    order.deliveryStatus = status as DeliveryStatus;
    order.updatedAt = ctx.now.toISOString();
  }
}

export function assignDelivery(
  db: DbState,
  ctx: Ctx,
  deliveryId: string,
  input: { vehicleId: string; driverId?: string; scheduledFor?: string },
) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(["pending", "assigned", "loaded", "failed"].includes(d.status), `A ${d.status.replace(/_/g, " ")} delivery cannot be reassigned`, "invalid_state");
  const v = findOrThrow(db.vehicles, input.vehicleId, "Vehicle");
  invariant(v.active, `${v.name} is deactivated`);
  const reassign = !!d.vehicleId && d.vehicleId !== v.id;
  d.vehicleId = v.id;
  d.driverId = input.driverId ?? v.driverId;
  if (input.scheduledFor) d.scheduledFor = input.scheduledFor;
  setStatus(db, ctx, d, "assigned", `${reassign ? "Reassigned" : "Assigned"} to ${v.name}`);
  audit(db, ctx, { txnId: ctx.newId(), action: "delivery.assigned", entityType: "delivery", entityId: d.id, summary: `${d.deliveryNumber} → ${v.name}` });
  return d;
}

export function updateDeliveryStatus(db: DbState, ctx: Ctx, deliveryId: string, status: DStatus, note?: string) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(DELIVERY_TRANSITIONS[d.status].includes(status), `Cannot move a delivery from ${d.status.replace(/_/g, " ")} to ${status.replace(/_/g, " ")}`, "invalid_transition");
  if (status === "loaded" || status === "out_for_delivery") invariant(!!d.vehicleId, "Assign a vehicle first");
  if (status === "returned") return returnDelivery(db, ctx, deliveryId, note ?? "Returned to warehouse");
  setStatus(db, ctx, d, status, note);
  return d;
}

export function dispatchDelivery(db: DbState, ctx: Ctx, deliveryId: string) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(d.status === "loaded" || d.status === "assigned", "Only assigned or loaded deliveries can be dispatched", "invalid_transition");
  invariant(!!d.vehicleId, "Assign a vehicle first");
  setStatus(db, ctx, d, "out_for_delivery", "Dispatched");
  return d;
}

export interface CompleteDeliveryInput {
  /** Delivered quantity per product; omitted products are delivered in full. */
  delivered?: Record<string, number>;
  proof: Omit<DeliveryProof, "id" | "deliveryId" | "capturedAt">;
  notes?: string;
}

/**
 * Completes a delivery (full or partial) in one transaction: consumes the
 * reserved stock for delivered quantities, releases the rest, completes the
 * order, invoices delivered quantities (or credits undelivered ones if the
 * order was already invoiced) and stores proof of delivery.
 */
export function completeDelivery(db: DbState, ctx: Ctx, deliveryId: string, input: CompleteDeliveryInput) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(["assigned", "loaded", "out_for_delivery"].includes(d.status), `A ${d.status.replace(/_/g, " ")} delivery cannot be completed`, "invalid_state");
  invariant(input.proof.receivedBy.trim().length > 1, "Recipient name is required as proof of delivery");
  const order = findOrThrow(db.orders, d.orderId, "Order");
  invariant(order.status === "confirmed", `Order ${order.orderNumber} is ${order.status}`, "invalid_state");

  const txnId = ctx.newId();
  let partial = false;
  const undelivered: Record<string, number> = {};
  for (const item of order.items) {
    const delivered = input.delivered?.[item.productId] ?? item.quantity;
    invariant(Number.isInteger(delivered) && delivered >= 0 && delivered <= item.quantity, "Delivered quantity must be between 0 and the ordered quantity", "invalid_quantity");
    if (delivered < item.quantity) {
      partial = true;
      undelivered[item.productId] = item.quantity - delivered;
    }
    // Consume reservations FEFO-wise for the delivered quantity; release the remainder.
    let remaining = delivered;
    for (const a of item.allocations ?? []) {
      const take = Math.min(remaining, a.quantity);
      if (take > 0) {
        moveStock(db, ctx, {
          txnId,
          type: "sale",
          productId: item.productId,
          batchId: a.batchId,
          quantity: take,
          from: { ...order.source, condition: "saleable" },
          referenceType: "sales_order",
          referenceId: order.id,
          consumeReserved: true,
        });
        remaining -= take;
      }
      if (a.quantity - take > 0) releaseReservation(db, ctx, order.source, [{ batchId: a.batchId, quantity: a.quantity - take }]);
    }
    const di = d.items.find((x) => x.productId === item.productId);
    if (di) di.deliveredQty = delivered;
  }
  invariant(d.items.some((i) => i.deliveredQty > 0), "Nothing was delivered — record a failed delivery instead");

  const proof: DeliveryProof = { ...input.proof, id: ctx.newId(), deliveryId: d.id, capturedAt: ctx.now.toISOString() };
  db.deliveryProofs.push(proof);
  d.completedAt = ctx.now.toISOString();
  if (input.notes) d.notes = input.notes;
  setStatus(db, ctx, d, partial ? "partially_delivered" : "delivered", partial ? "Partial delivery" : "Delivered");
  order.status = "completed";

  if (!order.invoiceId) {
    const delivered = Object.fromEntries(d.items.map((i) => [i.productId, i.deliveredQty]));
    createInvoiceForOrder(db, ctx, order, delivered);
  } else if (partial) {
    creditUndelivered(db, ctx, order.id, undelivered);
  }
  audit(db, ctx, { txnId, action: partial ? "delivery.partial" : "delivery.completed", entityType: "delivery", entityId: d.id, summary: `${d.deliveryNumber} ${partial ? "partially delivered" : "delivered"} to ${proof.receivedBy}` });
  return d;
}

export function failDelivery(db: DbState, ctx: Ctx, deliveryId: string, reason: string) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(["assigned", "loaded", "out_for_delivery"].includes(d.status), "Only active deliveries can fail", "invalid_state");
  invariant(reason.trim().length > 2, "A failure reason is required");
  d.failureReason = reason;
  setStatus(db, ctx, d, "failed", reason);
  audit(db, ctx, { txnId: ctx.newId(), action: "delivery.failed", entityType: "delivery", entityId: d.id, summary: `${d.deliveryNumber} failed: ${reason}` });
  return d;
}

/** Failed delivery returned to warehouse: releases reservations and cancels the order. */
export function returnDelivery(db: DbState, ctx: Ctx, deliveryId: string, note: string) {
  const d = findOrThrow(db.deliveries, deliveryId, "Delivery");
  invariant(d.status === "failed", "Only failed deliveries can be returned", "invalid_state");
  const order = findOrThrow(db.orders, d.orderId, "Order");
  for (const item of order.items) if (item.allocations) releaseReservation(db, ctx, order.source, item.allocations);
  const invoice = db.invoices.find((i) => i.id === order.invoiceId);
  if (invoice && invoice.amountPaid === 0) {
    invoice.status = "cancelled";
    invoice.cancelledAt = ctx.now.toISOString();
  }
  setStatus(db, ctx, d, "returned", note);
  order.status = "cancelled";
  order.cancelReason = `Delivery returned: ${note}`;
  order.cancelledAt = ctx.now.toISOString();
  return d;
}
