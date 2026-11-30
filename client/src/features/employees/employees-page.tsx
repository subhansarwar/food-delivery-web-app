"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, UserCheck, Users, UserX, Truck } from "lucide-react";
import type { Employee } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { Field } from "@/components/shared/form-field";
import { Money, PersonAvatar } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { employeeSchema, type EmployeeForm, type EmployeeValues } from "@/lib/schemas";
import { ROLE_LABELS, toOptions } from "@/lib/labels";
import { upsertEmployee } from "@/lib/domain/masterdata";
import { netRevenue, salesInRange } from "@/lib/domain/analytics";
import { presetRange, toISODate } from "@/lib/dates";
import { exportRows, stamp } from "@/lib/excel";

export function EmployeeFormDialog({ open, onOpenChange, employee }: { open: boolean; onOpenChange: (o: boolean) => void; employee?: Employee }) {
  const db = useDbState();
  const defaults = (): EmployeeForm =>
    employee
      ? { code: employee.code, name: employee.name, phone: employee.phone, email: employee.email, role: employee.role, territoryId: employee.territoryId ?? "", vehicleId: employee.vehicleId ?? "", status: employee.status, joinedOn: employee.joinedOn }
      : { code: "", name: "", phone: "+971 ", email: "", role: "sales_rep", territoryId: "", vehicleId: "", status: "active", joinedOn: toISODate(new Date()) };
  const form = useForm<EmployeeForm, unknown, EmployeeValues>({ resolver: zodResolver(employeeSchema), defaultValues: defaults() });
  const { register, handleSubmit, control, reset, formState } = form;
  const e = formState.errors;
  useEffect(() => {
    if (open) reset(defaults());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employee]);
  const save = useCommand((d, ctx, v: EmployeeValues) => upsertEmployee(d, ctx, v, employee?.id), { rpc: "upsert_employee", success: (x) => `${x.name} saved`, onSuccess: () => onOpenChange(false) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{employee ? `Edit ${employee.name}` : "Add employee"}</DialogTitle>
          <DialogDescription>Role, contact details and assignments.</DialogDescription>
        </DialogHeader>
        <form id="emp-form" className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
          <Field label="Full name" htmlFor="ename" required error={e.name?.message}><Input id="ename" {...register("name")} /></Field>
          <Field label="Employee ID" htmlFor="ecode" hint="Auto-generated if blank"><Input id="ecode" {...register("code")} disabled={!!employee} /></Field>
          <Field label="Email" htmlFor="eemail" required error={e.email?.message}><Input id="eemail" type="email" {...register("email")} /></Field>
          <Field label="Phone" htmlFor="ephone" required error={e.phone?.message}><Input id="ephone" {...register("phone")} /></Field>
          <Field label="Role"><Controller control={control} name="role" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={toOptions(ROLE_LABELS)} />} /></Field>
          <Field label="Status"><Controller control={control} name="status" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={[{ value: "active", label: "Active" }, { value: "on_leave", label: "On leave" }, { value: "inactive", label: "Inactive" }]} />} /></Field>
          <Field label="Territory"><Controller control={control} name="territoryId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />} /></Field>
          <Field label="Assigned vehicle"><Controller control={control} name="vehicleId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />} /></Field>
          <Field label="Joined on" htmlFor="ejoin" error={e.joinedOn?.message}><Input id="ejoin" type="date" {...register("joinedOn")} /></Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="emp-form" disabled={save.isPending}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EmployeesPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const router = useRouter();
  const [role, setRole] = useState("");
  const [territory, setTerritory] = useState("");
  const [open, setOpen] = useState(false);
  const month = useMemo(() => salesInRange(db, presetRange("mtd")), [db]);
  const rows = db.employees.filter((e) => (!role || e.role === role) && (!territory || e.territoryId === territory));

  const columns = useMemo<ColumnDef<Employee, unknown>[]>(
    () => [
      { accessorKey: "name", header: "Employee", cell: ({ row }) => <div className="flex items-center gap-2.5"><PersonAvatar name={row.original.name} photoUrl={row.original.photoUrl} size={32} /><div><Link href={`/employees/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{row.original.name}</Link><div className="text-xs text-muted-foreground">{row.original.code}</div></div></div> },
      { accessorKey: "role", header: "Role", cell: ({ row }) => ROLE_LABELS[row.original.role] },
      { id: "contact", header: "Contact", accessorFn: (e) => e.email, cell: ({ row }) => <div className="text-xs"><div>{row.original.phone}</div><div className="text-muted-foreground">{row.original.email}</div></div> },
      { id: "territory", header: "Territory", accessorFn: (e) => lk.territories.get(e.territoryId ?? "")?.name ?? "—" },
      { id: "vehicle", header: "Vehicle", accessorFn: (e) => lk.vehicles.get(e.vehicleId ?? "")?.name ?? "—" },
      { id: "customers", header: "Customers", accessorFn: (e) => db.customers.filter((c) => c.salesRepId === e.id).length, meta: { align: "right" } },
      { id: "mtd", header: "Sales MTD", accessorFn: (e) => netRevenue(month.filter((o) => o.salesRepId === e.id)), cell: ({ getValue }) => <Money value={Number(getValue())} muted={!Number(getValue())} />, meta: { align: "right" } },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    ],
    [lk, db.customers, month],
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Employees" description="Staff, sales representatives and drivers with assignments and performance." actions={can("employees.manage") && <Button onClick={() => setOpen(true)}><Plus /> Add employee</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Employees" value={db.employees.length} icon={Users} />
        <StatCard label="Sales representatives" value={db.employees.filter((e) => e.role === "sales_rep").length} icon={UserCheck} tone="success" />
        <StatCard label="Assigned to vans" value={db.employees.filter((e) => e.vehicleId).length} icon={Truck} />
        <StatCard label="On leave / inactive" value={db.employees.filter((e) => e.status !== "active").length} icon={UserX} tone="warning" />
      </div>
      <DataTable
        data={rows}
        columns={columns}
        onRowClick={(e) => router.push(`/employees/${e.id}`)}
        searchText={(e) => `${e.name} ${e.code} ${e.email} ${e.phone}`}
        toolbar={
          <>
            <AppSelect size="sm" className="w-48" aria-label="Role" allowEmpty emptyLabel="All roles" value={role} onChange={setRole} options={toOptions(ROLE_LABELS)} />
            <AppSelect size="sm" className="w-40" aria-label="Territory" allowEmpty emptyLabel="All territories" value={territory} onChange={setTerritory} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />
          </>
        }
        onExport={(list) => exportRows(`employees-${stamp()}`, list.map((e) => ({ "Employee ID": e.code, Name: e.name, Role: ROLE_LABELS[e.role], Email: e.email, Phone: e.phone, Territory: lk.territories.get(e.territoryId ?? "")?.name ?? "", Vehicle: lk.vehicles.get(e.vehicleId ?? "")?.name ?? "", Status: e.status, "Joined on": e.joinedOn })), "Employees")}
      />
      <EmployeeFormDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
