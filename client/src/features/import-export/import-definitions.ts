import type { DbState, PaymentMethod } from "@/types/domain";
import type { Ctx } from "@/lib/domain/context";
import { audit, DomainError } from "@/lib/domain/context";
import { customerSchema, employeeSchema, EMIRATES, productSchema, vehicleSchema } from "@/lib/schemas";
import { CUSTOMER_CATEGORY_LABELS, PRODUCT_CATEGORY_LABELS, ROLE_LABELS, SEGMENT_LABELS, VEHICLE_TYPE_LABELS } from "@/lib/labels";
import { toMinor } from "@/lib/money";
import { toISODate } from "@/lib/dates";
import { upsertCustomer, upsertEmployee, upsertProduct, upsertVehicle } from "@/lib/domain/masterdata";
import { receiveStock } from "@/lib/domain/inventory";
import { createOrder } from "@/lib/domain/orders";
import { createInvoiceForOrder } from "@/lib/domain/invoices";
import { recordPayment } from "@/lib/domain/payments";
import { TERRITORY_DEFS } from "@/data/catalog";
import type { z } from "zod";

export type ImportEntity = "customers" | "products" | "opening_inventory" | "opening_balances" | "sales" | "employees" | "vehicles";

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
  example: string | number;
  hint?: string;
}

export type Values = Record<string, unknown>;

export interface ImportDef {
  key: ImportEntity;
  label: string;
  description: string;
  fields: FieldDef[];
  /** Whether matching existing records may be updated (always an explicit user choice). */
  allowUpdate: boolean;
  duplicateRule: string;
  /** Validates and resolves references. Returns typed payload or errors. */
  validate: (db: DbState, v: Values) => { errors: string[]; parsed?: unknown };
  identity: (v: Values) => string;
  findExisting: (db: DbState, v: Values) => { id: string; label: string } | undefined;
  applyBatch: (db: DbState, ctx: Ctx, rows: { parsed: unknown; existingId?: string }[]) => { created: number; updated: number };
}

// ---------------------------------------------------------------- parsing helpers

export const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || str(v) === "") return undefined;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
export function parseDateCell(v: unknown): string | undefined {
  if (v === null || v === undefined || str(v) === "") return undefined;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // Excel serial date (1900 system).
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  const s = str(v);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy (UAE convention)
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "invalid" : toISODate(d);
}
/** Label matching that treats "and" and "&" as equivalent ("Rice and grains" = "Rice & grains"). */
const normLabel = (s: unknown) => norm(String(s ?? "").replace(/\band\b/gi, " "));

function enumFrom<T extends string>(v: unknown, labels: Record<T, string>, extra: Record<string, T> = {}): T | undefined {
  const n = normLabel(v);
  if (!n) return undefined;
  for (const [k, label] of Object.entries(labels) as [T, string][]) if (normLabel(k) === n || normLabel(label) === n) return k;
  for (const [alias, k] of Object.entries(extra)) if (normLabel(alias) === n) return k;
  for (const [k, label] of Object.entries(labels) as [T, string][]) if (normLabel(label).startsWith(n) || n.startsWith(normLabel(k))) return k;
  return undefined;
}
const zodErrors = (r: z.ZodSafeParseResult<unknown>, fields: FieldDef[], map: Record<string, string> = {}) =>
  r.success
    ? []
    : r.error.issues.map((i) => {
        const key = map[String(i.path[0])] ?? String(i.path[0]);
        const f = fields.find((x) => x.key === key);
        return `${f?.label ?? key}: ${i.message}`;
      });
const findEmployee = (db: DbState, v: unknown) => {
  const n = norm(v);
  return n ? db.employees.find((e) => norm(e.name) === n || norm(e.email) === n || norm(e.code) === n) : undefined;
};
const findTerritory = (db: DbState, v: unknown) => {
  const n = norm(v);
  return n ? db.territories.find((t) => norm(t.name) === n) : undefined;
};
const findWarehouse = (db: DbState, v: unknown) => {
  const n = norm(v);
  return n ? db.warehouses.find((w) => norm(w.code) === n || norm(w.name) === n) : undefined;
};
const findCustomer = (db: DbState, v: unknown) => {
  const n = norm(v);
  return n ? db.customers.find((c) => norm(c.code) === n || norm(c.businessName) === n) : undefined;
};
const findProduct = (db: DbState, v: unknown) => {
  const n = norm(v);
  return n ? db.products.find((p) => norm(p.sku) === n || p.barcode === str(v)) : undefined;
};

