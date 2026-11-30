"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, Clock, KanbanSquare, PackageCheck, PackageX, Rows3, Truck } from "lucide-react";
import type { Delivery } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { Money } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { DELIVERY_PIPELINE, DELIVERY_TRANSITIONS, dispatchDelivery, updateDeliveryStatus } from "@/lib/domain/deliveries";
import { fmtDateTime, fmtTime, inRange } from "@/lib/dates";
import { statusLabel } from "@/lib/labels";
import { exportRows, stamp } from "@/lib/excel";
import { cn } from "@/lib/utils";
import { AssignDeliveryDialog, CompleteDeliveryDialog } from "./delivery-dialogs";

const OPEN = ["pending", "assigned", "loaded", "out_for_delivery"];

export function DeliveriesPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const params = useSearchParams();
  const [view, setView] = useState<"board" | "table">("board");
  const initialStatus = params.get("status") ?? "";
  const [status, setStatus] = useState(initialStatus === "open" ? "" : initialStatus);
  const [onlyOpen, setOnlyOpen] = useState(initialStatus === "open");
  const [vehicle, setVehicle] = useState("");
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("7d"));
  const [assignFor, setAssignFor] = useState<Delivery | null>(null);
  const [completeFor, setCompleteFor] = useState<Delivery | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const move = useCommand((d, ctx, input: { id: string; status: Delivery["status"] }) => (input.status === "out_for_delivery" ? dispatchDelivery(d, ctx, input.id) : updateDeliveryStatus(d, ctx, input.id, input.status)), {
    rpc: "update_delivery_status",
    success: (x) => `${x.deliveryNumber} → ${statusLabel(x.status)}`,
  });

  const rows = useMemo(
    () =>
      db.deliveries
        .filter((d) => (OPEN.includes(d.status) || inRange(d.scheduledFor, { from: range.range.from, to: new Date(range.range.to.getTime() + 7 * 86400000) })) && (!status || d.status === status) && (!onlyOpen || OPEN.includes(d.status)) && (!vehicle || d.vehicleId === vehicle))
        .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor)),
    [db.deliveries, range, status, onlyOpen, vehicle],
  );
  const count = (s: string[]) => db.deliveries.filter((d) => s.includes(d.status)).length;
  const orderTotal = (d: Delivery) => lk.orders.get(d.orderId)?.total ?? 0;

  const onDrop = (target: Delivery["status"]) => {
    const d = db.deliveries.find((x) => x.id === dragging);
    setDragging(null);
    if (!d || d.status === target) return;
    if (target === "delivered" || target === "partially_delivered") {
      if (["assigned", "loaded", "out_for_delivery"].includes(d.status)) setCompleteFor(d);
      return;
    }
    if (target === "assigned" && (d.status === "pending" || d.status === "failed")) return setAssignFor(d);
    if (target === "out_for_delivery" || DELIVERY_TRANSITIONS[d.status].includes(target)) move.mutate({ id: d.id, status: target });
    else move.mutate({ id: d.id, status: target }); // domain rejects invalid transitions with a clear message
  };

  const columns = useMemo<ColumnDef<Delivery, unknown>[]>(
    () => [
      { accessorKey: "deliveryNumber", header: "Delivery", cell: ({ row }) => <Link href={`/deliveries/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{row.original.deliveryNumber}</Link> },
      { id: "order", header: "Order", accessorFn: (d) => lk.orders.get(d.orderId)?.orderNumber ?? "" },
      { id: "customer", header: "Customer", accessorFn: (d) => lk.customers.get(d.customerId)?.businessName ?? "", cell: ({ row, getValue }) => <div className="max-w-56"><div className="truncate">{String(getValue())}</div><div className="truncate text-xs text-muted-foreground">{lk.customers.get(row.original.customerId)?.address.area}</div></div> },
      { accessorKey: "scheduledFor", header: "Scheduled", cell: ({ row }) => fmtDateTime(row.original.scheduledFor) },
      { id: "vehicle", header: "Vehicle / driver", accessorFn: (d) => lk.vehicles.get(d.vehicleId ?? "")?.name ?? "Unassigned", cell: ({ row, getValue }) => <div><div className={row.original.vehicleId ? "" : "text-amber-600"}>{String(getValue())}</div><div className="text-xs text-muted-foreground">{lk.employees.get(row.original.driverId ?? "")?.name}</div></div> },
      { id: "units", header: "Units", accessorFn: (d) => d.items.reduce((s, i) => s + i.orderedQty, 0), meta: { align: "right" } },
      { id: "value", header: "Value", accessorFn: orderTotal, cell: ({ getValue }) => <Money value={Number(getValue())} />, meta: { align: "right" } },
      { id: "payment", header: "Payment", accessorFn: (d) => lk.orders.get(d.orderId)?.paymentStatus ?? "", cell: ({ getValue }) => <StatusBadge status={String(getValue())} /> },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lk],
  );

  const boardColumns = DELIVERY_PIPELINE.filter((s) => s !== "partially_delivered");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery management"
        description="Pre-order and wholesale deliveries from assignment to proof of delivery. Drag cards between columns to update status."
        actions={
          <div className="flex rounded-lg border p-0.5">
            <Button size="sm" variant={view === "board" ? "secondary" : "ghost"} onClick={() => setView("board")}>
              <KanbanSquare /> Board
            </Button>
            <Button size="sm" variant={view === "table" ? "secondary" : "ghost"} onClick={() => setView("table")}>
              <Rows3 /> Table
            </Button>
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <StatCard label="Pending" value={count(["pending"])} icon={Clock} tone="warning" />
        <StatCard label="Assigned" value={count(["assigned"])} icon={Truck} tone="info" />
        <StatCard label="Loaded" value={count(["loaded"])} icon={PackageCheck} />
        <StatCard label="Out for delivery" value={count(["out_for_delivery"])} icon={Truck} tone="info" />
        <StatCard label="Completed" value={count(["delivered", "partially_delivered"])} icon={CheckCircle2} tone="success" />
        <StatCard label="Failed" value={count(["failed"])} icon={PackageX} tone="danger" />
        <StatCard label="Returned" value={count(["returned"])} icon={PackageX} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <DateRangeFilter value={range} onChange={setRange} />
        <AppSelect size="sm" className="w-36" aria-label="Vehicle" allowEmpty emptyLabel="All vehicles" value={vehicle} onChange={setVehicle} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />
        {view === "table" && <AppSelect size="sm" className="w-44" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={DELIVERY_PIPELINE.map((s) => ({ value: s, label: statusLabel(s) }))} />}
        <Button size="sm" variant={onlyOpen ? "secondary" : "outline"} onClick={() => setOnlyOpen(!onlyOpen)}>
          Open only
        </Button>
        <span className="text-xs text-muted-foreground">Open deliveries are always shown regardless of date.</span>
      </div>

      {view === "table" ? (
        <DataTable
          data={rows}
          columns={columns}
          searchText={(d) => `${d.deliveryNumber} ${lk.customers.get(d.customerId)?.businessName} ${lk.orders.get(d.orderId)?.orderNumber}`}
          onRowClick={(d) => router.push(`/deliveries/${d.id}`)}
          onExport={(list) =>
            exportRows(
              `deliveries-${stamp()}`,
              list.map((d) => ({ Delivery: d.deliveryNumber, Order: lk.orders.get(d.orderId)?.orderNumber, Customer: lk.customers.get(d.customerId)?.businessName, Area: lk.customers.get(d.customerId)?.address.area, Scheduled: d.scheduledFor, Vehicle: lk.vehicles.get(d.vehicleId ?? "")?.name ?? "", Driver: lk.employees.get(d.driverId ?? "")?.name ?? "", Status: statusLabel(d.status), Completed: d.completedAt ?? "", "Failure reason": d.failureReason ?? "" })),
              "Deliveries",
            )
          }
        />
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {boardColumns.map((col) => {
            const items = rows.filter((d) => d.status === col || (col === "delivered" && d.status === "partially_delivered"));
            return (
              <div
                key={col}
                onDragOver={(e) => can("deliveries.manage") && e.preventDefault()}
                onDrop={() => onDrop(col)}
                className={cn("flex w-64 shrink-0 flex-col rounded-xl border bg-muted/40", dragging && "border-dashed")}
              >
                <div className="flex items-center justify-between border-b px-3 py-2">
                  <StatusBadge status={col} />
                  <span className="text-xs font-medium text-muted-foreground">{items.length}</span>
                </div>
                <div className="flex max-h-[60vh] flex-1 flex-col gap-2 overflow-y-auto p-2">
                  {items.map((d) => {
                    const c = lk.customers.get(d.customerId);
                    return (
                      <div
                        key={d.id}
                        draggable={can("deliveries.manage")}
                        onDragStart={() => setDragging(d.id)}
                        onDragEnd={() => setDragging(null)}
                        className="cursor-grab rounded-lg border bg-card p-2.5 text-sm shadow-xs active:cursor-grabbing"
                      >
                        <div className="flex items-center justify-between">
                          <Link href={`/deliveries/${d.id}`} className="font-medium hover:underline">{d.deliveryNumber}</Link>
                          <span className="text-[11px] text-muted-foreground">{fmtTime(d.scheduledFor)}</span>
                        </div>
                        <p className="mt-1 truncate text-xs">{c?.businessName}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {c?.address.area} · {lk.vehicles.get(d.vehicleId ?? "")?.name ?? <span className="text-amber-600">Unassigned</span>}
                        </p>
                        <div className="mt-2 flex items-center justify-between">
                          <Money value={orderTotal(d)} className="text-xs font-medium" />
                          {d.status === "partially_delivered" && <StatusBadge status="partially_delivered" dot={false} className="text-[10px]" />}
                        </div>
                        {can("deliveries.manage") && (
                          <div className="mt-2 flex gap-1">
                            {(d.status === "pending" || d.status === "failed") && <Button size="xs" variant="outline" onClick={() => setAssignFor(d)}>Assign</Button>}
                            {d.status === "assigned" && <Button size="xs" variant="outline" onClick={() => move.mutate({ id: d.id, status: "loaded" })}>Mark loaded</Button>}
                            {(d.status === "loaded" || d.status === "assigned") && <Button size="xs" variant="outline" onClick={() => move.mutate({ id: d.id, status: "out_for_delivery" })}>Dispatch</Button>}
                            {d.status === "out_for_delivery" && <Button size="xs" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setCompleteFor(d)}>Complete</Button>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!items.length && <p className="py-6 text-center text-xs text-muted-foreground">Drop here</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <AssignDeliveryDialog delivery={assignFor} open={!!assignFor} onOpenChange={(o) => !o && setAssignFor(null)} />
      <CompleteDeliveryDialog delivery={completeFor} open={!!completeFor} onOpenChange={(o) => !o && setCompleteFor(null)} />
    </div>
  );
}
