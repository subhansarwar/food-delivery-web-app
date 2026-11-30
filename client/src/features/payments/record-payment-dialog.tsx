"use client";

import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Payment } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { useCurrentUser, useDbState } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { paymentSchema, type PaymentForm, type PaymentValues } from "@/lib/schemas";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { invoiceBalance, openInvoices } from "@/lib/domain/invoices";
import { openingBalanceOutstanding, recordPayment } from "@/lib/domain/payments";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";

const OPENING = "__opening__";

export function RecordPaymentDialog({
  open,
  onOpenChange,
  customerId,
  invoiceId,
  onRecorded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customerId?: string;
  invoiceId?: string;
  onRecorded?: (p: Payment) => void;
}) {
  const db = useDbState();
  const user = useCurrentUser();
  const defaultCollector = user?.employeeId && db.employees.find((e) => e.id === user.employeeId)?.role === "sales_rep" ? user.employeeId : undefined;
  const form = useForm<PaymentForm, unknown, PaymentValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { customerId: customerId ?? "", invoiceId: invoiceId ?? "", amount: 0, method: "cash", reference: "", collectedBy: defaultCollector ?? "", notes: "" },
  });
  const { register, handleSubmit, control, watch, setValue, reset, formState } = form;
  const e = formState.errors;
  const cid = watch("customerId");
  const iid = watch("invoiceId");
  const method = watch("method");

  const invoices = useMemo(() => openInvoices(db).filter((i) => i.customerId === cid), [db, cid]);
  const opening = cid ? openingBalanceOutstanding(db, cid) : 0;
  const balance = iid === OPENING ? opening : invoices.find((i) => i.id === iid) ? invoiceBalance(invoices.find((i) => i.id === iid)!) : 0;

  useEffect(() => {
    if (!open) return;
    const inv = invoiceId ? db.invoices.find((i) => i.id === invoiceId) : undefined;
    reset({
      customerId: customerId ?? inv?.customerId ?? "",
      invoiceId: invoiceId ?? "",
      amount: inv ? fromMinor(invoiceBalance(inv)) : 0,
      method: "cash",
      reference: "",
      collectedBy: defaultCollector ?? db.customers.find((c) => c.id === (customerId ?? inv?.customerId))?.salesRepId ?? "",
      notes: "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customerId, invoiceId]);

  const record = useCommand(
    (d, ctx, v: PaymentValues) =>
      recordPayment(d, ctx, {
        customerId: v.customerId,
        invoiceId: v.invoiceId && v.invoiceId !== OPENING ? v.invoiceId : undefined,
        amount: toMinor(v.amount),
        method: v.method,
        reference: v.reference,
        collectedBy: v.collectedBy || undefined,
        vehicleId: d.vehicles.find((x) => x.salesRepId === v.collectedBy)?.id,
        notes: v.notes,
      }),
    {
      rpc: "record_payment",
      success: (p) => `Receipt ${p.receiptNumber} recorded — ${formatMoney(p.amount)}`,
      onSuccess: (p) => {
        onOpenChange(false);
        onRecorded?.(p);
      },
    },
  );

  const methods = (["cash", "bank_transfer", "card", "cheque"] as const).filter((m) => db.settings.paymentMethods[m]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>Allocates the receipt to an invoice and updates the customer balance in one transaction.</DialogDescription>
        </DialogHeader>
        <form id="payment-form" className="grid gap-3" onSubmit={handleSubmit((v) => record.mutate(v))} noValidate>
          <Field label="Customer" required error={e.customerId?.message}>
            <Controller
              control={control}
              name="customerId"
              render={({ field }) => (
                <EntityPicker
                  value={field.value}
                  onChange={(v) => {
                    field.onChange(v);
                    setValue("invoiceId", "");
                    setValue("amount", 0);
                  }}
                  disabled={!!customerId}
                  options={db.customers.map((c) => ({ value: c.id, label: c.businessName, description: `${c.code} · ${c.address.area}` }))}
                  placeholder="Choose customer"
                />
              )}
            />
          </Field>
          <Field label="Allocate to" error={e.invoiceId?.message} hint={cid && !invoices.length && !opening ? "No open invoices for this customer" : undefined}>
            <Controller
              control={control}
              name="invoiceId"
              render={({ field }) => (
                <AppSelect
                  value={field.value}
                  onChange={(v) => {
                    field.onChange(v);
                    const inv = invoices.find((i) => i.id === v);
                    setValue("amount", fromMinor(v === OPENING ? opening : inv ? invoiceBalance(inv) : 0));
                  }}
                  placeholder="Select invoice"
                  disabled={!!invoiceId}
                  options={[
                    ...invoices.map((i) => ({ value: i.id, label: `${i.invoiceNumber} · due ${fmtDate(i.dueDate)}`, hint: formatMoney(invoiceBalance(i)) })),
                    ...(opening > 0 ? [{ value: OPENING, label: "Opening balance (migrated)", hint: formatMoney(opening) }] : []),
                  ]}
                />
              )}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount (AED)" htmlFor="amount" required error={e.amount?.message} hint={balance ? `Balance ${formatMoney(balance)}` : undefined}>
              <Input id="amount" type="number" step="0.01" min="0" {...register("amount")} />
            </Field>
            <Field label="Method" required>
              <Controller control={control} name="method" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={methods.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />} />
            </Field>
            <Field label={method === "cheque" ? "Cheque number" : "Reference"} htmlFor="reference" required={method === "bank_transfer" || method === "cheque"} error={e.reference?.message}>
              <Input id="reference" {...register("reference")} placeholder={method === "bank_transfer" ? "Bank transaction ID" : "Optional"} />
            </Field>
            <Field label="Collected by">
              <Controller
                control={control}
                name="collectedBy"
                render={({ field }) => <AppSelect allowEmpty emptyLabel="Office" value={field.value} onChange={field.onChange} options={db.employees.filter((x) => x.role === "sales_rep" || x.role === "accountant" || x.role === "driver").map((x) => ({ value: x.id, label: x.name }))} />}
              />
            </Field>
          </div>
          <Field label="Notes" htmlFor="notes">
            <Textarea id="notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" disabled={record.isPending}>
            Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
