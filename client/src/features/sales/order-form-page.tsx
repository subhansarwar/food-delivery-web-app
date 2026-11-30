"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Info, PackagePlus, Save, Trash2 } from "lucide-react";
import type { OrderType, PaymentMethod, PriceTier, StockLocation } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { Money, Panel, ProductThumb } from "@/components/shared/misc";
import { EmptyState } from "@/components/shared/empty-state";
import { useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { availableQty } from "@/lib/domain/inventory";
import { confirmOrder, createOrder, type OrderInput, priceOrder, updateDraftOrder } from "@/lib/domain/orders";
import { availableCredit } from "@/lib/domain/payments";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { addDays, format } from "date-fns";
import { ORDER_TYPE_LABELS } from "./orders-page";

interface Line {
  productId: string;
  quantity: number;
  discountPct: number;
}

const STEP = ({ n, title, done }: { n: number; title: string; done?: boolean }) => (
  <span className="flex items-center gap-2">
    <span className={cn("flex size-5 items-center justify-center rounded-full text-[11px] font-semibold", done ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground")}>{done ? "✓" : n}</span>
    {title}
  </span>
);

export function OrderFormPage() {
  const db = useDbState();
  const lk = useLookups();
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("edit") ?? undefined;
  const draft = editId ? db.orders.find((o) => o.id === editId && o.status === "draft") : undefined;

  const [customerId, setCustomerId] = useState(draft?.customerId ?? params.get("customer") ?? "");
  const initialCustomer = lk.customers.get(customerId);
  const repVan = (repId?: string) => db.vehicles.find((v) => v.salesRepId === repId && v.active);
  const [type, setType] = useState<OrderType>(draft?.type ?? "van_sale");
  const [salesRepId, setSalesRepId] = useState(draft?.salesRepId ?? initialCustomer?.salesRepId ?? "");
  const [vehicleId, setVehicleId] = useState(draft?.vehicleId ?? repVan(initialCustomer?.salesRepId)?.id ?? "");
  const [sourceType, setSourceType] = useState<StockLocation["type"]>(draft?.source.type ?? "vehicle");
  const [warehouseId, setWarehouseId] = useState(draft?.source.type === "warehouse" ? draft.source.id : db.warehouses[0].id);
  const [priceTier, setPriceTier] = useState<PriceTier>(draft?.priceTier ?? (initialCustomer?.category === "wholesaler" ? "wholesale" : "retail"));
  const [lines, setLines] = useState<Line[]>(draft?.items.map((i) => ({ productId: i.productId, quantity: i.quantity, discountPct: i.discountBps / 100 })) ?? []);
  const [orderDiscountPct, setOrderDiscountPct] = useState(draft ? draft.orderDiscountBps / 100 : 0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(draft?.paymentMethod ?? "cash");
  const [collectNow, setCollectNow] = useState<string>("");
  const [scheduledFor, setScheduledFor] = useState(format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"));
  const [notes, setNotes] = useState(draft?.notes ?? "");
  const [addProduct, setAddProduct] = useState("");

  const customer = lk.customers.get(customerId);
  const effectiveSource: StockLocation = type === "van_sale" || sourceType === "vehicle" ? { type: "vehicle", id: vehicleId } : { type: "warehouse", id: warehouseId };

  const onCustomer = (id: string) => {
    setCustomerId(id);
    const c = lk.customers.get(id);
    if (c?.salesRepId) {
      setSalesRepId(c.salesRepId);
      const v = repVan(c.salesRepId);
      if (v) {
        setVehicleId(v.id);
        setWarehouseId(v.homeWarehouseId);
      }
    }
    if (c) setPriceTier(c.category === "wholesaler" || type === "wholesale" ? "wholesale" : "retail");
  };

  const onType = (t: OrderType) => {
    setType(t);
    if (t === "van_sale") setSourceType("vehicle");
    else setSourceType("warehouse");
    if (t === "wholesale") {
      setPriceTier("wholesale");
      setPaymentMethod("credit");
    }
  };

  const input: OrderInput = {
    type,
    customerId,
    salesRepId: salesRepId || undefined,
    vehicleId: vehicleId || undefined,
    source: effectiveSource,
    priceTier,
    paymentMethod,
    orderDiscountBps: Math.round(orderDiscountPct * 100),
    items: lines.filter((l) => l.quantity > 0).map((l) => ({ productId: l.productId, quantity: Math.floor(l.quantity), discountBps: Math.round(l.discountPct * 100) })),
    notes: notes || undefined,
  };

  const itemsKey = JSON.stringify(input.items);
  const orderDiscountBps = input.orderDiscountBps;
  const pricing = useMemo(() => {
    try {
      return priceOrder(db, { items: JSON.parse(itemsKey), priceTier, orderDiscountBps });
    } catch {
      return null;
    }
  }, [db, itemsKey, priceTier, orderDiscountBps]);

  const stock = useMemo(() => {
    const now = new Date();
    const m = new Map<string, number>();
    if (!effectiveSource.id) return m;
    for (const p of db.products) m.set(p.id, availableQty(db, p.id, effectiveSource, now));
    return m;
  }, [db, effectiveSource.id, effectiveSource.type]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = pricing?.totals.total ?? 0;
  const credit = customerId ? availableCredit(db, customerId) : 0;
  const shortages = lines.filter((l) => l.quantity > (stock.get(l.productId) ?? 0));
  const invalidQty = lines.some((l) => !Number.isInteger(l.quantity) || l.quantity <= 0);
  const creditProblem = paymentMethod === "credit" && total > credit;
  const collectMinor = collectNow === "" ? (paymentMethod !== "credit" && type === "van_sale" ? total : 0) : toMinor(Number(collectNow) || 0);

  const issues: string[] = [];
  if (!customerId) issues.push("Choose a customer");
  if (customer && customer.status !== "active") issues.push(`${customer.businessName} is ${customer.status.replace("_", " ")}`);
  if (!effectiveSource.id) issues.push(type === "van_sale" ? "Choose the sales van" : "Choose the source location");
  if (!lines.length) issues.push("Add at least one product");
  if (invalidQty) issues.push("Quantities must be whole numbers above zero");
  if (shortages.length) issues.push(`${shortages.length} line(s) exceed available stock`);
  if (creditProblem) issues.push("Order exceeds the customer's available credit");
  if (collectMinor > total) issues.push("Collected amount exceeds order total");

  const save = useCommand(
    (d, ctx, mode: "draft" | "confirm") => {
      const confirmOpts =
        mode === "confirm"
          ? {
              payment: paymentMethod !== "credit" && collectMinor > 0 ? { amount: collectMinor, method: paymentMethod as Exclude<PaymentMethod, "credit">, reference: paymentMethod === "bank_transfer" ? `TRX-${Date.now().toString().slice(-8)}` : undefined } : undefined,
              scheduledFor: type === "van_sale" ? undefined : new Date(scheduledFor).toISOString(),
            }
          : undefined;
      if (draft) {
        const o = updateDraftOrder(d, ctx, draft.id, input);
        if (confirmOpts) confirmOrder(d, ctx, o.id, confirmOpts);
        return o;
      }
      return createOrder(d, ctx, input, confirmOpts ?? false);
    },
    {
      rpc: "create_sales_order",
      success: (o, mode) => (mode === "confirm" ? `${o.orderNumber} confirmed${o.invoiceId ? " and invoiced" : ""}` : `${o.orderNumber} saved as draft`),
      onSuccess: (o) => router.push(`/sales/orders/${o.id}`),
    },
  );

  const products = db.products.filter((p) => p.status === "active" && !lines.some((l) => l.productId === p.id));
  const pricedLine = (productId: string) => pricing?.lines.find((l) => l.product.id === productId);

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/sales/orders", label: "Sales orders" }} title={draft ? `Edit draft ${draft.orderNumber}` : "New sales order"} description="Select customer → source → products → discount & VAT → payment → confirm." />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Panel title={<STEP n={1} title="Customer & order type" done={!!customerId} />}>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Customer" required>
                <EntityPicker
                  value={customerId}
                  onChange={onCustomer}
                  placeholder="Search customers…"
                  options={db.customers.map((c) => ({ value: c.id, label: c.businessName, description: `${c.code} · ${c.address.area} · ${c.status}`, disabled: c.status !== "active" }))}
                />
              </Field>
              <Field label="Order type" required>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                  {(Object.keys(ORDER_TYPE_LABELS) as OrderType[]).map((t) => (
                    <button key={t} type="button" onClick={() => onType(t)} className={cn("rounded-md px-2 py-1 text-xs font-medium", type === t ? "bg-card shadow-sm" : "text-muted-foreground")}>
                      {ORDER_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </Field>
              {customer && (
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-3 text-xs md:col-span-2">
                  <div>
                    <p className="text-muted-foreground">Credit limit</p>
                    <p className="font-semibold">{formatMoney(customer.creditLimit)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Available credit</p>
                    <p className={cn("font-semibold", credit < 0 && "text-red-600")}>{formatMoney(credit)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Terms</p>
                    <p className="font-semibold">{customer.paymentTermsDays} days</p>
                  </div>
                </div>
              )}
            </div>
          </Panel>

          <Panel title={<STEP n={2} title="Fulfilment source" done={!!effectiveSource.id} />} description={type === "van_sale" ? "Van sales deduct stock from the van immediately." : "Pre-orders reserve stock now and deduct it on delivery."}>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Sales representative">
                <AppSelect allowEmpty value={salesRepId} onChange={(v) => { setSalesRepId(v); const van = repVan(v); if (van) setVehicleId(van.id); }} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} />
              </Field>
              <Field label={type === "van_sale" ? "Sales van" : "Delivery van"} required={type === "van_sale"}>
                <AppSelect allowEmpty={type !== "van_sale"} value={vehicleId} onChange={setVehicleId} options={db.vehicles.filter((v) => v.active).map((v) => ({ value: v.id, label: `${v.name} · ${v.registrationNumber}` }))} />
              </Field>
              {type !== "van_sale" && (
                <Field label="Stock source">
                  <AppSelect
                    value={sourceType === "vehicle" ? "vehicle" : warehouseId}
                    onChange={(v) => {
                      if (v === "vehicle") setSourceType("vehicle");
                      else {
                        setSourceType("warehouse");
                        setWarehouseId(v);
                      }
                    }}
                    options={[...db.warehouses.map((w) => ({ value: w.id, label: w.name })), { value: "vehicle", label: "Selected van stock" }]}
                  />
                </Field>
              )}
              <Field label="Price list">
                <AppSelect value={priceTier} onChange={(v) => setPriceTier(v as PriceTier)} options={[{ value: "retail", label: "Retail prices" }, { value: "wholesale", label: "Wholesale prices" }]} />
              </Field>
              {type !== "van_sale" && (
                <Field label="Scheduled delivery">
                  <Input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} />
                </Field>
              )}
            </div>
          </Panel>

          <Panel title={<STEP n={3} title="Products & stock validation" done={lines.length > 0 && !shortages.length && !invalidQty} />} bodyClassName="p-0">
            <div className="border-b p-3">
              <EntityPicker
                value={addProduct}
                onChange={(id) => {
                  setLines((ls) => [...ls, { productId: id, quantity: 1, discountPct: 0 }]);
                  setAddProduct("");
                }}
                placeholder={effectiveSource.id ? "Add product — search name, SKU or barcode…" : "Choose a source first"}
                disabled={!effectiveSource.id}
                options={products.map((p) => ({ value: p.id, label: p.name, description: `${p.sku} · ${stock.get(p.id) ?? 0} available · ${formatMoney(priceTier === "wholesale" ? p.wholesalePrice : p.retailPrice)}`, keywords: p.barcode, disabled: (stock.get(p.id) ?? 0) <= 0 }))}
              />
            </div>
            {lines.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Product</th>
                      <th className="px-3 py-2 text-right font-medium">Available</th>
                      <th className="px-3 py-2 font-medium">Qty</th>
                      <th className="px-3 py-2 text-right font-medium">Unit price</th>
                      <th className="px-3 py-2 font-medium">Disc. %</th>
                      <th className="px-3 py-2 text-right font-medium">Line total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, idx) => {
                      const p = lk.products.get(l.productId)!;
                      const avail = stock.get(l.productId) ?? 0;
                      const short = l.quantity > avail;
                      const pl = pricedLine(l.productId);
                      return (
                        <tr key={l.productId} className="border-t">
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <ProductThumb name={p.name} category={p.category} imageUrl={p.imageUrl} size={30} />
                              <div className="min-w-0">
                                <div className="truncate font-medium">{p.name}</div>
                                <div className="text-xs text-muted-foreground">{p.sku} · {p.unit}</div>
                              </div>
                            </div>
                          </td>
                          <td className={cn("tabular px-3 py-2 text-right", short ? "font-semibold text-red-600" : "text-muted-foreground")}>{avail}</td>
                          <td className="px-3 py-2">
                            <Input
                              type="number"
                              min={1}
                              step={1}
                              value={l.quantity}
                              aria-label={`Quantity of ${p.name}`}
                              aria-invalid={short || !Number.isInteger(l.quantity) || l.quantity <= 0}
                              onChange={(e) => setLines((ls) => ls.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) } : x)))}
                              className="h-7 w-20"
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Money value={pl?.unitPrice ?? 0} />
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              type="number"
                              min={0}
                              max={50}
                              step={0.5}
                              value={l.discountPct}
                              aria-label={`Discount for ${p.name}`}
                              onChange={(e) => setLines((ls) => ls.map((x, i) => (i === idx ? { ...x, discountPct: Math.min(50, Math.max(0, Number(e.target.value))) } : x)))}
                              className="h-7 w-16"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-medium">
                            <Money value={pl?.amounts.lineTotal ?? 0} />
                          </td>
                          <td className="px-2 py-2">
                            <Button variant="ghost" size="icon-sm" onClick={() => setLines((ls) => ls.filter((_, i) => i !== idx))} aria-label={`Remove ${p.name}`}>
                              <Trash2 />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={PackagePlus} title="No products added" description="Use the search above. Products without stock at the source are disabled." />
            )}
          </Panel>

          <Panel title={<STEP n={4} title="Payment" done={!creditProblem} />}>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Payment method" required>
                <AppSelect
                  value={paymentMethod}
                  onChange={(v) => {
                    setPaymentMethod(v as PaymentMethod);
                    setCollectNow("");
                  }}
                  options={(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).filter((m) => db.settings.paymentMethods[m]).map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
                />
              </Field>
              {paymentMethod !== "credit" && (
                <Field label="Amount collected now (AED)" hint={type === "van_sale" ? "Defaults to the full total. Enter less for a partial payment." : "Optional advance — the balance is collected on delivery."}>
                  <Input type="number" step="0.01" min="0" placeholder={fromMinor(type === "van_sale" ? total : 0).toFixed(2)} value={collectNow} onChange={(e) => setCollectNow(e.target.value)} />
                </Field>
              )}
              <Field label="Order discount %" hint="Applied on top of line discounts">
                <Input type="number" min={0} max={50} step={0.5} value={orderDiscountPct} onChange={(e) => setOrderDiscountPct(Math.min(50, Math.max(0, Number(e.target.value))))} />
              </Field>
              <Field label="Notes" className="md:col-span-3">
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery instructions, PO number…" />
              </Field>
            </div>
          </Panel>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Panel title={<STEP n={5} title="Summary & confirmation" done={!issues.length} />}>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd><Money value={pricing?.totals.subtotal ?? 0} /></dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discounts</dt>
                <dd><Money value={-(pricing?.totals.discountTotal ?? 0)} /></dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {db.settings.tax.label} {db.settings.tax.enabled ? `(${db.settings.tax.defaultRateBps / 100}%)` : "(disabled)"}
                </dt>
                <dd><Money value={pricing?.totals.taxTotal ?? 0} /></dd>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd><Money value={total} /></dd>
              </div>
              {paymentMethod !== "credit" && (
                <div className="flex justify-between text-xs">
                  <dt className="text-muted-foreground">Collected at confirmation</dt>
                  <dd><Money value={Math.min(collectMinor, total)} /></dd>
                </div>
              )}
            </dl>
            <div className="mt-4 space-y-1.5">
              {issues.map((i) => (
                <p key={i} className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {i}
                </p>
              ))}
              {!issues.length && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-600">
                  <CheckCircle2 className="size-3.5" /> Stock, credit and pricing validated
                </p>
              )}
            </div>
            <div className="mt-4 grid gap-2">
              <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={!!issues.length || save.isPending} onClick={() => save.mutate("confirm")}>
                <CheckCircle2 /> Confirm order
              </Button>
              <Button variant="outline" disabled={!customerId || !lines.length || invalidQty || !effectiveSource.id || save.isPending} onClick={() => save.mutate("draft")}>
                <Save /> Save as draft
              </Button>
            </div>
            <p className="mt-3 flex gap-1.5 text-[11px] text-muted-foreground">
              <Info className="mt-0.5 size-3 shrink-0" />
              Confirmation {type === "van_sale" ? "deducts van stock (FEFO), generates the invoice and records the payment" : "reserves stock and creates a delivery; the invoice is generated on delivery or on demand"} — all in one transaction.
            </p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
