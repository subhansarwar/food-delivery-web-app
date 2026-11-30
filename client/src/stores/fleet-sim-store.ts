"use client";

import { create } from "zustand";
import type { DbState, GeoPoint, LocationEvent, VehicleStatus } from "@/types/domain";
import { pathLengthKm, pointAlong, syntheticPath } from "@/lib/geo";
import { toISODate } from "@/lib/dates";
import { stopsOf, setStopStatus } from "@/lib/domain/routes";
import { useDbStore } from "./db-store";

/**
 * SIMULATED GPS TRACKING ENGINE.
 *
 * Vehicles with a route today drive a synthetic path (warehouse → stops →
 * warehouse), dwell at each customer and mark the stop arrived/completed in
 * the database (which checks the customer visit in/out). Paths are generated,
 * not road-snapped. `ingestLocation` is the entry point for real positions
 * pushed by the Flutter mobile app (location_events) — a vehicle that receives
 * a real event leaves simulation.
 */

export interface TrailPoint extends GeoPoint {
  t: number;
}

export interface VehicleSim {
  vehicleId: string;
  routeId?: string;
  signature: string;
  path: GeoPoint[];
  stops: { stopId: string; customerId: string; km: number; location: GeoPoint }[];
  totalKm: number;
  distanceKm: number;
  dwellSec: number;
  dwellStopId?: string;
  speedKmh: number;
  heading: number;
  position: GeoPoint;
  status: VehicleStatus;
  trail: TrailPoint[];
  updatedAt: number;
  source: "simulator" | "mobile_app";
}

interface FleetSimState {
  running: boolean;
  /** Simulated seconds per real second. */
  speed: number;
  vehicles: Record<string, VehicleSim>;
  doneStops: Set<string>;
  setRunning: (running: boolean) => void;
  setSpeed: (speed: number) => void;
  sync: (db: DbState) => void;
  tick: (realMs: number) => void;
  restart: () => void;
  ingestLocation: (event: LocationEvent) => void;
}

export const SIM_SPEEDS = [
  { value: 10, label: "10×" },
  { value: 30, label: "30×" },
  { value: 60, label: "60×" },
  { value: 120, label: "120×" },
];

const MAX_TRAIL = 500;

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function todaysRoute(db: DbState, vehicleId: string) {
  const today = toISODate(new Date());
  return db.routes.find((r) => r.vehicleId === vehicleId && r.date === today && r.status !== "cancelled");
}

