"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, MapPin, PackageCheck, Send, Truck, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { DetailList, Money, Panel } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { dispatchDelivery, failDelivery, returnDelivery, updateDeliveryStatus } from "@/lib/domain/deliveries";
import { fmtDateTime } from "@/lib/dates";
import { statusLabel } from "@/lib/labels";
import { FleetMap } from "@/features/fleet/fleet-map";
import { AssignDeliveryDialog, CompleteDeliveryDialog } from "./delivery-dialogs";

export function DeliveryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const d = db.deliveries.find((x) => x.id === id);
  const [assign, setAssign] = useState(false);
  const [complete, setComplete] = useState(false);
  const [fail, setFail] = useState(false);
  const [ret, setRet] = useState(false);
  const status = useCommand((x, ctx, s: "loaded" | "out_for_delivery") => (s === "out_for_delivery" ? dispatchDelivery(x, ctx, id) : updateDeliveryStatus(x, ctx, id, s)), { rpc: "update_delivery_status", success: (r) => `Status: ${statusLabel(r.status)}` });
  const failCmd = useCommand((x, ctx, reason: string) => failDelivery(x, ctx, id, reason), { rpc: "fail_delivery", success: "Delivery marked as failed", onSuccess: () => setFail(false) });
  const retCmd = useCommand((x, ctx, note: string) => returnDelivery(x, ctx, id, note), { rpc: "return_delivery", success: "Delivery returned; reserved stock released", onSuccess: () => setRet(false) });

  if (!d) return <EmptyState title="Delivery not found" action={<Button render={<Link href="/deliveries" />}>Back</Button>} />;
  const order = lk.orders.get(d.orderId);
  const customer = lk.customers.get(d.customerId);
  const proof = db.deliveryProofs.find((p) => p.deliveryId === d.id);
  const manage = can("deliveries.manage");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/deliveries", label: "Deliveries" }}
        title={d.deliveryNumber}
        badge={<StatusBadge status={d.status} />}
        description={`${customer?.businessName} · scheduled ${fmtDateTime(d.scheduledFor)}`}
        actions={
          manage && (
            <>
              {["pending", "assigned", "loaded", "failed"].includes(d.status) && (
                <Button variant="outline" onClick={() => setAssign(true)}>
                  <Truck /> {d.vehicleId ? "Reassign / reschedule" : "Assign vehicle"}
                </Button>
              )}
              {d.status === "assigned" && (
                <Button variant="outline" onClick={() => status.mutate("loaded")}>
                  <PackageCheck /> Mark loaded
                </Button>
              )}
              {(d.status === "assigned" || d.status === "loaded") && (
                <Button variant="outline" onClick={() => status.mutate("out_for_delivery")}>
                  <Send /> Dispatch
                </Button>
              )}
              {["assigned", "loaded", "out_for_delivery"].includes(d.status) && (
                <>
                  <Button variant="outline" onClick={() => setFail(true)}>
                    <XCircle /> Failed delivery
                  </Button>
                  <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setComplete(true)}>
                    <CheckCircle2 /> Complete delivery
                  </Button>
                </>
              )}
              {d.status === "failed" && (
                <Button variant="outline" onClick={() => setRet(true)}>
                  <Undo2 /> Return to warehouse
                </Button>
              )}
            </>
          )
        }
      />
      {d.status === "failed" && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">Delivery failed: {d.failureReason}. Reassign to reschedule or return the goods to the warehouse.</div>}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Panel title="Products" bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 text-right font-medium">Ordered</th>
                  <th className="px-4 py-2 text-right font-medium">Delivered</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((i) => (
                  <tr key={i.productId} className="border-t">
                    <td className="px-4 py-2">{lk.products.get(i.productId)?.name}</td>
                    <td className="px-4 py-2 text-right">{i.orderedQty}</td>
                    <td className={`px-4 py-2 text-right font-medium ${d.completedAt && i.deliveredQty < i.orderedQty ? "text-amber-600" : ""}`}>{d.completedAt ? i.deliveredQty : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel title="Proof of delivery">
            {proof ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <DetailList
                  columns={1}
                  items={[
                    { label: "Received by", value: proof.receivedBy },
                    { label: "Completed", value: fmtDateTime(proof.capturedAt) },
                    { label: "GPS", value: proof.location ? `${proof.location.lat.toFixed(5)}, ${proof.location.lng.toFixed(5)}` : "—" },
                    { label: "Notes", value: proof.notes ?? "—" },
                  ]}
                />
                <div className="space-y-3">
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Customer signature</p>
                    {proof.signatureDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={proof.signatureDataUrl} alt="Customer signature" className="h-24 rounded-md border bg-white" />
                    ) : (
                      <p className="text-sm text-muted-foreground">Not captured</p>
                    )}
                  </div>
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Delivery images</p>
                    <div className="flex flex-wrap gap-2">
                      {proof.photoDataUrls.map((p, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i} src={p} alt={`Delivery photo ${i + 1}`} className="size-20 rounded-md border object-cover" />
                      ))}
                      {!proof.photoDataUrls.length && <p className="text-sm text-muted-foreground">No photos</p>}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState title="Not delivered yet" description="Proof of delivery (recipient, signature, photos) is captured when the delivery is completed." className="py-6" />
            )}
          </Panel>
          <Panel title="Status history">
            <ol className="relative space-y-3 border-l pl-4">
              {[...d.history].reverse().map((h, i) => (
                <li key={i} className="text-xs">
                  <span className="absolute -left-1 mt-1 size-2 rounded-full bg-emerald-500" />
                  <p className="flex items-center gap-2"><StatusBadge status={h.status} /> <span className="text-muted-foreground">{fmtDateTime(h.at)} · {h.by}</span></p>
                  {h.note && <p className="mt-0.5 text-muted-foreground">{h.note}</p>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="space-y-4">
          <Panel title="Order & customer">
            <DetailList
              columns={1}
              items={[
                { label: "Order", value: order ? <Link className="hover:underline" href={`/sales/orders/${order.id}`}>{order.orderNumber}</Link> : "—" },
                { label: "Order value", value: <Money value={order?.total ?? 0} /> },
                { label: "Payment status", value: order ? <StatusBadge status={order.paymentStatus} /> : "—" },
                { label: "Customer", value: customer ? <Link className="hover:underline" href={`/customers/${customer.id}`}>{customer.businessName}</Link> : "—" },
                { label: "Contact", value: `${customer?.contactPerson} · ${customer?.phone}` },
                { label: "Delivery address", value: `${customer?.address.line1}, ${customer?.address.area}, ${customer?.address.city}` },
                { label: "Vehicle", value: lk.vehicles.get(d.vehicleId ?? "")?.name ?? "Unassigned" },
                { label: "Driver", value: lk.employees.get(d.driverId ?? "")?.name ?? "—" },
                { label: "Completed", value: fmtDateTime(d.completedAt) },
              ]}
            />
          </Panel>
          {customer && (
            <Panel title={<span className="flex items-center gap-1.5"><MapPin className="size-4" /> Drop location</span>} bodyClassName="p-0">
              <FleetMap vehicles={[]} stops={[{ id: customer.id, position: customer.location, label: customer.businessName, state: "customer" }]} height={200} fitKey={d.id} showModeToggle={false} />
            </Panel>
          )}
        </div>
      </div>
      <AssignDeliveryDialog delivery={d} open={assign} onOpenChange={setAssign} />
      <CompleteDeliveryDialog delivery={d} open={complete} onOpenChange={setComplete} />
      <ConfirmDialog open={fail} onOpenChange={setFail} title="Record failed delivery" reasonLabel="Failure reason" confirmLabel="Mark as failed" destructive onConfirm={(r) => failCmd.mutate(r)} pending={failCmd.isPending} description="Stock stays reserved so the delivery can be rescheduled." />
      <ConfirmDialog open={ret} onOpenChange={setRet} title="Return goods to warehouse?" reasonLabel="Note" confirmLabel="Return delivery" destructive onConfirm={(r) => retCmd.mutate(r)} pending={retCmd.isPending} description="Releases reserved stock and cancels the order (and its unpaid invoice)." />
    </div>
  );
}
