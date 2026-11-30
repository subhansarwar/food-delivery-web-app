import type { CurrencyCode, Minor } from "@/types/domain";

/** Minor units per major unit. All supported currencies use 2 decimals except OMR (3). */
export const MINOR_FACTOR: Record<CurrencyCode, number> = { AED: 100, SAR: 100, USD: 100, OMR: 1000 };

export function toMinor(major: number, currency: CurrencyCode = "AED"): Minor {
  return Math.round(major * MINOR_FACTOR[currency]);
}

export function fromMinor(minor: Minor, currency: CurrencyCode = "AED"): number {
  return minor / MINOR_FACTOR[currency];
}

/** Rounds half away from zero to an integer number of minor units. */
export function roundMinor(value: number): Minor {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Applies a basis-point rate to an amount, rounding to whole minor units. */
export function applyBps(amount: Minor, bps: number): Minor {
  return roundMinor((amount * bps) / 10000);
}

export function formatMoney(
  minor: Minor,
  opts: { currency?: CurrencyCode; locale?: string; compact?: boolean; showCode?: boolean } = {},
): string {
  const currency = opts.currency ?? "AED";
  const value = fromMinor(minor + 0, currency); // normalise -0
  if (opts.compact) {
    const abs = Math.abs(value);
    const sign = value < 0 ? "-" : "";
    const code = opts.showCode === false ? "" : `${currency} `;
    if (abs >= 1_000_000) return `${sign}${code}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${sign}${code}${(abs / 1_000).toFixed(1)}K`;
  }
  const digits = currency === "OMR" ? 3 : 2;
  const formatted = new Intl.NumberFormat(opts.locale ?? "en-AE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return opts.showCode === false ? formatted : `${currency} ${formatted}`;
}

export function formatNumber(n: number, digits = 0) {
  return new Intl.NumberFormat("en-AE", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
}

export function formatPercent(ratio: number, digits = 1) {
  if (!Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function bpsToPercent(bps: number) {
  return bps / 100;
}
