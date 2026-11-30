"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarClock, CalendarX2, Lightbulb, Layers, ShieldAlert } from "lucide-react";
import type { InventoryMovement, ProductBatch } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money, Panel } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { daysToExpiry, isBatchExpired, sweepExpired } from "@/lib/domain/inventory";
import { fmtDate } from "@/lib/dates";
import { fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { cn } from "@/lib/utils";
import { MovementLedger } from "./movement-ledger";

interface Row extends ProductBatch {
  productName: string;
  sku: string;
  days: number;
  expired: boolean;
  saleable: number;
  nonSaleable: number;
  locations: { name: string; qty: number; condition: string }[];
  value: number;
}

export function BatchesPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const params = useSearchParams();
  const thresholds = [...db.settings.expiryThresholdsDays].sort((a, b) => a - b);
  const initial = params.get("filter") === "expired" ? "expired" : params.get("filter") === "expiring" ? String(thresholds[thresholds.length - 1]) : "stock";
  const [view, setView] = useState(initial);
  const [selected, setSelected] = useState<Row | null>(null);
  const now = useMemo(() => new Date(), []);

  const all: Row[] = useMemo(() => {
    const byBatch = new Map<string, Row["locations"]>();
    for (const b of db.balances) {
      if (b.quantity <= 0) continue;
      const list = byBatch.get(b.batchId) ?? [];
      list.push({ name: b.location.type === "vehicle" ? lk.vehicles.get(b.location.id)?.name ?? "Van" : lk.warehouses.get(b.location.id)?.code ?? "WH", qty: b.quantity, condition: b.condition });
      byBatch.set(b.batchId, list);
    }
    return db.batches
      .map((b) => {
        const locs = byBatch.get(b.id) ?? [];
        const saleable = locs.filter((l) => l.condition === "saleable").reduce((s, l) => s + l.qty, 0);
        const p = lk.products.get(b.productId)!;
        return { ...b, productName: p.name, sku: p.sku, days: daysToExpiry(b, now), expired: isBatchExpired(b, now), saleable, nonSaleable: locs.filter((l) => l.condition !== "saleable").reduce((s, l) => s + l.qty, 0), locations: locs, value: saleable * b.unitCost };
      })
      .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  }, [db, lk, now]);

  const rows = all.filter((r) => {
    if (view === "expired") return r.expired && r.saleable + r.nonSaleable > 0;
    if (view === "stock") return r.saleable + r.nonSaleable > 0;
    if (view === "all") return true;
    return !r.expired && r.saleable > 0 && r.days <= Number(view);
  });

  // FEFO suggestions: products with stock in more than one batch → the earliest-expiring batch should move first.
  const fefo = useMemo(() => {
    const byProduct = new Map<string, Row[]>();
    for (const r of all) if (!r.expired && r.saleable > 0) byProduct.set(r.productId, [...(byProduct.get(r.productId) ?? []), r]);
    return [...byProduct.values()]
      .filter((list) => list.length > 1 && list[0].days <= thresholds[thresholds.length - 1] * 2)
      .map((list) => ({ first: list[0], next: list[1], vans: list[0].locations.filter((l) => !l.name.startsWith("WH") && l.condition === "saleable") }))
      .sort((a, b) => a.first.days - b.first.days)
      .slice(0, 8);
  }, [all, thresholds]);

  const sweep = useCommand((d, ctx) => sweepExpired(d, ctx), { rpc: "sweep_expired_stock", success: (n) => (n ? `${n} expired units moved out of saleable stock` : "No saleable expired stock found") });

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { accessorKey: "batchNumber", header: "Batch", cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.batchNumber}</span> },
      { accessorKey: "productName", header: "Product", cell: ({ row }) => <div><div className="max-w-56 truncate font-medium">{row.original.productName}</div><div className="text-xs text-muted-foreground">{row.original.sku}</div></div> },
      { accessorKey: "manufacturedOn", header: "Manufactured", cell: ({ row }) => fmtDate(row.original.manufacturedOn) },
      { accessorKey: "expiresOn", header: "Expiry", cell: ({ row }) => fmtDate(row.original.expiresOn) },
      {
        accessorKey: "days",
        header: "Days left",
        cell: ({ row }) => <span className={cn("tabular font-medium", row.original.expired ? "text-red-600" : row.original.days <= thresholds[0] ? "text-red-600" : row.original.days <= thresholds[thresholds.length - 1] ? "text-amber-600" : "text-muted-foreground")}>{row.original.expired ? `${-row.original.days}d ago` : row.original.days}</span>,
        meta: { align: "right" },
      },
      { accessorKey: "saleable", header: "Saleable", meta: { align: "right" } },
      { accessorKey: "nonSaleable", header: "Quarantined", cell: ({ row }) => <span className={row.original.nonSaleable ? "text-red-600" : "text-muted-foreground"}>{row.original.nonSaleable}</span>, meta: { align: "right" } },
      { id: "locations", header: "Locations", accessorFn: (r) => r.locations.map((l) => l.name).join(", "), cell: ({ row }) => <span className="block max-w-48 truncate text-xs text-muted-foreground">{row.original.locations.map((l) => `${l.name} ${l.qty}${l.condition !== "saleable" ? ` (${l.condition})` : ""}`).join(" · ") || "—"}</span> },
      { accessorKey: "value", header: "Value", cell: ({ row }) => <Money value={row.original.value} />, meta: { align: "right" } },
      { id: "status", header: "Status", accessorFn: (r) => (r.expired ? "expired" : r.days <= thresholds[thresholds.length - 1] ? "expiring" : "ok"), cell: ({ getValue }) => <StatusBadge status={String(getValue())} label={getValue() === "ok" ? "Good" : undefined} /> },
    ],
    [thresholds],
  );

  const batchFilter = useCallback((m: InventoryMovement) => m.batchId === selected?.id, [selected]);
  const count = (d: number) => all.filter((r) => !r.expired && r.saleable > 0 && r.days <= d).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Batch & expiry tracking"
        description={`Warning thresholds: ${thresholds.join(", ")} days (configurable in Settings). Expired batches are never allocated to sales or transfers.`}
        actions={
          can("inventory.adjust") && (
            <Button variant="outline" onClick={() => sweep.mutate(undefined)} disabled={sweep.isPending}>
              <ShieldAlert /> Run expiry sweep
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Batches in stock" value={all.filter((r) => r.saleable + r.nonSaleable > 0).length} icon={Layers} />
        {thresholds.map((t, i) => (
          <StatCard key={t} label={`Expiring ≤ ${t} days`} value={count(t)} hint="batches with saleable stock" icon={CalendarClock} tone={i === 0 ? "danger" : "warning"} />
        ))}
        <StatCard label="Expired batches" value={all.filter((r) => r.expired && r.saleable + r.nonSaleable > 0).length} hint={`${all.filter((r) => r.expired).reduce((s, r) => s + r.nonSaleable + r.saleable, 0)} units quarantined`} icon={CalendarX2} tone="danger" />
      </div>

      {fefo.length > 0 && (
        <Panel title={<span className="flex items-center gap-2"><Lightbulb className="size-4 text-amber-500" /> First-expiry-first-out suggestions</span>} description="Sell or load these batches before newer stock of the same product.">
          <ul className="grid gap-2 md:grid-cols-2">
            {fefo.map(({ first, next, vans }) => (
              <li key={first.id} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">{first.productName}</p>
                <p className="text-xs text-muted-foreground">
                  Prioritise <span className="font-mono font-medium text-foreground">{first.batchNumber}</span> ({first.saleable} units, {first.days} days left) before {next.batchNumber} ({next.days} days).
                  {vans.length > 0 && ` On vans: ${vans.map((v) => `${v.name} (${v.qty})`).join(", ")}.`}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="flex flex-wrap gap-1.5">
        {[
          { v: "stock", l: "In stock" },
          ...thresholds.map((t) => ({ v: String(t), l: `≤ ${t} days` })),
          { v: "expired", l: "Expired stock report" },
          { v: "all", l: "All batches" },
        ].map((x) => (
          <button key={x.v} type="button" onClick={() => setView(x.v)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", view === x.v ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
            {x.l}
          </button>
        ))}
      </div>
      <DataTable
        data={rows}
        columns={columns}
        initialSearch={params.get("q") ?? ""}
        searchText={(r) => `${r.batchNumber} ${r.productName} ${r.sku} ${r.supplier}`}
        searchPlaceholder="Search batch, product…"
        onRowClick={setSelected}
        onExport={(list) =>
          exportRows(
            `batches-${view}-${stamp()}`,
            list.map((r) => ({ Batch: r.batchNumber, SKU: r.sku, Product: r.productName, Supplier: r.supplier, Manufactured: r.manufacturedOn, Expiry: r.expiresOn, "Days left": r.days, Saleable: r.saleable, Quarantined: r.nonSaleable, Locations: r.locations.map((l) => `${l.name}:${l.qty}:${l.condition}`).join("; "), "Unit cost (AED)": fromMinor(r.unitCost) })),
            "Batches",
          )
        }
      />
      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>Batch {selected.batchNumber}</SheetTitle>
                <SheetDescription>
                  {selected.productName} · mfg {fmtDate(selected.manufacturedOn)} · expires {fmtDate(selected.expiresOn)} · supplier {selected.supplier}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-3 px-4 pb-4">
                <div className="flex flex-wrap gap-2 text-xs">
                  {selected.locations.map((l, i) => (
                    <span key={i} className="rounded-md border px-2 py-1">
                      {l.name}: <strong>{l.qty}</strong> {l.condition !== "saleable" && <span className="text-red-600">({l.condition})</span>}
                    </span>
                  ))}
                </div>
                <p className="text-xs font-semibold">Batch movement history</p>
                <MovementLedger filter={batchFilter} pageSize={10} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
