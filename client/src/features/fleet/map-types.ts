import type { GeoPoint, VehicleStatus } from "@/types/domain";

export interface MapVehicle {
  id: string;
  label: string;
  sublabel?: string;
  position: GeoPoint;
  heading: number;
  status: VehicleStatus;
}

export interface MapStop {
  id: string;
  position: GeoPoint;
  label: string;
  sequence?: number;
  state: "pending" | "arrived" | "completed" | "skipped" | "customer" | "warehouse";
}

export interface MapPath {
  id: string;
  points: GeoPoint[];
  color: string;
  weight?: number;
  dashed?: boolean;
  opacity?: number;
}

export interface FleetMapProps {
  vehicles: MapVehicle[];
  stops?: MapStop[];
  paths?: MapPath[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** Ghost marker for history playback. */
  ghost?: GeoPoint | null;
  /** Change to re-fit the viewport. */
  fitKey?: string;
  height?: number | string;
  mode?: "auto" | "tiles" | "schematic";
  onModeFallback?: () => void;
  interactive?: boolean;
  className?: string;
}

export const STOP_COLORS: Record<MapStop["state"], string> = {
  pending: "#94a3b8",
  arrived: "#8b5cf6",
  completed: "#10b981",
  skipped: "#ef4444",
  customer: "#3b82f6",
  warehouse: "#0f172a",
};
