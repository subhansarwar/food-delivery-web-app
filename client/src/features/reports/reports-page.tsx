"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Download, Info, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { AppSelect } from "@/components/shared/app-select";
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/shared/date-range-filter";
import { Panel } from "@/components/shared/misc";
import { axisProps, CHART_COLORS, ChartLegend, ChartTooltip, gridProps, moneyTick } from "@/components/shared/charts";
import { useDbState } from "@/hooks/use-app";
import { formatMoney, formatNumber, formatPercent, fromMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { PRODUCT_CATEGORY_LABELS } from "@/lib/labels";
import { exportWorkbook, stamp } from "@/lib/excel";
import { cn } from "@/lib/utils";
import { REPORTS, type ReportColumn, type ReportFilters } from "./report-definitions";

const fmt = (c: ReportColumn, v: unknown) => {
  if (c.kind === "money") return formatMoney(Number(v ?? 0));
  if (c.kind === "percent") return formatPercent(Number(v ?? 0));
  if (c.kind === "number") return formatNumber(Number(v ?? 0));
  return String(v ?? "");
};

export function ReportsPage() {
  const db = useDbState();
  const params = useSearchParams();
  const [key, setKey] = useState(params.get("report") ?? "daily_sales");
  const [range, setRange] = useState<RangeValue>(() => rangeFromPreset(params.get("report") === "monthly_sales" ? "mtd" : "30d"));
  const [rep, setRep] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [territory, setTerritory] = useState("");
  const [category, setCategory] = useState("");
  const def = REPORTS.find((r) => r.key === key) ?? REPORTS[0];
  const filters: ReportFilters = { range: range.range, rep: rep || undefined, vehicle: vehicle || undefined, territory: territory || undefined, category: category || undefined };
  const out = useMemo(() => def.build(db, filters), [db, def, range, rep, vehicle, territory, category]); // eslint-disable-line react-hooks/exhaustive-deps

  const columns = useMemo<ColumnDef<Record<string, string | number>, unknown>[]>(
    () => out.columns.map((c) => ({ accessorKey: c.key, header: c.label, cell: ({ getValue }) => <span className={c.kind === "money" && Number(getValue()) < 0 ? "text-red-600" : ""}>{fmt(c, getValue())}</span>, meta: { align: c.kind && c.kind !== "text" ? "right" : undefined } })),
    [out.columns],
  );

  const exportReport = () =>
    exportWorkbook(`report-${def.key}-${stamp()}`, [
      { name: "Summary", rows: [{ Report: def.label, Period: def.filters.includes("range") ? `${fmtDate(range.range.from)} – ${fmtDate(range.range.to)}` : "Current" }, ...out.summary.map((s) => ({ Report: s.label, Period: s.value }))] },
      { name: "Data", rows: out.rows.map((r) => Object.fromEntries(out.columns.map((c) => [c.kind === "money" ? `${c.label} (AED)` : c.label, c.kind === "money" ? fromMinor(Number(r[c.key] ?? 0)) : c.kind === "percent" ? Math.round(Number(r[c.key] ?? 0) * 1000) / 10 : r[c.key]]))) },
    ]);

  const groups = [...new Set(REPORTS.map((r) => r.group))];
  const chart = out.chart;
  const ChartEl = chart && (
    <ResponsiveContainer width="100%" height="100%">
      {chart.type === "area" ? (
        <AreaChart data={chart.data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey={chart.xKey} {...axisProps} minTickGap={20} />
          <YAxis {...axisProps} tickFormatter={chart.money ? moneyTick : undefined} width={52} />
          <Tooltip content={<ChartTooltip money={chart.money} />} />
          {chart.series.map((s, i) => (
            <Area key={s.key} dataKey={s.key} name={s.label} stroke={CHART_COLORS[i]} fill={CHART_COLORS[i]} fillOpacity={0.15} strokeWidth={2} type="monotone" />
          ))}
        </AreaChart>
      ) : chart.type === "line" ? (
        <LineChart data={chart.data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey={chart.xKey} {...axisProps} />
          <YAxis {...axisProps} width={52} />
          <Tooltip content={<ChartTooltip money={chart.money} />} />
          {chart.series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} name={s.label} stroke={CHART_COLORS[i]} strokeWidth={2} dot={false} />
          ))}
        </LineChart>
      ) : (
        <BarChart data={chart.data} margin={{ left: 0, right: 8, top: 8 }} barGap={2}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey={chart.xKey} {...axisProps} interval={chart.data.length > 12 ? "preserveStartEnd" : 0} fontSize={10} tickFormatter={(v: string) => (String(v).length > 14 ? `${String(v).slice(0, 13)}…` : v)} />
          <YAxis {...axisProps} tickFormatter={chart.money ? moneyTick : undefined} width={52} />
          <Tooltip content={<ChartTooltip money={chart.money} />} cursor={{ fill: "var(--muted)" }} />
          {chart.series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={CHART_COLORS[i]} stackId={chart.type === "stacked" ? "a" : undefined} radius={chart.type === "stacked" && i < chart.series.length - 1 ? 0 : [4, 4, 0, 0]} maxBarSize={36} />
          ))}
        </BarChart>
      )}
    </ResponsiveContainer>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & analytics"
        description="Every figure is computed from operational records. Use filters, export to Excel or print."
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> Print
            </Button>
            <Button onClick={exportReport}>
              <Download /> Export to Excel
            </Button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Reports" className="no-print space-y-4 lg:sticky lg:top-20 lg:self-start">
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{g}</p>
              <ul className="space-y-0.5">
                {REPORTS.filter((r) => r.group === g).map((r) => (
                  <li key={r.key}>
                    <button type="button" onClick={() => setKey(r.key)} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm", key === r.key ? "bg-emerald-50 font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                      <BarChart3 className="size-3.5 shrink-0" /> {r.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div className="print-area rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{def.label}</h2>
                <p className="text-sm text-muted-foreground">{def.description}</p>
                <p className="mt-1 hidden text-xs text-muted-foreground print:block">
                  {db.settings.company.name} · generated {fmtDate(new Date())} {def.filters.includes("range") && `· period ${fmtDate(range.range.from)} – ${fmtDate(range.range.to)}`}
                </p>
              </div>
            </div>
            <div className="no-print mt-3 flex flex-wrap items-center gap-2">
              {def.filters.includes("range") && <DateRangeFilter value={range} onChange={setRange} />}
              {def.filters.includes("rep") && <AppSelect size="sm" className="w-40" aria-label="Representative" allowEmpty emptyLabel="All reps" value={rep} onChange={setRep} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} />}
              {def.filters.includes("vehicle") && <AppSelect size="sm" className="w-32" aria-label="Vehicle" allowEmpty emptyLabel="All vans" value={vehicle} onChange={setVehicle} options={db.vehicles.map((v) => ({ value: v.id, label: v.name }))} />}
              {def.filters.includes("territory") && <AppSelect size="sm" className="w-40" aria-label="Territory" allowEmpty emptyLabel="All territories" value={territory} onChange={setTerritory} options={db.territories.map((t) => ({ value: t.id, label: t.name }))} />}
              {def.filters.includes("category") && <AppSelect size="sm" className="w-44" aria-label="Category" allowEmpty emptyLabel="All categories" value={category} onChange={setCategory} options={Object.entries(PRODUCT_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} />}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {out.summary.map((s) => (
                <div key={s.label} className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                  <p className="tabular mt-1 text-sm font-semibold">{s.value}</p>
                </div>
              ))}
            </div>
            {out.note && (
              <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" /> {out.note}
              </p>
            )}
            {chart && chart.data.length > 0 && (
              <div className="mt-4">
                {chart.series.length > 1 && <ChartLegend items={chart.series.map((s, i) => ({ label: s.label, color: CHART_COLORS[i] }))} />}
                <div className="mt-2 h-64">{ChartEl}</div>
              </div>
            )}
          </div>
          <Panel title="Detail" bodyClassName="p-0" className="print-area">
            <DataTable key={def.key} data={out.rows} columns={columns} pageSize={25} className="rounded-none border-0 shadow-none" />
          </Panel>
        </div>
      </div>
    </div>
  );
}
