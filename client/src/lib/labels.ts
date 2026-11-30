import type {
  CustomerCategory,
  CustomerSegment,
  MovementType,
  NotificationCategory,
  PaymentMethod,
  ProductCategory,
  ReturnReason,
  Role,
  StockCondition,
  VehicleStatus,
  VehicleType,
} from "@/types/domain";

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "brand" | "violet";

/** Every status value used across modules → display label and badge tone. */
export const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  // generic
  active: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
  on_hold: { label: "On hold", tone: "warning" },
  on_leave: { label: "On leave", tone: "warning" },
  discontinued: { label: "Discontinued", tone: "neutral" },
  // vehicle
  on_delivery: { label: "On delivery", tone: "info" },
  at_customer: { label: "At customer", tone: "violet" },
  idle: { label: "Idle", tone: "warning" },
  offline: { label: "Offline", tone: "neutral" },
  returning: { label: "Returning", tone: "brand" },
  // order
  draft: { label: "Draft", tone: "neutral" },
  confirmed: { label: "Confirmed", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  // payment / invoice
  unpaid: { label: "Unpaid", tone: "warning" },
  partially_paid: { label: "Partially paid", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  voided: { label: "Voided", tone: "neutral" },
  // delivery
  not_required: { label: "Not required", tone: "neutral" },
  pending: { label: "Pending", tone: "warning" },
  assigned: { label: "Assigned", tone: "info" },
  loaded: { label: "Loaded", tone: "violet" },
  out_for_delivery: { label: "Out for delivery", tone: "brand" },
  delivered: { label: "Delivered", tone: "success" },
  partially_delivered: { label: "Partially delivered", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  returned: { label: "Returned", tone: "neutral" },
  // routes / visits
  planned: { label: "Planned", tone: "info" },
  in_progress: { label: "In progress", tone: "brand" },
  arrived: { label: "At stop", tone: "violet" },
  skipped: { label: "Skipped", tone: "danger" },
  scheduled: { label: "Scheduled", tone: "info" },
  missed: { label: "Missed", tone: "danger" },
  // returns / settlements
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  submitted: { label: "Submitted", tone: "info" },
  under_review: { label: "Under review", tone: "violet" },
  // stock conditions
  saleable: { label: "Saleable", tone: "success" },
  damaged: { label: "Damaged", tone: "danger" },
  expired: { label: "Expired", tone: "danger" },
  quarantine: { label: "Quarantine", tone: "warning" },
  expiring: { label: "Expiring soon", tone: "warning" },
  low: { label: "Low stock", tone: "warning" },
  out: { label: "Out of stock", tone: "danger" },
  ok: { label: "In stock", tone: "success" },
};

export function statusLabel(status: string) {
  return STATUS_META[status]?.label ?? humanize(status);
}

export function humanize(value: string) {
  return value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export const CUSTOMER_CATEGORY_LABELS: Record<CustomerCategory, string> = {
  supermarket: "Supermarket",
  grocery: "Grocery store",
  restaurant: "Restaurant",
  cafeteria: "Cafeteria",
  hotel: "Hotel",
  wholesaler: "Wholesaler",
  retail: "Retail shop",
};

export const SEGMENT_LABELS: Record<CustomerSegment, string> = {
  key_account: "Key account",
  growth: "Growth",
  standard: "Standard",
  at_risk: "At risk",
};

export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  rice_grains: "Rice & grains",
  cooking_oils: "Cooking oils",
  beverages: "Beverages",
  dairy: "Dairy products",
  snacks: "Snacks",
  biscuits_confectionery: "Biscuits & confectionery",
  canned_foods: "Canned foods",
  frozen_foods: "Frozen foods",
  spices: "Spices",
  flour_sugar: "Flour & sugar",
};

export const PRODUCT_CATEGORY_COLORS: Record<ProductCategory, string> = {
  rice_grains: "#d97706",
  cooking_oils: "#ca8a04",
  beverages: "#2563eb",
  dairy: "#0ea5e9",
  snacks: "#ea580c",
  biscuits_confectionery: "#db2777",
  canned_foods: "#dc2626",
  frozen_foods: "#0891b2",
  spices: "#b91c1c",
  flour_sugar: "#78716c",
};

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Administrator",
  general_manager: "General Manager",
  sales_manager: "Sales Manager",
  warehouse_manager: "Warehouse Manager",
  accountant: "Accountant",
  dispatcher: "Dispatcher",
  sales_rep: "Sales Representative",
  driver: "Delivery Driver",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  credit: "Credit",
  bank_transfer: "Bank transfer",
  card: "Card",
  cheque: "Cheque",
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  chiller_van: "Chiller van",
  dry_van: "Dry goods van",
  pickup: "Pickup",
  light_truck: "Light truck",
};

export const VEHICLE_STATUS_COLORS: Record<VehicleStatus, string> = {
  active: "#10b981",
  on_delivery: "#3b82f6",
  at_customer: "#8b5cf6",
  idle: "#f59e0b",
  offline: "#94a3b8",
  returning: "#0d9488",
};

export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  damaged: "Damaged goods",
  expired: "Expired goods",
  incorrect_product: "Incorrect product",
  customer_rejection: "Customer rejection",
  unsold_inventory: "Unsold inventory",
  quality_issue: "Quality issue",
};

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  stock_received: "Stock received",
  stock_issued: "Stock issued",
  van_loading: "Van loading",
  van_unloading: "Van unloading",
  warehouse_transfer: "Warehouse transfer",
  sale: "Sale",
  customer_return: "Customer return",
  damaged: "Damaged stock",
  expired: "Expired stock",
  adjustment: "Stock adjustment",
};

export const CONDITION_LABELS: Record<StockCondition, string> = {
  saleable: "Saleable",
  damaged: "Damaged",
  expired: "Expired",
  quarantine: "Quarantine",
};

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  low_warehouse_stock: "Low warehouse stock",
  low_van_stock: "Low van stock",
  expiring_products: "Expiring products",
  expired_products: "Expired products",
  overdue_invoices: "Overdue invoices",
  failed_deliveries: "Failed deliveries",
  vehicle_offline: "Vehicles offline",
  new_sales_order: "New sales orders",
  new_customer: "New customers",
  pending_settlement: "Pending settlements",
  stock_discrepancy: "Stock discrepancies",
  cash_discrepancy: "Cash discrepancies",
};

export function toOptions<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}