function areaCentroid(area: string, emirate: string) {
  const all = TERRITORY_DEFS.flatMap((t) => t.areas);
  const a = all.find((x) => norm(x.area) === norm(area) && norm(x.emirate) === norm(emirate)) ?? all.find((x) => norm(x.area) === norm(area)) ?? all.find((x) => norm(x.emirate) === norm(emirate));
  return a ? { lat: a.lat, lng: a.lng } : { lat: 25.2048, lng: 55.2708 };
}

const sequential = (apply: (db: DbState, ctx: Ctx, parsed: unknown, existingId?: string) => void) => (db: DbState, ctx: Ctx, rows: { parsed: unknown; existingId?: string }[]) => {
  let created = 0;
  let updated = 0;
  for (const r of rows) {
    apply(db, ctx, r.parsed, r.existingId);
    if (r.existingId) updated++;
    else created++;
  }
  return { created, updated };
};

// ---------------------------------------------------------------- definitions

const customerFields: FieldDef[] = [
  { key: "code", label: "Customer ID", aliases: ["customer id", "customer code", "code", "id", "account no"], example: "CUS-9001", hint: "Optional — auto-generated if blank" },
  { key: "businessName", label: "Business name", required: true, aliases: ["business name", "customer name", "name", "company", "shop name", "customer"], example: "Sunrise Mini Mart" },
  { key: "contactPerson", label: "Contact person", required: true, aliases: ["contact person", "contact", "owner", "contact name"], example: "Ahmed Rahman" },
  { key: "phone", label: "Phone", required: true, aliases: ["phone", "mobile", "phone number", "tel", "contact number"], example: "+971 50 123 4567" },
  { key: "email", label: "Email", aliases: ["email", "e-mail", "mail"], example: "orders@sunrise.example" },
  { key: "category", label: "Category", required: true, aliases: ["category", "type", "customer type", "segment type"], example: "Retail shop", hint: Object.values(CUSTOMER_CATEGORY_LABELS).join(", ") },
  { key: "segment", label: "Segment", aliases: ["segment", "tier"], example: "Standard" },
  { key: "trn", label: "TRN", aliases: ["trn", "vat number", "tax registration"], example: "" },
  { key: "line1", label: "Address", required: true, aliases: ["address", "address line", "street", "location address"], example: "Shop 4, Building 12, Street 7" },
  { key: "area", label: "Area", required: true, aliases: ["area", "district", "community"], example: "Al Karama" },
  { key: "city", label: "City", aliases: ["city", "town"], example: "Dubai" },
  { key: "emirate", label: "Emirate", required: true, aliases: ["emirate", "state", "region"], example: "Dubai" },
  { key: "lat", label: "Latitude", aliases: ["latitude", "lat"], example: 25.2445, hint: "Optional — area centre used if blank" },
  { key: "lng", label: "Longitude", aliases: ["longitude", "lng", "lon", "long"], example: 55.3045 },
  { key: "territory", label: "Territory", aliases: ["territory", "route area", "zone"], example: "Dubai North" },
  { key: "rep", label: "Sales representative", aliases: ["sales rep", "salesman", "representative", "rep", "salesperson"], example: "Arjun Menon" },
  { key: "creditLimit", label: "Credit limit (AED)", aliases: ["credit limit", "limit", "credit"], example: 5000 },
  { key: "paymentTermsDays", label: "Payment terms (days)", aliases: ["payment terms", "terms", "credit days"], example: 30 },
  { key: "openingBalance", label: "Opening balance (AED)", aliases: ["opening balance", "balance", "outstanding", "balance due"], example: 0 },
];

