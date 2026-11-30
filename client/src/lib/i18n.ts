/**
 * Lightweight UI dictionary for the optional Arabic (RTL) mode. Navigation and
 * shell labels are translated; business records remain in their source
 * language. A production build would move this to a full i18n framework.
 */
const AR: Record<string, string> = {
  Overview: "نظرة عامة",
  Dashboard: "لوحة التحكم",
  "Live Fleet": "تتبع الأسطول المباشر",
  Sales: "المبيعات",
  "Sales Orders": "أوامر البيع",
  Invoices: "الفواتير",
  "Customers / CRM": "العملاء / إدارة العلاقات",
  "Payments & Collections": "المدفوعات والتحصيل",
  "Product Returns": "مرتجعات المنتجات",
  Distribution: "التوزيع",
  "Fleet Management": "إدارة الأسطول",
  "Delivery Management": "إدارة التوصيل",
  "Route Planning": "تخطيط المسارات",
  "Customer Visits": "زيارات العملاء",
  Inventory: "المخزون",
  "Product Catalog": "كتالوج المنتجات",
  "Warehouse Inventory": "مخزون المستودع",
  "Van Inventory": "مخزون الشاحنات",
  "Stock Transfers": "تحويلات المخزون",
  "Batch & Expiry Tracking": "تتبع الدفعات والصلاحية",
  Management: "الإدارة",
  Employees: "الموظفون",
  "Sales Targets": "أهداف المبيعات",
  "Daily Settlements": "التسويات اليومية",
  "Reports & Analytics": "التقارير والتحليلات",
  Administration: "إدارة النظام",
  "Excel Import / Export": "استيراد / تصدير Excel",
  "Users & Permissions": "المستخدمون والصلاحيات",
  Notifications: "الإشعارات",
  Settings: "الإعدادات",
  Search: "بحث",
  "Sign out": "تسجيل الخروج",
  "Switch role (demo)": "تبديل الدور (تجريبي)",
  "Mark all read": "تحديد الكل كمقروء",
  "Demo environment": "بيئة تجريبية",
};

export function t(language: "en" | "ar", key: string) {
  return language === "ar" ? AR[key] ?? key : key;
}
