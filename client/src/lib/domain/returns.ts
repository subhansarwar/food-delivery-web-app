import type { DbState, ProductReturn, ReturnReason, StockCondition, StockLocation } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { audit, type Ctx, findOrThrow, invariant, nextNumber } from "./context";
import { moveStock } from "./inventory";
import { applyCredit } from "./invoices";

export interface SubmitReturnInput {
  customerId: string;
  invoiceId?: string;
  productId: string;
  batchId?: string;
  quantity: number;
  reason: ReturnReason;
  vehicleId?: string;
  imageDataUrls?: string[];
  notes?: string;
}

/** Default stock condition for a return reason: damaged/expired goods never re-enter saleable stock. */
export function defaultRestockCondition(reason: ReturnReason): StockCondition {
  switch (reason) {
    case "damaged":
    case "quality_issue":
      return "damaged";
    case "expired":
      return "expired";
    default:
      return "saleable";
  }
}

/** Quantity of a product on an invoice still eligible for return. */
export function returnableQty(db: DbState, invoiceId: string, productId: string) {
  const invoice = db.invoices.find((i) => i.id === invoiceId);
  const line = invoice?.lines.find((l) => l.productId === productId);
  if (!line) return 0;
  const already = db.returns
    .filter((r) => r.invoiceId === invoiceId && r.productId === productId && r.status !== "rejected")
    .reduce((s, r) => s + r.quantity, 0);
  return line.quantity - already;
}

export function submitReturn(db: DbState, ctx: Ctx, input: SubmitReturnInput): ProductReturn {
  const customer = findOrThrow(db.customers, input.customerId, "Customer");
  const product = findOrThrow(db.products, input.productId, "Product");
  invariant(Number.isInteger(input.quantity) && input.quantity > 0, "Quantity must be a positive whole number", "invalid_quantity");

  let creditAmount = 0;
  if (input.invoiceId) {
    const invoice = findOrThrow(db.invoices, input.invoiceId, "Invoice");
    invariant(invoice.customerId === customer.id, "Invoice belongs to another customer");
    invariant(invoice.status !== "cancelled", "Cannot return against a cancelled invoice", "invalid_state");
    const line = invoice.lines.find((l) => l.productId === product.id);
    invariant(line, `${product.name} is not on invoice ${invoice.invoiceNumber}`);
    const eligible = returnableQty(db, invoice.id, product.id);
    invariant(input.quantity <= eligible, `Only ${eligible} unit(s) of ${product.name} remain returnable on ${invoice.invoiceNumber}`, "invalid_quantity");
    creditAmount = Math.round((line.total / line.quantity) * input.quantity);
  }

  const ret: ProductReturn = {
    id: ctx.newId(),
    returnNumber: nextNumber(db, "return"),
    invoiceId: input.invoiceId,
    customerId: customer.id,
    productId: product.id,
    batchId: input.batchId,
    quantity: input.quantity,
    reason: input.reason,
    vehicleId: input.vehicleId,
    submittedBy: ctx.actor,
    imageDataUrls: input.imageDataUrls ?? [],
    status: "pending",
    creditAmount,
    creditApplied: 0,
    refundAmount: 0,
    notes: input.notes,
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  db.returns.push(ret);
  audit(db, ctx, { txnId: ret.id, action: "return.submitted", entityType: "product_return", entityId: ret.id, summary: `${ret.returnNumber}: ${input.quantity} × ${product.name}` });
  return ret;
}

/**
 * Supervisor approval. Books the goods into stock at the receiving location
 * (the van if one is assigned, otherwise the home warehouse) in the condition
 * appropriate to the reason, then credits the invoice. Any credit beyond the
 * invoice balance is refunded to the customer in cash by the van rep.
 */
export function approveReturn(
  db: DbState,
  ctx: Ctx,
  returnId: string,
  opts: { restockCondition?: StockCondition; note?: string } = {},
) {
  const ret = findOrThrow(db.returns, returnId, "Return");
  invariant(ret.status === "pending", `Return is already ${ret.status}`, "invalid_state");
  const condition = opts.restockCondition ?? defaultRestockCondition(ret.reason);
  if (ret.reason === "damaged" || ret.reason === "expired" || ret.reason === "quality_issue") {
    invariant(condition !== "saleable", "Damaged, expired or quality-issue goods cannot be restocked as saleable", "invalid_condition");
  }

  let location: StockLocation;
  if (ret.vehicleId) location = { type: "vehicle", id: ret.vehicleId };
  else {
    const rep = db.customers.find((c) => c.id === ret.customerId)?.salesRepId;
    const vehicle = db.vehicles.find((v) => v.salesRepId === rep);
    location = { type: "warehouse", id: vehicle?.homeWarehouseId ?? db.warehouses[0].id };
  }

  // Batch: explicit, else the batch the original sale drew from, else the newest batch.
  let batchId = ret.batchId;
  if (!batchId && ret.invoiceId) {
    const order = db.orders.find((o) => o.invoiceId === ret.invoiceId);
    batchId = order?.items.find((i) => i.productId === ret.productId)?.allocations?.[0]?.batchId;
  }
  if (!batchId) {
    batchId = [...db.batches].filter((b) => b.productId === ret.productId).sort((a, b) => b.expiresOn.localeCompare(a.expiresOn))[0]?.id;
  }
  invariant(batchId, "No batch found for this product");

  const txnId = ctx.newId();
  moveStock(db, ctx, {
    txnId,
    type: "customer_return",
    productId: ret.productId,
    batchId,
    quantity: ret.quantity,
    to: { ...location, condition },
    referenceType: "product_return",
    referenceId: ret.id,
    note: `${ret.returnNumber} (${ret.reason.replace(/_/g, " ")})`,
  });

  let applied = 0;
  if (ret.invoiceId && ret.creditAmount > 0) {
    const invoice = findOrThrow(db.invoices, ret.invoiceId, "Invoice");
    applied = applyCredit(db, ctx, invoice, ret.creditAmount);
  }
  ret.batchId = batchId;
  ret.creditApplied = applied;
  ret.refundAmount = ret.creditAmount - applied;
  ret.restockCondition = condition;
  ret.status = "approved";
  ret.reviewedBy = ctx.actor;
  ret.reviewedAt = ctx.now.toISOString();
  ret.reviewNote = opts.note;
  ret.txnId = txnId;
  ret.updatedAt = ctx.now.toISOString();
  audit(db, ctx, {
    txnId,
    action: "return.approved",
    entityType: "product_return",
    entityId: ret.id,
    summary: `${ret.returnNumber} approved → ${condition}; credit ${formatMoney(applied)}, refund ${formatMoney(ret.refundAmount)}`,
  });
  return ret;
}

export function rejectReturn(db: DbState, ctx: Ctx, returnId: string, note: string) {
  const ret = findOrThrow(db.returns, returnId, "Return");
  invariant(ret.status === "pending", `Return is already ${ret.status}`, "invalid_state");
  invariant(note.trim().length > 2, "Please give a rejection reason");
  ret.status = "rejected";
  ret.reviewedBy = ctx.actor;
  ret.reviewedAt = ctx.now.toISOString();
  ret.reviewNote = note;
  ret.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: "return.rejected", entityType: "product_return", entityId: ret.id, summary: `${ret.returnNumber} rejected: ${note}` });
  return ret;
}
