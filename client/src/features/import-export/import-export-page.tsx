"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Copy, Download, FileSpreadsheet, FileUp, Info, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/misc";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { useCan, useDbState } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { exportRows, parseWorkbook, type ParsedWorkbook, stamp } from "@/lib/excel";
import { fmtDateTime } from "@/lib/dates";
import { audit } from "@/lib/domain/context";
import { cn } from "@/lib/utils";
import { autoMap, IMPORT_DEFS, type ImportEntity, type Values } from "./import-definitions";
import { downloadTemplate, EXPORTS, runExport } from "./exporters";

const SAMPLES: Record<ImportEntity, string> = {
  customers: "/samples/sample-customers.xlsx",
  products: "/samples/sample-products.xlsx",
  opening_inventory: "/samples/sample-opening-inventory.xlsx",
  opening_balances: "/samples/sample-opening-balances.xlsx",
  sales: "/samples/sample-sales-history.xlsx",
  employees: "/samples/sample-employees.xlsx",
  vehicles: "/samples/sample-vehicles.xlsx",
};

type RowState = "valid" | "error" | "duplicate_file" | "existing_skip" | "existing_update";
interface Checked {
  index: number;
  values: Values;
  errors: string[];
  state: RowState;
  parsed?: unknown;
  existing?: { id: string; label: string };
}

const STEPS = ["Upload", "Worksheet", "Map columns", "Validate & preview", "Results"];

