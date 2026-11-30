import { format } from "date-fns";
import type { DbState, ProductCategory, SalesOrder } from "@/types/domain";
import { type DateRange, eachDay, inRange, toISODate } from "@/lib/dates";
import { formatMoney, formatNumber, formatPercent } from "@/lib/money";
import { MOVEMENT_LABELS, PAYMENT_METHOD_LABELS, PRODUCT_CATEGORY_LABELS, RETURN_REASON_LABELS, statusLabel } from "@/lib/labels";
import { dailySeries, deliveryStats, grossProfit, netRevenue, salesBy, salesInRange, type GroupBy } from "@/lib/domain/analytics";
import { AGING_LABELS, agingBucket, type AgingBucket, invoiceBalance, openInvoices } from "@/lib/domain/invoices";
import { daysToExpiry, isBatchExpired, stockByProduct } from "@/lib/domain/inventory";
import { computeSettlementFigures } from "@/lib/domain/settlements";
import { openingBalanceOutstanding } from "@/lib/domain/payments";

export type FilterKey = "range" | "rep" | "vehicle" | "territory" | "category";

export interface ReportFilters {
  range: DateRange;
  rep?: string;
  vehicle?: string;
  territory?: string;
  category?: string;
}

export interface ReportColumn {
  key: string;
  label: string;
  kind?: "money" | "number" | "percent" | "text";
}

export interface ReportChart {
  type: "bar" | "area" | "line" | "stacked";
  xKey: string;
  series: { key: string; label: string }[];
  money: boolean;
  data: Record<string, unknown>[];
}

export interface ReportOutput {
  summary: { label: string; value: string }[];
  chart?: ReportChart;
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
  note?: string;
}

export interface ReportDef {
  key: string;
  label: string;
  group: "Sales" | "Profit & payments" | "Inventory" | "Operations";
  description: string;
  filters: FilterKey[];
  build: (db: DbState, f: ReportFilters) => ReportOutput;
}

function scopedOrders(db: DbState, f: ReportFilters): SalesOrder[] {
  const customers = new Map(db.customers.map((c) => [c.id, c]));
  const products = new Map(db.products.map((p) => [p.id, p]));
  return salesInRange(db, f.range)
    .filter((o) => (!f.rep || o.salesRepId === f.rep) && (!f.vehicle || o.vehicleId === f.vehicle) && (!f.territory || customers.get(o.customerId)?.territoryId === f.territory))
    .map((o) => (f.category ? { ...o, items: o.items.filter((i) => products.get(i.productId)?.category === f.category) } : o))
    .filter((o) => o.items.length > 0)
    .map((o) => (f.category ? { ...o, total: o.items.reduce((s, i) => s + i.lineTotal, 0), taxTotal: o.items.reduce((s, i) => s + i.lineTax, 0) } : o));
}

const salesSummary = (orders: SalesOrder[]) => {
  const gp = grossProfit(orders);
  return [
    { label: "Orders", value: formatNumber(orders.length) },
    { label: "Net revenue (excl. VAT)", value: formatMoney(netRevenue(orders)) },
    { label: "VAT", value: formatMoney(orders.reduce((s, o) => s + o.taxTotal, 0)) },
    { label: "Gross sales", value: formatMoney(orders.reduce((s, o) => s + o.total, 0)) },
    { label: "Gross profit", value: `${formatMoney(gp.profit)} (${formatPercent(gp.margin)})` },
  ];
};

