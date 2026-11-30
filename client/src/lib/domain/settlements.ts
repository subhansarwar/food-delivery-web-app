import { endOfDay, startOfDay } from "date-fns";
import type { DbState, Settlement, SettlementStockLine, StockLocation } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { audit, type Ctx, findOrThrow, invariant, nextNumber } from "./context";
import { adjustStock, fefoBalances, sameLocation } from "./inventory";

export interface SettlementFigures {
  stock: SettlementStockLine[];
  totalSales: number;
  cashSales: number;
  creditSales: number;
  paymentsCollected: number;
  cashCollected: number;
  cashRefunds: number;
  expectedCash: number;
}

/**
 * Reconstructs a van's day from the ledger:
 *   expected closing = opening + loaded + returned(saleable) − sold − unloaded − damaged ± adjustments
 *   expected cash    = cash collected by the rep − cash refunds paid out
 * Sales figures come from non-cancelled orders sold from the van that day.
 */
export function computeSettlementFigures(db: DbState, input: { vehicleId: string; salesRepId: string; date: string }): SettlementFigures {
  const day = new Date(`${input.date}T12:00:00`);
  const from = startOfDay(day).toISOString();
  const to = endOfDay(day).toISOString();
  const van: StockLocation = { type: "vehicle", id: input.vehicleId };

  const lines = new Map<string, SettlementStockLine>();
  const line = (productId: string) => {
    let l = lines.get(productId);
    if (!l) {
      l = { productId, opening: 0, loaded: 0, sold: 0, returned: 0, unloaded: 0, damaged: 0, expectedClosing: 0, countedClosing: 0 };
      lines.set(productId, l);
    }
    return l;
  };

  for (const m of db.movements) {
    if (m.createdAt > to) continue;
    const intoVan = m.to && m.to.condition === "saleable" && sameLocation(m.to, van);
    const outOfVan = m.from && m.from.condition === "saleable" && sameLocation(m.from, van);
    if (!intoVan && !outOfVan) continue;
    const l = line(m.productId);
    if (m.createdAt < from) {
      l.opening += intoVan ? m.quantity : -m.quantity;
      continue;
    }
    switch (m.type) {
      case "van_loading":
        l.loaded += m.quantity;
        break;
      case "sale":
        l.sold += m.quantity;
        break;
      case "customer_return":
        l.returned += m.quantity;
        break;
      case "van_unloading":
        l.unloaded += m.quantity;
        break;
      case "damaged":
      case "expired":
        l.damaged += m.quantity;
        break;
      case "adjustment":
        // Adjustments shift the expected figure through the opening-equivalent bucket.
        l.loaded += intoVan ? m.quantity : 0;
        l.damaged += outOfVan ? m.quantity : 0;
        break;
    }
  }

  const stock = [...lines.values()]
    .map((l) => {
      const expectedClosing = l.opening + l.loaded + l.returned - l.sold - l.unloaded - l.damaged;
      return { ...l, expectedClosing, countedClosing: expectedClosing };
    })
    .filter((l) => l.opening || l.loaded || l.sold || l.returned || l.unloaded || l.damaged || l.expectedClosing);

  const orders = db.orders.filter(
    (o) =>
      o.vehicleId === input.vehicleId &&
      (o.status === "completed" || o.status === "confirmed") &&
      o.orderDate >= from &&
      o.orderDate <= to,
  );
  const totalSales = orders.reduce((s, o) => s + o.total, 0);
  const cashSales = orders.filter((o) => o.paymentMethod === "cash").reduce((s, o) => s + o.total, 0);
  const creditSales = orders.filter((o) => o.paymentMethod === "credit").reduce((s, o) => s + o.total, 0);

  const payments = db.payments.filter(
    (p) => p.status === "completed" && p.collectedBy === input.salesRepId && p.receivedAt >= from && p.receivedAt <= to,
  );
  const paymentsCollected = payments.reduce((s, p) => s + p.amount, 0);
  const cashCollected = payments.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0);
  const cashRefunds = db.returns
    .filter((r) => r.status === "approved" && r.vehicleId === input.vehicleId && (r.reviewedAt ?? "") >= from && (r.reviewedAt ?? "") <= to)
    .reduce((s, r) => s + r.refundAmount, 0);

  return {
    stock,
    totalSales,
    cashSales,
    creditSales,
    paymentsCollected,
    cashCollected,
    cashRefunds,
    expectedCash: cashCollected - cashRefunds,
  };
}

