import type { AppSettings, AppUser, Customer, DbState, Employee, Product, SalesTarget, Vehicle } from "@/types/domain";
import type { CustomerValues, EmployeeValues, ProductValues, TargetValues, VehicleValues } from "@/lib/schemas";
import { toMinor } from "@/lib/money";
import { audit, type Ctx, findOrThrow, invariant, nextNumber } from "./context";
import { customerOutstanding } from "./payments";

// ---------------------------------------------------------------- Customers

export function upsertCustomer(db: DbState, ctx: Ctx, values: CustomerValues, id?: string): Customer {
  const now = ctx.now.toISOString();
  const code = values.code?.trim();
  if (code) {
    const clash = db.customers.find((c) => c.code.toLowerCase() === code.toLowerCase() && c.id !== id);
    invariant(!clash, `Customer code ${code} is already used by ${clash?.businessName}`, "duplicate");
  }
  const dupName = db.customers.find((c) => c.businessName.toLowerCase() === values.businessName.toLowerCase() && c.phone.replace(/\D/g, "") === values.phone.replace(/\D/g, "") && c.id !== id);
  invariant(!dupName, `${values.businessName} with this phone already exists`, "duplicate");
  const fields = {
    businessName: values.businessName,
    contactPerson: values.contactPerson,
    phone: values.phone,
    email: values.email || undefined,
    category: values.category,
    segment: values.segment,
    trn: values.trn || undefined,
    address: { line1: values.line1, area: values.area, city: values.city, emirate: values.emirate },
    location: { lat: values.lat, lng: values.lng },
    territoryId: values.territoryId || undefined,
    salesRepId: values.salesRepId || undefined,
    creditLimit: toMinor(values.creditLimit),
    paymentTermsDays: values.paymentTermsDays,
    status: values.status,
  };
  if (id) {
    const c = findOrThrow(db.customers, id, "Customer");
    Object.assign(c, fields, code ? { code } : {}, { updatedAt: now });
    audit(db, ctx, { txnId: ctx.newId(), action: "customer.updated", entityType: "customer", entityId: c.id, summary: `${c.businessName} updated` });
    return c;
  }
  const c: Customer = {
    id: ctx.newId(),
    code: code || nextNumber(db, "customer"),
    ...fields,
    openingBalance: toMinor(values.openingBalance ?? 0),
    notes: [],
    followUps: [],
    createdAt: now,
    updatedAt: now,
  };
  db.customers.push(c);
  audit(db, ctx, { txnId: ctx.newId(), action: "customer.created", entityType: "customer", entityId: c.id, summary: `${c.businessName} created` });
  return c;
}

export function setCustomerStatus(db: DbState, ctx: Ctx, id: string, status: Customer["status"]) {
  const c = findOrThrow(db.customers, id, "Customer");
  c.status = status;
  c.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: "customer.status", entityType: "customer", entityId: c.id, summary: `${c.businessName} → ${status}` });
}

export function assignCustomers(db: DbState, ctx: Ctx, ids: string[], patch: { salesRepId?: string; territoryId?: string }) {
  invariant(ids.length > 0, "Select at least one customer");
  for (const id of ids) {
    const c = findOrThrow(db.customers, id, "Customer");
    if (patch.salesRepId !== undefined) c.salesRepId = patch.salesRepId || undefined;
    if (patch.territoryId !== undefined) c.territoryId = patch.territoryId || undefined;
    c.updatedAt = ctx.now.toISOString();
  }
  audit(db, ctx, { txnId: ctx.newId(), action: "customer.assigned", entityType: "customer", entityId: ids[0], summary: `${ids.length} customer(s) reassigned` });
}

export function addCustomerNote(db: DbState, ctx: Ctx, id: string, text: string) {
  const c = findOrThrow(db.customers, id, "Customer");
  invariant(text.trim().length > 0, "Note is empty");
  c.notes.unshift({ id: ctx.newId(), text: text.trim(), author: ctx.actor, createdAt: ctx.now.toISOString() });
}

export function addFollowUp(db: DbState, ctx: Ctx, id: string, input: { dueDate: string; text: string; assignedTo?: string }) {
  const c = findOrThrow(db.customers, id, "Customer");
  invariant(input.text.trim().length > 0, "Describe the follow-up");
  invariant(/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate), "Choose a due date");
  c.followUps.push({ id: ctx.newId(), dueDate: input.dueDate, text: input.text.trim(), assignedTo: input.assignedTo, done: false, createdAt: ctx.now.toISOString() });
}

