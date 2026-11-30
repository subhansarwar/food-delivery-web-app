"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Vehicle } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { vehicleSchema, type VehicleForm, type VehicleValues } from "@/lib/schemas";
import { VEHICLE_TYPE_LABELS, toOptions } from "@/lib/labels";
import { upsertVehicle } from "@/lib/domain/masterdata";
import { useCommand } from "@/hooks/use-command";
import { useDbState } from "@/hooks/use-app";

export function VehicleFormDialog({ open, onOpenChange, vehicle, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; vehicle?: Vehicle; onSaved?: (v: Vehicle) => void }) {
  const db = useDbState();
  const defaults = (): VehicleForm =>
    vehicle
      ? { registrationNumber: vehicle.registrationNumber, name: vehicle.name, type: vehicle.type, make: vehicle.make, model: vehicle.model, year: vehicle.year, driverId: vehicle.driverId ?? "", salesRepId: vehicle.salesRepId ?? "", territoryId: vehicle.territoryId ?? "", homeWarehouseId: vehicle.homeWarehouseId, capacityKg: vehicle.capacityKg }
      : { registrationNumber: "", name: `Van ${String(db.vehicles.length + 1).padStart(2, "0")}`, type: "dry_van", make: "Toyota", model: "Hiace", year: new Date().getFullYear(), driverId: "", salesRepId: "", territoryId: "", homeWarehouseId: db.warehouses[0].id, capacityKg: 1200 };
  const form = useForm<VehicleForm, unknown, VehicleValues>({ resolver: zodResolver(vehicleSchema), defaultValues: defaults() });
  const { register, handleSubmit, control, reset, formState } = form;
  const e = formState.errors;
  useEffect(() => {
    if (open) reset(defaults());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vehicle]);
  const save = useCommand((d, ctx, v: VehicleValues) => upsertVehicle(d, ctx, v, vehicle?.id), {
    rpc: "upsert_vehicle",
    success: (v) => `${v.name} saved`,
    onSuccess: (v) => {
      onOpenChange(false);
      onSaved?.(v);
    },
  });
  const people = db.employees.filter((x) => (x.role === "sales_rep" || x.role === "driver") && x.status === "active");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{vehicle ? `Edit ${vehicle.name}` : "Add vehicle"}</DialogTitle>
          <DialogDescription>Assign a driver, sales representative, territory and home warehouse.</DialogDescription>
        </DialogHeader>
        <form id="vehicle-form" className="grid gap-3 sm:grid-cols-3" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
          <Field label="Registration number" htmlFor="reg" required error={e.registrationNumber?.message}>
            <Input id="reg" {...register("registrationNumber")} placeholder="DXB K 48213" />
          </Field>
          <Field label="Vehicle name" htmlFor="vname" required error={e.name?.message}>
            <Input id="vname" {...register("name")} />
          </Field>
          <Field label="Type">
            <Controller control={control} name="type" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={toOptions(VEHICLE_TYPE_LABELS)} />} />
          </Field>
          <Field label="Make" htmlFor="make" error={e.make?.message}><Input id="make" {...register("make")} /></Field>
          <Field label="Model" htmlFor="model" error={e.model?.message}><Input id="model" {...register("model")} /></Field>
          <Field label="Year" htmlFor="year" error={e.year?.message}><Input id="year" type="number" {...register("year")} /></Field>
          <Field label="Capacity (kg)" htmlFor="cap" error={e.capacityKg?.message}><Input id="cap" type="number" {...register("capacityKg")} /></Field>
          <Field label="Home warehouse" required error={e.homeWarehouseId?.message}>
            <Controller control={control} name="homeWarehouseId" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} />} />
          </Field>
          <Field label="Territory">
            <Controller control={control} name="territoryId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />} />
          </Field>
          <Field label="Sales representative">
            <Controller control={control} name="salesRepId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={people.filter((p) => p.role === "sales_rep").map((p) => ({ value: p.id, label: p.name }))} />} />
          </Field>
          <Field label="Driver">
            <Controller control={control} name="driverId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={people.map((p) => ({ value: p.id, label: p.name, hint: p.role === "driver" ? "driver" : "rep" }))} />} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="vehicle-form" disabled={save.isPending}>{vehicle ? "Save changes" : "Add vehicle"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
