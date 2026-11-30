import { describe, expect, it } from "vitest";
import { calcLine, combineDiscountBps, sumLines } from "@/lib/domain/pricing";
import { applyBps, formatMoney, toMinor } from "@/lib/money";

const vat = { enabled: true, pricesIncludeTax: false };

describe("sales calculations", () => {
  it("computes subtotal, discount, VAT and total in integer fils", () => {
    const l = calcLine({ quantity: 3, unitPrice: 3975, discountBps: 1000, taxRateBps: 500 }, vat);
    expect(l).toEqual({ lineSubtotal: 11925, lineDiscount: 1193, lineTax: 537, lineTotal: 11269 });
    expect(Number.isInteger(l.lineTax)).toBe(true);
  });

  it("extracts VAT when prices include tax", () => {
    const l = calcLine({ quantity: 1, unitPrice: 10500, discountBps: 0, taxRateBps: 500 }, { enabled: true, pricesIncludeTax: true });
    expect(l.lineTotal).toBe(10500);
    expect(l.lineTax).toBe(500);
  });

  it("skips tax when disabled", () => {
    expect(calcLine({ quantity: 2, unitPrice: 1000, discountBps: 0, taxRateBps: 500 }, { enabled: false, pricesIncludeTax: false }).lineTax).toBe(0);
  });

  it("rejects non-integer or non-positive quantities", () => {
    expect(() => calcLine({ quantity: 0, unitPrice: 100, discountBps: 0, taxRateBps: 0 }, vat)).toThrow();
    expect(() => calcLine({ quantity: 1.5, unitPrice: 100, discountBps: 0, taxRateBps: 0 }, vat)).toThrow();
  });

  it("combines line and order discounts multiplicatively", () => {
    expect(combineDiscountBps(1000, 1000)).toBe(1900);
    expect(combineDiscountBps(0, 250)).toBe(250);
  });

  it("sums order totals", () => {
    const a = calcLine({ quantity: 1, unitPrice: 1000, discountBps: 0, taxRateBps: 500 }, vat);
    const b = calcLine({ quantity: 2, unitPrice: 500, discountBps: 0, taxRateBps: 500 }, vat);
    expect(sumLines([a, b])).toEqual({ subtotal: 2000, discountTotal: 0, taxTotal: 100, total: 2100 });
  });

  it("handles money conversion and rounding", () => {
    expect(toMinor(12.345)).toBe(1235);
    expect(applyBps(999, 500)).toBe(50);
    expect(formatMoney(123456)).toBe("AED 1,234.56");
  });
});
