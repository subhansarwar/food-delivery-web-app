import { subDays, subHours } from "date-fns";
import type { AppNotification, DbState } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { daysOverdue, effectiveInvoiceStatus, invoiceBalance } from "./invoices";
import { daysToExpiry, isBatchExpired, stockByProduct } from "./inventory";

type Draft = Omit<AppNotification, "id" | "readAt">;

/**
 * Derives operational alerts from the current records. Each alert has a stable
 * key; the store merges by key so read-state survives recalculation and
 * resolved conditions drop out automatically.
 */
export function deriveAlerts(db: DbState, now: Date): Draft[] {
  const out: Draft[] = [];
  const nowIso = now.toISOString();
  const products = new Map(db.products.map((p) => [p.id, p]));
  const maxThreshold = Math.max(...db.settings.expiryThresholdsDays, 30);
  const minThreshold = Math.min(...db.settings.expiryThresholdsDays, 7);

  // Low warehouse stock
  const wh = stockByProduct(db, { locationType: "warehouse" }, now, maxThreshold);
  for (const p of db.products) {
    if (p.status !== "active") continue;
    const available = wh.get(p.id)?.available ?? 0;
    if (available < p.minStockLevel) {
      out.push({
        key: `low_wh:${p.id}`,
        category: "low_warehouse_stock",
        severity: available === 0 ? "critical" : "warning",
        title: available === 0 ? `${p.name} is out of stock` : `Low stock: ${p.name}`,
        message: `${available} available across warehouses (minimum ${p.minStockLevel}).`,
        href: `/inventory/warehouse?q=${encodeURIComponent(p.sku)}`,
        createdAt: nowIso,
      });
    }
  }

  // Low van stock (aggregated per van)
  for (const v of db.vehicles) {
    if (!v.active || !v.salesRepId) continue;
    const vs = stockByProduct(db, { location: { type: "vehicle", id: v.id } }, now);
    const low = db.products.filter((p) => p.status === "active" && (vs.get(p.id)?.available ?? 0) < p.vanMinStockLevel && (vs.get(p.id)?.available ?? 0) > 0);
    if (low.length >= 5) {
      out.push({
        key: `low_van:${v.id}`,
        category: "low_van_stock",
        severity: "warning",
        title: `${v.name} needs replenishment`,
        message: `${low.length} products below van minimum (e.g. ${low.slice(0, 2).map((p) => p.name).join(", ")}).`,
        href: `/inventory/vans?vehicle=${v.id}`,
        createdAt: nowIso,
      });
    }
  }

  // Expiring / expired batches
  const batchQty = new Map<string, number>();
  for (const b of db.balances) if (b.condition === "saleable" && b.quantity > 0) batchQty.set(b.batchId, (batchQty.get(b.batchId) ?? 0) + b.quantity);
  let expiringCount = 0;
  for (const batch of db.batches) {
    const qty = batchQty.get(batch.id) ?? 0;
    if (!qty) continue;
    const p = products.get(batch.productId);
    if (isBatchExpired(batch, now)) {
      out.push({
        key: `expired:${batch.id}`,
        category: "expired_products",
        severity: "critical",
        title: `Expired stock still saleable: ${p?.name}`,
        message: `Batch ${batch.batchNumber} expired ${batch.expiresOn} — ${qty} unit(s) must be moved out of saleable stock.`,
        href: `/inventory/batches?q=${batch.batchNumber}`,
        createdAt: nowIso,
      });
    } else {
      const d = daysToExpiry(batch, now);
      if (d <= minThreshold) {
        out.push({
          key: `expiring:${batch.id}`,
          category: "expiring_products",
          severity: "warning",
          title: `${p?.name} expires in ${d} day(s)`,
          message: `Batch ${batch.batchNumber}: ${qty} unit(s) — prioritise for sale (FEFO).`,
          href: `/inventory/batches?q=${batch.batchNumber}`,
          createdAt: nowIso,
        });
      } else if (d <= maxThreshold) expiringCount++;
    }
  }
  if (expiringCount) {
    out.push({
      key: `expiring_summary`,
      category: "expiring_products",
      severity: "info",
      title: `${expiringCount} batches expire within ${maxThreshold} days`,
      message: "Review the batch & expiry report for first-expiry-first-out suggestions.",
      href: "/inventory/batches",
      createdAt: nowIso,
    });
  }
  const expiredCondition = db.balances.filter((b) => b.condition === "expired" && b.quantity > 0).reduce((s, b) => s + b.quantity, 0);
  if (expiredCondition) {
    out.push({
      key: "expired_bucket",
      category: "expired_products",
      severity: "info",
      title: `${expiredCondition} expired units awaiting disposal`,
      message: "Quarantined expired stock is excluded from saleable inventory.",
      href: "/inventory/batches",
      createdAt: nowIso,
    });
  }

  // Overdue invoices (aggregated per customer)
  const overdueByCustomer = new Map<string, { amount: number; count: number; maxDays: number }>();
  for (const inv of db.invoices) {
    if (effectiveInvoiceStatus(inv, now) !== "overdue") continue;
    const e = overdueByCustomer.get(inv.customerId) ?? { amount: 0, count: 0, maxDays: 0 };
    e.amount += invoiceBalance(inv);
    e.count++;
    e.maxDays = Math.max(e.maxDays, daysOverdue(inv, now));
    overdueByCustomer.set(inv.customerId, e);
  }
  for (const [customerId, e] of overdueByCustomer) {
    const c = db.customers.find((x) => x.id === customerId);
    out.push({
      key: `overdue:${customerId}`,
      category: "overdue_invoices",
      severity: e.maxDays > 60 ? "critical" : "warning",
      title: `${c?.businessName}: ${e.count} overdue invoice(s)`,
      message: `${formatMoney(e.amount)} outstanding, up to ${e.maxDays} days overdue.`,
      href: `/customers/${customerId}?tab=invoices`,
      createdAt: nowIso,
    });
  }

  // Failed deliveries
  for (const d of db.deliveries.filter((x) => x.status === "failed")) {
    const c = db.customers.find((x) => x.id === d.customerId);
    out.push({
      key: `failed:${d.id}`,
      category: "failed_deliveries",
      severity: "critical",
      title: `Delivery ${d.deliveryNumber} failed`,
      message: `${c?.businessName ?? "Customer"} — ${d.failureReason ?? "no reason recorded"}.`,
      href: `/deliveries/${d.id}`,
      createdAt: d.updatedAt,
    });
  }

  // Offline vehicles
  for (const v of db.vehicles.filter((x) => x.active && x.status === "offline")) {
    out.push({
      key: `offline:${v.id}`,
      category: "vehicle_offline",
      severity: "warning",
      title: `${v.name} is offline`,
      message: `No location update since ${v.lastLocation ? new Date(v.lastLocation.recordedAt).toLocaleString() : "the start of shift"}.`,
      href: `/fleet/live?vehicle=${v.id}`,
      createdAt: v.lastLocation?.recordedAt ?? nowIso,
    });
  }

  // New orders (24h) and customers (7d)
  const dayAgo = subHours(now, 24).toISOString();
  for (const o of db.orders.filter((x) => x.createdAt >= dayAgo && x.status !== "draft").slice(-12)) {
    const c = db.customers.find((x) => x.id === o.customerId);
    out.push({
      key: `order:${o.id}`,
      category: "new_sales_order",
      severity: "info",
      title: `New order ${o.orderNumber}`,
      message: `${c?.businessName ?? "Customer"} — ${formatMoney(o.total)}.`,
      href: `/sales/orders/${o.id}`,
      createdAt: o.createdAt,
    });
  }
  const weekAgo = subDays(now, 7).toISOString();
  for (const c of db.customers.filter((x) => x.createdAt >= weekAgo)) {
    out.push({
      key: `customer:${c.id}`,
      category: "new_customer",
      severity: "info",
      title: `New customer: ${c.businessName}`,
      message: `${c.address.area}, ${c.address.emirate}.`,
      href: `/customers/${c.id}`,
      createdAt: c.createdAt,
    });
  }

  // Settlements
  for (const s of db.settlements) {
    const v = db.vehicles.find((x) => x.id === s.vehicleId);
    if (s.status === "submitted" || s.status === "under_review") {
      out.push({
        key: `settlement:${s.id}`,
        category: "pending_settlement",
        severity: "info",
        title: `Settlement ${s.number} awaits review`,
        message: `${v?.name} — ${s.date}.`,
        href: `/settlements/${s.id}`,
        createdAt: s.updatedAt,
      });
    }
    if (s.status !== "approved" && s.stockDiscrepancyUnits > 0) {
      out.push({
        key: `stockdisc:${s.id}`,
        category: "stock_discrepancy",
        severity: "warning",
        title: `Stock variance on ${s.number}`,
        message: `${s.stockDiscrepancyUnits} unit(s) differ from the expected van closing stock.`,
        href: `/settlements/${s.id}`,
        createdAt: s.updatedAt,
      });
    }
    if (s.status !== "approved" && s.cashDiscrepancy !== 0) {
      out.push({
        key: `cashdisc:${s.id}`,
        category: "cash_discrepancy",
        severity: Math.abs(s.cashDiscrepancy) > 10000 ? "critical" : "warning",
        title: `Cash ${s.cashDiscrepancy < 0 ? "shortage" : "excess"} on ${s.number}`,
        message: `${formatMoney(Math.abs(s.cashDiscrepancy))} ${s.cashDiscrepancy < 0 ? "short" : "over"} versus expected cash.`,
        href: `/settlements/${s.id}`,
        createdAt: s.updatedAt,
      });
    }
  }

  return out.filter((n) => db.settings.notificationPrefs[n.category] !== false);
}

export function mergeAlerts(existing: AppNotification[], derived: Draft[], newId: () => string): AppNotification[] {
  const byKey = new Map(existing.map((n) => [n.key, n]));
  return derived
    .map((d) => {
      const prev = byKey.get(d.key);
      return prev ? { ...d, id: prev.id, createdAt: prev.createdAt, readAt: prev.readAt } : { ...d, id: newId() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
