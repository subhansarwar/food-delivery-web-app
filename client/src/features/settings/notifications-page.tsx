"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertOctagon, AlertTriangle, Bell, CheckCheck, Info, MailOpen } from "lucide-react";
import type { NotificationCategory } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatCard } from "@/components/shared/stat-card";
import { useDbState } from "@/hooks/use-app";
import { useDbStore } from "@/stores/db-store";
import { NOTIFICATION_CATEGORY_LABELS } from "@/lib/labels";
import { fmtRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

const ICON = { info: Info, warning: AlertTriangle, critical: AlertOctagon };
const COLOR = { info: "text-blue-600 bg-blue-50 dark:bg-blue-500/10", warning: "text-amber-600 bg-amber-50 dark:bg-amber-500/10", critical: "text-red-600 bg-red-50 dark:bg-red-500/10" };

export function NotificationsPage() {
  const db = useDbState();
  const mark = useDbStore((s) => s.markNotifications);
  const [category, setCategory] = useState<NotificationCategory | "all">("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const counts = useMemo(() => {
    const c: Record<string, { total: number; unread: number }> = {};
    for (const n of db.notifications) {
      c[n.category] = c[n.category] ?? { total: 0, unread: 0 };
      c[n.category].total++;
      if (!n.readAt) c[n.category].unread++;
    }
    return c;
  }, [db.notifications]);
  const list = db.notifications.filter((n) => (category === "all" || n.category === category) && (!unreadOnly || !n.readAt));
  const unread = db.notifications.filter((n) => !n.readAt);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Operational alerts are derived continuously from stock, receivables, deliveries, fleet and settlements. Configure categories in Settings."
        actions={<Button variant="outline" disabled={!unread.length} onClick={() => mark("all", true)}><CheckCheck /> Mark all read</Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Unread" value={unread.length} icon={Bell} tone="info" />
        <StatCard label="Critical" value={db.notifications.filter((n) => n.severity === "critical").length} icon={AlertOctagon} tone="danger" />
        <StatCard label="Warnings" value={db.notifications.filter((n) => n.severity === "warning").length} icon={AlertTriangle} tone="warning" />
        <StatCard label="Informational" value={db.notifications.filter((n) => n.severity === "info").length} icon={Info} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav className="space-y-0.5" aria-label="Notification categories">
          <button type="button" onClick={() => setCategory("all")} className={cn("flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm", category === "all" ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60")}>
            All <span className="text-xs">{unread.length}</span>
          </button>
          {(Object.keys(NOTIFICATION_CATEGORY_LABELS) as NotificationCategory[]).map((c) => (
            <button key={c} type="button" onClick={() => setCategory(c)} className={cn("flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm", category === c ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60")}>
              {NOTIFICATION_CATEGORY_LABELS[c]}
              {counts[c]?.unread ? <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">{counts[c].unread}</span> : <span className="text-xs">{counts[c]?.total ?? 0}</span>}
            </button>
          ))}
        </nav>
        <div className="rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <p className="text-sm font-medium">{category === "all" ? "All notifications" : NOTIFICATION_CATEGORY_LABELS[category]} · {list.length}</p>
            <Button size="xs" variant={unreadOnly ? "secondary" : "ghost"} onClick={() => setUnreadOnly(!unreadOnly)}>Unread only</Button>
          </div>
          {list.length ? (
            <ul className="divide-y">
              {list.map((n) => {
                const Icon = ICON[n.severity];
                return (
                  <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3", !n.readAt && "bg-emerald-50/30 dark:bg-emerald-500/5")}>
                    <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", COLOR[n.severity])}><Icon className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={n.href ?? "#"} onClick={() => mark([n.id], true)} className="text-sm font-medium hover:underline">{n.title}</Link>
                        {!n.readAt && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="Unread" />}
                      </div>
                      <p className="text-xs text-muted-foreground">{n.message}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{NOTIFICATION_CATEGORY_LABELS[n.category]} · {fmtRelative(n.createdAt)}</p>
                    </div>
                    <Button size="icon-xs" variant="ghost" aria-label={n.readAt ? "Mark unread" : "Mark read"} title={n.readAt ? "Mark unread" : "Mark read"} onClick={() => mark([n.id], !n.readAt)}>
                      {n.readAt ? <Bell /> : <MailOpen />}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={Bell} title="No notifications" description="Nothing needs your attention in this category." />
          )}
        </div>
      </div>
    </div>
  );
}
