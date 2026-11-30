/**
 * Shared domain model for Pyrex Distribution Pro.
 *
 * These types mirror the shared backend contract (docs/data-contract.md and
 * supabase/migrations). Conventions:
 *  - `id` fields are UUID v4 strings.
 *  - Timestamps are ISO 8601 strings in UTC; `date` fields are `YYYY-MM-DD`.
 *  - Monetary amounts are integer minor units (fils for AED) with an explicit
 *    `currency` code on the owning record.
 *  - Tax rates are expressed in basis points (500 = 5.00%).
 *  - Every state-changing business transaction stamps a `txnId` so all rows it
 *    produced (movements, ledger rows, audit) can be traced together.
 */

export type UUID = string;
export type ISODateTime = string;
export type ISODate = string;
export type Minor = number;
export type CurrencyCode = "AED" | "SAR" | "OMR" | "USD";

export interface Timestamps {
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

// ---------------------------------------------------------------- Users & roles

export type Role =
  | "super_admin"
  | "general_manager"
  | "sales_manager"
  | "warehouse_manager"
  | "accountant"
  | "dispatcher"
  | "sales_rep"
  | "driver";

export interface AppUser extends Timestamps {
  id: UUID;
  name: string;
  email: string;
  role: Role;
  employeeId?: UUID;
  active: boolean;
}

// ---------------------------------------------------------------- Org structure

export interface Warehouse extends Timestamps {
  id: UUID;
  code: string;
  name: string;
  address: string;
  emirate: string;
  location: GeoPoint;
  active: boolean;
}

export interface Territory {
  id: UUID;
  name: string;
  emirate: string;
  color: string;
}

export type EmployeeStatus = "active" | "on_leave" | "inactive";

export interface Employee extends Timestamps {
  id: UUID;
  code: string;
  name: string;
  photoUrl?: string;
  phone: string;
  email: string;
  role: Role;
  territoryId?: UUID;
  vehicleId?: UUID;
  status: EmployeeStatus;
  joinedOn: ISODate;
}

// ---------------------------------------------------------------- Fleet

export type VehicleStatus =
  | "active"
  | "on_delivery"
  | "at_customer"
  | "idle"
  | "offline"
  | "returning";

export type VehicleType = "chiller_van" | "dry_van" | "pickup" | "light_truck";

export interface Vehicle extends Timestamps {
  id: UUID;
  registrationNumber: string;
  name: string;
  type: VehicleType;
  make: string;
  model: string;
  year: number;
  driverId?: UUID;
  salesRepId?: UUID;
  territoryId?: UUID;
  homeWarehouseId: UUID;
  capacityKg: number;
  status: VehicleStatus;
  active: boolean;
  lastLocation?: GeoPoint & { recordedAt: ISODateTime };
}

export interface LocationEvent {
  id: UUID;
  vehicleId: UUID;
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number;
  recordedAt: ISODateTime;
  source: "simulator" | "mobile_app";
}

// ---------------------------------------------------------------- Customers

export type CustomerCategory =
  | "supermarket"
  | "grocery"
  | "restaurant"
  | "cafeteria"
  | "hotel"
  | "wholesaler"
  | "retail";

export type CustomerStatus = "active" | "inactive" | "on_hold";
export type CustomerSegment = "key_account" | "growth" | "standard" | "at_risk";

export interface CustomerNote {
  id: UUID;
  text: string;
  author: string;
  createdAt: ISODateTime;
}

export interface FollowUp {
  id: UUID;
  dueDate: ISODate;
  text: string;
  assignedTo?: UUID;
  done: boolean;
  createdAt: ISODateTime;
}

export interface Customer extends Timestamps {
  id: UUID;
  code: string;
  businessName: string;
  contactPerson: string;
  phone: string;
  email?: string;
  category: CustomerCategory;
  segment: CustomerSegment;
  trn?: string;
  address: {
    line1: string;
    area: string;
    city: string;
    emirate: string;
    poBox?: string;
  };
  location: GeoPoint;
  territoryId?: UUID;
  salesRepId?: UUID;
  creditLimit: Minor;
  paymentTermsDays: number;
  /** Balance migrated from legacy spreadsheets; settled by payments not tied to an invoice. */
  openingBalance: Minor;
  /** Date the migrated opening balance fell due; used for aging. */
  openingBalanceAsOf?: ISODate;
  status: CustomerStatus;
  notes: CustomerNote[];
  followUps: FollowUp[];
}

// ---------------------------------------------------------------- Products & stock

export type ProductCategory =
  | "rice_grains"
  | "cooking_oils"
  | "beverages"
  | "dairy"
  | "snacks"
  | "biscuits_confectionery"
  | "canned_foods"
  | "frozen_foods"
  | "spices"
  | "flour_sugar";

export type UnitOfMeasure = "pcs" | "bag" | "bottle" | "can" | "pack" | "jar" | "box" | "tin";

export interface Product extends Timestamps {
  id: UUID;
  sku: string;
  barcode: string;
  name: string;
  category: ProductCategory;
  supplier: string;
  imageUrl?: string;
  purchasePrice: Minor;
  retailPrice: Minor;
  wholesalePrice: Minor;
  unit: UnitOfMeasure;
  unitsPerCarton: number;
  taxRateBps: number;
  minStockLevel: number;
  /** Minimum quantity a van should carry before a replenishment alert fires. */
  vanMinStockLevel: number;
  shelfLifeDays: number;
  weightKg: number;
  status: "active" | "discontinued";
}

export interface ProductBatch {
  id: UUID;
  productId: UUID;
  batchNumber: string;
  manufacturedOn: ISODate;
  expiresOn: ISODate;
  receivedAt: ISODateTime;
  supplier: string;
  unitCost: Minor;
}

export type LocationType = "warehouse" | "vehicle";

export interface StockLocation {
  type: LocationType;
  id: UUID;
}

/** Saleable stock is the only condition that may be sold or transferred for sale. */
export type StockCondition = "saleable" | "damaged" | "expired" | "quarantine";

/**
 * Quantity of one batch at one location in one condition. Van rows form the
 * contract's `van_inventory` view; warehouse rows the warehouse inventory.
 */
export interface InventoryBalance {
  id: UUID;
  productId: UUID;
  batchId: UUID;
  location: StockLocation;
  condition: StockCondition;
  quantity: number;
  /** Quantity committed to confirmed pre-orders not yet delivered. */
  reserved: number;
  updatedAt: ISODateTime;
}

export type MovementType =
  | "stock_received"
  | "stock_issued"
  | "van_loading"
  | "van_unloading"
  | "warehouse_transfer"
  | "sale"
  | "customer_return"
  | "damaged"
  | "expired"
  | "adjustment";

export interface InventoryMovement {
  id: UUID;
  txnId: UUID;
  type: MovementType;
  productId: UUID;
  batchId: UUID;
  quantity: number;
  from?: StockLocation & { condition: StockCondition };
  to?: StockLocation & { condition: StockCondition };
  referenceType?: "sales_order" | "stock_transfer" | "product_return" | "settlement" | "import" | "manual";
  referenceId?: UUID;
  unitCost: Minor;
  note?: string;
  createdBy: string;
  createdAt: ISODateTime;
}

export type TransferType = "van_loading" | "van_unloading" | "warehouse_transfer";

export interface StockTransferItem {
  productId: UUID;
  batchId: UUID;
  quantity: number;
}

export interface StockTransfer {
  id: UUID;
  number: string;
  txnId: UUID;
  type: TransferType;
  from: StockLocation;
  to: StockLocation;
  items: StockTransferItem[];
  note?: string;
  createdBy: string;
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------- Routes & visits

export type RouteStatus = "planned" | "in_progress" | "completed" | "cancelled";

export interface Route extends Timestamps {
  id: UUID;
  code: string;
  name: string;
  date: ISODate;
  vehicleId: UUID;
  salesRepId?: UUID;
  territoryId?: UUID;
  startWarehouseId: UUID;
  status: RouteStatus;
  /** Mock planning figures — straight-line distance with a road factor, not routing-engine output. */
  estimatedDistanceKm: number;
  estimatedDurationMin: number;
}

export type RouteStopStatus = "pending" | "arrived" | "completed" | "skipped";

export interface RouteStop {
  id: UUID;
  routeId: UUID;
  customerId: UUID;
  sequence: number;
  plannedArrival: ISODateTime;
  plannedDurationMin: number;
  status: RouteStopStatus;
  arrivedAt?: ISODateTime;
  departedAt?: ISODateTime;
  legDistanceKm: number;
  legDurationMin: number;
}

export type VisitStatus = "scheduled" | "in_progress" | "completed" | "missed";

export interface CustomerVisit extends Timestamps {
  id: UUID;
  customerId: UUID;
  salesRepId: UUID;
  vehicleId?: UUID;
  routeStopId?: UUID;
  scheduledAt: ISODateTime;
  checkInAt?: ISODateTime;
  checkOutAt?: ISODateTime;
  status: VisitStatus;
  location?: GeoPoint;
  notes?: string;
  followUpRequired: boolean;
}

// ---------------------------------------------------------------- Sales

export type OrderType = "van_sale" | "pre_order" | "wholesale";
export type PaymentMethod = "cash" | "credit" | "bank_transfer" | "card" | "cheque";
export type PriceTier = "retail" | "wholesale";
export type OrderStatus = "draft" | "confirmed" | "completed" | "cancelled";
export type PaymentStatus = "unpaid" | "partially_paid" | "paid";
export type DeliveryStatus =
  | "not_required"
  | "pending"
  | "assigned"
  | "loaded"
  | "out_for_delivery"
  | "delivered"
  | "partially_delivered"
  | "failed"
  | "returned";

export interface SalesOrderItem {
  id: UUID;
  orderId: UUID;
  productId: UUID;
  quantity: number;
  unitPrice: Minor;
  discountBps: number;
  taxRateBps: number;
  lineSubtotal: Minor;
  lineDiscount: Minor;
  lineTax: Minor;
  lineTotal: Minor;
  /** Weighted batch cost at confirmation, used for gross profit. */
  unitCost?: Minor;
  /** Batch allocation recorded when stock was committed (FEFO). */
  allocations?: { batchId: UUID; quantity: number }[];
}

export interface SalesOrder extends Timestamps {
  id: UUID;
  orderNumber: string;
  type: OrderType;
  customerId: UUID;
  salesRepId?: UUID;
  vehicleId?: UUID;
  source: StockLocation;
  priceTier: PriceTier;
  paymentMethod: PaymentMethod;
  orderDate: ISODateTime;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  currency: CurrencyCode;
  orderDiscountBps: number;
  subtotal: Minor;
  discountTotal: Minor;
  taxTotal: Minor;
  total: Minor;
  amountPaid: Minor;
  invoiceId?: UUID;
  deliveryId?: UUID;
  txnId?: UUID;
  confirmedAt?: ISODateTime;
  cancelledAt?: ISODateTime;
  cancelReason?: string;
  notes?: string;
  /** Reference from a legacy system (e.g. Excel invoice number) for imported history. */
  externalRef?: string;
  items: SalesOrderItem[];
}

export type InvoiceStatus = "draft" | "unpaid" | "partially_paid" | "paid" | "overdue" | "cancelled";

export interface InvoiceLine {
  productId: UUID;
  description: string;
  quantity: number;
  unitPrice: Minor;
  discount: Minor;
  taxRateBps: number;
  tax: Minor;
  total: Minor;
}

export interface Invoice extends Timestamps {
  id: UUID;
  invoiceNumber: string;
  orderId: UUID;
  customerId: UUID;
  salesRepId?: UUID;
  vehicleId?: UUID;
  issueDate: ISODate;
  dueDate: ISODate;
  /** Stored status — `overdue` is derived at read time from due date and balance. */
  status: Exclude<InvoiceStatus, "overdue">;
  currency: CurrencyCode;
  subtotal: Minor;
  discountTotal: Minor;
  taxTotal: Minor;
  total: Minor;
  amountPaid: Minor;
  /** Credit notes applied (approved returns, undelivered quantities). */
  amountCredited: Minor;
  paymentMethod: PaymentMethod;
  cancelledAt?: ISODateTime;
  lines: InvoiceLine[];
}

export interface Payment extends Timestamps {
  id: UUID;
  receiptNumber: string;
  txnId: UUID;
  customerId: UUID;
  /** Invoice the payment settles. Absent for opening-balance settlements. */
  invoiceId?: UUID;
  amount: Minor;
  currency: CurrencyCode;
  method: Exclude<PaymentMethod, "credit">;
  reference?: string;
  collectedBy?: UUID;
  vehicleId?: UUID;
  receivedAt: ISODateTime;
  status: "completed" | "voided";
  notes?: string;
}

// ---------------------------------------------------------------- Deliveries

export interface DeliveryItem {
  productId: UUID;
  orderedQty: number;
  deliveredQty: number;
}

export interface Delivery extends Timestamps {
  id: UUID;
  deliveryNumber: string;
  orderId: UUID;
  customerId: UUID;
  vehicleId?: UUID;
  driverId?: UUID;
  scheduledFor: ISODateTime;
  status: Exclude<DeliveryStatus, "not_required">;
  items: DeliveryItem[];
  notes?: string;
  failureReason?: string;
  completedAt?: ISODateTime;
  history: { status: DeliveryStatus; at: ISODateTime; by: string; note?: string }[];
}

export interface DeliveryProof {
  id: UUID;
  deliveryId: UUID;
  receivedBy: string;
  signatureDataUrl?: string;
  photoDataUrls: string[];
  notes?: string;
  capturedAt: ISODateTime;
  location?: GeoPoint;
}

// ---------------------------------------------------------------- Returns

export type ReturnReason =
  | "damaged"
  | "expired"
  | "incorrect_product"
  | "customer_rejection"
  | "unsold_inventory"
  | "quality_issue";

export type ReturnStatus = "pending" | "approved" | "rejected";

export interface ProductReturn extends Timestamps {
  id: UUID;
  returnNumber: string;
  invoiceId?: UUID;
  customerId: UUID;
  productId: UUID;
  batchId?: UUID;
  quantity: number;
  reason: ReturnReason;
  vehicleId?: UUID;
  submittedBy: string;
  imageDataUrls: string[];
  status: ReturnStatus;
  /** Credit value at original unit price incl. VAT. */
  creditAmount: Minor;
  /** Portion of the credit applied against the linked invoice balance. */
  creditApplied: Minor;
  /** Portion paid back to the customer in cash (counted in the rep's settlement). */
  refundAmount: Minor;
  /** Condition the goods are booked into once approved. */
  restockCondition?: StockCondition;
  reviewedBy?: string;
  reviewedAt?: ISODateTime;
  reviewNote?: string;
  txnId?: UUID;
  notes?: string;
}

// ---------------------------------------------------------------- Settlements

export type SettlementStatus = "draft" | "submitted" | "under_review" | "approved" | "rejected";

export interface SettlementStockLine {
  productId: UUID;
  opening: number;
  loaded: number;
  sold: number;
  returned: number;
  unloaded: number;
  damaged: number;
  expectedClosing: number;
  countedClosing: number;
}

export interface SettlementEvent {
  at: ISODateTime;
  by: string;
  action: "created" | "recalculated" | "submitted" | "review_started" | "approved" | "rejected" | "comment" | "adjusted";
  text?: string;
}

export interface Settlement extends Timestamps {
  id: UUID;
  number: string;
  salesRepId: UUID;
  vehicleId: UUID;
  date: ISODate;
  status: SettlementStatus;
  currency: CurrencyCode;
  stock: SettlementStockLine[];
  totalSales: Minor;
  cashSales: Minor;
  creditSales: Minor;
  paymentsCollected: Minor;
  cashCollected: Minor;
  cashRefunds: Minor;
  expectedCash: Minor;
  actualCash: Minor;
  cashDiscrepancy: Minor;
  stockDiscrepancyUnits: number;
  events: SettlementEvent[];
}

// ---------------------------------------------------------------- Targets, notifications, audit

export type TargetPeriod = "daily" | "monthly";
export type TargetScope = "sales_rep" | "vehicle" | "territory";

export interface SalesTarget extends Timestamps {
  id: UUID;
  period: TargetPeriod;
  scope: TargetScope;
  scopeId: UUID;
  /** First day of the period (the day itself for daily targets). */
  periodStart: ISODate;
  amount: Minor;
}

export type NotificationCategory =
  | "low_warehouse_stock"
  | "low_van_stock"
  | "expiring_products"
  | "expired_products"
  | "overdue_invoices"
  | "failed_deliveries"
  | "vehicle_offline"
  | "new_sales_order"
  | "new_customer"
  | "pending_settlement"
  | "stock_discrepancy"
  | "cash_discrepancy";

export interface AppNotification {
  id: UUID;
  /** Stable key so derived alerts are not duplicated across recalculations. */
  key: string;
  category: NotificationCategory;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  href?: string;
  createdAt: ISODateTime;
  readAt?: ISODateTime;
}

export interface AuditEntry {
  id: UUID;
  txnId: UUID;
  action: string;
  entityType: string;
  entityId: UUID;
  actor: string;
  at: ISODateTime;
  summary: string;
}

// ---------------------------------------------------------------- Settings

export interface AppSettings {
  company: {
    name: string;
    legalName: string;
    trn: string;
    logoDataUrl?: string;
    phone: string;
    email: string;
    website: string;
    address: { line1: string; area: string; city: string; emirate: string; country: string; poBox: string };
  };
  currency: CurrencyCode;
  locale: string;
  language: "en" | "ar";
  timezone: string;
  tax: {
    enabled: boolean;
    label: string;
    defaultRateBps: number;
    pricesIncludeTax: boolean;
  };
  numbering: {
    orderPrefix: string;
    invoicePrefix: string;
    receiptPrefix: string;
    deliveryPrefix: string;
    returnPrefix: string;
    transferPrefix: string;
    settlementPrefix: string;
    routePrefix: string;
    next: Record<string, number>;
  };
  defaultPaymentTermsDays: number;
  paymentMethods: Record<Exclude<PaymentMethod, "credit">, boolean> & { credit: boolean };
  expiryThresholdsDays: number[];
  productCategories: { key: ProductCategory; label: string; enabled: boolean }[];
  tracking: {
    pingIntervalSec: number;
    trackOnlyDuringShift: boolean;
    shiftStart: string;
    shiftEnd: string;
    offlineAfterMin: number;
    retainDays: number;
  };
  notificationPrefs: Record<NotificationCategory, boolean>;
}

// ---------------------------------------------------------------- Database snapshot

export interface DbState {
  schemaVersion: number;
  seededAt: ISODateTime;
  users: AppUser[];
  warehouses: Warehouse[];
  territories: Territory[];
  employees: Employee[];
  vehicles: Vehicle[];
  customers: Customer[];
  products: Product[];
  batches: ProductBatch[];
  balances: InventoryBalance[];
  movements: InventoryMovement[];
  transfers: StockTransfer[];
  routes: Route[];
  routeStops: RouteStop[];
  visits: CustomerVisit[];
  orders: SalesOrder[];
  invoices: Invoice[];
  payments: Payment[];
  deliveries: Delivery[];
  deliveryProofs: DeliveryProof[];
  returns: ProductReturn[];
  settlements: Settlement[];
  targets: SalesTarget[];
  notifications: AppNotification[];
  audit: AuditEntry[];
  settings: AppSettings;
}
