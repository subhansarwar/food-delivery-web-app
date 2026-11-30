import { addMinutes } from "date-fns";
import type { CustomerVisit, DbState, Route, RouteStop } from "@/types/domain";
import { mockLeg, nearestNeighbourOrder } from "@/lib/geo";
import { audit, type Ctx, findOrThrow, invariant, nextNumber } from "./context";

export const DEFAULT_STOP_MINUTES = 20;

export function stopsOf(db: DbState, routeId: string) {
  return db.routeStops.filter((s) => s.routeId === routeId).sort((a, b) => a.sequence - b.sequence);
}

/** Recomputes sequence, mock leg distances/durations and planned arrival times. */
export function recalcRoute(db: DbState, route: Route, startTime?: Date) {
  const stops = stopsOf(db, route.id);
  const wh = findOrThrow(db.warehouses, route.startWarehouseId, "Warehouse");
  const first = stops[0];
  let clock = startTime ?? (first ? new Date(new Date(first.plannedArrival).getTime() - first.legDurationMin * 60000) : new Date(`${route.date}T08:00:00`));
  let prev = wh.location;
  let km = 0;
  let minutes = 0;
  stops.forEach((s, i) => {
    const c = findOrThrow(db.customers, s.customerId, "Customer");
    const leg = mockLeg(prev, c.location);
    s.sequence = i + 1;
    s.legDistanceKm = leg.km;
    s.legDurationMin = leg.minutes;
    clock = addMinutes(clock, leg.minutes);
    s.plannedArrival = clock.toISOString();
    clock = addMinutes(clock, s.plannedDurationMin);
    km += leg.km;
    minutes += leg.minutes + s.plannedDurationMin;
    prev = c.location;
  });
  if (stops.length) {
    const back = mockLeg(prev, wh.location);
    km += back.km;
    minutes += back.minutes;
  }
  route.estimatedDistanceKm = Math.round(km * 10) / 10;
  route.estimatedDurationMin = minutes;
  route.updatedAt = new Date().toISOString();
}

export interface CreateRouteInput {
  name: string;
  date: string;
  vehicleId: string;
  salesRepId?: string;
  customerIds: string[];
  startTime?: string; // HH:mm
}

export function createRoute(db: DbState, ctx: Ctx, input: CreateRouteInput): Route {
  const v = findOrThrow(db.vehicles, input.vehicleId, "Vehicle");
  invariant(v.active, `${v.name} is deactivated`);
  invariant(input.name.trim().length > 1, "Route name is required");
  invariant(input.customerIds.length > 0, "Add at least one customer stop");
  invariant(new Set(input.customerIds).size === input.customerIds.length, "A customer can only appear once per route");
  const clash = db.routes.find((r) => r.vehicleId === v.id && r.date === input.date && r.status !== "cancelled" && r.status !== "completed");
  invariant(!clash, `${v.name} already has route ${clash?.code} on ${input.date}`, "duplicate");
  const now = ctx.now.toISOString();
  const route: Route = {
    id: ctx.newId(),
    code: nextNumber(db, "route", 5),
    name: input.name.trim(),
    date: input.date,
    vehicleId: v.id,
    salesRepId: input.salesRepId ?? v.salesRepId,
    territoryId: v.territoryId,
    startWarehouseId: v.homeWarehouseId,
    status: "planned",
    estimatedDistanceKm: 0,
    estimatedDurationMin: 0,
    createdAt: now,
    updatedAt: now,
  };
  db.routes.push(route);
  input.customerIds.forEach((customerId, i) => {
    findOrThrow(db.customers, customerId, "Customer");
    db.routeStops.push({
      id: ctx.newId(),
      routeId: route.id,
      customerId,
      sequence: i + 1,
      plannedArrival: now,
      plannedDurationMin: DEFAULT_STOP_MINUTES,
      status: "pending",
      legDistanceKm: 0,
      legDurationMin: 0,
    });
  });
  recalcRoute(db, route, new Date(`${input.date}T${input.startTime ?? "08:00"}:00`));
  ensureVisitsForRoute(db, ctx, route);
  audit(db, ctx, { txnId: ctx.newId(), action: "route.created", entityType: "route", entityId: route.id, summary: `${route.code} ${route.name} (${input.customerIds.length} stops)` });
  return route;
}

/** Creates a scheduled visit for each stop that doesn't have one yet. */
export function ensureVisitsForRoute(db: DbState, ctx: Ctx, route: Route) {
  if (!route.salesRepId) return;
  for (const s of stopsOf(db, route.id)) {
    const visit = db.visits.find((v) => v.routeStopId === s.id);
    if (visit) {
      visit.scheduledAt = s.plannedArrival;
      continue;
    }
    const c = db.customers.find((x) => x.id === s.customerId);
    db.visits.push({
      id: ctx.newId(),
      customerId: s.customerId,
      salesRepId: route.salesRepId,
      vehicleId: route.vehicleId,
      routeStopId: s.id,
      scheduledAt: s.plannedArrival,
      status: "scheduled",
      location: c?.location,
      followUpRequired: false,
      createdAt: ctx.now.toISOString(),
      updatedAt: ctx.now.toISOString(),
    });
  }
}

