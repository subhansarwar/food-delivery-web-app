import type {
  DbState,
  InventoryBalance,
  InventoryMovement,
  MovementType,
  ProductBatch,
  StockCondition,
  StockLocation,
  StockTransfer,
  TransferType,
} from "@/types/domain";
import { toISODate } from "@/lib/dates";
import { audit, type Ctx, DomainError, findOrThrow, invariant, nextNumber } from "./context";

export const sameLocation = (a?: StockLocation, b?: StockLocation) => !!a && !!b && a.type === b.type && a.id === b.id;

export function locationName(db: DbState, loc: StockLocation) {
  if (loc.type === "warehouse") return db.warehouses.find((w) => w.id === loc.id)?.name ?? "Warehouse";
  const v = db.vehicles.find((x) => x.id === loc.id);
  return v ? `${v.name} (${v.registrationNumber})` : "Vehicle";
}

export function isBatchExpired(batch: Pick<ProductBatch, "expiresOn">, today: Date) {
  return batch.expiresOn < toISODate(today);
}

export function daysToExpiry(batch: Pick<ProductBatch, "expiresOn">, today: Date) {
  const ms = new Date(`${batch.expiresOn}T00:00:00`).getTime() - new Date(`${toISODate(today)}T00:00:00`).getTime();
  return Math.round(ms / 86_400_000);
}

function findBalance(db: DbState, batchId: string, location: StockLocation, condition: StockCondition) {
  return db.balances.find(
    (b) => b.batchId === batchId && b.condition === condition && sameLocation(b.location, location),
  );
}

function getOrCreateBalance(
  db: DbState,
  ctx: Ctx,
  productId: string,
  batchId: string,
  location: StockLocation,
  condition: StockCondition,
): InventoryBalance {
  let bal = findBalance(db, batchId, location, condition);
  if (!bal) {
    bal = {
      id: ctx.newId(),
      productId,
      batchId,
      location: { ...location },
      condition,
      quantity: 0,
      reserved: 0,
      updatedAt: ctx.now.toISOString(),
    };
    db.balances.push(bal);
  }
  return bal;
}

/** Saleable balances for a product at a location, ordered first-expiry-first-out. Excludes expired batches. */
let batchCache: { ref: ProductBatch[]; len: number; map: Map<string, ProductBatch> } | null = null;
/** Batch lookup cached per batches array (safe: batches are append-only within a command). */
export function batchMap(db: DbState) {
  if (!batchCache || batchCache.ref !== db.batches || batchCache.len !== db.batches.length) {
    batchCache = { ref: db.batches, len: db.batches.length, map: new Map(db.batches.map((b) => [b.id, b])) };
  }
  return batchCache.map;
}

export function fefoBalances(db: DbState, productId: string, location: StockLocation, today: Date) {
  const batches = batchMap(db);
  return db.balances
    .filter(
      (b) =>
        b.productId === productId &&
        b.condition === "saleable" &&
        sameLocation(b.location, location) &&
        b.quantity - b.reserved > 0 &&
        !isBatchExpired(batches.get(b.batchId)!, today),
    )
    .sort((a, b) => batches.get(a.batchId)!.expiresOn.localeCompare(batches.get(b.batchId)!.expiresOn));
}

/** Quantity that can be sold or transferred now (saleable, not reserved, not expired). */
export function availableQty(db: DbState, productId: string, location: StockLocation, today: Date) {
  return fefoBalances(db, productId, location, today).reduce((s, b) => s + b.quantity - b.reserved, 0);
}

export interface Allocation {
  batchId: string;
  quantity: number;
}

/** Plans which batches to draw from (FEFO). Throws when stock is insufficient. */
export function allocateFefo(
  db: DbState,
  productId: string,
  location: StockLocation,
  quantity: number,
  today: Date,
): Allocation[] {
  const out: Allocation[] = [];
  let remaining = quantity;
  for (const bal of fefoBalances(db, productId, location, today)) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, bal.quantity - bal.reserved);
    out.push({ batchId: bal.batchId, quantity: take });
    remaining -= take;
  }
  if (remaining > 0) {
    const product = db.products.find((p) => p.id === productId);
    throw new DomainError(
      `Insufficient stock for ${product?.name ?? "product"} at ${locationName(db, location)}: requested ${quantity}, available ${quantity - remaining}`,
      "insufficient_stock",
    );
  }
  return out;
}

