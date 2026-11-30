"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Plus, Trash2, Wand2 } from "lucide-react";
import type { StockLocation, TransferType } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { daysToExpiry, fefoBalances, transferStock } from "@/lib/domain/inventory";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

interface Line {
  key: string;
  productId: string;
  batchId: string; // "" = FEFO automatic
  quantity: number;
}

const TITLES: Record<TransferType, string> = {
  van_loading: "Load van from warehouse",
  van_unloading: "Return van stock to warehouse",
  warehouse_transfer: "Transfer between warehouses",
};

/**
 * Warehouse → van loading workflow:
 * select warehouse → vehicle → products & batches → quantities → validate → confirm.
 */
type TransferProps = { open: boolean; onOpenChange: (o: boolean) => void; type?: TransferType; vehicleId?: string; onDone?: () => void };

export function TransferDialog(props: TransferProps) {
  return props.open ? <TransferBody {...props} /> : null;
}

function TransferBody({ open, onOpenChange, type: initialType = "van_loading", vehicleId, onDone }: TransferProps) {
  const db = useDbState();
  const lk = useLookups();
  const [type, setType] = useState<TransferType>(initialType);
  const [warehouseId, setWarehouseId] = useState(db.vehicles.find((x) => x.id === vehicleId)?.homeWarehouseId ?? db.warehouses[0].id);
  const [toWarehouseId, setToWarehouseId] = useState(db.warehouses[1]?.id ?? "");
  const [vehicle, setVehicle] = useState(vehicleId ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");

  const from: StockLocation = type === "van_unloading" ? { type: "vehicle", id: vehicle } : { type: "warehouse", id: warehouseId };
  const to: StockLocation = type === "van_loading" ? { type: "vehicle", id: vehicle } : type === "van_unloading" ? { type: "warehouse", id: warehouseId } : { type: "warehouse", id: toWarehouseId };
  const now = useMemo(() => new Date(), []);

  const batchesFor = (productId: string) => (from.id ? fefoBalances(db, productId, from, now) : []);
  const availableFor = (l: Line) => {
    const bals = batchesFor(l.productId);
    return l.batchId ? bals.filter((b) => b.batchId === l.batchId).reduce((s, b) => s + b.quantity - b.reserved, 0) : bals.reduce((s, b) => s + b.quantity - b.reserved, 0);
  };

  const productOptions = useMemo(() => {
    if (!from.id) return [];
    return db.products
      .map((p) => ({ p, avail: fefoBalances(db, p.id, from, now).reduce((s, b) => s + b.quantity - b.reserved, 0) }))
      .filter((x) => x.avail > 0 && !lines.some((l) => l.productId === x.p.id && !l.batchId))
      .map((x) => ({ value: x.p.id, label: x.p.name, description: `${x.p.sku} · ${x.avail} available`, keywords: x.p.barcode }));
  }, [db, from.id, from.type, lines, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const problems = lines.filter((l) => !Number.isInteger(l.quantity) || l.quantity <= 0 || l.quantity > availableFor(l));
  const canSubmit = !!from.id && !!to.id && from.id !== to.id && lines.length > 0 && !problems.length;

  const suggestReplenishment = () => {
    if (!vehicle) return;
    const v = lk.vehicles.get(vehicle)!;
    const vanLoc: StockLocation = { type: "vehicle", id: vehicle };
    const suggestions: Line[] = [];
    for (const p of db.products) {
      const onVan = fefoBalances(db, p.id, vanLoc, now).reduce((s, b) => s + b.quantity - b.reserved, 0);
      const target = Math.max(p.vanMinStockLevel * 3, p.unitsPerCarton);
      const soldBefore = db.movements.some((m) => m.productId === p.id && m.type === "sale" && m.from?.id === vehicle);
      if (!soldBefore || onVan >= p.vanMinStockLevel) continue;
      const avail = fefoBalances(db, p.id, from, now).reduce((s, b) => s + b.quantity - b.reserved, 0);
      const qty = Math.min(target - onVan, avail);
      if (qty > 0) suggestions.push({ key: `${p.id}-auto`, productId: p.id, batchId: "", quantity: qty });
    }
    setLines(suggestions.slice(0, 25));
    if (!suggestions.length) setNote(`${v.name} is above minimum for all products it sells.`);
  };

  const submit = useCommand((d, ctx) => transferStock(d, ctx, { type, from, to, items: lines.map((l) => ({ productId: l.productId, batchId: l.batchId || undefined, quantity: l.quantity })), note: note || undefined }), {
    rpc: "transfer_stock",
    success: (t) => `${t.number} completed — ${t.items.reduce((s, i) => s + i.quantity, 0)} units moved`,
    onSuccess: () => {
      onOpenChange(false);
      onDone?.();
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{TITLES[type]}</DialogTitle>
          <DialogDescription>Stock is validated per batch before anything moves. Expired batches cannot be transferred as saleable stock.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Transfer type">
            <AppSelect
              value={type}
              onChange={(v) => {
                setType(v as TransferType);
                setLines([]);
              }}
              options={[
                { value: "van_loading", label: "Van loading" },
                { value: "van_unloading", label: "Van → warehouse return" },
                { value: "warehouse_transfer", label: "Warehouse transfer" },
              ]}
            />
          </Field>
          <Field label={type === "warehouse_transfer" ? "From warehouse" : "Warehouse"}>
            <AppSelect value={warehouseId} onChange={(v) => { setWarehouseId(v); if (type !== "van_unloading") setLines([]); }} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
          </Field>
          {type === "warehouse_transfer" ? (
            <Field label="To warehouse">
              <AppSelect value={toWarehouseId} onChange={setToWarehouseId} options={db.warehouses.filter((w) => w.id !== warehouseId).map((w) => ({ value: w.id, label: w.name }))} />
            </Field>
          ) : (
            <Field label="Vehicle" required>
              <AppSelect
                value={vehicle}
                onChange={(v) => {
                  setVehicle(v);
                  if (type === "van_unloading") setLines([]);
                }}
                placeholder="Choose van"
                options={db.vehicles.filter((v) => v.active).map((v) => ({ value: v.id, label: `${v.name} · ${lk.employees.get(v.salesRepId ?? "")?.name ?? "no rep"}` }))}
              />
            </Field>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
          <span className="font-medium">{from.type === "vehicle" ? lk.vehicles.get(from.id)?.name ?? "Select van" : lk.warehouses.get(from.id)?.name}</span>
          <ArrowRight className="size-3.5 text-muted-foreground" />
          <span className="font-medium">{to.type === "vehicle" ? lk.vehicles.get(to.id)?.name ?? "Select van" : lk.warehouses.get(to.id)?.name}</span>
          {type === "van_loading" && vehicle && (
            <Button size="xs" variant="outline" className="ml-auto" onClick={suggestReplenishment}>
              <Wand2 /> Suggest replenishment
            </Button>
          )}
        </div>

        <div className="rounded-lg border">
          <div className="border-b p-2">
            <EntityPicker
              value=""
              onChange={(id) => setLines((ls) => [...ls, { key: `${id}-${Date.now()}`, productId: id, batchId: "", quantity: 1 }])}
              options={productOptions}
              disabled={!from.id}
              placeholder={from.id ? "Add product…" : "Choose the source first"}
            />
          </div>
          {lines.length === 0 ? (
            <p className="p-6 text-center text-xs text-muted-foreground">No products added yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Product</th>
                  <th className="px-3 py-2 font-medium">Batch</th>
                  <th className="px-3 py-2 text-right font-medium">Available</th>
                  <th className="px-3 py-2 font-medium">Quantity</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const p = lk.products.get(l.productId)!;
                  const avail = availableFor(l);
                  const bad = !Number.isInteger(l.quantity) || l.quantity <= 0 || l.quantity > avail;
                  return (
                    <tr key={l.key} className="border-t">
                      <td className="px-3 py-2">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.sku}</div>
                      </td>
                      <td className="px-3 py-2">
                        <AppSelect
                          size="sm"
                          className="w-56"
                          value={l.batchId || "fefo"}
                          onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchId: v === "fefo" ? "" : v } : x)))}
                          options={[
                            { value: "fefo", label: "Automatic (FEFO)" },
                            ...batchesFor(l.productId).map((b) => {
                              const batch = lk.batches.get(b.batchId)!;
                              return { value: b.batchId, label: `${batch.batchNumber} · exp ${fmtDate(batch.expiresOn)}`, hint: `${b.quantity - b.reserved} · ${daysToExpiry(batch, now)}d` };
                            }),
                          ]}
                        />
                      </td>
                      <td className="tabular px-3 py-2 text-right text-muted-foreground">{avail}</td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min={1}
                          value={l.quantity}
                          aria-label={`Quantity of ${p.name}`}
                          aria-invalid={bad}
                          className={cn("h-7 w-24", bad && "border-red-400")}
                          onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)))}
                        />
                      </td>
                      <td className="px-2">
                        <Button size="icon-sm" variant="ghost" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {problems.length > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-red-600">
            <AlertTriangle className="size-3.5" /> {problems.length} line(s) exceed available stock or have an invalid quantity.
          </p>
        )}
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional reference" />
        </Field>
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">
            {lines.length} line(s) · {lines.reduce((s, l) => s + (l.quantity || 0), 0)} units
          </span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!canSubmit || submit.isPending} onClick={() => submit.mutate(undefined)} className="bg-emerald-600 text-white hover:bg-emerald-700">
            <Plus /> Confirm transfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
