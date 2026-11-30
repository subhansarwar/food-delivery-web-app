"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Ban, CheckCircle2, CircleDollarSign, Mail, MapPin, Pencil, Phone, Plus, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DetailList, Money, Panel, ProgressBar } from "@/components/shared/misc";
import { StatusBadge, TonePill } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { CUSTOMER_CATEGORY_LABELS, PAYMENT_METHOD_LABELS, RETURN_REASON_LABELS, SEGMENT_LABELS } from "@/lib/labels";
import { fmtDate, fmtDateTime, toISODate } from "@/lib/dates";
import { formatMoney, formatPercent } from "@/lib/money";
import { AGING_LABELS, agingReport, effectiveInvoiceStatus, invoiceBalance, type AgingBucket } from "@/lib/domain/invoices";
import { addCustomerNote, addFollowUp, setCustomerStatus, toggleFollowUp } from "@/lib/domain/masterdata";
import { customerOutstanding } from "@/lib/domain/payments";
import { visitOutcome } from "@/lib/domain/routes";
import { FleetMap } from "@/features/fleet/fleet-map";
import { RecordPaymentDialog } from "@/features/payments/record-payment-dialog";
import { CustomerFormDialog } from "./customer-form-dialog";
import { addDays } from "date-fns";

function MiniTable({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (!rows.length) return <EmptyState title={empty} className="py-8" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium ${i === head.length - 1 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => (
                <td key={j} className={`px-3 py-2 ${j === r.length - 1 ? "text-right" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const customer = db.customers.find((c) => c.id === id);
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(false);
  const [statusDialog, setStatusDialog] = useState(false);
  const [note, setNote] = useState("");
  const [fu, setFu] = useState({ text: "", dueDate: toISODate(addDays(new Date(), 3)) });

  const data = useMemo(() => {
    if (!customer) return null;
    const now = new Date();
    const orders = db.orders.filter((o) => o.customerId === id).sort((a, b) => b.orderDate.localeCompare(a.orderDate));
    const invoices = db.invoices.filter((i) => i.customerId === id).sort((a, b) => b.issueDate.localeCompare(a.issueDate));
    const payments = db.payments.filter((p) => p.customerId === id).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const visits = db.visits.filter((v) => v.customerId === id).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
    const deliveries = db.deliveries.filter((d) => d.customerId === id).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
    const returns = db.returns.filter((r) => r.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const outstanding = customerOutstanding(db, id);
    const totalSales = orders.filter((o) => o.status === "completed" || o.status === "confirmed").reduce((s, o) => s + o.total, 0);
    const aging = agingReport(db, now, id);
    return { orders, invoices, payments, visits, deliveries, returns, outstanding, totalSales, aging, now };
  }, [db, id, customer]);

  const status = useCommand((d, ctx, s: "active" | "inactive") => setCustomerStatus(d, ctx, id, s), { rpc: "set_customer_status", success: "Customer status updated" });
  const addNote = useCommand((d, ctx, text: string) => addCustomerNote(d, ctx, id, text), { rpc: "add_customer_note", success: "Note added", onSuccess: () => setNote("") });
  const addFu = useCommand((d, ctx, input: { text: string; dueDate: string }) => addFollowUp(d, ctx, id, { ...input, assignedTo: customer?.salesRepId }), {
    rpc: "add_follow_up",
    success: "Follow-up scheduled",
    onSuccess: () => setFu((f) => ({ ...f, text: "" })),
  });
  const toggleFu = useCommand((d, ctx, fid: string) => toggleFollowUp(d, ctx, id, fid), { rpc: "toggle_follow_up", silent: true });

  if (!customer || !data) {
    return <EmptyState title="Customer not found" description="It may have been removed or the link is incorrect." action={<Button render={<Link href="/customers" />}>Back to customers</Button>} />;
  }
  const available = customer.creditLimit - data.outstanding;
  const util = customer.creditLimit ? data.outstanding / customer.creditLimit : 0;
  const lastVisit = data.visits.find((v) => v.status === "completed");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/customers", label: "Customers" }}
        title={customer.businessName}
        badge={
          <>
            <StatusBadge status={customer.status} />
            {customer.segment === "key_account" && <TonePill tone="brand">Key account</TonePill>}
          </>
        }
        description={`${customer.code} · ${CUSTOMER_CATEGORY_LABELS[customer.category]} · ${customer.address.area}, ${customer.address.emirate}`}
        actions={
          <>
            {can("payments.record") && (
              <Button variant="outline" onClick={() => setPay(true)}>
                <CircleDollarSign /> Record payment
              </Button>
            )}
            {can("customers.manage") && (
              <>
                <Button variant="outline" onClick={() => setStatusDialog(true)}>
                  {customer.status === "active" ? <Ban /> : <CheckCircle2 />} {customer.status === "active" ? "Deactivate" : "Activate"}
                </Button>
                <Button variant="outline" onClick={() => setEdit(true)}>
                  <Pencil /> Edit
                </Button>
              </>
            )}
            {can("orders.create") && customer.status === "active" && (
              <Button render={<Link href={`/sales/orders/new?customer=${customer.id}`} />}>
                <ShoppingCart /> New order
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total sales" value={formatMoney(data.totalSales, { compact: true })} hint={`${data.orders.length} orders`} />
        <StatCard label="Outstanding balance" value={formatMoney(data.outstanding, { compact: true })} tone={data.outstanding > customer.creditLimit ? "danger" : "default"} hint={`${data.invoices.filter((i) => effectiveInvoiceStatus(i, data.now) === "overdue").length} overdue invoices`} />
        <StatCard label="Credit limit" value={formatMoney(customer.creditLimit, { compact: true })} hint={`${customer.paymentTermsDays}-day terms`} />
        <StatCard label="Available credit" value={formatMoney(available, { compact: true })} tone={available < 0 ? "danger" : "success"} hint={`${formatPercent(util)} utilised`} />
        <StatCard label="Last visit" value={lastVisit ? fmtDate(lastVisit.checkInAt) : "—"} hint={lk.employees.get(customer.salesRepId ?? "")?.name} />
      </div>

      <Tabs defaultValue={params.get("tab") ?? "overview"}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sales">Sales ({data.orders.length})</TabsTrigger>
          <TabsTrigger value="invoices">Invoices ({data.invoices.length})</TabsTrigger>
          <TabsTrigger value="payments">Payments ({data.payments.length})</TabsTrigger>
          <TabsTrigger value="visits">Visits ({data.visits.length})</TabsTrigger>
          <TabsTrigger value="deliveries">Deliveries ({data.deliveries.length})</TabsTrigger>
          <TabsTrigger value="returns">Returns ({data.returns.length})</TabsTrigger>
          <TabsTrigger value="notes">Notes & follow-ups</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-4 xl:grid-cols-3">
          <Panel title="Contact & account" className="xl:col-span-2">
            <DetailList
              items={[
                { label: "Contact person", value: customer.contactPerson },
                { label: "Phone", value: <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1 hover:underline"><Phone className="size-3" /> {customer.phone}</a> },
                { label: "Email", value: customer.email ? <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1 hover:underline"><Mail className="size-3" /> {customer.email}</a> : "—" },
                { label: "TRN", value: customer.trn ?? "—" },
                { label: "Address", value: `${customer.address.line1}, ${customer.address.area}, ${customer.address.city}` },
                { label: "Emirate", value: customer.address.emirate },
                { label: "Territory", value: lk.territories.get(customer.territoryId ?? "")?.name ?? "—" },
                { label: "Sales representative", value: customer.salesRepId ? <Link className="hover:underline" href={`/employees/${customer.salesRepId}`}>{lk.employees.get(customer.salesRepId)?.name}</Link> : "—" },
                { label: "Segment", value: SEGMENT_LABELS[customer.segment] },
                { label: "Payment terms", value: `${customer.paymentTermsDays} days` },
                { label: "Opening balance (migrated)", value: formatMoney(customer.openingBalance) },
                { label: "Customer since", value: fmtDate(customer.createdAt) },
              ]}
            />
            <div className="mt-5">
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">Credit utilisation</span>
                <span className="font-medium">{formatPercent(util)}</span>
              </div>
              <ProgressBar value={util} tone={util > 1 ? "danger" : util > 0.8 ? "warning" : "brand"} />
            </div>
          </Panel>
          <Panel title={<span className="flex items-center gap-1.5"><MapPin className="size-4" /> Location</span>} bodyClassName="p-0">
            <FleetMap vehicles={[]} stops={[{ id: customer.id, position: customer.location, label: customer.businessName, state: "customer" }]} height={220} fitKey={customer.id} showModeToggle={false} />
            <p className="px-4 py-2 text-xs text-muted-foreground">
              {customer.location.lat.toFixed(5)}, {customer.location.lng.toFixed(5)}
            </p>
          </Panel>
          <Panel title="Receivables aging" className="xl:col-span-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {(Object.keys(data.aging) as AgingBucket[]).map((k) => (
                <div key={k} className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{AGING_LABELS[k]}</p>
                  <p className={`tabular mt-1 font-semibold ${k !== "current" && data.aging[k] > 0 ? "text-red-600" : ""}`}>{formatMoney(data.aging[k])}</p>
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="sales" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No orders yet"
              head={["Order", "Date", "Type", "Status", "Payment", "Total"]}
              rows={data.orders.map((o) => [
                <Link key="o" href={`/sales/orders/${o.id}`} className="font-medium hover:underline">{o.orderNumber}</Link>,
                fmtDate(o.orderDate),
                o.type.replace("_", " "),
                <StatusBadge key="s" status={o.status} />,
                <StatusBadge key="p" status={o.paymentStatus} />,
                <Money key="t" value={o.total} />,
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="invoices" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No invoices"
              head={["Invoice", "Issued", "Due", "Status", "Total", "Balance"]}
              rows={data.invoices.map((i) => [
                <Link key="i" href={`/sales/invoices/${i.id}`} className="font-medium hover:underline">{i.invoiceNumber}</Link>,
                fmtDate(i.issueDate),
                fmtDate(i.dueDate),
                <StatusBadge key="s" status={effectiveInvoiceStatus(i, data.now)} />,
                <Money key="t" value={i.total} />,
                <Money key="b" value={invoiceBalance(i)} />,
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="payments" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No payments recorded"
              head={["Receipt", "Date", "Method", "Invoice", "Collected by", "Amount"]}
              rows={data.payments.map((p) => [
                <span key="r" className="font-medium">{p.receiptNumber}{p.status === "voided" && <StatusBadge status="voided" className="ml-2" />}</span>,
                fmtDateTime(p.receivedAt),
                PAYMENT_METHOD_LABELS[p.method],
                p.invoiceId ? lk.invoices.get(p.invoiceId)?.invoiceNumber : "Opening balance",
                lk.employees.get(p.collectedBy ?? "")?.name ?? "Office",
                <Money key="a" value={p.amount} />,
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="visits" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No visits"
              head={["Scheduled", "Representative", "Status", "Check-in", "Check-out", "Sales"]}
              rows={data.visits.slice(0, 50).map((v) => [
                fmtDateTime(v.scheduledAt),
                lk.employees.get(v.salesRepId)?.name,
                <StatusBadge key="s" status={v.status} />,
                fmtDateTime(v.checkInAt),
                fmtDateTime(v.checkOutAt),
                <Money key="m" value={visitOutcome(db, v).sales} />,
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="deliveries" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No deliveries"
              head={["Delivery", "Scheduled", "Vehicle", "Status", "Completed"]}
              rows={data.deliveries.map((d) => [
                <Link key="d" href={`/deliveries/${d.id}`} className="font-medium hover:underline">{d.deliveryNumber}</Link>,
                fmtDateTime(d.scheduledFor),
                lk.vehicles.get(d.vehicleId ?? "")?.name ?? "Unassigned",
                <StatusBadge key="s" status={d.status} />,
                fmtDateTime(d.completedAt),
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="returns" className="mt-4">
          <Panel bodyClassName="p-0">
            <MiniTable
              empty="No returns"
              head={["Return", "Date", "Product", "Qty", "Reason", "Status", "Credit"]}
              rows={data.returns.map((r) => [
                <span key="n" className="font-medium">{r.returnNumber}</span>,
                fmtDate(r.createdAt),
                lk.products.get(r.productId)?.name,
                r.quantity,
                RETURN_REASON_LABELS[r.reason],
                <StatusBadge key="s" status={r.status} />,
                <Money key="c" value={r.creditAmount} />,
              ])}
            />
          </Panel>
        </TabsContent>

        <TabsContent value="notes" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Panel title="Notes">
            {can("customers.manage") || can("visits.manage") ? (
              <form
                className="mb-4 grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addNote.mutate(note);
                }}
              >
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Add a note about this customer…" aria-label="New note" />
                <Button type="submit" size="sm" className="justify-self-end" disabled={!note.trim() || addNote.isPending}>
                  <Plus /> Add note
                </Button>
              </form>
            ) : null}
            <ul className="space-y-3">
              {customer.notes.map((n) => (
                <li key={n.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                  <p>{n.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {n.author} · {fmtDateTime(n.createdAt)}
                  </p>
                </li>
              ))}
              {!customer.notes.length && <li className="text-sm text-muted-foreground">No notes yet.</li>}
            </ul>
          </Panel>
          <Panel title="Follow-up reminders">
            <form
              className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                addFu.mutate(fu);
              }}
            >
              <Input value={fu.text} onChange={(e) => setFu({ ...fu, text: e.target.value })} placeholder="e.g. Call about overdue invoice" aria-label="Follow-up" />
              <Input type="date" value={fu.dueDate} onChange={(e) => setFu({ ...fu, dueDate: e.target.value })} aria-label="Due date" className="sm:w-40" />
              <Button type="submit" size="sm" className="h-8" disabled={!fu.text.trim() || addFu.isPending}>
                <Plus /> Add
              </Button>
            </form>
            <ul className="space-y-2">
              {[...customer.followUps].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((f) => {
                const overdue = !f.done && f.dueDate < toISODate(new Date());
                return (
                  <li key={f.id} className="flex items-center gap-3 rounded-lg border p-2.5 text-sm">
                    <Checkbox checked={f.done} onCheckedChange={() => toggleFu.mutate(f.id)} aria-label="Mark done" />
                    <span className={f.done ? "flex-1 text-muted-foreground line-through" : "flex-1"}>{f.text}</span>
                    <span className={`text-xs ${overdue ? "font-medium text-red-600" : "text-muted-foreground"}`}>{fmtDate(f.dueDate)}</span>
                  </li>
                );
              })}
              {!customer.followUps.length && <li className="text-sm text-muted-foreground">No follow-ups scheduled.</li>}
            </ul>
          </Panel>
        </TabsContent>
      </Tabs>

      <CustomerFormDialog open={edit} onOpenChange={setEdit} customer={customer} />
      <RecordPaymentDialog open={pay} onOpenChange={setPay} customerId={customer.id} />
      <ConfirmDialog
        open={statusDialog}
        onOpenChange={setStatusDialog}
        title={customer.status === "active" ? `Deactivate ${customer.businessName}?` : `Activate ${customer.businessName}?`}
        description={customer.status === "active" ? "Inactive customers cannot place new orders. History and balances are kept." : "The customer will be able to place orders again."}
        confirmLabel={customer.status === "active" ? "Deactivate" : "Activate"}
        destructive={customer.status === "active"}
        onConfirm={() => {
          status.mutate(customer.status === "active" ? "inactive" : "active");
          setStatusDialog(false);
        }}
      />
    </div>
  );
}
