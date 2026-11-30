"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, Ban, Banknote, CircleDollarSign, Hourglass, Wallet } from "lucide-react";
import type { Invoice, Payment } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Money, Panel, ProgressBar } from "@/components/shared/misc";
import { axisProps, ChartTooltip, gridProps, moneyTick } from "@/components/shared/charts";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { formatMoney, formatPercent, fromMinor } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { exportRows, stamp } from "@/lib/excel";
import { AGING_LABELS, agingBucket, agingReport, type AgingBucket, daysOverdue, effectiveInvoiceStatus, invoiceBalance, openInvoices } from "@/lib/domain/invoices";
import { collectionsInRange, receivablesSummary } from "@/lib/domain/analytics";
import { customerOutstanding, voidPayment } from "@/lib/domain/payments";
import { RecordPaymentDialog } from "./record-payment-dialog";

const AGING_COLORS: Record<AgingBucket, string> = { current: "#10b981", d1_30: "#f2a600", d31_60: "#f47230", d61_90: "#e5484d", d90_plus: "#b42318" };

export function PaymentsPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const params = useSearchParams();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));
  const [method, setMethod] = useState("");
  const [rep, setRep] = useState("");
  const [van, setVan] = useState("");
  const [bucket, setBucket] = useState("");
  const [pay, setPay] = useState<{ customerId?: string; invoiceId?: string } | null>(null);
  const [voiding, setVoiding] = useState<Payment | null>(null);
  const now = useMemo(() => new Date(), []);

  const ar = useMemo(() => receivablesSummary(db, now), [db, now]);
  const aging = useMemo(() => agingReport(db, now), [db, now]);
  const collections = useMemo(() => collectionsInRange(db, range.range), [db, range]);
  const payments = useMemo(
    () => db.payments.filter((p) => collections.includes(p) || (p.status === "voided" && p.receivedAt >= range.range.from.toISOString())).filter((p) => (!method || p.method === method) && (!rep || p.collectedBy === rep) && (!van || p.vehicleId === van)).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [db.payments, collections, method, rep, van, range],
  );
  const open = useMemo(() => openInvoices(db).filter((i) => !bucket || agingBucket(i, now) === bucket).sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [db, bucket, now]);

  const byRep = useMemo(() => {
    const m = new Map<string, { name: string; amount: number; count: number; cash: number }>();
    for (const p of collections) {
      const k = p.collectedBy ?? "office";
      const e = m.get(k) ?? { name: lk.employees.get(k)?.name ?? "Office", amount: 0, count: 0, cash: 0 };
      e.amount += p.amount;
      e.count++;
      if (p.method === "cash") e.cash += p.amount;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }, [collections, lk]);
  const byVan = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of collections) if (p.vehicleId) m.set(p.vehicleId, (m.get(p.vehicleId) ?? 0) + p.amount);
    return [...m.entries()].map(([id, amount]) => ({ label: lk.vehicles.get(id)?.name ?? "—", amount })).sort((a, b) => b.amount - a.amount);
  }, [collections, lk]);

  const balances = useMemo(
    () =>
      db.customers
        .map((c) => ({ c, outstanding: customerOutstanding(db, c.id), overdue: openInvoices(db).filter((i) => i.customerId === c.id && effectiveInvoiceStatus(i, now) === "overdue").reduce((s, i) => s + invoiceBalance(i), 0) }))
        .filter((x) => x.outstanding > 0)
        .sort((a, b) => b.outstanding - a.outstanding),
    [db, now],
  );

  const voidCmd = useCommand((d, ctx, input: { id: string; reason: string }) => voidPayment(d, ctx, input.id, input.reason), { rpc: "void_payment", success: "Payment voided and invoice balance restored", onSuccess: () => setVoiding(null) });

  const payColumns = useMemo<ColumnDef<Payment, unknown>[]>(
    () => [
      { accessorKey: "receiptNumber", header: "Receipt", cell: ({ row }) => <span className="font-medium">{row.original.receiptNumber}</span> },
      { accessorKey: "receivedAt", header: "Date", cell: ({ row }) => <span className="text-muted-foreground">{fmtDateTime(row.original.receivedAt)}</span> },
      { id: "customer", header: "Customer", accessorFn: (p) => lk.customers.get(p.customerId)?.businessName ?? "", cell: ({ row, getValue }) => <Link href={`/customers/${row.original.customerId}?tab=payments`} className="hover:underline">{String(getValue())}</Link> },
      { id: "invoice", header: "Applied to", accessorFn: (p) => (p.invoiceId ? lk.invoices.get(p.invoiceId)?.invoiceNumber : "Opening balance") ?? "" },
      { accessorKey: "method", header: "Method", cell: ({ row }) => <div>{PAYMENT_METHOD_LABELS[row.original.method]}{row.original.reference && <div className="text-xs text-muted-foreground">{row.original.reference}</div>}</div> },
      { id: "collector", header: "Collected by", accessorFn: (p) => lk.employees.get(p.collectedBy ?? "")?.name ?? "Office" },
      { accessorKey: "amount", header: "Amount", cell: ({ row }) => <Money value={row.original.amount} className={row.original.status === "voided" ? "line-through opacity-60" : ""} />, meta: { align: "right" } },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status === "voided" ? "voided" : "paid"} label={row.original.status === "voided" ? "Voided" : "Received"} /> },
      ...(can("payments.void")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: Payment } }) =>
                row.original.status === "completed" && (
                  <Button size="icon-sm" variant="ghost" aria-label={`Void ${row.original.receiptNumber}`} onClick={() => setVoiding(row.original)}>
                    <Ban />
                  </Button>
                ),
            } as ColumnDef<Payment, unknown>,
          ]
        : []),
    ],
    [lk, can],
  );

  const invColumns = useMemo<ColumnDef<Invoice, unknown>[]>(
    () => [
      { accessorKey: "invoiceNumber", header: "Invoice", cell: ({ row }) => <Link href={`/sales/invoices/${row.original.id}`} className="font-medium hover:underline">{row.original.invoiceNumber}</Link> },
      { id: "customer", header: "Customer", accessorFn: (i) => lk.customers.get(i.customerId)?.businessName ?? "" },
      { accessorKey: "dueDate", header: "Due", cell: ({ row }) => fmtDate(row.original.dueDate) },
      { id: "days", header: "Days overdue", accessorFn: (i) => daysOverdue(i, now), cell: ({ getValue }) => <span className={Number(getValue()) > 0 ? "font-medium text-red-600" : "text-muted-foreground"}>{Number(getValue()) || "—"}</span>, meta: { align: "right" } },
      { id: "bucket", header: "Aging", accessorFn: (i) => agingBucket(i, now), cell: ({ getValue }) => <span className="text-xs">{AGING_LABELS[getValue() as AgingBucket]}</span> },
      { id: "balance", header: "Balance", accessorFn: invoiceBalance, cell: ({ getValue }) => <Money value={Number(getValue())} className="font-medium" />, meta: { align: "right" } },
      { id: "status", header: "Status", accessorFn: (i) => effectiveInvoiceStatus(i, now), cell: ({ getValue }) => <StatusBadge status={String(getValue())} /> },
      ...(can("payments.record")
        ? [
            {
              id: "pay",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: Invoice } }) => (
                <Button size="xs" variant="outline" onClick={() => setPay({ customerId: row.original.customerId, invoiceId: row.original.id })}>
                  Collect
                </Button>
              ),
            } as ColumnDef<Invoice, unknown>,
          ]
        : []),
    ],
    [lk, can, now],
  );

  const collectedTotal = collections.reduce((s, p) => s + p.amount, 0);
  const agingData = (Object.keys(aging) as AgingBucket[]).map((k) => ({ key: k, label: AGING_LABELS[k], value: aging[k] }));
  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments & collections"
        description="Operational receivables tracking — receipts, outstanding invoices, aging and collection performance. Not a statutory accounting ledger."
        actions={
          can("payments.record") && (
            <Button onClick={() => setPay({})}>
              <CircleDollarSign /> Record payment
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total outstanding" value={formatMoney(ar.total, { compact: true })} hint={`${ar.openCount} open invoices`} icon={Wallet} tone="info" />
        <StatCard label="Current (not due)" value={formatMoney(ar.current, { compact: true })} hint="incl. opening balances" icon={Hourglass} tone="success" />
        <StatCard label="Overdue" value={formatMoney(ar.overdue, { compact: true })} hint={`${ar.overdueCount} invoices`} icon={AlertCircle} tone="danger" />
        <StatCard label="Collected in period" value={formatMoney(collectedTotal, { compact: true })} hint={`${collections.length} receipts`} icon={Banknote} />
        <StatCard label="Cash collected" value={formatMoney(collections.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0), { compact: true })} hint="reconciled in settlements" icon={Banknote} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Receivables aging" description="Open balances by days past due (AED)" className="xl:col-span-2">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agingData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
                <Bar dataKey="value" name="Outstanding" radius={[4, 4, 0, 0]} maxBarSize={48} onClick={(d) => setBucket(String((d as unknown as { key: string }).key))} className="cursor-pointer">
                  {agingData.map((a) => (
                    <Cell key={a.key} fill={AGING_COLORS[a.key]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-2 text-center text-xs">
            {agingData.map((a) => (
              <button key={a.key} type="button" onClick={() => setBucket(bucket === a.key ? "" : a.key)} className={`rounded-md border p-1.5 ${bucket === a.key ? "border-foreground" : ""}`}>
                <div className="text-muted-foreground">{a.label}</div>
                <div className="font-semibold">{formatMoney(a.value, { compact: true })}</div>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Collection by representative" description="Receipts in period">
          <ul className="space-y-3">
            {byRep.slice(0, 7).map((r) => (
              <li key={r.name}>
                <div className="flex justify-between text-sm">
                  <span className="truncate">{r.name}</span>
                  <span className="tabular font-medium">{formatMoney(r.amount, { compact: true })}</span>
                </div>
                <ProgressBar value={byRep[0] ? r.amount / byRep[0].amount : 0} className="mt-1" />
                <p className="mt-0.5 text-[11px] text-muted-foreground">{r.count} receipts · {formatPercent(r.amount ? r.cash / r.amount : 0, 0)} cash</p>
              </li>
            ))}
            {!byRep.length && <li className="text-sm text-muted-foreground">No collections in this period.</li>}
          </ul>
        </Panel>
      </div>

      <Tabs defaultValue={params.get("tab") ?? "outstanding"}>
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="outstanding">Outstanding invoices ({open.length})</TabsTrigger>
          <TabsTrigger value="collections">Collections</TabsTrigger>
          <TabsTrigger value="balances">Customer balances & credit</TabsTrigger>
          <TabsTrigger value="vans">Collection by van</TabsTrigger>
        </TabsList>
        <TabsContent value="outstanding" className="mt-3">
          <DataTable
            data={open}
            columns={invColumns}
            searchText={(i) => `${i.invoiceNumber} ${lk.customers.get(i.customerId)?.businessName}`}
            toolbar={<AppSelect size="sm" className="w-40" aria-label="Aging" allowEmpty emptyLabel="All aging" value={bucket} onChange={setBucket} options={(Object.keys(AGING_LABELS) as AgingBucket[]).map((k) => ({ value: k, label: AGING_LABELS[k] }))} />}
            onExport={(list) => exportRows(`outstanding-invoices-${stamp()}`, list.map((i) => ({ Invoice: i.invoiceNumber, Customer: lk.customers.get(i.customerId)?.businessName, Due: i.dueDate, "Days overdue": daysOverdue(i, now), Aging: AGING_LABELS[agingBucket(i, now)], "Balance (AED)": fromMinor(invoiceBalance(i)) })), "Outstanding")}
          />
        </TabsContent>
        <TabsContent value="collections" className="mt-3">
          <DataTable
            data={payments}
            columns={payColumns}
            searchText={(p) => `${p.receiptNumber} ${lk.customers.get(p.customerId)?.businessName} ${p.reference ?? ""}`}
            toolbar={
              <>
                <DateRangeFilter value={range} onChange={setRange} />
                <AppSelect size="sm" className="w-36" aria-label="Method" allowEmpty emptyLabel="All methods" value={method} onChange={setMethod} options={(["cash", "bank_transfer", "card", "cheque"] as const).map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />
                <AppSelect size="sm" className="w-36" aria-label="Representative" allowEmpty emptyLabel="All reps" value={rep} onChange={setRep} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} />
                <AppSelect size="sm" className="w-28" aria-label="Van" allowEmpty emptyLabel="All vans" value={van} onChange={setVan} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />
              </>
            }
            onExport={(list) => exportRows(`collections-${stamp()}`, list.map((p) => ({ Receipt: p.receiptNumber, Date: p.receivedAt, Customer: lk.customers.get(p.customerId)?.businessName, Invoice: p.invoiceId ? lk.invoices.get(p.invoiceId)?.invoiceNumber : "Opening balance", Method: PAYMENT_METHOD_LABELS[p.method], Reference: p.reference ?? "", "Collected by": lk.employees.get(p.collectedBy ?? "")?.name ?? "Office", Van: lk.vehicles.get(p.vehicleId ?? "")?.name ?? "", "Amount (AED)": fromMinor(p.amount), Status: p.status })), "Collections")}
          />
        </TabsContent>
        <TabsContent value="balances" className="mt-3">
          <Panel bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Customer</th>
                    <th className="px-4 py-2 text-right font-medium">Credit limit</th>
                    <th className="px-4 py-2 text-right font-medium">Outstanding</th>
                    <th className="px-4 py-2 text-right font-medium">Overdue</th>
                    <th className="w-48 px-4 py-2 font-medium">Utilisation</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {balances.slice(0, 60).map(({ c, outstanding, overdue }) => {
                    const util = c.creditLimit ? outstanding / c.creditLimit : 1;
                    return (
                      <tr key={c.id} className="border-t">
                        <td className="px-4 py-2"><Link href={`/customers/${c.id}`} className="font-medium hover:underline">{c.businessName}</Link><div className="text-xs text-muted-foreground">{c.code}</div></td>
                        <td className="px-4 py-2 text-right"><Money value={c.creditLimit} muted /></td>
                        <td className="px-4 py-2 text-right font-medium"><Money value={outstanding} /></td>
                        <td className="px-4 py-2 text-right"><Money value={overdue} className={overdue ? "text-red-600" : "text-muted-foreground"} /></td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2">
                            <ProgressBar value={util} tone={util > 1 ? "danger" : util > 0.8 ? "warning" : "brand"} />
                            <span className="tabular w-12 text-right text-xs">{formatPercent(util, 0)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right">{can("payments.record") && <Button size="xs" variant="outline" onClick={() => setPay({ customerId: c.id })}>Collect</Button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </TabsContent>
        <TabsContent value="vans" className="mt-3">
          <Panel title="Collections by van" description="Receipts attributed to the van that collected them">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byVan} margin={{ left: 0, right: 8, top: 8 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
                  <Bar dataKey="amount" name="Collected" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </TabsContent>
      </Tabs>

      <RecordPaymentDialog open={!!pay} onOpenChange={(o) => !o && setPay(null)} customerId={pay?.customerId} invoiceId={pay?.invoiceId} />
      <ConfirmDialog
        open={!!voiding}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={`Void ${voiding?.receiptNumber}?`}
        description={`${formatMoney(voiding?.amount ?? 0)} will be added back to the invoice balance.`}
        reasonLabel="Reason for voiding"
        confirmLabel="Void payment"
        destructive
        pending={voidCmd.isPending}
        onConfirm={(reason) => voiding && voidCmd.mutate({ id: voiding.id, reason })}
      />
    </div>
  );
}