function groupReport(key: string, label: string, by: GroupBy, labelFor?: (k: string, l: string) => string): ReportDef {
  return {
    key,
    label,
    group: "Sales",
    description: `Net revenue, quantity and gross profit grouped by ${label.replace("Sales by ", "").toLowerCase()}.`,
    filters: ["range", "rep", "vehicle", "territory", "category"],
    build: (db, f) => {
      const orders = scopedOrders(db, f);
      const rows = salesBy(db, orders, by).map((g) => ({ name: labelFor ? labelFor(g.key, g.label) : g.label, orders: g.orders, quantity: g.quantity, revenue: g.revenue, gross: g.gross, profit: g.profit, margin: g.revenue ? g.profit / g.revenue : 0 }));
      return {
        summary: salesSummary(orders),
        chart: { type: "bar", xKey: "name", series: [{ key: "revenue", label: "Net revenue" }], money: true, data: rows.slice(0, 15) },
        columns: [
          { key: "name", label: label.replace("Sales by ", "") },
          { key: "orders", label: "Orders", kind: "number" },
          { key: "quantity", label: "Units", kind: "number" },
          { key: "revenue", label: "Net revenue", kind: "money" },
          { key: "gross", label: "Gross (incl. VAT)", kind: "money" },
          { key: "profit", label: "Gross profit", kind: "money" },
          { key: "margin", label: "Margin", kind: "percent" },
        ],
        rows,
      };
    },
  };
}

