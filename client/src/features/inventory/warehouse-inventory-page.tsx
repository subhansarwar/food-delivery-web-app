"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Archive, Boxes, CalendarClock, ClipboardEdit, Coins, PackageCheck, PackageMinus, PackagePlus, Truck, XCircle } from "lucide-react";
import type { InventoryMovement, Product } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money, ProductThumb } from "@/components/shared/misc";
import { useCan, useDbState } from "@/hooks/use-app";
import { stockByProduct, type StockSummary } from "@/lib/domain/inventory";
import { PRODUCT_CATEGORY_LABELS } from "@/lib/labels";
import { formatMoney, formatNumber, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { cn } from "@/lib/utils";
import { MovementLedger } from "./movement-ledger";
import { ReceiveStockDialog, StockActionDialog } from "./stock-dialogs";
import { TransferDialog } from "./transfer-dialog";

type Row = Product & StockSummary & { state: "ok" | "low" | "out" };

export function WarehouseInventoryPage() {
  const db = useDbState();
  const can = useCan();
  const params = useSearchParams();
  const [warehouseId, setWarehouseId] = useState("");
  const [filter, setFilter] = useState(params.get("filter") ?? "");
  const [receive, setReceive] = useState(false);
  const [action, setAction] = useState(false);
  const [load, setLoad] = useState(false);
  const threshold = Math.max(...db.settings.expiryThresholdsDays);

  const summary = useMemo(() => stockByProduct(db, warehouseId ? { location: { type: "warehouse", id: warehouseId } } : { locationType: "warehouse" }, new Date(), threshold), [db, warehouseId, threshold]);
  const rows: Row[] = useMemo(
    () =>
      db.products
        .map((p) => {
          const s = summary.get(p.id) ?? { productId: p.id, saleable: 0, reserved: 0, available: 0, damaged: 0, expired: 0, expiringSoon: 0, value: 0 };
          const min = warehouseId ? p.minStockLevel / db.warehouses.length : p.minStockLevel;
          return { ...p, ...s, state: (s.available === 0 ? "out" : s.available < min ? "low" : "ok") as Row["state"] };
        })
        .filter((r) => (filter === "low" ? r.state !== "ok" : filter === "expiring" ? r.expiringSoon > 0 : filter === "damaged" ? r.damaged + r.expired > 0 : true)),
    [db.products, db.warehouses.length, summary, filter, warehouseId],
  );
  const totals = [...summary.values()].reduce(
    (a, s) => ({ qty: a.qty + s.saleable + s.damaged + s.expired, value: a.value + s.value, available: a.available + s.available, reserved: a.reserved + s.reserved, damaged: a.damaged + s.damaged, expired: a.expired + s.expired, expiring: a.expiring + s.expiringSoon }),
    { qty: 0, value: 0, available: 0, reserved: 0, damaged: 0, expired: 0, expiring: 0 },
  );
  const allRows = db.products.map((p) => ({ p, s: summary.get(p.id) }));
  const lowCount = allRows.filter(({ p, s }) => (s?.available ?? 0) < (warehouseId ? p.minStockLevel / db.warehouses.length : p.minStockLevel)).length;

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Product",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <ProductThumb name={row.original.name} category={row.original.category} imageUrl={row.original.imageUrl} size={30} />
            <div className="min-w-0">
              <div className="truncate font-medium">{row.original.name}</div>
              <div className="text-xs text-muted-foreground">{row.original.sku} · {PRODUCT_CATEGORY_LABELS[row.original.category]}</div>
            </div>
          </div>
        ),
      },
      { accessorKey: "saleable", header: "On hand", meta: { align: "right" } },
      { accessorKey: "reserved", header: "Reserved", cell: ({ row }) => <span className="text-muted-foreground">{row.original.reserved}</span>, meta: { align: "right" } },
      { accessorKey: "available", header: "Available", cell: ({ row }) => <span className={cn("font-semibold", row.original.state === "low" && "text-amber-600", row.original.state === "out" && "text-red-600")}>{row.original.available}</span>, meta: { align: "right" } },
      { accessorKey: "minStockLevel", header: "Min.", cell: ({ row }) => <span className="text-muted-foreground">{warehouseId ? Math.round(row.original.minStockLevel / db.warehouses.length) : row.original.minStockLevel}</span>, meta: { align: "right" } },
      { accessorKey: "expiringSoon", header: `Exp. ≤${threshold}d`, cell: ({ row }) => <span className={row.original.expiringSoon ? "font-medium text-amber-600" : "text-muted-foreground"}>{row.original.expiringSoon}</span>, meta: { align: "right" } },
      { accessorKey: "damaged", header: "Damaged", cell: ({ row }) => <span className={row.original.damaged ? "text-red-600" : "text-muted-foreground"}>{row.original.damaged}</span>, meta: { align: "right" } },
      { accessorKey: "expired", header: "Expired", cell: ({ row }) => <span className={row.original.expired ? "text-red-600" : "text-muted-foreground"}>{row.original.expired}</span>, meta: { align: "right" } },
      { accessorKey: "value", header: "Value (cost)", cell: ({ row }) => <Money value={row.original.value} />, meta: { align: "right" } },
      { accessorKey: "state", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.state} /> },
    ],
    [threshold, warehouseId, db.warehouses.length],
  );

  const ledgerFilter = useCallback((m: InventoryMovement) => (warehouseId ? m.from?.id === warehouseId || m.to?.id === warehouseId : m.from?.type === "warehouse" || m.to?.type === "warehouse"), [warehouseId]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Warehouse inventory"
        description="Batch-level stock by condition. Expired and damaged stock is excluded from saleable inventory."
        actions={
          <>
            <AppSelect aria-label="Warehouse" className="w-56" allowEmpty emptyLabel="All warehouses" value={warehouseId} onChange={setWarehouseId} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
            {can("inventory.adjust") && (
              <Button variant="outline" onClick={() => setAction(true)}>
                <ClipboardEdit /> Adjust / damage
              </Button>
            )}
            {can("inventory.transfer") && (
              <>
                <Button variant="outline" onClick={() => setLoad(true)}>
                  <Truck /> Load van
                </Button>
                <Button onClick={() => setReceive(true)}>
                  <PackagePlus /> Receive stock
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <StatCard label="Total quantity" value={formatNumber(totals.qty)} icon={Boxes} />
        <StatCard label="Inventory value" value={formatMoney(totals.value, { compact: true })} hint="at batch cost" icon={Coins} tone="success" />
        <StatCard label="Available" value={formatNumber(totals.available)} icon={PackageCheck} />
        <StatCard label="Reserved" value={formatNumber(totals.reserved)} hint="for pre-orders" icon={Archive} tone="info" />
        <StatCard label="Low-stock items" value={lowCount} icon={AlertTriangle} tone="warning" />
        <StatCard label={`Expiring ≤${threshold}d`} value={formatNumber(totals.expiring)} hint="units" icon={CalendarClock} tone="warning" href="/inventory/batches?filter=expiring" />
        <StatCard label="Damaged" value={formatNumber(totals.damaged)} icon={PackageMinus} tone="danger" />
        <StatCard label="Expired" value={formatNumber(totals.expired)} icon={XCircle} tone="danger" href="/inventory/batches?filter=expired" />
      </div>
      <Tabs defaultValue="stock">
        <TabsList>
          <TabsTrigger value="stock">Stock levels</TabsTrigger>
          <TabsTrigger value="ledger">Movement ledger</TabsTrigger>
        </TabsList>
        <TabsContent value="stock" className="mt-3">
          <DataTable
            data={rows}
            columns={columns}
            searchText={(r) => `${r.name} ${r.sku} ${r.barcode}`}
            initialSearch={params.get("q") ?? ""}
            searchPlaceholder="Search product, SKU…"
            toolbar={
              <AppSelect size="sm" className="w-44" aria-label="Filter" allowEmpty emptyLabel="All products" value={filter} onChange={setFilter} options={[{ value: "low", label: "Low / out of stock" }, { value: "expiring", label: "Expiring soon" }, { value: "damaged", label: "Has damaged / expired" }]} />
            }
            onExport={(list) =>
              exportRows(
                `warehouse-inventory-${stamp()}`,
                list.map((r) => ({ SKU: r.sku, Product: r.name, Category: PRODUCT_CATEGORY_LABELS[r.category], "On hand": r.saleable, Reserved: r.reserved, Available: r.available, "Min stock": r.minStockLevel, "Expiring soon": r.expiringSoon, Damaged: r.damaged, Expired: r.expired, "Value (AED)": fromMinor(r.value), Status: r.state })),
                "Inventory",
              )
            }
          />
        </TabsContent>
        <TabsContent value="ledger" className="mt-3">
          <MovementLedger filter={ledgerFilter} />
        </TabsContent>
      </Tabs>
      <ReceiveStockDialog open={receive} onOpenChange={setReceive} warehouseId={warehouseId || undefined} />
      <StockActionDialog open={action} onOpenChange={setAction} location={{ type: "warehouse", id: warehouseId || db.warehouses[0].id }} />
      <TransferDialog open={load} onOpenChange={setLoad} type="van_loading" />
    </div>
  );
}