export function toggleFollowUp(db: DbState, _ctx: Ctx, customerId: string, followUpId: string) {
  const c = findOrThrow(db.customers, customerId, "Customer");
  const f = findOrThrow(c.followUps, followUpId, "Follow-up");
  f.done = !f.done;
}

export function creditUtilization(db: DbState, customerId: string) {
  const c = db.customers.find((x) => x.id === customerId);
  if (!c || c.creditLimit <= 0) return 0;
  return customerOutstanding(db, customerId) / c.creditLimit;
}

// ---------------------------------------------------------------- Products

export function upsertProduct(db: DbState, ctx: Ctx, values: ProductValues, id?: string): Product {
  const now = ctx.now.toISOString();
  const skuClash = db.products.find((p) => p.sku.toLowerCase() === values.sku.toLowerCase() && p.id !== id);
  invariant(!skuClash, `SKU ${values.sku} already belongs to ${skuClash?.name}`, "duplicate");
  const barcodeClash = db.products.find((p) => p.barcode === values.barcode && p.id !== id);
  invariant(!barcodeClash, `Barcode ${values.barcode} already belongs to ${barcodeClash?.name}`, "duplicate");
  const fields = {
    sku: values.sku,
    barcode: values.barcode,
    name: values.name,
    category: values.category,
    supplier: values.supplier,
    imageUrl: values.imageUrl || undefined,
    purchasePrice: toMinor(values.purchasePrice),
    retailPrice: toMinor(values.retailPrice),
    wholesalePrice: toMinor(values.wholesalePrice),
    unit: values.unit,
    unitsPerCarton: values.unitsPerCarton,
    taxRateBps: Math.round(values.taxRatePercent * 100),
    minStockLevel: values.minStockLevel,
    vanMinStockLevel: values.vanMinStockLevel,
    shelfLifeDays: values.shelfLifeDays,
    weightKg: values.weightKg,
    status: values.status,
  };
  if (id) {
    const p = findOrThrow(db.products, id, "Product");
    Object.assign(p, fields, { updatedAt: now });
    audit(db, ctx, { txnId: ctx.newId(), action: "product.updated", entityType: "product", entityId: p.id, summary: `${p.name} updated` });
    return p;
  }
  const p: Product = { id: ctx.newId(), ...fields, createdAt: now, updatedAt: now };
  db.products.push(p);
  audit(db, ctx, { txnId: ctx.newId(), action: "product.created", entityType: "product", entityId: p.id, summary: `${p.name} created` });
  return p;
}

/** Bulk price update by percentage for a set of products. */
export function adjustPrices(db: DbState, ctx: Ctx, input: { productIds: string[]; field: "retailPrice" | "wholesalePrice" | "purchasePrice"; percent: number }) {
  invariant(input.productIds.length > 0, "Select products to reprice");
  invariant(input.percent > -90 && input.percent < 500 && input.percent !== 0, "Enter a percentage between -90 and 500");
  for (const id of input.productIds) {
    const p = findOrThrow(db.products, id, "Product");
    p[input.field] = Math.max(1, Math.round(p[input.field] * (1 + input.percent / 100)));
    p.updatedAt = ctx.now.toISOString();
  }
  audit(db, ctx, { txnId: ctx.newId(), action: "product.repriced", entityType: "product", entityId: input.productIds[0], summary: `${input.productIds.length} product(s) ${input.field} ${input.percent > 0 ? "+" : ""}${input.percent}%` });
}

// ---------------------------------------------------------------- Vehicles & employees

function linkEmployeeToVehicle(db: DbState, employeeId: string | undefined, vehicleId: string) {
  for (const e of db.employees) if (e.vehicleId === vehicleId && e.id !== employeeId && (e.role === "sales_rep" || e.role === "driver")) {
    const v = db.vehicles.find((x) => x.id === vehicleId);
    if (v && v.salesRepId !== e.id && v.driverId !== e.id) e.vehicleId = undefined;
  }
  if (employeeId) {
    const e = db.employees.find((x) => x.id === employeeId);
    if (e) e.vehicleId = vehicleId;
  }
}

