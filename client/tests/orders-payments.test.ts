import { describe, expect, it } from "vitest";
import { addDays } from "date-fns";
import { transferStock } from "@/lib/domain/inventory";
import { cancelOrder, confirmOrder, createOrder } from "@/lib/domain/orders";
import { effectiveInvoiceStatus, invoiceBalance } from "@/lib/domain/invoices";
import { customerOutstanding, recordPayment, voidPayment } from "@/lib/domain/payments";
import { completeDelivery } from "@/lib/domain/deliveries";
import { fixture, makeCtx, NOW, qty, VAN, WH } from "./fixtures";

function loaded() {
  const f = fixture();
  transferStock(f.db, f.ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 40 }, { productId: "pB", quantity: 30 }] });
  return f;
}

describe("sales orders", () => {
  it("van sale: deducts van stock, invoices and records cash payment atomically", () => {
    const { db, ctx } = loaded();
    const o = createOrder(db, ctx, { type: "van_sale", customerId: "cust", source: VAN, priceTier: "retail", paymentMethod: "cash", items: [{ productId: "pA", quantity: 5 }] }, { payment: { amount: 5250, method: "cash" } });
    expect(o.status).toBe("completed");
    expect(o.total).toBe(5250); // 5 × 10.00 + 5% VAT
    expect(qty(db, "pA", VAN)).toBe(35);
    const inv = db.invoices.find((i) => i.id === o.invoiceId)!;
    expect(inv.status).toBe("paid");
    expect(o.paymentStatus).toBe("paid");
    expect(o.items[0].unitCost).toBe(600); // FEFO batch cost
  });

  it("prevents duplicate confirmation", () => {
    const { db, ctx } = loaded();
    const o = createOrder(db, ctx, { type: "van_sale", customerId: "cust", source: VAN, priceTier: "retail", paymentMethod: "credit", items: [{ productId: "pA", quantity: 1 }] });
    confirmOrder(db, ctx, o.id);
    expect(() => confirmOrder(db, ctx, o.id)).toThrow(/already/);
    expect(qty(db, "pA", VAN)).toBe(39);
    expect(db.invoices.filter((i) => i.orderId === o.id)).toHaveLength(1);
  });

  it("rejects confirmation beyond available stock or credit limit", () => {
    const { db, ctx } = loaded();
    const big = createOrder(db, ctx, { type: "van_sale", customerId: "cust", source: VAN, priceTier: "retail", paymentMethod: "cash", items: [{ productId: "pA", quantity: 41 }] });
    expect(() => confirmOrder(db, ctx, big.id)).toThrow(/Insufficient/);
    const credit = createOrder(db, ctx, { type: "van_sale", customerId: "tight", source: VAN, priceTier: "retail", paymentMethod: "credit", items: [{ productId: "pA", quantity: 2 }] });
    expect(() => confirmOrder(db, ctx, credit.id)).toThrow(/Credit limit/);
    expect(qty(db, "pA", VAN)).toBe(40);
  });

  it("pre-order reserves stock; cancellation releases it", () => {
    const { db, ctx } = fixture();
    const o = createOrder(db, ctx, { type: "pre_order", customerId: "cust", source: WH, vehicleId: "van", priceTier: "retail", paymentMethod: "credit", items: [{ productId: "pB", quantity: 10 }] }, {});
    expect(o.status).toBe("confirmed");
    expect(db.deliveries).toHaveLength(1);
    expect(db.balances.find((b) => b.productId === "pB")!.reserved).toBe(10);
    cancelOrder(db, ctx, o.id, "Customer changed mind");
    expect(db.balances.find((b) => b.productId === "pB")!.reserved).toBe(0);
    expect(qty(db, "pB", WH)).toBe(80);
  });

  it("partial delivery consumes delivered stock, releases the rest and invoices delivered quantities", () => {
    const { db, ctx } = fixture();
    const o = createOrder(db, ctx, { type: "pre_order", customerId: "cust", source: WH, vehicleId: "van", priceTier: "retail", paymentMethod: "credit", items: [{ productId: "pB", quantity: 10 }] }, {});
    completeDelivery(db, ctx, o.deliveryId!, { delivered: { pB: 6 }, proof: { receivedBy: "Store keeper", photoDataUrls: [] } });
    expect(qty(db, "pB", WH)).toBe(74);
    expect(db.balances.find((b) => b.productId === "pB")!.reserved).toBe(0);
    const inv = db.invoices.find((i) => i.orderId === o.id)!;
    expect(inv.lines[0].quantity).toBe(6);
    expect(inv.total).toBe(3150);
    expect(db.deliveries[0].status).toBe("partially_delivered");
    expect(db.deliveryProofs).toHaveLength(1);
  });
});

describe("payments", () => {
  function creditInvoice() {
    const f = loaded();
    const o = createOrder(f.db, f.ctx, { type: "van_sale", customerId: "cust", source: VAN, priceTier: "retail", paymentMethod: "credit", items: [{ productId: "pA", quantity: 10 }] }, {});
    return { ...f, inv: f.db.invoices.find((i) => i.id === o.invoiceId)!, order: o };
  }

  it("applies partial payments and keeps invoice, order and customer balance consistent", () => {
    const { db, ctx, inv, order } = creditInvoice();
    expect(inv.total).toBe(10500);
    recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 4000, method: "cash" });
    expect(inv.status).toBe("partially_paid");
    expect(order.paymentStatus).toBe("partially_paid");
    expect(customerOutstanding(db, "cust")).toBe(6500);
    recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 6500, method: "bank_transfer", reference: "TRX1" });
    expect(inv.status).toBe("paid");
    expect(invoiceBalance(inv)).toBe(0);
  });

  it("rejects overpayment, zero amounts and missing references", () => {
    const { db, ctx, inv } = creditInvoice();
    expect(() => recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 10501, method: "cash" })).toThrow(/exceeds/);
    expect(() => recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 0, method: "cash" })).toThrow();
    expect(() => recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 100, method: "cheque" })).toThrow(/reference/);
    expect(db.payments).toHaveLength(0);
  });

  it("voiding restores the invoice balance", () => {
    const { db, ctx, inv } = creditInvoice();
    const p = recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 10500, method: "cash" });
    voidPayment(db, ctx, p.id, "Bounced");
    expect(inv.status).toBe("unpaid");
    expect(invoiceBalance(inv)).toBe(10500);
  });

  it("marks unpaid invoices overdue after the due date", () => {
    const { inv } = creditInvoice();
    expect(effectiveInvoiceStatus(inv, NOW)).toBe("unpaid");
    expect(effectiveInvoiceStatus(inv, addDays(NOW, 31))).toBe("overdue");
  });

  it("settles migrated opening balances without an invoice", () => {
    const { db } = fixture();
    const ctx = makeCtx();
    db.customers[0].openingBalance = 5000;
    recordPayment(db, ctx, { customerId: "cust", amount: 2000, method: "cash" });
    expect(customerOutstanding(db, "cust")).toBe(3000);
    expect(() => recordPayment(db, ctx, { customerId: "cust", amount: 3001, method: "cash" })).toThrow(/exceeds/);
  });
});
