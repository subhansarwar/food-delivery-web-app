import { addDays } from "date-fns";
import type { DbState } from "@/types/domain";
import { emptyDb } from "@/data/seed";
import { createRng } from "@/lib/ids";
import type { Ctx } from "@/lib/domain/context";
import { receiveStock } from "@/lib/domain/inventory";
import { toISODate } from "@/lib/dates";

export const NOW = new Date("2026-11-30T10:00:00");

export function makeCtx(now = NOW, actor = "Tester"): Ctx {
  const rng = createRng(42);
  return { now, actor, newId: rng.uuid };
}

/**
 * Minimal, fully-controlled database: 1 warehouse, 1 van with rep, 2 customers
 * (cash + credit), 2 products, and received stock in two batches for product A.
 */
export function fixture() {
  const db: DbState = emptyDb(NOW);
  const ctx = makeCtx();
  const iso = NOW.toISOString();
  db.warehouses.push({ id: "wh", code: "WH-T", name: "Test Warehouse", address: "x", emirate: "Dubai", location: { lat: 25.1, lng: 55.2 }, active: true, createdAt: iso, updatedAt: iso });
  db.employees.push({ id: "rep", code: "EMP-1", name: "Rep One", phone: "+971500000000", email: "rep@t.example", role: "sales_rep", status: "active", joinedOn: "2024-01-01", createdAt: iso, updatedAt: iso, vehicleId: "van" });
  db.vehicles.push({ id: "van", registrationNumber: "DXB A 1", name: "Van T", type: "dry_van", make: "T", model: "T", year: 2024, driverId: "rep", salesRepId: "rep", homeWarehouseId: "wh", capacityKg: 1000, status: "active", active: true, createdAt: iso, updatedAt: iso });
  const base = { phone: "+97140000000", category: "grocery" as const, segment: "standard" as const, address: { line1: "a", area: "b", city: "Dubai", emirate: "Dubai" }, location: { lat: 25.2, lng: 55.3 }, salesRepId: "rep", paymentTermsDays: 30, openingBalance: 0, status: "active" as const, notes: [], followUps: [], createdAt: iso, updatedAt: iso };
  db.customers.push({ ...base, id: "cust", code: "C-1", businessName: "Cash Grocery", contactPerson: "A", creditLimit: 100_000 });
  db.customers.push({ ...base, id: "tight", code: "C-2", businessName: "Tight Credit", contactPerson: "B", creditLimit: 1_000 });
  const prod = { supplier: "S", unit: "pcs" as const, unitsPerCarton: 12, taxRateBps: 500, minStockLevel: 10, vanMinStockLevel: 2, shelfLifeDays: 365, weightKg: 1, status: "active" as const, createdAt: iso, updatedAt: iso };
  db.products.push({ ...prod, id: "pA", sku: "A-1", barcode: "62900000001", name: "Product A", category: "snacks", purchasePrice: 600, retailPrice: 1000, wholesalePrice: 900 });
  db.products.push({ ...prod, id: "pB", sku: "B-1", barcode: "62900000002", name: "Product B", category: "beverages", purchasePrice: 300, retailPrice: 500, wholesalePrice: 450 });
  receiveStock(db, ctx, {
    warehouseId: "wh",
    items: [
      { productId: "pA", batchNumber: "A-OLD", manufacturedOn: "2026-06-01", expiresOn: toISODate(addDays(NOW, 10)), quantity: 50, unitCost: 600 },
      { productId: "pA", batchNumber: "A-NEW", manufacturedOn: "2026-10-01", expiresOn: toISODate(addDays(NOW, 200)), quantity: 100, unitCost: 650 },
      { productId: "pB", batchNumber: "B-1", manufacturedOn: "2026-10-01", expiresOn: toISODate(addDays(NOW, 200)), quantity: 80, unitCost: 300 },
    ],
  });
  return { db, ctx };
}

export const WH = { type: "warehouse" as const, id: "wh" };
export const VAN = { type: "vehicle" as const, id: "van" };

/** Sum of balances for a product at a location/condition. */
export function qty(db: DbState, productId: string, loc: { type: string; id: string }, condition = "saleable") {
  return db.balances.filter((b) => b.productId === productId && b.location.type === loc.type && b.location.id === loc.id && b.condition === condition).reduce((s, b) => s + b.quantity, 0);
}

/** Recomputes every balance from the movement ledger (must equal stored balances). */
export function ledgerBalances(db: DbState) {
  const m = new Map<string, number>();
  const key = (batch: string, l: { type: string; id: string; condition: string }) => `${batch}|${l.type}|${l.id}|${l.condition}`;
  for (const mv of db.movements) {
    if (mv.from) m.set(key(mv.batchId, mv.from), (m.get(key(mv.batchId, mv.from)) ?? 0) - mv.quantity);
    if (mv.to) m.set(key(mv.batchId, mv.to), (m.get(key(mv.batchId, mv.to)) ?? 0) + mv.quantity);
  }
  return m;
}
