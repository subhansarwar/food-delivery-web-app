"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Bell, CheckCheck, Languages, LogOut, Menu, Moon, PanelLeft, Pause, Play, Sun, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useSession } from "@/stores/session-store";
import { useDbStore } from "@/stores/db-store";
import { useFleetSim } from "@/stores/fleet-sim-store";
import { useCurrentUser, useDbState } from "@/hooks/use-app";
import { ROLE_LABELS } from "@/lib/labels";
import { fmtRelative } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { updateSettings } from "@/lib/domain/masterdata";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/shared/misc";
import { Brand, SidebarNav } from "./sidebar";
import { GlobalSearch } from "./global-search";

function NotificationBell() {
  const db = useDbState();
  const mark = useDbStore((s) => s.markNotifications);
  const unread = db.notifications.filter((n) => !n.readAt);
  const lang = db.settings.language;
  const [open, setOpen] = useState(false);
  const sevColor = { info: "bg-blue-500", warning: "bg-amber-500", critical: "bg-red-500" };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${unread.length} unread`} />}>
        <Bell />
        {unread.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
            {unread.length > 99 ? "99+" : unread.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 gap-0 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">{t(lang, "Notifications")}</p>
          <Button variant="ghost" size="xs" onClick={() => mark("all", true)} disabled={!unread.length}>
            <CheckCheck /> {t(lang, "Mark all read")}
          </Button>
        </div>
        <ul className="max-h-96 overflow-y-auto">
          {unread.slice(0, 8).map((n) => (
            <li key={n.id} className="border-b last:border-0">
              <Link
                href={n.href ?? "/notifications"}
                onClick={() => {
                  mark([n.id], true);
                  setOpen(false);
                }}
                className="flex gap-2.5 px-3 py-2.5 hover:bg-muted/60"
              >
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", sevColor[n.severity])} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{n.title}</span>
                  <span className="line-clamp-2 block text-xs text-muted-foreground">{n.message}</span>
                  <span className="text-[11px] text-muted-foreground">{fmtRelative(n.createdAt)}</span>
                </span>
              </Link>
            </li>
          ))}
          {!unread.length && <li className="px-3 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</li>}
        </ul>
        <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t px-3 py-2 text-center text-xs font-medium text-emerald-600 hover:bg-muted/60 dark:text-emerald-400">
          View all notifications
        </Link>
      </PopoverContent>
    </Popover>
  );
}

function SimIndicator() {
  const running = useFleetSim((s) => s.running);
  const setRunning = useFleetSim((s) => s.setRunning);
  return (
    <div className="hidden items-center gap-1 rounded-full border bg-card py-0.5 pr-0.5 pl-2.5 text-xs lg:flex">
      <span className={cn("size-1.5 rounded-full", running ? "animate-pulse bg-emerald-500" : "bg-slate-400")} />
      <Link href="/fleet/live" className="font-medium text-muted-foreground hover:text-foreground">
        Simulated GPS {running ? "live" : "paused"}
      </Link>
      <Button variant="ghost" size="icon-xs" className="rounded-full" onClick={() => setRunning(!running)} aria-label={running ? "Pause simulation" : "Start simulation"}>
        {running ? <Pause /> : <Play />}
      </Button>
    </div>
  );
}

function UserMenu() {
  const user = useCurrentUser();
  const db = useDbState();
  const signIn = useSession((s) => s.signIn);
  const signOut = useSession((s) => s.signOut);
  const run = useDbStore((s) => s.run);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  if (!user) return null;
  const lang = db.settings.language;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label="Account menu" />}>
        <PersonAvatar name={user.name} size={28} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-36 truncate text-xs font-semibold">{user.name}</span>
          <span className="block max-w-36 truncate text-[11px] text-muted-foreground">{ROLE_LABELS[user.role]}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <div className="text-sm font-medium text-foreground">{user.name}</div>
            <div className="text-xs">{user.email}</div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <UserCog /> {t(lang, "Switch role (demo)")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-64">
            <DropdownMenuRadioGroup
              value={user.id}
              onValueChange={(id) => {
                signIn(String(id));
                router.refresh();
              }}
            >
              {db.users.map((u) => (
                <DropdownMenuRadioItem key={u.id} value={u.id}>
                  <span className="min-w-0">
                    <span className="block truncate">{ROLE_LABELS[u.role]}</span>
                    <span className="block truncate text-xs text-muted-foreground">{u.name}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          {resolvedTheme === "dark" ? <Sun /> : <Moon />} {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run((d, c) => updateSettings(d, c, { language: lang === "ar" ? "en" : "ar" }))}>
          <Languages /> {lang === "ar" ? "English (LTR)" : "العربية (RTL)"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            signOut();
            router.push("/login");
          }}
        >
          <LogOut /> {t(lang, "Sign out")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Topbar() {
  const toggle = useSession((s) => s.toggleSidebar);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header data-slot="topbar" className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:px-5">
      <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
        <Menu />
      </Button>
      <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={toggle} aria-label="Collapse sidebar">
        <PanelLeft />
      </Button>
      <GlobalSearch />
      <div className="ml-auto flex items-center gap-1.5">
        <SimIndicator />
        <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          <Sun className="hidden dark:block" />
          <Moon className="dark:hidden" />
        </Button>
        <NotificationBell />
        <UserMenu />
      </div>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground" showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col">
            <Brand collapsed={false} />
            <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
