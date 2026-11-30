"use client";

import { useMemo } from "react";
import type { DbState } from "@/types/domain";
import { useDbStore } from "@/stores/db-store";
import { useSession } from "@/stores/session-store";
import { can, type Permission } from "@/lib/permissions";

/** Whole loaded database (stable reference until a command changes it). */
export function useDbState(): DbState {
  return useDbStore((s) => s.db) as DbState;
}

export function useCurrentUser() {
  const userId = useSession((s) => s.userId);
  const users = useDbStore((s) => s.db?.users);
  return useMemo(() => users?.find((u) => u.id === userId) ?? null, [users, userId]);
}

export function useCan() {
  const user = useCurrentUser();
  return (permission: Permission) => (user ? can(user.role, permission) : false);
}

/** Id → entity maps for fast joins in tables. */
export function useLookups() {
  const db = useDbState();
  return useMemo(
    () => ({
      customers: new Map(db.customers.map((x) => [x.id, x])),
      products: new Map(db.products.map((x) => [x.id, x])),
      employees: new Map(db.employees.map((x) => [x.id, x])),
      vehicles: new Map(db.vehicles.map((x) => [x.id, x])),
      warehouses: new Map(db.warehouses.map((x) => [x.id, x])),
      territories: new Map(db.territories.map((x) => [x.id, x])),
      invoices: new Map(db.invoices.map((x) => [x.id, x])),
      orders: new Map(db.orders.map((x) => [x.id, x])),
      batches: new Map(db.batches.map((x) => [x.id, x])),
    }),
    [db],
  );
}

export type Lookups = ReturnType<typeof useLookups>;

export function useSettings() {
  return useDbStore((s) => s.db!.settings);
}