function buildSim(db: DbState, vehicleId: string, previous?: VehicleSim): VehicleSim {
  const v = db.vehicles.find((x) => x.id === vehicleId)!;
  const route = v.active ? todaysRoute(db, vehicleId) : undefined;
  const wh = db.warehouses.find((w) => w.id === v.homeWarehouseId)!;
  const base = v.lastLocation ?? { ...wh.location, recordedAt: new Date().toISOString() };
  if (!route) {
    const status: VehicleStatus = !v.active || v.status === "offline" ? "offline" : "idle";
    return {
      vehicleId,
      signature: `none:${v.active}:${status}`,
      path: [],
      stops: [],
      totalKm: 0,
      distanceKm: 0,
      dwellSec: 0,
      speedKmh: 0,
      heading: 0,
      position: { lat: base.lat, lng: base.lng },
      status,
      trail: previous?.trail ?? [{ lat: base.lat, lng: base.lng, t: new Date(base.recordedAt).getTime() }],
      updatedAt: new Date(base.recordedAt).getTime(),
      source: "simulator",
    };
  }
  const stops = stopsOf(db, route.id);
  const signature = `${route.id}:${stops.map((s) => s.id).join(",")}`;
  const path: GeoPoint[] = [wh.location];
  const stopKm: VehicleSim["stops"] = [];
  let prev = wh.location;
  stops.forEach((s, i) => {
    const c = db.customers.find((x) => x.id === s.customerId)!;
    const leg = syntheticPath(prev, c.location, hash(s.id) + i);
    path.push(...leg.slice(1));
    stopKm.push({ stopId: s.id, customerId: c.id, km: pathLengthKm(path), location: c.location });
    prev = c.location;
  });
  path.push(...syntheticPath(prev, wh.location, hash(route.id)).slice(1));
  const totalKm = pathLengthKm(path);

  // Resume from recorded progress.
  const arrivedIdx = stops.findIndex((s) => s.status === "arrived");
  let lastDone = -1;
  stops.forEach((s, i) => {
    if (s.status === "completed" || s.status === "skipped") lastDone = i;
  });
  let distanceKm = 0;
  let dwellSec = 0;
  let dwellStopId: string | undefined;
  if (arrivedIdx >= 0) {
    distanceKm = stopKm[arrivedIdx].km;
    dwellSec = 6 * 60;
    dwellStopId = stops[arrivedIdx].id;
  } else if (lastDone === stops.length - 1 && stops.length) {
    distanceKm = stopKm[lastDone].km + (totalKm - stopKm[lastDone].km) * 0.6;
  } else if (lastDone >= 0) {
    distanceKm = stopKm[lastDone].km + 0.15;
  }
  if (previous && previous.signature === signature) distanceKm = Math.max(distanceKm, previous.distanceKm);

  // Trail: the path already driven, timestamped from route start to now.
  const startT = new Date(stops[0]?.plannedArrival ?? new Date()).getTime() - (stops[0]?.legDurationMin ?? 15) * 60000;
  const nowT = Date.now();
  const trail: TrailPoint[] = previous?.signature === signature ? previous.trail : [];
  if (!trail.length) {
    const samples = Math.max(2, Math.round(distanceKm / 0.4));
    for (let i = 0; i <= samples; i++) {
      const km = (distanceKm * i) / samples;
      const p = pointAlong(path, km).point;
      trail.push({ ...p, t: startT + ((nowT - startT) * i) / samples });
    }
  }
  const at = pointAlong(path, distanceKm);
  return {
    vehicleId,
    routeId: route.id,
    signature,
    path,
    stops: stopKm,
    totalKm,
    distanceKm,
    dwellSec,
    dwellStopId,
    speedKmh: dwellSec > 0 ? 0 : 32,
    heading: at.heading,
    position: at.point,
    status: dwellSec > 0 ? "at_customer" : distanceKm >= totalKm ? "idle" : lastDone === stops.length - 1 ? "returning" : "active",
    trail,
    updatedAt: nowT,
    source: previous?.source ?? "simulator",
  };
}

/** Applies stop events to the database (outside the store update). */
function applyStopEvents(events: { stopId: string; status: "arrived" | "completed" }[], positions: Record<string, VehicleSim>) {
  if (!events.length) return;
  const run = useDbStore.getState().run;
  for (const e of events) {
    try {
      run((db, ctx) => {
        const stop = db.routeStops.find((s) => s.id === e.stopId);
        if (!stop) return;
        if (e.status === "arrived" && stop.status !== "pending") return;
        if (e.status === "completed" && stop.status !== "arrived" && stop.status !== "pending") return;
        setStopStatus(db, { ...ctx, actor: "GPS simulator" }, e.stopId, e.status, e.status === "completed" ? "Auto check-out (simulated GPS)" : undefined);
        const route = db.routes.find((r) => r.id === stop.routeId);
        const vehicle = db.vehicles.find((v) => v.id === route?.vehicleId);
        const sim = vehicle ? positions[vehicle.id] : undefined;
        if (vehicle && sim) {
          vehicle.lastLocation = { ...sim.position, recordedAt: ctx.now.toISOString() };
          vehicle.status = sim.status;
        }
      });
    } catch {
      /* stop changed concurrently — ignore */
    }
  }
}

