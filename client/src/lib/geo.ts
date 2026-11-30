import type { GeoPoint } from "@/types/domain";

const R = 6371;

/** Great-circle distance in kilometres. */
export function haversineKm(a: GeoPoint, b: GeoPoint) {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * MOCK road estimate: straight-line distance × 1.35 road factor at an assumed
 * 32 km/h urban average. Not a routing-engine result.
 */
export const ROAD_FACTOR = 1.35;
export const MOCK_AVG_SPEED_KMH = 32;

export function mockLeg(a: GeoPoint, b: GeoPoint) {
  const km = haversineKm(a, b) * ROAD_FACTOR;
  return { km: Math.round(km * 10) / 10, minutes: Math.max(3, Math.round((km / MOCK_AVG_SPEED_KMH) * 60)) };
}

export function bearing(a: GeoPoint, b: GeoPoint) {
  const y = Math.sin(((b.lng - a.lng) * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180);
  const x =
    Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.cos(((b.lng - a.lng) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Builds a visually plausible path between two points: a few intermediate
 * waypoints with a gentle lateral offset ("street-like" bends). Purely for the
 * simulation — not real roads.
 */
export function syntheticPath(a: GeoPoint, b: GeoPoint, seed: number): GeoPoint[] {
  const pts: GeoPoint[] = [a];
  const steps = Math.max(2, Math.min(8, Math.round(haversineKm(a, b) / 1.5)));
  const dLat = b.lat - a.lat;
  const dLng = b.lng - a.lng;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const wobble = Math.sin((seed + i) * 1.7) * 0.12 * Math.sin(Math.PI * t);
    // Manhattan-ish: alternate favouring lat then lng movement.
    const bias = i % 2 === 0 ? 0.08 : -0.08;
    pts.push({ lat: a.lat + dLat * (t + bias * Math.sin(Math.PI * t)) - dLng * wobble, lng: a.lng + dLng * (t - bias * Math.sin(Math.PI * t)) + dLat * wobble });
  }
  pts.push(b);
  return pts;
}

export function pathLengthKm(path: GeoPoint[]) {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += haversineKm(path[i - 1], path[i]);
  return d;
}

/** Point at distance `km` along the path, plus the heading of that segment. */
export function pointAlong(path: GeoPoint[], km: number): { point: GeoPoint; heading: number; segment: number } {
  if (path.length === 1 || km <= 0) return { point: path[0], heading: path.length > 1 ? bearing(path[0], path[1]) : 0, segment: 0 };
  let remaining = km;
  for (let i = 1; i < path.length; i++) {
    const seg = haversineKm(path[i - 1], path[i]);
    if (remaining <= seg) {
      const t = seg ? remaining / seg : 0;
      return {
        point: { lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * t, lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * t },
        heading: bearing(path[i - 1], path[i]),
        segment: i - 1,
      };
    }
    remaining -= seg;
  }
  const last = path[path.length - 1];
  return { point: last, heading: bearing(path[path.length - 2], last), segment: path.length - 2 };
}

/**
 * Nearest-neighbour stop ordering from a start point. A simple demo heuristic —
 * it does NOT guarantee an optimal or drivable route.
 */
export function nearestNeighbourOrder<T extends { location: GeoPoint }>(start: GeoPoint, stops: T[]): T[] {
  const remaining = [...stops];
  const out: T[] = [];
  let cur = start;
  while (remaining.length) {
    let best = 0;
    let bestD = Infinity;
    remaining.forEach((s, i) => {
      const d = haversineKm(cur, s.location);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const [next] = remaining.splice(best, 1);
    out.push(next);
    cur = next.location;
  }
  return out;
}
