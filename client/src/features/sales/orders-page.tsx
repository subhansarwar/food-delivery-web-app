"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ClipboardList, FilePen, Plus, ShoppingCart, Truck } from "lucide-react";
import type { SalesOrder } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { fmtDateTime, inRange } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { exportWorkbook, stamp } from "@/lib/excel";

export const ORDER_TYPE_LABELS = { van_sale: "Van sale", pre_order: "Pre-order", wholesale: "Wholesale" } as const;

export function OrdersPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const params = useSearchParams();
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [payment, setPayment] = useState("");
  const [type, setType] = useState("");
  const [rep, setRep] = useState("");
  const [vehicle, setVehicle] = useState("");

  const rows = useMemo(
    () =>
      db.orders
        .filter(
          (o) =>
            (o.status === "draft" || inRange(o.orderDate, range.range)) &&
            (!status || o.status === status) &&
            (!payment || o.paymentStatus === payment) &&
            (!type || o.type === type) &&
            (!rep || o.salesRepId === rep) &&
            (!vehicle || o.vehicleId === vehicle),
        )
        .sort((a, b) => b.orderDate.localeCompare(a.orderDate)),
    [db.orders, range, status, payment, type, rep, vehicle],
  );

  const columns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        accessorKey: "orderNumber",
        header: "Order",
        cell: ({ row }) => (
          <div>
            <Link href={`/sales/orders/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">
              {row.original.orderNumber}
            </Link>
            <div className="text-xs text-muted-foreground">{ORDER_TYPE_LABELS[row.original.type]}</div>
          </div>
        ),
      },
      { id: "customer", header: "Customer", accessorFn: (o) => lk.customers.get(o.customerId)?.businessName ?? "", cell: ({ getValue }) => <span className="block max-w-56 truncate">{String(getValue())}</span> },
      { id: "rep", header: "Sales rep", accessorFn: (o) => lk.employees.get(o.salesRepId ?? "")?.name ?? "—" },
      { id: "van", header: "Van", accessorFn: (o) => lk.vehicles.get(o.vehicleId ?? "")?.name ?? "—" },
      { accessorKey: "orderDate", header: "Date", cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{fmtDateTime(row.original.orderDate)}</span> },
      { id: "items", header: "Items", accessorFn: (o) => o.items.length, meta: { align: "right" } },
      { accessorKey: "total", header: "Total", cell: ({ row }) => <Money value={row.original.total} />, meta: { align: "right" } },
      {
        accessorKey: "paymentStatus",
        header: "Payment",
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5">
            <StatusBadge status={row.original.status === "draft" || row.original.status === "cancelled" ? row.original.status : row.original.paymentStatus} />
            <span className="text-[11px] text-muted-foreground">{PAYMENT_METHOD_LABELS[row.original.paymentMethod]}</span>
          </div>
        ),
      },
      { accessorKey: "deliveryStatus", header: "Delivery", cell: ({ row }) => (row.original.type === "van_sale" ? <span className="text-xs text-muted-foreground">At point of sale</span> : <StatusBadge status={row.original.deliveryStatus} />) },
    ],
    [lk],
  );

  const exportOrders = (list: SalesOrder[]) =>
    exportWorkbook(`sales-orders-${stamp()}`, [
      {
        name: "Orders",
        rows: list.map((o) => ({
          "Order number": o.orderNumber,
          Type: ORDER_TYPE_LABELS[o.type],
          Status: o.status,
          Customer: lk.customers.get(o.customerId)?.businessName,
          "Sales rep": lk.employees.get(o.salesRepId ?? "")?.name ?? "",
          Van: lk.vehicles.get(o.vehicleId ?? "")?.name ?? "",
          "Order date": o.orderDate,
          "Payment method": PAYMENT_METHOD_LABELS[o.paymentMethod],
          "Payment status": o.paymentStatus,
          "Delivery status": o.deliveryStatus,
          "Subtotal (AED)": fromMinor(o.subtotal),
          "Discount (AED)": fromMinor(o.discountTotal),
          "VAT (AED)": fromMinor(o.taxTotal),
          "Total (AED)": fromMinor(o.total),
          "Paid (AED)": fromMinor(o.amountPaid),
        })),
      },
      {
        name: "Order lines",
        rows: list.flatMap((o) =>
          o.items.map((i) => ({
            "Order number": o.orderNumber,
            SKU: lk.products.get(i.productId)?.sku,
            Product: lk.products.get(i.productId)?.name,
            Quantity: i.quantity,
            "Unit price (AED)": fromMinor(i.unitPrice),
            "Discount (AED)": fromMinor(i.lineDiscount),
            "VAT (AED)": fromMinor(i.lineTax),
            "Line total (AED)": fromMinor(i.lineTotal),
          })),
        ),
      },
    ]);

  const sales = rows.filter((o) => o.status === "completed" || o.status === "confirmed");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales orders"
        description="Van sales, pre-booked orders and wholesale orders with stock, VAT and payment handling."
        actions={
          can("orders.create") && (
            <Button render={<Link href="/sales/orders/new" />}>
              <Plus /> New order
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Orders in period" value={sales.length} hint={formatMoney(sales.reduce((s, o) => s + o.total, 0), { compact: true })} icon={ShoppingCart} />
        <StatCard label="Draft orders" value={db.orders.filter((o) => o.status === "draft").length} hint="awaiting confirmation" icon={FilePen} tone="warning" />
        <StatCard label="Awaiting delivery" value={db.orders.filter((o) => o.status === "confirmed").length} hint="pre-orders & wholesale" icon={Truck} tone="info" href="/deliveries" />
        <StatCard label="Unpaid / partial" value={sales.filter((o) => o.paymentStatus !== "paid").length} hint="in period" icon={ClipboardList} tone="danger" href="/payments" />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(o) => `${o.orderNumber} ${lk.customers.get(o.customerId)?.businessName} ${lk.employees.get(o.salesRepId ?? "")?.name}`}
        searchPlaceholder="Search order, customer, rep…"
        onRowClick={(o) => router.push(`/sales/orders/${o.id}`)}
        onExport={exportOrders}
        toolbar={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            <AppSelect size="sm" className="w-32" aria-label="Status" allowEmpty emptyLabel="All statuses" value={status} onChange={setStatus} options={["draft", "confirmed", "completed", "cancelled"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} placeholder="Status" />
            <AppSelect size="sm" className="w-36" aria-label="Payment" allowEmpty emptyLabel="Any payment" value={payment} onChange={setPayment} options={[{ value: "unpaid", label: "Unpaid" }, { value: "partially_paid", label: "Partially paid" }, { value: "paid", label: "Paid" }]} placeholder="Payment" />
            <AppSelect size="sm" className="w-32" aria-label="Type" allowEmpty emptyLabel="All types" value={type} onChange={setType} options={Object.entries(ORDER_TYPE_LABELS).map(([value, label]) => ({ value, label }))} placeholder="Type" />
            <AppSelect size="sm" className="w-36" aria-label="Rep" allowEmpty emptyLabel="All reps" value={rep} onChange={setRep} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} placeholder="Rep" />
            <AppSelect size="sm" className="w-28" aria-label="Van" allowEmpty emptyLabel="All vans" value={vehicle} onChange={setVehicle} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} placeholder="Van" />
          </>
        }
      />
    </div>
  );
}
