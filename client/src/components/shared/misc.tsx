import Link from "next/link";
import { FlaskConical } from "lucide-react";
import type { CurrencyCode, ProductCategory } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { PRODUCT_CATEGORY_COLORS } from "@/lib/labels";
import { cn } from "@/lib/utils";

export function Money({ value, currency = "AED", className, compact, muted }: { value: number; currency?: CurrencyCode; className?: string; compact?: boolean; muted?: boolean }) {
  return <span className={cn("tabular whitespace-nowrap", muted && "text-muted-foreground", value < 0 && "text-red-600", className)}>{formatMoney(value, { currency, compact })}</span>;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

const AVATAR_COLORS = ["bg-emerald-600", "bg-sky-600", "bg-violet-600", "bg-amber-600", "bg-rose-600", "bg-teal-600", "bg-indigo-600", "bg-slate-700"];

export function PersonAvatar({ name, photoUrl, size = 28, className }: { name: string; photoUrl?: string; size?: number; className?: string }) {
  const color = AVATAR_COLORS[name.split("").reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt={name} width={size} height={size} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />;
  }
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white", color, className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
    >
      {initials(name)}
    </span>
  );
}

/** Generated product tile (no external images needed). Uploaded images take precedence. */
export function ProductThumb({ name, category, imageUrl, size = 36 }: { name: string; category: ProductCategory; imageUrl?: string; size?: number }) {
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imageUrl} alt={name} className="shrink-0 rounded-lg border object-cover" style={{ width: size, height: size }} />;
  }
  const color = PRODUCT_CATEGORY_COLORS[category];
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-white"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, ${color}cc)`, fontSize: size * 0.32 }}
    >
      {initials(name.replace(/\d+.*$/, ""))}
    </span>
  );
}

export function SimulatedBadge({ label = "Simulated", className }: { label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200 ring-inset dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30", className)}>
      <FlaskConical className="size-3" /> {label}
    </span>
  );
}

export function DetailList({ items, columns = 2, className }: { items: { label: string; value: React.ReactNode }[]; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-3", className)}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-foreground">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EntityLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} onClick={(e) => e.stopPropagation()} className={cn("font-medium text-foreground hover:text-emerald-600 hover:underline dark:hover:text-emerald-400", className)}>
      {children}
    </Link>
  );
}

export function Panel({ title, description, actions, children, className, bodyClassName }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card shadow-xs", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-foreground">{title}</h2>}
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function ProgressBar({ value, tone = "brand", className }: { value: number; tone?: "brand" | "warning" | "danger" | "info"; className?: string }) {
  const color = { brand: "bg-emerald-500", warning: "bg-amber-500", danger: "bg-red-500", info: "bg-blue-500" }[tone];
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
    </div>
  );
}
