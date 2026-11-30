"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LocateFixed } from "lucide-react";
import type { Customer } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormSection } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { customerSchema, type CustomerForm, type CustomerValues, EMIRATES } from "@/lib/schemas";
import { CUSTOMER_CATEGORY_LABELS, SEGMENT_LABELS, toOptions } from "@/lib/labels";
import { fromMinor } from "@/lib/money";
import { upsertCustomer } from "@/lib/domain/masterdata";
import { useCommand } from "@/hooks/use-command";
import { useDbState } from "@/hooks/use-app";
import { TERRITORY_DEFS } from "@/data/catalog";

function defaults(c?: Customer): CustomerForm {
  return c
    ? {
        code: c.code,
        businessName: c.businessName,
        contactPerson: c.contactPerson,
        phone: c.phone,
        email: c.email ?? "",
        category: c.category,
        segment: c.segment,
        trn: c.trn ?? "",
        line1: c.address.line1,
        area: c.address.area,
        city: c.address.city,
        emirate: c.address.emirate as CustomerForm["emirate"],
        lat: c.location.lat,
        lng: c.location.lng,
        territoryId: c.territoryId ?? "",
        salesRepId: c.salesRepId ?? "",
        creditLimit: fromMinor(c.creditLimit),
        paymentTermsDays: c.paymentTermsDays,
        openingBalance: fromMinor(c.openingBalance),
        status: c.status,
      }
    : {
        code: "",
        businessName: "",
        contactPerson: "",
        phone: "+971 ",
        email: "",
        category: "grocery",
        segment: "standard",
        trn: "",
        line1: "",
        area: "",
        city: "Dubai",
        emirate: "Dubai",
        lat: 25.2048,
        lng: 55.2708,
        territoryId: "",
        salesRepId: "",
        creditLimit: 5000,
        paymentTermsDays: 30,
        openingBalance: 0,
        status: "active",
      };
}

