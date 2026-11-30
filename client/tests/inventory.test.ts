import { describe, expect, it } from "vitest";
import { addDays } from "date-fns";
import { allocateFefo, availableQty, moveStock, recordDamage, sweepExpired, transferStock } from "@/lib/domain/inventory";
import { DomainError } from "@/lib/domain/context";
import { fixture, ledgerBalances, makeCtx, NOW, qty, VAN, WH } from "./fixtures";

describe("stock transfers", () => {
  it("loads a van: warehouse decreases, van increases, ledger + transfer recorded", () => {
    const { db, ctx } = fixture();
    const t = transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 60 }] });
    expect(qty(db, "pA", WH)).toBe(90);
    expect(qty(db, "pA", VAN)).toBe(60);
    expect(db.transfers).toHaveLength(1);
    expect(t.items.reduce((s, i) => s + i.quantity, 0)).toBe(60);
    const moves = db.movements.filter((m) => m.txnId === t.txnId);
    expect(moves.every((m) => m.type === "van_loading")).toBe(true);
    expect(moves.reduce((s, m) => s + m.quantity, 0)).toBe(60);
  });

  it("allocates first-expiry-first-out across batches", () => {
    const { db, ctx } = fixture();
    const t = transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 60 }] });
    const old = db.batches.find((b) => b.batchNumber === "A-OLD")!.id;
    expect(t.items[0]).toMatchObject({ batchId: old, quantity: 50 });
    expect(t.items[1].quantity).toBe(10);
  });

  it("rejects insufficient stock without partial changes", () => {
    const { db, ctx } = fixture();
    const before = JSON.stringify(db.balances);
    expect(() => transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pB", quantity: 10 }, { productId: "pA", quantity: 500 }] })).toThrow(DomainError);
    expect(JSON.stringify(db.balances)).toBe(before);
    expect(db.transfers).toHaveLength(0);
  });

  it("rejects invalid routes and quantities", () => {
    const { db, ctx } = fixture();
    expect(() => transferStock(db, ctx, { type: "van_loading", from: VAN, to: WH, items: [{ productId: "pA", quantity: 1 }] })).toThrow(/Invalid/);
    expect(() => transferStock(db, ctx, { type: "warehouse_transfer", from: WH, to: WH, items: [{ productId: "pA", quantity: 1 }] })).toThrow(/differ/);
    expect(() => transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: -5 }] })).toThrow();
    expect(() => transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 1.5 }] })).toThrow();
  });

  it("never lets a balance go negative", () => {
    const { db, ctx } = fixture();
    const batch = db.batches.find((b) => b.productId === "pB")!.id;
    expect(() => moveStock(db, ctx, { txnId: "t", type: "stock_issued", productId: "pB", batchId: batch, quantity: 81, from: { ...WH, condition: "saleable" } })).toThrow(/Not enough/);
    expect(db.balances.every((b) => b.quantity >= 0)).toBe(true);
  });

  it("excludes expired batches from saleable stock and transfers", () => {
    const { db } = fixture();
    const later = makeCtx(addDays(NOW, 11));
    expect(availableQty(db, "pA", WH, later.now)).toBe(100); // A-OLD expired
    const old = db.batches.find((b) => b.batchNumber === "A-OLD")!.id;
    expect(() => transferStock(db, later, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", batchId: old, quantity: 1 }] })).toThrow(/expired/);
    expect(allocateFefo(db, "pA", WH, 5, later.now)[0].batchId).not.toBe(old);
  });

  it("expiry sweep quarantines expired stock (idempotent)", () => {
    const { db } = fixture();
    const later = makeCtx(addDays(NOW, 11));
    expect(sweepExpired(db, later)).toBe(50);
    expect(qty(db, "pA", WH, "expired")).toBe(50);
    expect(sweepExpired(db, later)).toBe(0);
  });

  it("records damage separately from saleable stock", () => {
    const { db, ctx } = fixture();
    const b = db.batches.find((x) => x.productId === "pB")!.id;
    recordDamage(db, ctx, { location: WH, productId: "pB", batchId: b, quantity: 3, note: "crushed" });
    expect(qty(db, "pB", WH)).toBe(77);
    expect(qty(db, "pB", WH, "damaged")).toBe(3);
  });

  it("keeps stored balances equal to the movement ledger", () => {
    const { db, ctx } = fixture();
    transferStock(db, ctx, { type: "van_loading", from: WH, to: VAN, items: [{ productId: "pA", quantity: 70 }, { productId: "pB", quantity: 20 }] });
    transferStock(db, ctx, { type: "van_unloading", from: VAN, to: WH, items: [{ productId: "pB", quantity: 5 }] });
    const ledger = ledgerBalances(db);
    for (const b of db.balances) expect(ledger.get(`${b.batchId}|${b.location.type}|${b.location.id}|${b.condition}`) ?? 0).toBe(b.quantity);
  });
});