function editable(route: Route) {
  invariant(route.status === "planned" || route.status === "in_progress", `A ${route.status} route cannot be edited`, "invalid_state");
}

export function reorderStops(db: DbState, ctx: Ctx, routeId: string, orderedStopIds: string[]) {
  const route = findOrThrow(db.routes, routeId, "Route");
  editable(route);
  const stops = stopsOf(db, routeId);
  invariant(orderedStopIds.length === stops.length && stops.every((s) => orderedStopIds.includes(s.id)), "Stop list mismatch");
  // Completed/arrived stops keep their place at the front.
  const locked = stops.filter((s) => s.status !== "pending");
  const lockedIds = new Set(locked.map((s) => s.id));
  const pendingOrder = orderedStopIds.filter((id) => !lockedIds.has(id));
  [...locked.map((s) => s.id), ...pendingOrder].forEach((id, i) => {
    const s = stops.find((x) => x.id === id)!;
    s.sequence = i + 1;
  });
  recalcRoute(db, route);
  ensureVisitsForRoute(db, ctx, route);
}

export function addStop(db: DbState, ctx: Ctx, routeId: string, customerId: string) {
  const route = findOrThrow(db.routes, routeId, "Route");
  editable(route);
  invariant(!db.routeStops.some((s) => s.routeId === routeId && s.customerId === customerId), "Customer is already on this route", "duplicate");
  findOrThrow(db.customers, customerId, "Customer");
  const seq = stopsOf(db, routeId).length + 1;
  db.routeStops.push({ id: ctx.newId(), routeId, customerId, sequence: seq, plannedArrival: ctx.now.toISOString(), plannedDurationMin: DEFAULT_STOP_MINUTES, status: "pending", legDistanceKm: 0, legDurationMin: 0 });
  recalcRoute(db, route);
  ensureVisitsForRoute(db, ctx, route);
}

export function removeStop(db: DbState, _ctx: Ctx, stopId: string) {
  const stop = findOrThrow(db.routeStops, stopId, "Stop");
  const route = findOrThrow(db.routes, stop.routeId, "Route");
  editable(route);
  invariant(stop.status === "pending", "Only pending stops can be removed");
  db.routeStops.splice(db.routeStops.indexOf(stop), 1);
  const vi = db.visits.findIndex((v) => v.routeStopId === stopId && v.status === "scheduled");
  if (vi >= 0) db.visits.splice(vi, 1);
  recalcRoute(db, route);
}

/** Demo heuristic: nearest-neighbour re-sequencing of pending stops. Not an optimal route. */
export function suggestOrder(db: DbState, ctx: Ctx, routeId: string) {
  const route = findOrThrow(db.routes, routeId, "Route");
  editable(route);
  const stops = stopsOf(db, routeId);
  const done = stops.filter((s) => s.status !== "pending");
  const pending = stops.filter((s) => s.status === "pending");
  const last = done.length ? db.customers.find((c) => c.id === done[done.length - 1].customerId)!.location : db.warehouses.find((w) => w.id === route.startWarehouseId)!.location;
  const ordered = nearestNeighbourOrder(
    last,
    pending.map((s) => ({ s, location: db.customers.find((c) => c.id === s.customerId)!.location })),
  ).map((x) => x.s.id);
  reorderStops(db, ctx, routeId, [...done.map((s) => s.id), ...ordered]);
}

export function setRouteStatus(db: DbState, ctx: Ctx, routeId: string, status: Route["status"]) {
  const route = findOrThrow(db.routes, routeId, "Route");
  const allowed: Record<Route["status"], Route["status"][]> = {
    planned: ["in_progress", "cancelled"],
    in_progress: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  };
  invariant(allowed[route.status].includes(status), `Cannot change a ${route.status} route to ${status}`, "invalid_transition");
  route.status = status;
  route.updatedAt = ctx.now.toISOString();
  if (status === "completed" || status === "cancelled") {
    for (const s of stopsOf(db, routeId)) {
      if (s.status === "pending" || s.status === "arrived") {
        s.status = "skipped";
        const v = db.visits.find((x) => x.routeStopId === s.id);
        if (v && v.status !== "completed") v.status = "missed";
      }
    }
  }
  audit(db, ctx, { txnId: ctx.newId(), action: `route.${status}`, entityType: "route", entityId: route.id, summary: `${route.code} → ${status}` });
}

