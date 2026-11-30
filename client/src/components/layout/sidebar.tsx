"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Truck } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSession } from "@/stores/session-store";
import { useCurrentUser, useSettings } from "@/hooks/use-app";
import { can } from "@/lib/permissions";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { findNavItem, NAV, NAV_ALT_PERMISSIONS, type NavItem } from "./nav";

export function useVisibleNav() {
  const user = useCurrentUser();
  const allowed = (item: NavItem) => {
    if (!user) return false;
    const alts = NAV_ALT_PERMISSIONS[item.href];
    if (alts) return alts.some((p) => can(user.role, p));
    return !item.permission || can(user.role, item.permission);
  };
  return NAV.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length);
}

export function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = findNavItem(pathname)?.href;
  const groups = useVisibleNav();
  const language = useSettings().language;
  return (
    <nav aria-label="Main" className="scrollbar-none flex-1 overflow-y-auto px-2 py-3">
      {groups.map((group) => (
        <div key={group.label} className="mb-4">
          {!collapsed && <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-wider text-sidebar-muted uppercase">{t(language, group.label)}</p>}
          <ul className="grid gap-0.5">
            {group.items.map((item) => {
              const isActive = active === item.href;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors",
                    collapsed && "justify-center px-0",
                    isActive ? "bg-sidebar-accent text-white" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-white",
                  )}
                >
                  <item.icon className={cn("size-4 shrink-0", isActive ? "text-emerald-400" : "text-slate-400 group-hover:text-slate-200")} />
                  {!collapsed && <span className="truncate">{t(language, item.label)}</span>}
                  {isActive && !collapsed && <span className="ml-auto size-1.5 rounded-full bg-emerald-400" aria-hidden />}
                </Link>
              );
              return (
                <li key={item.href}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger render={<div />}>{link}</TooltipTrigger>
                      <TooltipContent side="right">{t(language, item.label)}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Brand({ collapsed }: { collapsed: boolean }) {
  const settings = useSettings();
  return (
    <Link href="/dashboard" className={cn("flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4", collapsed && "justify-center px-0")}>
      {settings.company.logoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={settings.company.logoDataUrl} alt="" className="size-8 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500 text-white shadow-sm shadow-emerald-500/30">
          <Truck className="size-4.5" />
        </span>
      )}
      {!collapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-sm font-semibold text-white">Food Distributions</span>
          <span className="block text-[11px] font-medium text-emerald-400">Pro · Demo</span>
        </span>
      )}
    </Link>
  );
}

export function Sidebar() {
  const collapsed = useSession((s) => s.sidebarCollapsed);
  return (
    <aside
      data-slot="sidebar"
      className={cn("sticky top-0 hidden h-screen shrink-0 flex-col bg-sidebar transition-[width] duration-200 md:flex", collapsed ? "w-16" : "w-64")}
    >
      <Brand collapsed={collapsed} />
      <SidebarNav collapsed={collapsed} />
      {!collapsed && (
        <div className="border-t border-sidebar-border p-3">
          <div className="rounded-lg bg-sidebar-accent/70 p-3 text-[11px] leading-relaxed text-slate-400">
            <span className="font-semibold text-slate-200">Demo environment.</span> Data lives in this browser; GPS tracking is simulated.
          </div>
        </div>
      )}
    </aside>
  );
}
