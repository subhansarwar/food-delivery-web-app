import type { AuditEntry, DbState } from "@/types/domain";
import { docNumber, uuid } from "@/lib/ids";

/**
 * Execution context for a business command. In the browser demo `now` is the
 * wall clock and ids are random; the seed generator injects a simulated clock
 * and deterministic ids so it can replay 30 days of history through the same
 * code paths the UI uses.
 */
export interface Ctx {
  now: Date;
  actor: string;
  newId: () => string;
}

export function liveCtx(actor: string): Ctx {
  return { now: new Date(), actor, newId: uuid };
}

/** A rule violation that must abort the whole command (nothing is written). */
export class DomainError extends Error {
  constructor(message: string, public readonly code = "rule_violation") {
    super(message);
    this.name = "DomainError";
  }
}

export function invariant(condition: unknown, message: string, code?: string): asserts condition {
  if (!condition) throw new DomainError(message, code);
}

export type NumberKey = "order" | "invoice" | "receipt" | "delivery" | "return" | "transfer" | "settlement" | "route" | "customer" | "product" | "vehicle" | "employee";

const PREFIX: Record<NumberKey, (db: DbState) => string> = {
  order: (db) => db.settings.numbering.orderPrefix,
  invoice: (db) => db.settings.numbering.invoicePrefix,
  receipt: (db) => db.settings.numbering.receiptPrefix,
  delivery: (db) => db.settings.numbering.deliveryPrefix,
  return: (db) => db.settings.numbering.returnPrefix,
  transfer: (db) => db.settings.numbering.transferPrefix,
  settlement: (db) => db.settings.numbering.settlementPrefix,
  route: (db) => db.settings.numbering.routePrefix,
  customer: () => "CUS-",
  product: () => "PRD-",
  vehicle: () => "VAN-",
  employee: () => "EMP-",
};

/** Allocates the next running number for a document type (mutates settings). */
export function nextNumber(db: DbState, key: NumberKey, width = 6): string {
  const next = db.settings.numbering.next[key] ?? 1;
  db.settings.numbering.next[key] = next + 1;
  return docNumber(PREFIX[key](db), next, key === "customer" || key === "product" || key === "employee" || key === "vehicle" ? 4 : width);
}

export function audit(
  db: DbState,
  ctx: Ctx,
  entry: Omit<AuditEntry, "id" | "at" | "actor">,
) {
  db.audit.push({ ...entry, id: ctx.newId(), at: ctx.now.toISOString(), actor: ctx.actor });
  // Keep the browser snapshot bounded; production stores the full audit trail server-side.
  if (db.audit.length > 1500) db.audit.splice(0, db.audit.length - 1500);
}

export function findOrThrow<T extends { id: string }>(items: T[], id: string | undefined, label: string): T {
  const item = id ? items.find((x) => x.id === id) : undefined;
  if (!item) throw new DomainError(`${label} not found`, "not_found");
  return item;
}
