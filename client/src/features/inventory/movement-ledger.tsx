"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import type { InventoryMovement, MovementType, StockLocation } from "@/types/domain";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { TonePill } from "@/components/shared/status-badge";
import { useDbState, useLookups } from "@/hooks/use-app";
import { fmtDateTime } from "@/lib/dates";
import { MOVEMENT_LABELS, CONDITION_LABELS, toOptions } from "@/lib/labels";
import { exportRows, stamp } from "@/lib/excel";
import { fromMinor } from "@/lib/money";

/** Stock movement ledger, optionally scoped to locations or a batch. */
export function MovementLedger({ filter, pageSize = 15 }: { filter?: (m: InventoryMovement) => boolean; pageSize?: number }) {
  const db = useDbState();
  const lk = useLookups();
  const [type, setType] = useState<MovementType | "">("");
  const name = (loc?: StockLocation & { condition: string }) =>
    loc ? `${loc.type === "vehicle" ? lk.vehicles.get(loc.id)?.name : lk.warehouses.get(loc.id)?.code}${loc.condition !== "saleable" ? ` (${CONDITION_LABELS[loc.condition as keyof typeof CONDITION_LABELS]})` : ""}` : "—";
  const rows = useMemo(
    () => db.movements.filter((m) => (!filter || filter(m)) && (!type || m.type === type)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.movements, filter, type],
  );
  const columns = useMemo<ColumnDef<InventoryMovement, unknown>[]>(
    () => [
      { accessorKey: "createdAt", header: "Date", cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{fmtDateTime(row.original.createdAt)}</span> },
      {
        accessorKey: "type",
        header: "Movement",
        cell: ({ row }) => (
          <TonePill tone={["sale", "stock_issued", "damaged", "expired"].includes(row.original.type) ? "danger" : ["stock_received", "customer_return"].includes(row.original.type) ? "success" : "info"}>
            {MOVEMENT_LABELS[row.original.type]}
          </TonePill>
        ),
      },
      { id: "product", header: "Product", accessorFn: (m) => lk.products.get(m.productId)?.name ?? "", cell: ({ getValue }) => <span className="block max-w-56 truncate">{String(getValue())}</span> },
      { id: "batch", header: "Batch", accessorFn: (m) => lk.batches.get(m.batchId)?.batchNumber ?? "", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
      { id: "from", header: "From", accessorFn: (m) => name(m.from) },
      { id: "to", header: "To", accessorFn: (m) => name(m.to) },
      { accessorKey: "quantity", header: "Qty", meta: { align: "right" } },
      { accessorKey: "createdBy", header: "By", cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.createdBy}</span> },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lk],
  );
  return (
    <DataTable
      data={rows}
      columns={columns}
      pageSize={pageSize}
      dense
      searchText={(m) => `${lk.products.get(m.productId)?.name} ${lk.batches.get(m.batchId)?.batchNumber} ${m.note ?? ""} ${m.createdBy}`}
      searchPlaceholder="Search product, batch, user…"
      toolbar={<AppSelect size="sm" className="w-44" aria-label="Movement type" allowEmpty emptyLabel="All movements" value={type} onChange={(v) => setType(v as MovementType | "")} options={toOptions(MOVEMENT_LABELS)} placeholder="Movement type" />}
      onExport={(list) =>
        exportRows(
          `stock-movements-${stamp()}`,
          list.map((m) => ({
            Date: m.createdAt,
            Transaction: m.txnId,
            Movement: MOVEMENT_LABELS[m.type],
            SKU: lk.products.get(m.productId)?.sku,
            Product: lk.products.get(m.productId)?.name,
            Batch: lk.batches.get(m.batchId)?.batchNumber,
            From: name(m.from),
            To: name(m.to),
            Quantity: m.quantity,
            "Unit cost (AED)": fromMinor(m.unitCost),
            Note: m.note ?? "",
            By: m.createdBy,
          })),
          "Movements",
        )
      }
      emptyTitle="No movements"
    />
  );
}
