"use client";

import { CalendarRange } from "lucide-react";
import { Input } from "@/components/ui/input";
import { type DateRange, presetRange, RANGE_PRESETS, type RangePreset, toISODate } from "@/lib/dates";
import { AppSelect } from "./app-select";
import { endOfDay, startOfDay } from "date-fns";

export interface RangeValue {
  preset: RangePreset;
  range: DateRange;
}

export function rangeFromPreset(preset: RangePreset): RangeValue {
  return { preset, range: presetRange(preset) };
}

export function DateRangeFilter({ value, onChange }: { value: RangeValue; onChange: (v: RangeValue) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <CalendarRange className="size-4 text-muted-foreground" />
        <AppSelect
          aria-label="Date range"
          size="sm"
          className="w-40"
          value={value.preset}
          onChange={(p) => {
            const preset = p as RangePreset;
            onChange(preset === "custom" ? { preset, range: value.range } : rangeFromPreset(preset));
          }}
          options={RANGE_PRESETS}
        />
      </div>
      {value.preset === "custom" && (
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="From date"
            className="h-7 w-36"
            value={toISODate(value.range.from)}
            max={toISODate(value.range.to)}
            onChange={(e) => e.target.value && onChange({ preset: "custom", range: { from: startOfDay(new Date(`${e.target.value}T00:00:00`)), to: value.range.to } })}
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To date"
            className="h-7 w-36"
            value={toISODate(value.range.to)}
            min={toISODate(value.range.from)}
            onChange={(e) => e.target.value && onChange({ preset: "custom", range: { from: value.range.from, to: endOfDay(new Date(`${e.target.value}T00:00:00`)) } })}
          />
        </div>
      )}
    </div>
  );
}
