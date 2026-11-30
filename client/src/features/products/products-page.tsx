"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { FileSpreadsheet, Package, Pencil, Percent, Plus, Tags } from "lucide-react";
import type { Product, ProductCategory } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money, ProductThumb } from "@/components/shared/misc";
import { Field } from "@/components/shared/form-field";
import { useCan, useDbState } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { PRODUCT_CATEGORY_LABELS, PRODUCT_CATEGORY_COLORS } from "@/lib/labels";
import { formatPercent, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { stockByProduct } from "@/lib/domain/inventory";
import { productMargin } from "@/lib/domain/pricing";
import { adjustPrices } from "@/lib/domain/masterdata";
import { cn } from "@/lib/utils";
import { ProductFormDialog } from "./product-form-dialog";

export function ProductsPage() {
  const db = useDbState();
  const can = useCan();
  const params = useSearchParams();
  const [category, setCategory] = useState<ProductCategory | "">("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<Product | undefined>();
  const [formOpen, setFormOpen] = useState(false);
  const [reprice, setReprice] = useState<{ rows: Product[]; clear: () => void } | null>(null);
  const [field, setField] = useState<"retailPrice" | "wholesalePrice" | "purchasePrice">("retailPrice");
  const [pct, setPct] = useState("5");

  const stock = useMemo(() => stockByProduct(db, {}, new Date()), [db]);
  const rows = useMemo(() => db.products.filter((p) => (!category || p.category === category) && (!status || p.status === status)), [db.products, category, status]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    db.products.forEach((p) => (c[p.category] = (c[p.category] ?? 0) + 1));
    return c;
  }, [db.products]);

  const bulk = useCommand((d, ctx, input: { productIds: string[]; field: typeof field; percent: number }) => adjustPrices(d, ctx, input), {
    rpc: "adjust_prices",
    success: (_r, i) => `${i.productIds.length} product prices updated`,
    onSuccess: () => {
      reprice?.clear();
      setReprice(null);
    },
  });

  const columns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Product",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <ProductThumb name={row.original.name} category={row.original.category} imageUrl={row.original.imageUrl} size={34} />
            <div className="min-w-0">
              <div className="truncate font-medium">{row.original.name}</div>
              <div className="text-xs text-muted-foreground">
                {row.original.sku} · {row.original.barcode}
              </div>
            </div>
          </div>
        ),
      },
      { accessorKey: "category", header: "Category", cell: ({ row }) => PRODUCT_CATEGORY_LABELS[row.original.category] },
      { accessorKey: "supplier", header: "Supplier", cell: ({ row }) => <span className="text-muted-foreground">{row.original.supplier}</span> },
      { accessorKey: "purchasePrice", header: "Cost", cell: ({ row }) => <Money value={row.original.purchasePrice} muted />, meta: { align: "right" } },
      { accessorKey: "retailPrice", header: "Retail", cell: ({ row }) => <Money value={row.original.retailPrice} />, meta: { align: "right" } },
      { accessorKey: "wholesalePrice", header: "Wholesale", cell: ({ row }) => <Money value={row.original.wholesalePrice} />, meta: { align: "right" } },
      { id: "margin", header: "Margin", accessorFn: (p) => productMargin(p), cell: ({ getValue }) => <span className="tabular">{formatPercent(Number(getValue()))}</span>, meta: { align: "right" } },
      { id: "uom", header: "UoM", accessorFn: (p) => `${p.unit} · ${p.unitsPerCarton}/ctn`, cell: ({ getValue }) => <span className="text-xs text-muted-foreground">{String(getValue())}</span> },
      { accessorKey: "taxRateBps", header: "VAT", cell: ({ row }) => `${row.original.taxRateBps / 100}%`, meta: { align: "right" } },
      {
        id: "stock",
        header: "Available",
        accessorFn: (p) => stock.get(p.id)?.available ?? 0,
        cell: ({ row, getValue }) => {
          const v = Number(getValue());
          return <span className={cn("tabular font-medium", v < row.original.minStockLevel && "text-amber-600", v === 0 && "text-red-600")}>{v}</span>;
        },
        meta: { align: "right" },
      },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      ...(can("products.manage")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: Product } }) => (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Edit ${row.original.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditing(row.original);
                    setFormOpen(true);
                  }}
                >
                  <Pencil />
                </Button>
              ),
            } as ColumnDef<Product, unknown>,
          ]
        : []),
    ],
    [stock, can],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product catalog"
        description="Foodstuff SKUs with pricing tiers, VAT, carton packing and stock thresholds."
        actions={
          <>
            <Button variant="outline" render={<Link href="/import-export?entity=products" />}>
              <FileSpreadsheet /> Bulk import
            </Button>
            {can("products.manage") && (
              <Button
                onClick={() => {
                  setEditing(undefined);
                  setFormOpen(true);
                }}
              >
                <Plus /> Add product
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active SKUs" value={db.products.filter((p) => p.status === "active").length} hint={`${db.products.length} total`} icon={Package} />
        <StatCard label="Categories" value={Object.keys(counts).length} hint="enabled in settings" icon={Tags} />
        <StatCard label="Avg. retail margin" value={formatPercent(db.products.reduce((s, p) => s + productMargin(p), 0) / Math.max(1, db.products.length))} icon={Percent} tone="success" />
        <StatCard label="Below minimum" value={db.products.filter((p) => (stock.get(p.id)?.available ?? 0) < p.minStockLevel).length} hint="all locations" icon={Package} tone="warning" href="/inventory/warehouse?filter=low" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setCategory("")} className={cn("rounded-full border px-3 py-1 text-xs font-medium", !category ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
          All ({db.products.length})
        </button>
        {(Object.keys(PRODUCT_CATEGORY_LABELS) as ProductCategory[]).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c === category ? "" : c)}
            className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium", category === c ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
          >
            <span className="size-2 rounded-full" style={{ background: PRODUCT_CATEGORY_COLORS[c] }} />
            {PRODUCT_CATEGORY_LABELS[c]} ({counts[c] ?? 0})
          </button>
        ))}
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(p) => `${p.name} ${p.sku} ${p.barcode} ${p.supplier}`}
        searchPlaceholder="Search name, SKU, barcode, supplier…"
        initialSearch={params.get("q") ?? ""}
        onRowClick={can("products.manage") ? (p) => { setEditing(p); setFormOpen(true); } : undefined}
        selectable={can("products.manage")}
        getRowId={(p) => p.id}
        bulkActions={(sel, clear) => (
          <Button size="sm" variant="outline" onClick={() => setReprice({ rows: sel, clear })}>
            <Percent /> Adjust prices ({sel.length})
          </Button>
        )}
        onExport={(list) =>
          exportRows(
            `product-catalog-${stamp()}`,
            list.map((p) => ({
              SKU: p.sku,
              Barcode: p.barcode,
              "Product name": p.name,
              Category: PRODUCT_CATEGORY_LABELS[p.category],
              Supplier: p.supplier,
              "Purchase price (AED)": fromMinor(p.purchasePrice),
              "Retail price (AED)": fromMinor(p.retailPrice),
              "Wholesale price (AED)": fromMinor(p.wholesalePrice),
              Unit: p.unit,
              "Units per carton": p.unitsPerCarton,
              "VAT %": p.taxRateBps / 100,
              "Min stock": p.minStockLevel,
              "Available stock": stock.get(p.id)?.available ?? 0,
              Status: p.status,
            })),
            "Catalog",
          )
        }
        toolbar={<AppSelect size="sm" className="w-36" aria-label="Status" allowEmpty emptyLabel="Any status" value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "discontinued", label: "Discontinued" }]} placeholder="Status" />}
      />
      <ProductFormDialog open={formOpen} onOpenChange={setFormOpen} product={editing} />
      <Dialog open={!!reprice} onOpenChange={(o) => !o && setReprice(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust prices for {reprice?.rows.length} products</DialogTitle>
            <DialogDescription>Applies a percentage change, rounded to the fils. Future orders use the new prices; existing orders are unaffected.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Price field">
              <AppSelect value={field} onChange={(v) => setField(v as typeof field)} options={[{ value: "retailPrice", label: "Retail price" }, { value: "wholesalePrice", label: "Wholesale price" }, { value: "purchasePrice", label: "Purchase price" }]} />
            </Field>
            <Field label="Change %" hint="Negative to reduce">
              <Input type="number" step="0.5" value={pct} onChange={(e) => setPct(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReprice(null)}>Cancel</Button>
            <Button disabled={bulk.isPending || !Number(pct)} onClick={() => reprice && bulk.mutate({ productIds: reprice.rows.map((r) => r.id), field, percent: Number(pct) })}>
              Apply change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