export function stockDiscrepancyUnits(stock: SettlementStockLine[]) {
  return stock.reduce((s, l) => s + Math.abs(l.countedClosing - l.expectedClosing), 0);
}

function applyFigures(s: Settlement, f: SettlementFigures, keepCounts: boolean) {
  const previous = new Map(s.stock.map((l) => [l.productId, l.countedClosing]));
  s.stock = f.stock.map((l) => ({ ...l, countedClosing: keepCounts && previous.has(l.productId) ? previous.get(l.productId)! : l.expectedClosing }));
  s.totalSales = f.totalSales;
  s.cashSales = f.cashSales;
  s.creditSales = f.creditSales;
  s.paymentsCollected = f.paymentsCollected;
  s.cashCollected = f.cashCollected;
  s.cashRefunds = f.cashRefunds;
  s.expectedCash = f.expectedCash;
  s.cashDiscrepancy = s.actualCash - s.expectedCash;
  s.stockDiscrepancyUnits = stockDiscrepancyUnits(s.stock);
}

/** Creates (or recalculates, if still a draft) the settlement for a rep's van and day. */
export function generateSettlement(
  db: DbState,
  ctx: Ctx,
  input: { vehicleId: string; salesRepId: string; date: string; actualCash?: number },
): Settlement {
  const vehicle = findOrThrow(db.vehicles, input.vehicleId, "Vehicle");
  findOrThrow(db.employees, input.salesRepId, "Sales representative");
  const existing = db.settlements.find((s) => s.vehicleId === vehicle.id && s.date === input.date && s.status !== "rejected");
  const figures = computeSettlementFigures(db, input);
  if (existing) {
    invariant(existing.status === "draft", `A ${existing.status.replace("_", " ")} settlement (${existing.number}) already exists for this van and date`, "duplicate");
    if (input.actualCash !== undefined) existing.actualCash = input.actualCash;
    applyFigures(existing, figures, true);
    existing.events.push({ at: ctx.now.toISOString(), by: ctx.actor, action: "recalculated" });
    existing.updatedAt = ctx.now.toISOString();
    return existing;
  }
  const s: Settlement = {
    id: ctx.newId(),
    number: nextNumber(db, "settlement"),
    salesRepId: input.salesRepId,
    vehicleId: vehicle.id,
    date: input.date,
    status: "draft",
    currency: db.settings.currency,
    stock: [],
    totalSales: 0,
    cashSales: 0,
    creditSales: 0,
    paymentsCollected: 0,
    cashCollected: 0,
    cashRefunds: 0,
    expectedCash: 0,
    actualCash: input.actualCash ?? figures.expectedCash,
    cashDiscrepancy: 0,
    stockDiscrepancyUnits: 0,
    events: [{ at: ctx.now.toISOString(), by: ctx.actor, action: "created" }],
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  applyFigures(s, figures, false);
  db.settlements.push(s);
  audit(db, ctx, { txnId: s.id, action: "settlement.created", entityType: "settlement", entityId: s.id, summary: `${s.number} for ${vehicle.name} on ${input.date}` });
  return s;
}

/** Rep declares the cash handed in and the physical van count. Allowed while draft or rejected. */
export function updateSettlementCounts(
  db: DbState,
  ctx: Ctx,
  settlementId: string,
  input: { actualCash: number; counted: Record<string, number> },
) {
  const s = findOrThrow(db.settlements, settlementId, "Settlement");
  invariant(s.status === "draft" || s.status === "rejected", "Only draft or rejected settlements can be edited", "invalid_state");
  invariant(Number.isInteger(input.actualCash) && input.actualCash >= 0, "Cash submitted must be zero or more");
  for (const l of s.stock) {
    const c = input.counted[l.productId];
    if (c !== undefined) {
      invariant(Number.isInteger(c) && c >= 0, "Counted quantities must be whole numbers ≥ 0");
      l.countedClosing = c;
    }
  }
  s.actualCash = input.actualCash;
  s.cashDiscrepancy = s.actualCash - s.expectedCash;
  s.stockDiscrepancyUnits = stockDiscrepancyUnits(s.stock);
  if (s.status === "rejected") s.status = "draft";
  s.events.push({ at: ctx.now.toISOString(), by: ctx.actor, action: "adjusted", text: `Cash ${formatMoney(input.actualCash)}; stock variance ${s.stockDiscrepancyUnits} unit(s)` });
  s.updatedAt = ctx.now.toISOString();
  return s;
}

function transition(db: DbState, ctx: Ctx, id: string, from: Settlement["status"][], to: Settlement["status"], action: Settlement["events"][number]["action"], text?: string) {
  const s = findOrThrow(db.settlements, id, "Settlement");
  invariant(from.includes(s.status), `Settlement is ${s.status.replace("_", " ")} — cannot ${action.replace("_", " ")}`, "invalid_transition");
  s.status = to;
  s.events.push({ at: ctx.now.toISOString(), by: ctx.actor, action, text });
  s.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: `settlement.${action}`, entityType: "settlement", entityId: s.id, summary: `${s.number} ${action.replace("_", " ")}${text ? `: ${text}` : ""}` });
  return s;
}

