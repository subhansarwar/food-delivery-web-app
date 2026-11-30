"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Clock, ExternalLink, Gauge, History, MapPin, Package, Pause, Play, RotateCcw, Search, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { AppSelect } from "@/components/shared/app-select";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProgressBar, SimulatedBadge } from "@/components/shared/misc";
import { EmptyState } from "@/components/shared/empty-state";
import { useDbState } from "@/hooks/use-app";
import { SIM_SPEEDS, useFleetSim } from "@/stores/fleet-sim-store";
import { VEHICLE_STATUS_COLORS, statusLabel } from "@/lib/labels";
import { fmtTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { VehicleStatus } from "@/types/domain";
import { FleetMap } from "./fleet-map";
import type { MapPath, MapStop } from "./map-types";
import { type FleetRow, useFleetRows } from "./use-fleet";

const STATUSES: VehicleStatus[] = ["active", "on_delivery", "at_customer", "idle", "returning", "offline"];

function secondsAgo(ts: number) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

function VehicleListItem({ row, selected, onClick }: { row: FleetRow; selected: boolean; onClick: () => void }) {
  const total = row.stops.length;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-lg border bg-card p-3 text-left transition-colors hover:border-emerald-300",
        selected && "border-emerald-500 ring-2 ring-emerald-500/20",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: VEHICLE_STATUS_COLORS[row.status] }} />
        <span className="text-sm font-semibold">{row.vehicle.name}</span>
        <span className="truncate text-xs text-muted-foreground">{row.vehicle.registrationNumber}</span>
        <StatusBadge status={row.status} className="ml-auto" dot={false} />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <User className="size-3" /> {row.repName}
      </div>
      {total > 0 ? (
        <div className="mt-2">
          <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
            <span>
              Stops {row.stopsDone}/{total}
            </span>
            <span>{secondsAgo(row.updatedAt)}</span>
          </div>
          <ProgressBar value={row.stopsDone / total} />
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-muted-foreground">No route today · last seen {secondsAgo(row.updatedAt)}</p>
      )}
    </button>
  );
}

