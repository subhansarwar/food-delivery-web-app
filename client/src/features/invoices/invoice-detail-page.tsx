"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CircleDollarSign, Download, Printer, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money, Panel } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { effectiveInvoiceStatus, invoiceBalance } from "@/lib/domain/invoices";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { RecordPaymentDialog } from "@/features/payments/record-payment-dialog";
import { downloadInvoicePdf } from "./invoice-pdf";

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [pay, setPay] = useState(false);
  const invoice = db.invoices.find((i) => i.id === id);
  if (!invoice) return <EmptyState title="Invoice not found" action={<Button render={<Link href="/sales/invoices" />}>Back to invoices</Button>} />;

  const s = db.settings;
  const customer = lk.customers.get(invoice.customerId);
  const order = lk.orders.get(invoice.orderId);
  const payments = db.payments.filter((p) => p.invoiceId === invoice.id && p.status === "completed");
  const credits = db.returns.filter((r) => r.invoiceId === invoice.id && r.status === "approved" && r.creditApplied > 0);
  const status = effectiveInvoiceStatus(invoice, new Date());
  const balance = invoice.status === "cancelled" ? 0 : invoiceBalance(invoice);
  const taxGroups = invoice.lines.reduce<Record<number, { taxable: number; tax: number }>>((acc, l) => {
    const g = acc[l.taxRateBps] ?? { taxable: 0, tax: 0 };
    g.taxable += l.quantity * l.unitPrice - l.discount;
    g.tax += l.tax;
    acc[l.taxRateBps] = g;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/sales/invoices", label: "Invoices" }}
        title={invoice.invoiceNumber}
        badge={<StatusBadge status={status} />}
        description={`${customer?.businessName} · due ${fmtDate(invoice.dueDate)}`}
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> Print
            </Button>
            <Button variant="outline" onClick={() => downloadInvoicePdf(invoice, customer, s, payments)}>
              <Download /> PDF
            </Button>
            {balance > 0 && can("payments.record") && (
              <Button onClick={() => setPay(true)}>
                <CircleDollarSign /> Record payment
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <article className="print-area overflow-hidden rounded-xl border bg-white text-slate-900 shadow-sm">
          <header className="flex flex-wrap items-start justify-between gap-4 bg-[#0F172A] px-8 py-6 text-white">
            <div className="flex items-center gap-3">
              {s.company.logoDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.company.logoDataUrl} alt="" className="size-12 rounded-lg bg-white object-contain p-1" />
              ) : (
                <span className="flex size-12 items-center justify-center rounded-lg bg-emerald-500">
                  <Truck className="size-6" />
                </span>
              )}
              <div>
                <p className="text-lg font-semibold">{s.company.name}</p>
                <p className="text-xs text-slate-300">
                  {s.company.address.line1}, {s.company.address.area}, {s.company.address.city}
                </p>
                <p className="text-xs text-slate-300">
                  TRN {s.company.trn} · {s.company.phone}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xl font-semibold tracking-wide">{s.tax.enabled ? "TAX INVOICE" : "INVOICE"}</p>
              <p className="text-sm text-emerald-300">{invoice.invoiceNumber}</p>
            </div>
          </header>
          <div className="h-1 bg-emerald-500" />
          <div className="grid gap-6 px-8 py-6 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Bill to</p>
              <p className="mt-1 font-semibold">{customer?.businessName}</p>
              <p className="text-sm text-slate-600">{customer?.contactPerson}</p>
              <p className="text-sm text-slate-600">
                {customer?.address.line1}, {customer?.address.area}, {customer?.address.city}, {customer?.address.emirate}
              </p>
              {customer?.trn && <p className="text-sm text-slate-600">TRN {customer.trn}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-y-1 text-sm sm:justify-self-end">
              <dt className="text-slate-500">Issue date</dt>
              <dd className="text-right font-medium">{fmtDate(invoice.issueDate)}</dd>
              <dt className="text-slate-500">Due date</dt>
              <dd className="text-right font-medium">{fmtDate(invoice.dueDate)}</dd>
              <dt className="text-slate-500">Order</dt>
              <dd className="text-right font-medium">{order?.orderNumber}</dd>
              <dt className="text-slate-500">Payment</dt>
              <dd className="text-right font-medium">{PAYMENT_METHOD_LABELS[invoice.paymentMethod]}</dd>
            </dl>
          </div>
          <div className="overflow-x-auto px-8">
            <table className="w-full text-sm">
              <thead className="border-y bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-2 font-medium">Description</th>
                  <th className="px-2 py-2 text-right font-medium">Qty</th>
                  <th className="px-2 py-2 text-right font-medium">Unit price</th>
                  <th className="px-2 py-2 text-right font-medium">Discount</th>
                  <th className="px-2 py-2 text-right font-medium">{s.tax.label}</th>
                  <th className="py-2 pl-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((l) => (
                  <tr key={l.productId} className="border-b border-slate-100">
                    <td className="py-2 pr-2">{l.description}</td>
                    <td className="tabular px-2 py-2 text-right">{l.quantity}</td>
                    <td className="px-2 py-2 text-right"><Money value={l.unitPrice} /></td>
                    <td className="px-2 py-2 text-right"><Money value={l.discount} /></td>
                    <td className="px-2 py-2 text-right"><Money value={l.tax} /> <span className="text-xs text-slate-400">({l.taxRateBps / 100}%)</span></td>
                    <td className="py-2 pl-2 text-right font-medium"><Money value={l.total} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-6 px-8 py-6 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Tax breakdown</p>
              <table className="mt-2 w-full text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="text-left font-medium">Rate</th>
                    <th className="text-right font-medium">Taxable amount</th>
                    <th className="text-right font-medium">{s.tax.label}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(taxGroups).map(([rate, g]) => (
                    <tr key={rate}>
                      <td>{Number(rate) / 100}%</td>
                      <td className="text-right"><Money value={g.taxable} /></td>
                      <td className="text-right"><Money value={g.tax} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="space-y-1 text-sm sm:justify-self-end sm:min-w-64">
              <div className="flex justify-between gap-6"><dt className="text-slate-500">Subtotal</dt><dd><Money value={invoice.subtotal} /></dd></div>
              <div className="flex justify-between gap-6"><dt className="text-slate-500">Discounts</dt><dd><Money value={-invoice.discountTotal} /></dd></div>
              <div className="flex justify-between gap-6"><dt className="text-slate-500">{s.tax.label}</dt><dd><Money value={invoice.taxTotal} /></dd></div>
              <div className="flex justify-between gap-6 border-t pt-1 font-semibold"><dt>Total</dt><dd><Money value={invoice.total} /></dd></div>
              <div className="flex justify-between gap-6"><dt className="text-slate-500">Paid</dt><dd><Money value={-invoice.amountPaid} /></dd></div>
              {invoice.amountCredited > 0 && <div className="flex justify-between gap-6"><dt className="text-slate-500">Credit notes</dt><dd><Money value={-invoice.amountCredited} /></dd></div>}
              <div className="flex justify-between gap-6 rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800"><dt>Balance due</dt><dd><Money value={balance} /></dd></div>
            </dl>
          </div>
          <footer className="border-t bg-slate-50 px-8 py-3 text-center text-[11px] text-slate-500">
            Demonstration document generated by Food Distributions Pro. Not a certified tax invoice — tax configuration must be validated before production use.
          </footer>
        </article>

        <div className="no-print space-y-4">
          <Panel title="Payment history">
            <ul className="space-y-2 text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span>
                    <span className="block font-medium">{p.receiptNumber}</span>
                    <span className="text-xs text-muted-foreground">{fmtDateTime(p.receivedAt)} · {PAYMENT_METHOD_LABELS[p.method]}</span>
                  </span>
                  <Money value={p.amount} />
                </li>
              ))}
              {credits.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span>
                    <span className="block font-medium">Credit · {r.returnNumber}</span>
                    <span className="text-xs text-muted-foreground">Approved return</span>
                  </span>
                  <Money value={r.creditApplied} />
                </li>
              ))}
              {!payments.length && !credits.length && <li className="text-muted-foreground">No payments yet.</li>}
            </ul>
          </Panel>
          <Panel title="Outstanding">
            <p className="text-2xl font-semibold">{formatMoney(balance)}</p>
            <p className="text-xs text-muted-foreground">{status === "overdue" ? "Overdue — follow up with the customer." : status === "paid" ? "Settled in full." : `Due ${fmtDate(invoice.dueDate)}`}</p>
          </Panel>
        </div>
      </div>
      <RecordPaymentDialog open={pay} onOpenChange={setPay} customerId={invoice.customerId} invoiceId={invoice.id} />
    </div>
  );
}
