"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Eraser, X } from "lucide-react";
import type { Delivery } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { assignDelivery, completeDelivery } from "@/lib/domain/deliveries";
import { format } from "date-fns";

type DialogProps = { delivery: Delivery | null; open: boolean; onOpenChange: (o: boolean) => void };

/** Dialog bodies mount only while open, so their state initialises from props. */
export function AssignDeliveryDialog(props: DialogProps) {
  return props.open && props.delivery ? <AssignBody {...props} delivery={props.delivery} /> : null;
}

function AssignBody({ delivery, open, onOpenChange }: DialogProps & { delivery: Delivery }) {
  const db = useDbState();
  const lk = useLookups();
  const [vehicleId, setVehicleId] = useState(delivery.vehicleId ?? "");
  const [driverId, setDriverId] = useState(delivery.driverId ?? "");
  const [when, setWhen] = useState(format(new Date(delivery.scheduledFor), "yyyy-MM-dd'T'HH:mm"));
  const assign = useCommand((d, ctx) => assignDelivery(d, ctx, delivery.id, { vehicleId, driverId: driverId || undefined, scheduledFor: new Date(when).toISOString() }), {
    rpc: "assign_delivery",
    success: (x) => `${x.deliveryNumber} assigned to ${lk.vehicles.get(vehicleId)?.name}`,
    onSuccess: () => onOpenChange(false),
  });
  const load = (vid: string) => db.deliveries.filter((d) => d.vehicleId === vid && ["assigned", "loaded", "out_for_delivery"].includes(d.status)).length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{delivery.vehicleId ? "Reassign" : "Assign"} delivery {delivery.deliveryNumber}</DialogTitle>
          <DialogDescription>{lk.customers.get(delivery.customerId)?.businessName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Vehicle" required>
            <AppSelect
              value={vehicleId}
              onChange={(v) => {
                setVehicleId(v);
                setDriverId(lk.vehicles.get(v)?.driverId ?? "");
              }}
              placeholder="Choose van"
              options={db.vehicles.filter((v) => v.active).map((v) => ({ value: v.id, label: `${v.name} · ${v.registrationNumber}`, hint: `${load(v.id)} open` }))}
            />
          </Field>
          <Field label="Driver">
            <AppSelect allowEmpty value={driverId} onChange={setDriverId} options={db.employees.filter((e) => e.role === "sales_rep" || e.role === "driver").map((e) => ({ value: e.id, label: e.name }))} />
          </Field>
          <Field label="Scheduled for">
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!vehicleId || !when || assign.isPending} onClick={() => assign.mutate(undefined)}>Save assignment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SignaturePad({ value, onChange }: { value?: string; onChange: (v?: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
    if (value) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0);
      img.src = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  return (
    <div className="relative">
      <canvas
        ref={ref}
        width={560}
        height={160}
        aria-label="Signature pad — draw the customer's signature"
        className="h-32 w-full touch-none rounded-lg border bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = pos(e);
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = pos(e);
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }}
        onPointerUp={(e) => {
          drawing.current = false;
          onChange(e.currentTarget.toDataURL("image/png"));
        }}
      />
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="absolute top-2 right-2"
        onClick={() => {
          const c = ref.current!;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, c.width, c.height);
          onChange(undefined);
        }}
      >
        <Eraser /> Clear
      </Button>
      <span className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-slate-400">Sign above</span>
    </div>
  );
}

async function compress(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 640;
  const s = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * s);
  c.height = Math.round(bitmap.height * s);
  c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7);
}

export function CompleteDeliveryDialog(props: DialogProps) {
  return props.open && props.delivery ? <CompleteBody {...props} delivery={props.delivery} /> : null;
}

function CompleteBody({ delivery, open, onOpenChange }: DialogProps & { delivery: Delivery }) {
  const lk = useLookups();
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(delivery.items.map((i) => [i.productId, i.orderedQty])));
  const [receivedBy, setReceivedBy] = useState(lk.customers.get(delivery.customerId)?.contactPerson ?? "");
  const [signature, setSignature] = useState<string>();
  const [photos, setPhotos] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const partial = delivery.items.some((i) => (qty[i.productId] ?? i.orderedQty) < i.orderedQty);
  const complete = useCommand(
    (d, ctx) => {
      const customer = d.customers.find((c) => c.id === delivery.customerId);
      return completeDelivery(d, ctx, delivery.id, { delivered: qty, notes: notes || undefined, proof: { receivedBy, signatureDataUrl: signature, photoDataUrls: photos, notes: notes || undefined, location: customer?.location } });
    },
    { rpc: "complete_delivery", success: (x) => `${x.deliveryNumber} ${x.status === "partially_delivered" ? "partially delivered" : "delivered"} — invoice updated`, onSuccess: () => onOpenChange(false) },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Complete delivery {delivery.deliveryNumber}</DialogTitle>
          <DialogDescription>Record delivered quantities and proof of delivery. Short-shipped quantities are released back to stock and credited on the invoice.</DialogDescription>
        </DialogHeader>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 font-medium">Product</th>
              <th className="py-1.5 text-right font-medium">Ordered</th>
              <th className="py-1.5 pl-4 font-medium">Delivered</th>
            </tr>
          </thead>
          <tbody>
            {delivery.items.map((i) => (
              <tr key={i.productId} className="border-t">
                <td className="py-1.5">{lk.products.get(i.productId)?.name}</td>
                <td className="py-1.5 text-right">{i.orderedQty}</td>
                <td className="py-1.5 pl-4">
                  <Input
                    type="number"
                    min={0}
                    max={i.orderedQty}
                    className="h-7 w-24"
                    value={qty[i.productId] ?? i.orderedQty}
                    aria-label={`Delivered quantity of ${lk.products.get(i.productId)?.name}`}
                    onChange={(e) => setQty((q) => ({ ...q, [i.productId]: Math.max(0, Math.min(i.orderedQty, Math.floor(Number(e.target.value)))) }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {partial && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">This will be recorded as a partial delivery.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Received by" required>
            <Input value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />
          </Field>
          <Field label="Delivery photos">
            <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted">
              <Camera className="size-3.5" /> Add photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f && photos.length < 4) {
                    const url = await compress(f);
                    setPhotos((p) => [...p, url]);
                  }
                }}
              />
            </label>
          </Field>
        </div>
        {photos.length > 0 && (
          <div className="flex gap-2">
            {photos.map((p, i) => (
              <div key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p} alt={`Delivery photo ${i + 1}`} className="size-16 rounded-md border object-cover" />
                <button type="button" aria-label="Remove photo" onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 rounded-full bg-card p-0.5 shadow ring-1 ring-border">
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <Field label="Customer signature">
          {open && <SignaturePad value={signature} onChange={setSignature} />}
        </Field>
        <Field label="Notes">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={receivedBy.trim().length < 2 || complete.isPending} onClick={() => complete.mutate(undefined)}>
            {partial ? "Record partial delivery" : "Confirm delivery"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
