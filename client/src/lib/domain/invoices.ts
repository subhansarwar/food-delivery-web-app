import { addDays } from "date-fns";
import type { DbState, Invoice, InvoiceLine, InvoiceStatus, SalesOrder } from "@/types/domain";
import { toISODate } from "@/lib/dates";
import { audit, type Ctx, invariant, nextNumber } from "./context";

export function invoiceBalance(inv: Pick<Invoice, "total" | "amountPaid" | "amountCredited">) {
  return Math.max(0, inv.total - inv.amountPaid - (inv.amountCredited ?? 0));
}

/** Status shown to users: unpaid/partially-paid invoices past their due date become `overdue`. */
export function effectiveInvoiceStatus(inv: Invoice, today: Date): InvoiceStatus {
  if (inv.status === "cancelled" || inv.status === "draft" || inv.status === "paid") return inv.status;
  if (invoiceBalance(inv) > 0 && inv.dueDate < toISODate(today)) return "overdue";
  return inv.status;
}

export function storedStatusFor(inv: Pick<Invoice, "total" | "amountPaid" | "amountCredited" | "status">): Invoice["status"] {
  if (inv.status === "cancelled" || inv.status === "draft") return inv.status;
  const balance = invoiceBalance(inv);
  if (balance <= 0) return "paid";
  return inv.amountPaid > 0 ? "partially_paid" : "unpaid";
}

export type AgingBucket = "current" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";

export const AGING_LABELS: Record<AgingBucket, string> = {
  current: "Current",
  d1_30: "1–30 days",
  d31_60: "31–60 days",
  d61_90: "61–90 days",
  d90_plus: "Over 90 days",
};

export function daysOverdue(inv: Pick<Invoice, "dueDate">, today: Date) {
  const due = new Date(`${inv.dueDate}T00:00:00`).getTime();
  const t = new Date(`${toISODate(today)}T00:00:00`).getTime();
  return Math.max(0, Math.round((t - due) / 86_400_000));
}

export function agingBucket(inv: Pick<Invoice, "dueDate">, today: Date): AgingBucket {
  const d = daysOverdue(inv, today);
  if (d <= 0) return "current";
  if (d <= 30) return "d1_30";
  if (d <= 60) return "d31_60";
  if (d <= 90) return "d61_90";
  return "d90_plus";
}

/** Open (receivable) invoices: issued, not cancelled, with a balance. */
export function openInvoices(db: DbState) {
  return db.invoices.filter((i) => i.status !== "cancelled" && i.status !== "draft" && invoiceBalance(i) > 0);
}

/**
 * Receivables aging. Open invoices are aged from their due date; migrated
 * opening balances are aged from their `openingBalanceAsOf` date.
 */
export function agingReport(db: DbState, today: Date, customerId?: string) {
  const buckets: Record<AgingBucket, number> = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  for (const inv of openInvoices(db)) {
    if (customerId && inv.customerId !== customerId) continue;
    buckets[agingBucket(inv, today)] += invoiceBalance(inv);
  }
  for (const c of db.customers) {
    if (c.openingBalance <= 0 || (customerId && c.id !== customerId)) continue;
    const settled = db.payments.filter((p) => p.customerId === c.id && !p.invoiceId && p.status === "completed").reduce((s, p) => s + p.amount, 0);
    const left = c.openingBalance - settled;
    if (left > 0) buckets[agingBucket({ dueDate: c.openingBalanceAsOf ?? toISODate(today) }, today)] += left;
  }
  return buckets;
}

/**
 * Creates the invoice for a confirmed order. `quantities` lets a partial
 * delivery invoice only what was delivered.
 */
export function createInvoiceForOrder(
  db: DbState,
  ctx: Ctx,
  order: SalesOrder,
  quantities?: Record<string, number>,
): Invoice {
  invariant(order.status === "confirmed" || order.status === "completed", "Only confirmed orders can be invoiced", "invalid_state");
  invariant(!order.invoiceId, `Order ${order.orderNumber} is already invoiced`, "duplicate");
  const customer = db.customers.find((c) => c.id === order.customerId);
  const products = new Map(db.products.map((p) => [p.id, p]));

  const lines: InvoiceLine[] = [];
  for (const item of order.items) {
    const qty = quantities ? quantities[item.productId] ?? 0 : item.quantity;
    if (qty <= 0) continue;
    const ratio = qty / item.quantity;
    lines.push({
      productId: item.productId,
      description: products.get(item.productId)?.name ?? "Product",
      quantity: qty,
      unitPrice: item.unitPrice,
      discount: Math.round(item.lineDiscount * ratio),
      taxRateBps: item.taxRateBps,
      tax: Math.round(item.lineTax * ratio),
      total: Math.round(item.lineTotal * ratio),
    });
  }
  invariant(lines.length > 0, "Nothing to invoice");
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
  const discountTotal = lines.reduce((s, l) => s + l.discount, 0);
  const taxTotal = lines.reduce((s, l) => s + l.tax, 0);
  const total = lines.reduce((s, l) => s + l.total, 0);

  const issue = ctx.now;
  const terms = order.paymentMethod === "credit" ? customer?.paymentTermsDays ?? db.settings.defaultPaymentTermsDays : 0;
  const invoice: Invoice = {
    id: ctx.newId(),
    invoiceNumber: nextNumber(db, "invoice"),
    orderId: order.id,
    customerId: order.customerId,
    salesRepId: order.salesRepId,
    vehicleId: order.vehicleId,
    issueDate: toISODate(issue),
    dueDate: toISODate(addDays(issue, terms)),
    status: "unpaid",
    currency: order.currency,
    subtotal,
    discountTotal,
    taxTotal,
    total,
    amountPaid: 0,
    amountCredited: 0,
    paymentMethod: order.paymentMethod,
    lines,
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  // Carry over any payment already recorded against the order (e.g. advance).
  if (order.amountPaid > 0) {
    invoice.amountPaid = Math.min(order.amountPaid, total);
    invoice.status = storedStatusFor(invoice);
  }
  db.invoices.push(invoice);
  order.invoiceId = invoice.id;
  order.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: order.txnId ?? invoice.id, action: "invoice.created", entityType: "invoice", entityId: invoice.id, summary: `${invoice.invoiceNumber} for ${order.orderNumber}` });
  return invoice;
}

/** Applies a credit note to an invoice (bounded by its balance). Returns the amount applied. */
export function applyCredit(db: DbState, ctx: Ctx, invoice: Invoice, amount: number) {
  const applied = Math.min(Math.max(0, amount), invoiceBalance(invoice));
  if (applied <= 0) return 0;
  invoice.amountCredited += applied;
  invoice.status = storedStatusFor(invoice);
  invoice.updatedAt = ctx.now.toISOString();
  syncOrderPaymentStatus(db, invoice);
  return applied;
}

export function syncOrderPaymentStatus(db: DbState, invoice: Invoice) {
  const order = db.orders.find((o) => o.id === invoice.orderId);
  if (!order) return;
  order.amountPaid = invoice.amountPaid;
  order.paymentStatus = invoice.status === "paid" ? "paid" : invoice.amountPaid > 0 ? "partially_paid" : "unpaid";
}
