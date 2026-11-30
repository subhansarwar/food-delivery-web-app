"use client";

import { useState } from "react";
import { addDays } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import type { StockCondition, StockLocation } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { adjustStock, receiveStock, recordDamage, writeOffStock } from "@/lib/domain/inventory";
import { fmtDate, toISODate } from "@/lib/dates";
import { fromMinor, toMinor } from "@/lib/money";

interface ReceiveLine {
  key: string;
  productId: string;
  batchNumber: string;
  manufacturedOn: string;
  expiresOn: string;
  quantity: number;
  unitCost: number;
}

type ReceiveProps = { open: boolean; onOpenChange: (o: boolean) => void; warehouseId?: string };

export function ReceiveStockDialog(props: ReceiveProps) {
  return props.open ? <ReceiveBody {...props} /> : null;
}

function ReceiveBody({ open, onOpenChange, warehouseId }: ReceiveProps) {
  const db = useDbState();
  const lk = useLookups();
  const [wh, setWh] = useState(warehouseId ?? db.warehouses[0].id);
  const [lines, setLines] = useState<ReceiveLine[]>([]);
  const valid = lines.length > 0 && lines.every((l) => l.quantity > 0 && Number.isInteger(l.quantity) && l.batchNumber && l.expiresOn > l.manufacturedOn && l.unitCost > 0);
  const submit = useCommand(
    (d, ctx) =>
      receiveStock(d, ctx, {
        warehouseId: wh,
        note: "Goods received note",
        items: lines.map((l) => ({ productId: l.productId, batchNumber: l.batchNumber, manufacturedOn: l.manufacturedOn, expiresOn: l.expiresOn, quantity: l.quantity, unitCost: toMinor(l.unitCost) })),
      }),
    { rpc: "receive_stock", success: "Stock received and batches created", onSuccess: () => onOpenChange(false) },
  );
  const today = new Date();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Receive stock</DialogTitle>
          <DialogDescription>Record a supplier delivery. Each line creates (or tops up) a batch with its manufacturing and expiry dates.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Warehouse">
            <AppSelect value={wh} onChange={setWh} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
          </Field>
          <Field label="Add product">
            <EntityPicker
              value=""
              onChange={(id) => {
                const p = lk.products.get(id)!;
                setLines((ls) => [
                  ...ls,
                  {
                    key: `${id}-${Date.now()}`,
                    productId: id,
                    batchNumber: `${p.sku.slice(0, 2)}${toISODate(today).replace(/-/g, "").slice(2)}-${String(db.batches.length + ls.length + 1).padStart(3, "0")}`,
                    manufacturedOn: toISODate(addDays(today, -3)),
                    expiresOn: toISODate(addDays(today, p.shelfLifeDays - 3)),
                    quantity: p.unitsPerCarton * 10,
                    unitCost: fromMinor(p.purchasePrice),
                  },
                ]);
              }}
              options={db.products.filter((p) => p.status === "active").map((p) => ({ value: p.id, label: p.name, description: p.sku, keywords: p.barcode }))}
              placeholder="Search catalog…"
            />
          </Field>
        </div>
        {lines.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Product</th>
                  <th className="px-2 py-2 font-medium">Batch no.</th>
                  <th className="px-2 py-2 font-medium">Mfg date</th>
                  <th className="px-2 py-2 font-medium">Expiry</th>
                  <th className="px-2 py-2 font-medium">Qty</th>
                  <th className="px-2 py-2 font-medium">Unit cost</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const set = (patch: Partial<ReceiveLine>) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  return (
                    <tr key={l.key} className="border-t">
                      <td className="max-w-48 truncate px-2 py-1.5 font-medium">{lk.products.get(l.productId)?.name}</td>
                      <td className="px-2 py-1.5"><Input className="h-7 w-32" value={l.batchNumber} onChange={(e) => set({ batchNumber: e.target.value })} aria-label="Batch number" /></td>
                      <td className="px-2 py-1.5"><Input className="h-7 w-36" type="date" value={l.manufacturedOn} onChange={(e) => set({ manufacturedOn: e.target.value })} aria-label="Manufacturing date" /></td>
                      <td className="px-2 py-1.5"><Input className="h-7 w-36" type="date" value={l.expiresOn} aria-invalid={l.expiresOn <= l.manufacturedOn} onChange={(e) => set({ expiresOn: e.target.value })} aria-label="Expiry date" /></td>
                      <td className="px-2 py-1.5"><Input className="h-7 w-20" type="number" min={1} value={l.quantity} onChange={(e) => set({ quantity: Number(e.target.value) })} aria-label="Quantity" /></td>
                      <td className="px-2 py-1.5"><Input className="h-7 w-24" type="number" step="0.01" value={l.unitCost} onChange={(e) => set({ unitCost: Number(e.target.value) })} aria-label="Unit cost" /></td>
                      <td className="px-1"><Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!valid || submit.isPending} onClick={() => submit.mutate(undefined)}>
            <Plus /> Receive {lines.reduce((s, l) => s + (l.quantity || 0), 0)} units
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type StockActionMode = "damage" | "adjust" | "write_off";

/** Damage recording, positive/negative adjustments and write-off of damaged/expired stock. */
type StockActionProps = { open: boolean; onOpenChange: (o: boolean) => void; location: StockLocation; mode?: StockActionMode };

export function StockActionDialog(props: StockActionProps) {
  return props.open ? <StockActionBody {...props} /> : null;
}

function StockActionBody({ open, onOpenChange, location, mode: initialMode = "damage" }: StockActionProps) {
  const db = useDbState();
  const lk = useLookups();
  const [mode, setMode] = useState<StockActionMode>(initialMode);
  const [productId, setProductId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [qty, setQty] = useState(1);
  const [condition, setCondition] = useState<"damaged" | "expired">("damaged");
  const [reason, setReason] = useState("");

  const balances = db.balances.filter((b) => b.location.type === location.type && b.location.id === location.id && b.quantity > 0);
  const relevantCondition: StockCondition = mode === "write_off" ? condition : "saleable";
  const productIds = [...new Set(balances.filter((b) => mode === "adjust" || b.condition === relevantCondition).map((b) => b.productId))];
  const batchOptions =
    mode === "adjust" && productId
      ? db.batches.filter((b) => b.productId === productId)
      : balances.filter((b) => b.productId === productId && b.condition === relevantCondition).map((b) => lk.batches.get(b.batchId)!);
  const batchQty = (id: string) => balances.find((b) => b.batchId === id && b.condition === relevantCondition)?.quantity ?? 0;

  const submit = useCommand(
    (d, ctx) => {
      if (mode === "damage") return recordDamage(d, ctx, { location, productId, batchId, quantity: qty, note: reason });
      if (mode === "write_off") return writeOffStock(d, ctx, { location, productId, batchId, quantity: qty, condition, note: reason });
      return adjustStock(d, ctx, { location, productId, batchId, delta: qty, reason });
    },
    { rpc: mode === "damage" ? "record_damage" : mode === "write_off" ? "write_off_stock" : "adjust_stock", success: "Stock updated and movement recorded", onSuccess: () => onOpenChange(false) },
  );
  const where = location.type === "vehicle" ? lk.vehicles.get(location.id)?.name : lk.warehouses.get(location.id)?.name;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Stock action · {where}</DialogTitle>
          <DialogDescription>Every change is written to the movement ledger. Damaged and expired stock is kept separate from saleable stock.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Action">
            <AppSelect
              value={mode}
              onChange={(v) => {
                setMode(v as StockActionMode);
                setProductId("");
                setBatchId("");
              }}
              options={[
                { value: "damage", label: "Record damaged stock (saleable → damaged)" },
                { value: "adjust", label: "Stock adjustment (+/− saleable)" },
                { value: "write_off", label: "Write off damaged / expired stock" },
              ]}
            />
          </Field>
          {mode === "write_off" && (
            <Field label="Stock bucket">
              <AppSelect value={condition} onChange={(v) => { setCondition(v as "damaged" | "expired"); setProductId(""); }} options={[{ value: "damaged", label: "Damaged" }, { value: "expired", label: "Expired" }]} />
            </Field>
          )}
          <Field label="Product">
            <EntityPicker
              value={productId}
              onChange={(v) => {
                setProductId(v);
                setBatchId("");
              }}
              options={(mode === "adjust" ? db.products.map((p) => p.id) : productIds).map((id) => ({ value: id, label: lk.products.get(id)!.name, description: lk.products.get(id)!.sku }))}
              placeholder={productIds.length || mode === "adjust" ? "Choose product" : "No stock in this bucket"}
            />
          </Field>
          <Field label="Batch">
            <AppSelect
              value={batchId}
              onChange={setBatchId}
              placeholder="Choose batch"
              options={batchOptions.map((b) => ({ value: b.id, label: `${b.batchNumber} · exp ${fmtDate(b.expiresOn)}`, hint: `${batchQty(b.id)} in bucket` }))}
            />
          </Field>
          <Field label={mode === "adjust" ? "Adjustment (use negative to reduce)" : "Quantity"}>
            <Input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
          </Field>
          <Field label="Reason" required>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Crushed cartons found during count" />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!productId || !batchId || !qty || reason.trim().length < 3 || submit.isPending} onClick={() => submit.mutate(undefined)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
