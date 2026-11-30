"use client";

import { useMemo } from "react";
import type { DbState, Route, RouteStop, Vehicle, VehicleStatus } from "@/types/domain";
import { useFleetSim, type VehicleSim } from "@/stores/fleet-sim-store";
import { toISODate } from "@/lib/dates";
import { stopsOf } from "@/lib/domain/routes";
import { useDbState } from "@/hooks/use-app";

export interface FleetRow {
  vehicle: Vehicle;
  sim?: VehicleSim;
  status: VehicleStatus;
  position: { lat: number; lng: number };
  updatedAt: number;
  driverName: string;
  repName: string;
  route?: Route;
  stops: RouteStop[];
  stopsDone: number;
  deliveriesToday: number;
  deliveriesDone: number;
  visitsToday: number;
  visitsDone: number;
}

export function buildFleetRows(db: DbState, sims: Record<string, VehicleSim>): FleetRow[] {
  const today = toISODate(new Date());
  const emp = new Map(db.employees.map((e) => [e.id, e.name]));
  return db.vehicles.map((v) => {
    const sim = sims[v.id];
    const route = db.routes.find((r) => r.vehicleId === v.id && r.date === today && r.status !== "cancelled");
    const stops = route ? stopsOf(db, route.id) : [];
    const deliveries = db.deliveries.filter((d) => d.vehicleId === v.id && d.scheduledFor.slice(0, 10) === today);
    const visits = db.visits.filter((x) => x.vehicleId === v.id && x.scheduledAt.slice(0, 10) === today);
    const status: VehicleStatus = !v.active ? "offline" : sim?.status ?? v.status;
    return {
      vehicle: v,
      sim,
      status: status === "active" && deliveries.some((d) => d.status === "out_for_delivery") ? "on_delivery" : status,
      position: sim?.position ?? v.lastLocation ?? { lat: 25.2, lng: 55.3 },
      updatedAt: sim?.updatedAt ?? (v.lastLocation ? new Date(v.lastLocation.recordedAt).getTime() : Date.now()),
      driverName: emp.get(v.driverId ?? "") ?? "Unassigned",
      repName: emp.get(v.salesRepId ?? "") ?? "Unassigned",
      route,
      stops,
      stopsDone: stops.filter((s) => s.status === "completed" || s.status === "skipped").length,
      deliveriesToday: deliveries.length,
      deliveriesDone: deliveries.filter((d) => d.status === "delivered" || d.status === "partially_delivered").length,
      visitsToday: visits.length,
      visitsDone: visits.filter((x) => x.status === "completed").length,
    };
  });
}

export function useFleetRows() {
  const db = useDbState();
  const sims = useFleetSim((s) => s.vehicles);
  return useMemo(() => buildFleetRows(db, sims), [db, sims]);
}
