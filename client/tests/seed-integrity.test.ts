import { beforeAll, describe, expect, it } from "vitest";
import type { DbState } from "@/types/domain";
import { createSeed } from "@/data/seed";
import { invoiceBalance } from "@/lib/domain/invoices";
import { netRevenue, salesInRange } from "@/lib/domain/analytics";
import { presetRange } from "@/lib/dates";
import { ledgerBalances } from "./fixtures";

let db: DbState;
beforeAll(() => {
  db = createSeed(new Date());
}, 60_000);

describe("demo data is relationally consistent", () => {
  it("has the requested volumes", () => {
    expect(db.vehicles).toHaveLength(10);
    expect(db.employees).toHaveLength(15);
    expect(db.employees.filter((e) => e.role === "sales_rep")).toHaveLength(10);
    expect(db.customers).toHaveLength(100);
    expect(db.products).toHaveLength(80);
    expect(db.warehouses).toHaveLength(2);
    expect(db.orders.length).toBeGreaterThanOrEqual(180);
    expect(db.invoices.length).toBeGreaterThanOrEqual(150);
    expect(db.deliveries.length).toBeGreaterThanOrEqual(45);
    expect(db.invoices.filter((i) => i.status !== "cancelled" && invoiceBalance(i) > 0).length).toBeGreaterThanOrEqual(30);
    expect(db.returns.length).toBeGreaterThan(5);
    expect(db.settlements.length).toBeGreaterThan(20);
  });

  it("never has negative or over-reserved balances, and balances match the ledger", () => {
    expect(db.balances.every((b) => b.quantity >= 0 && b.reserved >= 0 && b.reserved <= b.quantity)).toBe(true);
    const ledger = ledgerBalances(db);
    for (const b of db.balances) expect(ledger.get(`${b.batchId}|${b.location.type}|${b.location.id}|${b.condition}`) ?? 0).toBe(b.quantity);
  });

  it("keeps invoices consistent with payments", () => {
    for (const inv of db.invoices) {
      const paid = db.payments.filter((p) => p.invoiceId === inv.id && p.status === "completed").reduce((s, p) => s + p.amount, 0);
      expect(paid).toBe(inv.amountPaid);
      expect(inv.amountPaid + inv.amountCredited).toBeLessThanOrEqual(inv.total);
      const order = db.orders.find((o) => o.id === inv.orderId)!;
      expect(order.invoiceId).toBe(inv.id);
    }
  });

  it("references valid entities everywhere", () => {
    const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
    const customers = ids(db.customers);
    const products = ids(db.products);
    expect(db.orders.every((o) => customers.has(o.customerId) && o.items.every((i) => products.has(i.productId)))).toBe(true);
    expect(db.routeStops.every((s) => db.routes.some((r) => r.id === s.routeId) && customers.has(s.customerId))).toBe(true);
  });

  it("produces revenue for the last 30 days", () => {
    expect(netRevenue(salesInRange(db, presetRange("30d")))).toBeGreaterThan(0);
  });
});
