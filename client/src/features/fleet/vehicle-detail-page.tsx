"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Ban, CheckCircle2, Package, Pencil, Radar } from "lucide-react";
import { subDays } from "date-fns";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DetailList, Money, Panel, PersonAvatar } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { axisProps, ChartTooltip, gridProps, moneyTick } from "@/components/shared/charts";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { setVehicleActive } from "@/lib/domain/masterdata";
import { stockByProduct } from "@/lib/domain/inventory";
import { dailySeries, deliveryStats, netRevenue } from "@/lib/domain/analytics";
import { stopsOf } from "@/lib/domain/routes";
import { fmtDate, fmtDateTime, presetRange } from "@/lib/dates";
import { formatMoney, formatPercent } from "@/lib/money";
import { VEHICLE_TYPE_LABELS } from "@/lib/labels";
import { FleetMap } from "./fleet-map";
import { useFleetRows } from "./use-fleet";
import { VehicleFormDialog } from "./vehicle-form-dialog";

export function VehicleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const fleet = useFleetRows();
  const [edit, setEdit] = useState(false);
  const [toggle, setToggle] = useState(false);
  const v = lk.vehicles.get(id);
  const row = fleet.find((f) => f.vehicle.id === id);
  const active = useCommand((d, ctx, a: boolean) => setVehicleActive(d, ctx, id, a), { rpc: "set_vehicle_active", success: (_r, a) => (a ? "Vehicle activated" : "Vehicle deactivated"), onSuccess: () => setToggle(false) });

  const data = useMemo(() => {
    if (!v) return null;
    const range = presetRange("30d");
    const orders = db.orders.filter((o) => o.vehicleId === id && (o.status === "completed" || o.status === "confirmed")).sort((a, b) => b.orderDate.localeCompare(a.orderDate));
    const deliveries = db.deliveries.filter((d) => d.vehicleId === id).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
    const routes = db.routes.filter((r) => r.vehicleId === id).sort((a, b) => b.date.localeCompare(a.date));
    const stock = [...stockByProduct(db, { location: { type: "vehicle", id } }, new Date()).values()].sort((a, b) => b.value - a.value);
    const series = dailySeries({ ...db, orders }, range);
    const recent = orders.filter((o) => new Date(o.orderDate) >= subDays(new Date(), 30));
    const dstats = deliveryStats({ ...db, deliveries }, range);
    const routeDone = routes.filter((r) => r.date < new Date().toISOString().slice(0, 10));
    const stopRate = (() => {
      const stops = routeDone.flatMap((r) => stopsOf(db, r.id));
      return stops.length ? stops.filter((s) => s.status === "completed").length / stops.length : 0;
    })();
    return { orders, deliveries, routes, stock, series, revenue30: netRevenue(recent), orders30: recent.length, dstats, stopRate };
  }, [db, id, v]);

  if (!v || !data) return <EmptyState title="Vehicle not found" action={<Button render={<Link href="/fleet" />}>Back to fleet</Button>} />;
  const driver = lk.employees.get(v.driverId ?? "");
  const rep = lk.employees.get(v.salesRepId ?? "");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/fleet", label: "Fleet" }}
        title={`${v.name} · ${v.registrationNumber}`}
        badge={<StatusBadge status={v.active ? row?.status ?? v.status : "inactive"} label={v.active ? undefined : "Deactivated"} />}
        description={`${VEHICLE_TYPE_LABELS[v.type]} · ${v.make} ${v.model} (${v.year}) · ${v.capacityKg} kg`}
        actions={
          <>
            <Button variant="outline" render={<Link href={`/fleet/live?vehicle=${v.id}`} />}><Radar /> Track</Button>
            <Button variant="outline" render={<Link href={`/inventory/vans?vehicle=${v.id}`} />}><Package /> Van stock</Button>
            {can("fleet.manage") && (
              <>
                <Button variant="outline" onClick={() => setToggle(true)}>{v.active ? <Ban /> : <CheckCircle2 />} {v.active ? "Deactivate" : "Activate"}</Button>
                <Button onClick={() => setEdit(true)}><Pencil /> Edit / assign</Button>
              </>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Revenue (30 days)" value={formatMoney(data.revenue30, { compact: true })} hint={`${data.orders30} orders`} />
        <StatCard label="Stock on board" value={formatMoney(data.stock.reduce((s, x) => s + x.value, 0), { compact: true })} hint={`${data.stock.reduce((s, x) => s + x.saleable, 0)} units`} />
        <StatCard label="Delivery completion" value={formatPercent(data.dstats.completionRate)} hint={`${data.dstats.completed} delivered`} tone="success" />
        <StatCard label="Stop completion" value={formatPercent(data.stopRate)} hint="past routes" />
        <StatCard label="Routes" value={data.routes.length} hint="in history" />
      </div>
      <Tabs defaultValue="overview">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
          <TabsTrigger value="sales">Sales history</TabsTrigger>
          <TabsTrigger value="deliveries">Deliveries</TabsTrigger>
          <TabsTrigger value="routes">Route history</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4 grid gap-4 xl:grid-cols-3">
          <Panel title="Vehicle & assignment" className="xl:col-span-2">
            <DetailList
              items={[
                { label: "Registration", value: v.registrationNumber },
                { label: "Type", value: VEHICLE_TYPE_LABELS[v.type] },
                { label: "Home warehouse", value: lk.warehouses.get(v.homeWarehouseId)?.name },
                { label: "Territory", value: lk.territories.get(v.territoryId ?? "")?.name ?? "—" },
                { label: "Assigned route today", value: row?.route ? `${row.route.code} · ${row.route.name}` : "None" },
                { label: "Last reported", value: row ? `${row.position.lat.toFixed(4)}, ${row.position.lng.toFixed(4)} · ${fmtDateTime(new Date(row.updatedAt))}` : "—" },
              ]}
            />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[{ label: "Driver", e: driver }, { label: "Sales representative", e: rep }].map(({ label, e }) => (
                <div key={label} className="flex items-center gap-3 rounded-lg border p-3">
                  {e ? <PersonAvatar name={e.name} size={36} /> : <span className="size-9 rounded-full bg-muted" />}
                  <div>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    {e ? <Link href={`/employees/${e.id}`} className="text-sm font-medium hover:underline">{e.name}</Link> : <p className="text-sm text-muted-foreground">Unassigned</p>}
                    {e && <p className="text-xs text-muted-foreground">{e.phone}</p>}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Current location" bodyClassName="p-0">
            {row && <FleetMap vehicles={[{ id: v.id, label: v.name, position: row.position, heading: row.sim?.heading ?? 0, status: row.status }]} paths={row.sim?.path.length ? [{ id: "p", points: row.sim.path, color: "#64748b", dashed: true, opacity: 0.6 }] : []} height={260} fitKey={v.id} showModeToggle={false} />}
          </Panel>
        </TabsContent>
        <TabsContent value="inventory" className="mt-4">
          <Panel bodyClassName="p-0">
            {data.stock.length ? (
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Product</th><th className="px-4 py-2 text-right font-medium">Saleable</th><th className="px-4 py-2 text-right font-medium">Reserved</th><th className="px-4 py-2 text-right font-medium">Damaged/expired</th><th className="px-4 py-2 text-right font-medium">Value</th></tr></thead>
                <tbody>
                  {data.stock.map((s) => (
                    <tr key={s.productId} className="border-t"><td className="px-4 py-2">{lk.products.get(s.productId)?.name}</td><td className="px-4 py-2 text-right">{s.saleable}</td><td className="px-4 py-2 text-right text-muted-foreground">{s.reserved}</td><td className="px-4 py-2 text-right text-muted-foreground">{s.damaged + s.expired}</td><td className="px-4 py-2 text-right"><Money value={s.value} /></td></tr>
                  ))}
                </tbody>
              </table>
            ) : <EmptyState title="Van is empty" />}
          </Panel>
        </TabsContent>
        <TabsContent value="sales" className="mt-4">
          <Panel bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Order</th><th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Customer</th><th className="px-4 py-2 font-medium">Payment</th><th className="px-4 py-2 text-right font-medium">Total</th></tr></thead>
              <tbody>
                {data.orders.slice(0, 40).map((o) => (
                  <tr key={o.id} className="border-t"><td className="px-4 py-2"><Link href={`/sales/orders/${o.id}`} className="font-medium hover:underline">{o.orderNumber}</Link></td><td className="px-4 py-2">{fmtDateTime(o.orderDate)}</td><td className="px-4 py-2">{lk.customers.get(o.customerId)?.businessName}</td><td className="px-4 py-2"><StatusBadge status={o.paymentStatus} /></td><td className="px-4 py-2 text-right"><Money value={o.total} /></td></tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </TabsContent>
        <TabsContent value="deliveries" className="mt-4">
          <Panel bodyClassName="p-0">
            {data.deliveries.length ? (
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Delivery</th><th className="px-4 py-2 font-medium">Scheduled</th><th className="px-4 py-2 font-medium">Customer</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
                <tbody>
                  {data.deliveries.map((d) => (
                    <tr key={d.id} className="border-t"><td className="px-4 py-2"><Link href={`/deliveries/${d.id}`} className="font-medium hover:underline">{d.deliveryNumber}</Link></td><td className="px-4 py-2">{fmtDateTime(d.scheduledFor)}</td><td className="px-4 py-2">{lk.customers.get(d.customerId)?.businessName}</td><td className="px-4 py-2"><StatusBadge status={d.status} /></td></tr>
                  ))}
                </tbody>
              </table>
            ) : <EmptyState title="No deliveries" />}
          </Panel>
        </TabsContent>
        <TabsContent value="routes" className="mt-4">
          <Panel bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Route</th><th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 text-right font-medium">Stops</th><th className="px-4 py-2 text-right font-medium">Est. km (mock)</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
              <tbody>
                {data.routes.map((r) => {
                  const st = stopsOf(db, r.id);
                  return (
                    <tr key={r.id} className="border-t"><td className="px-4 py-2"><Link href={`/routes?route=${r.id}`} className="font-medium hover:underline">{r.code}</Link> <span className="text-muted-foreground">{r.name}</span></td><td className="px-4 py-2">{fmtDate(r.date)}</td><td className="px-4 py-2 text-right">{st.filter((s) => s.status === "completed").length}/{st.length}</td><td className="px-4 py-2 text-right">{r.estimatedDistanceKm}</td><td className="px-4 py-2"><StatusBadge status={r.status} /></td></tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </TabsContent>
        <TabsContent value="performance" className="mt-4">
          <Panel title="Daily net revenue (30 days)">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.series} margin={{ left: 0, right: 8, top: 8 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} minTickGap={20} />
                  <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
                  <Bar dataKey="revenue" name="Net revenue" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </TabsContent>
      </Tabs>
      <VehicleFormDialog open={edit} onOpenChange={setEdit} vehicle={v} />
      <ConfirmDialog
        open={toggle}
        onOpenChange={setToggle}
        title={v.active ? `Deactivate ${v.name}?` : `Activate ${v.name}?`}
        description={v.active ? "Deactivation requires the van to be empty and to have no open deliveries." : "The vehicle becomes available for loading, routes and sales."}
        confirmLabel={v.active ? "Deactivate" : "Activate"}
        destructive={v.active}
        pending={active.isPending}
        onConfirm={() => active.mutate(!v.active)}
      />
    </div>
  );
}