function buildCustomer(db: DbState, v: Values) {
  const emirate = EMIRATES.find((e) => norm(e) === norm(v.emirate)) ?? str(v.emirate);
  const loc = num(v.lat) && num(v.lng) ? { lat: num(v.lat)!, lng: num(v.lng)! } : areaCentroid(str(v.area), emirate);
  const rep = findEmployee(db, v.rep);
  const territory = findTerritory(db, v.territory);
  const input = {
    code: str(v.code),
    businessName: str(v.businessName),
    contactPerson: str(v.contactPerson),
    phone: str(v.phone),
    email: str(v.email),
    category: enumFrom(v.category, CUSTOMER_CATEGORY_LABELS, { baqala: "retail", minimart: "retail", trading: "wholesaler", cafe: "cafeteria" }) ?? str(v.category),
    segment: enumFrom(v.segment, SEGMENT_LABELS) ?? "standard",
    trn: str(v.trn),
    line1: str(v.line1),
    area: str(v.area),
    city: str(v.city) || emirate,
    emirate,
    lat: loc.lat,
    lng: loc.lng,
    territoryId: territory?.id ?? "",
    salesRepId: rep?.id ?? "",
    creditLimit: num(v.creditLimit) ?? 0,
    paymentTermsDays: num(v.paymentTermsDays) ?? db.settings.defaultPaymentTermsDays,
    openingBalance: num(v.openingBalance) ?? 0,
    status: "active",
  };
  const errors: string[] = [];
  if (str(v.rep) && !rep) errors.push(`Sales representative "${str(v.rep)}" not found`);
  if (str(v.territory) && !territory) errors.push(`Territory "${str(v.territory)}" not found`);
  const r = customerSchema.safeParse(input);
  errors.push(...zodErrors(r, customerFields, { lat: "lat", lng: "lng", salesRepId: "rep", territoryId: "territory" }));
  return { errors, parsed: r.success ? r.data : undefined };
}

const productFields: FieldDef[] = [
  { key: "sku", label: "SKU", required: true, aliases: ["sku", "item code", "product code", "code"], example: "SN-2001" },
  { key: "barcode", label: "Barcode", required: true, aliases: ["barcode", "ean", "upc"], example: "6291234567895" },
  { key: "name", label: "Product name", required: true, aliases: ["product name", "name", "description", "item", "product"], example: "Crunchy Dunes Cheese Balls 120g" },
  { key: "category", label: "Category", required: true, aliases: ["category", "group", "product category"], example: "Snacks", hint: Object.values(PRODUCT_CATEGORY_LABELS).join(", ") },
  { key: "supplier", label: "Supplier", required: true, aliases: ["supplier", "vendor", "brand owner"], example: "Emirates Pantry Trading" },
  { key: "purchasePrice", label: "Purchase price (AED)", required: true, aliases: ["purchase price", "cost", "cost price", "buying price"], example: 2.6 },
  { key: "retailPrice", label: "Retail price (AED)", required: true, aliases: ["retail price", "selling price", "price", "rsp"], example: 3.95 },
  { key: "wholesalePrice", label: "Wholesale price (AED)", aliases: ["wholesale price", "trade price", "ws price"], example: 3.55, hint: "Defaults to 90% of retail" },
  { key: "unit", label: "Unit", aliases: ["unit", "uom", "unit of measure"], example: "pack" },
  { key: "unitsPerCarton", label: "Units per carton", aliases: ["units per carton", "pack size", "carton qty", "pcs per carton"], example: 24 },
  { key: "taxRatePercent", label: "VAT %", aliases: ["vat", "vat %", "tax", "tax rate"], example: 5 },
  { key: "minStockLevel", label: "Minimum stock", aliases: ["min stock", "minimum stock", "reorder level"], example: 60 },
  { key: "shelfLifeDays", label: "Shelf life (days)", aliases: ["shelf life", "shelf life days"], example: 180 },
];

