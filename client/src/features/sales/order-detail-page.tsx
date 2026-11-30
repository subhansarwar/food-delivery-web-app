"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Ban, CheckCircle2, CircleDollarSign, Download, FileText, Pencil, Truck } from "lucide-react";
import type { PaymentMethod } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { DetailList, Money, Panel, ProductThumb } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { cancelOrder, cancellability, checkOrderStock, confirmOrder, generateInvoice } from "@/lib/domain/orders";
import { invoiceBalance } from "@/lib/domain/invoices";
import { fmtDateTime } from "@/lib/dates";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { exportWorkbook } from "@/lib/excel";
import { RecordPaymentDialog } from "@/features/payments/record-payment-dialog";
import { ORDER_TYPE_LABELS } from "./orders-page";
import { addDays, format } from "date-fns";

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const order = db.orders.find((o) => o.id === id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [collect, setCollect] = useState("");
  const [method, setMethod] = useState<Exclude<PaymentMethod, "credit">>("cash");
  const [scheduled, setScheduled] = useState(format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"));

  const confirm = useCommand(
    (d, ctx, input: { amount: number }) =>
      confirmOrder(d, ctx, id, {
        payment: input.amount > 0 ? { amount: input.amount, method, reference: method === "bank_transfer" ? `TRX-${Date.now().toString().slice(-8)}` : undefined } : undefined,
        scheduledFor: order?.type === "van_sale" ? undefined : new Date(scheduled).toISOString(),
      }),
    { rpc: "confirm_sales_order", success: (o) => `${o.orderNumber} confirmed`, onSuccess: () => setConfirmOpen(false) },
  );
  const cancel = useCommand((d, ctx, reason: string) => cancelOrder(d, ctx, id, reason), { rpc: "cancel_sales_order", success: "Order cancelled", onSuccess: () => setCancelOpen(false) });
  const invoice = useCommand((d, ctx) => generateInvoice(d, ctx, id), { rpc: "generate_invoice", success: (i) => `Invoice ${i.invoiceNumber} generated` });

  if (!order) return <EmptyState title="Order not found" action={<Button render={<Link href="/sales/orders" />}>Back to orders</Button>} />;

  const customer = lk.customers.get(order.customerId);
  const inv = order.invoiceId ? lk.invoices.get(order.invoiceId) : undefined;
  const delivery = order.deliveryId ? db.deliveries.find((d) => d.id === order.deliveryId) : undefined;
  const payments = db.payments.filter((p) => p.invoiceId && p.invoiceId === order.invoiceId);
  const timeline = db.audit.filter((a) => a.entityId === order.id || (inv && a.entityId === inv.id) || (delivery && a.entityId === delivery.id) || payments.some((p) => p.id === a.entityId)).sort((a, b) => b.at.localeCompare(a.at));
  const cancelCheck = cancellability(db, order);
  const shortages = order.status === "draft" ? checkOrderStock(db, order, new Date()) : [];
  const sourceName = order.source.type === "vehicle" ? lk.vehicles.get(order.source.id)?.name : lk.warehouses.get(order.source.id)?.name;
  const collectMinor = collect === "" ? (order.paymentMethod !== "credit" && order.type === "van_sale" ? order.total : 0) : toMinor(Number(collect) || 0);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/sales/orders", label: "Sales orders" }}
        title={order.orderNumber}
        badge={
          <>
            <StatusBadge status={order.status} />
            {order.status !== "draft" && order.status !== "cancelled" && <StatusBadge status={order.paymentStatus} />}
          </>
        }
        description={`${ORDER_TYPE_LABELS[order.type]} · ${fmtDateTime(order.orderDate)} · ${customer?.businessName}`}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() =>
                exportWorkbook(`${order.orderNumber}`, [
                  {
                    name: "Order",
                    rows: order.items.map((i) => ({
                      Order: order.orderNumber,
                      Product: lk.products.get(i.productId)?.name,
                      Quantity: i.quantity,
                      "Unit price (AED)": fromMinor(i.unitPrice),
                      "Discount (AED)": fromMinor(i.lineDiscount),
                      "VAT (AED)": fromMinor(i.lineTax),
                      "Total (AED)": fromMinor(i.lineTotal),
                    })),
                  },
                ])
              }
            >
              <Download /> Export
            </Button>
            {order.status === "draft" && can("orders.create") && (
              <Button variant="outline" render={<Link href={`/sales/orders/new?edit=${order.id}`} />}>
                <Pencil /> Edit draft
              </Button>
            )}
            {can("orders.cancel") && cancelCheck.ok && (
              <Button variant="outline" onClick={() => setCancelOpen(true)}>
                <Ban /> Cancel order
              </Button>
            )}
            {!inv && (order.status === "confirmed" || order.status === "completed") && (
              <Button variant="outline" disabled={invoice.isPending} onClick={() => invoice.mutate(undefined)}>
                <FileText /> Generate invoice
              </Button>
            )}
            {inv && invoiceBalance(inv) > 0 && can("payments.record") && (
              <Button variant="outline" onClick={() => setPayOpen(true)}>
                <CircleDollarSign /> Record payment
              </Button>
            )}
            {order.status === "draft" && can("orders.confirm") && (
              <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setConfirmOpen(true)}>
                <CheckCircle2 /> Confirm order
              </Button>
            )}
          </>
        }
      />

      {order.status === "cancelled" && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          Cancelled {fmtDateTime(order.cancelledAt)} — {order.cancelReason}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Order lines" className="xl:col-span-2" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 text-right font-medium">Qty</th>
                  <th className="px-4 py-2 text-right font-medium">Unit price</th>
                  <th className="px-4 py-2 text-right font-medium">Discount</th>
                  <th className="px-4 py-2 text-right font-medium">VAT</th>
                  <th className="px-4 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i) => {
                  const p = lk.products.get(i.productId);
                  const short = shortages.find((s) => s.productId === i.productId);
                  return (
                    <tr key={i.id} className="border-t">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {p && <ProductThumb name={p.name} category={p.category} imageUrl={p.imageUrl} size={30} />}
                          <div className="min-w-0">
                            <div className="font-medium">{p?.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {p?.sku}
                              {i.allocations?.length ? ` · batches ${i.allocations.map((a) => `${lk.batches.get(a.batchId)?.batchNumber}×${a.quantity}`).join(", ")}` : ""}
                            </div>
                            {short && <div className="text-xs font-medium text-red-600">Only {short.available} available at source</div>}
                          </div>
                        </div>
                      </td>
                      <td className="tabular px-4 py-2.5 text-right">{i.quantity}</td>
                      <td className="px-4 py-2.5 text-right"><Money value={i.unitPrice} /></td>
                      <td className="px-4 py-2.5 text-right"><Money value={i.lineDiscount} muted /></td>
                      <td className="px-4 py-2.5 text-right"><Money value={i.lineTax} muted /></td>
                      <td className="px-4 py-2.5 text-right font-medium"><Money value={i.lineTotal} /></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t text-sm">
                <tr><td colSpan={5} className="px-4 pt-3 text-right text-muted-foreground">Subtotal</td><td className="px-4 pt-3 text-right"><Money value={order.subtotal} /></td></tr>
                <tr><td colSpan={5} className="px-4 text-right text-muted-foreground">Discounts</td><td className="px-4 text-right"><Money value={-order.discountTotal} /></td></tr>
                <tr><td colSpan={5} className="px-4 text-right text-muted-foreground">{db.settings.tax.label}</td><td className="px-4 text-right"><Money value={order.taxTotal} /></td></tr>
                <tr className="font-semibold"><td colSpan={5} className="px-4 pt-1 pb-3 text-right">Total</td><td className="px-4 pt-1 pb-3 text-right"><Money value={order.total} /></td></tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Details">
            <DetailList
              columns={1}
              items={[
                { label: "Customer", value: <Link className="hover:underline" href={`/customers/${order.customerId}`}>{customer?.businessName}</Link> },
                { label: "Sales representative", value: lk.employees.get(order.salesRepId ?? "")?.name ?? "—" },
                { label: "Fulfilled from", value: sourceName },
                { label: "Price list", value: order.priceTier === "wholesale" ? "Wholesale" : "Retail" },
                { label: "Payment method", value: PAYMENT_METHOD_LABELS[order.paymentMethod] },
                { label: "Paid", value: `${formatMoney(order.amountPaid)} of ${formatMoney(order.total)}` },
                { label: "Notes", value: order.notes ?? "—" },
              ]}
            />
          </Panel>
          <Panel title="Linked documents">
            <ul className="space-y-2 text-sm">
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2"><FileText className="size-4 text-muted-foreground" /> Invoice</span>
                {inv ? <Link className="font-medium hover:underline" href={`/sales/invoices/${inv.id}`}>{inv.invoiceNumber}</Link> : <span className="text-muted-foreground">Not generated</span>}
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2"><Truck className="size-4 text-muted-foreground" /> Delivery</span>
                {delivery ? (
                  <Link className="flex items-center gap-2 font-medium hover:underline" href={`/deliveries/${delivery.id}`}>
                    {delivery.deliveryNumber} <StatusBadge status={delivery.status} />
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{order.type === "van_sale" ? "Delivered at sale" : "—"}</span>
                )}
              </li>
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><CircleDollarSign className="size-4 text-muted-foreground" /> {p.receiptNumber}</span>
                  <Money value={p.amount} />
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Activity">
            <ol className="relative space-y-3 border-l pl-4">
              {timeline.map((t) => (
                <li key={t.id} className="text-xs">
                  <span className="absolute -left-1 mt-1 size-2 rounded-full bg-emerald-500" />
                  <p className="font-medium text-foreground">{t.summary}</p>
                  <p className="text-muted-foreground">{t.actor} · {fmtDateTime(t.at)}</p>
                </li>
              ))}
              {!timeline.length && <li className="text-xs text-muted-foreground">No activity recorded in this browser snapshot.</li>}
            </ol>
          </Panel>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm {order.orderNumber}</DialogTitle>
            <DialogDescription>
              {order.type === "van_sale" ? "Stock will be deducted from the van, the invoice generated and payment recorded." : "Stock will be reserved and a delivery created."} Confirmation can only happen once.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {shortages.length > 0 && <p className="rounded-md bg-red-50 p-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">Insufficient stock for {shortages.length} line(s) — confirmation will be rejected.</p>}
            {order.type !== "van_sale" && (
              <Field label="Scheduled delivery">
                <Input type="datetime-local" value={scheduled} onChange={(e) => setScheduled(e.target.value)} />
              </Field>
            )}
            {order.paymentMethod !== "credit" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Collected now (AED)" hint={`Total ${formatMoney(order.total)}`}>
                  <Input type="number" step="0.01" min={0} placeholder={fromMinor(order.type === "van_sale" ? order.total : 0).toFixed(2)} value={collect} onChange={(e) => setCollect(e.target.value)} />
                </Field>
                <Field label="Method">
                  <AppSelect value={method} onChange={(v) => setMethod(v as typeof method)} options={(["cash", "card", "bank_transfer", "cheque"] as const).map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />
                </Field>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={confirm.isPending || collectMinor > order.total} onClick={() => confirm.mutate({ amount: Math.min(collectMinor, order.total) })}>
              Confirm order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancel ${order.orderNumber}?`}
        description="Reserved stock is released and any unpaid invoice is cancelled."
        reasonLabel="Cancellation reason"
        confirmLabel="Cancel order"
        destructive
        pending={cancel.isPending}
        onConfirm={(r) => cancel.mutate(r)}
      />
      {inv && <RecordPaymentDialog open={payOpen} onOpenChange={setPayOpen} customerId={order.customerId} invoiceId={inv.id} />}
    </div>
  );
}
