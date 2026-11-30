"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { Building2, Database, ImagePlus, Plus, Save, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AppSettings, CurrencyCode, NotificationCategory } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/misc";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useCan, useDbState } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { useDbStore } from "@/stores/db-store";
import { useFleetSim } from "@/stores/fleet-sim-store";
import { updateSettings, upsertTerritory, upsertWarehouse } from "@/lib/domain/masterdata";
import { NOTIFICATION_CATEGORY_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { EMIRATES } from "@/lib/schemas";
import { isSupabaseConfigured } from "@/lib/supabase/client";

function SaveBar({ onSave, disabled }: { onSave: () => void; disabled?: boolean }) {
  return (
    <div className="mt-4 flex justify-end">
      <Button onClick={onSave} disabled={disabled}><Save /> Save changes</Button>
    </div>
  );
}

export function SettingsPage() {
  const db = useDbState();
  const can = useCan();
  const reset = useDbStore((s) => s.reset);
  const restartSim = useFleetSim((s) => s.restart);
  const { theme, setTheme } = useTheme();
  const editable = can("settings.manage");
  const [s, setS] = useState<AppSettings>(db.settings);
  const [thresholds, setThresholds] = useState(db.settings.expiryThresholdsDays.join(", "));
  const [confirmReset, setConfirmReset] = useState(false);
  const [wh, setWh] = useState({ code: "", name: "", address: "", emirate: "Dubai", lat: 25.2, lng: 55.3 });
  const [terr, setTerr] = useState({ name: "", emirate: "Dubai", color: "#0ea5e9" });

  const save = useCommand((d, ctx, patch: Partial<AppSettings>) => updateSettings(d, ctx, patch), { rpc: "update_settings", success: "Settings saved" });
  const saveWh = useCommand((d, ctx) => upsertWarehouse(d, ctx, wh), { rpc: "upsert_warehouse", success: "Warehouse added", onSuccess: () => setWh({ code: "", name: "", address: "", emirate: "Dubai", lat: 25.2, lng: 55.3 }) });
  const saveTerr = useCommand((d, ctx) => upsertTerritory(d, ctx, terr), { rpc: "upsert_territory", success: "Territory added", onSuccess: () => setTerr({ name: "", emirate: "Dubai", color: "#0ea5e9" }) });
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const company = (k: keyof AppSettings["company"], v: string) => setS((x) => ({ ...x, company: { ...x.company, [k]: v } }));
  const address = (k: keyof AppSettings["company"]["address"], v: string) => setS((x) => ({ ...x, company: { ...x.company, address: { ...x.company.address, [k]: v } } }));

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Company profile, regional, tax, numbering, master data and policies. UAE defaults — all configurable." />
      {!editable && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">Your demo role can view but not change settings.</p>}
      <Tabs defaultValue="company">
        <TabsList className="flex h-auto flex-wrap justify-start">
          {["company", "regional", "tax", "numbering", "warehouses", "territories", "catalog", "payments", "expiry", "tracking", "notifications", "system"].map((t) => (
            <TabsTrigger key={t} value={t} className="capitalize">{t === "catalog" ? "Product categories" : t === "payments" ? "Payment methods" : t === "expiry" ? "Expiry thresholds" : t === "tracking" ? "Location tracking" : t === "system" ? "Demo & backend" : t}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="company" className="mt-4">
          <Panel title="Company profile" description="Shown on invoices, reports and the app header.">
            <div className="grid gap-4 md:grid-cols-[120px_1fr]">
              <div className="flex flex-col items-center gap-2">
                <div className="flex size-24 items-center justify-center overflow-hidden rounded-xl border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.company.logoDataUrl ? <img src={s.company.logoDataUrl} alt="Company logo" className="size-full object-contain" /> : <Building2 className="size-8 text-muted-foreground" />}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-emerald-600 hover:underline">
                  <ImagePlus className="size-3.5" /> Upload logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml"
                    className="sr-only"
                    disabled={!editable}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (f.size > 400_000) return toast.error("Logo must be under 400 KB");
                      const r = new FileReader();
                      r.onload = () => company("logoDataUrl", String(r.result));
                      r.readAsDataURL(f);
                    }}
                  />
                </label>
                {s.company.logoDataUrl && <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => company("logoDataUrl", "")}>Remove</button>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Trading name"><Input value={s.company.name} onChange={(e) => company("name", e.target.value)} disabled={!editable} /></Field>
                <Field label="Legal name"><Input value={s.company.legalName} onChange={(e) => company("legalName", e.target.value)} disabled={!editable} /></Field>
                <Field label="Tax registration number (TRN)"><Input value={s.company.trn} onChange={(e) => company("trn", e.target.value)} disabled={!editable} /></Field>
                <Field label="Phone"><Input value={s.company.phone} onChange={(e) => company("phone", e.target.value)} disabled={!editable} /></Field>
                <Field label="Email"><Input value={s.company.email} onChange={(e) => company("email", e.target.value)} disabled={!editable} /></Field>
                <Field label="Website"><Input value={s.company.website} onChange={(e) => company("website", e.target.value)} disabled={!editable} /></Field>
                <Field label="Address line"><Input value={s.company.address.line1} onChange={(e) => address("line1", e.target.value)} disabled={!editable} /></Field>
                <Field label="Area"><Input value={s.company.address.area} onChange={(e) => address("area", e.target.value)} disabled={!editable} /></Field>
                <Field label="City"><Input value={s.company.address.city} onChange={(e) => address("city", e.target.value)} disabled={!editable} /></Field>
                <Field label="Emirate"><AppSelect value={s.company.address.emirate} onChange={(v) => address("emirate", v)} disabled={!editable} options={EMIRATES.map((e) => ({ value: e, label: e }))} /></Field>
                <Field label="P.O. Box"><Input value={s.company.address.poBox} onChange={(e) => address("poBox", e.target.value)} disabled={!editable} /></Field>
                <Field label="Country"><Input value={s.company.address.country} onChange={(e) => address("country", e.target.value)} disabled={!editable} /></Field>
              </div>
            </div>
            {editable && <SaveBar onSave={() => save.mutate({ company: s.company })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="regional" className="mt-4">
          <Panel title="Regional & appearance">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Currency" hint="Amounts are stored in integer minor units with explicit currency codes"><AppSelect value={s.currency} onChange={(v) => set("currency", v as CurrencyCode)} disabled={!editable} options={[{ value: "AED", label: "AED — UAE dirham" }, { value: "SAR", label: "SAR — Saudi riyal" }, { value: "OMR", label: "OMR — Omani rial" }, { value: "USD", label: "USD — US dollar" }]} /></Field>
              <Field label="Language"><AppSelect value={s.language} onChange={(v) => set("language", v as "en" | "ar")} disabled={!editable} options={[{ value: "en", label: "English" }, { value: "ar", label: "العربية — Arabic (RTL)" }]} /></Field>
              <Field label="Time zone"><Input value={s.timezone} onChange={(e) => set("timezone", e.target.value)} disabled={!editable} /></Field>
              <Field label="Theme"><AppSelect value={theme ?? "light"} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} /></Field>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Arabic mode switches the layout to right-to-left and translates navigation; record data stays in its source language. Changing currency does not convert existing amounts.</p>
            {editable && <SaveBar onSave={() => save.mutate({ currency: s.currency, language: s.language, timezone: s.timezone })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="tax" className="mt-4">
          <Panel title="Tax configuration" description="Applies to new orders. Demo invoices are not certified tax documents.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Tax enabled"><Switch checked={s.tax.enabled} disabled={!editable} onCheckedChange={(v) => set("tax", { ...s.tax, enabled: v })} /></Field>
              <Field label="Tax label"><Input value={s.tax.label} onChange={(e) => set("tax", { ...s.tax, label: e.target.value })} disabled={!editable} /></Field>
              <Field label="Default rate %" hint="Products carry their own rate"><Input type="number" step="0.5" value={s.tax.defaultRateBps / 100} onChange={(e) => set("tax", { ...s.tax, defaultRateBps: Math.round(Number(e.target.value) * 100) })} disabled={!editable} /></Field>
              <Field label="Prices include tax"><Switch checked={s.tax.pricesIncludeTax} disabled={!editable} onCheckedChange={(v) => set("tax", { ...s.tax, pricesIncludeTax: v })} /></Field>
            </div>
            {editable && <SaveBar onSave={() => save.mutate({ tax: s.tax })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="numbering" className="mt-4">
          <Panel title="Document numbering" description="Prefixes for new documents. Running numbers continue from the last issued.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(["orderPrefix", "invoicePrefix", "receiptPrefix", "deliveryPrefix", "returnPrefix", "transferPrefix", "settlementPrefix", "routePrefix"] as const).map((k) => {
                const key = k.replace("Prefix", "");
                return (
                  <Field key={k} label={`${key[0].toUpperCase()}${key.slice(1)} prefix`} hint={`Next no. ${s.numbering.next[key] ?? 1}`}>
                    <Input value={s.numbering[k]} onChange={(e) => set("numbering", { ...s.numbering, [k]: e.target.value })} disabled={!editable} />
                  </Field>
                );
              })}
            </div>
            {editable && <SaveBar onSave={() => save.mutate({ numbering: { ...s.numbering, next: db.settings.numbering.next } })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="warehouses" className="mt-4 space-y-4">
          <Panel title="Warehouses" bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Code</th><th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Address</th><th className="px-4 py-2 font-medium">Location</th></tr></thead>
              <tbody>{db.warehouses.map((w) => <tr key={w.id} className="border-t"><td className="px-4 py-2 font-mono text-xs">{w.code}</td><td className="px-4 py-2 font-medium">{w.name}</td><td className="px-4 py-2 text-muted-foreground">{w.address}</td><td className="px-4 py-2 text-xs text-muted-foreground">{w.location.lat.toFixed(4)}, {w.location.lng.toFixed(4)}</td></tr>)}</tbody>
            </table>
          </Panel>
          {editable && (
            <Panel title="Add warehouse">
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Field label="Code"><Input value={wh.code} onChange={(e) => setWh({ ...wh, code: e.target.value.toUpperCase() })} placeholder="WH-SHJ" /></Field>
                <Field label="Name"><Input value={wh.name} onChange={(e) => setWh({ ...wh, name: e.target.value })} /></Field>
                <Field label="Address"><Input value={wh.address} onChange={(e) => setWh({ ...wh, address: e.target.value })} /></Field>
                <Field label="Emirate"><AppSelect value={wh.emirate} onChange={(v) => setWh({ ...wh, emirate: v })} options={EMIRATES.map((e) => ({ value: e, label: e }))} /></Field>
                <Field label="Latitude"><Input type="number" step="0.0001" value={wh.lat} onChange={(e) => setWh({ ...wh, lat: Number(e.target.value) })} /></Field>
                <Field label="Longitude"><Input type="number" step="0.0001" value={wh.lng} onChange={(e) => setWh({ ...wh, lng: Number(e.target.value) })} /></Field>
              </div>
              <div className="mt-3 flex justify-end"><Button onClick={() => saveWh.mutate(undefined)} disabled={!wh.code || !wh.name}><Plus /> Add warehouse</Button></div>
            </Panel>
          )}
        </TabsContent>

        <TabsContent value="territories" className="mt-4 space-y-4">
          <Panel title="Sales territories" bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Territory</th><th className="px-4 py-2 font-medium">Emirate</th><th className="px-4 py-2 text-right font-medium">Customers</th><th className="px-4 py-2 text-right font-medium">Vans</th></tr></thead>
              <tbody>{db.territories.map((t) => <tr key={t.id} className="border-t"><td className="px-4 py-2"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: t.color }} />{t.name}</td><td className="px-4 py-2 text-muted-foreground">{t.emirate}</td><td className="px-4 py-2 text-right">{db.customers.filter((c) => c.territoryId === t.id).length}</td><td className="px-4 py-2 text-right">{db.vehicles.filter((v) => v.territoryId === t.id).length}</td></tr>)}</tbody>
            </table>
          </Panel>
          {editable && (
            <Panel title="Add territory">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Name"><Input value={terr.name} onChange={(e) => setTerr({ ...terr, name: e.target.value })} placeholder="Ras Al Khaimah" /></Field>
                <Field label="Emirate"><AppSelect value={terr.emirate} onChange={(v) => setTerr({ ...terr, emirate: v })} options={EMIRATES.map((e) => ({ value: e, label: e }))} /></Field>
                <Field label="Map colour"><Input type="color" value={terr.color} onChange={(e) => setTerr({ ...terr, color: e.target.value })} className="h-8 p-1" /></Field>
              </div>
              <div className="mt-3 flex justify-end"><Button onClick={() => saveTerr.mutate(undefined)} disabled={terr.name.length < 2}><Plus /> Add territory</Button></div>
            </Panel>
          )}
        </TabsContent>

        <TabsContent value="catalog" className="mt-4">
          <Panel title="Product categories" description="Disabled categories are hidden from new product forms; existing products keep their category.">
            <ul className="grid gap-2 sm:grid-cols-2">
              {s.productCategories.map((c, i) => (
                <li key={c.key} className="flex items-center gap-3 rounded-lg border p-2.5">
                  <Switch checked={c.enabled} disabled={!editable} onCheckedChange={(v) => set("productCategories", s.productCategories.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} aria-label={`Enable ${c.label}`} />
                  <Input value={c.label} disabled={!editable} onChange={(e) => set("productCategories", s.productCategories.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="h-8" />
                  <span className="shrink-0 text-xs text-muted-foreground">{db.products.filter((p) => p.category === c.key).length} SKUs</span>
                </li>
              ))}
            </ul>
            {editable && <SaveBar onSave={() => save.mutate({ productCategories: s.productCategories })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="payments" className="mt-4">
          <Panel title="Payment methods">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(Object.keys(PAYMENT_METHOD_LABELS) as (keyof AppSettings["paymentMethods"])[]).map((m) => (
                <li key={m} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  {PAYMENT_METHOD_LABELS[m]}
                  <Switch checked={s.paymentMethods[m]} disabled={!editable} onCheckedChange={(v) => set("paymentMethods", { ...s.paymentMethods, [m]: v })} aria-label={PAYMENT_METHOD_LABELS[m]} />
                </li>
              ))}
            </ul>
            <Field label="Default payment terms (days)" className="mt-4 max-w-xs"><Input type="number" value={s.defaultPaymentTermsDays} onChange={(e) => set("defaultPaymentTermsDays", Number(e.target.value))} disabled={!editable} /></Field>
            {editable && <SaveBar onSave={() => save.mutate({ paymentMethods: s.paymentMethods, defaultPaymentTermsDays: s.defaultPaymentTermsDays })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="expiry" className="mt-4">
          <Panel title="Expiry warning thresholds" description="Comma-separated days before expiry. The smallest triggers per-batch alerts; the largest bounds the expiring-soon report.">
            <Field label="Thresholds (days)" className="max-w-sm"><Input value={thresholds} onChange={(e) => setThresholds(e.target.value)} disabled={!editable} placeholder="7, 15, 30" /></Field>
            {editable && (
              <SaveBar
                onSave={() => {
                  const list = [...new Set(thresholds.split(/[,\s]+/).filter(Boolean).map(Number))].sort((a, b) => a - b);
                  if (!list.length || list.some((n) => !Number.isInteger(n) || n <= 0)) return toast.error("Enter whole numbers of days, e.g. 7, 15, 30");
                  save.mutate({ expiryThresholdsDays: list });
                }}
              />
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="tracking" className="mt-4">
          <Panel title="Location tracking policy" description="Applied by the Flutter mobile app when it submits location_events. The web demo uses a simulator.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Ping interval (seconds)"><Input type="number" value={s.tracking.pingIntervalSec} onChange={(e) => set("tracking", { ...s.tracking, pingIntervalSec: Number(e.target.value) })} disabled={!editable} /></Field>
              <Field label="Offline after (minutes without ping)"><Input type="number" value={s.tracking.offlineAfterMin} onChange={(e) => set("tracking", { ...s.tracking, offlineAfterMin: Number(e.target.value) })} disabled={!editable} /></Field>
              <Field label="Retain history (days)"><Input type="number" value={s.tracking.retainDays} onChange={(e) => set("tracking", { ...s.tracking, retainDays: Number(e.target.value) })} disabled={!editable} /></Field>
              <Field label="Track only during shift"><Switch checked={s.tracking.trackOnlyDuringShift} disabled={!editable} onCheckedChange={(v) => set("tracking", { ...s.tracking, trackOnlyDuringShift: v })} /></Field>
              <Field label="Shift start"><Input type="time" value={s.tracking.shiftStart} onChange={(e) => set("tracking", { ...s.tracking, shiftStart: e.target.value })} disabled={!editable} /></Field>
              <Field label="Shift end"><Input type="time" value={s.tracking.shiftEnd} onChange={(e) => set("tracking", { ...s.tracking, shiftEnd: e.target.value })} disabled={!editable} /></Field>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Staff must be informed about location tracking; restrict collection to working hours in line with your privacy policy and applicable UAE regulations.</p>
            {editable && <SaveBar onSave={() => save.mutate({ tracking: s.tracking })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="notifications" className="mt-4">
          <Panel title="Notification preferences" description="Disabled categories are not raised in the notification centre.">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(Object.keys(NOTIFICATION_CATEGORY_LABELS) as NotificationCategory[]).map((c) => (
                <li key={c} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  {NOTIFICATION_CATEGORY_LABELS[c]}
                  <Switch checked={s.notificationPrefs[c]} disabled={!editable} onCheckedChange={(v) => set("notificationPrefs", { ...s.notificationPrefs, [c]: v })} aria-label={NOTIFICATION_CATEGORY_LABELS[c]} />
                </li>
              ))}
            </ul>
            {editable && <SaveBar onSave={() => save.mutate({ notificationPrefs: s.notificationPrefs })} />}
          </Panel>
        </TabsContent>

        <TabsContent value="system" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Panel title={<span className="flex items-center gap-2"><Database className="size-4" /> Demo data</span>}>
            <p className="text-sm text-muted-foreground">All records live in this browser (IndexedDB). Seeded {new Date(db.seededAt).toLocaleString()} — {db.customers.length} customers, {db.products.length} products, {db.orders.length} orders, {db.movements.length} stock movements.</p>
            <Button variant="destructive" className="mt-4" onClick={() => setConfirmReset(true)} disabled={!editable}>
              <Trash2 /> Reset demo data
            </Button>
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><Server className="size-4" /> Backend</span>}>
            <p className="text-sm">Data gateway: <strong>Local (browser)</strong></p>
            <p className="mt-1 text-sm">Supabase environment: <strong>{isSupabaseConfigured() ? "configured (not used by demo)" : "not configured"}</strong></p>
            <p className="mt-2 text-xs text-muted-foreground">See the README and <code>supabase/</code> for the production schema, RLS policies and RPC functions. Service-role keys must never be placed in the browser.</p>
          </Panel>
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset all demo data?"
        description="Every change made in this browser (orders, imports, settings) is discarded and fresh demo data is generated for today."
        confirmLabel="Reset data"
        destructive
        onConfirm={async () => {
          setConfirmReset(false);
          await reset();
          restartSim();
          toast.success("Demo data regenerated");
        }}
      />
    </div>
  );
}