export const REPORTS: ReportDef[] = [
  {
    key: "daily_sales",
    label: "Daily sales",
    group: "Sales",
    description: "Orders, revenue, VAT and payment mix per day.",
    filters: ["range", "rep", "vehicle", "territory"],
    build: (db, f) => {
      const orders = scopedOrders(db, f);
      const days = eachDay(f.range).map((d) => {
        const key = toISODate(d);
        const os = orders.filter((o) => toISODate(new Date(o.orderDate)) === key);
        return { date: format(d, "dd MMM yyyy"), label: format(d, "dd MMM"), orders: os.length, revenue: netRevenue(os), vat: os.reduce((s, o) => s + o.taxTotal, 0), gross: os.reduce((s, o) => s + o.total, 0), cash: os.filter((o) => o.paymentMethod === "cash").reduce((s, o) => s + o.total, 0), credit: os.filter((o) => o.paymentMethod === "credit").reduce((s, o) => s + o.total, 0) };
      });
      return {
        summary: salesSummary(orders),
        chart: { type: "area", xKey: "label", series: [{ key: "revenue", label: "Net revenue" }], money: true, data: days },
        columns: [
          { key: "date", label: "Date" },
          { key: "orders", label: "Orders", kind: "number" },
          { key: "revenue", label: "Net revenue", kind: "money" },
          { key: "vat", label: "VAT", kind: "money" },
          { key: "gross", label: "Gross sales", kind: "money" },
          { key: "cash", label: "Cash", kind: "money" },
          { key: "credit", label: "Credit", kind: "money" },
        ],
        rows: [...days].reverse(),
      };
    },
  },
  {
    key: "monthly_sales",
    label: "Monthly sales",
    group: "Sales",
    description: "Revenue by calendar month within the selected range.",
    filters: ["range", "rep", "vehicle", "territory", "category"],
    build: (db, f) => {
      const orders = scopedOrders(db, f);
      const map = new Map<string, SalesOrder[]>();
      for (const o of orders) {
        const k = format(new Date(o.orderDate), "yyyy-MM");
        map.set(k, [...(map.get(k) ?? []), o]);
      }
      const rows = [...map.entries()].sort().map(([k, os]) => ({ month: format(new Date(`${k}-01T00:00:00`), "MMM yyyy"), orders: os.length, revenue: netRevenue(os), profit: grossProfit(os).profit, customers: new Set(os.map((o) => o.customerId)).size }));
      return {
        summary: salesSummary(orders),
        chart: { type: "bar", xKey: "month", series: [{ key: "revenue", label: "Net revenue" }, { key: "profit", label: "Gross profit" }], money: true, data: rows },
        columns: [
          { key: "month", label: "Month" },
          { key: "orders", label: "Orders", kind: "number" },
          { key: "customers", label: "Active customers", kind: "number" },
          { key: "revenue", label: "Net revenue", kind: "money" },
          { key: "profit", label: "Gross profit", kind: "money" },
        ],
        rows,
      };
    },
  },
  groupReport("sales_by_product", "Sales by product", "product"),
  groupReport("sales_by_customer", "Sales by customer", "customer"),
  groupReport("sales_by_rep", "Sales by representative", "sales_rep"),
  groupReport("sales_by_vehicle", "Sales by vehicle", "vehicle"),
  groupReport("sales_by_territory", "Sales by territory", "territory"),
  {
    key: "gross_profit",
    label: "Gross profit",
    group: "Profit & payments",
    description: "Revenue, cost of goods and margin by product category — only for lines with recorded batch cost.",
    filters: ["range", "rep", "vehicle", "territory"],
    build: (db, f) => {
      const orders = scopedOrders(db, f);
      const gp = grossProfit(orders);
      const rows = salesBy(db, orders, "category").map((g) => ({ category: PRODUCT_CATEGORY_LABELS[g.key as ProductCategory] ?? g.label, revenue: g.revenue, cost: g.revenue - g.profit, profit: g.profit, margin: g.revenue ? g.profit / g.revenue : 0 }));
      return {
        summary: [
          { label: "Revenue with known cost", value: formatMoney(gp.revenue) },
          { label: "Cost of goods sold", value: formatMoney(gp.cost) },
          { label: "Gross profit", value: formatMoney(gp.profit) },
          { label: "Gross margin", value: formatPercent(gp.margin) },
          { label: "Cost data coverage", value: formatPercent(gp.coverage) },
        ],
        chart: { type: "bar", xKey: "category", series: [{ key: "revenue", label: "Revenue" }, { key: "profit", label: "Gross profit" }], money: true, data: rows },
        columns: [
          { key: "category", label: "Category" },
          { key: "revenue", label: "Revenue", kind: "money" },
          { key: "cost", label: "COGS", kind: "money" },
          { key: "profit", label: "Gross profit", kind: "money" },
          { key: "margin", label: "Margin", kind: "percent" },
        ],
        rows,
        note: gp.coverage < 1 ? `Lines without batch cost (e.g. imported legacy sales) are excluded (${formatPercent(1 - gp.coverage)} of lines).` : "Cost is taken from the batches consumed (FEFO) at the time of sale.",
      };
    },
  },
  {
    key: "cash_vs_credit",
    label: "Cash vs credit sales",
    group: "Profit & payments",
    description: "Gross sales split by payment method per day.",
    filters: ["range", "rep", "vehicle", "territory"],
    build: (db, f) => {
      const orders = scopedOrders(db, f);
      const series = dailySeries({ ...db, orders }, f.range);
      const rows = series.map((d) => ({ date: d.label, cash: d.cash, credit: d.credit, other: d.other }));
      const by = (m: string) => orders.filter((o) => o.paymentMethod === m).reduce((s, o) => s + o.total, 0);
      return {
        summary: (["cash", "credit", "card", "bank_transfer", "cheque"] as const).map((m) => ({ label: PAYMENT_METHOD_LABELS[m], value: formatMoney(by(m)) })),
        chart: { type: "stacked", xKey: "date", series: [{ key: "cash", label: "Cash" }, { key: "credit", label: "Credit" }, { key: "other", label: "Card / transfer" }], money: true, data: rows },
        columns: [
          { key: "date", label: "Date" },
          { key: "cash", label: "Cash", kind: "money" },
          { key: "credit", label: "Credit", kind: "money" },
          { key: "other", label: "Card / transfer", kind: "money" },
        ],
        rows: [...rows].reverse(),
      };
    },
  },
  {
    key: "collections",
    label: "Collections",
    group: "Profit & payments",
    description: "Customer receipts by representative and method.",
    filters: ["range", "rep", "vehicle"],
    build: (db, f) => {
      const ps = db.payments.filter((p) => p.status === "completed" && inRange(p.receivedAt, f.range) && (!f.rep || p.collectedBy === f.rep) && (!f.vehicle || p.vehicleId === f.vehicle));
      const emp = new Map(db.employees.map((e) => [e.id, e.name]));
      const map = new Map<string, { rep: string; receipts: number; cash: number; transfer: number; other: number; total: number }>();
      for (const p of ps) {
        const k = p.collectedBy ?? "office";
        const e = map.get(k) ?? { rep: emp.get(k) ?? "Office", receipts: 0, cash: 0, transfer: 0, other: 0, total: 0 };
        e.receipts++;
        e.total += p.amount;
        if (p.method === "cash") e.cash += p.amount;
        else if (p.method === "bank_transfer") e.transfer += p.amount;
        else e.other += p.amount;
        map.set(k, e);
      }
      const rows = [...map.values()].sort((a, b) => b.total - a.total);
      return {
        summary: [
          { label: "Receipts", value: formatNumber(ps.length) },
          { label: "Total collected", value: formatMoney(ps.reduce((s, p) => s + p.amount, 0)) },
          { label: "Cash", value: formatMoney(ps.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0)) },
          { label: "Bank transfer", value: formatMoney(ps.filter((p) => p.method === "bank_transfer").reduce((s, p) => s + p.amount, 0)) },
        ],
        chart: { type: "bar", xKey: "rep", series: [{ key: "total", label: "Collected" }], money: true, data: rows },
        columns: [
          { key: "rep", label: "Collected by" },
          { key: "receipts", label: "Receipts", kind: "number" },
          { key: "cash", label: "Cash", kind: "money" },
          { key: "transfer", label: "Bank transfer", kind: "money" },
          { key: "other", label: "Card / cheque", kind: "money" },
          { key: "total", label: "Total", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "customer_balances",
    label: "Customer outstanding balances",
    group: "Profit & payments",
    description: "Receivables per customer with aging buckets.",
    filters: ["rep", "territory"],
    build: (db, f) => {
      const now = new Date();
      const rows = db.customers
        .filter((c) => (!f.rep || c.salesRepId === f.rep) && (!f.territory || c.territoryId === f.territory))
        .map((c) => {
          const b: Record<AgingBucket, number> = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
          for (const i of openInvoices(db).filter((x) => x.customerId === c.id)) b[agingBucket(i, now)] += invoiceBalance(i);
          const ob = openingBalanceOutstanding(db, c.id);
          if (ob) b[agingBucket({ dueDate: c.openingBalanceAsOf ?? toISODate(now) }, now)] += ob;
          const total = Object.values(b).reduce((s, x) => s + x, 0);
          return { customer: c.businessName, code: c.code, limit: c.creditLimit, current: b.current, d1_30: b.d1_30, d31_60: b.d31_60, d61_90: b.d61_90, d90_plus: b.d90_plus, total };
        })
        .filter((r) => r.total > 0)
        .sort((a, b) => b.total - a.total);
      const sum = (k: AgingBucket) => rows.reduce((s, r) => s + r[k], 0);
      return {
        summary: (Object.keys(AGING_LABELS) as AgingBucket[]).map((k) => ({ label: AGING_LABELS[k], value: formatMoney(sum(k)) })),
        chart: { type: "bar", xKey: "label", series: [{ key: "value", label: "Outstanding" }], money: true, data: (Object.keys(AGING_LABELS) as AgingBucket[]).map((k) => ({ label: AGING_LABELS[k], value: sum(k) })) },
        columns: [
          { key: "code", label: "ID" },
          { key: "customer", label: "Customer" },
          { key: "limit", label: "Credit limit", kind: "money" },
          { key: "current", label: "Current", kind: "money" },
          { key: "d1_30", label: "1–30", kind: "money" },
          { key: "d31_60", label: "31–60", kind: "money" },
          { key: "d61_90", label: "61–90", kind: "money" },
          { key: "d90_plus", label: "90+", kind: "money" },
          { key: "total", label: "Total", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "inventory_valuation",
    label: "Inventory valuation",
    group: "Inventory",
    description: "Saleable stock at batch cost by product across warehouses and vans.",
    filters: ["category"],
    build: (db, f) => {
      const now = new Date();
      const wh = stockByProduct(db, { locationType: "warehouse" }, now);
      const van = stockByProduct(db, { locationType: "vehicle" }, now);
      const rows = db.products
        .filter((p) => !f.category || p.category === f.category)
        .map((p) => ({ sku: p.sku, product: p.name, category: PRODUCT_CATEGORY_LABELS[p.category], warehouseQty: wh.get(p.id)?.saleable ?? 0, vanQty: van.get(p.id)?.saleable ?? 0, value: (wh.get(p.id)?.value ?? 0) + (van.get(p.id)?.value ?? 0), retailValue: ((wh.get(p.id)?.saleable ?? 0) + (van.get(p.id)?.saleable ?? 0)) * p.retailPrice }))
        .sort((a, b) => b.value - a.value);
      const cats = new Map<string, number>();
      rows.forEach((r) => cats.set(r.category, (cats.get(r.category) ?? 0) + r.value));
      return {
        summary: [
          { label: "Value at cost", value: formatMoney(rows.reduce((s, r) => s + r.value, 0)) },
          { label: "Value at retail", value: formatMoney(rows.reduce((s, r) => s + r.retailValue, 0)) },
          { label: "Units in warehouses", value: formatNumber(rows.reduce((s, r) => s + r.warehouseQty, 0)) },
          { label: "Units on vans", value: formatNumber(rows.reduce((s, r) => s + r.vanQty, 0)) },
        ],
        chart: { type: "bar", xKey: "category", series: [{ key: "value", label: "Value at cost" }], money: true, data: [...cats.entries()].map(([category, value]) => ({ category, value })) },
        columns: [
          { key: "sku", label: "SKU" },
          { key: "product", label: "Product" },
          { key: "category", label: "Category" },
          { key: "warehouseQty", label: "Warehouse", kind: "number" },
          { key: "vanQty", label: "On vans", kind: "number" },
          { key: "value", label: "Value (cost)", kind: "money" },
          { key: "retailValue", label: "Value (retail)", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "inventory_movement",
    label: "Inventory movement",
    group: "Inventory",
    description: "Units moved by movement type.",
    filters: ["range", "category"],
    build: (db, f) => {
      const products = new Map(db.products.map((p) => [p.id, p]));
      const ms = db.movements.filter((m) => inRange(m.createdAt, f.range) && (!f.category || products.get(m.productId)?.category === f.category));
      const by = new Map<string, { type: string; movements: number; units: number; value: number }>();
      for (const m of ms) {
        const e = by.get(m.type) ?? { type: MOVEMENT_LABELS[m.type], movements: 0, units: 0, value: 0 };
        e.movements++;
        e.units += m.quantity;
        e.value += m.quantity * m.unitCost;
        by.set(m.type, e);
      }
      const rows = [...by.values()].sort((a, b) => b.units - a.units);
      return {
        summary: [
          { label: "Ledger rows", value: formatNumber(ms.length) },
          { label: "Units moved", value: formatNumber(ms.reduce((s, m) => s + m.quantity, 0)) },
          { label: "Value moved (cost)", value: formatMoney(rows.reduce((s, r) => s + r.value, 0)) },
        ],
        chart: { type: "bar", xKey: "type", series: [{ key: "units", label: "Units" }], money: false, data: rows },
        columns: [
          { key: "type", label: "Movement type" },
          { key: "movements", label: "Ledger rows", kind: "number" },
          { key: "units", label: "Units", kind: "number" },
          { key: "value", label: "Value at cost", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "van_reconciliation",
    label: "Van stock reconciliation",
    group: "Inventory",
    description: "Per-van opening, loaded, sold, returned, damaged and closing stock for the last day of the range.",
    filters: ["range", "vehicle"],
    build: (db, f) => {
      const date = toISODate(f.range.to > new Date() ? new Date() : f.range.to);
      const rows = db.vehicles
        .filter((v) => v.salesRepId && (!f.vehicle || v.id === f.vehicle))
        .map((v) => {
          const fig = computeSettlementFigures(db, { vehicleId: v.id, salesRepId: v.salesRepId!, date });
          const t = (k: "opening" | "loaded" | "sold" | "returned" | "damaged" | "unloaded" | "expectedClosing") => fig.stock.reduce((s, l) => s + l[k], 0);
          return { van: v.name, opening: t("opening"), loaded: t("loaded"), sold: t("sold"), returned: t("returned"), damaged: t("damaged"), unloaded: t("unloaded"), closing: t("expectedClosing"), sales: fig.totalSales, expectedCash: fig.expectedCash };
        });
      return {
        summary: [
          { label: "Date", value: date },
          { label: "Units sold", value: formatNumber(rows.reduce((s, r) => s + r.sold, 0)) },
          { label: "Units loaded", value: formatNumber(rows.reduce((s, r) => s + r.loaded, 0)) },
          { label: "Expected cash", value: formatMoney(rows.reduce((s, r) => s + r.expectedCash, 0)) },
        ],
        chart: { type: "bar", xKey: "van", series: [{ key: "loaded", label: "Loaded" }, { key: "sold", label: "Sold" }], money: false, data: rows },
        columns: [
          { key: "van", label: "Van" },
          { key: "opening", label: "Opening", kind: "number" },
          { key: "loaded", label: "Loaded", kind: "number" },
          { key: "sold", label: "Sold", kind: "number" },
          { key: "returned", label: "Returned", kind: "number" },
          { key: "damaged", label: "Damaged", kind: "number" },
          { key: "unloaded", label: "To WH", kind: "number" },
          { key: "closing", label: "Closing", kind: "number" },
          { key: "sales", label: "Sales", kind: "money" },
          { key: "expectedCash", label: "Expected cash", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "expiring_products",
    label: "Expiring products",
    group: "Inventory",
    description: "Saleable batches expiring within the largest warning threshold, and expired stock.",
    filters: ["category"],
    build: (db, f) => {
      const now = new Date();
      const max = Math.max(...db.settings.expiryThresholdsDays);
      const qty = new Map<string, number>();
      for (const b of db.balances) if (b.quantity > 0) qty.set(b.batchId, (qty.get(b.batchId) ?? 0) + b.quantity);
      const products = new Map(db.products.map((p) => [p.id, p]));
      const rows = db.batches
        .filter((b) => (qty.get(b.id) ?? 0) > 0 && (isBatchExpired(b, now) || daysToExpiry(b, now) <= max) && (!f.category || products.get(b.productId)?.category === f.category))
        .map((b) => ({ batch: b.batchNumber, product: products.get(b.productId)?.name ?? "", expiry: b.expiresOn, days: daysToExpiry(b, now), units: qty.get(b.id) ?? 0, value: (qty.get(b.id) ?? 0) * b.unitCost, status: isBatchExpired(b, now) ? "Expired" : "Expiring" }))
        .sort((a, b) => a.days - b.days);
      return {
        summary: [
          { label: "Expiring batches", value: formatNumber(rows.filter((r) => r.status === "Expiring").length) },
          { label: "Expired batches", value: formatNumber(rows.filter((r) => r.status === "Expired").length) },
          { label: "Value at risk (cost)", value: formatMoney(rows.reduce((s, r) => s + r.value, 0)) },
        ],
        columns: [
          { key: "batch", label: "Batch" },
          { key: "product", label: "Product" },
          { key: "expiry", label: "Expiry" },
          { key: "days", label: "Days left", kind: "number" },
          { key: "units", label: "Units", kind: "number" },
          { key: "value", label: "Value", kind: "money" },
          { key: "status", label: "Status" },
        ],
        rows,
      };
    },
  },
  {
    key: "product_returns",
    label: "Product returns",
    group: "Operations",
    description: "Returns by reason with credit value and approval status.",
    filters: ["range", "vehicle"],
    build: (db, f) => {
      const rs = db.returns.filter((r) => inRange(r.createdAt, f.range) && (!f.vehicle || r.vehicleId === f.vehicle));
      const products = new Map(db.products.map((p) => [p.id, p.name]));
      const customers = new Map(db.customers.map((c) => [c.id, c.businessName]));
      const byReason = Object.entries(RETURN_REASON_LABELS).map(([k, label]) => ({ reason: label, units: rs.filter((r) => r.reason === k).reduce((s, r) => s + r.quantity, 0) }));
      return {
        summary: [
          { label: "Returns", value: formatNumber(rs.length) },
          { label: "Units", value: formatNumber(rs.reduce((s, r) => s + r.quantity, 0)) },
          { label: "Credit approved", value: formatMoney(rs.filter((r) => r.status === "approved").reduce((s, r) => s + r.creditAmount, 0)) },
          { label: "Pending approval", value: formatNumber(rs.filter((r) => r.status === "pending").length) },
        ],
        chart: { type: "bar", xKey: "reason", series: [{ key: "units", label: "Units" }], money: false, data: byReason },
        columns: [
          { key: "number", label: "Return" },
          { key: "date", label: "Date" },
          { key: "customer", label: "Customer" },
          { key: "product", label: "Product" },
          { key: "quantity", label: "Qty", kind: "number" },
          { key: "reason", label: "Reason" },
          { key: "credit", label: "Credit", kind: "money" },
          { key: "status", label: "Status" },
        ],
        rows: rs.map((r) => ({ number: r.returnNumber, date: r.createdAt.slice(0, 10), customer: customers.get(r.customerId) ?? "", product: products.get(r.productId) ?? "", quantity: r.quantity, reason: RETURN_REASON_LABELS[r.reason], credit: r.creditAmount, status: statusLabel(r.status) })),
      };
    },
  },
  {
    key: "delivery_performance",
    label: "Delivery performance",
    group: "Operations",
    description: "Completion, failure and on-time rates by vehicle.",
    filters: ["range", "vehicle"],
    build: (db, f) => {
      const rows = db.vehicles
        .filter((v) => !f.vehicle || v.id === f.vehicle)
        .map((v) => {
          const st = deliveryStats({ ...db, deliveries: db.deliveries.filter((d) => d.vehicleId === v.id) }, f.range);
          return { van: v.name, total: st.total, completed: st.completed, failed: st.failed, open: st.pending, rate: st.completionRate, onTime: st.onTimeRate };
        })
        .filter((r) => r.total > 0);
      const all = deliveryStats(db, f.range);
      return {
        summary: [
          { label: "Deliveries", value: formatNumber(all.total) },
          { label: "Completed", value: formatNumber(all.completed) },
          { label: "Failed / returned", value: formatNumber(all.failed) },
          { label: "Completion rate", value: formatPercent(all.completionRate) },
          { label: "On-time rate", value: formatPercent(all.onTimeRate) },
        ],
        chart: { type: "bar", xKey: "van", series: [{ key: "completed", label: "Completed" }, { key: "failed", label: "Failed" }], money: false, data: rows },
        columns: [
          { key: "van", label: "Vehicle" },
          { key: "total", label: "Deliveries", kind: "number" },
          { key: "completed", label: "Completed", kind: "number" },
          { key: "failed", label: "Failed", kind: "number" },
          { key: "open", label: "Open", kind: "number" },
          { key: "rate", label: "Completion", kind: "percent" },
          { key: "onTime", label: "On time", kind: "percent" },
        ],
        rows,
      };
    },
  },
  {
    key: "visit_performance",
    label: "Customer visit performance",
    group: "Operations",
    description: "Scheduled vs completed visits and average visit duration by representative.",
    filters: ["range", "rep", "territory"],
    build: (db, f) => {
      const customers = new Map(db.customers.map((c) => [c.id, c]));
      const vs = db.visits.filter((v) => inRange(v.scheduledAt, f.range) && (!f.rep || v.salesRepId === f.rep) && (!f.territory || customers.get(v.customerId)?.territoryId === f.territory));
      const rows = db.employees
        .filter((e) => e.role === "sales_rep" && (!f.rep || e.id === f.rep))
        .map((e) => {
          const mine = vs.filter((v) => v.salesRepId === e.id);
          const done = mine.filter((v) => v.status === "completed");
          const dur = done.filter((v) => v.checkInAt && v.checkOutAt).map((v) => (new Date(v.checkOutAt!).getTime() - new Date(v.checkInAt!).getTime()) / 60000);
          return { rep: e.name, scheduled: mine.length, completed: done.length, missed: mine.filter((v) => v.status === "missed").length, rate: mine.length ? done.length / mine.length : 0, avgMinutes: dur.length ? Math.round(dur.reduce((s, x) => s + x, 0) / dur.length) : 0, followUps: mine.filter((v) => v.followUpRequired).length };
        })
        .filter((r) => r.scheduled > 0);
      return {
        summary: [
          { label: "Visits scheduled", value: formatNumber(vs.length) },
          { label: "Completed", value: formatNumber(vs.filter((v) => v.status === "completed").length) },
          { label: "Missed", value: formatNumber(vs.filter((v) => v.status === "missed").length) },
          { label: "Completion rate", value: formatPercent(vs.length ? vs.filter((v) => v.status === "completed").length / vs.length : 0) },
        ],
        chart: { type: "bar", xKey: "rep", series: [{ key: "completed", label: "Completed" }, { key: "missed", label: "Missed" }], money: false, data: rows },
        columns: [
          { key: "rep", label: "Representative" },
          { key: "scheduled", label: "Scheduled", kind: "number" },
          { key: "completed", label: "Completed", kind: "number" },
          { key: "missed", label: "Missed", kind: "number" },
          { key: "rate", label: "Completion", kind: "percent" },
          { key: "avgMinutes", label: "Avg. minutes", kind: "number" },
          { key: "followUps", label: "Follow-ups", kind: "number" },
        ],
        rows,
      };
    },
  },
  {
    key: "daily_settlements",
    label: "Daily settlements",
    group: "Operations",
    description: "Settlement register with cash and stock variances.",
    filters: ["range", "vehicle", "rep"],
    build: (db, f) => {
      const ss = db.settlements.filter((s) => inRange(`${s.date}T12:00:00`, f.range) && (!f.vehicle || s.vehicleId === f.vehicle) && (!f.rep || s.salesRepId === f.rep));
      const v = new Map(db.vehicles.map((x) => [x.id, x.name]));
      const e = new Map(db.employees.map((x) => [x.id, x.name]));
      return {
        summary: [
          { label: "Settlements", value: formatNumber(ss.length) },
          { label: "Approved", value: formatNumber(ss.filter((s) => s.status === "approved").length) },
          { label: "Net cash variance", value: formatMoney(ss.reduce((t, s) => t + s.cashDiscrepancy, 0)) },
          { label: "Stock variance (units)", value: formatNumber(ss.reduce((t, s) => t + s.stockDiscrepancyUnits, 0)) },
        ],
        columns: [
          { key: "number", label: "Settlement" },
          { key: "date", label: "Date" },
          { key: "van", label: "Van" },
          { key: "rep", label: "Rep" },
          { key: "sales", label: "Sales", kind: "money" },
          { key: "expected", label: "Expected cash", kind: "money" },
          { key: "actual", label: "Actual cash", kind: "money" },
          { key: "variance", label: "Cash variance", kind: "money" },
          { key: "stock", label: "Stock var.", kind: "number" },
          { key: "status", label: "Status" },
        ],
        rows: ss.sort((a, b) => b.date.localeCompare(a.date)).map((s) => ({ number: s.number, date: s.date, van: v.get(s.vehicleId) ?? "", rep: e.get(s.salesRepId) ?? "", sales: s.totalSales, expected: s.expectedCash, actual: s.actualCash, variance: s.cashDiscrepancy, stock: s.stockDiscrepancyUnits, status: statusLabel(s.status) })),
      };
    },
  },
];


