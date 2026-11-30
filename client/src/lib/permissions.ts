import type { Role } from "@/types/domain";

/**
 * DEMO-ONLY permission matrix. These checks only shape the UI; they are not a
 * security boundary. Production enforcement belongs in Supabase Auth + Postgres
 * row-level security and SECURITY DEFINER RPCs (see supabase/migrations).
 */
export const PERMISSIONS = [
  "dashboard.view",
  "fleet.view",
  "fleet.manage",
  "customers.view",
  "customers.manage",
  "orders.view",
  "orders.create",
  "orders.confirm",
  "orders.cancel",
  "invoices.view",
  "payments.record",
  "payments.void",
  "returns.submit",
  "returns.approve",
  "products.manage",
  "inventory.view",
  "inventory.transfer",
  "inventory.adjust",
  "deliveries.manage",
  "routes.manage",
  "visits.manage",
  "employees.manage",
  "targets.manage",
  "settlements.submit",
  "settlements.approve",
  "reports.view",
  "import.run",
  "users.manage",
  "settings.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);

export const ROLE_PERMISSIONS: Record<Role, Set<Permission>> = {
  super_admin: ALL,
  general_manager: new Set(PERMISSIONS.filter((p) => p !== "users.manage")),
  sales_manager: new Set<Permission>([
    "dashboard.view", "fleet.view", "customers.view", "customers.manage", "orders.view", "orders.create", "orders.confirm", "orders.cancel",
    "invoices.view", "payments.record", "returns.submit", "returns.approve", "inventory.view", "deliveries.manage", "routes.manage",
    "visits.manage", "employees.manage", "targets.manage", "settlements.approve", "reports.view", "import.run",
  ]),
  warehouse_manager: new Set<Permission>([
    "dashboard.view", "fleet.view", "orders.view", "products.manage", "inventory.view", "inventory.transfer", "inventory.adjust",
    "returns.approve", "deliveries.manage", "reports.view", "import.run",
  ]),
  accountant: new Set<Permission>([
    "dashboard.view", "customers.view", "orders.view", "invoices.view", "payments.record", "payments.void", "returns.approve",
    "inventory.view", "settlements.approve", "reports.view", "import.run",
  ]),
  dispatcher: new Set<Permission>([
    "dashboard.view", "fleet.view", "fleet.manage", "customers.view", "orders.view", "inventory.view", "inventory.transfer",
    "deliveries.manage", "routes.manage", "visits.manage", "reports.view",
  ]),
  sales_rep: new Set<Permission>([
    "fleet.view", "customers.view", "orders.view", "orders.create", "orders.confirm", "invoices.view", "payments.record",
    "returns.submit", "inventory.view", "visits.manage", "settlements.submit",
  ]),
  driver: new Set<Permission>(["fleet.view", "orders.view", "deliveries.manage", "inventory.view", "visits.manage"]),
};

export function can(role: Role, permission: Permission) {
  return ROLE_PERMISSIONS[role].has(permission);
}

export const PERMISSION_GROUPS: { label: string; items: { key: Permission; label: string }[] }[] = [
  { label: "Overview", items: [{ key: "dashboard.view", label: "View executive dashboard" }, { key: "fleet.view", label: "View live fleet" }, { key: "reports.view", label: "View reports" }] },
  {
    label: "Sales",
    items: [
      { key: "customers.view", label: "View customers" },
      { key: "customers.manage", label: "Create & edit customers" },
      { key: "orders.view", label: "View sales orders" },
      { key: "orders.create", label: "Create orders" },
      { key: "orders.confirm", label: "Confirm orders" },
      { key: "orders.cancel", label: "Cancel orders" },
      { key: "invoices.view", label: "View invoices" },
      { key: "payments.record", label: "Record payments" },
      { key: "payments.void", label: "Void payments" },
      { key: "returns.submit", label: "Submit returns" },
      { key: "returns.approve", label: "Approve returns" },
    ],
  },
  {
    label: "Operations",
    items: [
      { key: "fleet.manage", label: "Manage vehicles" },
      { key: "deliveries.manage", label: "Manage deliveries" },
      { key: "routes.manage", label: "Plan routes" },
      { key: "visits.manage", label: "Manage customer visits" },
      { key: "products.manage", label: "Manage product catalog" },
      { key: "inventory.view", label: "View inventory" },
      { key: "inventory.transfer", label: "Transfer stock / load vans" },
      { key: "inventory.adjust", label: "Adjust stock" },
    ],
  },
  {
    label: "Management",
    items: [
      { key: "employees.manage", label: "Manage employees" },
      { key: "targets.manage", label: "Manage sales targets" },
      { key: "settlements.submit", label: "Submit settlements" },
      { key: "settlements.approve", label: "Approve settlements" },
    ],
  },
  { label: "Administration", items: [{ key: "import.run", label: "Run Excel imports" }, { key: "users.manage", label: "Manage users & roles" }, { key: "settings.manage", label: "Change settings" }] },
];
