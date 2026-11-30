"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import { VEHICLE_STATUS_COLORS } from "@/lib/labels";
import { type FleetMapProps, STOP_COLORS } from "./map-types";

const TRUCK_PATH =
  "M3 6.5A1.5 1.5 0 0 1 4.5 5h8A1.5 1.5 0 0 1 14 6.5V8h2.6a1.5 1.5 0 0 1 1.2.6l2 2.7c.13.17.2.38.2.6V15a1 1 0 0 1-1 1h-.6a2.5 2.5 0 0 1-4.8 0H9.4a2.5 2.5 0 0 1-4.8 0H4a1 1 0 0 1-1-1V6.5Z";

function vanIcon(color: string, heading: number, selected: boolean) {
  const size = selected ? 34 : 28;
  return L.divIcon({
    className: "van-marker",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `
      <div style="position:relative;width:${size}px;height:${size}px">
        <div style="position:absolute;inset:0;transform:rotate(${heading}deg)">
          <div style="position:absolute;left:50%;top:-5px;transform:translateX(-50%);width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:6px solid ${color}"></div>
        </div>
        <div style="position:absolute;inset:0;border-radius:9px;background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35)${selected ? ",0 0 0 4px rgba(16,185,129,.35)" : ""};display:flex;align-items:center;justify-content:center">
          <svg viewBox="0 0 24 24" width="${size * 0.55}" height="${size * 0.55}" fill="#fff"><path d="${TRUCK_PATH}"/></svg>
        </div>
      </div>`,
  });
}

function FitBounds({ points, fitKey }: { points: [number, number][]; fitKey?: string }) {
  const map = useMap();
  const done = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!points.length || done.current === fitKey) return;
    done.current = fitKey;
    map.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 14 });
  }, [map, points, fitKey]);
  return null;
}

export default function LeafletMap({ vehicles, stops = [], paths = [], selectedId, onSelect, ghost, fitKey, height = 480, onModeFallback, interactive = true }: FleetMapProps) {
  const errors = useRef(0);
  const loaded = useRef(0);
  const points = useMemo(() => {
    const pts: [number, number][] = vehicles.map((v) => [v.position.lat, v.position.lng]);
    stops.forEach((s) => pts.push([s.position.lat, s.position.lng]));
    paths.forEach((p) => p.points.forEach((q, i) => i % 6 === 0 && pts.push([q.lat, q.lng])));
    return pts;
  }, [vehicles, stops, paths]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (loaded.current === 0 && errors.current > 0) onModeFallback?.();
    }, 6000);
    return () => clearTimeout(timer);
  }, [onModeFallback]);

  return (
    <MapContainer
      center={[25.2, 55.3]}
      zoom={10}
      style={{ height, width: "100%" }}
      scrollWheelZoom={interactive}
      dragging={interactive}
      zoomControl={interactive}
      attributionControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        eventHandlers={{
          tileerror: () => {
            errors.current++;
            if (errors.current >= 6 && loaded.current === 0) onModeFallback?.();
          },
          tileload: () => {
            loaded.current++;
          },
        }}
      />
      <FitBounds points={points} fitKey={fitKey} />
      {paths.map((p) => (
        <Polyline
          key={p.id}
          positions={p.points.map((q) => [q.lat, q.lng] as [number, number])}
          pathOptions={{ color: p.color, weight: p.weight ?? 3, opacity: p.opacity ?? 0.85, dashArray: p.dashed ? "6 8" : undefined }}
        />
      ))}
      {stops.map((s) => (
        <CircleMarker
          key={s.id}
          center={[s.position.lat, s.position.lng]}
          radius={s.state === "warehouse" ? 8 : 6}
          pathOptions={{ color: "#fff", weight: 2, fillColor: STOP_COLORS[s.state], fillOpacity: 1 }}
        >
          <Tooltip direction="top" offset={[0, -6]}>
            {s.sequence ? `${s.sequence}. ` : ""}
            {s.label}
          </Tooltip>
        </CircleMarker>
      ))}
      {ghost && <CircleMarker center={[ghost.lat, ghost.lng]} radius={9} pathOptions={{ color: "#f59e0b", weight: 3, fillColor: "#fde68a", fillOpacity: 0.9 }} />}
      {vehicles.map((v) => (
        <Marker
          key={v.id}
          position={[v.position.lat, v.position.lng]}
          icon={vanIcon(VEHICLE_STATUS_COLORS[v.status], v.heading, v.id === selectedId)}
          zIndexOffset={v.id === selectedId ? 1000 : 0}
          eventHandlers={{ click: () => onSelect?.(v.id) }}
        >
          <Tooltip direction="top" offset={[0, -14]}>
            <strong>{v.label}</strong>
            {v.sublabel ? ` · ${v.sublabel}` : ""}
          </Tooltip>
        </Marker>
      ))}
    </MapContainer>
  );
}
