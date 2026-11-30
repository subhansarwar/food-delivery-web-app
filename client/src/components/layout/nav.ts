import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Gauge,
  MapPinned,
  Package,
  PackageCheck,
  Radar,
  Receipt,
  Route,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Target,
  Truck,
  Undo2,
  Users,
  UserSquare2,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission?: Permission;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: Gauge, permission: "dashboard.view" },
      { label: "Live Fleet", href: "/fleet/live", icon: Radar, permission: "fleet.view" },
    ],
  },
  {
    label: "Sales",
    items: [
      { label: "Sales Orders", href: "/sales/orders", icon: ShoppingCart, permission: "orders.view" },
      { label: "Invoices", href: "/sales/invoices", icon: FileText, permission: "invoices.view" },
      { label: "Customers / CRM", href: "/customers", icon: Users, permission: "customers.view" },
      { label: "Payments & Collections", href: "/payments", icon: Wallet, permission: "invoices.view" },
      { label: "Product Returns", href: "/returns", icon: Undo2, permission: "returns.submit" },
    ],
  },
  {
    label: "Distribution",
    items: [
      { label: "Fleet Management", href: "/fleet", icon: Truck, permission: "fleet.view" },
      { label: "Delivery Management", href: "/deliveries", icon: PackageCheck, permission: "deliveries.manage" },
      { label: "Route Planning", href: "/routes", icon: Route, permission: "routes.manage" },
      { label: "Customer Visits", href: "/visits", icon: MapPinned, permission: "visits.manage" },
    ],
  },
  {
    label: "Inventory",
    items: [
      { label: "Product Catalog", href: "/products", icon: Package, permission: "inventory.view" },
      { label: "Warehouse Inventory", href: "/inventory/warehouse", icon: Warehouse, permission: "inventory.view" },
      { label: "Van Inventory", href: "/inventory/vans", icon: Boxes, permission: "inventory.view" },
      { label: "Stock Transfers", href: "/inventory/transfers", icon: ArrowLeftRight, permission: "inventory.view" },
      { label: "Batch & Expiry Tracking", href: "/inventory/batches", icon: CalendarClock, permission: "inventory.view" },
    ],
  },
  {
    label: "Management",
    items: [
      { label: "Employees", href: "/employees", icon: UserSquare2, permission: "employees.manage" },
      { label: "Sales Targets", href: "/targets", icon: Target, permission: "reports.view" },
      { label: "Daily Settlements", href: "/settlements", icon: ClipboardCheck, permission: "settlements.submit" },
      { label: "Reports & Analytics", href: "/reports", icon: BarChart3, permission: "reports.view" },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Excel Import / Export", href: "/import-export", icon: FileSpreadsheet, permission: "import.run" },
      { label: "Users & Permissions", href: "/users", icon: ShieldCheck },
      { label: "Notifications", href: "/notifications", icon: Bell },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

/** Some permissions overlap (e.g. accountants can approve settlements but not submit). */
export const NAV_ALT_PERMISSIONS: Partial<Record<string, Permission[]>> = {
  "/settlements": ["settlements.submit", "settlements.approve"],
  "/returns": ["returns.submit", "returns.approve"],
  "/deliveries": ["deliveries.manage", "orders.view"],
  "/employees": ["employees.manage", "reports.view"],
  "/routes": ["routes.manage", "fleet.view"],
  "/visits": ["visits.manage", "reports.view"],
};

export const ALL_ITEMS = NAV.flatMap((g) => g.items);

export function findNavItem(pathname: string) {
  return [...ALL_ITEMS].sort((a, b) => b.href.length - a.href.length).find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}

export const RECEIPT_ICON = Receipt;