export interface MoveInput {
  txnId: string;
  type: MovementType;
  productId: string;
  batchId: string;
  quantity: number;
  from?: StockLocation & { condition: StockCondition };
  to?: StockLocation & { condition: StockCondition };
  referenceType?: InventoryMovement["referenceType"];
  referenceId?: string;
  note?: string;
  /** Allow consuming reserved quantity (used when fulfilling the reservation itself). */
  consumeReserved?: boolean;
}

/**
 * The single primitive that changes stock. Decrements the source balance,
 * increments the destination balance and appends a ledger row. Rejects
 * non-integer/zero quantities and anything that would make a balance negative
 * or dip into reserved stock.
 */
export function moveStock(db: DbState, ctx: Ctx, input: MoveInput): InventoryMovement {
  invariant(Number.isInteger(input.quantity) && input.quantity > 0, "Quantity must be a positive whole number", "invalid_quantity");
  invariant(input.from || input.to, "A movement needs a source or destination");
  const batch = findOrThrow(db.batches, input.batchId, "Batch");
  invariant(batch.productId === input.productId, "Batch does not belong to product");

  if (input.from) {
    const src = findBalance(db, input.batchId, input.from, input.from.condition);
    const free = src ? src.quantity - (input.consumeReserved ? 0 : src.reserved) : 0;
    if (!src || free < input.quantity) {
      throw new DomainError(
        `Not enough ${input.from.condition} stock of batch ${batch.batchNumber} at ${locationName(db, input.from)} (available ${Math.max(free, 0)}, requested ${input.quantity})`,
        "insufficient_stock",
      );
    }
    src.quantity -= input.quantity;
    if (input.consumeReserved) src.reserved = Math.max(0, src.reserved - input.quantity);
    src.updatedAt = ctx.now.toISOString();
  }
  if (input.to) {
    const dst = getOrCreateBalance(db, ctx, input.productId, input.batchId, input.to, input.to.condition);
    dst.quantity += input.quantity;
    dst.updatedAt = ctx.now.toISOString();
  }
  const movement: InventoryMovement = {
    id: ctx.newId(),
    txnId: input.txnId,
    type: input.type,
    productId: input.productId,
    batchId: input.batchId,
    quantity: input.quantity,
    from: input.from ? { ...input.from } : undefined,
    to: input.to ? { ...input.to } : undefined,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    unitCost: batch.unitCost,
    note: input.note,
    createdBy: ctx.actor,
    createdAt: ctx.now.toISOString(),
  };
  db.movements.push(movement);
  return movement;
}

/** Reserve saleable stock for a confirmed pre-order (no quantity leaves the location yet). */
export function reserveStock(db: DbState, ctx: Ctx, productId: string, location: StockLocation, quantity: number, today: Date) {
  const allocations = allocateFefo(db, productId, location, quantity, today);
  for (const a of allocations) {
    const bal = findBalance(db, a.batchId, location, "saleable")!;
    bal.reserved += a.quantity;
    bal.updatedAt = ctx.now.toISOString();
  }
  return allocations;
}

export function releaseReservation(db: DbState, ctx: Ctx, location: StockLocation, allocations: Allocation[]) {
  for (const a of allocations) {
    const bal = findBalance(db, a.batchId, location, "saleable");
    if (bal) {
      bal.reserved = Math.max(0, bal.reserved - a.quantity);
      bal.updatedAt = ctx.now.toISOString();
    }
  }
}

// ---------------------------------------------------------------- Receiving

export interface ReceiveItem {
  productId: string;
  batchNumber: string;
  manufacturedOn: string;
  expiresOn: string;
  quantity: number;
  unitCost: number;
  supplier?: string;
}