function buildProduct(db: DbState, v: Values) {
  const retail = num(v.retailPrice);
  const input = {
    sku: str(v.sku).toUpperCase(),
    barcode: str(v.barcode).replace(/\s/g, ""),
    name: str(v.name),
    category: enumFrom(v.category, PRODUCT_CATEGORY_LABELS, { rice: "rice_grains", oil: "cooking_oils", drinks: "beverages", dairy: "dairy", biscuits: "biscuits_confectionery", canned: "canned_foods", frozen: "frozen_foods", flour: "flour_sugar", sugar: "flour_sugar" }) ?? str(v.category),
    supplier: str(v.supplier),
    purchasePrice: num(v.purchasePrice),
    retailPrice: retail,
    wholesalePrice: num(v.wholesalePrice) ?? (retail ? Math.round(retail * 0.9 * 100) / 100 : undefined),
    unit: (["pcs", "bag", "bottle", "can", "pack", "jar", "box", "tin"].find((u) => norm(u) === norm(v.unit)) ?? (str(v.unit) || "pcs")) as string,
    unitsPerCarton: num(v.unitsPerCarton) ?? 12,
    taxRatePercent: num(v.taxRatePercent) ?? db.settings.tax.defaultRateBps / 100,
    minStockLevel: num(v.minStockLevel) ?? 50,
    vanMinStockLevel: 6,
    shelfLifeDays: num(v.shelfLifeDays) ?? 365,
    weightKg: 1,
    status: "active",
  };
  const r = productSchema.safeParse(input);
  return { errors: zodErrors(r, productFields), parsed: r.success ? r.data : undefined };
}

const employeeFields: FieldDef[] = [
  { key: "code", label: "Employee ID", aliases: ["employee id", "emp id", "staff id", "code"], example: "EMP-0101" },
  { key: "name", label: "Name", required: true, aliases: ["name", "employee name", "full name"], example: "Hamza Iqbal" },
  { key: "email", label: "Email", required: true, aliases: ["email", "e-mail"], example: "hamza.iqbal@pyrex-demo.example" },
  { key: "phone", label: "Phone", required: true, aliases: ["phone", "mobile"], example: "+971 55 222 3344" },
  { key: "role", label: "Role", required: true, aliases: ["role", "designation", "position", "job title"], example: "Sales Representative", hint: Object.values(ROLE_LABELS).join(", ") },
  { key: "territory", label: "Territory", aliases: ["territory", "area"], example: "Dubai South" },
  { key: "joinedOn", label: "Joined on", aliases: ["joined", "joining date", "start date", "date of joining"], example: "2024-03-01" },
];

const vehicleFields: FieldDef[] = [
  { key: "registrationNumber", label: "Registration number", required: true, aliases: ["registration", "plate", "plate number", "reg no", "registration number"], example: "DXB T 55102" },
  { key: "name", label: "Vehicle name", required: true, aliases: ["name", "vehicle", "vehicle name", "van"], example: "Van 11" },
  { key: "type", label: "Type", required: true, aliases: ["type", "vehicle type"], example: "Dry goods van", hint: Object.values(VEHICLE_TYPE_LABELS).join(", ") },
  { key: "make", label: "Make", required: true, aliases: ["make", "brand", "manufacturer"], example: "Toyota" },
  { key: "model", label: "Model", required: true, aliases: ["model"], example: "Hiace" },
  { key: "year", label: "Year", aliases: ["year", "model year"], example: 2023 },
  { key: "capacityKg", label: "Capacity (kg)", aliases: ["capacity", "capacity kg", "payload"], example: 1300 },
  { key: "warehouse", label: "Home warehouse", required: true, aliases: ["warehouse", "home warehouse", "depot", "base"], example: "WH-DXB" },
  { key: "territory", label: "Territory", aliases: ["territory", "area"], example: "Dubai South" },
  { key: "rep", label: "Sales representative", aliases: ["sales rep", "representative", "salesman", "rep"], example: "" },
];