export function ImportExportPage() {
  const db = useDbState();
  const can = useCan();
  const params = useSearchParams();
  const [entity, setEntity] = useState<ImportEntity>((params.get("entity") as ImportEntity) ?? "customers");
  const [step, setStep] = useState(0);
  const [wb, setWb] = useState<ParsedWorkbook | null>(null);
  const [sheet, setSheet] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [strategy, setStrategy] = useState<"skip" | "update">("skip");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number; failed: number; checked: Checked[] } | null>(null);
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset("30d"));
  const def = IMPORT_DEFS[entity];

  const reset = () => {
    setStep(0);
    setWb(null);
    setSheet("");
    setMapping({});
    setResult(null);
    setStrategy("skip");
  };

  const load = async (file: File) => {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return toast.error("Please choose an .xlsx, .xls or .csv file");
    if (file.size > 10_000_000) return toast.error("File is larger than 10 MB");
    setLoading(true);
    try {
      const parsed = await parseWorkbook(file);
      const first = parsed.sheetNames.find((n) => parsed.sheets[n].rows.length) ?? parsed.sheetNames[0];
      setWb(parsed);
      setSheet(first);
      setMapping(autoMap(def, parsed.sheets[first]?.headers ?? []));
      setStep(parsed.sheetNames.length > 1 ? 1 : 2);
    } catch (e) {
      toast.error(`Could not read file: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const loadSample = async () => {
    setLoading(true);
    try {
      const res = await fetch(SAMPLES[entity]);
      if (!res.ok) throw new Error("Sample not found");
      const blob = await res.blob();
      await load(new File([blob], SAMPLES[entity].split("/").pop()!));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load sample");
      setLoading(false);
    }
  };

  const data = wb && sheet ? wb.sheets[sheet] : null;
  const missingRequired = def.fields.filter((f) => f.required && !mapping[f.key]);

  const checked: Checked[] = useMemo(() => {
    if (!data || step < 3) return [];
    const seen = new Set<string>();
    return data.rows.map((raw, index) => {
      const values: Values = {};
      for (const f of def.fields) if (mapping[f.key]) values[f.key] = raw[mapping[f.key]];
      const { errors, parsed } = def.validate(db, values);
      const id = def.identity(values);
      if (errors.length) return { index, values, errors, state: "error" as const };
      if (seen.has(id)) return { index, values, errors: ["Duplicate of an earlier row in this file"], state: "duplicate_file" as const };
      seen.add(id);
      const existing = def.findExisting(db, values);
      if (existing) return { index, values, errors: [], parsed, existing, state: strategy === "update" && def.allowUpdate ? ("existing_update" as const) : ("existing_skip" as const) };
      return { index, values, errors: [], parsed, state: "valid" as const };
    });
  }, [data, step, def, mapping, db, strategy]);

  const counts = useMemo(() => {
    const c: Record<RowState, number> = { valid: 0, error: 0, duplicate_file: 0, existing_skip: 0, existing_update: 0 };
    checked.forEach((r) => c[r.state]++);
    return c;
  }, [checked]);

  const runImport = useCommand(
    (d, ctx) => {
      const rows = checked.filter((r) => r.state === "valid" || r.state === "existing_update").map((r) => ({ parsed: r.parsed, existingId: r.state === "existing_update" ? r.existing?.id : undefined }));
      const out = def.applyBatch(d, ctx, rows);
      audit(d, ctx, { txnId: ctx.newId(), action: `import.${def.key}`, entityType: "import", entityId: def.key, summary: `Excel import (${wb?.fileName}): ${out.created} created, ${out.updated} updated, ${counts.existing_skip + counts.duplicate_file} skipped, ${counts.error} failed` });
      return out;
    },
    {
      rpc: `import_${entity}`,
      success: (r) => `Import complete — ${r.created} created, ${r.updated} updated`,
      onSuccess: (r) => {
        setResult({ ...r, skipped: counts.existing_skip + counts.duplicate_file, failed: counts.error, checked });
        setStep(4);
      },
    },
  );

  const importable = counts.valid + counts.existing_update;
  const history = db.audit.filter((a) => a.action.startsWith("import.")).slice(-8).reverse();

  const stateBadge = (r: Checked) =>
    r.state === "valid" ? <StatusBadge tone="success" label="New" /> : r.state === "error" ? <StatusBadge tone="danger" label="Error" /> : r.state === "duplicate_file" ? <StatusBadge tone="neutral" label="Duplicate in file" /> : r.state === "existing_update" ? <StatusBadge tone="info" label="Will update" /> : <StatusBadge tone="warning" label="Exists — skip" />;

  return (
    <div className="space-y-6">
      <PageHeader title="Excel import / export" description="Migrate spreadsheet data with validation, duplicate detection and row-level errors — and export any dataset back to Excel." />
      <Tabs defaultValue="import">
        <TabsList>
          <TabsTrigger value="import">Import wizard</TabsTrigger>
          <TabsTrigger value="export">Export center</TabsTrigger>
          <TabsTrigger value="templates">Templates & samples</TabsTrigger>
        </TabsList>

        <TabsContent value="import" className="mt-4 space-y-4">
          {!can("import.run") && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">Your demo role can preview imports but not apply them.</p>}
          <ol className="flex flex-wrap items-center gap-2 text-xs">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                <span className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium", i === step ? "bg-emerald-600 text-white" : i < step ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                  {i < step ? <CheckCircle2 className="size-3" /> : <span>{i + 1}</span>} {s}
                </span>
                {i < STEPS.length - 1 && <ArrowRight className="size-3 text-muted-foreground" />}
              </li>
            ))}
          </ol>

          {step === 0 && (
            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
              <Panel title="1. Choose what to import and upload a file">
                <div className="grid gap-4">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(Object.keys(IMPORT_DEFS) as ImportEntity[]).map((k) => (
                      <button key={k} type="button" onClick={() => setEntity(k)} className={cn("rounded-lg border p-3 text-left text-sm transition-colors", entity === k ? "border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20 dark:bg-emerald-500/5" : "hover:border-emerald-300")}>
                        <span className="block font-medium">{IMPORT_DEFS[k].label}</span>
                        <span className="mt-0.5 line-clamp-2 block text-[11px] text-muted-foreground">{IMPORT_DEFS[k].description}</span>
                      </button>
                    ))}
                  </div>
                  <label
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files[0];
                      if (f) void load(f);
                    }}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center hover:border-emerald-400 hover:bg-emerald-50/30 dark:hover:bg-emerald-500/5"
                  >
                    {loading ? <Loader2 className="size-8 animate-spin text-muted-foreground" /> : <FileUp className="size-8 text-muted-foreground" />}
                    <span className="mt-3 text-sm font-medium">Drop an .xlsx or .csv file, or click to browse</span>
                    <span className="mt-1 text-xs text-muted-foreground">First row must contain column headers · max 10 MB</span>
                    <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={loadSample} disabled={loading}>
                      <FileSpreadsheet /> Use sample {def.label.toLowerCase()} file
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => downloadTemplate(entity)}>
                      <Download /> Download template
                    </Button>
                  </div>
                </div>
              </Panel>
              <Panel title="How imports work">
                <ul className="space-y-2 text-xs text-muted-foreground">
                  <li className="flex gap-2"><Info className="mt-0.5 size-3.5 shrink-0" /> Columns are auto-mapped by name; you can adjust mappings.</li>
                  <li className="flex gap-2"><Info className="mt-0.5 size-3.5 shrink-0" /> Every row is validated; errors are listed per row and never imported.</li>
                  <li className="flex gap-2"><Copy className="mt-0.5 size-3.5 shrink-0" /> Duplicates: {def.duplicateRule}</li>
                  <li className="flex gap-2"><Info className="mt-0.5 size-3.5 shrink-0" /> Existing records are skipped unless you explicitly choose “update”. Nothing is overwritten silently.</li>
                  <li className="flex gap-2"><Info className="mt-0.5 size-3.5 shrink-0" /> The import runs as one transaction — all valid rows or none.</li>
                </ul>
              </Panel>
            </div>
          )}

          {step === 1 && wb && (
            <Panel title="2. Select worksheet" description={wb.fileName}>
              <div className="grid gap-2 sm:grid-cols-3">
                {wb.sheetNames.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setSheet(n);
                      setMapping(autoMap(def, wb.sheets[n].headers));
                    }}
                    className={cn("rounded-lg border p-3 text-left", sheet === n ? "border-emerald-500 ring-2 ring-emerald-500/20" : "hover:border-emerald-300")}
                  >
                    <span className="block font-medium">{n}</span>
                    <span className="text-xs text-muted-foreground">{wb.sheets[n].rows.length} rows · {wb.sheets[n].headers.length} columns</span>
                  </button>
                ))}
              </div>
              <div className="mt-4 flex justify-between">
                <Button variant="outline" onClick={reset}><ArrowLeft /> Back</Button>
                <Button onClick={() => setStep(2)} disabled={!sheet || !wb.sheets[sheet].rows.length}>Continue <ArrowRight /></Button>
              </div>
            </Panel>
          )}

          {step === 2 && data && (
            <Panel title="3. Map columns" description={`${wb?.fileName} · sheet “${sheet}” · ${data.rows.length} rows`}>
              <div className="grid gap-2 md:grid-cols-2">
                {def.fields.map((f) => (
                  <div key={f.key} className="flex items-center gap-3 rounded-lg border p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {f.label} {f.required && <span className="text-red-500">*</span>}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">e.g. {String(f.example) || "—"}</p>
                    </div>
                    <AppSelect
                      className="w-52"
                      size="sm"
                      aria-label={`Column for ${f.label}`}
                      allowEmpty
                      emptyLabel="— Not mapped —"
                      value={mapping[f.key] ?? ""}
                      onChange={(v) => setMapping((m) => ({ ...m, [f.key]: v }))}
                      options={data.headers.map((h) => ({ value: h, label: h }))}
                      invalid={f.required && !mapping[f.key]}
                    />
                  </div>
                ))}
              </div>
              {missingRequired.length > 0 && <p className="mt-3 text-xs text-red-600">Map required fields: {missingRequired.map((f) => f.label).join(", ")}</p>}
              <div className="mt-4 flex justify-between">
                <Button variant="outline" onClick={() => setStep(wb && wb.sheetNames.length > 1 ? 1 : 0)}><ArrowLeft /> Back</Button>
                <Button onClick={() => setStep(3)} disabled={missingRequired.length > 0}>Validate rows <ArrowRight /></Button>
              </div>
            </Panel>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                {[
                  { l: "New records", v: counts.valid, t: "text-emerald-600" },
                  { l: "Will update", v: counts.existing_update, t: "text-blue-600" },
                  { l: "Existing — skipped", v: counts.existing_skip, t: "text-amber-600" },
                  { l: "Duplicates in file", v: counts.duplicate_file, t: "text-slate-600" },
                  { l: "Rows with errors", v: counts.error, t: "text-red-600" },
                ].map((x) => (
                  <div key={x.l} className="rounded-xl border bg-card p-3">
                    <p className="text-xs text-muted-foreground">{x.l}</p>
                    <p className={cn("text-xl font-semibold", x.t)}>{x.v}</p>
                  </div>
                ))}
              </div>
              <Panel
                title="4. Validate & preview"
                description="Review row-level results before confirming."
                actions={
                  def.allowUpdate && (
                    <AppSelect
                      size="sm"
                      className="w-64"
                      aria-label="Existing records"
                      value={strategy}
                      onChange={(v) => setStrategy(v as "skip" | "update")}
                      options={[{ value: "skip", label: "Existing records: skip (safe)" }, { value: "update", label: "Existing records: update with file values" }]}
                    />
                  )
                }
                bodyClassName="p-0"
              >
                <div className="max-h-[50vh] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Result</th>
                        {def.fields.filter((f) => mapping[f.key]).slice(0, 5).map((f) => (
                          <th key={f.key} className="px-3 py-2 font-medium">{f.label}</th>
                        ))}
                        <th className="px-3 py-2 font-medium">Messages</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checked.map((r) => (
                        <tr key={r.index} className={cn("border-t", r.state === "error" && "bg-red-50/50 dark:bg-red-500/5")}>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{r.index + 2}</td>
                          <td className="px-3 py-2">{stateBadge(r)}</td>
                          {def.fields.filter((f) => mapping[f.key]).slice(0, 5).map((f) => (
                            <td key={f.key} className="max-w-40 truncate px-3 py-2">{String(r.values[f.key] ?? "")}</td>
                          ))}
                          <td className="px-3 py-2 text-xs">
                            {r.errors.map((e) => <div key={e} className="text-red-600">{e}</div>)}
                            {r.existing && <div className="text-muted-foreground">{r.existing.label}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <div className="flex flex-wrap justify-between gap-2">
                <Button variant="outline" onClick={() => setStep(2)}><ArrowLeft /> Back to mapping</Button>
                <div className="flex gap-2">
                  {counts.error > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => exportRows(`import-errors-${def.key}-${stamp()}`, checked.filter((r) => r.state === "error").map((r) => ({ Row: r.index + 2, ...Object.fromEntries(Object.entries(r.values).map(([k, v]) => [def.fields.find((f) => f.key === k)?.label ?? k, v as string])), Errors: r.errors.join("; ") })), "Errors")}
                    >
                      <Download /> Error report
                    </Button>
                  )}
                  <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={!importable || runImport.isPending || !can("import.run")} onClick={() => runImport.mutate(undefined)}>
                    <Upload /> Import {importable} record{importable === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 4 && result && (
            <Panel title="5. Import results">
              <div className="flex items-start gap-4">
                <CheckCircle2 className="size-10 shrink-0 text-emerald-500" />
                <div className="flex-1">
                  <p className="font-semibold">{def.label} imported from {wb?.fileName}</p>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div><p className="text-xs text-muted-foreground">Created</p><p className="text-xl font-semibold text-emerald-600">{result.created}</p></div>
                    <div><p className="text-xs text-muted-foreground">Updated</p><p className="text-xl font-semibold text-blue-600">{result.updated}</p></div>
                    <div><p className="text-xs text-muted-foreground">Skipped (duplicates)</p><p className="text-xl font-semibold text-amber-600">{result.skipped}</p></div>
                    <div><p className="text-xs text-muted-foreground">Failed validation</p><p className="text-xl font-semibold text-red-600">{result.failed}</p></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="outline" onClick={reset}><RotateCcw /> Import another file</Button>
                    {entity === "customers" && <Button variant="outline" render={<Link href="/customers" />}>View customers</Button>}
                    {entity === "products" && <Button variant="outline" render={<Link href="/products" />}>View catalog</Button>}
                    {entity === "opening_inventory" && <Button variant="outline" render={<Link href="/inventory/warehouse" />}>View inventory</Button>}
                    {entity === "sales" && <Button variant="outline" render={<Link href="/sales/orders" />}>View orders</Button>}
                  </div>
                </div>
              </div>
            </Panel>
          )}

          {history.length > 0 && (
            <Panel title="Recent imports">
              <ul className="space-y-1.5 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2">
                    <span>{h.summary}</span>
                    <span className="text-xs text-muted-foreground">{h.actor} · {fmtDateTime(h.at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </TabsContent>

        <TabsContent value="export" className="mt-4 space-y-4">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Date range for dated exports:</span>
            <DateRangeFilter value={range} onChange={setRange} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {EXPORTS.map((e) => (
              <div key={e.key} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10"><FileSpreadsheet className="size-4" /></span>
                  <div>
                    <p className="text-sm font-medium">{e.label}</p>
                    <p className="text-xs text-muted-foreground">{e.description}{e.dated ? " · uses date range" : ""}</p>
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => runExport(e, db, range.range)}>
                  <Download /> .xlsx
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4">
              <div>
                <p className="text-sm font-medium">Reports</p>
                <p className="text-xs text-muted-foreground">19 analytical reports with filters</p>
              </div>
              <Button size="sm" variant="outline" render={<Link href="/reports" />}>Open</Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="templates" className="mt-4">
          <Panel bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Dataset</th>
                  <th className="px-4 py-2 font-medium">Required columns</th>
                  <th className="px-4 py-2 font-medium">Duplicate rule</th>
                  <th className="px-4 py-2 text-right font-medium">Downloads</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(IMPORT_DEFS) as ImportEntity[]).map((k) => (
                  <tr key={k} className="border-t align-top">
                    <td className="px-4 py-3 font-medium">{IMPORT_DEFS[k].label}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{IMPORT_DEFS[k].fields.filter((f) => f.required).map((f) => f.label).join(", ")}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{IMPORT_DEFS[k].duplicateRule}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="xs" variant="outline" onClick={() => downloadTemplate(k)}><Download /> Template</Button>
                        <Button size="xs" variant="outline" render={<a href={SAMPLES[k]} download />}><FileSpreadsheet /> Sample</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><AlertCircle className="size-3.5" /> Sample files intentionally include a duplicate and an invalid row so validation and duplicate detection can be demonstrated.</p>
        </TabsContent>
      </Tabs>
    </div>
  );
}
