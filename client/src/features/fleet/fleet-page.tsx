"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Radar, Truck, WifiOff, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { stockByProduct } from "@/lib/domain/inventory";
import { fmtRelative } from "@/lib/dates";
import { VEHICLE_TYPE_LABELS } from "@/lib/labels";
import { exportRows, stamp } from "@/lib/excel";
import { fromMinor } from "@/lib/money";
import { type FleetRow, useFleetRows } from "./use-fleet";
import { VehicleFormDialog } from "./vehicle-form-dialog";

export function FleetPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const rows = useFleetRows();
  const [open, setOpen] = useState(false);
  const values = useMemo(() => new Map(db.vehicles.map((v) => [v.id, [...stockByProduct(db, { location: { type: "vehicle", id: v.id } }, new Date()).values()].reduce((s, x) => s + x.value, 0)])), [db]);

  const columns = useMemo<ColumnDef<FleetRow, unknown>[]>(
    () => [
      { id: "vehicle", header: "Vehicle", accessorFn: (r) => r.vehicle.name, cell: ({ row }) => <div><Link href={`/fleet/${row.original.vehicle.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{row.original.vehicle.name}</Link><div className="font-mono text-xs text-muted-foreground">{row.original.vehicle.registrationNumber}</div></div> },
      { id: "type", header: "Type / make", accessorFn: (r) => `${VEHICLE_TYPE_LABELS[r.vehicle.type]} ${r.vehicle.make}`, cell: ({ row }) => <div><div>{VEHICLE_TYPE_LABELS[row.original.vehicle.type]}</div><div className="text-xs text-muted-foreground">{row.original.vehicle.make} {row.original.vehicle.model} · {row.original.vehicle.year}</div></div> },
      { id: "driver", header: "Driver", accessorFn: (r) => r.driverName },
      { id: "rep", header: "Sales rep", accessorFn: (r) => r.repName },
      { id: "territory", header: "Territory", accessorFn: (r) => lk.territories.get(r.vehicle.territoryId ?? "")?.name ?? "—" },
      { id: "capacity", header: "Capacity", accessorFn: (r) => r.vehicle.capacityKg, cell: ({ getValue }) => `${getValue()} kg`, meta: { align: "right" } },
      { id: "stock", header: "Stock value", accessorFn: (r) => values.get(r.vehicle.id) ?? 0, cell: ({ getValue }) => <Money value={Number(getValue())} />, meta: { align: "right" } },
      { id: "route", header: "Route today", accessorFn: (r) => r.route?.code ?? "", cell: ({ row }) => (row.original.route ? <span className="text-xs">{row.original.route.code} · {row.original.stopsDone}/{row.original.stops.length}</span> : <span className="text-xs text-muted-foreground">—</span>) },
      { id: "seen", header: "Last location", accessorFn: (r) => r.updatedAt, cell: ({ row }) => <span className="text-xs text-muted-foreground">{fmtRelative(new Date(row.original.updatedAt))}</span> },
      { id: "status", header: "Status", accessorFn: (r) => (r.vehicle.active ? r.status : "inactive"), cell: ({ row }) => <StatusBadge status={row.original.vehicle.active ? row.original.status : "inactive"} label={row.original.vehicle.active ? undefined : "Deactivated"} /> },
    ],
    [lk, values],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fleet management"
        description="Vehicles, assignments, capacity and on-board stock."
        actions={
          <>
            <Button variant="outline" render={<Link href="/fleet/live" />}><Radar /> Live map</Button>
            {can("fleet.manage") && <Button onClick={() => setOpen(true)}><Plus /> Add vehicle</Button>}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Vehicles" value={db.vehicles.length} hint={`${db.vehicles.filter((v) => v.active).length} active`} icon={Truck} />
        <StatCard label="On the road" value={rows.filter((r) => !["idle", "offline"].includes(r.status)).length} hint="simulated GPS" icon={Radar} tone="success" />
        <StatCard label="Offline" value={rows.filter((r) => r.status === "offline").length} icon={WifiOff} tone="warning" />
        <StatCard label="Stock on vans" value={<Money value={[...values.values()].reduce((s, v) => s + v, 0)} />} hint="at cost" icon={Wrench} />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        onRowClick={(r) => router.push(`/fleet/${r.vehicle.id}`)}
        searchText={(r) => `${r.vehicle.name} ${r.vehicle.registrationNumber} ${r.driverName} ${r.repName} ${r.vehicle.make}`}
        onExport={(list) => exportRows(`fleet-${stamp()}`, list.map((r) => ({ Vehicle: r.vehicle.name, Registration: r.vehicle.registrationNumber, Type: VEHICLE_TYPE_LABELS[r.vehicle.type], Make: r.vehicle.make, Model: r.vehicle.model, Year: r.vehicle.year, Driver: r.driverName, "Sales rep": r.repName, Territory: lk.territories.get(r.vehicle.territoryId ?? "")?.name ?? "", "Capacity (kg)": r.vehicle.capacityKg, "Stock value (AED)": fromMinor(values.get(r.vehicle.id) ?? 0), Status: r.vehicle.active ? r.status : "deactivated" })), "Fleet")}
      />
      <VehicleFormDialog open={open} onOpenChange={setOpen} onSaved={(v) => router.push(`/fleet/${v.id}`)} />
    </div>
  );
}
