"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { endOfDay, startOfDay, startOfMonth } from "date-fns";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  PackageCheck,
  PackageX,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { Money, Panel, PersonAvatar, ProductThumb, ProgressBar, SimulatedBadge } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { axisProps, CHART_COLORS, ChartLegend, ChartTooltip, foldOther, gridProps, moneyTick, OTHER_COLOR } from "@/components/shared/charts";
import { useDbState, useLookups } from "@/hooks/use-app";
import { formatMoney, formatNumber, formatPercent } from "@/lib/money";
import { fmtRelative, previousRange } from "@/lib/dates";
import { PRODUCT_CATEGORY_LABELS } from "@/lib/labels";
import {
  collectionsInRange,
  customerAcquisition,
  dailySeries,
  deliveryStats,
  grossProfit,
  inventoryMovementSeries,
  netRevenue,
  receivablesSummary,
  salesBy,
  salesInRange,
  targetAchieved,
} from "@/lib/domain/analytics";
import { AGING_LABELS, agingReport, type AgingBucket } from "@/lib/domain/invoices";
import { stockByProduct } from "@/lib/domain/inventory";
import type { ProductCategory } from "@/types/domain";
import { FleetMap } from "@/features/fleet/fleet-map";
import { useFleetRows } from "@/features/fleet/use-fleet";

function ChartBox({ height = 240, children }: { height?: number; children: React.ReactElement }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}



