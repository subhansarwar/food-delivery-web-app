"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { endOfDay, endOfMonth, startOfDay, startOfMonth } from "date-fns";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Mail, Pencil, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { DetailList, Panel, PersonAvatar, ProgressBar } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { axisProps, ChartTooltip, gridProps, moneyTick } from "@/components/shared/charts";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { dailySeries, deliveryStats, netRevenue, salesInRange, targetAchieved } from "@/lib/domain/analytics";
import { fmtDate, fmtTime, inRange, toISODate } from "@/lib/dates";
import { formatMoney, formatPercent } from "@/lib/money";
import { ROLE_LABELS } from "@/lib/labels";
import { EmployeeFormDialog } from "./employees-page";

export function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));
  const [edit, setEdit] = useState(false);
  const e = lk.employees.get(id);

  const m = useMemo(() => {
    if (!e) return null;
    const now = new Date();
    const mine = (os: typeof db.orders) => os.filter((o) => o.salesRepId === id);
    const orders = mine(salesInRange(db, range.range));
    const today = netRevenue(mine(salesInRange(db, { from: startOfDay(now), to: endOfDay(now) })));
    const month = netRevenue(mine(salesInRange(db, { from: startOfMonth(now), to: endOfMonth(now) })));
    const target = db.targets.find((t) => t.scope === "sales_rep" && t.scopeId === id && t.period === "monthly" && t.periodStart === toISODate(startOfMonth(now)));
    const visits = db.visits.filter((v) => v.salesRepId === id && inRange(v.scheduledAt, range.range));
    const collections = db.payments.filter((p) => p.collectedBy === id && p.status === "completed" && inRange(p.receivedAt, range.range));
    const returns = db.returns.filter((r) => inRange(r.createdAt, range.range) && r.vehicleId && lk.vehicles.get(r.vehicleId)?.salesRepId === id);
    const dstats = deliveryStats({ ...db, deliveries: db.deliveries.filter((d) => d.driverId === id) }, range.range);
    const shifts = [...new Set(visits.filter((v) => v.checkInAt).map((v) => v.checkInAt!.slice(0, 10)))]
      .sort()
      .reverse()
      .slice(0, 10)
      .map((day) => {
        const dv = visits.filter((v) => v.checkInAt?.slice(0, 10) === day);
        const ins = dv.map((v) => v.checkInAt!).sort();
        const outs = dv.map((v) => v.checkOutAt).filter(Boolean).sort() as string[];
        return { day, start: ins[0], end: outs[outs.length - 1], visits: dv.filter((v) => v.status === "completed").length };
      });
    return { orders, today, month, target, achieved: target ? targetAchieved(db, target) : month, visits, collections, returns, dstats, shifts, series: dailySeries({ ...db, orders }, range.range) };
  }, [db, id, e, range, lk]);

  if (!e || !m) return <EmptyState title="Employee not found" action={<Button render={<Link href="/employees" />}>Back</Button>} />;
  const isRep = e.role === "sales_rep";
  const completedVisits = m.visits.filter((v) => v.status === "completed").length;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/employees", label: "Employees" }}
        title={<span className="flex items-center gap-3"><PersonAvatar name={e.name} photoUrl={e.photoUrl} size={40} /> {e.name}</span>}
        badge={<StatusBadge status={e.status} />}
        description={`${e.code} · ${ROLE_LABELS[e.role]} · joined ${fmtDate(e.joinedOn)}`}
        actions={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            {can("employees.manage") && <Button variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit</Button>}
          </>
        }
      />
      {isRep && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <StatCard label="Sales today" value={formatMoney(m.today, { compact: true })} />
          <StatCard label="Sales this month" value={formatMoney(m.month, { compact: true })} />
          <StatCard label="Monthly target" value={m.target ? formatMoney(m.target.amount, { compact: true }) : "—"} />
          <StatCard label="Achievement" value={m.target ? formatPercent(m.achieved / m.target.amount, 0) : "—"} tone={m.target && m.achieved >= m.target.amount ? "success" : "warning"} />
          <StatCard label="Visits completed" value={`${completedVisits}/${m.visits.length}`} hint="in period" />
          <StatCard label="Delivery completion" value={formatPercent(m.dstats.completionRate, 0)} hint={`${m.dstats.completed} delivered`} />
          <StatCard label="Collections" value={formatMoney(m.collections.reduce((s, p) => s + p.amount, 0), { compact: true })} hint={`${m.collections.length} receipts`} />
          <StatCard label="Returns" value={m.returns.length} hint={`${m.returns.reduce((s, r) => s + r.quantity, 0)} units`} />
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Profile">
          <DetailList
            columns={1}
            items={[
              { label: "Phone", value: <a className="inline-flex items-center gap-1 hover:underline" href={`tel:${e.phone}`}><Phone className="size-3" /> {e.phone}</a> },
              { label: "Email", value: <a className="inline-flex items-center gap-1 hover:underline" href={`mailto:${e.email}`}><Mail className="size-3" /> {e.email}</a> },
              { label: "Territory", value: lk.territories.get(e.territoryId ?? "")?.name ?? "—" },
              { label: "Assigned vehicle", value: e.vehicleId ? <Link className="hover:underline" href={`/fleet/${e.vehicleId}`}>{lk.vehicles.get(e.vehicleId)?.name}</Link> : "—" },
              { label: "Assigned customers", value: isRep ? <Link className="hover:underline" href={`/customers?rep=${e.id}`}>{db.customers.filter((c) => c.salesRepId === e.id).length} customers</Link> : "—" },
            ]}
          />
          {isRep && m.target && (
            <div className="mt-5">
              <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">Monthly target progress</span><span className="font-medium">{formatMoney(m.achieved, { compact: true })} / {formatMoney(m.target.amount, { compact: true })}</span></div>
              <ProgressBar value={m.achieved / m.target.amount} tone={m.achieved >= m.target.amount ? "brand" : "warning"} />
            </div>
          )}
        </Panel>
        <Panel title="Daily net sales" className="xl:col-span-2">
          {isRep ? (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.series} margin={{ left: 0, right: 8, top: 8 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} minTickGap={20} />
                  <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
                  <Bar dataKey="revenue" name="Net sales" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="Sales metrics apply to sales representatives" className="py-8" />
          )}
        </Panel>
      </div>
      {isRep && (
        <Panel title="Shift records" description="Derived from first check-in and last check-out of customer visits" bodyClassName="p-0">
          {m.shifts.length ? (
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">First check-in</th><th className="px-4 py-2 font-medium">Last check-out</th><th className="px-4 py-2 text-right font-medium">Visits completed</th></tr></thead>
              <tbody>
                {m.shifts.map((s) => (
                  <tr key={s.day} className="border-t"><td className="px-4 py-2">{fmtDate(s.day)}</td><td className="px-4 py-2">{fmtTime(s.start)}</td><td className="px-4 py-2">{fmtTime(s.end)}</td><td className="px-4 py-2 text-right">{s.visits}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No shift activity in this period" className="py-8" />
          )}
        </Panel>
      )}
      <EmployeeFormDialog open={edit} onOpenChange={setEdit} employee={e} />
    </div>
  );
}
