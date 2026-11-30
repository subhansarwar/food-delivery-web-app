import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  delta,
  href,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: React.ReactNode;
  /** Ratio change vs previous period, e.g. 0.12 = +12%. */
  delta?: number | null;
  href?: string;
  tone?: "default" | "success" | "warning" | "danger" | "info";
  className?: string;
}) {
  const toneIcon = {
    default: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
    success: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300",
    warning: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300",
    danger: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300",
    info: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300",
  }[tone];
  const body = (
    <div
      className={cn(
        "group relative h-full rounded-xl border bg-card p-4 shadow-xs transition-colors",
        href && "hover:border-emerald-300 hover:shadow-sm dark:hover:border-emerald-500/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {Icon && (
          <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", toneIcon)}>
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      <div className="tabular mt-2 text-xl font-semibold tracking-tight text-foreground">{value}</div>
      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        {delta !== undefined && delta !== null && Number.isFinite(delta) && (
          <span className={cn("inline-flex items-center gap-0.5 font-medium", delta >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
            {delta >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(delta * 100).toFixed(1)}%
          </span>
        )}
        {hint && <span className="truncate">{hint}</span>}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-emerald-500" aria-label={`${label} — view details`}>
      {body}
    </Link>
  ) : (
    body
  );
}