export function receiveStock(
  db: DbState,
  ctx: Ctx,
  input: { warehouseId: string; items: ReceiveItem[]; note?: string; referenceType?: InventoryMovement["referenceType"] },
) {
  findOrThrow(db.warehouses, input.warehouseId, "Warehouse");
  invariant(input.items.length > 0, "Add at least one product to receive");
  const txnId = ctx.newId();
  const created: ProductBatch[] = [];
  for (const item of input.items) {
    const product = findOrThrow(db.products, item.productId, "Product");
    invariant(item.expiresOn > item.manufacturedOn, `Expiry must be after manufacturing date (${product.name})`);
    let batch = db.batches.find((b) => b.productId === item.productId && b.batchNumber === item.batchNumber);
    if (!batch) {
      batch = {
        id: ctx.newId(),
        productId: item.productId,
        batchNumber: item.batchNumber,
        manufacturedOn: item.manufacturedOn,
        expiresOn: item.expiresOn,
        receivedAt: ctx.now.toISOString(),
        supplier: item.supplier ?? product.supplier,
        unitCost: item.unitCost,
      };
      db.batches.push(batch);
      created.push(batch);
    }
    moveStock(db, ctx, {
      txnId,
      type: "stock_received",
      productId: item.productId,
      batchId: batch.id,
      quantity: item.quantity,
      to: { type: "warehouse", id: input.warehouseId, condition: "saleable" },
      referenceType: input.referenceType ?? "manual",
      note: input.note,
    });
  }
  audit(db, ctx, { txnId, action: "stock.received", entityType: "warehouse", entityId: input.warehouseId, summary: `Received ${input.items.length} line(s)` });
  return { txnId, batches: created };
}

// ---------------------------------------------------------------- Transfers

export interface TransferInput {
  type: TransferType;
  from: StockLocation;
  to: StockLocation;
  /** batchId optional — when omitted the quantity is allocated FEFO. */
  items: { productId: string; batchId?: string; quantity: number }[];
  note?: string;
}

const TRANSFER_RULES: Record<TransferType, { from: StockLocation["type"]; to: StockLocation["type"] }> = {
  van_loading: { from: "warehouse", to: "vehicle" },
  van_unloading: { from: "vehicle", to: "warehouse" },
  warehouse_transfer: { from: "warehouse", to: "warehouse" },
};

/**
 * Warehouse → van loading, van → warehouse returns and warehouse transfers.
 * Validates the route, quantities, batch expiry and available stock for every
 * line before anything is written; then moves stock and records the transfer.
 */
