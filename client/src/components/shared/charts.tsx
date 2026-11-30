"use client";

import { formatMoney, formatNumber } from "@/lib/money";

/**
 * Categorical series palette — 6 validated slots (CVD + normal-vision checks
 * pass in light and dark; dark mode uses its own steps via CSS tokens).
 * Assign in fixed order; fold anything beyond slot 6 into "Other".
 */
export const CHART_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)"];
export const OTHER_COLOR = "var(--series-other)";

/** Keeps the top N-1 rows and sums the rest into "Other" so no 7th hue is ever generated. */
export function foldOther<T extends { label: string }>(rows: T[], valueKeys: (keyof T)[], max = 6): T[] {
  if (rows.length <= max) return rows;
  const head = rows.slice(0, max - 1);
  const rest = rows.slice(max - 1);
  const other = { ...rest[0], label: "Other" } as T;
  for (const k of valueKeys) (other as Record<keyof T, unknown>)[k] = rest.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  return [...head, other];
}

export const axisProps = {
  stroke: "currentColor",
  tick: { fontSize: 11, fill: "var(--muted-foreground)" },
  tickLine: false,
  axisLine: false,
} as const;

export const gridProps = { strokeDasharray: "3 3", stroke: "var(--border)", vertical: false } as const;

/** Compact axis ticks for minor-unit money values: 950, 8.5K, 120K, 1.2M. */
export const moneyTick = (v: number) => {
  const a = Math.abs(v) / 100;
  const sign = v < 0 ? "-" : "";
  if (a >= 1_000_000) return `${sign}${(a / 1_000_000).toFixed(1)}M`;
  if (a >= 10_000) return `${sign}${Math.round(a / 1_000)}K`;
  if (a >= 1_000) return `${sign}${(a / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(a)}`;
};

export function ChartTooltip({
  active,
  payload,
  label,
  money = true,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; dataKey?: string | number }[];
  label?: string | number;
  money?: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      {label !== undefined && <div className="mb-1 font-medium text-foreground">{label}</div>}
      {payload.map((p) => (
        <div key={String(p.dataKey ?? p.name)} className="flex items-center gap-2 text-muted-foreground">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span>{p.name}</span>
          <span className="tabular ml-auto pl-4 font-medium text-foreground">{money ? formatMoney(Number(p.value ?? 0)) : formatNumber(Number(p.value ?? 0))}</span>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