export function DashboardPage() {
  const db = useDbState();
  const lk = useLookups();
  const router = useRouter();
  const fleet = useFleetRows();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));

  const m = useMemo(() => {
    const now = new Date();
    const r = range.range;
    const prev = previousRange(r);
    const orders = salesInRange(db, r);
    const prevOrders = salesInRange(db, prev);
    // Only compare periods when the previous one is fully covered by recorded history.
    const firstSale = db.orders.reduce((min, o) => (o.orderDate < min ? o.orderDate : min), new Date().toISOString());
    const comparable = new Date(firstSale) <= prev.from;
    const today = { from: startOfDay(now), to: endOfDay(now) };
    const mtd = { from: startOfMonth(now), to: endOfDay(now) };
    const todayOrders = salesInRange(db, today);
    const gp = grossProfit(orders);
    const prevGp = grossProfit(prevOrders);
    const deliveries = deliveryStats(db, r);
    const pendingDeliveries = db.deliveries.filter((d) => ["pending", "assigned", "loaded", "out_for_delivery"].includes(d.status)).length;
    const receivables = receivablesSummary(db, now);
    const cashToday = collectionsInRange(db, today).filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0);
    const whStock = stockByProduct(db, { locationType: "warehouse" }, now, 30);
    const lowStock = db.products.filter((p) => p.status === "active" && (whStock.get(p.id)?.available ?? 0) < p.minStockLevel).length;
    const expiringBatches = new Set(
      db.balances
        .filter((b) => b.condition === "saleable" && b.quantity > 0)
        .map((b) => b.batchId)
        .filter((id) => {
          const batch = lk.batches.get(id)!;
          const days = (new Date(`${batch.expiresOn}T00:00:00`).getTime() - startOfDay(now).getTime()) / 86_400_000;
          return days >= 0 && days <= Math.max(...db.settings.expiryThresholdsDays);
        }),
    );
    const expiringProducts = new Set([...expiringBatches].map((id) => lk.batches.get(id)!.productId)).size;
    const series = dailySeries(db, r);
    const byVehicle = salesBy(db, orders, "vehicle");
    const byRep = salesBy(db, orders, "sales_rep");
    const byCategory = foldOther(
      salesBy(db, orders, "category").map((g) => ({ ...g, label: PRODUCT_CATEGORY_LABELS[g.key as ProductCategory] ?? g.label })),
      ["revenue", "gross", "orders", "quantity", "profit"],
    );
    const byProduct = salesBy(db, orders, "product").slice(0, 6);
    const cash = orders.filter((o) => o.paymentMethod === "cash").reduce((s, o) => s + o.total, 0);
    const credit = orders.filter((o) => o.paymentMethod === "credit").reduce((s, o) => s + o.total, 0);
    const other = orders.reduce((s, o) => s + o.total, 0) - cash - credit;
    const monthKey = mtd.from.toISOString();
    const targets = db.targets
      .filter((t) => t.scope === "sales_rep" && t.period === "monthly" && new Date(`${t.periodStart}T00:00:00`).toISOString() === monthKey)
      .map((t) => ({ label: lk.employees.get(t.scopeId)?.name.split(" ")[0] ?? "Rep", target: t.amount, achieved: targetAchieved(db, t) }))
      .sort((a, b) => b.achieved - a.achieved);
    const aging = agingReport(db, now);
    return {
      orders,
      revenue: netRevenue(orders),
      prevRevenue: netRevenue(prevOrders),
      comparable,
      todayRevenue: netRevenue(todayOrders),
      todayOrders: todayOrders.length,
      mtdRevenue: netRevenue(salesInRange(db, mtd)),
      gp,
      prevGp,
      deliveries,
      pendingDeliveries,
      receivables,
      cashToday,
      lowStock,
      expiringProducts,
      series,
      byVehicle,
      byRep,
      byCategory,
      byProduct,
      paymentMix: [
        { label: "Cash", value: cash },
        { label: "Credit", value: credit },
        { label: "Card / transfer", value: other },
      ],
      targets,
      aging: (Object.keys(aging) as AgingBucket[]).map((k) => ({ key: k, label: AGING_LABELS[k], value: aging[k] })),
      acquisition: customerAcquisition(db, r),
      movement: inventoryMovementSeries(db, r),
      activeCustomers: db.customers.filter((c) => c.status === "active").length,
      newCustomers: db.customers.filter((c) => new Date(c.createdAt) >= r.from && new Date(c.createdAt) <= r.to).length,
    };
  }, [db, lk, range]);

  const activeVans = fleet.filter((f) => !["offline", "idle"].includes(f.status)).length;
  const recent = useMemo(() => [...db.orders].filter((o) => o.status !== "draft").sort((a, b) => b.orderDate.localeCompare(a.orderDate)).slice(0, 7), [db.orders]);
  const approvals = useMemo(
    () => [
      ...db.returns.filter((r) => r.status === "pending").map((r) => ({ id: r.id, kind: "Return", title: r.returnNumber, sub: lk.customers.get(r.customerId)?.businessName, href: "/returns", at: r.createdAt })),
      ...db.settlements.filter((s) => s.status === "submitted" || s.status === "under_review").map((s) => ({ id: s.id, kind: "Settlement", title: s.number, sub: lk.vehicles.get(s.vehicleId)?.name, href: `/settlements/${s.id}`, at: s.updatedAt })),
      ...db.orders.filter((o) => o.status === "draft").map((o) => ({ id: o.id, kind: "Draft order", title: o.orderNumber, sub: lk.customers.get(o.customerId)?.businessName, href: `/sales/orders/${o.id}`, at: o.createdAt })),
    ].sort((a, b) => b.at.localeCompare(a.at)),
    [db, lk],
  );
  const alerts = db.notifications.filter((n) => n.severity !== "info").slice(0, 6);
  const mapVehicles = fleet.map((f) => ({ id: f.vehicle.id, label: f.vehicle.name, position: f.position, heading: f.sim?.heading ?? 0, status: f.status }));
  const rangeLabel = range.preset === "custom" ? "selected period" : range.preset === "today" ? "today" : "period";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Executive dashboard"
        description="Sales, fleet, inventory and receivables — calculated live from operational records."
        actions={<DateRangeFilter value={range} onChange={setRange} />}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Today's revenue" value={formatMoney(m.todayRevenue, { compact: true })} hint={`${m.todayOrders} orders · excl. VAT`} icon={Banknote} tone="success" href="/reports?report=daily_sales" />
        <StatCard label="Month-to-date revenue" value={formatMoney(m.mtdRevenue, { compact: true })} hint="excl. VAT" icon={TrendingUp} href="/reports?report=monthly_sales" />
        <StatCard label={`Gross profit (${rangeLabel})`} value={formatMoney(m.gp.profit, { compact: true })} delta={m.comparable && m.prevGp.profit > 0 ? (m.gp.profit - m.prevGp.profit) / m.prevGp.profit : null} hint={`${formatPercent(m.gp.margin)} margin`} icon={Coins} tone="success" href="/reports?report=gross_profit" />
        <StatCard label={`Sales orders (${rangeLabel})`} value={formatNumber(m.orders.length)} delta={m.comparable && m.prevRevenue > 0 ? (m.revenue - m.prevRevenue) / m.prevRevenue : null} hint={formatMoney(m.revenue, { compact: true })} icon={ShoppingCart} href="/sales/orders" />
        <StatCard label="Active sales vans" value={`${activeVans} / ${db.vehicles.filter((v) => v.active).length}`} hint="simulated GPS" icon={Truck} tone="info" href="/fleet/live" />
        <StatCard label={`Completed deliveries`} value={formatNumber(m.deliveries.completed)} hint={`${formatPercent(m.deliveries.completionRate)} success rate`} icon={PackageCheck} tone="success" href="/deliveries?status=delivered" />
        <StatCard label="Pending deliveries" value={formatNumber(m.pendingDeliveries)} hint="pending → out for delivery" icon={Clock} tone="warning" href="/deliveries?status=open" />
        <StatCard label="Active customers" value={formatNumber(m.activeCustomers)} hint={`+${m.newCustomers} new in ${rangeLabel}`} icon={Users} href="/customers" />
        <StatCard label="Outstanding receivables" value={formatMoney(m.receivables.total, { compact: true })} hint={`${formatMoney(m.receivables.overdue, { compact: true })} overdue`} icon={Wallet} tone="danger" href="/payments" />
        <StatCard label="Cash collected today" value={formatMoney(m.cashToday, { compact: true })} hint="cash receipts" icon={Banknote} href="/payments?tab=collections" />
        <StatCard label="Low-stock products" value={formatNumber(m.lowStock)} hint="below warehouse minimum" icon={PackageX} tone="warning" href="/inventory/warehouse?filter=low" />
        <StatCard label="Expiring products" value={formatNumber(m.expiringProducts)} hint={`within ${Math.max(...db.settings.expiryThresholdsDays)} days`} icon={CalendarClock} tone="warning" href="/inventory/batches?filter=expiring" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Revenue trend"
          description="Net revenue and gross profit per day (AED, excl. VAT)"
          actions={<ChartLegend items={[{ label: "Net revenue", color: CHART_COLORS[0] }, { label: "Gross profit", color: CHART_COLORS[1] }]} />}
        >
          <ChartBox height={260}>
            <AreaChart data={m.series} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_COLORS[0]} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={CHART_COLORS[0]} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} minTickGap={24} />
              <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
              <Tooltip content={<ChartTooltip />} />
              <Area type="monotone" dataKey="revenue" name="Net revenue" stroke={CHART_COLORS[0]} strokeWidth={2} fill="url(#rev)" />
              <Area type="monotone" dataKey="profit" name="Gross profit" stroke={CHART_COLORS[1]} strokeWidth={2} fill="transparent" />
            </AreaChart>
          </ChartBox>
        </Panel>
        <Panel
          title={
            <span className="flex items-center gap-2">
              Live fleet <SimulatedBadge />
            </span>
          }
          actions={
            <Button size="xs" variant="ghost" render={<Link href="/fleet/live" />}>
              Open <ArrowRight />
            </Button>
          }
          bodyClassName="p-0"
        >
          <FleetMap vehicles={mapVehicles} height={232} fitKey="dash" showModeToggle={false} interactive={false} onSelect={(id) => router.push(`/fleet/live?vehicle=${id}`)} />
          <div className="grid grid-cols-3 divide-x border-t text-center text-xs">
            {(["on_delivery", "at_customer", "idle"] as const).map((s) => (
              <div key={s} className="py-2">
                <div className="text-base font-semibold">{fleet.filter((f) => f.status === s || (s === "on_delivery" && ["active", "returning"].includes(f.status))).length}</div>
                <div className="text-muted-foreground">{s === "on_delivery" ? "Moving" : s === "at_customer" ? "At customer" : "Idle"}</div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Panel
          title="Sales vs monthly targets"
          description="Net revenue achieved by representative this month"
          actions={<ChartLegend items={[{ label: "Achieved", color: CHART_COLORS[0] }, { label: "Target", color: OTHER_COLOR }]} />}
        >
          <ChartBox>
            <BarChart data={m.targets} margin={{ left: 0, right: 4, top: 8 }} barGap={2}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} interval={0} fontSize={10} />
              <YAxis {...axisProps} tickFormatter={moneyTick} width={48} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
              <Bar dataKey="achieved" name="Achieved" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar dataKey="target" name="Target" fill={OTHER_COLOR} radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ChartBox>
        </Panel>
        <Panel title="Sales by vehicle" description="Net revenue per van in the selected period">
          <ChartBox>
            <BarChart data={m.byVehicle} margin={{ left: 0, right: 4, top: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} interval={0} fontSize={10} tickFormatter={(v: string) => v.replace("Warehouse dispatch", "WH")} />
              <YAxis {...axisProps} tickFormatter={moneyTick} width={48} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
              <Bar dataKey="revenue" name="Net revenue" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ChartBox>
        </Panel>
        <Panel title="Sales by representative" description="Net revenue, ranked">
          <ChartBox>
            <BarChart data={m.byRep} layout="vertical" margin={{ left: 8, right: 12, top: 4 }}>
              <CartesianGrid {...gridProps} horizontal={false} vertical />
              <XAxis type="number" {...axisProps} tickFormatter={moneyTick} />
              <YAxis type="category" dataKey="label" {...axisProps} width={96} fontSize={10} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
              <Bar dataKey="revenue" name="Net revenue" fill={CHART_COLORS[0]} radius={[0, 4, 4, 0]} maxBarSize={14} />
            </BarChart>
          </ChartBox>
        </Panel>
        <Panel title="Sales by product category" description="Share of net revenue">
          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <div className="h-48 w-48 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip content={<ChartTooltip />} />
                  <Pie data={m.byCategory} dataKey="revenue" nameKey="label" innerRadius={52} outerRadius={84} paddingAngle={1.5} stroke="var(--card)" strokeWidth={2}>
                    {m.byCategory.map((c, i) => (
                      <Cell key={c.key} fill={c.label === "Other" ? OTHER_COLOR : CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="w-full space-y-1.5 text-xs">
              {m.byCategory.map((c, i) => (
                <li key={c.key} className="flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ background: c.label === "Other" ? OTHER_COLOR : CHART_COLORS[i] }} />
                  <span className="flex-1 truncate">{c.label}</span>
                  <span className="tabular font-medium">{formatMoney(c.revenue, { compact: true })}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
        <Panel title="Cash vs credit sales" description="Gross sales value by payment type">
          <div className="space-y-4">
            {m.paymentMix.map((p, i) => {
              const total = m.paymentMix.reduce((s, x) => s + x.value, 0) || 1;
              return (
                <div key={p.label}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: CHART_COLORS[i] }} /> {p.label}
                    </span>
                    <span className="tabular">
                      <span className="font-semibold">{formatMoney(p.value, { compact: true })}</span>
                      <span className="text-muted-foreground"> · {formatPercent(p.value / total)}</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${(p.value / total) * 100}%`, background: CHART_COLORS[i] }} />
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">Credit sales feed receivables; cash is reconciled in daily settlements.</p>
          </div>
        </Panel>
        <Panel title="Delivery completion" description="Closed deliveries scheduled in the period">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-4xl font-semibold tracking-tight">{formatPercent(m.deliveries.completionRate, 0)}</div>
              <p className="text-xs text-muted-foreground">completed of closed deliveries</p>
            </div>
            <div className="flex-1 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-600" /> Delivered
                </span>
                <span className="font-semibold">{m.deliveries.completed}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 text-red-600" /> Failed / returned
                </span>
                <span className="font-semibold">{m.deliveries.failed}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Clock className="size-3.5 text-amber-600" /> In progress
                </span>
                <span className="font-semibold">{m.deliveries.pending}</span>
              </div>
              <div className="flex items-center justify-between border-t pt-2">
                <span>On-time rate</span>
                <span className="font-semibold">{formatPercent(m.deliveries.onTimeRate, 0)}</span>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Customer acquisition" description="New customers per day">
          <ChartBox height={200}>
            <BarChart data={m.acquisition} margin={{ left: -16, right: 4, top: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} minTickGap={24} />
              <YAxis {...axisProps} allowDecimals={false} width={40} />
              <Tooltip content={<ChartTooltip money={false} />} cursor={{ fill: "var(--muted)" }} />
              <Bar dataKey="customers" name="New customers" fill={CHART_COLORS[3]} radius={[4, 4, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ChartBox>
        </Panel>
        <Panel
          title="Inventory movement"
          description="Units per day"
          actions={
            <ChartLegend
              items={[
                { label: "Received", color: CHART_COLORS[1] },
                { label: "Sold", color: CHART_COLORS[0] },
                { label: "Van loads", color: CHART_COLORS[2] },
              ]}
            />
          }
        >
          <ChartBox height={200}>
            <LineChart data={m.movement} margin={{ left: -8, right: 4, top: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} minTickGap={24} />
              <YAxis {...axisProps} width={44} />
              <Tooltip content={<ChartTooltip money={false} />} />
              <Line type="monotone" dataKey="inbound" name="Received" stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="outbound" name="Sold" stroke={CHART_COLORS[0]} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="loaded" name="Van loads" stroke={CHART_COLORS[2]} strokeWidth={2} dot={false} />
            </LineChart>
          </ChartBox>
        </Panel>
        <Panel
          title="Outstanding payments"
          description="Receivables aging (AED)"
          actions={
            <Button size="xs" variant="ghost" render={<Link href="/payments" />}>
              AR <ArrowRight />
            </Button>
          }
        >
          <ChartBox height={200}>
            <BarChart data={m.aging} margin={{ left: 0, right: 4, top: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} interval={0} fontSize={10} />
              <YAxis {...axisProps} tickFormatter={moneyTick} width={48} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
              <Bar dataKey="value" name="Outstanding" fill={CHART_COLORS[2]} radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ChartBox>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Recent transactions"
          actions={
            <Button size="xs" variant="ghost" render={<Link href="/sales/orders" />}>
              All orders <ArrowRight />
            </Button>
          }
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Order</th>
                  <th className="px-4 py-2 font-medium">Customer</th>
                  <th className="hidden px-4 py-2 font-medium md:table-cell">Van</th>
                  <th className="px-4 py-2 font-medium">Payment</th>
                  <th className="px-4 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((o) => (
                  <tr key={o.id} className="cursor-pointer border-t hover:bg-muted/40" onClick={() => router.push(`/sales/orders/${o.id}`)}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{o.orderNumber}</div>
                      <div className="text-xs text-muted-foreground">{fmtRelative(o.orderDate)}</div>
                    </td>
                    <td className="max-w-56 truncate px-4 py-2.5">{lk.customers.get(o.customerId)?.businessName}</td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">{lk.vehicles.get(o.vehicleId ?? "")?.name ?? "—"}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={o.status === "cancelled" ? "cancelled" : o.paymentStatus} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={o.total} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Top-performing representatives" description="Net revenue in period">
          <ol className="space-y-3">
            {m.byRep.slice(0, 5).map((r, i) => (
              <li key={r.key} className="flex items-center gap-3">
                <span className="w-4 text-xs font-semibold text-muted-foreground">{i + 1}</span>
                <PersonAvatar name={r.label} size={30} />
                <div className="min-w-0 flex-1">
                  <Link href={`/employees/${r.key}`} className="block truncate text-sm font-medium hover:underline">
                    {r.label}
                  </Link>
                  <ProgressBar value={m.byRep[0] ? r.revenue / m.byRep[0].revenue : 0} className="mt-1" />
                </div>
                <span className="tabular text-sm font-semibold">{formatMoney(r.revenue, { compact: true })}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Best-selling products" description="By net revenue in period">
          <ul className="space-y-3">
            {m.byProduct.map((p) => {
              const prod = lk.products.get(p.key);
              return (
                <li key={p.key} className="flex items-center gap-3">
                  {prod && <ProductThumb name={prod.name} category={prod.category} imageUrl={prod.imageUrl} size={32} />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.label}</p>
                    <p className="text-xs text-muted-foreground">{formatNumber(p.quantity)} units sold</p>
                  </div>
                  <span className="tabular text-sm font-semibold">{formatMoney(p.revenue, { compact: true })}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="Pending approvals" description={`${approvals.length} items awaiting action`}>
          <ul className="divide-y">
            {approvals.slice(0, 6).map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="flex items-center gap-3 py-2 hover:opacity-80">
                  <span className="w-20 shrink-0 text-[11px] font-medium text-muted-foreground uppercase">{a.kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.sub}</span>
                  </span>
                  <ArrowRight className="size-3.5 text-muted-foreground" />
                </Link>
              </li>
            ))}
            {!approvals.length && <li className="py-6 text-center text-sm text-muted-foreground">Nothing waiting for approval.</li>}
          </ul>
        </Panel>
        <Panel
          title="Operational alerts"
          actions={
            <Button size="xs" variant="ghost" render={<Link href="/notifications" />}>
              All <ArrowRight />
            </Button>
          }
        >
          <ul className="space-y-2.5">
            {alerts.map((a) => (
              <li key={a.id}>
                <Link href={a.href ?? "/notifications"} className="flex gap-2.5 rounded-lg p-1.5 hover:bg-muted/60">
                  <AlertTriangle className={a.severity === "critical" ? "mt-0.5 size-4 shrink-0 text-red-600" : "mt-0.5 size-4 shrink-0 text-amber-600"} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{a.title}</span>
                    <span className="line-clamp-1 block text-xs text-muted-foreground">{a.message}</span>
                  </span>
                </Link>
              </li>
            ))}
            {!alerts.length && <li className="py-6 text-center text-sm text-muted-foreground">No warnings right now.</li>}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