export function upsertVehicle(db: DbState, ctx: Ctx, values: VehicleValues, id?: string): Vehicle {
  const now = ctx.now.toISOString();
  const reg = values.registrationNumber.toUpperCase();
  const clash = db.vehicles.find((v) => v.registrationNumber.replace(/\s/g, "") === reg.replace(/\s/g, "") && v.id !== id);
  invariant(!clash, `Registration ${reg} is already assigned to ${clash?.name}`, "duplicate");
  for (const [field, label] of [["salesRepId", "sales representative"], ["driverId", "driver"]] as const) {
    const empId = values[field];
    if (!empId) continue;
    const other = db.vehicles.find((v) => v.id !== id && v.active && v[field] === empId);
    invariant(!other, `This ${label} is already assigned to ${other?.name}`, "duplicate");
  }
  const fields = {
    registrationNumber: reg,
    name: values.name,
    type: values.type,
    make: values.make,
    model: values.model,
    year: values.year,
    driverId: values.driverId || undefined,
    salesRepId: values.salesRepId || undefined,
    territoryId: values.territoryId || undefined,
    homeWarehouseId: values.homeWarehouseId,
    capacityKg: values.capacityKg,
  };
  let v: Vehicle;
  if (id) {
    v = findOrThrow(db.vehicles, id, "Vehicle");
    Object.assign(v, fields, { updatedAt: now });
  } else {
    const wh = findOrThrow(db.warehouses, values.homeWarehouseId, "Warehouse");
    v = { id: ctx.newId(), ...fields, status: "idle", active: true, lastLocation: { ...wh.location, recordedAt: now }, createdAt: now, updatedAt: now };
    db.vehicles.push(v);
  }
  linkEmployeeToVehicle(db, v.salesRepId, v.id);
  if (v.driverId && v.driverId !== v.salesRepId) linkEmployeeToVehicle(db, v.driverId, v.id);
  audit(db, ctx, { txnId: ctx.newId(), action: id ? "vehicle.updated" : "vehicle.created", entityType: "vehicle", entityId: v.id, summary: `${v.name} (${v.registrationNumber})` });
  return v;
}

export function setVehicleActive(db: DbState, ctx: Ctx, id: string, active: boolean) {
  const v = findOrThrow(db.vehicles, id, "Vehicle");
  if (!active) {
    const stock = db.balances.filter((b) => b.location.type === "vehicle" && b.location.id === id && b.condition === "saleable").reduce((s, b) => s + b.quantity, 0);
    invariant(stock === 0, `Unload the ${stock} saleable unit(s) on ${v.name} before deactivating it`, "has_stock");
    const openDeliveries = db.deliveries.filter((d) => d.vehicleId === id && ["assigned", "loaded", "out_for_delivery"].includes(d.status)).length;
    invariant(openDeliveries === 0, `Reassign ${openDeliveries} open deliveries first`, "has_deliveries");
  }
  v.active = active;
  v.status = active ? "idle" : "offline";
  v.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: active ? "vehicle.activated" : "vehicle.deactivated", entityType: "vehicle", entityId: v.id, summary: v.name });
}

export function upsertEmployee(db: DbState, ctx: Ctx, values: EmployeeValues, id?: string): Employee {
  const now = ctx.now.toISOString();
  const clash = db.employees.find((e) => e.email.toLowerCase() === values.email.toLowerCase() && e.id !== id);
  invariant(!clash, `Email already used by ${clash?.name}`, "duplicate");
  const fields = {
    name: values.name,
    phone: values.phone,
    email: values.email,
    role: values.role,
    territoryId: values.territoryId || undefined,
    status: values.status,
    joinedOn: values.joinedOn,
  };
  let e: Employee;
  if (id) {
    e = findOrThrow(db.employees, id, "Employee");
    Object.assign(e, fields, { updatedAt: now });
  } else {
    e = { id: ctx.newId(), code: values.code || nextNumber(db, "employee"), ...fields, createdAt: now, updatedAt: now };
    db.employees.push(e);
  }
  if (values.vehicleId !== undefined && values.vehicleId !== e.vehicleId) {
    if (values.vehicleId) {
      const v = findOrThrow(db.vehicles, values.vehicleId, "Vehicle");
      if (e.role === "sales_rep") v.salesRepId = e.id;
      else if (e.role === "driver") v.driverId = e.id;
    }
    e.vehicleId = values.vehicleId || undefined;
  }
  audit(db, ctx, { txnId: ctx.newId(), action: id ? "employee.updated" : "employee.created", entityType: "employee", entityId: e.id, summary: e.name });
  return e;
}

// ---------------------------------------------------------------- Targets & settings

