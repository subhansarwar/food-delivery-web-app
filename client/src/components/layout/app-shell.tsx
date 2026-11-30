"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Truck } from "lucide-react";
import { useDbStore } from "@/stores/db-store";
import { useSession } from "@/stores/session-store";
import { useFleetSim } from "@/stores/fleet-sim-store";
import { useCurrentUser } from "@/hooks/use-app";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { findNavItem, NAV_ALT_PERMISSIONS } from "./nav";
import { EmptyState } from "@/components/shared/empty-state";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";

/** Loads (or seeds) the browser database before rendering children. */
export function DataGate({ children }: { children: React.ReactNode }) {
  const status = useDbStore((s) => s.status);
  const error = useDbStore((s) => s.error);
  const init = useDbStore((s) => s.init);
  useEffect(() => {
    void init();
  }, [init]);
  if (status === "ready") return <>{children}</>;
  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <p className="font-semibold">Could not load demo data</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          <Button className="mt-4" onClick={() => location.reload()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6">
      <span className="flex size-12 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-lg shadow-emerald-500/30">
        <Truck className="size-6" />
      </span>
      <div className="text-center">
        <p className="text-sm font-semibold">Food Distributions Pro</p>
        <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Preparing demo workspace — replaying 30 days of operations…
        </p>
      </div>
    </div>
  );
}

/** Keeps the GPS simulation ticking across pages and in sync with route data. */
function FleetSimRunner() {
  const db = useDbStore((s) => s.db);
  const sync = useFleetSim((s) => s.sync);
  const tick = useFleetSim((s) => s.tick);
  const last = useRef(0);
  useEffect(() => {
    if (db) sync(db);
  }, [db, sync]);
  useEffect(() => {
    last.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      tick(Math.min(3000, now - last.current));
      last.current = now;
    }, 1000);
    return () => clearInterval(id);
  }, [tick]);
  return null;
}

function SettingsEffects() {
  const language = useDbStore((s) => s.db?.settings.language);
  const actorSet = useDbStore((s) => s.setActor);
  const user = useCurrentUser();
  useEffect(() => {
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = language ?? "en";
  }, [language]);
  useEffect(() => {
    if (user) actorSet(user.name);
  }, [user, actorSet]);
  return null;
}

function RouteGuard({ children }: { children: React.ReactNode }) {
  const user = useCurrentUser();
  const pathname = usePathname();
  const item = findNavItem(pathname);
  if (!user || !item) return <>{children}</>;
  const alts = NAV_ALT_PERMISSIONS[item.href];
  const allowed = alts ? alts.some((p) => can(user.role, p)) : !item.permission || can(user.role, item.permission);
  if (allowed) return <>{children}</>;
  return (
    <EmptyState
      icon={ShieldAlert}
      title="Not available for your role"
      description="Your demo role cannot open this page. Switch role from the account menu (demo permissions are UI-only, not a security control)."
      action={
        <Button render={<Link href="/fleet/live" />} variant="outline">
          Go to live fleet
        </Button>
      }
      className="mt-16"
    />
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const userId = useSession((s) => s.userId);
  const users = useDbStore((s) => s.db?.users);
  const router = useRouter();
  const valid = !!users?.some((u) => u.id === userId);
  useEffect(() => {
    if (users && !valid) router.replace("/login");
  }, [users, valid, router]);

  return (
    <DataGate>
      <SettingsEffects />
      <FleetSimRunner />
      {valid ? (
        <div className="flex min-h-screen">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar />
            <main className="flex-1 px-3 py-5 md:px-6 md:py-6">
              <Suspense fallback={<PageSkeleton />}>
                <RouteGuard>{children}</RouteGuard>
              </Suspense>
            </main>
          </div>
        </div>
      ) : (
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      )}
    </DataGate>
  );
}
