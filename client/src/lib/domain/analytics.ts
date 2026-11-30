import { endOfDay, endOfMonth, format, startOfDay, startOfMonth } from "date-fns";
import type { DbState, SalesOrder, SalesTarget } from "@/types/domain";
import { type DateRange, eachDay, inRange, toISODate } from "@/lib/dates";
import { effectiveInvoiceStatus, invoiceBalance, openInvoices } from "./invoices";
import { openingBalanceOutstanding } from "./payments";

/** Orders that count as sales: confirmed or completed (drafts and cancellations excluded). */
export function isSale(o: SalesOrder) {
  return o.status === "confirmed" || o.status === "completed";
}

export function salesInRange(db: DbState, range: DateRange) {
  return db.orders.filter((o) => isSale(o) && inRange(o.orderDate, range));
}

/** Revenue excluding VAT. */
export const netRevenue = (orders: SalesOrder[]) => orders.reduce((s, o) => s + o.total - o.taxTotal, 0);
export const grossSales = (orders: SalesOrder[]) => orders.reduce((s, o) => s + o.total, 0);

/**
 * Cost of goods sold using batch cost captured at confirmation. Lines without
 * a cost are excluded from both revenue and cost in the profit calculation and
 * reported through `coverage` so gross profit is never overstated.
 */
export function grossProfit(orders: SalesOrder[]) {
  let revenue = 0;
  let cost = 0;
  let coveredLines = 0;
  let totalLines = 0;
  for (const o of orders) {
    for (const i of o.items) {
      totalLines++;
      if (i.unitCost === undefined) continue;
      coveredLines++;
      revenue += i.lineTotal - i.lineTax;
      cost += i.unitCost * i.quantity;
    }
  }
  return { revenue, cost, profit: revenue - cost, margin: revenue ? (revenue - cost) / revenue : 0, coverage: totalLines ? coveredLines / totalLines : 1 };
}

export interface DailyPoint {
  date: string;
  label: string;
  revenue: number;
  gross: number;
  orders: number;
  cash: number;
  credit: number;
  other: number;
  profit: number;
}

export function dailySeries(db: DbState, range: DateRange): DailyPoint[] {
  const days = eachDay(range);
  const map = new Map<string, DailyPoint>(
    days.map((d) => [toISODate(d), { date: toISODate(d), label: format(d, "dd MMM"), revenue: 0, gross: 0, orders: 0, cash: 0, credit: 0, other: 0, profit: 0 }]),
  );
  for (const o of salesInRange(db, range)) {
    const p = map.get(toISODate(new Date(o.orderDate)));
    if (!p) continue;
    const net = o.total - o.taxTotal;
    p.revenue += net;
    p.gross += o.total;
    p.orders += 1;
    if (o.paymentMethod === "cash") p.cash += o.total;
    else if (o.paymentMethod === "credit") p.credit += o.total;
    else p.other += o.total;
    p.profit += grossProfit([o]).profit;
  }
  return [...map.values()];
}

export interface GroupRow {
  key: string;
  label: string;
  revenue: number;
  gross: number;
  orders: number;
  quantity: number;
  profit: number;
}

function group(rows: { key: string; label: string; revenue: number; gross: number; quantity: number; profit: number; orderId: string }[]) {
  const map = new Map<string, GroupRow & { orderIds: Set<string> }>();
  for (const r of rows) {
    const g = map.get(r.key) ?? { key: r.key, label: r.label, revenue: 0, gross: 0, orders: 0, quantity: 0, profit: 0, orderIds: new Set<string>() };
    g.revenue += r.revenue;
    g.gross += r.gross;
    g.quantity += r.quantity;
    g.profit += r.profit;
    g.orderIds.add(r.orderId);
    map.set(r.key, g);
  }
  return [...map.values()]
    .map(({ orderIds, ...g }) => ({ ...g, orders: orderIds.size }))
    .sort((a, b) => b.revenue - a.revenue);
}

export type GroupBy = "product" | "category" | "customer" | "sales_rep" | "vehicle" | "territory" | "customer_category" | "payment_method";