export function upsertTarget(db: DbState, ctx: Ctx, values: TargetValues, id?: string): SalesTarget {
  const now = ctx.now.toISOString();
  const periodStart = values.period === "monthly" ? `${values.periodStart.slice(0, 7)}-01` : values.periodStart;
  invariant(values.period === "monthly" || /^\d{4}-\d{2}-\d{2}$/.test(periodStart), "Choose a day for daily targets");
  const dup = db.targets.find((t) => t.id !== id && t.period === values.period && t.scope === values.scope && t.scopeId === values.scopeId && t.periodStart === periodStart);
  invariant(!dup, "A target already exists for this scope and period — edit it instead", "duplicate");
  if (id) {
    const t = findOrThrow(db.targets, id, "Target");
    Object.assign(t, { ...values, periodStart, amount: toMinor(values.amount), updatedAt: now });
    return t;
  }
  const t: SalesTarget = { id: ctx.newId(), period: values.period, scope: values.scope, scopeId: values.scopeId, periodStart, amount: toMinor(values.amount), createdAt: now, updatedAt: now };
  db.targets.push(t);
  return t;
}

export function deleteTarget(db: DbState, _ctx: Ctx, id: string) {
  const i = db.targets.findIndex((t) => t.id === id);
  invariant(i >= 0, "Target not found");
  db.targets.splice(i, 1);
}

export function updateSettings(db: DbState, ctx: Ctx, patch: Partial<AppSettings>) {
  if (patch.tax) invariant(patch.tax.defaultRateBps >= 0 && patch.tax.defaultRateBps <= 5000, "Tax rate must be between 0% and 50%");
  if (patch.expiryThresholdsDays) invariant(patch.expiryThresholdsDays.every((d) => Number.isInteger(d) && d > 0 && d <= 365), "Thresholds must be 1–365 days");
  db.settings = { ...db.settings, ...patch };
  audit(db, ctx, { txnId: ctx.newId(), action: "settings.updated", entityType: "settings", entityId: "settings", summary: `Updated ${Object.keys(patch).join(", ")}` });
}

export function upsertWarehouse(db: DbState, ctx: Ctx, input: { id?: string; code: string; name: string; address: string; emirate: string; lat: number; lng: number }) {
  invariant(input.name.trim().length > 1 && input.code.trim().length > 1, "Warehouse code and name are required");
  const now = ctx.now.toISOString();
  if (input.id) {
    const w = findOrThrow(db.warehouses, input.id, "Warehouse");
    Object.assign(w, { code: input.code, name: input.name, address: input.address, emirate: input.emirate, location: { lat: input.lat, lng: input.lng }, updatedAt: now });
    return w;
  }
  const w = { id: ctx.newId(), code: input.code, name: input.name, address: input.address, emirate: input.emirate, location: { lat: input.lat, lng: input.lng }, active: true, createdAt: now, updatedAt: now };
  db.warehouses.push(w);
  return w;
}

export function upsertTerritory(db: DbState, ctx: Ctx, input: { id?: string; name: string; emirate: string; color: string }) {
  invariant(input.name.trim().length > 1, "Territory name is required");
  if (input.id) {
    const t = findOrThrow(db.territories, input.id, "Territory");
    Object.assign(t, input);
    return t;
  }
  const t = { id: ctx.newId(), name: input.name, emirate: input.emirate, color: input.color };
  db.territories.push(t);
  return t;
}

// ---------------------------------------------------------------- Users (demo)

export function setUserRole(db: DbState, ctx: Ctx, userId: string, role: AppUser["role"]) {
  const u = findOrThrow(db.users, userId, "User");
  if (u.role === "super_admin" && role !== "super_admin") {
    invariant(db.users.filter((x) => x.role === "super_admin" && x.active).length > 1, "At least one active Super Administrator is required");
  }
  u.role = role;
  u.updatedAt = ctx.now.toISOString();
  audit(db, ctx, { txnId: ctx.newId(), action: "user.role_changed", entityType: "user", entityId: u.id, summary: `${u.name} → ${role}` });
}

export function setUserActive(db: DbState, ctx: Ctx, userId: string, active: boolean) {
  const u = findOrThrow(db.users, userId, "User");
  if (!active && u.role === "super_admin") invariant(db.users.filter((x) => x.role === "super_admin" && x.active).length > 1, "At least one active Super Administrator is required");
  u.active = active;
  u.updatedAt = ctx.now.toISOString();
}