export const IMPORT_DEFS: Record<ImportEntity, ImportDef> = {
  customers: {
    key: "customers",
    label: "Customers",
    description: "Customer master data with contact, address, territory, representative and credit terms.",
    fields: customerFields,
    allowUpdate: true,
    duplicateRule: "Matched by Customer ID, or by business name + phone.",
    validate: buildCustomer,
    identity: (v) => (str(v.code) ? `code:${norm(v.code)}` : `np:${norm(v.businessName)}|${norm(String(v.phone ?? "").replace(/\D/g, ""))}`),
    findExisting: (db, v) => {
      const byCode = str(v.code) ? db.customers.find((c) => norm(c.code) === norm(v.code)) : undefined;
      const digits = str(v.phone).replace(/\D/g, "");
      const c = byCode ?? db.customers.find((x) => norm(x.businessName) === norm(v.businessName) && x.phone.replace(/\D/g, "") === digits);
      return c ? { id: c.id, label: `${c.code} · ${c.businessName}` } : undefined;
    },
    applyBatch: sequential((db, ctx, p, id) => upsertCustomer(db, ctx, p as z.output<typeof customerSchema>, id)),
  },
  products: {
    key: "products",
    label: "Products",
    description: "Product catalog with SKU, barcode, category, supplier, prices and packing.",
    fields: productFields,
    allowUpdate: true,
    duplicateRule: "Matched by SKU.",
    validate: buildProduct,
    identity: (v) => `sku:${norm(v.sku)}`,
    findExisting: (db, v) => {
      const p = db.products.find((x) => norm(x.sku) === norm(v.sku));
      return p ? { id: p.id, label: `${p.sku} · ${p.name}` } : undefined;
    },
    applyBatch: sequential((db, ctx, p, id) => upsertProduct(db, ctx, p as z.output<typeof productSchema>, id)),
  },
  opening_inventory: {
    key: "opening_inventory",
    label: "Opening inventory",
    description: "Stock on hand per warehouse, SKU and batch, with expiry dates.",
    fields: [
      { key: "warehouse", label: "Warehouse", required: true, aliases: ["warehouse", "warehouse code", "location", "store"], example: "WH-DXB" },
      { key: "sku", label: "SKU", required: true, aliases: ["sku", "item code", "product code"], example: "SN-2001" },
      { key: "batchNumber", label: "Batch number", required: true, aliases: ["batch", "batch number", "lot", "lot number"], example: "SN2611-A01" },
      { key: "manufacturedOn", label: "Manufactured on", aliases: ["mfg date", "manufactured", "production date", "manufacturing date"], example: "2026-10-01" },
      { key: "expiresOn", label: "Expiry date", required: true, aliases: ["expiry", "expiry date", "exp date", "best before"], example: "2027-04-01" },
      { key: "quantity", label: "Quantity", required: true, aliases: ["quantity", "qty", "stock", "on hand"], example: 240 },
      { key: "unitCost", label: "Unit cost (AED)", aliases: ["unit cost", "cost"], example: 2.6, hint: "Defaults to product purchase price" },
    ],
    allowUpdate: false,
    duplicateRule: "A batch number already stocked for the same product is treated as a duplicate and skipped.",
    validate: (db, v) => {
      const errors: string[] = [];
      const wh = findWarehouse(db, v.warehouse);
      const p = findProduct(db, v.sku);
      if (!wh) errors.push(`Warehouse "${str(v.warehouse)}" not found`);
      if (!p) errors.push(`SKU "${str(v.sku)}" not found — import products first`);
      const qty = num(v.quantity);
      if (!qty || !Number.isInteger(qty) || qty <= 0) errors.push("Quantity must be a positive whole number");
      const exp = parseDateCell(v.expiresOn);
      const mfg = parseDateCell(v.manufacturedOn) ?? (exp && exp !== "invalid" && p ? toISODate(new Date(new Date(exp).getTime() - p.shelfLifeDays * 86400000)) : undefined);
      if (!exp || exp === "invalid") errors.push("Expiry date is missing or invalid");
      if (mfg === "invalid") errors.push("Manufacturing date is invalid");
      if (exp && mfg && exp !== "invalid" && mfg !== "invalid" && exp <= mfg) errors.push("Expiry must be after manufacturing date");
      if (!str(v.batchNumber)) errors.push("Batch number is required");
      const cost = num(v.unitCost);
      if (cost !== undefined && (Number.isNaN(cost) || cost <= 0)) errors.push("Unit cost must be greater than zero");
      if (errors.length) return { errors };
      return { errors, parsed: { warehouseId: wh!.id, productId: p!.id, batchNumber: str(v.batchNumber), manufacturedOn: mfg!, expiresOn: exp!, quantity: qty!, unitCost: cost ? toMinor(cost) : p!.purchasePrice } };
    },
    identity: (v) => `${norm(v.warehouse)}|${norm(v.sku)}|${norm(v.batchNumber)}`,
    findExisting: (db, v) => {
      const p = findProduct(db, v.sku);
      const b = p && db.batches.find((x) => x.productId === p.id && norm(x.batchNumber) === norm(v.batchNumber));
      return b ? { id: b.id, label: `Batch ${b.batchNumber} already exists` } : undefined;
    },
    applyBatch: (db, ctx, rows) => {
      const byWh = new Map<string, { productId: string; batchNumber: string; manufacturedOn: string; expiresOn: string; quantity: number; unitCost: number }[]>();
      for (const r of rows) {
        const p = r.parsed as { warehouseId: string } & { productId: string; batchNumber: string; manufacturedOn: string; expiresOn: string; quantity: number; unitCost: number };
        byWh.set(p.warehouseId, [...(byWh.get(p.warehouseId) ?? []), p]);
      }
      for (const [warehouseId, items] of byWh) receiveStock(db, ctx, { warehouseId, items, note: "Opening inventory (Excel import)", referenceType: "import" });
      return { created: rows.length, updated: 0 };
    },
  },
  opening_balances: {
    key: "opening_balances",
    label: "Customer opening balances",
    description: "Outstanding balances carried over from spreadsheets, aged from their as-of date.",
    fields: [
      { key: "customer", label: "Customer ID or name", required: true, aliases: ["customer id", "customer code", "customer", "customer name", "account"], example: "CUS-0012" },
      { key: "amount", label: "Balance (AED)", required: true, aliases: ["balance", "amount", "opening balance", "outstanding"], example: 2450.5 },
      { key: "asOf", label: "Balance date", aliases: ["date", "as of", "balance date", "due date"], example: "2026-09-30" },
    ],
    allowUpdate: true,
    duplicateRule: "Customers that already carry an opening balance are duplicates; update replaces it (only if nothing has been paid against it).",
    validate: (db, v) => {
      const errors: string[] = [];
      const c = findCustomer(db, v.customer);
      if (!c) errors.push(`Customer "${str(v.customer)}" not found`);
      const amount = num(v.amount);
      if (amount === undefined || Number.isNaN(amount) || amount < 0) errors.push("Balance must be zero or more");
      const asOf = parseDateCell(v.asOf);
      if (asOf === "invalid") errors.push("Balance date is invalid");
      if (c && db.payments.some((p) => p.customerId === c.id && !p.invoiceId && p.status === "completed") && c.openingBalance > 0) errors.push("Payments already recorded against the existing opening balance — cannot replace");
      return errors.length ? { errors } : { errors, parsed: { customerId: c!.id, amount: toMinor(amount!), asOf } };
    },
    identity: (v) => `c:${norm(v.customer)}`,
    findExisting: (db, v) => {
      const c = findCustomer(db, v.customer);
      return c && c.openingBalance > 0 ? { id: c.id, label: `${c.businessName} already has an opening balance` } : undefined;
    },
    applyBatch: sequential((db, ctx, parsed) => {
      const p = parsed as { customerId: string; amount: number; asOf?: string };
      const c = db.customers.find((x) => x.id === p.customerId)!;
      c.openingBalance = p.amount;
      c.openingBalanceAsOf = p.asOf;
      c.updatedAt = ctx.now.toISOString();
      audit(db, ctx, { txnId: ctx.newId(), action: "customer.opening_balance", entityType: "customer", entityId: c.id, summary: `Opening balance set to ${p.amount / 100} AED (import)` });
    }),
  },
  sales: {
    key: "sales",
    label: "Historical sales",
    description: "Past sales from spreadsheets, one row per invoice line. Recorded as completed orders and invoices without moving stock.",
    fields: [
      { key: "reference", label: "Invoice / reference no.", required: true, aliases: ["invoice", "invoice no", "reference", "ref", "bill no", "invoice number"], example: "XL-2026-0001" },
      { key: "date", label: "Date", required: true, aliases: ["date", "invoice date", "sale date"], example: "2026-10-15" },
      { key: "customer", label: "Customer ID or name", required: true, aliases: ["customer id", "customer", "customer code", "customer name"], example: "CUS-0003" },
      { key: "sku", label: "SKU", required: true, aliases: ["sku", "item code", "product code"], example: "RG-1001" },
      { key: "quantity", label: "Quantity", required: true, aliases: ["quantity", "qty"], example: 10 },
      { key: "unitPrice", label: "Unit price (AED)", required: true, aliases: ["unit price", "price", "rate"], example: 39.75 },
      { key: "discountPercent", label: "Discount %", aliases: ["discount", "discount %", "disc"], example: 0 },
      { key: "paymentMethod", label: "Payment method", aliases: ["payment", "payment method", "mode", "terms"], example: "Cash" },
      { key: "rep", label: "Sales representative", aliases: ["sales rep", "salesman", "rep"], example: "Arjun Menon" },
    ],
    allowUpdate: false,
    duplicateRule: "A reference number already imported is skipped (lines of the same reference are grouped into one order).",
    validate: (db, v) => {
      const errors: string[] = [];
      const c = findCustomer(db, v.customer);
      const p = findProduct(db, v.sku);
      if (!c) errors.push(`Customer "${str(v.customer)}" not found`);
      if (!p) errors.push(`SKU "${str(v.sku)}" not found`);
      const date = parseDateCell(v.date);
      if (!date || date === "invalid") errors.push("Date is missing or invalid");
      else if (date > toISODate(new Date())) errors.push("Date cannot be in the future");
      const qty = num(v.quantity);
      if (!qty || !Number.isInteger(qty) || qty <= 0) errors.push("Quantity must be a positive whole number");
      const price = num(v.unitPrice);
      if (price === undefined || Number.isNaN(price) || price < 0) errors.push("Unit price must be zero or more");
      const disc = num(v.discountPercent) ?? 0;
      if (Number.isNaN(disc) || disc < 0 || disc > 100) errors.push("Discount must be 0–100%");
      const method = (enumFrom(v.paymentMethod, { cash: "Cash", credit: "Credit", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque" }) ?? "cash") as PaymentMethod;
      const rep = findEmployee(db, v.rep);
      if (str(v.rep) && !rep) errors.push(`Sales representative "${str(v.rep)}" not found`);
      return errors.length ? { errors } : { errors, parsed: { reference: str(v.reference), date: date!, customerId: c!.id, productId: p!.id, quantity: qty!, unitPrice: toMinor(price!), discountBps: Math.round(disc * 100), method, repId: rep?.id ?? c!.salesRepId } };
    },
    identity: (v) => `${norm(v.reference)}|${norm(v.sku)}`,
    findExisting: (db, v) => {
      const o = db.orders.find((x) => x.externalRef && norm(x.externalRef) === norm(v.reference));
      return o ? { id: o.id, label: `Already imported as ${o.orderNumber}` } : undefined;
    },
    applyBatch: (db, ctx, rows) => {
      type P = { reference: string; date: string; customerId: string; productId: string; quantity: number; unitPrice: number; discountBps: number; method: PaymentMethod; repId?: string };
      const groups = new Map<string, P[]>();
      for (const r of rows) {
        const p = r.parsed as P;
        groups.set(p.reference, [...(groups.get(p.reference) ?? []), p]);
      }
      for (const [ref, lines] of groups) {
        const first = lines[0];
        if (new Set(lines.map((l) => l.customerId)).size > 1) throw new DomainError(`Reference ${ref} has lines for different customers`);
        const when = new Date(`${first.date}T12:00:00`);
        const hctx = { ...ctx, now: when };
        const customer = db.customers.find((c) => c.id === first.customerId)!;
        const wasStatus = customer.status;
        customer.status = "active"; // allow history for since-deactivated accounts
        const merged = new Map<string, P>();
        for (const l of lines) {
          const m = merged.get(l.productId);
          merged.set(l.productId, m ? { ...m, quantity: m.quantity + l.quantity } : l);
        }
        const order = createOrder(db, hctx, {
          type: "pre_order",
          customerId: first.customerId,
          salesRepId: first.repId,
          source: { type: "warehouse", id: db.warehouses[0].id },
          priceTier: "retail",
          paymentMethod: first.method,
          items: [...merged.values()].map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice, discountBps: l.discountBps })),
          orderDate: when.toISOString(),
          notes: `Imported from Excel (legacy ref ${ref}) — no stock movement`,
        });
        customer.status = wasStatus;
        order.vehicleId = undefined;
        order.externalRef = ref;
        order.status = "completed";
        order.deliveryStatus = "delivered";
        order.confirmedAt = when.toISOString();
        const inv = createInvoiceForOrder(db, hctx, order);
        if (first.method !== "credit") recordPayment(db, hctx, { customerId: order.customerId, invoiceId: inv.id, amount: inv.total, method: first.method, reference: first.method === "bank_transfer" || first.method === "cheque" ? ref : undefined, collectedBy: first.repId, receivedAt: when.toISOString(), notes: "Historical import" });
      }
      return { created: groups.size, updated: 0 };
    },
  },
  employees: {
    key: "employees",
    label: "Employees",
    description: "Staff records with role, contact details and territory.",
    fields: employeeFields,
    allowUpdate: true,
    duplicateRule: "Matched by email address.",
    validate: (db, v) => {
      const territory = findTerritory(db, v.territory);
      const role = enumFrom(v.role, ROLE_LABELS, { salesman: "sales_rep", "van salesman": "sales_rep", driver: "driver", accounts: "accountant" }) ?? str(v.role);
      const joined = parseDateCell(v.joinedOn) ?? toISODate(new Date());
      const r = employeeSchema.safeParse({ code: str(v.code), name: str(v.name), email: str(v.email), phone: str(v.phone), role, territoryId: territory?.id ?? "", status: "active", joinedOn: joined });
      const errors = zodErrors(r, employeeFields, { territoryId: "territory" });
      if (str(v.territory) && !territory) errors.push(`Territory "${str(v.territory)}" not found`);
      return { errors, parsed: r.success ? r.data : undefined };
    },
    identity: (v) => `e:${norm(v.email)}`,
    findExisting: (db, v) => {
      const e = db.employees.find((x) => norm(x.email) === norm(v.email));
      return e ? { id: e.id, label: `${e.code} · ${e.name}` } : undefined;
    },
    applyBatch: sequential((db, ctx, p, id) => upsertEmployee(db, ctx, p as z.output<typeof employeeSchema>, id)),
  },
  vehicles: {
    key: "vehicles",
    label: "Vehicles",
    description: "Sales vans and trucks with registration, type, capacity and home warehouse.",
    fields: vehicleFields,
    allowUpdate: true,
    duplicateRule: "Matched by registration number.",
    validate: (db, v) => {
      const wh = findWarehouse(db, v.warehouse);
      const territory = findTerritory(db, v.territory);
      const rep = findEmployee(db, v.rep);
      const r = vehicleSchema.safeParse({
        registrationNumber: str(v.registrationNumber),
        name: str(v.name),
        type: enumFrom(v.type, VEHICLE_TYPE_LABELS, { chiller: "chiller_van", reefer: "chiller_van", van: "dry_van", truck: "light_truck" }) ?? str(v.type),
        make: str(v.make),
        model: str(v.model),
        year: num(v.year) ?? new Date().getFullYear(),
        capacityKg: num(v.capacityKg) ?? 1000,
        homeWarehouseId: wh?.id ?? "",
        territoryId: territory?.id ?? "",
        salesRepId: rep?.id ?? "",
        driverId: rep?.id ?? "",
      });
      const errors = zodErrors(r, vehicleFields, { homeWarehouseId: "warehouse", territoryId: "territory", salesRepId: "rep" });
      if (str(v.warehouse) && !wh) errors.push(`Warehouse "${str(v.warehouse)}" not found`);
      if (str(v.rep) && !rep) errors.push(`Sales representative "${str(v.rep)}" not found`);
      return { errors, parsed: r.success ? r.data : undefined };
    },
    identity: (v) => `r:${norm(v.registrationNumber)}`,
    findExisting: (db, v) => {
      const x = db.vehicles.find((y) => norm(y.registrationNumber) === norm(v.registrationNumber));
      return x ? { id: x.id, label: `${x.name} · ${x.registrationNumber}` } : undefined;
    },
    applyBatch: sequential((db, ctx, p, id) => upsertVehicle(db, ctx, p as z.output<typeof vehicleSchema>, id)),
  },
};

/** Auto-maps sheet headers to fields by normalised label/alias. */
export function autoMap(def: ImportDef, headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of def.fields) {
    const candidates = [f.label, f.key, ...f.aliases].map(norm);
    const hit = headers.find((h) => candidates.includes(norm(h))) ?? headers.find((h) => candidates.some((c) => c.length > 3 && norm(h).includes(c)));
    if (hit && !Object.values(map).includes(hit)) map[f.key] = hit;
  }
  return map;
}
