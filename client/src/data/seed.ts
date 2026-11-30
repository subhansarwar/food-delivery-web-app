import { addDays, addMinutes, format, getDaysInMonth, setHours, setMinutes, startOfDay, startOfMonth, subMinutes } from "date-fns";
import type {
  AppUser,
  Customer,
  CustomerCategory,
  DbState,
  Employee,
  OrderType,
  PaymentMethod,
  Product,
  ProductCategory,
  Route,
  SalesTarget,
  Vehicle,
} from "@/types/domain";
import { createRng } from "@/lib/ids";
import { toMinor } from "@/lib/money";
import { toISODate } from "@/lib/dates";
import { haversineKm, nearestNeighbourOrder } from "@/lib/geo";
import { type Ctx, DomainError } from "@/lib/domain/context";
import { availableQty, receiveStock, recordDamage, stockByProduct, sweepExpired, transferStock } from "@/lib/domain/inventory";
import { confirmOrder, createOrder, cancelOrder, type OrderLineInput } from "@/lib/domain/orders";
import { completeDelivery, failDelivery, returnDelivery, updateDeliveryStatus } from "@/lib/domain/deliveries";
import { invoiceBalance } from "@/lib/domain/invoices";
import { availableCredit, recordPayment } from "@/lib/domain/payments";
import { approveReturn, rejectReturn, returnableQty, submitReturn } from "@/lib/domain/returns";
import { approveSettlement, generateSettlement, rejectSettlement, startSettlementReview, submitSettlement, updateSettlementCounts } from "@/lib/domain/settlements";
import { createRoute, setStopStatus, stopsOf } from "@/lib/domain/routes";
import { netRevenue, salesInRange } from "@/lib/domain/analytics";
import { defaultSettings } from "./default-settings";
import {
  CATEGORY_SKU,
  CATEGORY_SUFFIX,
  FIRST_NAMES,
  LAST_NAMES,
  NAME_PREFIXES,
  PRODUCT_ROWS,
  REPS,
  STAFF,
  SUPPLIERS,
  TERRITORY_DEFS,
  VEHICLE_DEFS,
} from "./catalog";

export const SCHEMA_VERSION = 3;
const HISTORY_DAYS = 30;
const ROUTE_HISTORY_DAYS = 7;

export function emptyDb(now: Date): DbState {
  return {
    schemaVersion: SCHEMA_VERSION,
    seededAt: now.toISOString(),
    users: [],
    warehouses: [],
    territories: [],
    employees: [],
    vehicles: [],
    customers: [],
    products: [],
    batches: [],
    balances: [],
    movements: [],
    transfers: [],
    routes: [],
    routeStops: [],
    visits: [],
    orders: [],
    invoices: [],
    payments: [],
    deliveries: [],
    deliveryProofs: [],
    returns: [],
    settlements: [],
    targets: [],
    notifications: [],
    audit: [],
    settings: defaultSettings(),
  };
}

function ean13(rng: ReturnType<typeof createRng>) {
  let digits = "629";
  for (let i = 0; i < 9; i++) digits += rng.int(0, 9);
  const sum = digits.split("").reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return digits + ((10 - (sum % 10)) % 10);
}

function slug(name: string) {
  return name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
}

/**
 * Builds a relationally consistent demo database by replaying history through
 * the same domain commands the UI uses. Deterministic for a given `now` date.
 */
