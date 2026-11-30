import type { DbState, Payment } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { audit, type Ctx, findOrThrow, invariant, nextNumber } from "./context";
import { invoiceBalance, openInvoices, storedStatusFor, syncOrderPaymentStatus } from "./invoices";

export interface RecordPaymentInput {
  customerId: string;
  invoiceId?: string;
  amount: number;
  method: Payment["method"];
  reference?: string;
  collectedBy?: string;
  vehicleId?: string;
  receivedAt?: string;
  notes?: string;
}

/** Opening balance still unpaid (legacy balances migrated from Excel). */
export function openingBalanceOutstanding(db: DbState, customerId: string) {
  const customer = db.customers.find((c) => c.id === customerId);
  if (!customer) return 0;
  const settled = db.payments
    .filter((p) => p.customerId === customerId && !p.invoiceId && p.status === "completed")
    .reduce((s, p) => s + p.amount, 0);
  return Math.max(0, customer.openingBalance - settled);
}

/** Total receivable for a customer: open invoice balances + unpaid opening balance. */
export function customerOutstanding(db: DbState, customerId: string) {
  const invoices = openInvoices(db).filter((i) => i.customerId === customerId);
  return invoices.reduce((s, i) => s + invoiceBalance(i), 0) + openingBalanceOutstanding(db, customerId);
}

export function availableCredit(db: DbState, customerId: string) {
  const c = db.customers.find((x) => x.id === customerId);
  if (!c) return 0;
  return c.creditLimit - customerOutstanding(db, customerId);
}

/**
 * Records a customer payment. Rules:
 *  - amount must be a positive whole number of minor units;
 *  - an invoice payment cannot exceed the invoice balance (no silent overpayment);
 *  - a payment without an invoice settles the customer's opening balance and
 *    cannot exceed it;
 *  - cancelled invoices cannot receive payments.
 * Invoice, order payment status and the payment row are updated together.
 */
export function recordPayment(db: DbState, ctx: Ctx, input: RecordPaymentInput): Payment {
  invariant(Number.isInteger(input.amount) && input.amount > 0, "Payment amount must be greater than zero", "invalid_amount");
  const customer = findOrThrow(db.customers, input.customerId, "Customer");
  invariant(db.settings.paymentMethods[input.method], `Payment method ${input.method} is disabled in settings`);
  if (input.method === "bank_transfer" || input.method === "cheque") {
    invariant(!!input.reference?.trim(), "A reference number is required for bank transfers and cheques");
  }

  const txnId = ctx.newId();
  if (input.invoiceId) {
    const invoice = findOrThrow(db.invoices, input.invoiceId, "Invoice");
    invariant(invoice.customerId === customer.id, "Invoice belongs to a different customer");
    invariant(invoice.status !== "cancelled", `Invoice ${invoice.invoiceNumber} is cancelled`, "invalid_state");
    const balance = invoiceBalance(invoice);
    invariant(balance > 0, `Invoice ${invoice.invoiceNumber} is already fully paid`, "invalid_state");
    invariant(input.amount <= balance, `Amount exceeds invoice balance of ${formatMoney(balance, { currency: invoice.currency })}`, "overpayment");
    invoice.amountPaid += input.amount;
    invoice.status = storedStatusFor(invoice);
    invoice.updatedAt = ctx.now.toISOString();
    syncOrderPaymentStatus(db, invoice);
  } else {
    const outstanding = openingBalanceOutstanding(db, customer.id);
    invariant(outstanding > 0, "Select an invoice — this customer has no unpaid opening balance", "invalid_state");
    invariant(input.amount <= outstanding, `Amount exceeds the opening balance of ${formatMoney(outstanding)}`, "overpayment");
  }

  const payment: Payment = {
    id: ctx.newId(),
    receiptNumber: nextNumber(db, "receipt"),
    txnId,
    customerId: customer.id,
    invoiceId: input.invoiceId,
    amount: input.amount,
    currency: db.settings.currency,
    method: input.method,
    reference: input.reference?.trim() || undefined,
    collectedBy: input.collectedBy,
    vehicleId: input.vehicleId,
    receivedAt: input.receivedAt ?? ctx.now.toISOString(),
    status: "completed",
    notes: input.notes,
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  db.payments.push(payment);
  audit(db, ctx, { txnId, action: "payment.recorded", entityType: "payment", entityId: payment.id, summary: `${payment.receiptNumber}: ${formatMoney(payment.amount)} from ${customer.businessName}` });
  return payment;
}

/** Voids a payment and restores the invoice balance. */
export function voidPayment(db: DbState, ctx: Ctx, paymentId: string, reason: string) {
  const payment = findOrThrow(db.payments, paymentId, "Payment");
  invariant(payment.status === "completed", "Payment is already voided", "invalid_state");
  invariant(reason.trim().length > 2, "A reason is required to void a payment");
  if (payment.invoiceId) {
    const invoice = findOrThrow(db.invoices, payment.invoiceId, "Invoice");
    invoice.amountPaid = Math.max(0, invoice.amountPaid - payment.amount);
    invoice.status = storedStatusFor({ ...invoice, status: invoice.status === "paid" ? "unpaid" : invoice.status });
    invoice.updatedAt = ctx.now.toISOString();
    syncOrderPaymentStatus(db, invoice);
  }
  payment.status = "voided";
  payment.notes = `${payment.notes ? payment.notes + " · " : ""}Voided: ${reason}`;
  payment.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: "payment.voided", entityType: "payment", entityId: payment.id, summary: `${payment.receiptNumber} voided: ${reason}` });
}
