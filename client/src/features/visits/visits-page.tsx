"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarPlus, CheckCircle2, Clock, LogIn, LogOut, MapPinned, Timer, XCircle } from "lucide-react";
import type { CustomerVisit } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { StatusBadge } from "@/components/shared/status-badge";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { Money } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { checkInVisit, checkOutVisit, missVisit, scheduleVisit, visitOutcome } from "@/lib/domain/routes";
import { fmtDateTime, fmtTime, inRange } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { addDays, format } from "date-fns";

const minutes = (v: CustomerVisit) => (v.checkInAt && v.checkOutAt ? Math.round((new Date(v.checkOutAt).getTime() - new Date(v.checkInAt).getTime()) / 60000) : undefined);

export function VisitsPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("today"));
  const [rep, setRep] = useState("");
  const [customer, setCustomer] = useState("");
  const [territory, setTerritory] = useState("");
  const [status, setStatus] = useState("");
  const [checkout, setCheckout] = useState<CustomerVisit | null>(null);
  const [notes, setNotes] = useState("");
  const [follow, setFollow] = useState(false);
  const [missing, setMissing] = useState<CustomerVisit | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [sched, setSched] = useState({ customerId: "", salesRepId: "", at: format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"), notes: "" });

  const rows = useMemo(
    () =>
      db.visits
        .filter((v) => inRange(v.scheduledAt, range.range) && (!rep || v.salesRepId === rep) && (!customer || v.customerId === customer) && (!territory || lk.customers.get(v.customerId)?.territoryId === territory) && (!status || v.status === status))
        .map((v) => ({ ...v, outcome: visitOutcome(db, v), minutes: minutes(v) }))
        .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)),
    [db, range, rep, customer, territory, status, lk],
  );
  type Row = (typeof rows)[number];

  const checkIn = useCommand((d, ctx, id: string) => checkInVisit(d, ctx, id), { rpc: "check_in_visit", success: "Checked in" });
  const checkOut = useCommand((d, ctx) => checkOutVisit(d, ctx, checkout!.id, { notes: notes || undefined, followUpRequired: follow }), { rpc: "check_out_visit", success: "Visit completed", onSuccess: () => setCheckout(null) });
  const miss = useCommand((d, ctx, reason: string) => missVisit(d, ctx, missing!.id, reason), { rpc: "miss_visit", success: "Visit marked as missed", onSuccess: () => setMissing(null) });
  const schedule = useCommand((d, ctx) => scheduleVisit(d, ctx, { customerId: sched.customerId, salesRepId: sched.salesRepId, scheduledAt: new Date(sched.at).toISOString(), notes: sched.notes || undefined }), { rpc: "schedule_visit", success: "Visit scheduled", onSuccess: () => setScheduling(false) });

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { accessorKey: "scheduledAt", header: "Scheduled", cell: ({ row }) => <span className="whitespace-nowrap">{fmtDateTime(row.original.scheduledAt)}</span> },
      { id: "customer", header: "Customer", accessorFn: (v) => lk.customers.get(v.customerId)?.businessName ?? "", cell: ({ row, getValue }) => <div><Link href={`/customers/${row.original.customerId}?tab=visits`} className="font-medium hover:underline">{String(getValue())}</Link><div className="text-xs text-muted-foreground">{lk.customers.get(row.original.customerId)?.address.area}</div></div> },
      { id: "rep", header: "Representative", accessorFn: (v) => lk.employees.get(v.salesRepId)?.name ?? "" },
      { id: "in", header: "Check-in", accessorFn: (v) => v.checkInAt ?? "", cell: ({ row }) => fmtTime(row.original.checkInAt) },
      { id: "out", header: "Check-out", accessorFn: (v) => v.checkOutAt ?? "", cell: ({ row }) => fmtTime(row.original.checkOutAt) },
      { id: "duration", header: "Duration", accessorFn: (v) => v.minutes ?? -1, cell: ({ row }) => (row.original.minutes !== undefined ? `${row.original.minutes} min` : "—"), meta: { align: "right" } },
      { id: "sales", header: "Sales", accessorFn: (v) => v.outcome.sales, cell: ({ getValue }) => <Money value={Number(getValue())} muted={!Number(getValue())} />, meta: { align: "right" } },
      { id: "collected", header: "Collected", accessorFn: (v) => v.outcome.collected, cell: ({ getValue }) => <Money value={Number(getValue())} muted={!Number(getValue())} />, meta: { align: "right" } },
      { id: "notes", header: "Notes", accessorFn: (v) => v.notes ?? "", cell: ({ row }) => <div className="max-w-48"><span className="line-clamp-2 text-xs text-muted-foreground">{row.original.notes}</span>{row.original.followUpRequired && <StatusBadge tone="warning" label="Follow-up" className="mt-0.5" />}</div> },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      ...(can("visits.manage")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: Row } }) => (
                <div className="flex gap-1">
                  {row.original.status === "scheduled" && <Button size="icon-xs" variant="ghost" title="Check in" aria-label="Check in" onClick={() => checkIn.mutate(row.original.id)}><LogIn /></Button>}
                  {(row.original.status === "scheduled" || row.original.status === "in_progress") && (
                    <>
                      <Button size="icon-xs" variant="ghost" title="Check out" aria-label="Check out" onClick={() => { setNotes(row.original.notes ?? ""); setFollow(false); setCheckout(row.original); }}><LogOut /></Button>
                      <Button size="icon-xs" variant="ghost" title="Mark missed" aria-label="Mark missed" onClick={() => setMissing(row.original)}><XCircle /></Button>
                    </>
                  )}
                </div>
              ),
            } as ColumnDef<Row, unknown>,
          ]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lk, can],
  );

  const completed = rows.filter((v) => v.status === "completed");
  const durations = completed.map((v) => v.minutes).filter((m): m is number => m !== undefined);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer visits"
        description="Field sales activity — check-ins, outcomes and follow-ups. Visits on routes are checked in/out automatically by the GPS simulation."
        actions={can("visits.manage") && <Button onClick={() => { setSched({ customerId: "", salesRepId: "", at: format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"), notes: "" }); setScheduling(true); }}><CalendarPlus /> Schedule visit</Button>}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Assigned visits" value={rows.length} icon={MapPinned} />
        <StatCard label="Completed" value={completed.length} icon={CheckCircle2} tone="success" />
        <StatCard label="Missed" value={rows.filter((v) => v.status === "missed").length} icon={XCircle} tone="danger" />
        <StatCard label="Pending / in progress" value={rows.filter((v) => v.status === "scheduled" || v.status === "in_progress").length} icon={Clock} tone="warning" />
        <StatCard label="Avg. duration" value={durations.length ? `${Math.round(durations.reduce((s, m) => s + m, 0) / durations.length)} min` : "—"} icon={Timer} />
        <StatCard label="Sales from visits" value={formatMoney(rows.reduce((s, v) => s + v.outcome.sales, 0), { compact: true })} hint={`${formatMoney(rows.reduce((s, v) => s + v.outcome.collected, 0), { compact: true })} collected`} />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(v) => `${lk.customers.get(v.customerId)?.businessName} ${lk.employees.get(v.salesRepId)?.name} ${v.notes ?? ""}`}
        toolbar={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            <AppSelect size="sm" className="w-36" aria-label="Representative" allowEmpty emptyLabel="All reps" value={rep} onChange={setRep} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} />
            <AppSelect size="sm" className="w-40" aria-label="Territory" allowEmpty emptyLabel="All territories" value={territory} onChange={setTerritory} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />
            <div className="w-52"><EntityPicker value={customer} onChange={setCustomer} placeholder="Any customer" options={[{ value: "", label: "Any customer" }, ...db.customers.map((c) => ({ value: c.id, label: c.businessName }))]} /></div>
            <AppSelect size="sm" className="w-36" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={["scheduled", "in_progress", "completed", "missed"].map((s) => ({ value: s, label: s.replace("_", " ") }))} />
          </>
        }
        onExport={(list) => exportRows(`visits-${stamp()}`, list.map((v) => ({ Scheduled: v.scheduledAt, Customer: lk.customers.get(v.customerId)?.businessName, Representative: lk.employees.get(v.salesRepId)?.name, Status: v.status, "Check-in": v.checkInAt ?? "", "Check-out": v.checkOutAt ?? "", "Duration (min)": v.minutes ?? "", "Sales (AED)": fromMinor(v.outcome.sales), "Collected (AED)": fromMinor(v.outcome.collected), Notes: v.notes ?? "", "Follow-up": v.followUpRequired ? "Yes" : "No" })), "Visits")}
      />
      <Dialog open={!!checkout} onOpenChange={(o) => !o && setCheckout(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Check out — {lk.customers.get(checkout?.customerId ?? "")?.businessName}</DialogTitle>
            <DialogDescription>Record what happened during the visit.</DialogDescription>
          </DialogHeader>
          <Field label="Visit notes"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={follow} onCheckedChange={(v) => setFollow(!!v)} /> Follow-up required</label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCheckout(null)}>Cancel</Button>
            <Button onClick={() => checkOut.mutate(undefined)} disabled={checkOut.isPending}>Complete visit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!missing} onOpenChange={(o) => !o && setMissing(null)} title="Mark visit as missed?" reasonLabel="Reason" confirmLabel="Mark missed" destructive onConfirm={(r) => miss.mutate(r)} pending={miss.isPending} />
      <Dialog open={scheduling} onOpenChange={setScheduling}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule a customer visit</DialogTitle>
            <DialogDescription>For ad-hoc visits outside a planned route.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label="Customer" required><EntityPicker value={sched.customerId} onChange={(v) => setSched({ ...sched, customerId: v, salesRepId: sched.salesRepId || lk.customers.get(v)?.salesRepId || "" })} options={db.customers.filter((c) => c.status === "active").map((c) => ({ value: c.id, label: c.businessName, description: c.address.area }))} /></Field>
            <Field label="Representative" required><AppSelect value={sched.salesRepId} onChange={(v) => setSched({ ...sched, salesRepId: v })} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} /></Field>
            <Field label="When"><Input type="datetime-local" value={sched.at} onChange={(e) => setSched({ ...sched, at: e.target.value })} /></Field>
            <Field label="Purpose"><Input value={sched.notes} onChange={(e) => setSched({ ...sched, notes: e.target.value })} placeholder="e.g. Collect overdue payment" /></Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduling(false)}>Cancel</Button>
            <Button disabled={!sched.customerId || !sched.salesRepId || schedule.isPending} onClick={() => schedule.mutate(undefined)}>Schedule</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