export function createSeed(now = new Date()): DbState {
  const rng = createRng(20261130);
  const db = emptyDb(now);
  const iso = now.toISOString();
  const ctx = (when: Date, actor = "System"): Ctx => ({ now: when, actor, newId: rng.uuid });
  const day = (offset: number) => startOfDay(addDays(now, offset));
  const at = (offset: number, h: number, m = 0) => setMinutes(setHours(day(offset), h), m);
  const past = (d: Date) => d.getTime() <= now.getTime();
  const tryRun = <T,>(fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof DomainError) return undefined;
      throw e;
    }
  };

  // ------------------------------------------------------------ Organisation
  db.warehouses.push(
    { id: rng.uuid(), code: "WH-DXB", name: "Dubai Central Warehouse", address: "Al Quoz Industrial Area 3, Dubai", emirate: "Dubai", location: { lat: 25.1365, lng: 55.2304 }, active: true, createdAt: iso, updatedAt: iso },
    { id: rng.uuid(), code: "WH-AUH", name: "Abu Dhabi Warehouse", address: "Mussafah Industrial M-12, Abu Dhabi", emirate: "Abu Dhabi", location: { lat: 24.352, lng: 54.501 }, active: true, createdAt: iso, updatedAt: iso },
  );
  const [whDxb, whAuh] = db.warehouses;

  for (const t of TERRITORY_DEFS) db.territories.push({ id: rng.uuid(), name: t.name, emirate: t.emirate, color: t.color });

  const repTerritory = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3];
  REPS.forEach((name, i) => {
    db.employees.push({
      id: rng.uuid(),
      code: `EMP-${String(i + 1).padStart(4, "0")}`,
      name,
      phone: `+971 5${rng.int(0, 8)} ${rng.int(100, 999)} ${rng.int(1000, 9999)}`,
      email: `${slug(name)}@pyrex-demo.example`,
      role: "sales_rep",
      territoryId: db.territories[repTerritory[i]].id,
      status: "active",
      joinedOn: toISODate(addDays(now, -rng.int(200, 1500))),
      createdAt: iso,
      updatedAt: iso,
    });
  });
  STAFF.forEach((s, i) => {
    db.employees.push({
      id: rng.uuid(),
      code: `EMP-${String(REPS.length + i + 1).padStart(4, "0")}`,
      name: s.name,
      phone: `+971 5${rng.int(0, 8)} ${rng.int(100, 999)} ${rng.int(1000, 9999)}`,
      email: `${slug(s.name)}@pyrex-demo.example`,
      role: s.role,
      status: "active",
      joinedOn: toISODate(addDays(now, -rng.int(400, 2500))),
      createdAt: iso,
      updatedAt: iso,
    });
  });
  db.settings.numbering.next.employee = db.employees.length + 1;
  const reps = db.employees.filter((e) => e.role === "sales_rep");
  const staffBy = (role: Employee["role"]) => db.employees.find((e) => e.role === role)!;

  VEHICLE_DEFS.forEach((v, i) => {
    const wh = v.territory === 3 ? whAuh : whDxb;
    const vehicle: Vehicle = {
      id: rng.uuid(),
      registrationNumber: v.plate,
      name: v.name,
      type: v.type,
      make: v.make,
      model: v.model,
      year: v.year,
      driverId: reps[i].id,
      salesRepId: reps[i].id,
      territoryId: db.territories[v.territory].id,
      homeWarehouseId: wh.id,
      capacityKg: v.capacityKg,
      status: "active",
      active: true,
      lastLocation: { ...wh.location, recordedAt: iso },
      createdAt: iso,
      updatedAt: iso,
    };
    db.vehicles.push(vehicle);
    reps[i].vehicleId = vehicle.id;
  });
  db.settings.numbering.next.vehicle = db.vehicles.length + 1;
  const IDLE_VAN = 2; // Van 03: stocked, no route today — free for the demo walkthrough
  const OFFLINE_VAN = 7; // Van 08: no GPS signal today

  const demoUsers: [string, string, AppUser["role"], string | undefined][] = [
    ["Demo Administrator", "admin@pyrex.demo", "super_admin", undefined],
    ["Layla Hassan", "gm@pyrex.demo", "general_manager", staffBy("general_manager").id],
    ["Karim Mansour", "sales.manager@pyrex.demo", "sales_manager", staffBy("sales_manager").id],
    ["Priya Raman", "warehouse@pyrex.demo", "warehouse_manager", staffBy("warehouse_manager").id],
    ["Grace Fernandes", "accounts@pyrex.demo", "accountant", staffBy("accountant").id],
    ["Yousef Darwish", "dispatch@pyrex.demo", "dispatcher", staffBy("dispatcher").id],
    [reps[0].name, "rep@pyrex.demo", "sales_rep", reps[0].id],
    [reps[1].name, "driver@pyrex.demo", "driver", reps[1].id],
  ];
  for (const [name, email, role, employeeId] of demoUsers) {
    db.users.push({ id: rng.uuid(), name, email, role, employeeId, active: true, createdAt: iso, updatedAt: iso });
  }

  // ------------------------------------------------------------ Products
  let pIndex = 0;
  for (const category of Object.keys(PRODUCT_ROWS) as ProductCategory[]) {
    const def = PRODUCT_ROWS[category];
    def.rows.forEach(([name, unit, perCarton, cost, retail, shelf, weight], i) => {
      pIndex++;
      const retailMinor = toMinor(retail);
      const p: Product = {
        id: rng.uuid(),
        sku: `${CATEGORY_SKU[category]}-${1000 + pIndex}`,
        barcode: ean13(rng),
        name,
        category,
        supplier: SUPPLIERS[(def.supplier + (i % 3 === 2 ? 1 : 0)) % SUPPLIERS.length],
        purchasePrice: toMinor(cost),
        retailPrice: retailMinor,
        wholesalePrice: Math.round((retailMinor * 0.9) / 5) * 5,
        unit,
        unitsPerCarton: perCarton,
        taxRateBps: 500,
        minStockLevel: Math.max(40, Math.min(160, perCarton * 6)),
        vanMinStockLevel: Math.max(4, Math.min(12, Math.round(perCarton / 2))),
        shelfLifeDays: shelf,
        weightKg: weight,
        status: "active",
        createdAt: addDays(now, -400).toISOString(),
        updatedAt: iso,
      };
      db.products.push(p);
    });
  }
  db.settings.numbering.next.product = db.products.length + 1;

  // ------------------------------------------------------------ Customers
  const categoryPool: CustomerCategory[] = [
    ...Array(25).fill("grocery"), ...Array(20).fill("retail"), ...Array(15).fill("restaurant"), ...Array(12).fill("cafeteria"),
    ...Array(12).fill("supermarket"), ...Array(6).fill("hotel"), ...Array(10).fill("wholesaler"),
  ];
  const creditRange: Record<CustomerCategory, [number, number]> = {
    grocery: [5, 15], retail: [3, 8], restaurant: [8, 20], cafeteria: [3, 8], supermarket: [30, 80], hotel: [20, 60], wholesaler: [50, 150],
  };
  const perTerritory = [30, 30, 20, 20];
  const shuffledCats = rng.shuffle(categoryPool);
  const usedNames = new Set<string>();
  let cIndex = 0;
  perTerritory.forEach((count, tIdx) => {
    const tDef = TERRITORY_DEFS[tIdx];
    const tReps = reps.filter((r) => r.territoryId === db.territories[tIdx].id);
    for (let k = 0; k < count; k++) {
      const category = shuffledCats[cIndex];
      const area = tDef.areas[k % tDef.areas.length];
      let businessName = "";
      do {
        businessName = `${rng.pick(NAME_PREFIXES)} ${rng.pick(CATEGORY_SUFFIX[category])}`;
      } while (usedNames.has(businessName));
      usedNames.add(businessName);
      const [lo, hi] = creditRange[category];
      const isNew = cIndex % 12 === 5 && cIndex > 20; // ~7 recent acquisitions
      const created = isNew ? addDays(now, -rng.int(1, 27)) : addDays(now, -rng.int(40, 420));
      const segment = ["supermarket", "wholesaler", "hotel"].includes(category) ? "key_account" : rng.pick(["growth", "standard", "standard", "at_risk"] as const);
      const c: Customer = {
        id: rng.uuid(),
        code: `CUS-${String(cIndex + 1).padStart(4, "0")}`,
        businessName,
        contactPerson: `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`,
        phone: `+971 ${rng.pick(["4", "6", "2", "50", "52", "55", "56"])} ${rng.int(200, 899)} ${rng.int(1000, 9999)}`,
        email: rng.chance(0.6) ? `orders@${slug(businessName).replace(/\./g, "")}.example` : undefined,
        category,
        segment,
        trn: ["supermarket", "wholesaler", "hotel"].includes(category) ? `100${rng.int(100000, 999999)}${rng.int(100000, 999999)}` : undefined,
        address: { line1: `Shop ${rng.int(1, 40)}, Building ${rng.int(10, 240)}, Street ${rng.int(1, 60)}`, area: area.area, city: area.city, emirate: area.emirate },
        location: { lat: area.lat + (rng.next() - 0.5) * 2 * area.spread, lng: area.lng + (rng.next() - 0.5) * 2 * area.spread },
        territoryId: db.territories[tIdx].id,
        salesRepId: tReps[k % tReps.length].id,
        creditLimit: toMinor(rng.int(lo, hi) * 1000),
        paymentTermsDays: rng.pick([7, 15, 15, 30, 30, 45]),
        openingBalance: cIndex % 10 === 3 ? toMinor(rng.int(5, 60) * 100) : 0,
        openingBalanceAsOf: cIndex % 10 === 3 ? toISODate(addDays(now, -rng.int(35, 130))) : undefined,
        status: cIndex === 17 || cIndex === 64 || cIndex === 88 ? "inactive" : cIndex === 41 || cIndex === 79 ? "on_hold" : "active",
        notes: [],
        followUps: [],
        createdAt: created.toISOString(),
        updatedAt: created.toISOString(),
      };
      if (k % 7 === 0) c.notes.push({ id: rng.uuid(), text: "Prefers morning deliveries before 11:00. Receiving bay at the rear.", author: "Karim Mansour", createdAt: addDays(now, -rng.int(5, 40)).toISOString() });
      if (k % 9 === 0) c.followUps.push({ id: rng.uuid(), dueDate: toISODate(addDays(now, rng.int(-2, 6))), text: "Discuss Ramadan promotion volumes", assignedTo: c.salesRepId, done: false, createdAt: iso });
      db.customers.push(c);
      cIndex++;
    }
  });
  db.settings.numbering.next.customer = db.customers.length + 1;

  // ------------------------------------------------------------ Stock receipts
  const lowStockProducts = new Set(rng.shuffle(db.products.filter((p) => p.shelfLifeDays > 60)).slice(0, 5).map((p) => p.id));
  const expiringProducts = rng.shuffle(db.products.filter((p) => p.shelfLifeDays > 90 && !lowStockProducts.has(p.id))).slice(0, 9);
  const expiringOffsets = [-4, -2, 3, 5, 6, 11, 14, 22, 27];
  let batchSeq = 1;
  const batchNo = (p: Product, d: Date) => `${p.sku.slice(0, 2)}${format(d, "yyMMdd")}-${String(batchSeq++).padStart(3, "0")}`;

  const receive = (whId: string, when: Date, items: { p: Product; qty: number; expiry?: Date }[]) => {
    if (!items.length) return;
    receiveStock(db, ctx(when, "Priya Raman"), {
      warehouseId: whId,
      note: "Supplier delivery",
      items: items.map(({ p, qty, expiry }) => {
        const mfg = addDays(when, -rng.int(2, Math.max(3, Math.min(30, Math.round(p.shelfLifeDays * 0.15)))));
        const exp = expiry ?? addDays(mfg, p.shelfLifeDays);
        return {
          productId: p.id,
          batchNumber: batchNo(p, when),
          manufacturedOn: toISODate(expiry ? addDays(exp, -p.shelfLifeDays) : mfg),
          expiresOn: toISODate(exp),
          quantity: qty,
          unitCost: Math.round(p.purchasePrice * (0.97 + rng.next() * 0.06)),
        };
      }),
    });
  };

  const whTarget = (p: Product, wh: string) => (wh === whDxb.id ? Math.max(p.minStockLevel * 4, 420) : Math.max(p.minStockLevel * 2, 180));
  const replenish = (offset: number) => {
    const when = at(offset, 6, 30);
    for (const wh of db.warehouses) {
      const stock = stockByProduct(db, { location: { type: "warehouse", id: wh.id } }, when);
      const items: { p: Product; qty: number }[] = [];
      for (const p of db.products) {
        const avail = stock.get(p.id)?.available ?? 0;
        if (lowStockProducts.has(p.id) && offset > -HISTORY_DAYS - 5) continue;
        if (avail < p.minStockLevel * 1.4) items.push({ p, qty: Math.round((whTarget(p, wh.id) - avail) / p.unitsPerCarton) * p.unitsPerCarton || p.unitsPerCarton });
      }
      receive(wh.id, when, items);
    }
  };

  // Initial receipt including deliberately short-dated batches.
  replenish(-HISTORY_DAYS - 10);
  receive(
    whDxb.id,
    at(-HISTORY_DAYS - 10, 7),
    expiringProducts.map((p, i) => ({ p, qty: rng.int(3, 6) * 10, expiry: addDays(now, expiringOffsets[i]) })),
  );
  for (const id of lowStockProducts) {
    const p = db.products.find((x) => x.id === id)!;
    receive(whDxb.id, at(-HISTORY_DAYS - 9, 7), [{ p, qty: Math.round(p.minStockLevel * 1.1) }]);
  }

  // Van assortments
  const assortment = new Map<string, Product[]>();
  for (const v of db.vehicles) {
    const allowed = db.products.filter((p) => (v.type === "chiller_van" ? true : p.category !== "dairy" && p.category !== "frozen_foods"));
    const prioritized = [...expiringProducts.filter((p) => allowed.includes(p)), ...rng.shuffle(allowed)];
    assortment.set(v.id, [...new Set(prioritized)].slice(0, v.type === "light_truck" ? 34 : 28));
  }
  const vanTarget = (v: Vehicle, p: Product) => Math.min(v.type === "light_truck" ? 96 : 48, Math.max(12, p.unitsPerCarton * 2));

  const loadVans = (offset: number, skip: Set<number>) => {
    db.vehicles.forEach((v, idx) => {
      if (skip.has(idx)) return;
      const when = at(offset, 7, rng.int(0, 40));
      const from = { type: "warehouse" as const, id: v.homeWarehouseId };
      const vanLoc = { type: "vehicle" as const, id: v.id };
      const items: { productId: string; quantity: number }[] = [];
      for (const p of assortment.get(v.id)!) {
        const have = availableQty(db, p.id, vanLoc, when);
        const target = vanTarget(v, p);
        if (have > target * 0.4) continue;
        const qty = Math.min(target - have, availableQty(db, p.id, from, when));
        if (qty > 0) items.push({ productId: p.id, quantity: qty });
      }
      if (items.length) tryRun(() => transferStock(db, ctx(when, "Priya Raman"), { type: "van_loading", from, to: vanLoc, items, note: "Morning van loading" }));
    });
  };

  // ------------------------------------------------------------ Daily replay
  const repName = (id?: string) => db.employees.find((e) => e.id === id)?.name ?? "System";
  const activeCustomers = () => db.customers.filter((c) => c.status === "active");
  const customersOfRep = (repId: string, when: Date) => activeCustomers().filter((c) => c.salesRepId === repId && new Date(c.createdAt) <= when);
  const pendingDeliveryDays = new Map<number, string[]>();
  let orderCount = 0;
  const ORDER_CAP = 205;

  const pickPayment = (type: OrderType): PaymentMethod => {
    const r = rng.next();
    if (type === "van_sale") return r < 0.55 ? "cash" : r < 0.88 ? "credit" : "card";
    if (type === "pre_order") return r < 0.55 ? "credit" : r < 0.82 ? "cash" : "bank_transfer";
    return r < 0.8 ? "credit" : "bank_transfer";
  };

  const makeOrder = (offset: number, when: Date, vehicle: Vehicle, type: OrderType, customer: Customer) => {
    if (orderCount >= ORDER_CAP || !past(when)) return;
    const vanLoc = { type: "vehicle" as const, id: vehicle.id };
    const whLoc = { type: "warehouse" as const, id: vehicle.homeWarehouseId };
    const source = type === "van_sale" ? vanLoc : whLoc;
    const pool = type === "van_sale" ? assortment.get(vehicle.id)! : db.products;
    const lines: OrderLineInput[] = [];
    const nLines = type === "wholesale" ? rng.int(3, 7) : type === "pre_order" ? rng.int(2, 6) : rng.int(2, 6);
    for (const p of rng.shuffle(pool)) {
      if (lines.length >= nLines) break;
      const avail = availableQty(db, p.id, source, when);
      if (avail < 2) continue;
      const desired = type === "wholesale" ? p.unitsPerCarton * rng.int(1, 4) : type === "pre_order" ? rng.int(4, 24) : rng.int(2, 12);
      const qty = Math.min(desired, avail, type === "wholesale" ? 120 : 40);
      if (qty > 0) lines.push({ productId: p.id, quantity: qty, discountBps: type === "wholesale" && rng.chance(0.4) ? 250 : 0 });
    }
    if (!lines.length) return;
    let method = pickPayment(type);
    const priceTier = type === "wholesale" || customer.category === "wholesaler" ? "wholesale" : "retail";
    const actor = repName(vehicle.salesRepId);
    const c = ctx(when, actor);
    const order = createOrder(db, c, {
      type,
      customerId: customer.id,
      salesRepId: vehicle.salesRepId,
      vehicleId: vehicle.id,
      source,
      priceTier,
      paymentMethod: method,
      orderDiscountBps: rng.chance(0.15) ? 200 : 0,
      items: lines,
      orderDate: when.toISOString(),
    });
    orderCount++;
    if (method === "credit" && availableCredit(db, customer.id) < order.total) {
      method = "cash";
      order.paymentMethod = "cash";
    }
    // A handful of recent drafts stay unconfirmed.
    if (offset >= -2 && rng.chance(0.22)) return;
    if (type === "van_sale") {
      const partial = method === "cash" && rng.chance(0.12);
      tryRun(() =>
        confirmOrder(db, c, order.id, {
          payment: method === "credit" ? undefined : { amount: partial ? Math.round(order.total * (0.5 + rng.next() * 0.3)) : order.total, method: method === "card" ? "card" : "cash" },
        }),
      );
    } else {
      const scheduled = at(offset + 1, rng.int(9, 15), rng.pick([0, 15, 30, 45]));
      const ok = tryRun(() => confirmOrder(db, c, order.id, { scheduledFor: scheduled.toISOString(), invoiceNow: false }));
      if (!ok) return;
      if (offset >= -20 && offset < -1 && rng.chance(0.05)) {
        tryRun(() => cancelOrder(db, ctx(addMinutes(when, 90), "Karim Mansour"), order.id, "Customer cancelled — duplicate order"));
        return;
      }
      const list = pendingDeliveryDays.get(offset + 1) ?? [];
      list.push(order.deliveryId!);
      pendingDeliveryDays.set(offset + 1, list);
    }
  };

  const processDeliveries = (offset: number) => {
    for (const id of pendingDeliveryDays.get(offset) ?? []) {
      const d = db.deliveries.find((x) => x.id === id)!;
      if (d.status !== "assigned") continue;
      const sched = new Date(d.scheduledFor);
      const dispatcher = "Yousef Darwish";
      if (past(at(offset, 7, 45))) updateDeliveryStatus(db, ctx(at(offset, 7, 45), dispatcher), id, "loaded");
      if (past(at(offset, 8, 30))) updateDeliveryStatus(db, ctx(at(offset, 8, 30), dispatcher), id, "out_for_delivery");
      // Some of today's drops are still on the road regardless of the clock.
      if (!past(sched) || (offset === 0 && rng.chance(0.45))) continue;
      const order = db.orders.find((o) => o.id === d.orderId)!;
      const driver = repName(d.driverId);
      const r = rng.next();
      if (r < 0.07) {
        failDelivery(db, ctx(sched, driver), id, rng.pick(["Customer premises closed", "Receiver not available", "Customer refused — wrong delivery window"]));
        if (offset <= -3) returnDelivery(db, ctx(addDays(sched, 1), dispatcher), id, "Returned to warehouse after failed attempt");
        continue;
      }
      const partial = r < 0.13;
      const delivered = partial ? Object.fromEntries(order.items.map((i, k) => [i.productId, k === 0 ? Math.max(1, i.quantity - rng.int(1, Math.max(1, Math.floor(i.quantity / 2)))) : i.quantity])) : undefined;
      const customer = db.customers.find((c) => c.id === d.customerId)!;
      completeDelivery(db, ctx(sched, driver), id, {
        delivered,
        proof: { receivedBy: customer.contactPerson, photoDataUrls: [], notes: partial ? "Short shipped — customer accepted remaining items" : undefined, location: customer.location },
      });
      if (order.paymentMethod !== "credit" && order.invoiceId) {
        const inv = db.invoices.find((i) => i.id === order.invoiceId)!;
        const bal = invoiceBalance(inv);
        if (bal > 0)
          recordPayment(db, ctx(addMinutes(sched, 5), driver), {
            customerId: order.customerId,
            invoiceId: inv.id,
            amount: bal,
            method: order.paymentMethod === "bank_transfer" ? "bank_transfer" : "cash",
            reference: order.paymentMethod === "bank_transfer" ? `TRX${rng.int(10000000, 99999999)}` : undefined,
            collectedBy: d.driverId,
            vehicleId: d.vehicleId,
          });
      }
    }
  };

  const collectCredit = (offset: number) => {
    const when = at(offset, 16, rng.int(0, 50));
    if (!past(when)) return;
    for (const inv of db.invoices) {
      if (inv.status === "cancelled" || invoiceBalance(inv) <= 0) continue;
      const age = (when.getTime() - new Date(inv.createdAt).getTime()) / 86_400_000;
      if (age < 4 || !rng.chance(0.09)) continue;
      const bal = invoiceBalance(inv);
      const full = rng.chance(0.68);
      const method = rng.pick(["cash", "cash", "bank_transfer", "cheque"] as const);
      const rep = db.customers.find((c) => c.id === inv.customerId)?.salesRepId;
      recordPayment(db, ctx(when, repName(rep)), {
        customerId: inv.customerId,
        invoiceId: inv.id,
        amount: full ? bal : Math.min(bal, Math.max(100, Math.round((bal * (0.3 + rng.next() * 0.4)) / 100) * 100)),
        method,
        reference: method === "bank_transfer" ? `TRX${rng.int(10000000, 99999999)}` : method === "cheque" ? `CHQ ${rng.int(100000, 999999)}` : undefined,
        collectedBy: rep,
        vehicleId: db.vehicles.find((v) => v.salesRepId === rep)?.id,
      });
    }
    // Opening balances migrated from Excel are slowly collected too.
    for (const c of db.customers) {
      if (c.openingBalance > 0 && rng.chance(0.03)) {
        const settled = db.payments.filter((p) => p.customerId === c.id && !p.invoiceId).reduce((s, p) => s + p.amount, 0);
        const left = c.openingBalance - settled;
        if (left > 0) recordPayment(db, ctx(when, repName(c.salesRepId)), { customerId: c.id, amount: Math.min(left, toMinor(rng.int(2, 10) * 100)), method: "cash", collectedBy: c.salesRepId });
      }
    }
  };

  const makeReturn = (offset: number) => {
    if (!rng.chance(0.55)) return;
    const when = at(offset, rng.int(10, 17), rng.int(0, 59));
    if (!past(when)) return;
    const candidates = db.invoices.filter((i) => i.status !== "cancelled" && i.vehicleId && new Date(i.createdAt) < when && (when.getTime() - new Date(i.createdAt).getTime()) / 86_400_000 < 10);
    if (!candidates.length) return;
    const inv = rng.pick(candidates);
    const line = rng.pick(inv.lines);
    const max = returnableQty(db, inv.id, line.productId);
    if (max < 1) return;
    const vehicle = db.vehicles.find((v) => v.id === inv.vehicleId)!;
    const ret = submitReturn(db, ctx(when, repName(vehicle.salesRepId)), {
      customerId: inv.customerId,
      invoiceId: inv.id,
      productId: line.productId,
      quantity: rng.int(1, Math.min(3, max)),
      reason: rng.pick(["damaged", "expired", "incorrect_product", "customer_rejection", "unsold_inventory", "quality_issue"] as const),
      vehicleId: vehicle.id,
      notes: "Collected during route visit",
    });
    if (offset <= -2) {
      const reviewAt = at(offset + 1, 9, rng.int(0, 50));
      if (rng.chance(0.85)) approveReturn(db, ctx(reviewAt, "Karim Mansour"), ret.id, { note: "Verified on van" });
      else rejectReturn(db, ctx(reviewAt, "Karim Mansour"), ret.id, "Goods not in returnable condition / outside policy");
    }
  };

  const routeVans = (offset: number) =>
    db.vehicles.filter((_, idx) => !(offset === 0 && (idx === IDLE_VAN || idx === OFFLINE_VAN)));

  const lastVisited = new Map<string, number>();
  const buildRoutes = (offset: number): Route[] => {
    const routes: Route[] = [];
    for (const v of routeVans(offset)) {
      const when = at(offset, 6, 0);
      const pool = customersOfRep(v.salesRepId!, when).sort((a, b) => (lastVisited.get(a.id) ?? -99) - (lastVisited.get(b.id) ?? -99));
      const chosen = pool.slice(0, rng.int(6, 8));
      const wh = db.warehouses.find((w) => w.id === v.homeWarehouseId)!;
      const ordered = nearestNeighbourOrder(wh.location, chosen);
      ordered.forEach((c) => lastVisited.set(c.id, offset));
      let start = "08:00";
      if (offset === 0) {
        const completed = Math.max(1, Math.min(ordered.length - 2, Math.round(ordered.length * 0.4)));
        const avgLeg = ordered.length ? (haversineKm(wh.location, ordered[0].location) * 1.35 * 60) / 32 : 20;
        const startAt = subMinutes(now, completed * 42 + Math.round(avgLeg) + 10);
        start = startAt < day(0) ? "00:05" : format(startAt, "HH:mm");
      }
      const territory = db.territories.find((t) => t.id === v.territoryId);
      const route = createRoute(db, ctx(addDays(when, -1), "Yousef Darwish"), {
        name: `${territory?.name ?? "Route"} — ${format(day(offset), "EEE dd MMM")}`,
        date: toISODate(day(offset)),
        vehicleId: v.id,
        customerIds: ordered.map((c) => c.id),
        startTime: start,
      });
      routes.push(route);
    }
    return routes;
  };

  const runRoute = (offset: number, route: Route) => {
    const vehicle = db.vehicles.find((v) => v.id === route.vehicleId)!;
    const actor = repName(vehicle.salesRepId);
    const stops = stopsOf(db, route.id);
    const todayLimit = offset === 0 ? Math.max(1, Math.min(stops.length - 2, Math.round(stops.length * 0.4))) : stops.length;
    stops.forEach((s, i) => {
      const arrive = addMinutes(new Date(s.plannedArrival), rng.int(-6, 14));
      if (i >= todayLimit || !past(arrive)) return;
      if (offset < 0 && rng.chance(0.08)) {
        setStopStatus(db, ctx(arrive, actor), s.id, "skipped", rng.pick(["Shop closed", "Owner unavailable", "Traffic delay — rescheduled"]));
        return;
      }
      setStopStatus(db, ctx(arrive, actor), s.id, "arrived");
      const leave = addMinutes(arrive, rng.int(9, 32));
      const customer = db.customers.find((c) => c.id === s.customerId)!;
      if (rng.chance(offset === 0 ? 0.3 : 0.1)) makeOrder(offset, addMinutes(arrive, 6), vehicle, "van_sale", customer);
      if (past(leave)) {
        setStopStatus(db, ctx(leave, actor), s.id, "completed", rng.pick(["Stock checked, shelf refilled", "Discussed new product range", "Collected order", "Display arranged", undefined]));
        const visit = db.visits.find((x) => x.routeStopId === s.id);
        if (visit && rng.chance(0.15)) visit.followUpRequired = true;
      }
    });
    if (offset === 0) {
      // One van is currently checked in at its next customer.
      const next = stops[todayLimit];
      if (next && route.vehicleId === db.vehicles[0].id) setStopStatus(db, ctx(subMinutes(now, 4), actor), next.id, "arrived");
    } else if (route.status !== "completed") {
      route.status = "completed";
    }
  };

  const settle = (offset: number) => {
    for (const v of routeVans(offset)) {
      if (!v.salesRepId) continue;
      const when = at(offset, 19, rng.int(0, 40));
      const s = tryRun(() => generateSettlement(db, ctx(when, repName(v.salesRepId)), { vehicleId: v.id, salesRepId: v.salesRepId!, date: toISODate(day(offset)) }));
      if (!s || (s.totalSales === 0 && s.paymentsCollected === 0 && s.stock.every((l) => l.loaded === 0))) {
        if (s) db.settlements.splice(db.settlements.indexOf(s), 1);
        continue;
      }
      const repCtx = ctx(addMinutes(when, 5), repName(v.salesRepId));
      if (rng.chance(0.18)) {
        const short = rng.pick([-2500, -5000, -1000, 1500]);
        updateSettlementCounts(db, repCtx, s.id, { actualCash: Math.max(0, s.expectedCash + short), counted: {} });
      }
      if (rng.chance(0.12) && s.stock.length) {
        const line = rng.pick(s.stock.filter((l) => l.expectedClosing > 2)) ?? s.stock[0];
        updateSettlementCounts(db, repCtx, s.id, { actualCash: s.actualCash, counted: { [line.productId]: Math.max(0, line.expectedClosing - rng.int(1, 2)) } });
      }
      submitSettlement(db, ctx(addMinutes(when, 8), repName(v.salesRepId)), s.id);
      const mgr = ctx(at(offset + 1, 10, rng.int(0, 50)), "Karim Mansour");
      if (offset <= -3) {
        startSettlementReview(db, mgr, s.id);
        if (s.cashDiscrepancy < -3000 && offset === -3) rejectSettlement(db, mgr, s.id, "Cash shortage not explained — please recount and resubmit.");
        else approveSettlement(db, mgr, s.id, s.cashDiscrepancy !== 0 ? "Variance accepted; deducted per policy." : "Reconciled.");
      } else if (offset === -2 && rng.chance(0.5)) {
        startSettlementReview(db, mgr, s.id);
      }
    }
  };

  for (let offset = -HISTORY_DAYS; offset <= 0; offset++) {
    replenish(offset);
    const skip = offset === 0 ? new Set([OFFLINE_VAN]) : new Set<number>();
    loadVans(offset, skip);
    processDeliveries(offset);

    if (offset >= -ROUTE_HISTORY_DAYS) {
      for (const route of buildRoutes(offset)) runRoute(offset, route);
    } else {
      // Older history: van sales without detailed route records.
      const n = rng.int(3, 5);
      for (let k = 0; k < n; k++) {
        const v = rng.pick(db.vehicles);
        const cust = customersOfRep(v.salesRepId!, at(offset, 9));
        if (cust.length) makeOrder(offset, at(offset, rng.int(9, 17), rng.int(0, 59)), v, "van_sale", rng.pick(cust));
      }
    }
    // Pre-orders and wholesale orders from the warehouse (delivered next day).
    const pre = offset === 0 ? 3 : rng.int(1, 3);
    for (let k = 0; k < pre; k++) {
      const v = rng.pick(routeVans(offset));
      const when = at(offset, rng.int(9, 16), rng.int(0, 59));
      const type: OrderType = rng.chance(0.3) ? "wholesale" : "pre_order";
      const pool = customersOfRep(v.salesRepId!, when).filter((c) => (type === "wholesale" ? ["wholesaler", "supermarket", "hotel"].includes(c.category) : true));
      if (pool.length) makeOrder(offset, when, v, type, rng.pick(pool));
    }
    collectCredit(offset);
    makeReturn(offset);
    if (rng.chance(0.25)) {
      const v = rng.pick(db.vehicles);
      const bal = rng.pick(db.balances.filter((b) => b.location.type === "vehicle" && b.location.id === v.id && b.condition === "saleable" && b.quantity - b.reserved > 3));
      const when = at(offset, 13, 10);
      if (bal && past(when)) tryRun(() => recordDamage(db, ctx(when, repName(v.salesRepId)), { location: bal.location, productId: bal.productId, batchId: bal.batchId, quantity: rng.int(1, 2), note: "Packaging damaged in transit" }));
    }
    if ((offset === -15 || offset === -8) && offset < 0) {
      for (const v of db.vehicles.slice(0, 6)) {
        const when = at(offset, 18, 30);
        const vanLoc = { type: "vehicle" as const, id: v.id };
        const slow = db.balances.filter((b) => b.location.type === "vehicle" && b.location.id === v.id && b.condition === "saleable" && b.quantity - b.reserved >= 10).slice(0, 2);
        if (slow.length) tryRun(() => transferStock(db, ctx(when, "Priya Raman"), { type: "van_unloading", from: vanLoc, to: { type: "warehouse", id: v.homeWarehouseId }, items: slow.map((b) => ({ productId: b.productId, batchId: b.batchId, quantity: Math.floor((b.quantity - b.reserved) / 2) })), note: "Weekly slow-mover return" }));
      }
    }
    if (offset < 0 && offset >= -6) settle(offset);
  }

  // Tomorrow's deliveries: a few remain unassigned for the dispatcher.
  for (const id of pendingDeliveryDays.get(1) ?? []) {
    const d = db.deliveries.find((x) => x.id === id)!;
    if (rng.chance(0.4)) {
      d.vehicleId = undefined;
      d.driverId = undefined;
      d.status = "pending";
      d.history = d.history.filter((h) => h.status === "pending");
      const o = db.orders.find((x) => x.id === d.orderId);
      if (o) o.deliveryStatus = "pending";
    }
  }

  // ------------------------------------------------------------ Fleet state for today
  db.vehicles.forEach((v, idx) => {
    if (idx === OFFLINE_VAN) {
      v.status = "offline";
      const c = db.customers.find((x) => x.salesRepId === v.salesRepId)!;
      v.lastLocation = { ...c.location, recordedAt: at(-1, 18, 42).toISOString() };
    } else if (idx === IDLE_VAN) {
      v.status = "idle";
      const wh = db.warehouses.find((w) => w.id === v.homeWarehouseId)!;
      v.lastLocation = { ...wh.location, recordedAt: subMinutes(now, 12).toISOString() };
    }
  });

  // ------------------------------------------------------------ Targets
  const last30 = salesInRange(db, { from: day(-29), to: now });
  const month = startOfMonth(now);
  const monthKey = toISODate(month);
  const daysInMonth = getDaysInMonth(now);
  const targets: SalesTarget[] = [];
  for (const rep of reps) {
    const daily = netRevenue(last30.filter((o) => o.salesRepId === rep.id)) / 30;
    const monthly = Math.max(toMinor(5000), Math.round((daily * daysInMonth * (0.95 + rng.next() * 0.3)) / 50000) * 50000);
    targets.push({ id: rng.uuid(), period: "monthly", scope: "sales_rep", scopeId: rep.id, periodStart: monthKey, amount: monthly, createdAt: iso, updatedAt: iso });
    targets.push({ id: rng.uuid(), period: "daily", scope: "sales_rep", scopeId: rep.id, periodStart: toISODate(now), amount: Math.round(monthly / 26 / 1000) * 1000, createdAt: iso, updatedAt: iso });
    if (rep.vehicleId) targets.push({ id: rng.uuid(), period: "monthly", scope: "vehicle", scopeId: rep.vehicleId, periodStart: monthKey, amount: monthly, createdAt: iso, updatedAt: iso });
  }
  for (const t of db.territories) {
    const sum = targets.filter((x) => x.scope === "sales_rep" && x.period === "monthly" && reps.find((r) => r.id === x.scopeId)?.territoryId === t.id).reduce((s, x) => s + x.amount, 0);
    targets.push({ id: rng.uuid(), period: "monthly", scope: "territory", scopeId: t.id, periodStart: monthKey, amount: Math.round((sum * 1.05) / 100000) * 100000, createdAt: iso, updatedAt: iso });
  }
  db.targets = targets;

  // Expired saleable stock is quarantined by the nightly sweep.
  sweepExpired(db, ctx(subMinutes(now, 1), "System"));
  // Keep the browser snapshot lean: the audit trail is capped client-side.
  db.audit = db.audit.slice(-500);
  return db;
}
