import type { DbState } from "@/types/domain";
import { invoiceBalance } from "@/lib/domain/invoices";
import { openingBalanceOutstanding } from "@/lib/domain/payments";

export interface CustomerStats {
  totalSales: number;
  orders: number;
  outstanding: number;
  lastVisit?: string;
  lastOrder?: string;
}

/** One pass over orders/invoices/visits to build per-customer metrics. */
export function customerStats(db: DbState): Map<string, CustomerStats> {
  const map = new Map<string, CustomerStats>();
  const get = (id: string) => {
    let s = map.get(id);
    if (!s) {
      s = { totalSales: 0, orders: 0, outstanding: 0 };
      map.set(id, s);
    }
    return s;
  };
  for (const o of db.orders) {
    if (o.status !== "confirmed" && o.status !== "completed") continue;
    const s = get(o.customerId);
    s.totalSales += o.total;
    s.orders++;
    if (!s.lastOrder || o.orderDate > s.lastOrder) s.lastOrder = o.orderDate;
  }
  for (const i of db.invoices) {
    if (i.status === "cancelled" || i.status === "draft") continue;
    get(i.customerId).outstanding += invoiceBalance(i);
  }
  for (const c of db.customers) {
    const ob = openingBalanceOutstanding(db, c.id);
    if (ob) get(c.id).outstanding += ob;
  }
  for (const v of db.visits) {
    if (v.status !== "completed" || !v.checkInAt) continue;
    const s = get(v.customerId);
    if (!s.lastVisit || v.checkInAt > s.lastVisit) s.lastVisit = v.checkInAt;
  }
  return map;
}
