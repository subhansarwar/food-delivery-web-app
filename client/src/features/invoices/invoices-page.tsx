"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, CheckCircle2, FileText, Hourglass } from "lucide-react";
import type { InvoiceStatus } from "@/types/domain";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money } from "@/components/shared/misc";
import { useDbState, useLookups } from "@/hooks/use-app";
import { fmtDate, inRange } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { daysOverdue, effectiveInvoiceStatus, invoiceBalance } from "@/lib/domain/invoices";
import { exportRows, stamp } from "@/lib/excel";
import { statusLabel } from "@/lib/labels";

const STATUSES: InvoiceStatus[] = ["unpaid", "partially_paid", "paid", "overdue", "cancelled"];

export function InvoicesPage() {
  const db = useDbState();
  const lk = useLookups();
  const router = useRouter();
  const params = useSearchParams();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [allDates, setAllDates] = useState(!!params.get("status"));
  const now = useMemo(() => new Date(), []);

  const rows = useMemo(
    () =>
      db.invoices
        .map((i) => ({ ...i, effective: effectiveInvoiceStatus(i, now) }))
        .filter((i) => (allDates || inRange(`${i.issueDate}T12:00:00`, range.range)) && (!status || i.effective === status))
        .sort((a, b) => b.invoiceNumber.localeCompare(a.invoiceNumber)),
    [db.invoices, range, status, allDates, now],
  );
  type Row = (typeof rows)[number];

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { accessorKey: "invoiceNumber", header: "Invoice", cell: ({ row }) => <Link href={`/sales/invoices/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{row.original.invoiceNumber}</Link> },
      { id: "customer", header: "Customer", accessorFn: (i) => lk.customers.get(i.customerId)?.businessName ?? "", cell: ({ getValue }) => <span className="block max-w-60 truncate">{String(getValue())}</span> },
      { id: "order", header: "Order", accessorFn: (i) => lk.orders.get(i.orderId)?.orderNumber ?? "", cell: ({ row, getValue }) => <Link href={`/sales/orders/${row.original.orderId}`} onClick={(e) => e.stopPropagation()} className="text-muted-foreground hover:underline">{String(getValue())}</Link> },
      { accessorKey: "issueDate", header: "Issued", cell: ({ row }) => fmtDate(row.original.issueDate) },
      {
        accessorKey: "dueDate",
        header: "Due",
        cell: ({ row }) => (
          <div>
            {fmtDate(row.original.dueDate)}
            {row.original.effective === "overdue" && <div className="text-[11px] text-red-600">{daysOverdue(row.original, now)} days overdue</div>}
          </div>
        ),
      },
      { accessorKey: "total", header: "Total", cell: ({ row }) => <Money value={row.original.total} />, meta: { align: "right" } },
      { id: "balance", header: "Balance", accessorFn: (i) => (i.status === "cancelled" ? 0 : invoiceBalance(i)), cell: ({ getValue }) => <Money value={Number(getValue())} muted={Number(getValue()) === 0} />, meta: { align: "right" } },
      { accessorKey: "effective", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.effective} /> },
    ],
    [lk, now],
  );

  const open = db.invoices.filter((i) => i.status !== "cancelled");
  const overdue = open.filter((i) => effectiveInvoiceStatus(i, now) === "overdue");
  return (
    <div className="space-y-6">
      <PageHeader title="Invoices" description="Invoices generated from confirmed sales orders. Demo documents are not certified tax invoices; tax settings are configurable." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Invoices issued" value={open.length} hint="all time" icon={FileText} />
        <StatCard label="Outstanding" value={formatMoney(open.reduce((s, i) => s + invoiceBalance(i), 0), { compact: true })} hint={`${open.filter((i) => invoiceBalance(i) > 0).length} open`} icon={Hourglass} tone="warning" />
        <StatCard label="Overdue" value={formatMoney(overdue.reduce((s, i) => s + invoiceBalance(i), 0), { compact: true })} hint={`${overdue.length} invoices`} icon={AlertCircle} tone="danger" />
        <StatCard label="Fully paid" value={open.filter((i) => i.status === "paid").length} hint="invoices" icon={CheckCircle2} tone="success" />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(i) => `${i.invoiceNumber} ${lk.customers.get(i.customerId)?.businessName} ${lk.orders.get(i.orderId)?.orderNumber}`}
        searchPlaceholder="Search invoice, customer, order…"
        onRowClick={(i) => router.push(`/sales/invoices/${i.id}`)}
        onExport={(list) =>
          exportRows(
            `invoices-${stamp()}`,
            list.map((i) => ({
              Invoice: i.invoiceNumber,
              Customer: lk.customers.get(i.customerId)?.businessName,
              Order: lk.orders.get(i.orderId)?.orderNumber,
              "Issue date": i.issueDate,
              "Due date": i.dueDate,
              Status: statusLabel(i.effective),
              "Subtotal (AED)": fromMinor(i.subtotal),
              "Discount (AED)": fromMinor(i.discountTotal),
              "VAT (AED)": fromMinor(i.taxTotal),
              "Total (AED)": fromMinor(i.total),
              "Paid (AED)": fromMinor(i.amountPaid),
              "Credited (AED)": fromMinor(i.amountCredited),
              "Balance (AED)": fromMinor(i.status === "cancelled" ? 0 : invoiceBalance(i)),
            })),
            "Invoices",
          )
        }
        toolbar={
          <>
            {!allDates && <DateRangeFilter value={range} onChange={setRange} />}
            <AppSelect size="sm" className="w-40" aria-label="Dates" value={allDates ? "all" : "range"} onChange={(v) => setAllDates(v === "all")} options={[{ value: "range", label: "Issued in range" }, { value: "all", label: "All dates" }]} />
            <AppSelect size="sm" className="w-40" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} placeholder="Status" />
          </>
        }
      />
    </div>
  );
}