export function CustomerFormDialog({ open, onOpenChange, customer, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; customer?: Customer; onSaved?: (c: Customer) => void }) {
  const db = useDbState();
  const form = useForm<CustomerForm, unknown, CustomerValues>({ resolver: zodResolver(customerSchema), defaultValues: defaults(customer) });
  const { register, handleSubmit, control, formState, reset, setValue, watch } = form;
  const e = formState.errors;
  useEffect(() => {
    if (open) reset(defaults(customer));
  }, [open, customer, reset]);

  const save = useCommand((d, ctx, v: CustomerValues) => upsertCustomer(d, ctx, v, customer?.id), {
    rpc: "upsert_customer",
    success: (c) => `${c.businessName} ${customer ? "updated" : "created"}`,
    onSuccess: (c) => {
      onOpenChange(false);
      onSaved?.(c);
    },
  });

  const reps = db.employees.filter((x) => x.role === "sales_rep" && x.status === "active");
  const territoryId = watch("territoryId");
  const area = watch("area");

  const suggestLocation = () => {
    const t = db.territories.find((x) => x.id === territoryId);
    const def = TERRITORY_DEFS.find((d) => d.name === t?.name) ?? TERRITORY_DEFS[0];
    const match = def.areas.find((a) => a.area.toLowerCase() === (area ?? "").toLowerCase()) ?? def.areas[0];
    setValue("lat", Number(match.lat.toFixed(5)));
    setValue("lng", Number(match.lng.toFixed(5)));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{customer ? `Edit ${customer.businessName}` : "Add customer"}</DialogTitle>
          <DialogDescription>Customer master data used for orders, invoicing, routes and credit control.</DialogDescription>
        </DialogHeader>
        <form id="customer-form" onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-5" noValidate>
          <FormSection title="Business">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Business name" htmlFor="businessName" error={e.businessName?.message} required className="sm:col-span-2">
                <Input id="businessName" {...register("businessName")} aria-invalid={!!e.businessName} />
              </Field>
              <Field label="Customer code" htmlFor="code" hint="Leave blank to auto-generate">
                <Input id="code" {...register("code")} />
              </Field>
              <Field label="Category" required error={e.category?.message}>
                <Controller control={control} name="category" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={toOptions(CUSTOMER_CATEGORY_LABELS)} />} />
              </Field>
              <Field label="Segment">
                <Controller control={control} name="segment" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={toOptions(SEGMENT_LABELS)} />} />
              </Field>
              <Field label="TRN (VAT registration)" htmlFor="trn" error={e.trn?.message} hint="15 digits, optional">
                <Input id="trn" inputMode="numeric" {...register("trn")} />
              </Field>
            </div>
          </FormSection>
          <FormSection title="Contact">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Contact person" htmlFor="contactPerson" error={e.contactPerson?.message} required>
                <Input id="contactPerson" {...register("contactPerson")} />
              </Field>
              <Field label="Phone" htmlFor="phone" error={e.phone?.message} required>
                <Input id="phone" type="tel" {...register("phone")} />
              </Field>
              <Field label="Email" htmlFor="email" error={e.email?.message}>
                <Input id="email" type="email" {...register("email")} />
              </Field>
            </div>
          </FormSection>
          <FormSection title="Address & territory" description="UAE-style address; coordinates power route planning and the map.">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Address line" htmlFor="line1" error={e.line1?.message} required className="sm:col-span-3">
                <Input id="line1" placeholder="Shop 4, Building 12, Street 7" {...register("line1")} />
              </Field>
              <Field label="Area" htmlFor="area" error={e.area?.message} required>
                <Input id="area" {...register("area")} />
              </Field>
              <Field label="City" htmlFor="city" error={e.city?.message} required>
                <Input id="city" {...register("city")} />
              </Field>
              <Field label="Emirate" required error={e.emirate?.message}>
                <Controller control={control} name="emirate" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={EMIRATES.map((x) => ({ value: x, label: x }))} />} />
              </Field>
              <Field label="Territory">
                <Controller control={control} name="territoryId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />} />
              </Field>
              <Field label="Sales representative">
                <Controller control={control} name="salesRepId" render={({ field }) => <AppSelect allowEmpty value={field.value} onChange={field.onChange} options={reps.map((r) => ({ value: r.id, label: r.name }))} />} />
              </Field>
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <Field label="Latitude" htmlFor="lat" error={e.lat?.message}>
                  <Input id="lat" type="number" step="0.00001" {...register("lat")} />
                </Field>
                <Field label="Longitude" htmlFor="lng" error={e.lng?.message}>
                  <Input id="lng" type="number" step="0.00001" {...register("lng")} />
                </Field>
                <Button type="button" variant="outline" size="icon" onClick={suggestLocation} aria-label="Use area centre" title="Use area centre">
                  <LocateFixed />
                </Button>
              </div>
            </div>
          </FormSection>
          <FormSection title="Credit control">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Credit limit (AED)" htmlFor="creditLimit" error={e.creditLimit?.message}>
                <Input id="creditLimit" type="number" step="0.01" {...register("creditLimit")} />
              </Field>
              <Field label="Payment terms (days)" htmlFor="paymentTermsDays" error={e.paymentTermsDays?.message}>
                <Input id="paymentTermsDays" type="number" {...register("paymentTermsDays")} />
              </Field>
              <Field label="Opening balance (AED)" htmlFor="openingBalance" error={e.openingBalance?.message} hint={customer ? "Set at creation/import" : "Legacy balance"}>
                <Input id="openingBalance" type="number" step="0.01" disabled={!!customer} {...register("openingBalance")} />
              </Field>
              <Field label="Status">
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <AppSelect value={field.value} onChange={field.onChange} options={[{ value: "active", label: "Active" }, { value: "on_hold", label: "On hold" }, { value: "inactive", label: "Inactive" }]} />
                  )}
                />
              </Field>
            </div>
          </FormSection>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" disabled={save.isPending}>
            {customer ? "Save changes" : "Create customer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
