"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeftRight, ArrowRight, Plus, Truck, Undo2, Warehouse } from "lucide-react";
import type { StockLocation, StockTransfer } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { TonePill } from "@/components/shared/status-badge";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { fmtDate, fmtDateTime, inRange, presetRange } from "@/lib/dates";
import { exportRows, stamp } from "@/lib/excel";
import { TransferDialog } from "./transfer-dialog";

const TYPE_LABEL = { van_loading: "Van loading", van_unloading: "Van return", warehouse_transfer: "Warehouse transfer" } as const;

export function TransfersPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [type, setType] = useState("");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<StockTransfer | null>(null);
  const name = (l: StockLocation) => (l.type === "vehicle" ? lk.vehicles.get(l.id)?.name : lk.warehouses.get(l.id)?.name) ?? "—";
  const rows = useMemo(() => db.transfers.filter((t) => !type || t.type === type).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db.transfers, type]);
  const week = presetRange("7d");
  const units = (t: StockTransfer) => t.items.reduce((s, i) => s + i.quantity, 0);

  const columns = useMemo<ColumnDef<StockTransfer, unknown>[]>(
    () => [
      { accessorKey: "number", header: "Transfer", cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
      { accessorKey: "type", header: "Type", cell: ({ row }) => <TonePill tone={row.original.type === "van_loading" ? "info" : row.original.type === "van_unloading" ? "warning" : "violet"}>{TYPE_LABEL[row.original.type]}</TonePill> },
      {
        id: "route",
        header: "From → To",
        accessorFn: (t) => `${name(t.from)} ${name(t.to)}`,
        cell: ({ row }) => (
          <span className="flex items-center gap-1.5 text-sm">
            {name(row.original.from)} <ArrowRight className="size-3 text-muted-foreground" /> {name(row.original.to)}
          </span>
        ),
      },
      { id: "lines", header: "Lines", accessorFn: (t) => t.items.length, meta: { align: "right" } },
      { id: "units", header: "Units", accessorFn: units, meta: { align: "right" } },
      { accessorKey: "createdBy", header: "By" },
      { accessorKey: "createdAt", header: "Date", cell: ({ row }) => <span className="text-muted-foreground">{fmtDateTime(row.original.createdAt)}</span> },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lk],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock transfers"
        description="Van loading, van returns and inter-warehouse transfers. Each transfer posts paired ledger movements."
        actions={
          can("inventory.transfer") && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> New transfer
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Transfers (7 days)" value={db.transfers.filter((t) => inRange(t.createdAt, week)).length} icon={ArrowLeftRight} />
        <StatCard label="Units loaded (7 days)" value={db.transfers.filter((t) => t.type === "van_loading" && inRange(t.createdAt, week)).reduce((s, t) => s + units(t), 0)} icon={Truck} tone="info" />
        <StatCard label="Units returned (7 days)" value={db.transfers.filter((t) => t.type === "van_unloading" && inRange(t.createdAt, week)).reduce((s, t) => s + units(t), 0)} icon={Undo2} tone="warning" />
        <StatCard label="Warehouse transfers" value={db.transfers.filter((t) => t.type === "warehouse_transfer").length} icon={Warehouse} />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        onRowClick={setSelected}
        searchText={(t) => `${t.number} ${name(t.from)} ${name(t.to)} ${t.createdBy} ${t.items.map((i) => lk.products.get(i.productId)?.name).join(" ")}`}
        toolbar={<AppSelect size="sm" className="w-44" aria-label="Type" allowEmpty emptyLabel="All types" value={type} onChange={setType} options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />}
        onExport={(list) =>
          exportRows(
            `stock-transfers-${stamp()}`,
            list.flatMap((t) => t.items.map((i) => ({ Transfer: t.number, Type: TYPE_LABEL[t.type], From: name(t.from), To: name(t.to), SKU: lk.products.get(i.productId)?.sku, Product: lk.products.get(i.productId)?.name, Batch: lk.batches.get(i.batchId)?.batchNumber, Quantity: i.quantity, Date: t.createdAt, By: t.createdBy }))),
            "Transfers",
          )
        }
      />
      <TransferDialog open={open} onOpenChange={setOpen} />
      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>{selected.number}</SheetTitle>
                <SheetDescription>
                  {TYPE_LABEL[selected.type]} · {name(selected.from)} → {name(selected.to)} · {fmtDateTime(selected.createdAt)} by {selected.createdBy}
                </SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-4">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 font-medium">Product</th>
                      <th className="py-2 font-medium">Batch / expiry</th>
                      <th className="py-2 text-right font-medium">Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.map((i, k) => {
                      const b = lk.batches.get(i.batchId);
                      return (
                        <tr key={k} className="border-t">
                          <td className="py-2">{lk.products.get(i.productId)?.name}</td>
                          <td className="py-2 text-xs text-muted-foreground">{b?.batchNumber} · {fmtDate(b?.expiresOn)}</td>
                          <td className="py-2 text-right font-medium">{i.quantity}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {selected.note && <p className="mt-3 text-xs text-muted-foreground">Note: {selected.note}</p>}
                <p className="mt-3 font-mono text-[11px] text-muted-foreground">txn {selected.txnId}</p>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
