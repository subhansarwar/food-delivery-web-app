"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Camera, CheckCircle2, Clock, Plus, Undo2, X, XCircle } from "lucide-react";
import type { ProductReturn, ReturnReason, StockCondition } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { StatusBadge, TonePill } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { Money } from "@/components/shared/misc";
import { useCan, useCurrentUser, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { approveReturn, defaultRestockCondition, rejectReturn, returnableQty, submitReturn } from "@/lib/domain/returns";
import { CONDITION_LABELS, RETURN_REASON_LABELS, toOptions } from "@/lib/labels";
import { fmtDateTime } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";

function NewReturnDialog(props: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return props.open ? <NewReturnBody {...props} /> : null;
}

function NewReturnBody({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const db = useDbState();
  const lk = useLookups();
  const user = useCurrentUser();
  const [customerId, setCustomerId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState<ReturnReason>("damaged");
  const [vehicleId, setVehicleId] = useState(() => db.vehicles.find((v) => v.salesRepId === user?.employeeId)?.id ?? "");
  const [notes, setNotes] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const invoices = db.invoices.filter((i) => i.customerId === customerId && i.status !== "cancelled").sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  const inv = lk.invoices.get(invoiceId);
  const max = inv && productId ? returnableQty(db, inv.id, productId) : Infinity;
  const line = inv?.lines.find((l) => l.productId === productId);
  const credit = line ? Math.round((line.total / line.quantity) * qty) : 0;
  const submit = useCommand(
    (d, ctx) => submitReturn(d, ctx, { customerId, invoiceId: invoiceId || undefined, productId, quantity: qty, reason, vehicleId: vehicleId || undefined, notes: notes || undefined, imageDataUrls: images }),
    { rpc: "submit_product_return", success: (r) => `${r.returnNumber} submitted for approval`, onSuccess: () => onOpenChange(false) },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New product return</DialogTitle>
          <DialogDescription>Returns need supervisor approval before stock and invoice credits are posted.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Customer" required>
            <EntityPicker value={customerId} onChange={(v) => { setCustomerId(v); setInvoiceId(""); setProductId(""); }} options={db.customers.map((c) => ({ value: c.id, label: c.businessName, description: c.code }))} placeholder="Choose customer" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Original invoice" hint="Required for credit calculation">
              <AppSelect value={invoiceId} onChange={(v) => { setInvoiceId(v); setProductId(""); }} allowEmpty emptyLabel="No invoice" disabled={!customerId} options={invoices.map((i) => ({ value: i.id, label: `${i.invoiceNumber} · ${i.issueDate}` }))} />
            </Field>
            <Field label="Product" required>
              <AppSelect
                value={productId}
                onChange={setProductId}
                placeholder="Choose product"
                disabled={!customerId}
                options={(inv ? inv.lines.map((l) => ({ value: l.productId, label: l.description, hint: `${returnableQty(db, inv.id, l.productId)} returnable` })) : db.products.map((p) => ({ value: p.id, label: p.name })))}
              />
            </Field>
            <Field label="Quantity" required error={qty > max ? `Only ${max} returnable on this invoice` : undefined}>
              <Input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(0, Math.floor(Number(e.target.value))))} />
            </Field>
            <Field label="Reason" required hint={`Stock will go to: ${CONDITION_LABELS[defaultRestockCondition(reason)]}`}>
              <AppSelect value={reason} onChange={(v) => setReason(v as ReturnReason)} options={toOptions(RETURN_REASON_LABELS)} />
            </Field>
            <Field label="Collected by van">
              <AppSelect value={vehicleId} onChange={setVehicleId} allowEmpty emptyLabel="Returned to warehouse" options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />
            </Field>
            <Field label="Supporting images">
              <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted">
                <Camera className="size-3.5" /> Add photo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f || images.length >= 3) return;
                    const bmp = await createImageBitmap(f);
                    const s = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
                    const c = document.createElement("canvas");
                    c.width = bmp.width * s;
                    c.height = bmp.height * s;
                    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
                    setImages((i) => [...i, c.toDataURL("image/jpeg", 0.7)]);
                  }}
                />
              </label>
            </Field>
          </div>
          {images.length > 0 && (
            <div className="flex gap-2">
              {images.map((src, i) => (
                <div key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Return evidence ${i + 1}`} className="size-16 rounded-md border object-cover" />
                  <button type="button" aria-label="Remove" onClick={() => setImages((x) => x.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 rounded-full bg-card p-0.5 shadow ring-1 ring-border"><X className="size-3" /></button>
                </div>
              ))}
            </div>
          )}
          <Field label="Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {inv && <p className="text-sm">Credit value: <strong>{formatMoney(credit)}</strong> (incl. VAT)</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!customerId || !productId || qty < 1 || qty > max || submit.isPending} onClick={() => submit.mutate(undefined)}>Submit return</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReturnsPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [approving, setApproving] = useState<ProductReturn | null>(null);
  const [condition, setCondition] = useState<StockCondition>("saleable");
  const [approveNote, setApproveNote] = useState("");
  const [rejecting, setRejecting] = useState<ProductReturn | null>(null);

  const rows = useMemo(() => db.returns.filter((r) => (!status || r.status === status) && (!reason || r.reason === reason)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db.returns, status, reason]);
  const approve = useCommand((d, ctx) => approveReturn(d, ctx, approving!.id, { restockCondition: condition, note: approveNote || undefined }), {
    rpc: "approve_product_return",
    success: (r) => `${r.returnNumber} approved — ${formatMoney(r.creditApplied)} credited${r.refundAmount ? `, ${formatMoney(r.refundAmount)} refunded` : ""}`,
    onSuccess: () => setApproving(null),
  });
  const reject = useCommand((d, ctx, note: string) => rejectReturn(d, ctx, rejecting!.id, note), { rpc: "reject_product_return", success: "Return rejected", onSuccess: () => setRejecting(null) });
  const lockedToNonSaleable = approving && ["damaged", "expired", "quality_issue"].includes(approving.reason);

  const columns = useMemo<ColumnDef<ProductReturn, unknown>[]>(
    () => [
      { accessorKey: "returnNumber", header: "Return", cell: ({ row }) => <div><div className="font-medium">{row.original.returnNumber}</div><div className="text-xs text-muted-foreground">{fmtDateTime(row.original.createdAt)}</div></div> },
      { id: "customer", header: "Customer", accessorFn: (r) => lk.customers.get(r.customerId)?.businessName ?? "", cell: ({ row, getValue }) => <Link href={`/customers/${row.original.customerId}?tab=returns`} className="hover:underline">{String(getValue())}</Link> },
      { id: "invoice", header: "Invoice", accessorFn: (r) => lk.invoices.get(r.invoiceId ?? "")?.invoiceNumber ?? "—", cell: ({ row, getValue }) => (row.original.invoiceId ? <Link href={`/sales/invoices/${row.original.invoiceId}`} className="text-muted-foreground hover:underline">{String(getValue())}</Link> : "—") },
      { id: "product", header: "Product", accessorFn: (r) => lk.products.get(r.productId)?.name ?? "", cell: ({ getValue }) => <span className="block max-w-52 truncate">{String(getValue())}</span> },
      { accessorKey: "quantity", header: "Qty", meta: { align: "right" } },
      { accessorKey: "reason", header: "Reason", cell: ({ row }) => <TonePill tone={["damaged", "expired", "quality_issue"].includes(row.original.reason) ? "danger" : "neutral"}>{RETURN_REASON_LABELS[row.original.reason]}</TonePill> },
      { id: "van", header: "Van / by", accessorFn: (r) => lk.vehicles.get(r.vehicleId ?? "")?.name ?? "Warehouse", cell: ({ row, getValue }) => <div><div>{String(getValue())}</div><div className="text-xs text-muted-foreground">{row.original.submittedBy}</div></div> },
      { accessorKey: "creditAmount", header: "Credit", cell: ({ row }) => <Money value={row.original.creditAmount} />, meta: { align: "right" } },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <div><StatusBadge status={row.original.status} />{row.original.restockCondition && <div className="mt-0.5 text-[11px] text-muted-foreground">→ {CONDITION_LABELS[row.original.restockCondition]}</div>}</div> },
      ...(can("returns.approve")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: ProductReturn } }) =>
                row.original.status === "pending" && (
                  <div className="flex gap-1">
                    <Button size="xs" variant="outline" onClick={() => { setCondition(defaultRestockCondition(row.original.reason)); setApproveNote(""); setApproving(row.original); }}>Approve</Button>
                    <Button size="xs" variant="ghost" onClick={() => setRejecting(row.original)}>Reject</Button>
                  </div>
                ),
            } as ColumnDef<ProductReturn, unknown>,
          ]
        : []),
    ],
    [lk, can],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product returns"
        description="Customer returns with supervisor approval. Damaged and expired goods are booked separately from saleable stock."
        actions={can("returns.submit") && <Button onClick={() => setCreating(true)}><Plus /> New return</Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Pending approval" value={db.returns.filter((r) => r.status === "pending").length} icon={Clock} tone="warning" />
        <StatCard label="Approved" value={db.returns.filter((r) => r.status === "approved").length} icon={CheckCircle2} tone="success" />
        <StatCard label="Rejected" value={db.returns.filter((r) => r.status === "rejected").length} icon={XCircle} tone="danger" />
        <StatCard label="Credit issued" value={formatMoney(db.returns.filter((r) => r.status === "approved").reduce((s, r) => s + r.creditAmount, 0), { compact: true })} icon={Undo2} />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(r) => `${r.returnNumber} ${lk.customers.get(r.customerId)?.businessName} ${lk.products.get(r.productId)?.name}`}
        toolbar={
          <>
            <AppSelect size="sm" className="w-36" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={[{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }]} />
            <AppSelect size="sm" className="w-44" aria-label="Reason" allowEmpty emptyLabel="All reasons" value={reason} onChange={setReason} options={toOptions(RETURN_REASON_LABELS)} />
          </>
        }
        onExport={(list) => exportRows(`returns-${stamp()}`, list.map((r) => ({ Return: r.returnNumber, Date: r.createdAt, Customer: lk.customers.get(r.customerId)?.businessName, Invoice: lk.invoices.get(r.invoiceId ?? "")?.invoiceNumber ?? "", Product: lk.products.get(r.productId)?.name, Quantity: r.quantity, Reason: RETURN_REASON_LABELS[r.reason], Van: lk.vehicles.get(r.vehicleId ?? "")?.name ?? "", "Submitted by": r.submittedBy, "Credit (AED)": fromMinor(r.creditAmount), Status: r.status, "Restocked as": r.restockCondition ?? "" })), "Returns")}
      />
      <NewReturnDialog open={creating} onOpenChange={setCreating} />
      <Dialog open={!!approving} onOpenChange={(o) => !o && setApproving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {approving?.returnNumber}</DialogTitle>
            <DialogDescription>
              {approving?.quantity} × {lk.products.get(approving?.productId ?? "")?.name} — credit {formatMoney(approving?.creditAmount ?? 0)} applied to the invoice balance; any excess is refunded in cash.
            </DialogDescription>
          </DialogHeader>
          {approving?.imageDataUrls.length ? (
            <div className="flex gap-2">
              {approving.imageDataUrls.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={src} alt={`Evidence ${i + 1}`} className="size-20 rounded-md border object-cover" />
              ))}
            </div>
          ) : null}
          <Field label="Book returned goods as" hint={lockedToNonSaleable ? "Damaged/expired/quality-issue goods cannot re-enter saleable stock" : undefined}>
            <AppSelect value={condition} onChange={(v) => setCondition(v as StockCondition)} options={(Object.keys(CONDITION_LABELS) as StockCondition[]).map((c) => ({ value: c, label: CONDITION_LABELS[c], disabled: !!lockedToNonSaleable && c === "saleable" }))} />
          </Field>
          <Field label="Note">
            <Input value={approveNote} onChange={(e) => setApproveNote(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproving(null)}>Cancel</Button>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={approve.isPending} onClick={() => approve.mutate(undefined)}>Approve return</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)} title={`Reject ${rejecting?.returnNumber}?`} reasonLabel="Rejection reason" confirmLabel="Reject" destructive pending={reject.isPending} onConfirm={(n) => reject.mutate(n)} />
    </div>
  );
}