export function transferStock(db: DbState, ctx: Ctx, input: TransferInput): StockTransfer {
  const rule = TRANSFER_RULES[input.type];
  invariant(input.from.type === rule.from && input.to.type === rule.to, `Invalid ${input.type.replace("_", " ")}: expected ${rule.from} → ${rule.to}`, "invalid_transfer");
  invariant(!sameLocation(input.from, input.to), "Source and destination must differ", "invalid_transfer");
  invariant(input.items.length > 0, "Add at least one product line", "invalid_transfer");
  if (input.to.type === "vehicle") {
    const v = findOrThrow(db.vehicles, input.to.id, "Vehicle");
    invariant(v.active, `${v.name} is deactivated and cannot receive stock`, "invalid_transfer");
  } else findOrThrow(db.warehouses, input.to.id, "Warehouse");
  if (input.from.type === "vehicle") findOrThrow(db.vehicles, input.from.id, "Vehicle");
  else findOrThrow(db.warehouses, input.from.id, "Warehouse");

  const today = ctx.now;
  // Plan every line first so a failure leaves no partial transfer.
  const planned: { productId: string; batchId: string; quantity: number }[] = [];
  const requestedByBatch = new Map<string, number>();
  for (const line of input.items) {
    invariant(Number.isInteger(line.quantity) && line.quantity > 0, "Quantities must be positive whole numbers", "invalid_quantity");
    const product = findOrThrow(db.products, line.productId, "Product");
    if (line.batchId) {
      const batch = findOrThrow(db.batches, line.batchId, "Batch");
      invariant(batch.productId === product.id, "Batch does not belong to product");
      invariant(!isBatchExpired(batch, today), `Batch ${batch.batchNumber} of ${product.name} is expired and cannot be transferred as saleable stock`, "expired_batch");
      const bal = findBalance(db, batch.id, input.from, "saleable");
      const already = requestedByBatch.get(batch.id) ?? 0;
      const free = bal ? bal.quantity - bal.reserved - already : 0;
      invariant(free >= line.quantity, `Insufficient ${product.name} in batch ${batch.batchNumber} at ${locationName(db, input.from)} (available ${Math.max(free, 0)}, requested ${line.quantity})`, "insufficient_stock");
      requestedByBatch.set(batch.id, already + line.quantity);
      planned.push({ productId: product.id, batchId: batch.id, quantity: line.quantity });
    } else {
      for (const a of allocateFefo(db, product.id, input.from, line.quantity, today)) {
        planned.push({ productId: product.id, ...a });
      }
    }
  }

  const txnId = ctx.newId();
  const transfer: StockTransfer = {
    id: ctx.newId(),
    number: nextNumber(db, "transfer"),
    txnId,
    type: input.type,
    from: { ...input.from },
    to: { ...input.to },
    items: planned,
    note: input.note,
    createdBy: ctx.actor,
    createdAt: ctx.now.toISOString(),
  };
  for (const p of planned) {
    moveStock(db, ctx, {
      txnId,
      type: input.type,
      productId: p.productId,
      batchId: p.batchId,
      quantity: p.quantity,
      from: { ...input.from, condition: "saleable" },
      to: { ...input.to, condition: "saleable" },
      referenceType: "stock_transfer",
      referenceId: transfer.id,
      note: input.note,
    });
  }
  db.transfers.push(transfer);
  audit(db, ctx, {
    txnId,
    action: `stock.${input.type}`,
    entityType: "stock_transfer",
    entityId: transfer.id,
    summary: `${transfer.number}: ${locationName(db, input.from)} → ${locationName(db, input.to)} (${planned.reduce((s, p) => s + p.quantity, 0)} units)`,
  });
  return transfer;
}

// ---------------------------------------------------------------- Damage, expiry, adjustments

export function recordDamage(
  db: DbState,
  ctx: Ctx,
  input: { location: StockLocation; productId: string; batchId: string; quantity: number; note?: string },
) {
  const txnId = ctx.newId();
  const m = moveStock(db, ctx, {
    txnId,
    type: "damaged",
    productId: input.productId,
    batchId: input.batchId,
    quantity: input.quantity,
    from: { ...input.location, condition: "saleable" },
    to: { ...input.location, condition: "damaged" },
    referenceType: "manual",
    note: input.note,
  });
  audit(db, ctx, { txnId, action: "stock.damaged", entityType: "product", entityId: input.productId, summary: `${input.quantity} unit(s) marked damaged at ${locationName(db, input.location)}` });
  return m;
}

/** Moves every saleable balance of an expired batch into the `expired` bucket. Idempotent. */
export function sweepExpired(db: DbState, ctx: Ctx) {
  const txnId = ctx.newId();
  let moved = 0;
  const expired = new Set(db.batches.filter((b) => isBatchExpired(b, ctx.now)).map((b) => b.id));
  for (const bal of [...db.balances]) {
    if (bal.condition !== "saleable" || bal.quantity <= 0 || !expired.has(bal.batchId)) continue;
    const qty = bal.quantity - bal.reserved;
    if (qty <= 0) continue;
    moveStock(db, ctx, {
      txnId,
      type: "expired",
      productId: bal.productId,
      batchId: bal.batchId,
      quantity: qty,
      from: { ...bal.location, condition: "saleable" },
      to: { ...bal.location, condition: "expired" },
      referenceType: "manual",
      note: "Automatic expiry sweep",
    });
    moved += qty;
  }
  if (moved > 0) audit(db, ctx, { txnId, action: "stock.expiry_sweep", entityType: "inventory", entityId: txnId, summary: `${moved} unit(s) moved to expired stock` });
  return moved;
}

