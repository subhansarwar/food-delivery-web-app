import { describe, expect, it } from "vitest";
import { recordDamage, transferStock } from "@/lib/domain/inventory";
import { createOrder } from "@/lib/domain/orders";
import { invoiceBalance } from "@/lib/domain/invoices";
import { recordPayment } from "@/lib/domain/payments";
import { approveReturn, rejectReturn, returnableQty, submitReturn } from "@/lib/domain/returns";
import { approveSettlement, computeSettlementFigures, generateSettlement, rejectSettlement, startSettlementReview, submitSettlement, updateSettlementCounts } from "@/lib/domain/settlements";
import { toISODate } from "@/lib/dates";
import { fixture, NOW, qty, VAN, WH } from "./fixtures";

function sold(method: "cash" | "credit" = "credit") {
  const f = fixture();
  transferStock(f.db, f.ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 40 }] });
  const o = createOrder(f.db, f.ctx, { type: "van_sale", customerId: "cust", source: VAN, priceTier: "retail", paymentMethod: method, items: [{ productId: "pA", quantity: 10 }] }, method === "cash" ? { payment: { amount: 10500, method: "cash" } } : {});
  return { ...f, order: o, inv: f.db.invoices.find((i) => i.id === o.invoiceId)! };
}

describe("product returns", () => {
  it("approval books damaged goods outside saleable stock and credits the invoice", () => {
    const { db, ctx, inv } = sold();
    const r = submitReturn(db, ctx, { customerId: "cust", invoiceId: inv.id, productId: "pA", quantity: 2, reason: "damaged", vehicleId: "van" });
    expect(r.creditAmount).toBe(2100);
    expect(qty(db, "pA", VAN)).toBe(30); // nothing moves until approval
    approveReturn(db, ctx, r.id);
    expect(qty(db, "pA", VAN)).toBe(30);
    expect(qty(db, "pA", VAN, "damaged")).toBe(2);
    expect(invoiceBalance(inv)).toBe(10500 - 2100);
    expect(r.status).toBe("approved");
  });

  it("refunds the excess credit when the invoice was already paid", () => {
    const { db, ctx, inv } = sold("cash");
    const r = submitReturn(db, ctx, { customerId: "cust", invoiceId: inv.id, productId: "pA", quantity: 1, reason: "customer_rejection", vehicleId: "van" });
    approveReturn(db, ctx, r.id);
    expect(r.creditApplied).toBe(0);
    expect(r.refundAmount).toBe(1050);
    expect(qty(db, "pA", VAN)).toBe(31); // saleable restock
  });

  it("prevents returning more than was sold and blocks double approval", () => {
    const { db, ctx, inv } = sold();
    submitReturn(db, ctx, { customerId: "cust", invoiceId: inv.id, productId: "pA", quantity: 8, reason: "unsold_inventory" });
    expect(returnableQty(db, inv.id, "pA")).toBe(2);
    expect(() => submitReturn(db, ctx, { customerId: "cust", invoiceId: inv.id, productId: "pA", quantity: 3, reason: "unsold_inventory" })).toThrow(/returnable/);
    const r = db.returns[0];
    approveReturn(db, ctx, r.id);
    expect(() => approveReturn(db, ctx, r.id)).toThrow(/already/);
  });

  it("does not allow damaged goods back into saleable stock", () => {
    const { db, ctx, inv } = sold();
    const r = submitReturn(db, ctx, { customerId: "cust", invoiceId: inv.id, productId: "pA", quantity: 1, reason: "expired" });
    expect(() => approveReturn(db, ctx, r.id, { restockCondition: "saleable" })).toThrow();
    rejectReturn(db, ctx, r.id, "Outside policy");
    expect(r.status).toBe("rejected");
  });
});

describe("daily settlement reconciliation", () => {
  it("reconstructs the van day from the ledger and cash collected", () => {
    const { db, ctx } = sold("cash");
    const b = db.batches.find((x) => x.batchNumber === "A-OLD")!.id;
    recordDamage(db, ctx, { location: VAN, productId: "pA", batchId: b, quantity: 1 });
    const f = computeSettlementFigures(db, { vehicleId: "van", salesRepId: "rep", date: toISODate(NOW) });
    const line = f.stock.find((l) => l.productId === "pA")!;
    expect(line).toMatchObject({ opening: 0, loaded: 40, sold: 10, damaged: 1, expectedClosing: 29 });
    expect(line.expectedClosing).toBe(qty(db, "pA", VAN));
    expect(f.totalSales).toBe(10500);
    expect(f.cashSales).toBe(10500);
    expect(f.expectedCash).toBe(10500);
  });

  it("tracks cash and stock discrepancies and books adjustments on approval", () => {
    const { db, ctx } = sold("cash");
    const s = generateSettlement(db, ctx, { vehicleId: "van", salesRepId: "rep", date: toISODate(NOW) });
    expect(s.cashDiscrepancy).toBe(0);
    updateSettlementCounts(db, ctx, s.id, { actualCash: 10000, counted: { pA: 28 } });
    expect(s.cashDiscrepancy).toBe(-500);
    expect(s.stockDiscrepancyUnits).toBe(2);
    submitSettlement(db, ctx, s.id);
    expect(() => generateSettlement(db, ctx, { vehicleId: "van", salesRepId: "rep", date: toISODate(NOW) })).toThrow(/already exists/);
    startSettlementReview(db, ctx, s.id);
    approveSettlement(db, ctx, s.id, "Shortage deducted");
    expect(s.status).toBe("approved");
    expect(qty(db, "pA", VAN)).toBe(28);
    expect(db.movements.some((m) => m.type === "adjustment" && m.referenceId === s.id)).toBe(true);
    expect(s.events.map((e) => e.action)).toEqual(["created", "adjusted", "submitted", "review_started", "approved"]);
  });

  it("enforces the review workflow", () => {
    const { db, ctx } = sold();
    const s = generateSettlement(db, ctx, { vehicleId: "van", salesRepId: "rep", date: toISODate(NOW) });
    expect(() => approveSettlement(db, ctx, s.id)).toThrow();
    submitSettlement(db, ctx, s.id);
    expect(() => rejectSettlement(db, ctx, s.id, "")).toThrow(/comment/);
    rejectSettlement(db, ctx, s.id, "Recount please");
    expect(s.status).toBe("rejected");
    updateSettlementCounts(db, ctx, s.id, { actualCash: 0, counted: {} });
    expect(s.status).toBe("draft");
  });

  it("payments collected by the rep count toward expected cash", () => {
    const { db, ctx, inv } = sold("credit");
    recordPayment(db, ctx, { customerId: "cust", invoiceId: inv.id, amount: 3000, method: "cash", collectedBy: "rep", vehicleId: "van" });
    const f = computeSettlementFigures(db, { vehicleId: "van", salesRepId: "rep", date: toISODate(NOW) });
    expect(f.creditSales).toBe(10500);
    expect(f.cashCollected).toBe(3000);
    expect(f.expectedCash).toBe(3000);
  });
});