export function LiveFleetPage() {
  const db = useDbState();
  const rows = useFleetRows();
  const params = useSearchParams();
  const { running, speed, setRunning, setSpeed, restart } = useFleetSim();
  const sims = useFleetSim((s) => s.vehicles);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | "all">("all");
  const [selectedId, setSelectedId] = useState<string | undefined>(params.get("vehicle") ?? undefined);
  const [showAllRoutes, setShowAllRoutes] = useState(true);
  const [playback, setPlayback] = useState<{ index: number; playing: boolean } | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    rows.forEach((r) => (c[r.status] = (c[r.status] ?? 0) + 1));
    return c;
  }, [rows]);

  const filtered = rows.filter(
    (r) =>
      (statusFilter === "all" || r.status === statusFilter) &&
      `${r.vehicle.name} ${r.vehicle.registrationNumber} ${r.repName} ${r.driverName}`.toLowerCase().includes(query.toLowerCase()),
  );
  const selected = rows.find((r) => r.vehicle.id === selectedId);
  const sim = selectedId ? sims[selectedId] : undefined;
  const trail = useMemo(() => sim?.trail ?? [], [sim?.trail]);

  // History playback ticker.
  useEffect(() => {
    if (!playback?.playing) return;
    const id = setInterval(() => {
      setPlayback((p) => {
        if (!p) return p;
        const next = p.index + Math.max(1, Math.round(trail.length / 120));
        return next >= trail.length - 1 ? { index: trail.length - 1, playing: false } : { ...p, index: next };
      });
    }, 80);
    return () => clearInterval(id);
  }, [playback?.playing, trail.length]);

  const customers = useMemo(() => new Map(db.customers.map((c) => [c.id, c])), [db.customers]);

  const paths: MapPath[] = useMemo(() => {
    const out: MapPath[] = [];
    for (const r of rows) {
      const s = sims[r.vehicle.id];
      if (!s?.path.length) continue;
      const isSel = r.vehicle.id === selectedId;
      if (!isSel && !showAllRoutes) continue;
      out.push({ id: `${r.vehicle.id}-plan`, points: s.path, color: isSel ? "#64748b" : VEHICLE_STATUS_COLORS[r.status], weight: isSel ? 3 : 2, dashed: true, opacity: isSel ? 0.7 : 0.35 });
      if (isSel && s.trail.length > 1) out.push({ id: `${r.vehicle.id}-trail`, points: s.trail, color: "#10b981", weight: 4.5, opacity: 0.95 });
    }
    return out;
  }, [rows, sims, selectedId, showAllRoutes]);

  const stops: MapStop[] = useMemo(() => {
    const out: MapStop[] = db.warehouses.map((w) => ({ id: w.id, position: w.location, label: w.name, state: "warehouse" as const }));
    if (selected) {
      selected.stops.forEach((s) => {
        const c = customers.get(s.customerId);
        if (c) out.push({ id: s.id, position: c.location, label: c.businessName, sequence: s.sequence, state: s.status });
      });
    }
    return out;
  }, [db.warehouses, selected, customers]);

  const mapVehicles = filtered.map((r) => ({
    id: r.vehicle.id,
    label: r.vehicle.name,
    sublabel: statusLabel(r.status),
    position: r.position,
    heading: sims[r.vehicle.id]?.heading ?? 0,
    status: r.status,
  }));

  const ghost = playback && trail[playback.index] ? trail[playback.index] : null;

  return (
    <div className="-mx-3 -my-5 flex h-[calc(100vh-3.5rem)] flex-col md:-mx-6 md:-my-6 lg:flex-row">
      {/* Fleet status sidebar */}
      <aside className="flex max-h-[45vh] w-full shrink-0 flex-col border-b bg-background lg:max-h-none lg:w-[340px] lg:border-r lg:border-b-0">
        <div className="space-y-3 border-b p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight">Live fleet</h1>
            <SimulatedBadge label="Simulated GPS" />
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant={running ? "outline" : "default"} onClick={() => setRunning(!running)} className={cn(!running && "bg-emerald-600 text-white hover:bg-emerald-700")}>
              {running ? <Pause /> : <Play />} {running ? "Pause" : "Start"}
            </Button>
            <AppSelect aria-label="Simulation speed" size="sm" className="w-24" value={String(speed)} onChange={(v) => setSpeed(Number(v))} options={SIM_SPEEDS.map((s) => ({ value: String(s.value), label: s.label }))} />
            <Button size="icon-sm" variant="ghost" onClick={restart} aria-label="Reset simulation to recorded progress" title="Reset to recorded progress">
              <RotateCcw />
            </Button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search van, plate, driver…" className="h-8 pl-8" aria-label="Search vehicles" />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", ...STATUSES] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  statusFilter === s ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {s !== "all" && <span className="size-1.5 rounded-full" style={{ background: VEHICLE_STATUS_COLORS[s] }} />}
                {s === "all" ? "All" : statusLabel(s)} <span className="opacity-70">{counts[s] ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Switch id="all-routes" checked={showAllRoutes} onCheckedChange={setShowAllRoutes} />
            <Label htmlFor="all-routes" className="text-xs text-muted-foreground">
              Show all planned routes
            </Label>
          </div>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {filtered.map((r) => (
            <VehicleListItem
              key={r.vehicle.id}
              row={r}
              selected={r.vehicle.id === selectedId}
              onClick={() => {
                setSelectedId(r.vehicle.id === selectedId ? undefined : r.vehicle.id);
                setPlayback(null);
              }}
            />
          ))}
          {!filtered.length && <EmptyState title="No vehicles match" description="Clear the search or status filter." />}
        </div>
      </aside>

      {/* Map + selected vehicle panel */}
      <div className="relative min-h-[420px] flex-1">
        <FleetMap
          vehicles={mapVehicles}
          stops={stops}
          paths={paths}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setPlayback(null);
          }}
          ghost={ghost}
          fitKey={selectedId ?? "all"}
          height="100%"
        />
        {selected && (
          <div className="absolute top-14 right-3 bottom-3 z-[600] flex w-[min(360px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border bg-card shadow-xl">
            <div className="flex items-start justify-between gap-2 border-b p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold">{selected.vehicle.name}</h2>
                  <StatusBadge status={selected.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {selected.vehicle.registrationNumber} · {selected.vehicle.make} {selected.vehicle.model}
                </p>
              </div>
              <Button size="icon-sm" variant="ghost" onClick={() => setSelectedId(undefined)} aria-label="Close details">
                <X />
              </Button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-muted-foreground">Driver</p>
                  <p className="font-medium">{selected.driverName}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Sales rep</p>
                  <p className="font-medium">{selected.repName}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <MapPin className="size-3" /> Last location
                  </p>
                  <p className="tabular font-medium">
                    {selected.position.lat.toFixed(4)}, {selected.position.lng.toFixed(4)}
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <Clock className="size-3" /> Last updated
                  </p>
                  <p className="font-medium">{secondsAgo(selected.updatedAt)}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <Gauge className="size-3" /> Speed
                  </p>
                  <p className="font-medium">{Math.round(sim?.speedKmh ?? 0)} km/h</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Route</p>
                  <p className="truncate font-medium">{selected.route ? selected.route.code : "—"}</p>
                </div>
              </div>

              <div className="space-y-2.5 rounded-lg bg-muted/50 p-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>Customer visits</span>
                    <span className="font-medium">
                      {selected.visitsDone}/{selected.visitsToday}
                    </span>
                  </div>
                  <ProgressBar value={selected.visitsToday ? selected.visitsDone / selected.visitsToday : 0} />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>Deliveries today</span>
                    <span className="font-medium">
                      {selected.deliveriesDone}/{selected.deliveriesToday}
                    </span>
                  </div>
                  <ProgressBar tone="info" value={selected.deliveriesToday ? selected.deliveriesDone / selected.deliveriesToday : 0} />
                </div>
              </div>

              {trail.length > 1 && (
                <div className="rounded-lg border p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <History className="size-3.5" /> Location history playback
                    </p>
                    <span className="text-[11px] text-muted-foreground">{trail.length} points</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label={playback?.playing ? "Pause playback" : "Play history"}
                      onClick={() => setPlayback((p) => (p?.playing ? { ...p, playing: false } : { index: p && p.index < trail.length - 1 ? p.index : 0, playing: true }))}
                    >
                      {playback?.playing ? <Pause /> : <Play />}
                    </Button>
                    <input
                      type="range"
                      min={0}
                      max={trail.length - 1}
                      value={playback?.index ?? trail.length - 1}
                      onChange={(e) => setPlayback({ index: Number(e.target.value), playing: false })}
                      className="flex-1 accent-emerald-600"
                      aria-label="Playback position"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{ghost ? `Position at ${fmtTime(new Date(trail[playback!.index].t))}` : "Drag or press play to replay today's track."}</p>
                </div>
              )}

              {selected.stops.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold">Customer stops</p>
                  <ol className="space-y-1.5">
                    {selected.stops.map((s) => {
                      const c = customers.get(s.customerId);
                      return (
                        <li key={s.id} className="flex items-center gap-2 text-xs">
                          <span
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white",
                              s.status === "completed" ? "bg-emerald-500" : s.status === "arrived" ? "bg-violet-500" : s.status === "skipped" ? "bg-red-500" : "bg-slate-400",
                            )}
                          >
                            {s.sequence}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{c?.businessName}</span>
                          <span className="text-muted-foreground">{s.status === "pending" ? fmtTime(s.plannedArrival) : statusLabel(s.status)}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>
            <div className="flex gap-2 border-t p-3">
              <Button size="sm" variant="outline" className="flex-1" render={<Link href={`/fleet/${selected.vehicle.id}`} />}>
                <ExternalLink /> Vehicle details
              </Button>
              <Button size="sm" variant="outline" className="flex-1" render={<Link href={`/inventory/vans?vehicle=${selected.vehicle.id}`} />}>
                <Package /> Van stock
              </Button>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[500] hidden flex-wrap gap-2 rounded-lg border bg-card/95 px-2.5 py-1.5 text-[11px] shadow-sm sm:flex">
          {STATUSES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full" style={{ background: VEHICLE_STATUS_COLORS[s] }} /> {statusLabel(s)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
