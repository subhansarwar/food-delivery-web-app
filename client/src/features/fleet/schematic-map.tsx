"use client";

import { useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { VEHICLE_STATUS_COLORS } from "@/lib/labels";
import { type FleetMapProps, STOP_COLORS } from "./map-types";

const LANDMARKS = [
  { name: "Dubai", lat: 25.2, lng: 55.27 },
  { name: "Sharjah", lat: 25.34, lng: 55.42 },
  { name: "Ajman", lat: 25.41, lng: 55.48 },
  { name: "Abu Dhabi", lat: 24.45, lng: 54.38 },
];

/**
 * Offline schematic map: projects coordinates onto an SVG canvas with
 * pan/zoom. Used when map tiles are unavailable (no internet / blocked).
 */
export default function SchematicMap({ vehicles, stops = [], paths = [], selectedId, onSelect, ghost, height = 480 }: FleetMapProps) {
  const W = 1000;
  const H = 640;
  const bounds = useMemo(() => {
    const pts = [...vehicles.map((v) => v.position), ...stops.map((s) => s.position), ...paths.flatMap((p) => p.points)];
    if (!pts.length) return { minLat: 24.3, maxLat: 25.5, minLng: 54.3, maxLng: 55.6 };
    let minLat = Math.min(...pts.map((p) => p.lat));
    let maxLat = Math.max(...pts.map((p) => p.lat));
    let minLng = Math.min(...pts.map((p) => p.lng));
    let maxLng = Math.max(...pts.map((p) => p.lng));
    const padLat = Math.max(0.01, (maxLat - minLat) * 0.12);
    const padLng = Math.max(0.01, (maxLng - minLng) * 0.12);
    minLat -= padLat;
    maxLat += padLat;
    minLng -= padLng;
    maxLng += padLng;
    // Preserve aspect ratio (approximate equirectangular projection).
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const spanX = (maxLng - minLng) * k;
    const spanY = maxLat - minLat;
    if (spanX / spanY > W / H) {
      const need = (spanX * H) / W - spanY;
      minLat -= need / 2;
      maxLat += need / 2;
    } else {
      const need = ((spanY * W) / H - spanX) / k;
      minLng -= need / 2;
      maxLng += need / 2;
    }
    return { minLat, maxLat, minLng, maxLng };
  }, [vehicles, stops, paths]);

  const project = (p: { lat: number; lng: number }) => ({
    x: ((p.lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * W,
    y: H - ((p.lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * H,
  });

  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(8, Math.max(1, v.k * f)) }));
  const vb = `${W / 2 - W / (2 * view.k) - view.x} ${H / 2 - H / (2 * view.k) - view.y} ${W / view.k} ${H / view.k}`;
  const s = 1 / view.k;

  return (
    <div className="relative overflow-hidden bg-slate-50 dark:bg-slate-900" style={{ height }}>
      <svg
        viewBox={vb}
        className="size-full cursor-grab touch-none select-none active:cursor-grabbing"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Schematic fleet map"
        onWheel={(e) => zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2)}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
          (e.target as Element).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const scale = W / view.k / rect.width;
          setView((v) => ({ ...v, x: drag.current!.vx + (e.clientX - drag.current!.x) * scale, y: drag.current!.vy + (e.clientY - drag.current!.y) * scale }));
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <defs>
          <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="currentColor" strokeWidth="0.6" className="text-slate-200 dark:text-slate-800" />
          </pattern>
        </defs>
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill="url(#grid)" />
        {LANDMARKS.map((l) => {
          const p = project(l);
          return (
            <text key={l.name} x={p.x} y={p.y} textAnchor="middle" fontSize={22 * s} className="fill-slate-300 font-semibold dark:fill-slate-700" style={{ letterSpacing: 2 }}>
              {l.name.toUpperCase()}
            </text>
          );
        })}
        {paths.map((p) => (
          <polyline
            key={p.id}
            points={p.points.map((q) => {
              const r = project(q);
              return `${r.x},${r.y}`;
            }).join(" ")}
            fill="none"
            stroke={p.color}
            strokeWidth={(p.weight ?? 3) * s}
            strokeOpacity={p.opacity ?? 0.85}
            strokeDasharray={p.dashed ? `${6 * s} ${8 * s}` : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {stops.map((st) => {
          const p = project(st.position);
          return (
            <g key={st.id}>
              <circle cx={p.x} cy={p.y} r={(st.state === "warehouse" ? 9 : 6.5) * s} fill={STOP_COLORS[st.state]} stroke="#fff" strokeWidth={2 * s} />
              <title>{st.label}</title>
            </g>
          );
        })}
        {ghost && (() => {
          const p = project(ghost);
          return <circle cx={p.x} cy={p.y} r={10 * s} fill="#fde68a" stroke="#f59e0b" strokeWidth={3 * s} />;
        })()}
        {vehicles.map((v) => {
          const p = project(v.position);
          const selected = v.id === selectedId;
          const size = (selected ? 30 : 24) * s;
          return (
            <g key={v.id} transform={`translate(${p.x},${p.y})`} onClick={() => onSelect?.(v.id)} className="cursor-pointer">
              <g transform={`rotate(${v.heading})`}>
                <path d={`M0 ${-size / 2 - 6 * s} L${4 * s} ${-size / 2} L${-4 * s} ${-size / 2} Z`} fill={VEHICLE_STATUS_COLORS[v.status]} />
              </g>
              <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={7 * s} fill={VEHICLE_STATUS_COLORS[v.status]} stroke={selected ? "#10b981" : "#fff"} strokeWidth={(selected ? 3 : 2) * s} />
              <text y={4 * s} textAnchor="middle" fontSize={10 * s} fill="#fff" fontWeight={700}>
                {v.label.replace(/\D/g, "") || "V"}
              </text>
              <title>{`${v.label}${v.sublabel ? ` · ${v.sublabel}` : ""}`}</title>
            </g>
          );
        })}
      </svg>
      <div className="absolute top-3 left-3 flex flex-col overflow-hidden rounded-lg border bg-card shadow-sm">
        <button type="button" className="p-1.5 hover:bg-muted" onClick={() => zoom(1.4)} aria-label="Zoom in">
          <Plus className="size-4" />
        </button>
        <button type="button" className="border-t p-1.5 hover:bg-muted" onClick={() => zoom(1 / 1.4)} aria-label="Zoom out">
          <Minus className="size-4" />
        </button>
        <button type="button" className="border-t p-1.5 hover:bg-muted" onClick={() => setView({ x: 0, y: 0, k: 1 })} aria-label="Reset view">
          <RotateCcw className="size-4" />
        </button>
      </div>
      <div className="absolute right-3 bottom-3 rounded-md bg-card/90 px-2 py-1 text-[10px] text-muted-foreground shadow-sm">Offline schematic view · not to scale</div>
    </div>
  );
}
