import type { AppSettings } from "@/types/domain";
import { PRODUCT_CATEGORY_LABELS, NOTIFICATION_CATEGORY_LABELS } from "@/lib/labels";
import type { NotificationCategory, ProductCategory } from "@/types/domain";

export function defaultSettings(): AppSettings {
  return {
    company: {
      name: "Food Distributions",
      legalName: "Food Distributions Foodstuff Trading LLC (Demo)",
      trn: "100000000000003",
      phone: "+971 4 000 0000",
      email: "accounts@pyrex-demo.example",
      website: "pyrex-demo.example",
      address: { line1: "Warehouse 14, Street 7", area: "Al Quoz Industrial Area 3", city: "Dubai", emirate: "Dubai", country: "United Arab Emirates", poBox: "P.O. Box 00000" },
    },
    currency: "AED",
    locale: "en-AE",
    language: "en",
    timezone: "Asia/Dubai",
    tax: { enabled: true, label: "VAT", defaultRateBps: 500, pricesIncludeTax: false },
    numbering: {
      orderPrefix: "SO-",
      invoicePrefix: "INV-",
      receiptPrefix: "RCPT-",
      deliveryPrefix: "DLV-",
      returnPrefix: "RET-",
      transferPrefix: "TRF-",
      settlementPrefix: "STL-",
      routePrefix: "RT-",
      next: {},
    },
    defaultPaymentTermsDays: 30,
    paymentMethods: { cash: true, credit: true, bank_transfer: true, card: true, cheque: true },
    expiryThresholdsDays: [7, 15, 30],
    productCategories: (Object.keys(PRODUCT_CATEGORY_LABELS) as ProductCategory[]).map((key) => ({ key, label: PRODUCT_CATEGORY_LABELS[key], enabled: true })),
    tracking: { pingIntervalSec: 30, trackOnlyDuringShift: true, shiftStart: "07:00", shiftEnd: "20:00", offlineAfterMin: 15, retainDays: 90 },
    notificationPrefs: Object.fromEntries(
      (Object.keys(NOTIFICATION_CATEGORY_LABELS) as NotificationCategory[]).map((k) => [k, true]),
    ) as Record<NotificationCategory, boolean>,
  };
}
