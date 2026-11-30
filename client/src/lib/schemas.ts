import { z } from "zod";

/**
 * Zod schemas shared by forms and the Excel importer. Money fields here are in
 * MAJOR units (e.g. AED 12.50) as typed by users; commands convert to minor units.
 */

const phone = z
  .string()
  .trim()
  .min(7, "Phone number is too short")
  .regex(/^[+\d][\d\s-]{6,}$/, "Use digits, spaces, dashes and an optional leading +");

const money = z.coerce.number({ error: "Enter an amount" }).min(0, "Cannot be negative").max(100_000_000);

export const CUSTOMER_CATEGORIES = ["supermarket", "grocery", "restaurant", "cafeteria", "hotel", "wholesaler", "retail"] as const;
export const PRODUCT_CATEGORIES = [
  "rice_grains",
  "cooking_oils",
  "beverages",
  "dairy",
  "snacks",
  "biscuits_confectionery",
  "canned_foods",
  "frozen_foods",
  "spices",
  "flour_sugar",
] as const;
export const UNITS = ["pcs", "bag", "bottle", "can", "pack", "jar", "box", "tin"] as const;
export const EMIRATES = ["Dubai", "Sharjah", "Abu Dhabi", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;

export const customerSchema = z.object({
  code: z.string().trim().optional(),
  businessName: z.string().trim().min(2, "Business name is required"),
  contactPerson: z.string().trim().min(2, "Contact person is required"),
  phone,
  email: z.union([z.literal(""), z.email("Invalid email")]).optional(),
  category: z.enum(CUSTOMER_CATEGORIES, { error: "Choose a category" }),
  segment: z.enum(["key_account", "growth", "standard", "at_risk"]).default("standard"),
  trn: z
    .union([z.literal(""), z.string().regex(/^\d{15}$/, "TRN must be 15 digits")])
    .optional(),
  line1: z.string().trim().min(2, "Address is required"),
  area: z.string().trim().min(2, "Area is required"),
  city: z.string().trim().min(2, "City is required"),
  emirate: z.enum(EMIRATES, { error: "Choose an emirate" }),
  lat: z.coerce.number().min(22).max(27, "Latitude outside UAE range"),
  lng: z.coerce.number().min(51).max(57, "Longitude outside UAE range"),
  territoryId: z.string().optional(),
  salesRepId: z.string().optional(),
  creditLimit: money,
  paymentTermsDays: z.coerce.number().int().min(0).max(180),
  openingBalance: money.default(0),
  status: z.enum(["active", "inactive", "on_hold"]).default("active"),
});
export type CustomerForm = z.input<typeof customerSchema>;
export type CustomerValues = z.output<typeof customerSchema>;

export const productSchema = z
  .object({
    sku: z.string().trim().min(3, "SKU is required"),
    barcode: z.string().trim().regex(/^\d{8,14}$/, "Barcode must be 8–14 digits"),
    name: z.string().trim().min(2, "Product name is required"),
    category: z.enum(PRODUCT_CATEGORIES, { error: "Choose a category" }),
    supplier: z.string().trim().min(2, "Supplier is required"),
    imageUrl: z.string().optional(),
    purchasePrice: money.refine((v) => v > 0, "Purchase price must be > 0"),
    retailPrice: money.refine((v) => v > 0, "Retail price must be > 0"),
    wholesalePrice: money.refine((v) => v > 0, "Wholesale price must be > 0"),
    unit: z.enum(UNITS),
    unitsPerCarton: z.coerce.number().int().min(1).max(500),
    taxRatePercent: z.coerce.number().min(0).max(100),
    minStockLevel: z.coerce.number().int().min(0),
    vanMinStockLevel: z.coerce.number().int().min(0).default(10),
    shelfLifeDays: z.coerce.number().int().min(1).default(365),
    weightKg: z.coerce.number().min(0).default(1),
    status: z.enum(["active", "discontinued"]).default("active"),
  })
  .refine((v) => v.wholesalePrice <= v.retailPrice, { message: "Wholesale price should not exceed retail price", path: ["wholesalePrice"] });
export type ProductForm = z.input<typeof productSchema>;
export type ProductValues = z.output<typeof productSchema>;

export const vehicleSchema = z.object({
  registrationNumber: z.string().trim().toUpperCase().regex(/^[A-Z]{2,3} ?[A-Z0-9]{0,2} ?\d{1,6}$/, "Format like DXB K 48213"),
  name: z.string().trim().min(2, "Vehicle name is required"),
  type: z.enum(["chiller_van", "dry_van", "pickup", "light_truck"]),
  make: z.string().trim().min(2),
  model: z.string().trim().min(1),
  year: z.coerce.number().int().min(2000).max(2030),
  driverId: z.string().optional(),
  salesRepId: z.string().optional(),
  territoryId: z.string().optional(),
  homeWarehouseId: z.string().min(1, "Choose a home warehouse"),
  capacityKg: z.coerce.number().int().min(100).max(10000),
});
export type VehicleForm = z.input<typeof vehicleSchema>;
export type VehicleValues = z.output<typeof vehicleSchema>;

export const employeeSchema = z.object({
  code: z.string().trim().optional(),
  name: z.string().trim().min(2, "Name is required"),
  phone,
  email: z.email("Invalid email"),
  role: z.enum(["super_admin", "general_manager", "sales_manager", "warehouse_manager", "accountant", "dispatcher", "sales_rep", "driver"]),
  territoryId: z.string().optional(),
  vehicleId: z.string().optional(),
  status: z.enum(["active", "on_leave", "inactive"]).default("active"),
  joinedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
});
export type EmployeeForm = z.input<typeof employeeSchema>;
export type EmployeeValues = z.output<typeof employeeSchema>;

export const paymentSchema = z
  .object({
    customerId: z.string().min(1, "Choose a customer"),
    invoiceId: z.string().optional(),
    amount: z.coerce.number().positive("Amount must be greater than zero"),
    method: z.enum(["cash", "bank_transfer", "card", "cheque"]),
    reference: z.string().trim().optional(),
    collectedBy: z.string().optional(),
    notes: z.string().optional(),
  })
  .refine((v) => !["bank_transfer", "cheque"].includes(v.method) || !!v.reference, {
    message: "Reference is required for bank transfers and cheques",
    path: ["reference"],
  });
export type PaymentForm = z.input<typeof paymentSchema>;
export type PaymentValues = z.output<typeof paymentSchema>;

export const targetSchema = z.object({
  period: z.enum(["daily", "monthly"]),
  scope: z.enum(["sales_rep", "vehicle", "territory"]),
  scopeId: z.string().min(1, "Choose who the target applies to"),
  periodStart: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Choose a period"),
  amount: money.refine((v) => v > 0, "Target must be greater than zero"),
});
export type TargetForm = z.input<typeof targetSchema>;
export type TargetValues = z.output<typeof targetSchema>;