export const useFleetSim = create<FleetSimState>()((set, get) => ({
  running: true,
  speed: 30,
  vehicles: {},
  doneStops: new Set(),
  setRunning: (running) => set({ running }),
  setSpeed: (speed) => set({ speed }),
  restart: () => set({ vehicles: {} }),
  sync(db) {
    const prev = get().vehicles;
    const next: Record<string, VehicleSim> = {};
    for (const v of db.vehicles) {
      const p = prev[v.id];
      if (p?.source === "mobile_app") {
        next[v.id] = p;
        continue;
      }
      const route = v.active ? todaysRoute(db, v.id) : undefined;
      const sig = route ? `${route.id}:${stopsOf(db, route.id).map((s) => s.id).join(",")}` : `none:${v.active}:${!v.active || v.status === "offline" ? "offline" : "idle"}`;
      next[v.id] = p && p.signature === sig ? p : buildSim(db, v.id, p);
    }
    const doneStops = new Set(db.routeStops.filter((s) => s.status === "completed" || s.status === "skipped").map((s) => s.id));
    set({ vehicles: next, doneStops });
  },
  tick(realMs) {
    const { running, speed, vehicles, doneStops } = get();
    if (!running) return;
    const dt = (realMs / 1000) * speed; // simulated seconds
    const events: { stopId: string; status: "arrived" | "completed" }[] = [];
    const now = Date.now();
    const out: Record<string, VehicleSim> = {};
    for (const [id, sim] of Object.entries(vehicles)) {
      if (sim.source !== "simulator" || !sim.routeId || sim.distanceKm >= sim.totalKm) {
        out[id] = sim.routeId && sim.distanceKm >= sim.totalKm && sim.status !== "idle" ? { ...sim, status: "idle", speedKmh: 0, updatedAt: now } : sim;
        continue;
      }
      const s = { ...sim };
      if (s.dwellSec > 0) {
        s.dwellSec -= dt;
        s.status = "at_customer";
        s.speedKmh = 0;
        if (s.dwellSec <= 0 && s.dwellStopId) {
          events.push({ stopId: s.dwellStopId, status: "completed" });
          doneStops.add(s.dwellStopId);
          s.dwellStopId = undefined;
          s.dwellSec = 0;
        }
      } else {
        s.speedKmh = Math.max(18, Math.min(55, (s.speedKmh || 30) + (Math.random() - 0.5) * 8));
        let advance = (s.speedKmh * dt) / 3600;
        const next = s.stops.find((st) => st.km > s.distanceKm + 1e-6 && !doneStops.has(st.stopId));
        if (next && s.distanceKm + advance >= next.km) {
          advance = next.km - s.distanceKm;
          s.dwellSec = (5 + Math.random() * 7) * 60;
          s.dwellStopId = next.stopId;
          events.push({ stopId: next.stopId, status: "arrived" });
        }
        s.distanceKm = Math.min(s.totalKm, s.distanceKm + advance);
        const remaining = s.stops.some((st) => !doneStops.has(st.stopId) && st.stopId !== s.dwellStopId);
        s.status = s.dwellSec > 0 ? "at_customer" : s.distanceKm >= s.totalKm ? "idle" : remaining ? "on_delivery" : "returning";
      }
      const at = pointAlong(s.path, s.distanceKm);
      s.position = at.point;
      s.heading = at.heading;
      s.updatedAt = now;
      const last = s.trail[s.trail.length - 1];
      if (!last || Math.abs(last.lat - at.point.lat) + Math.abs(last.lng - at.point.lng) > 0.0006) {
        s.trail = [...s.trail, { ...at.point, t: now }].slice(-MAX_TRAIL);
      }
      out[id] = s;
    }
    set({ vehicles: out });
    applyStopEvents(events, out);
  },
  ingestLocation(event) {
    const sims = get().vehicles;
    const prev = sims[event.vehicleId];
    const point = { lat: event.lat, lng: event.lng };
    const t = new Date(event.recordedAt).getTime();
    const sim: VehicleSim = {
      ...(prev ?? {
        vehicleId: event.vehicleId,
        signature: "mobile",
        path: [],
        stops: [],
        totalKm: 0,
        distanceKm: 0,
        dwellSec: 0,
        trail: [],
      }),
      source: event.source,
      position: point,
      heading: event.heading,
      speedKmh: event.speedKmh,
      status: event.speedKmh > 3 ? "active" : "idle",
      trail: [...(prev?.trail ?? []), { ...point, t }].slice(-MAX_TRAIL),
      updatedAt: t,
    } as VehicleSim;
    set({ vehicles: { ...sims, [event.vehicleId]: sim } });
  },
}));
