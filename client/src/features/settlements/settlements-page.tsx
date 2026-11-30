"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, ClipboardCheck, Coins, FilePlus2, Hourglass } from "lucide-react";
import type { Settlement } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { Field } from "@/components/shared/form-field";
import { Money } from "@/components/shared/misc";
import { useCan, useCurrentUser, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { generateSettlement } from "@/lib/domain/settlements";
import { fmtDate, toISODate } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { statusLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";

export function SettlementsPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const user = useCurrentUser();
  const router = useRouter();
  const params = useSearchParams();
  const ownVan = user?.role === "sales_rep" ? db.vehicles.find((v) => v.salesRepId === user.employeeId)?.id : undefined;
  const [vehicle, setVehicle] = useState(params.get("vehicle") ?? ownVan ?? "");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const [genVehicle, setGenVehicle] = useState(params.get("vehicle") ?? ownVan ?? "");
  const [genDate, setGenDate] = useState(toISODate(new Date()));

  const rows = useMemo(() => db.settlements.filter((s) => (!vehicle || s.vehicleId === vehicle) && (!status || s.status === status)).sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number)), [db.settlements, vehicle, status]);
  const [weekAgo] = useState(() => toISODate(new Date(new Date().getTime() - 7 * 86400000)));
  const pending = db.settlements.filter((s) => s.status === "submitted" || s.status === "under_review");
  const unapproved = db.settlements.filter((s) => s.status !== "approved");

  const gen = useCommand(
    (d, ctx) => {
      const v = d.vehicles.find((x) => x.id === genVehicle);
      if (!v?.salesRepId) throw new Error("This van has no assigned sales representative");
      return generateSettlement(d, ctx, { vehicleId: v.id, salesRepId: v.salesRepId, date: genDate });
    },
    { rpc: "generate_settlement", success: (s) => `${s.number} prepared for ${fmtDate(s.date)}`, onSuccess: (s) => router.push(`/settlements/${s.id}`) },
  );

  const columns = useMemo<ColumnDef<Settlement, unknown>[]>(
    () => [
      { accessorKey: "number", header: "Settlement", cell: ({ row }) => <Link href={`/settlements/${row.original.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{row.original.number}</Link> },
      { accessorKey: "date", header: "Date", cell: ({ row }) => fmtDate(row.original.date) },
      { id: "van", header: "Van", accessorFn: (s) => lk.vehicles.get(s.vehicleId)?.name ?? "" },
      { id: "rep", header: "Representative", accessorFn: (s) => lk.employees.get(s.salesRepId)?.name ?? "" },
      { accessorKey: "totalSales", header: "Sales", cell: ({ row }) => <Money value={row.original.totalSales} />, meta: { align: "right" } },
      { accessorKey: "expectedCash", header: "Expected cash", cell: ({ row }) => <Money value={row.original.expectedCash} />, meta: { align: "right" } },
      { accessorKey: "actualCash", header: "Submitted", cell: ({ row }) => <Money value={row.original.actualCash} />, meta: { align: "right" } },
      { accessorKey: "cashDiscrepancy", header: "Cash variance", cell: ({ row }) => <Money value={row.original.cashDiscrepancy} className={cn("font-medium", row.original.cashDiscrepancy === 0 ? "text-muted-foreground" : row.original.cashDiscrepancy < 0 ? "text-red-600" : "text-amber-600")} />, meta: { align: "right" } },
      { accessorKey: "stockDiscrepancyUnits", header: "Stock var.", cell: ({ row }) => <span className={row.original.stockDiscrepancyUnits ? "font-medium text-red-600" : "text-muted-foreground"}>{row.original.stockDiscrepancyUnits}</span>, meta: { align: "right" } },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    ],
    [lk],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily settlements"
        description="End-of-day van reconciliation of stock and cash. Reps submit; managers review, approve or reject with comments."
        actions={
          (can("settlements.submit") || can("settlements.approve")) && (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 /> Generate settlement
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Awaiting review" value={pending.length} hint="submitted / under review" icon={Hourglass} tone="warning" />
        <StatCard label="Approved (7 days)" value={db.settlements.filter((s) => s.status === "approved" && s.date >= weekAgo).length} icon={ClipboardCheck} tone="success" />
        <StatCard label="Open cash variance" value={formatMoney(unapproved.reduce((s, x) => s + x.cashDiscrepancy, 0))} hint="not yet approved" icon={Coins} tone="danger" />
        <StatCard label="Open stock variance" value={`${unapproved.reduce((s, x) => s + x.stockDiscrepancyUnits, 0)} units`} icon={AlertTriangle} tone="warning" />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        onRowClick={(s) => router.push(`/settlements/${s.id}`)}
        searchText={(s) => `${s.number} ${lk.vehicles.get(s.vehicleId)?.name} ${lk.employees.get(s.salesRepId)?.name}`}
        toolbar={
          <>
            <AppSelect size="sm" className="w-32" aria-label="Van" allowEmpty emptyLabel="All vans" value={vehicle} onChange={setVehicle} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />
            <AppSelect size="sm" className="w-36" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={["draft", "submitted", "under_review", "approved", "rejected"].map((s) => ({ value: s, label: statusLabel(s) }))} />
          </>
        }
        onExport={(list) =>
          exportRows(
            `settlements-${stamp()}`,
            list.map((s) => ({ Settlement: s.number, Date: s.date, Van: lk.vehicles.get(s.vehicleId)?.name, Rep: lk.employees.get(s.salesRepId)?.name, Status: s.status, "Total sales (AED)": fromMinor(s.totalSales), "Cash sales (AED)": fromMinor(s.cashSales), "Credit sales (AED)": fromMinor(s.creditSales), "Payments collected (AED)": fromMinor(s.paymentsCollected), "Cash refunds (AED)": fromMinor(s.cashRefunds), "Expected cash (AED)": fromMinor(s.expectedCash), "Actual cash (AED)": fromMinor(s.actualCash), "Cash variance (AED)": fromMinor(s.cashDiscrepancy), "Stock variance (units)": s.stockDiscrepancyUnits })),
            "Settlements",
          )
        }
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate daily settlement</DialogTitle>
            <DialogDescription>Figures are calculated from the stock ledger, sales and collections for the van and date. Re-generating a draft recalculates it.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label="Van" required>
              <AppSelect value={genVehicle} onChange={setGenVehicle} placeholder="Choose van" options={db.vehicles.filter((v) => v.salesRepId).map((v) => ({ value: v.id, label: `${v.name} · ${lk.employees.get(v.salesRepId!)?.name}` }))} />
            </Field>
            <Field label="Settlement date">
              <Input type="date" value={genDate} max={toISODate(new Date())} onChange={(e) => setGenDate(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!genVehicle || gen.isPending} onClick={() => gen.mutate(undefined)}>Generate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
