"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Map as MapIcon, WifiOff } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { FleetMapProps } from "./map-types";
import SchematicMap from "./schematic-map";

const LeafletMap = dynamic(() => import("./leaflet-map"), {
  ssr: false,
  loading: () => <Skeleton className="size-full rounded-none" />,
});

/**
 * Map with automatic offline fallback. Starts on OpenStreetMap tiles; if the
 * browser is offline or tiles fail to load it switches to the schematic map.
 */
export function FleetMap(props: FleetMapProps & { showModeToggle?: boolean }) {
  const { mode = "auto", showModeToggle = true, height = 480, className } = props;
  const [current, setCurrent] = useState<"tiles" | "schematic">(mode === "schematic" ? "schematic" : "tiles");
  const [fellBack, setFellBack] = useState(false);

  useEffect(() => {
    if (mode !== "auto") return;
    const off = () => {
      setCurrent("schematic");
      setFellBack(true);
    };
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const id = setTimeout(off, 0);
      return () => clearTimeout(id);
    }
    window.addEventListener("offline", off);
    return () => window.removeEventListener("offline", off);
  }, [mode]);

  const onFallback = useCallback(() => {
    setCurrent("schematic");
    setFellBack(true);
  }, []);

  return (
    <div className={cn("relative isolate overflow-hidden", className)} style={{ height }}>
      {current === "tiles" ? <LeafletMap {...props} height={height} onModeFallback={mode === "auto" ? onFallback : undefined} /> : <SchematicMap {...props} height={height} />}
      {showModeToggle && (
        <div className="absolute top-3 right-3 z-[500] flex items-center gap-1 rounded-lg border bg-card/95 p-0.5 text-xs shadow-sm">
          <button
            type="button"
            onClick={() => setCurrent("tiles")}
            className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1", current === "tiles" ? "bg-muted font-medium" : "text-muted-foreground")}
          >
            <MapIcon className="size-3" /> Street map
          </button>
          <button
            type="button"
            onClick={() => setCurrent("schematic")}
            className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1", current === "schematic" ? "bg-muted font-medium" : "text-muted-foreground")}
          >
            <WifiOff className="size-3" /> Offline view
          </button>
        </div>
      )}
      {fellBack && current === "schematic" && (
        <div className="absolute bottom-3 left-3 z-[500] rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800 shadow-sm ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200">
          Map tiles unavailable — showing offline view
        </div>
      )}
    </div>
  );
}
