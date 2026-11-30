"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * Thin wrapper over the Base UI select with an options array. Use `"all"` or
 * `""` style sentinel values for "no filter"; `allowEmpty` adds a clear option.
 */
export function AppSelect({
  value,
  onChange,
  options,
  placeholder = "Select…",
  className,
  triggerClassName,
  allowEmpty,
  emptyLabel = "None",
  disabled,
  size = "default",
  id,
  invalid,
  "aria-label": ariaLabel,
}: {
  value: string | undefined;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
  triggerClassName?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  size?: "sm" | "default";
  id?: string;
  invalid?: boolean;
  "aria-label"?: string;
}) {
  const all = allowEmpty ? [{ value: "__none__", label: emptyLabel }, ...options] : options;
  const items = all.map((o) => ({ value: o.value, label: o.label }));
  return (
    <div className={className}>
      <Select
        items={items}
        value={value ? value : allowEmpty ? "__none__" : null}
        onValueChange={(v) => onChange(v === "__none__" || v === null ? "" : String(v))}
        disabled={disabled}
      >
        <SelectTrigger id={id} size={size} aria-label={ariaLabel} aria-invalid={invalid || undefined} className={cn("w-full min-w-0", triggerClassName)}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className="max-h-72">
          {all.map((o) => (
            <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
              <span className="truncate">{o.label}</span>
              {o.hint && <span className="ml-auto pl-3 text-xs text-muted-foreground">{o.hint}</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
