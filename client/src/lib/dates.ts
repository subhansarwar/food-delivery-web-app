import {
  addDays,
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  format,
  formatDistanceToNowStrict,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  subDays,
} from "date-fns";
import type { ISODate, ISODateTime } from "@/types/domain";

/** Local calendar date as YYYY-MM-DD. */
export function toISODate(d: Date): ISODate {
  return format(d, "yyyy-MM-dd");
}

export function parseDate(value: string | Date | undefined | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isValid(value) ? value : null;
  const d = parseISO(value);
  return isValid(d) ? d : null;
}

export function fmtDate(value?: string | Date | null) {
  const d = parseDate(value ?? null);
  return d ? format(d, "dd MMM yyyy") : "—";
}

export function fmtDateTime(value?: string | Date | null) {
  const d = parseDate(value ?? null);
  return d ? format(d, "dd MMM yyyy, HH:mm") : "—";
}

export function fmtTime(value?: string | Date | null) {
  const d = parseDate(value ?? null);
  return d ? format(d, "HH:mm") : "—";
}

export function fmtRelative(value?: string | Date | null) {
  const d = parseDate(value ?? null);
  return d ? `${formatDistanceToNowStrict(d)} ago` : "—";
}

export function daysBetween(fromISO: string, to: Date) {
  const d = parseDate(fromISO);
  return d ? differenceInCalendarDays(to, d) : 0;
}

export interface DateRange {
  from: Date;
  to: Date;
}

export type RangePreset = "today" | "yesterday" | "7d" | "30d" | "mtd" | "last_month" | "custom";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "mtd", label: "Month to date" },
  { value: "last_month", label: "Last month" },
  { value: "custom", label: "Custom range" },
];

export function presetRange(preset: RangePreset, now = new Date()): DateRange {
  switch (preset) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "yesterday": {
      const y = subDays(now, 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    case "7d":
      return { from: startOfDay(subDays(now, 6)), to: endOfDay(now) };
    case "mtd":
      return { from: startOfMonth(now), to: endOfDay(now) };
    case "last_month": {
      const prev = subDays(startOfMonth(now), 1);
      return { from: startOfMonth(prev), to: endOfMonth(prev) };
    }
    case "30d":
    default:
      return { from: startOfDay(subDays(now, 29)), to: endOfDay(now) };
  }
}

export function inRange(value: string | undefined, range: DateRange) {
  if (!value) return false;
  const d = parseDate(value);
  return !!d && d >= range.from && d <= range.to;
}

/** Previous period of equal length, for period-over-period deltas. */
export function previousRange(range: DateRange): DateRange {
  const days = differenceInCalendarDays(range.to, range.from) + 1;
  return { from: subDays(range.from, days), to: subDays(range.to, days) };
}

export function eachDay(range: DateRange): Date[] {
  const out: Date[] = [];
  for (let d = startOfDay(range.from); d <= range.to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function nowISO(): ISODateTime {
  return new Date().toISOString();
}
