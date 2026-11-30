import type { Minor, PriceTier, Product } from "@/types/domain";
import { applyBps, roundMinor } from "@/lib/money";

export interface LineInput {
  quantity: number;
  unitPrice: Minor;
  /** Line discount in basis points. */
  discountBps: number;
  taxRateBps: number;
}

export interface LineAmounts {
  lineSubtotal: Minor;
  lineDiscount: Minor;
  lineTax: Minor;
  lineTotal: Minor;
}

export interface TaxOptions {
  enabled: boolean;
  /** When true, unit prices already include tax and the tax is extracted. */
  pricesIncludeTax: boolean;
}

/** Combines a line discount and an order-level discount multiplicatively. */
export function combineDiscountBps(lineBps: number, orderBps: number) {
  return Math.round(lineBps + orderBps - (lineBps * orderBps) / 10000);
}

/**
 * Line maths, all in integer minor units:
 *   subtotal = qty × unit price
 *   discount = subtotal × discount%
 *   tax      = (subtotal − discount) × rate   (or extracted when prices include tax)
 *   total    = subtotal − discount + tax       (or subtotal − discount when inclusive)
 */
export function calcLine(input: LineInput, tax: TaxOptions): LineAmounts {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("Quantity must be a positive whole number");
  }
  const lineSubtotal = input.quantity * input.unitPrice;
  const lineDiscount = applyBps(lineSubtotal, Math.min(Math.max(input.discountBps, 0), 10000));
  const taxable = lineSubtotal - lineDiscount;
  if (!tax.enabled || input.taxRateBps === 0) {
    return { lineSubtotal, lineDiscount, lineTax: 0, lineTotal: taxable };
  }
  if (tax.pricesIncludeTax) {
    const net = roundMinor((taxable * 10000) / (10000 + input.taxRateBps));
    return { lineSubtotal, lineDiscount, lineTax: taxable - net, lineTotal: taxable };
  }
  const lineTax = applyBps(taxable, input.taxRateBps);
  return { lineSubtotal, lineDiscount, lineTax, lineTotal: taxable + lineTax };
}

export interface Totals {
  subtotal: Minor;
  discountTotal: Minor;
  taxTotal: Minor;
  total: Minor;
}

export function sumLines(lines: LineAmounts[]): Totals {
  return lines.reduce<Totals>(
    (acc, l) => ({
      subtotal: acc.subtotal + l.lineSubtotal,
      discountTotal: acc.discountTotal + l.lineDiscount,
      taxTotal: acc.taxTotal + l.lineTax,
      total: acc.total + l.lineTotal,
    }),
    { subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0 },
  );
}

/** Net revenue (excluding tax) of a set of totals. */
export function netOf(t: { total: Minor; taxTotal: Minor }) {
  return t.total - t.taxTotal;
}

export function unitPriceFor(product: Product, tier: PriceTier): Minor {
  return tier === "wholesale" ? product.wholesalePrice : product.retailPrice;
}

/** Gross margin ratio of a product at a price tier, based on purchase price. */
export function productMargin(product: Product, tier: PriceTier = "retail") {
  const price = unitPriceFor(product, tier);
  return price > 0 ? (price - product.purchasePrice) / price : 0;
}
