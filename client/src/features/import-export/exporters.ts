import type { DbState } from "@/types/domain";
import { exportWorkbook, stamp, type Row } from "@/lib/excel";
import { fromMinor } from "@/lib/money";
import { CUSTOMER_CATEGORY_LABELS, MOVEMENT_LABELS, PAYMENT_METHOD_LABELS, PRODUCT_CATEGORY_LABELS, statusLabel } from "@/lib/labels";
import { effectiveInvoiceStatus, invoiceBalance } from "@/lib/domain/invoices";
import { customerOutstanding, openingBalanceOutstanding } from "@/lib/domain/payments";
import { stockByProduct } from "@/lib/domain/inventory";
import { type DateRange, inRange } from "@/lib/dates";
import { IMPORT_DEFS, type ImportEntity } from "./import-definitions";

export interface ExportDef {
  key: string;
  label: string;
  description: string;
  dated: boolean;
  build: (db: DbState, range: DateRange) => { name: string; rows: Row[] }[];
}

const name = (db: DbState) => ({
  c: (id?: string) => db.customers.find((x) => x.id === id)?.businessName ?? "",
  e: (id?: string) => db.employees.find((x) => x.id === id)?.name ?? "",
  v: (id?: string) => db.vehicles.find((x) => x.id === id)?.name ?? "",
  p: (id?: string) => db.products.find((x) => x.id === id),
});