/** Stop lifecycle — also drives the matching customer visit's check-in/out. */
export function setStopStatus(db: DbState, ctx: Ctx, stopId: string, status: RouteStop["status"], notes?: string) {
  const stop = findOrThrow(db.routeStops, stopId, "Stop");
  const route = findOrThrow(db.routes, stop.routeId, "Route");
  invariant(route.status !== "completed" && route.status !== "cancelled", "Route is closed");
  const now = ctx.now.toISOString();
  const visit = db.visits.find((v) => v.routeStopId === stop.id);
  if (status === "arrived") {
    invariant(stop.status === "pending", "Stop already visited");
    stop.arrivedAt = now;
    if (visit) Object.assign(visit, { checkInAt: now, status: "in_progress", updatedAt: now });
  } else if (status === "completed") {
    invariant(stop.status === "pending" || stop.status === "arrived", "Stop already closed");
    stop.arrivedAt = stop.arrivedAt ?? now;
    stop.departedAt = now;
    if (visit) Object.assign(visit, { checkInAt: visit.checkInAt ?? now, checkOutAt: now, status: "completed", notes: notes ?? visit.notes, updatedAt: now });
  } else if (status === "skipped") {
    invariant(stop.status === "pending" || stop.status === "arrived", "Stop already closed");
    if (visit) Object.assign(visit, { status: "missed", notes: notes ?? visit.notes, updatedAt: now });
  }
  stop.status = status;
  if (route.status === "planned") route.status = "in_progress";
  if (stopsOf(db, route.id).every((s) => s.status === "completed" || s.status === "skipped")) route.status = "completed";
  route.updatedAt = now;
}

// ---------------------------------------------------------------- Visits

export function scheduleVisit(db: DbState, ctx: Ctx, input: { customerId: string; salesRepId: string; scheduledAt: string; notes?: string }): CustomerVisit {
  const c = findOrThrow(db.customers, input.customerId, "Customer");
  findOrThrow(db.employees, input.salesRepId, "Representative");
  const v: CustomerVisit = {
    id: ctx.newId(),
    customerId: c.id,
    salesRepId: input.salesRepId,
    vehicleId: db.vehicles.find((x) => x.salesRepId === input.salesRepId)?.id,
    scheduledAt: input.scheduledAt,
    status: "scheduled",
    location: c.location,
    notes: input.notes,
    followUpRequired: false,
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  db.visits.push(v);
  return v;
}

export function checkInVisit(db: DbState, ctx: Ctx, visitId: string) {
  const v = findOrThrow(db.visits, visitId, "Visit");
  invariant(v.status === "scheduled", "Visit is not awaiting check-in");
  if (v.routeStopId) return setStopStatus(db, ctx, v.routeStopId, "arrived");
  Object.assign(v, { status: "in_progress", checkInAt: ctx.now.toISOString(), updatedAt: ctx.now.toISOString() });
}

export function checkOutVisit(db: DbState, ctx: Ctx, visitId: string, input: { notes?: string; followUpRequired: boolean }) {
  const v = findOrThrow(db.visits, visitId, "Visit");
  invariant(v.status === "in_progress" || v.status === "scheduled", "Visit is already closed");
  if (v.routeStopId) setStopStatus(db, ctx, v.routeStopId, "completed", input.notes);
  Object.assign(v, {
    status: "completed",
    checkInAt: v.checkInAt ?? ctx.now.toISOString(),
    checkOutAt: ctx.now.toISOString(),
    notes: input.notes ?? v.notes,
    followUpRequired: input.followUpRequired,
    updatedAt: ctx.now.toISOString(),
  });
}

export function missVisit(db: DbState, ctx: Ctx, visitId: string, reason: string) {
  const v = findOrThrow(db.visits, visitId, "Visit");
  invariant(v.status === "scheduled" || v.status === "in_progress", "Visit is already closed");
  if (v.routeStopId) setStopStatus(db, ctx, v.routeStopId, "skipped", reason);
  Object.assign(v, { status: "missed", notes: reason, updatedAt: ctx.now.toISOString() });
}

/** Sales and collections attributed to a visit: same customer, same rep, same day. */
export function visitOutcome(db: DbState, v: CustomerVisit) {
  const day = (v.checkInAt ?? v.scheduledAt).slice(0, 10);
  const sales = db.orders
    .filter((o) => o.customerId === v.customerId && o.salesRepId === v.salesRepId && o.status !== "cancelled" && o.status !== "draft" && o.orderDate.slice(0, 10) === day)
    .reduce((s, o) => s + o.total, 0);
  const collected = db.payments
    .filter((p) => p.customerId === v.customerId && p.collectedBy === v.salesRepId && p.status === "completed" && p.receivedAt.slice(0, 10) === day)
    .reduce((s, p) => s + p.amount, 0);
  return { sales, collected };
}
