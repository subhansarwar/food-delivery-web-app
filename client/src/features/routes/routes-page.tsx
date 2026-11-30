"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Ban, CheckCircle2, Flag, GripVertical, Info, MapPin, Play, Plus, Route as RouteIcon, SkipForward, Sparkles, Trash2 } from "lucide-react";
import type { Route, RouteStop } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { AppSelect } from "@/components/shared/app-select";
import { EntityPicker } from "@/components/shared/entity-picker";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/form-field";
import { Panel, ProgressBar } from "@/components/shared/misc";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { addStop, createRoute, removeStop, reorderStops, setRouteStatus, setStopStatus, stopsOf, suggestOrder } from "@/lib/domain/routes";
import { fmtDate, fmtTime, toISODate } from "@/lib/dates";
import { nearestNeighbourOrder, ROAD_FACTOR, MOCK_AVG_SPEED_KMH } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { FleetMap } from "@/features/fleet/fleet-map";
import { addDays } from "date-fns";

function SortableStop({ stop, name, area, editable, onAction }: { stop: RouteStop; name: string; area: string; editable: boolean; onAction: (a: "arrived" | "completed" | "skipped" | "remove") => void }) {
  const draggable = editable && stop.status === "pending";
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: stop.id, disabled: !draggable });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-2 rounded-lg border bg-card p-2.5", isDragging && "z-10 shadow-lg ring-2 ring-emerald-500/30")}>
      <button type="button" {...attributes} {...listeners} disabled={!draggable} aria-label={`Reorder ${name}`} className={cn("rounded p-0.5 text-muted-foreground", draggable ? "cursor-grab hover:bg-muted active:cursor-grabbing" : "opacity-30")}>
        <GripVertical className="size-4" />
      </button>
      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", stop.status === "completed" ? "bg-emerald-500" : stop.status === "arrived" ? "bg-violet-500" : stop.status === "skipped" ? "bg-red-500" : "bg-slate-400")}>{stop.sequence}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="text-xs text-muted-foreground">
          {area} · ETA {fmtTime(stop.plannedArrival)} · leg {stop.legDistanceKm} km / {stop.legDurationMin} min
        </p>
      </div>
      <StatusBadge status={stop.status} />
      {editable && (
        <div className="flex gap-0.5">
          {stop.status === "pending" && <Button size="icon-xs" variant="ghost" title="Check in" aria-label="Check in" onClick={() => onAction("arrived")}><MapPin /></Button>}
          {(stop.status === "pending" || stop.status === "arrived") && <Button size="icon-xs" variant="ghost" title="Complete" aria-label="Complete stop" onClick={() => onAction("completed")}><CheckCircle2 /></Button>}
          {(stop.status === "pending" || stop.status === "arrived") && <Button size="icon-xs" variant="ghost" title="Skip" aria-label="Skip stop" onClick={() => onAction("skipped")}><SkipForward /></Button>}
          {stop.status === "pending" && <Button size="icon-xs" variant="ghost" title="Remove" aria-label="Remove stop" onClick={() => onAction("remove")}><Trash2 /></Button>}
        </div>
      )}
    </li>
  );
}

function NewRouteDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (r: Route) => void }) {
  const db = useDbState();
  const lk = useLookups();
  const [vehicleId, setVehicleId] = useState("");
  const [repId, setRepId] = useState("");
  const [date, setDate] = useState(toISODate(new Date()));
  const [start, setStart] = useState("08:00");
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [auto, setAuto] = useState(true);
  const [filter, setFilter] = useState("");
  const vehicle = lk.vehicles.get(vehicleId);
  const pool = db.customers.filter((c) => c.status === "active" && (!vehicle?.territoryId || c.territoryId === vehicle.territoryId) && `${c.businessName} ${c.address.area}`.toLowerCase().includes(filter.toLowerCase()));
  const create = useCommand(
    (d, ctx) => {
      const wh = d.warehouses.find((w) => w.id === vehicle!.homeWarehouseId)!;
      const ids = auto ? nearestNeighbourOrder(wh.location, selected.map((id) => d.customers.find((c) => c.id === id)!)).map((c) => c.id) : selected;
      return createRoute(d, ctx, { name: name || `${lk.territories.get(vehicle?.territoryId ?? "")?.name ?? "Route"} — ${fmtDate(date)}`, date, vehicleId, salesRepId: repId || undefined, customerIds: ids, startTime: start });
    },
    {
      rpc: "create_route",
      success: (r) => `${r.code} created with ${selected.length} stops`,
      onSuccess: (r) => {
        onOpenChange(false);
        onCreated(r);
        setSelected([]);
      },
    },
  );
  const busy = new Set(db.routes.filter((r) => r.date === date && r.status !== "cancelled" && r.status !== "completed").map((r) => r.vehicleId));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Plan a route</DialogTitle>
          <DialogDescription>Assign a van and representative, then pick customer stops. Visits are scheduled automatically.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vehicle" required>
            <AppSelect
              value={vehicleId}
              onChange={(v) => {
                setVehicleId(v);
                setRepId(lk.vehicles.get(v)?.salesRepId ?? "");
                setSelected([]);
              }}
              placeholder="Choose van"
              options={db.vehicles.filter((v) => v.active).map((v) => ({ value: v.id, label: `${v.name} · ${lk.territories.get(v.territoryId ?? "")?.name ?? ""}`, hint: busy.has(v.id) ? "has route" : undefined, disabled: busy.has(v.id) }))}
            />
          </Field>
          <Field label="Sales representative">
            <AppSelect allowEmpty value={repId} onChange={setRepId} options={db.employees.filter((e) => e.role === "sales_rep").map((e) => ({ value: e.id, label: e.name }))} />
          </Field>
          <Field label="Date"><Input type="date" value={date} min={toISODate(new Date())} max={toISODate(addDays(new Date(), 30))} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Start time"><Input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Route name" className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Auto-generated if blank" /></Field>
        </div>
        <div className="rounded-lg border">
          <div className="flex items-center gap-2 border-b p-2">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={vehicle ? `Customers in ${lk.territories.get(vehicle.territoryId ?? "")?.name ?? "all territories"}…` : "Choose a van first"} className="h-8" disabled={!vehicle} />
            <span className="shrink-0 text-xs text-muted-foreground">{selected.length} selected</span>
          </div>
          <ul className="max-h-56 overflow-y-auto">
            {vehicle && pool.map((c) => (
              <li key={c.id} className="flex items-center gap-2 border-b px-3 py-1.5 text-sm last:border-0">
                <Checkbox id={`c-${c.id}`} checked={selected.includes(c.id)} onCheckedChange={(v) => setSelected((s) => (v ? [...s, c.id] : s.filter((x) => x !== c.id)))} />
                <label htmlFor={`c-${c.id}`} className="flex-1 cursor-pointer truncate">{c.businessName}</label>
                <span className="text-xs text-muted-foreground">{c.address.area}</span>
              </li>
            ))}
          </ul>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={auto} onCheckedChange={(v) => setAuto(!!v)} /> Sequence stops by nearest neighbour (simple demo heuristic — not an optimised route)
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!vehicleId || !selected.length || create.isPending} onClick={() => create.mutate(undefined)}><RouteIcon /> Create route</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RoutesPage() {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const params = useSearchParams();
  const initial = params.get("route") ? db.routes.find((r) => r.id === params.get("route")) : undefined;
  const [date, setDate] = useState(initial?.date ?? toISODate(new Date()));
  const [selectedId, setSelectedId] = useState<string | undefined>(initial?.id);
  const [creating, setCreating] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const routes = useMemo(() => db.routes.filter((r) => r.date === date).sort((a, b) => (lk.vehicles.get(a.vehicleId)?.name ?? "").localeCompare(lk.vehicles.get(b.vehicleId)?.name ?? "")), [db.routes, date, lk]);
  const route = db.routes.find((r) => r.id === (selectedId ?? routes[0]?.id));
  const stops = route ? stopsOf(db, route.id) : [];
  const editable = !!route && (route.status === "planned" || route.status === "in_progress") && can("routes.manage");
  const done = stops.filter((s) => s.status === "completed" || s.status === "skipped").length;

  const reorder = useCommand((d, ctx, ids: string[]) => reorderStops(d, ctx, route!.id, ids), { rpc: "reorder_route_stops", success: "Stop order updated — ETAs recalculated" });
  const suggest = useCommand((d, ctx) => suggestOrder(d, ctx, route!.id), { rpc: "suggest_route_order", success: "Pending stops re-sequenced (nearest-neighbour heuristic)" });
  const status = useCommand((d, ctx, s: Route["status"]) => setRouteStatus(d, ctx, route!.id, s), { rpc: "set_route_status", success: "Route updated" });
  const stopAction = useCommand((d, ctx, input: { id: string; action: "arrived" | "completed" | "skipped" | "remove" }) => (input.action === "remove" ? removeStop(d, ctx, input.id) : setStopStatus(d, ctx, input.id, input.action)), { rpc: "update_route_stop", success: "Stop updated" });
  const add = useCommand((d, ctx, customerId: string) => addStop(d, ctx, route!.id, customerId), { rpc: "add_route_stop", success: "Stop added" });

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = stops.map((s) => s.id);
    const next = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    reorder.mutate(next);
  };

  const wh = route ? lk.warehouses.get(route.startWarehouseId) : undefined;
  const points = wh ? [wh.location, ...stops.map((s) => lk.customers.get(s.customerId)!.location), wh.location] : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Route planning"
        description="Daily routes, stop sequencing and visit scheduling. Distances and durations are clearly-labelled mock estimates."
        actions={
          <>
            <Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setSelectedId(undefined); }} className="w-40" aria-label="Route date" />
            {can("routes.manage") && <Button onClick={() => setCreating(true)}><Plus /> New route</Button>}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
        <Panel title={`Routes on ${fmtDate(date)}`} bodyClassName="p-2">
          <ul className="space-y-1.5">
            {routes.map((r) => {
              const st = stopsOf(db, r.id);
              const d = st.filter((s) => s.status === "completed" || s.status === "skipped").length;
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => setSelectedId(r.id)} className={cn("w-full rounded-lg border p-2.5 text-left", route?.id === r.id ? "border-emerald-500 ring-2 ring-emerald-500/20" : "hover:border-emerald-300")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{lk.vehicles.get(r.vehicleId)?.name}</span>
                      <StatusBadge status={r.status} dot={false} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{r.code} · {lk.employees.get(r.salesRepId ?? "")?.name}</p>
                    <ProgressBar value={st.length ? d / st.length : 0} className="mt-2" />
                    <p className="mt-1 text-[11px] text-muted-foreground">{d}/{st.length} stops · ~{r.estimatedDistanceKm} km</p>
                  </button>
                </li>
              );
            })}
            {!routes.length && <EmptyState icon={RouteIcon} title="No routes for this date" description="Plan a route to assign customer stops to a van." />}
          </ul>
        </Panel>
        {route ? (
          <div className="space-y-4">
            <Panel
              title={<span className="flex items-center gap-2">{route.code} · {route.name} <StatusBadge status={route.status} /></span>}
              description={`${lk.vehicles.get(route.vehicleId)?.name} · ${lk.employees.get(route.salesRepId ?? "")?.name ?? "No rep"} · starts from ${wh?.name}`}
              actions={
                can("routes.manage") && (
                  <>
                    {editable && <Button size="sm" variant="outline" onClick={() => suggest.mutate(undefined)}><Sparkles /> Suggest order</Button>}
                    {route.status === "planned" && <Button size="sm" variant="outline" onClick={() => status.mutate("in_progress")}><Play /> Start</Button>}
                    {route.status === "in_progress" && <Button size="sm" variant="outline" onClick={() => status.mutate("completed")}><Flag /> Complete</Button>}
                    {editable && <Button size="sm" variant="ghost" onClick={() => status.mutate("cancelled")}><Ban /> Cancel</Button>}
                  </>
                )
              }
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div><p className="text-xs text-muted-foreground">Progress</p><p className="font-semibold">{done}/{stops.length} stops</p><ProgressBar value={stops.length ? done / stops.length : 0} className="mt-1" /></div>
                <div><p className="text-xs text-muted-foreground">Remaining</p><p className="font-semibold">{stops.length - done} stops</p></div>
                <div><p className="text-xs text-muted-foreground">Est. distance (mock)</p><p className="font-semibold">{route.estimatedDistanceKm} km</p></div>
                <div><p className="text-xs text-muted-foreground">Est. duration (mock)</p><p className="font-semibold">{Math.floor(route.estimatedDurationMin / 60)}h {route.estimatedDurationMin % 60}m</p></div>
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <Info className="mt-0.5 size-3 shrink-0" /> Mock estimates: straight-line distance × {ROAD_FACTOR} road factor at {MOCK_AVG_SPEED_KMH} km/h, plus planned stop time. A routing API (e.g. OSRM, Google Routes) can replace this later.
              </p>
            </Panel>
            <div className="grid gap-4 2xl:grid-cols-2">
              <Panel title="Visit sequence" description={editable ? "Drag pending stops to reorder; completed stops stay in place." : undefined}>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                    <ol className="space-y-1.5">
                      {stops.map((s) => {
                        const c = lk.customers.get(s.customerId);
                        return <SortableStop key={s.id} stop={s} name={c?.businessName ?? ""} area={c?.address.area ?? ""} editable={editable} onAction={(action) => stopAction.mutate({ id: s.id, action })} />;
                      })}
                    </ol>
                  </SortableContext>
                </DndContext>
                {editable && (
                  <div className="mt-3">
                    <EntityPicker value="" onChange={(id) => add.mutate(id)} placeholder="Add customer stop…" options={db.customers.filter((c) => c.status === "active" && !stops.some((s) => s.customerId === c.id)).map((c) => ({ value: c.id, label: c.businessName, description: `${c.address.area} · ${lk.territories.get(c.territoryId ?? "")?.name ?? ""}` }))} />
                  </div>
                )}
              </Panel>
              <Panel title="Route map" bodyClassName="p-0">
                <FleetMap
                  vehicles={[]}
                  stops={[...(wh ? [{ id: "wh", position: wh.location, label: wh.name, state: "warehouse" as const }] : []), ...stops.map((s) => ({ id: s.id, position: lk.customers.get(s.customerId)!.location, label: lk.customers.get(s.customerId)!.businessName, sequence: s.sequence, state: s.status }))]}
                  paths={[{ id: "route", points, color: "#10b981", weight: 3, dashed: true }]}
                  height={440}
                  fitKey={`${route.id}-${stops.length}`}
                />
              </Panel>
            </div>
          </div>
        ) : (
          <EmptyState title="Select a route" />
        )}
      </div>
      <NewRouteDialog open={creating} onOpenChange={setCreating} onCreated={(r) => { setDate(r.date); setSelectedId(r.id); }} />
    </div>
  );
}
