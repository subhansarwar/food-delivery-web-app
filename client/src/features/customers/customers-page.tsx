"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { FileSpreadsheet, Plus, UserCheck, Users, Wallet, Star } from "lucide-react";
import type { Customer } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge, TonePill } from "@/components/shared/status-badge";
import { Money } from "@/components/shared/misc";
import { Field } from "@/components/shared/form-field";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { CUSTOMER_CATEGORY_LABELS, SEGMENT_LABELS, toOptions } from "@/lib/labels";
import { fmtDate } from "@/lib/dates";
import { formatMoney, fromMinor } from "@/lib/money";
import { exportRows, stamp } from "@/lib/excel";
import { assignCustomers } from "@/lib/domain/masterdata";
import { customerStats } from "./customer-stats";
import { CustomerFormDialog } from "./customer-form-dialog";

export function CustomersPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const params = useSearchParams();
  const [category, setCategory] = useState("");
  const [territory, setTerritory] = useState("");
  const [rep, setRep] = useState(params.get("rep") ?? "");
  const [status, setStatus] = useState("");
  const [segment, setSegment] = useState("");
  const [balance, setBalance] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [assign, setAssign] = useState<{ rows: Customer[]; clear: () => void } | null>(null);
  const [assignRep, setAssignRep] = useState("");
  const [assignTerritory, setAssignTerritory] = useState("");

  const stats = useMemo(() => customerStats(db), [db]);
  const rows = useMemo(
    () =>
      db.customers.filter(
        (c) =>
          (!category || c.category === category) &&
          (!territory || c.territoryId === territory) &&
          (!rep || c.salesRepId === rep) &&
          (!status || c.status === status) &&
          (!segment || c.segment === segment) &&
          (!balance || (balance === "outstanding" ? (stats.get(c.id)?.outstanding ?? 0) > 0 : (stats.get(c.id)?.outstanding ?? 0) > c.creditLimit * 0.8)),
      ),
    [db.customers, category, territory, rep, status, segment, balance, stats],
  );

  const bulk = useCommand((d, ctx, input: { ids: string[]; salesRepId?: string; territoryId?: string }) => assignCustomers(d, ctx, input.ids, input), {
    rpc: "assign_customers",
    success: (_r, i) => `${i.ids.length} customer(s) reassigned`,
    onSuccess: () => {
      assign?.clear();
      setAssign(null);
    },
  });

  const columns = useMemo<ColumnDef<Customer, unknown>[]>(
    () => [
      { accessorKey: "code", header: "ID", cell: ({ row }) => <span className="font-mono text-xs text-muted-foreground">{row.original.code}</span>, size: 90 },
      {
        accessorKey: "businessName",
        header: "Business",
        cell: ({ row }) => (
          <div className="min-w-0">
            <Link href={`/customers/${row.original.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
              {row.original.businessName}
            </Link>
            <div className="text-xs text-muted-foreground">
              {row.original.contactPerson} · {row.original.phone}
            </div>
          </div>
        ),
      },
      { id: "location", header: "Location", accessorFn: (c) => `${c.address.area}, ${c.address.emirate}`, cell: ({ getValue }) => <span className="text-sm">{String(getValue())}</span> },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            <span>{CUSTOMER_CATEGORY_LABELS[row.original.category]}</span>
            {row.original.segment === "key_account" && <TonePill tone="brand">Key account</TonePill>}
            {row.original.segment === "at_risk" && <TonePill tone="warning">At risk</TonePill>}
          </div>
        ),
      },
      { id: "rep", header: "Representative", accessorFn: (c) => lk.employees.get(c.salesRepId ?? "")?.name ?? "—" },
      { id: "sales", header: "Total sales", accessorFn: (c) => stats.get(c.id)?.totalSales ?? 0, cell: ({ getValue }) => <Money value={Number(getValue())} />, meta: { align: "right" } },
      {
        id: "outstanding",
        header: "Outstanding",
        accessorFn: (c) => stats.get(c.id)?.outstanding ?? 0,
        cell: ({ row, getValue }) => {
          const v = Number(getValue());
          const over = v > row.original.creditLimit;
          return <Money value={v} className={over ? "font-semibold text-red-600" : v > 0 ? "" : "text-muted-foreground"} />;
        },
        meta: { align: "right" },
      },
      { id: "lastVisit", header: "Last visit", accessorFn: (c) => stats.get(c.id)?.lastVisit ?? "", cell: ({ getValue }) => <span className="text-muted-foreground">{fmtDate(String(getValue()) || null)}</span> },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    ],
    [lk, stats],
  );

  const totalOutstanding = rows.reduce((s, c) => s + (stats.get(c.id)?.outstanding ?? 0), 0);
  const reps = db.employees.filter((e) => e.role === "sales_rep");

  const exportCustomers = (list: Customer[]) =>
    exportRows(
      `customers-${stamp()}`,
      list.map((c) => ({
        "Customer ID": c.code,
        "Business name": c.businessName,
        "Contact person": c.contactPerson,
        Phone: c.phone,
        Email: c.email ?? "",
        Category: CUSTOMER_CATEGORY_LABELS[c.category],
        Segment: SEGMENT_LABELS[c.segment],
        TRN: c.trn ?? "",
        Address: c.address.line1,
        Area: c.address.area,
        City: c.address.city,
        Emirate: c.address.emirate,
        Latitude: c.location.lat,
        Longitude: c.location.lng,
        Territory: lk.territories.get(c.territoryId ?? "")?.name ?? "",
        Representative: lk.employees.get(c.salesRepId ?? "")?.name ?? "",
        "Credit limit (AED)": fromMinor(c.creditLimit),
        "Payment terms (days)": c.paymentTermsDays,
        "Total sales (AED)": fromMinor(stats.get(c.id)?.totalSales ?? 0),
        "Outstanding (AED)": fromMinor(stats.get(c.id)?.outstanding ?? 0),
        Status: c.status,
      })),
      "Customers",
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Customer relationship management — accounts, credit, territories and activity."
        actions={
          <>
            <Button variant="outline" render={<Link href="/import-export?entity=customers" />}>
              <FileSpreadsheet /> Import from Excel
            </Button>
            {can("customers.manage") && (
              <Button onClick={() => setFormOpen(true)}>
                <Plus /> Add customer
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Customers" value={db.customers.length} hint={`${db.customers.filter((c) => c.status === "active").length} active`} icon={Users} />
        <StatCard label="Key accounts" value={db.customers.filter((c) => c.segment === "key_account").length} hint="supermarkets, hotels, wholesalers" icon={Star} tone="success" />
        <StatCard label="With balance due" value={[...stats.values()].filter((s) => s.outstanding > 0).length} hint="customers" icon={UserCheck} tone="warning" />
        <StatCard label="Outstanding (filtered)" value={formatMoney(totalOutstanding, { compact: true })} hint={`${rows.length} customers`} icon={Wallet} tone="danger" href="/payments" />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        searchText={(c) => `${c.code} ${c.businessName} ${c.contactPerson} ${c.phone} ${c.address.area} ${c.address.emirate} ${c.email ?? ""}`}
        searchPlaceholder="Search name, ID, phone, area…"
        initialSearch={params.get("q") ?? ""}
        onRowClick={(c) => router.push(`/customers/${c.id}`)}
        onExport={exportCustomers}
        selectable={can("customers.manage")}
        getRowId={(c) => c.id}
        bulkActions={(sel, clear) => (
          <Button size="sm" variant="outline" onClick={() => setAssign({ rows: sel, clear })}>
            Assign rep / territory ({sel.length})
          </Button>
        )}
        toolbar={
          <>
            <AppSelect aria-label="Category" size="sm" className="w-40" allowEmpty emptyLabel="All categories" value={category} onChange={setCategory} options={toOptions(CUSTOMER_CATEGORY_LABELS)} placeholder="Category" />
            <AppSelect aria-label="Territory" size="sm" className="w-40" allowEmpty emptyLabel="All territories" value={territory} onChange={setTerritory} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} placeholder="Territory" />
            <AppSelect aria-label="Representative" size="sm" className="w-40" allowEmpty emptyLabel="All reps" value={rep} onChange={setRep} options={reps.map((r) => ({ value: r.id, label: r.name }))} placeholder="Representative" />
            <AppSelect aria-label="Segment" size="sm" className="w-36" allowEmpty emptyLabel="All segments" value={segment} onChange={setSegment} options={toOptions(SEGMENT_LABELS)} placeholder="Segment" />
            <AppSelect aria-label="Status" size="sm" className="w-32" allowEmpty emptyLabel="Any status" value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "on_hold", label: "On hold" }, { value: "inactive", label: "Inactive" }]} placeholder="Status" />
            <AppSelect aria-label="Balance" size="sm" className="w-44" allowEmpty emptyLabel="Any balance" value={balance} onChange={setBalance} options={[{ value: "outstanding", label: "Has outstanding" }, { value: "near_limit", label: "Over 80% of credit limit" }]} placeholder="Balance" />
          </>
        }
      />
      <CustomerFormDialog open={formOpen} onOpenChange={setFormOpen} onSaved={(c) => router.push(`/customers/${c.id}`)} />
      <Dialog open={!!assign} onOpenChange={(o) => !o && setAssign(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign {assign?.rows.length} customer(s)</DialogTitle>
            <DialogDescription>Leave a field unchanged to keep the current value.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label="Sales representative">
              <AppSelect value={assignRep} onChange={setAssignRep} allowEmpty emptyLabel="Keep current" options={reps.map((r) => ({ value: r.id, label: r.name }))} />
            </Field>
            <Field label="Territory">
              <AppSelect value={assignTerritory} onChange={setAssignTerritory} allowEmpty emptyLabel="Keep current" options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssign(null)}>
              Cancel
            </Button>
            <Button
              disabled={(!assignRep && !assignTerritory) || bulk.isPending}
              onClick={() => assign && bulk.mutate({ ids: assign.rows.map((r) => r.id), salesRepId: assignRep || undefined, territoryId: assignTerritory || undefined })}
            >
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