export const EXPORTS: ExportDef[] = [
  {
    key: "customers",
    label: "Customers",
    description: "Master data, territories, reps and credit terms",
    dated: false,
    build: (db) => [
      {
        name: "Customers",
        rows: db.customers.map((c) => ({
          "Customer ID": c.code,
          "Business name": c.businessName,
          "Contact person": c.contactPerson,
          Phone: c.phone,
          Email: c.email ?? "",
          Category: CUSTOMER_CATEGORY_LABELS[c.category],
          Address: c.address.line1,
          Area: c.address.area,
          City: c.address.city,
          Emirate: c.address.emirate,
          Latitude: c.location.lat,
          Longitude: c.location.lng,
          Territory: db.territories.find((t) => t.id === c.territoryId)?.name ?? "",
          "Sales rep": name(db).e(c.salesRepId),
          "Credit limit (AED)": fromMinor(c.creditLimit),
          "Payment terms (days)": c.paymentTermsDays,
          Status: c.status,
        })),
      },
    ],
  },
  {
    key: "catalog",
    label: "Product catalog",
    description: "SKUs, barcodes, prices, VAT and packing",
    dated: false,
    build: (db) => [
      {
        name: "Catalog",
        rows: db.products.map((p) => ({ SKU: p.sku, Barcode: p.barcode, "Product name": p.name, Category: PRODUCT_CATEGORY_LABELS[p.category], Supplier: p.supplier, "Purchase price (AED)": fromMinor(p.purchasePrice), "Retail price (AED)": fromMinor(p.retailPrice), "Wholesale price (AED)": fromMinor(p.wholesalePrice), Unit: p.unit, "Units per carton": p.unitsPerCarton, "VAT %": p.taxRateBps / 100, "Min stock": p.minStockLevel, Status: p.status })),
      },
    ],
  },
  {
    key: "inventory",
    label: "Inventory",
    description: "Stock by location and batch, plus valuation",
    dated: false,
    build: (db) => {
      const n = name(db);
      const summary = stockByProduct(db, {}, new Date());
      return [
        {
          name: "Summary",
          rows: db.products.map((p) => {
            const s = summary.get(p.id);
            return { SKU: p.sku, Product: p.name, "On hand (saleable)": s?.saleable ?? 0, Reserved: s?.reserved ?? 0, Available: s?.available ?? 0, Damaged: s?.damaged ?? 0, Expired: s?.expired ?? 0, "Value at cost (AED)": fromMinor(s?.value ?? 0) };
          }),
        },
        {
          name: "By batch & location",
          rows: db.balances
            .filter((b) => b.quantity > 0)
            .map((b) => {
              const batch = db.batches.find((x) => x.id === b.batchId)!;
              return { Location: b.location.type === "vehicle" ? n.v(b.location.id) : db.warehouses.find((w) => w.id === b.location.id)?.code ?? "", SKU: n.p(b.productId)?.sku, Product: n.p(b.productId)?.name, Batch: batch.batchNumber, Expiry: batch.expiresOn, Condition: b.condition, Quantity: b.quantity, Reserved: b.reserved, "Unit cost (AED)": fromMinor(batch.unitCost) };
            }),
        },
      ];
    },
  },
  {
    key: "orders",
    label: "Sales orders",
    description: "Orders with line items",
    dated: true,
    build: (db, range) => {
      const n = name(db);
      const orders = db.orders.filter((o) => inRange(o.orderDate, range));
      return [
        { name: "Orders", rows: orders.map((o) => ({ Order: o.orderNumber, Date: o.orderDate, Type: o.type, Status: o.status, Customer: n.c(o.customerId), "Sales rep": n.e(o.salesRepId), Van: n.v(o.vehicleId), "Payment method": PAYMENT_METHOD_LABELS[o.paymentMethod], "Payment status": o.paymentStatus, "Delivery status": o.deliveryStatus, "Net (AED)": fromMinor(o.total - o.taxTotal), "VAT (AED)": fromMinor(o.taxTotal), "Total (AED)": fromMinor(o.total) })) },
        { name: "Lines", rows: orders.flatMap((o) => o.items.map((i) => ({ Order: o.orderNumber, SKU: n.p(i.productId)?.sku, Product: n.p(i.productId)?.name, Qty: i.quantity, "Unit price (AED)": fromMinor(i.unitPrice), "Discount (AED)": fromMinor(i.lineDiscount), "VAT (AED)": fromMinor(i.lineTax), "Total (AED)": fromMinor(i.lineTotal) }))) },
      ];
    },
  },
  {
    key: "invoices",
    label: "Invoices",
    description: "Invoice register with balances",
    dated: true,
    build: (db, range) => [
      {
        name: "Invoices",
        rows: db.invoices
          .filter((i) => inRange(`${i.issueDate}T12:00:00`, range))
          .map((i) => ({ Invoice: i.invoiceNumber, Customer: name(db).c(i.customerId), Issued: i.issueDate, Due: i.dueDate, Status: statusLabel(effectiveInvoiceStatus(i, new Date())), "Subtotal (AED)": fromMinor(i.subtotal), "Discount (AED)": fromMinor(i.discountTotal), "VAT (AED)": fromMinor(i.taxTotal), "Total (AED)": fromMinor(i.total), "Paid (AED)": fromMinor(i.amountPaid), "Credited (AED)": fromMinor(i.amountCredited), "Balance (AED)": fromMinor(i.status === "cancelled" ? 0 : invoiceBalance(i)) })),
      },
    ],
  },
  {
    key: "payments",
    label: "Payment collections",
    description: "Receipts by method, rep and van",
    dated: true,
    build: (db, range) => [
      {
        name: "Collections",
        rows: db.payments
          .filter((p) => inRange(p.receivedAt, range))
          .map((p) => ({ Receipt: p.receiptNumber, Date: p.receivedAt, Customer: name(db).c(p.customerId), Invoice: db.invoices.find((i) => i.id === p.invoiceId)?.invoiceNumber ?? "Opening balance", Method: PAYMENT_METHOD_LABELS[p.method], Reference: p.reference ?? "", "Collected by": name(db).e(p.collectedBy) || "Office", Van: name(db).v(p.vehicleId), "Amount (AED)": fromMinor(p.amount), Status: p.status })),
      },
    ],
  },
  {
    key: "balances",
    label: "Customer balances",
    description: "Outstanding per customer vs credit limit",
    dated: false,
    build: (db) => [
      {
        name: "Balances",
        rows: db.customers
          .map((c) => ({ "Customer ID": c.code, Customer: c.businessName, "Sales rep": name(db).e(c.salesRepId), "Credit limit (AED)": fromMinor(c.creditLimit), "Opening balance due (AED)": fromMinor(openingBalanceOutstanding(db, c.id)), "Total outstanding (AED)": fromMinor(customerOutstanding(db, c.id)) }))
          .filter((r) => r["Total outstanding (AED)"] > 0),
      },
    ],
  },
  {
    key: "deliveries",
    label: "Deliveries",
    description: "Delivery assignments and outcomes",
    dated: true,
    build: (db, range) => [
      {
        name: "Deliveries",
        rows: db.deliveries
          .filter((d) => inRange(d.scheduledFor, range))
          .map((d) => ({ Delivery: d.deliveryNumber, Order: db.orders.find((o) => o.id === d.orderId)?.orderNumber, Customer: name(db).c(d.customerId), Scheduled: d.scheduledFor, Vehicle: name(db).v(d.vehicleId), Driver: name(db).e(d.driverId), Status: statusLabel(d.status), Completed: d.completedAt ?? "", "Failure reason": d.failureReason ?? "" })),
      },
    ],
  },
  {
    key: "settlements",
    label: "Settlements",
    description: "Daily van settlements with cash and stock variance",
    dated: true,
    build: (db, range) => [
      {
        name: "Settlements",
        rows: db.settlements
          .filter((s) => inRange(`${s.date}T12:00:00`, range))
          .map((s) => ({ Settlement: s.number, Date: s.date, Van: name(db).v(s.vehicleId), Rep: name(db).e(s.salesRepId), Status: s.status, "Total sales (AED)": fromMinor(s.totalSales), "Cash sales (AED)": fromMinor(s.cashSales), "Credit sales (AED)": fromMinor(s.creditSales), "Collected (AED)": fromMinor(s.paymentsCollected), "Expected cash (AED)": fromMinor(s.expectedCash), "Actual cash (AED)": fromMinor(s.actualCash), "Cash variance (AED)": fromMinor(s.cashDiscrepancy), "Stock variance (units)": s.stockDiscrepancyUnits })),
      },
    ],
  },
  {
    key: "movements",
    label: "Stock movement ledger",
    description: "Every inventory movement with transaction IDs",
    dated: true,
    build: (db, range) => [
      {
        name: "Movements",
        rows: db.movements
          .filter((m) => inRange(m.createdAt, range))
          .map((m) => ({ Date: m.createdAt, Transaction: m.txnId, Type: MOVEMENT_LABELS[m.type], SKU: name(db).p(m.productId)?.sku, Batch: db.batches.find((b) => b.id === m.batchId)?.batchNumber, From: m.from ? `${m.from.type}:${m.from.type === "vehicle" ? name(db).v(m.from.id) : db.warehouses.find((w) => w.id === m.from!.id)?.code}:${m.from.condition}` : "", To: m.to ? `${m.to.type}:${m.to.type === "vehicle" ? name(db).v(m.to.id) : db.warehouses.find((w) => w.id === m.to!.id)?.code}:${m.to.condition}` : "", Quantity: m.quantity, By: m.createdBy })),
      },
    ],
  },
];

export function runExport(def: ExportDef, db: DbState, range: DateRange) {
  exportWorkbook(`${def.key}-${stamp()}`, def.build(db, range));
}

/** Downloadable import template: headers, two example rows and an instructions sheet. */
export function downloadTemplate(entity: ImportEntity) {
  const def = IMPORT_DEFS[entity];
  const header = def.fields.map((f) => f.label);
  const example = Object.fromEntries(def.fields.map((f) => [f.label, f.example])) as Row;
  exportWorkbook(`template-${entity}`, [
    { name: def.label, rows: [example], header },
    {
      name: "Instructions",
      rows: def.fields.map((f) => ({ Column: f.label, Required: f.required ? "Yes" : "No", "Also recognised as": f.aliases.join(", "), Notes: f.hint ?? "" })).concat([{ Column: "Duplicates", Required: "", "Also recognised as": "", Notes: def.duplicateRule }]),
    },
  ]);
}