export function adjustStock(
  db: DbState,
  ctx: Ctx,
  input: { location: StockLocation; productId: string; batchId: string; delta: number; condition?: StockCondition; reason: string; txnId?: string; referenceType?: InventoryMovement["referenceType"]; referenceId?: string },
) {
  invariant(input.delta !== 0 && Number.isInteger(input.delta), "Adjustment must be a non-zero whole number", "invalid_quantity");
  invariant(input.reason.trim().length > 2, "A reason is required for stock adjustments");
  const condition = input.condition ?? "saleable";
  const txnId = input.txnId ?? ctx.newId();
  const m = moveStock(db, ctx, {
    txnId,
    type: "adjustment",
    productId: input.productId,
    batchId: input.batchId,
    quantity: Math.abs(input.delta),
    from: input.delta < 0 ? { ...input.location, condition } : undefined,
    to: input.delta > 0 ? { ...input.location, condition } : undefined,
    referenceType: input.referenceType ?? "manual",
    referenceId: input.referenceId,
    note: input.reason,
  });
  audit(db, ctx, { txnId, action: "stock.adjusted", entityType: "product", entityId: input.productId, summary: `${input.delta > 0 ? "+" : ""}${input.delta} at ${locationName(db, input.location)}: ${input.reason}` });
  return m;
}

/** Write off damaged/expired stock (it leaves the books entirely). */
export function writeOffStock(
  db: DbState,
  ctx: Ctx,
  input: { location: StockLocation; productId: string; batchId: string; quantity: number; condition: "damaged" | "expired"; note?: string },
) {
  const txnId = ctx.newId();
  moveStock(db, ctx, {
    txnId,
    type: "stock_issued",
    productId: input.productId,
    batchId: input.batchId,
    quantity: input.quantity,
    from: { ...input.location, condition: input.condition },
    referenceType: "manual",
    note: input.note ?? `Write-off of ${input.condition} stock`,
  });
  audit(db, ctx, { txnId, action: "stock.written_off", entityType: "product", entityId: input.productId, summary: `${input.quantity} ${input.condition} unit(s) written off` });
}

// ---------------------------------------------------------------- Read models

export interface StockSummary {
  productId: string;
  saleable: number;
  reserved: number;
  available: number;
  damaged: number;
  expired: number;
  expiringSoon: number;
  value: number;
}

/** Aggregates balances per product for one location (or all locations of a type). */
export function stockByProduct(
  db: DbState,
  filter: { location?: StockLocation; locationType?: StockLocation["type"] },
  today: Date,
  expiringWithinDays = 30,
) {
  const batches = new Map(db.batches.map((b) => [b.id, b]));
  const out = new Map<string, StockSummary>();
  for (const bal of db.balances) {
    if (filter.location && !sameLocation(bal.location, filter.location)) continue;
    if (filter.locationType && bal.location.type !== filter.locationType) continue;
    if (bal.quantity === 0) continue;
    const s = out.get(bal.productId) ?? {
      productId: bal.productId,
      saleable: 0,
      reserved: 0,
      available: 0,
      damaged: 0,
      expired: 0,
      expiringSoon: 0,
      value: 0,
    };
    const batch = batches.get(bal.batchId)!;
    const expired = isBatchExpired(batch, today);
    if (bal.condition === "saleable" && !expired) {
      s.saleable += bal.quantity;
      s.reserved += bal.reserved;
      s.available += bal.quantity - bal.reserved;
      if (daysToExpiry(batch, today) <= expiringWithinDays) s.expiringSoon += bal.quantity;
      s.value += bal.quantity * batch.unitCost;
    } else if (bal.condition === "damaged" || bal.condition === "quarantine") {
      s.damaged += bal.quantity;
    } else {
      s.expired += bal.quantity;
    }
    out.set(bal.productId, s);
  }
  return out;
}

/** Net saleable quantity at a location before a moment, reconstructed from the movement ledger. */
export function ledgerQtyAt(db: DbState, location: StockLocation, productId: string, before: Date) {
  const cutoff = before.toISOString();
  let qty = 0;
  for (const m of db.movements) {
    if (m.productId !== productId || m.createdAt >= cutoff) continue;
    if (m.to && m.to.condition === "saleable" && sameLocation(m.to, location)) qty += m.quantity;
    if (m.from && m.from.condition === "saleable" && sameLocation(m.from, location)) qty -= m.quantity;
  }
  return qty;
}