export const submitSettlement = (db: DbState, ctx: Ctx, id: string) => transition(db, ctx, id, ["draft"], "submitted", "submitted");
export const startSettlementReview = (db: DbState, ctx: Ctx, id: string) => transition(db, ctx, id, ["submitted"], "under_review", "review_started");

export function rejectSettlement(db: DbState, ctx: Ctx, id: string, comment: string) {
  invariant(comment.trim().length > 2, "A comment is required when rejecting");
  return transition(db, ctx, id, ["submitted", "under_review"], "rejected", "rejected", comment);
}

export function commentSettlement(db: DbState, ctx: Ctx, id: string, comment: string) {
  const s = findOrThrow(db.settlements, id, "Settlement");
  invariant(comment.trim().length > 0, "Comment is empty");
  s.events.push({ at: ctx.now.toISOString(), by: ctx.actor, action: "comment", text: comment.trim() });
  s.updatedAt = ctx.now.toISOString();
  return s;
}

/**
 * Approval books any counted-vs-expected stock variance as van stock
 * adjustments (so the system matches the physical count) and locks the record.
 */
export function approveSettlement(db: DbState, ctx: Ctx, id: string, comment?: string) {
  const s = findOrThrow(db.settlements, id, "Settlement");
  invariant(s.status === "submitted" || s.status === "under_review", "Only submitted settlements can be approved", "invalid_transition");
  const van: StockLocation = { type: "vehicle", id: s.vehicleId };
  const txnId = ctx.newId();
  for (const l of s.stock) {
    const delta = l.countedClosing - l.expectedClosing;
    if (delta === 0) continue;
    if (delta < 0) {
      // Shrinkage: remove from the earliest-expiring available batches.
      let remaining = -delta;
      for (const bal of fefoBalances(db, l.productId, van, ctx.now)) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, bal.quantity - bal.reserved);
        adjustStock(db, ctx, { location: van, productId: l.productId, batchId: bal.batchId, delta: -take, reason: `Settlement ${s.number} count variance`, txnId, referenceType: "settlement", referenceId: s.id });
        remaining -= take;
      }
    } else {
      const batch = [...db.batches].filter((b) => b.productId === l.productId).sort((a, b) => b.expiresOn.localeCompare(a.expiresOn))[0];
      if (batch) adjustStock(db, ctx, { location: van, productId: l.productId, batchId: batch.id, delta, reason: `Settlement ${s.number} count surplus`, txnId, referenceType: "settlement", referenceId: s.id });
    }
  }
  return transition(db, ctx, id, ["submitted", "under_review"], "approved", "approved", comment);
}