export function salesBy(db: DbState, orders: SalesOrder[], by: GroupBy): GroupRow[] {
  const products = new Map(db.products.map((p) => [p.id, p]));
  const customers = new Map(db.customers.map((c) => [c.id, c]));
  const employees = new Map(db.employees.map((e) => [e.id, e]));
  const vehicles = new Map(db.vehicles.map((v) => [v.id, v]));
  const territories = new Map(db.territories.map((t) => [t.id, t]));
  const rows: Parameters<typeof group>[0] = [];
  for (const o of orders) {
    for (const i of o.items) {
      const p = products.get(i.productId);
      const c = customers.get(o.customerId);
      let key = "unknown";
      let label = "Unassigned";
      switch (by) {
        case "product":
          key = i.productId;
          label = p?.name ?? "Unknown product";
          break;
        case "category":
          key = p?.category ?? "unknown";
          label = key;
          break;
        case "customer":
          key = o.customerId;
          label = c?.businessName ?? "Unknown customer";
          break;
        case "customer_category":
          key = c?.category ?? "unknown";
          label = key;
          break;
        case "sales_rep":
          key = o.salesRepId ?? "none";
          label = employees.get(o.salesRepId ?? "")?.name ?? "Unassigned";
          break;
        case "vehicle":
          key = o.vehicleId ?? "warehouse";
          label = vehicles.get(o.vehicleId ?? "")?.name ?? "Warehouse dispatch";
          break;
        case "territory":
          key = c?.territoryId ?? "none";
          label = territories.get(c?.territoryId ?? "")?.name ?? "Unassigned";
          break;
        case "payment_method":
          key = o.paymentMethod;
          label = o.paymentMethod;
          break;
      }
      rows.push({
        key,
        label,
        revenue: i.lineTotal - i.lineTax,
        gross: i.lineTotal,
        quantity: i.quantity,
        profit: i.unitCost !== undefined ? i.lineTotal - i.lineTax - i.unitCost * i.quantity : 0,
        orderId: o.id,
      });
    }
  }
  return group(rows);
}

export function deliveryStats(db: DbState, range?: DateRange) {
  const list = range ? db.deliveries.filter((d) => inRange(d.scheduledFor, range)) : db.deliveries;
  const count = (s: string[]) => list.filter((d) => s.includes(d.status)).length;
  const completed = count(["delivered", "partially_delivered"]);
  const failed = count(["failed", "returned"]);
  const pending = count(["pending", "assigned", "loaded", "out_for_delivery"]);
  const closed = completed + failed;
  return { total: list.length, completed, failed, pending, completionRate: closed ? completed / closed : 0, onTimeRate: onTimeRate(list) };
}

function onTimeRate(list: DbState["deliveries"]) {
  const done = list.filter((d) => d.completedAt);
  if (!done.length) return 0;
  const onTime = done.filter((d) => toISODate(new Date(d.completedAt!)) <= toISODate(new Date(d.scheduledFor))).length;
  return onTime / done.length;
}

export function receivablesSummary(db: DbState, today: Date) {
  const open = openInvoices(db);
  const overdue = open.filter((i) => effectiveInvoiceStatus(i, today) === "overdue");
  const openingTotal = db.customers.reduce((s, c) => s + openingBalanceOutstanding(db, c.id), 0);
  const total = open.reduce((s, i) => s + invoiceBalance(i), 0) + openingTotal;
  const overdueTotal = overdue.reduce((s, i) => s + invoiceBalance(i), 0);
  return { total, overdue: overdueTotal, current: total - overdueTotal, openCount: open.length, overdueCount: overdue.length, openingTotal };
}

export function collectionsInRange(db: DbState, range: DateRange) {
  return db.payments.filter((p) => p.status === "completed" && inRange(p.receivedAt, range));
}

/** Period window a target covers. */
export function targetRange(t: Pick<SalesTarget, "period" | "periodStart">): DateRange {
  const start = new Date(`${t.periodStart}T00:00:00`);
  return t.period === "daily" ? { from: startOfDay(start), to: endOfDay(start) } : { from: startOfMonth(start), to: endOfMonth(start) };
}

/** Achieved net revenue for a target's scope and period. */
export function targetAchieved(db: DbState, t: SalesTarget) {
  const orders = salesInRange(db, targetRange(t));
  const customers = new Map(db.customers.map((c) => [c.id, c]));
  const scoped = orders.filter((o) => {
    if (t.scope === "sales_rep") return o.salesRepId === t.scopeId;
    if (t.scope === "vehicle") return o.vehicleId === t.scopeId;
    return customers.get(o.customerId)?.territoryId === t.scopeId;
  });
  return netRevenue(scoped);
}

export function customerAcquisition(db: DbState, range: DateRange) {
  return eachDay(range).map((d) => {
    const key = toISODate(d);
    return { date: key, label: format(d, "dd MMM"), customers: db.customers.filter((c) => toISODate(new Date(c.createdAt)) === key).length };
  });
}

export function inventoryMovementSeries(db: DbState, range: DateRange) {
  const days = eachDay(range).map((d) => ({ date: toISODate(d), label: format(d, "dd MMM"), inbound: 0, outbound: 0, loaded: 0 }));
  const idx = new Map(days.map((d, i) => [d.date, i]));
  for (const m of db.movements) {
    if (!inRange(m.createdAt, range)) continue;
    const i = idx.get(toISODate(new Date(m.createdAt)));
    if (i === undefined) continue;
    if (m.type === "stock_received" || m.type === "customer_return") days[i].inbound += m.quantity;
    else if (m.type === "sale" || m.type === "stock_issued") days[i].outbound += m.quantity;
    else if (m.type === "van_loading") days[i].loaded += m.quantity;
  }
  return days;
}
