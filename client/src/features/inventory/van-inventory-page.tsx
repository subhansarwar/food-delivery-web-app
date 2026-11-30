"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ClipboardCheck, ClipboardEdit, PackageMinus, Truck, Undo2 } from "lucide-react";
import type { InventoryMovement } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { Money, PersonAvatar, Panel } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { stockByProduct } from "@/lib/domain/inventory";
import { computeSettlementFigures } from "@/lib/domain/settlements";
import { fmtDate, toISODate } from "@/lib/dates";
import { formatMoney, formatNumber } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { VEHICLE_TYPE_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { MovementLedger } from "./movement-ledger";
import { TransferDialog } from "./transfer-dialog";
import { StockActionDialog } from "./stock-dialogs";
import { useFleetRows } from "@/features/fleet/use-fleet";

export function VanInventoryPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const params = useSearchParams();
  const fleet = useFleetRows();
  const vehicleId = params.get("vehicle") ?? db.vehicles[0].id;
  const vehicle = lk.vehicles.get(vehicleId);
  const [dialog, setDialog] = useState<"load" | "unload" | "damage" | null>(null);
  const today = toISODate(new Date());

  const vanValues = useMemo(() => new Map(db.vehicles.map((v) => [v.id, [...stockByProduct(db, { location: { type: "vehicle", id: v.id } }, new Date()).values()]])), [db]);
  const figures = useMemo(() => (vehicle?.salesRepId ? computeSettlementFigures(db, { vehicleId, salesRepId: vehicle.salesRepId, date: today }) : null), [db, vehicleId, vehicle, today]);
  const current = useMemo(() => stockByProduct(db, { location: { type: "vehicle", id: vehicleId } }, new Date()), [db, vehicleId]);

  type Row = { productId: string; name: string; sku: string; opening: number; loaded: number; sold: number; returned: number; unloaded: number; damaged: number; closing: number; reserved: number; damagedBucket: number; value: number; min: number };
  const rows: Row[] = useMemo(() => {
    const ids = new Set([...(figures?.stock.map((l) => l.productId) ?? []), ...current.keys()]);
    return [...ids]
      .map((pid) => {
        const p = lk.products.get(pid)!;
        const l = figures?.stock.find((x) => x.productId === pid);
        const c = current.get(pid);
        return {
          productId: pid,
          name: p.name,
          sku: p.sku,
          opening: l?.opening ?? c?.saleable ?? 0,
          loaded: l?.loaded ?? 0,
          sold: l?.sold ?? 0,
          returned: l?.returned ?? 0,
          unloaded: l?.unloaded ?? 0,
          damaged: l?.damaged ?? 0,
          closing: c?.saleable ?? 0,
          reserved: c?.reserved ?? 0,
          damagedBucket: (c?.damaged ?? 0) + (c?.expired ?? 0),
          value: c?.value ?? 0,
          min: p.vanMinStockLevel,
        };
      })
      .sort((a, b) => b.closing - a.closing);
  }, [figures, current, lk]);

  const sum = (k: keyof Row) => rows.reduce((s, r) => s + Number(r[k]), 0);
  const discrepancies = db.settlements.filter((s) => s.vehicleId === vehicleId && s.stockDiscrepancyUnits > 0).sort((a, b) => b.date.localeCompare(a.date));
  const ledgerFilter = useCallback((m: InventoryMovement) => m.from?.id === vehicleId || m.to?.id === vehicleId, [vehicleId]);

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { accessorKey: "name", header: "Product", cell: ({ row }) => <div><div className="font-medium">{row.original.name}</div><div className="text-xs text-muted-foreground">{row.original.sku}</div></div> },
      { accessorKey: "opening", header: "Opening", meta: { align: "right" } },
      { accessorKey: "loaded", header: "Loaded", cell: ({ row }) => <span className={row.original.loaded ? "text-emerald-600" : "text-muted-foreground"}>{row.original.loaded ? `+${row.original.loaded}` : 0}</span>, meta: { align: "right" } },
      { accessorKey: "sold", header: "Sold", cell: ({ row }) => <span className={row.original.sold ? "" : "text-muted-foreground"}>{row.original.sold ? `−${row.original.sold}` : 0}</span>, meta: { align: "right" } },
      { accessorKey: "returned", header: "Returned", meta: { align: "right" } },
      { accessorKey: "damaged", header: "Damaged", cell: ({ row }) => <span className={row.original.damaged ? "text-red-600" : "text-muted-foreground"}>{row.original.damaged}</span>, meta: { align: "right" } },
      { accessorKey: "unloaded", header: "To WH", meta: { align: "right" } },
      { accessorKey: "closing", header: "Closing", cell: ({ row }) => <span className={cn("font-semibold", row.original.closing < row.original.min && "text-amber-600")}>{row.original.closing}</span>, meta: { align: "right" } },
      { accessorKey: "value", header: "Value", cell: ({ row }) => <Money value={row.original.value} />, meta: { align: "right" } },
      { id: "status", header: "Status", accessorFn: (r) => (r.closing === 0 ? "out" : r.closing < r.min ? "low" : "ok"), cell: ({ getValue }) => <StatusBadge status={String(getValue())} /> },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Van inventory" description="Per-van stock with today's movement reconciliation (opening + loaded + returned − sold − damaged − unloaded = closing)." />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {db.vehicles.map((v) => {
          const value = (vanValues.get(v.id) ?? []).reduce((s, x) => s + x.value, 0);
          const status = fleet.find((f) => f.vehicle.id === v.id)?.status ?? v.status;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => router.replace(`/inventory/vans?vehicle=${v.id}`)}
              className={cn("min-w-40 shrink-0 rounded-lg border bg-card p-2.5 text-left hover:border-emerald-300", v.id === vehicleId && "border-emerald-500 ring-2 ring-emerald-500/20")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{v.name}</span>
                <StatusBadge status={status} dot={false} className="text-[10px]" />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">{formatMoney(value, { compact: true })} stock</div>
            </button>
          );
        })}
      </div>

      {!vehicle ? (
        <EmptyState title="Select a van" />
      ) : (
        <>
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-slate-700">
                  <Truck className="size-5" />
                </span>
                <div>
                  <p className="font-semibold">
                    {vehicle.name} <span className="font-normal text-muted-foreground">· {vehicle.registrationNumber}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {VEHICLE_TYPE_LABELS[vehicle.type]} · {lk.warehouses.get(vehicle.homeWarehouseId)?.name} · {lk.territories.get(vehicle.territoryId ?? "")?.name}
                  </p>
                </div>
                {vehicle.salesRepId && (
                  <div className="ml-4 flex items-center gap-2 border-l pl-4">
                    <PersonAvatar name={lk.employees.get(vehicle.salesRepId)?.name ?? ""} size={30} />
                    <div className="text-xs">
                      <p className="font-medium">{lk.employees.get(vehicle.salesRepId)?.name}</p>
                      <p className="text-muted-foreground">Assigned representative</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {can("inventory.transfer") && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => setDialog("unload")}>
                      <Undo2 /> Return to warehouse
                    </Button>
                    <Button size="sm" onClick={() => setDialog("load")}>
                      <Truck /> Load / replenish
                    </Button>
                  </>
                )}
                {(can("inventory.adjust") || can("settlements.submit")) && (
                  <Button variant="outline" size="sm" onClick={() => setDialog("damage")}>
                    <ClipboardEdit /> Record damage
                  </Button>
                )}
                <Button variant="outline" size="sm" render={<Link href={`/settlements?vehicle=${vehicle.id}`} />}>
                  <ClipboardCheck /> Reconcile day
                </Button>
              </div>
            </div>
          </Panel>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <StatCard label="Opening stock" value={formatNumber(sum("opening"))} hint="start of today" />
            <StatCard label="Loaded" value={formatNumber(sum("loaded"))} tone="info" hint="today" />
            <StatCard label="Sold" value={formatNumber(sum("sold"))} tone="success" hint="today" />
            <StatCard label="Returned" value={formatNumber(sum("returned"))} hint="customer returns" />
            <StatCard label="Damaged" value={formatNumber(sum("damaged"))} tone="danger" hint="today" icon={PackageMinus} />
            <StatCard label="Closing / available" value={formatNumber(sum("closing"))} hint={`${sum("reserved")} reserved`} />
            <StatCard label="Damaged / expired on van" value={formatNumber(sum("damagedBucket"))} hint="not saleable" tone="warning" />
            <StatCard label="Inventory value" value={formatMoney(sum("value"), { compact: true })} hint="at cost" tone="success" />
          </div>

          <Tabs defaultValue="stock">
            <TabsList>
              <TabsTrigger value="stock">Stock & reconciliation</TabsTrigger>
              <TabsTrigger value="ledger">Movements</TabsTrigger>
              <TabsTrigger value="discrepancies">Discrepancy report ({discrepancies.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="stock" className="mt-3">
              <DataTable
                data={rows}
                columns={columns}
                searchText={(r) => `${r.name} ${r.sku}`}
                emptyTitle="Van is empty"
                emptyDescription="Load stock from the warehouse to start selling."
                onExport={(list) =>
                  exportRows(
                    `van-stock-${vehicle.name.replace(/\s/g, "")}-${stamp()}`,
                    list.map((r) => ({ SKU: r.sku, Product: r.name, Opening: r.opening, Loaded: r.loaded, Sold: r.sold, Returned: r.returned, Damaged: r.damaged, "Unloaded to WH": r.unloaded, Closing: r.closing, Reserved: r.reserved })),
                    "Van stock",
                  )
                }
              />
            </TabsContent>
            <TabsContent value="ledger" className="mt-3">
              <MovementLedger filter={ledgerFilter} />
            </TabsContent>
            <TabsContent value="discrepancies" className="mt-3">
              <Panel bodyClassName="p-0">
                {discrepancies.length ? (
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2 font-medium">Settlement</th>
                        <th className="px-4 py-2 font-medium">Date</th>
                        <th className="px-4 py-2 font-medium">Products with variance</th>
                        <th className="px-4 py-2 text-right font-medium">Units</th>
                        <th className="px-4 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {discrepancies.map((s) => (
                        <tr key={s.id} className="border-t">
                          <td className="px-4 py-2"><Link className="font-medium hover:underline" href={`/settlements/${s.id}`}>{s.number}</Link></td>
                          <td className="px-4 py-2">{fmtDate(s.date)}</td>
                          <td className="px-4 py-2 text-xs">
                            {s.stock.filter((l) => l.countedClosing !== l.expectedClosing).map((l) => `${lk.products.get(l.productId)?.name} (${l.countedClosing - l.expectedClosing > 0 ? "+" : ""}${l.countedClosing - l.expectedClosing})`).join(", ")}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-red-600">{s.stockDiscrepancyUnits}</td>
                          <td className="px-4 py-2"><StatusBadge status={s.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <EmptyState title="No stock discrepancies" description="Settlement counts for this van have matched the system." />
                )}
              </Panel>
            </TabsContent>
          </Tabs>
          <TransferDialog open={dialog === "load" || dialog === "unload"} onOpenChange={(o) => !o && setDialog(null)} type={dialog === "unload" ? "van_unloading" : "van_loading"} vehicleId={vehicle.id} />
          <StockActionDialog open={dialog === "damage"} onOpenChange={(o) => !o && setDialog(null)} location={{ type: "vehicle", id: vehicle.id }} />
        </>
      )}
    </div>
  );
}
