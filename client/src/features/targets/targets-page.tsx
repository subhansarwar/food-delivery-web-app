"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Medal, Pencil, Plus, Target, Trash2, Trophy } from "lucide-react";
import { format, startOfMonth } from "date-fns";
import type { SalesTarget } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { AppSelect } from "@/components/shared/app-select";
import { Field } from "@/components/shared/form-field";
import { Money, Panel, PersonAvatar, ProgressBar } from "@/components/shared/misc";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { axisProps, CHART_COLORS, ChartLegend, ChartTooltip, gridProps, moneyTick, OTHER_COLOR } from "@/components/shared/charts";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { targetSchema, type TargetForm, type TargetValues } from "@/lib/schemas";
import { deleteTarget, upsertTarget } from "@/lib/domain/masterdata";
import { targetAchieved } from "@/lib/domain/analytics";
import { formatMoney, formatPercent, fromMinor } from "@/lib/money";
import { fmtDate, toISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";

const SCOPE_LABEL = { sales_rep: "Representative", vehicle: "Vehicle", territory: "Territory" } as const;

function TargetDialog({ open, onOpenChange, target }: { open: boolean; onOpenChange: (o: boolean) => void; target?: SalesTarget }) {
  const db = useDbState();
  const defaults = (): TargetForm => (target ? { period: target.period, scope: target.scope, scopeId: target.scopeId, periodStart: target.period === "monthly" ? target.periodStart.slice(0, 7) : target.periodStart, amount: fromMinor(target.amount) } : { period: "monthly", scope: "sales_rep", scopeId: "", periodStart: format(new Date(), "yyyy-MM"), amount: 20000 });
  const form = useForm<TargetForm, unknown, TargetValues>({ resolver: zodResolver(targetSchema), defaultValues: defaults() });
  const { register, handleSubmit, control, reset, watch, setValue, formState } = form;
  useEffect(() => {
    if (open) reset(defaults());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target]);
  const period = watch("period");
  const scope = watch("scope");
  const save = useCommand((d, ctx, v: TargetValues) => upsertTarget(d, ctx, v, target?.id), { rpc: "upsert_sales_target", success: "Target saved", onSuccess: () => onOpenChange(false) });
  const scopeOptions = scope === "sales_rep" ? db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name })) : scope === "vehicle" ? db.vehicles.map((v) => ({ value: v.id, label: v.name })) : db.territories.map((t) => ({ value: t.id, label: t.name }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target ? "Edit target" : "New sales target"}</DialogTitle>
          <DialogDescription>Targets are measured against net revenue (excl. VAT) from confirmed and completed orders.</DialogDescription>
        </DialogHeader>
        <form id="target-form" className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
          <Field label="Period">
            <Controller control={control} name="period" render={({ field }) => <AppSelect value={field.value} onChange={(v) => { field.onChange(v); setValue("periodStart", v === "monthly" ? format(new Date(), "yyyy-MM") : toISODate(new Date())); }} options={[{ value: "monthly", label: "Monthly" }, { value: "daily", label: "Daily" }]} />} />
          </Field>
          <Field label={period === "monthly" ? "Month" : "Day"} error={formState.errors.periodStart?.message}>
            <Input type={period === "monthly" ? "month" : "date"} {...register("periodStart")} />
          </Field>
          <Field label="Applies to">
            <Controller control={control} name="scope" render={({ field }) => <AppSelect value={field.value} onChange={(v) => { field.onChange(v); setValue("scopeId", ""); }} options={Object.entries(SCOPE_LABEL).map(([value, label]) => ({ value, label }))} />} />
          </Field>
          <Field label={SCOPE_LABEL[scope as keyof typeof SCOPE_LABEL]} error={formState.errors.scopeId?.message}>
            <Controller control={control} name="scopeId" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={scopeOptions} placeholder="Choose" />} />
          </Field>
          <Field label="Target amount (AED, net)" error={formState.errors.amount?.message} className="sm:col-span-2">
            <Input type="number" step="100" {...register("amount")} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="target-form" disabled={save.isPending}>Save target</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TargetsPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const [scope, setScope] = useState<"sales_rep" | "vehicle" | "territory">("sales_rep");
  const [period, setPeriod] = useState<"monthly" | "daily">("monthly");
  const [editing, setEditing] = useState<SalesTarget | undefined>();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<SalesTarget | null>(null);
  const del = useCommand((d, ctx, tid: string) => deleteTarget(d, ctx, tid), { rpc: "delete_sales_target", success: "Target deleted", onSuccess: () => setDeleting(null) });
  const nameOf = (t: SalesTarget) => (t.scope === "sales_rep" ? lk.employees.get(t.scopeId)?.name : t.scope === "vehicle" ? lk.vehicles.get(t.scopeId)?.name : lk.territories.get(t.scopeId)?.name) ?? "—";

  const rows = useMemo(
    () =>
      db.targets
        .filter((t) => t.scope === scope && t.period === period)
        .map((t) => ({ t, name: nameOf(t), achieved: targetAchieved(db, t) }))
        .sort((a, b) => b.t.periodStart.localeCompare(a.t.periodStart) || b.achieved / b.t.amount - a.achieved / a.t.amount),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, scope, period, lk],
  );
  const current = rows.filter((r) => r.t.periodStart === (period === "monthly" ? toISODate(startOfMonth(new Date())) : toISODate(new Date())));
  const leaderboard = [...current].sort((a, b) => b.achieved / b.t.amount - a.achieved / a.t.amount);
  const totalTarget = current.reduce((s, r) => s + r.t.amount, 0);
  const totalAchieved = current.reduce((s, r) => s + r.achieved, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Sales targets" description="Daily and monthly targets by representative, vehicle and territory — achievement is calculated from live orders." actions={can("targets.manage") && <Button onClick={() => { setEditing(undefined); setOpen(true); }}><Plus /> New target</Button>} />
      <div className="flex flex-wrap gap-2">
        <div className="flex rounded-lg border p-0.5">
          {(Object.keys(SCOPE_LABEL) as (keyof typeof SCOPE_LABEL)[]).map((s) => (
            <Button key={s} size="sm" variant={scope === s ? "secondary" : "ghost"} onClick={() => setScope(s)}>{SCOPE_LABEL[s]}</Button>
          ))}
        </div>
        <div className="flex rounded-lg border p-0.5">
          <Button size="sm" variant={period === "monthly" ? "secondary" : "ghost"} onClick={() => setPeriod("monthly")}>Monthly</Button>
          <Button size="sm" variant={period === "daily" ? "secondary" : "ghost"} onClick={() => setPeriod("daily")}>Daily</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`Current ${period} target`} value={formatMoney(totalTarget, { compact: true })} icon={Target} />
        <StatCard label="Achieved" value={formatMoney(totalAchieved, { compact: true })} icon={Trophy} tone="success" />
        <StatCard label="Achievement" value={formatPercent(totalTarget ? totalAchieved / totalTarget : 0, 0)} tone={totalAchieved >= totalTarget ? "success" : "warning"} />
        <StatCard label="On / above target" value={`${current.filter((r) => r.achieved >= r.t.amount).length} / ${current.length}`} icon={Medal} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Target vs achieved" description={`Current ${period} period`} className="xl:col-span-2" actions={<ChartLegend items={[{ label: "Achieved", color: CHART_COLORS[0] }, { label: "Target", color: OTHER_COLOR }]} />}>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={current.map((r) => ({ name: r.name.split(" ")[0], achieved: r.achieved, target: r.t.amount }))} margin={{ left: 0, right: 8, top: 8 }} barGap={2}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} fontSize={10} />
                <YAxis {...axisProps} tickFormatter={moneyTick} width={52} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--muted)" }} />
                <Bar dataKey="achieved" name="Achieved" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="target" name="Target" fill={OTHER_COLOR} radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Leaderboard" description="Ranked by achievement %">
          <ol className="space-y-3">
            {leaderboard.map((r, i) => (
              <li key={r.t.id} className="flex items-center gap-3">
                <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-bold", i === 0 ? "bg-amber-400 text-white" : i === 1 ? "bg-slate-300 text-slate-800" : i === 2 ? "bg-orange-300 text-orange-900" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                <PersonAvatar name={r.name} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{r.name}</p>
                  <ProgressBar value={r.achieved / r.t.amount} tone={r.achieved >= r.t.amount ? "brand" : "warning"} className="mt-1" />
                </div>
                <span className="tabular text-sm font-semibold">{formatPercent(r.achieved / r.t.amount, 0)}</span>
              </li>
            ))}
            {!leaderboard.length && <li className="text-sm text-muted-foreground">No targets for the current period.</li>}
          </ol>
        </Panel>
      </div>
      <Panel title="All targets" bodyClassName="p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2 font-medium">{SCOPE_LABEL[scope]}</th><th className="px-4 py-2 font-medium">Period</th><th className="px-4 py-2 text-right font-medium">Target</th><th className="px-4 py-2 text-right font-medium">Achieved</th><th className="w-56 px-4 py-2 font-medium">Progress</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t.id} className="border-t">
                <td className="px-4 py-2 font-medium">{r.name}</td>
                <td className="px-4 py-2 text-muted-foreground">{r.t.period === "monthly" ? format(new Date(`${r.t.periodStart}T00:00:00`), "MMMM yyyy") : fmtDate(r.t.periodStart)}</td>
                <td className="px-4 py-2 text-right"><Money value={r.t.amount} /></td>
                <td className="px-4 py-2 text-right"><Money value={r.achieved} /></td>
                <td className="px-4 py-2"><div className="flex items-center gap-2"><ProgressBar value={r.achieved / r.t.amount} tone={r.achieved >= r.t.amount ? "brand" : "warning"} /><span className="tabular w-12 text-right text-xs">{formatPercent(r.achieved / r.t.amount, 0)}</span></div></td>
                <td className="px-2 py-2 text-right">
                  {can("targets.manage") && (
                    <>
                      <Button size="icon-xs" variant="ghost" aria-label="Edit target" onClick={() => { setEditing(r.t); setOpen(true); }}><Pencil /></Button>
                      <Button size="icon-xs" variant="ghost" aria-label="Delete target" onClick={() => setDeleting(r.t)}><Trash2 /></Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No targets defined for this scope and period.</td></tr>}
          </tbody>
        </table>
      </Panel>
      <TargetDialog open={open} onOpenChange={setOpen} target={editing} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete target?" confirmLabel="Delete" destructive onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  );
}
