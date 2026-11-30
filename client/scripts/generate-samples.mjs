// Generates the demo Excel files in public/samples. Run: npm run samples
// Each file deliberately contains one duplicate and one invalid row so the
// import wizard's duplicate detection and row-level validation can be shown.
import * as XLSX from "xlsx";
import * as fs from "node:fs";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

XLSX.set_fs(fs);

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "samples");
mkdirSync(out, { recursive: true });

function write(file, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = Object.keys(rows[0]).map((k) => ({ wch: Math.max(12, k.length + 2, ...rows.map((r) => String(r[k] ?? "").length + 1)) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, join(out, file));
  console.log("wrote", file);
}

// Headers intentionally use spreadsheet-style names to demonstrate auto-mapping.
write("sample-customers.xlsx", {
  "Customer List": [
    { "Customer Code": "CUS-9001", "Customer Name": "Palm Breeze Mini Mart", "Contact": "Rashid Hamdan", "Mobile": "+971 50 410 2201", "Email": "orders@palmbreeze.example", "Type": "Retail shop", "Address": "Shop 3, Al Attar Building", "Area": "Al Karama", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai North", "Salesman": "Arjun Menon", "Credit Limit": 6000, "Payment Terms": 30, "Opening Balance": 1250 },
    { "Customer Code": "CUS-9002", "Customer Name": "Harbour View Hotel", "Contact": "Elena Varghese", "Mobile": "+971 4 388 9021", "Email": "purchasing@harbourview.example", "Type": "Hotel", "Address": "Tower B, Marina Walk", "Area": "Jumeirah Lake Towers", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai South", "Salesman": "Joseph Mathew", "Credit Limit": 45000, "Payment Terms": 45, "Opening Balance": 0 },
    { "Customer Code": "CUS-9003", "Customer Name": "Saffron Spoon Restaurant", "Contact": "Karim Saleh", "Mobile": "+971 55 300 4412", "Email": "", "Type": "Restaurant", "Address": "Ground floor, Building 44", "Area": "Al Barsha", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai South", "Salesman": "Bilal Siddiqui", "Credit Limit": 12000, "Payment Terms": 15, "Opening Balance": 0 },
    { "Customer Code": "CUS-9004", "Customer Name": "Crescent Cafeteria Rolla", "Contact": "Vijay Pillai", "Mobile": "+971 6 562 7781", "Email": "", "Type": "Cafeteria", "Address": "Rolla Square, Shop 9", "Area": "Rolla", "City": "Sharjah", "Emirate": "Sharjah", "Territory": "Sharjah & Ajman", "Salesman": "Ravi Kumar", "Credit Limit": 3000, "Payment Terms": 15, "Opening Balance": 420 },
    { "Customer Code": "CUS-9005", "Customer Name": "Al Waha Family Supermarket", "Contact": "Mariam Abdullah", "Mobile": "+971 2 551 0099", "Email": "buying@alwahafamily.example", "Type": "Supermarket", "Address": "Plot 12, Sector M-10", "Area": "Mussafah", "City": "Abu Dhabi", "Emirate": "Abu Dhabi", "Territory": "Abu Dhabi", "Salesman": "Anwar Hussain", "Credit Limit": 60000, "Payment Terms": 30, "Opening Balance": 8800 },
    { "Customer Code": "CUS-9006", "Customer Name": "Blue Dhow Grocery", "Contact": "Salim Kassem", "Mobile": "+971 50 662 1180", "Email": "", "Type": "Grocery store", "Address": "Street 18, Villa 4", "Area": "Al Nuaimiya", "City": "Ajman", "Emirate": "Ajman", "Territory": "Sharjah & Ajman", "Salesman": "Omar Khalil", "Credit Limit": 5000, "Payment Terms": 30, "Opening Balance": 0 },
    { "Customer Code": "CUS-9007", "Customer Name": "Golden Grain Foodstuff Trading LLC", "Contact": "Naveen Kurian", "Mobile": "+971 4 333 5560", "Email": "accounts@goldengrain.example", "Type": "Wholesaler", "Address": "Warehouse 7, Street 22", "Area": "Al Quoz", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai South", "Salesman": "Sameer Nair", "Credit Limit": 120000, "Payment Terms": 60, "Opening Balance": 15400 },
    { "Customer Code": "CUS-9008", "Customer Name": "Morning Brew Cafe", "Contact": "Sara Haddad", "Mobile": "+971 56 778 2201", "Email": "", "Type": "Cafe", "Address": "Unit 2, Mirdif Mall Road", "Area": "Mirdif", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai North", "Salesman": "Imran Qureshi", "Credit Limit": 4000, "Payment Terms": 15, "Opening Balance": 0 },
    { "Customer Code": "CUS-9009", "Customer Name": "Desert Lily Baqala", "Contact": "Hassan Iqbal", "Mobile": "+971 52 119 0034", "Email": "", "Type": "Baqala", "Address": "Building 5, Street 2", "Area": "International City", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai North", "Salesman": "Faisal Haddad", "Credit Limit": 2500, "Payment Terms": 7, "Opening Balance": 0 },
    { "Customer Code": "CUS-9010", "Customer Name": "Khalifa Fresh Hypermarket", "Contact": "Fatima Nasser", "Mobile": "+971 2 449 6610", "Email": "fresh@khalifafresh.example", "Type": "Supermarket", "Address": "Community Centre, Zone SE", "Area": "Khalifa City", "City": "Abu Dhabi", "Emirate": "Abu Dhabi", "Territory": "Abu Dhabi", "Salesman": "Nikhil Das", "Credit Limit": 50000, "Payment Terms": 30, "Opening Balance": 0 },
    // Duplicate of an existing demo customer (matched by Customer Code) — skipped unless "update" is chosen.
    { "Customer Code": "CUS-0005", "Customer Name": "Existing customer row", "Contact": "Test Contact", "Mobile": "+971 50 000 0005", "Email": "", "Type": "Grocery store", "Address": "Updated address", "Area": "Deira", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai North", "Salesman": "", "Credit Limit": 8000, "Payment Terms": 30, "Opening Balance": 0 },
    // Invalid: missing phone and unknown emirate.
    { "Customer Code": "CUS-9011", "Customer Name": "Incomplete Row Trading", "Contact": "Unknown", "Mobile": "", "Email": "not-an-email", "Type": "Grocery store", "Address": "", "Area": "Somewhere", "City": "", "Emirate": "Atlantis", "Territory": "", "Salesman": "", "Credit Limit": 1000, "Payment Terms": 30, "Opening Balance": 0 },
    // Duplicate inside the file.
    { "Customer Code": "CUS-9001", "Customer Name": "Palm Breeze Mini Mart", "Contact": "Rashid Hamdan", "Mobile": "+971 50 410 2201", "Email": "", "Type": "Retail shop", "Address": "Shop 3, Al Attar Building", "Area": "Al Karama", "City": "Dubai", "Emirate": "Dubai", "Territory": "Dubai North", "Salesman": "Arjun Menon", "Credit Limit": 6000, "Payment Terms": 30, "Opening Balance": 0 },
  ],
});

const newProducts = [
  ["SN-2001", "6291041500213", "Crunchy Dunes Cheese Balls 120g", "Snacks", "Emirates Pantry Trading", 2.6, 3.95, 3.55, "pack", 24, 5, 60, 180],
  ["BV-2002", "6291041500220", "Bay Fresh Sparkling Water 330ml x6", "Beverages", "Sunbelt Beverages LLC", 6.1, 8.95, 8.05, "pack", 4, 5, 40, 365],
  ["DY-2003", "6291041500237", "Pearl Coast Strawberry Yoghurt Drink 200ml", "Dairy products", "Coastal Dairy Co.", 1.4, 2.25, 2.0, "bottle", 24, 5, 80, 21],
  ["CN-2004", "6291041500244", "Al Waha Hummus Tahini 400g", "Canned foods", "Al Waha Food Industries", 2.7, 3.95, 3.55, "can", 24, 5, 60, 720],
  ["SP-2005", "6291041500251", "Spice Route Zaatar Mix 200g", "Spices", "Desert Spice Traders", 5.2, 7.5, 6.75, "pack", 24, 5, 40, 365],
  ["FZ-2006", "6291041500268", "Polar Bay Falafel 30pc", "Frozen foods", "Polar Frozen Foods FZE", 9.8, 13.95, 12.55, "box", 12, 5, 30, 270],
  ["BC-2007", "6291041500275", "Sweet Crescent Date Bar 6-pack", "Biscuits and confectionery", "Emirates Pantry Trading", 4.9, 6.95, 6.25, "pack", 24, 5, 50, 270],
  ["RG-2008", "6291041500282", "Golden Dune Brown Rice 2kg", "Rice and grains", "Arabian Grain Mills", 10.5, 14.95, 13.45, "bag", 10, 5, 40, 540],
];
write("sample-products.xlsx", {
  Products: [
    ...newProducts.map(([sku, barcode, name, cat, supplier, cost, retail, ws, unit, carton, vat, min, shelf]) => ({ "Item Code": sku, Barcode: barcode, Description: name, Category: cat, Supplier: supplier, "Cost Price": cost, "Selling Price": retail, "Wholesale Price": ws, UOM: unit, "Pack Size": carton, "VAT %": vat, "Reorder Level": min, "Shelf Life": shelf })),
    // Duplicate of existing demo SKU.
    { "Item Code": "RG-1001", Barcode: "6290000000001", Description: "Golden Dune Basmati Rice 5kg (price list update)", Category: "Rice and grains", Supplier: "Arabian Grain Mills", "Cost Price": 29, "Selling Price": 41.5, "Wholesale Price": 37.35, UOM: "bag", "Pack Size": 4, "VAT %": 5, "Reorder Level": 60, "Shelf Life": 540 },
    // Invalid: bad barcode and wholesale above retail.
    { "Item Code": "SN-2099", Barcode: "12AB", Description: "Invalid Test Product", Category: "Snacks", Supplier: "Emirates Pantry Trading", "Cost Price": 3, "Selling Price": 2, "Wholesale Price": 5, UOM: "pack", "Pack Size": 24, "VAT %": 5, "Reorder Level": 10, "Shelf Life": 90 },
  ],
});

write("sample-opening-inventory.xlsx", {
  "Opening Stock": [
    ...newProducts.map(([sku, , , , , cost, , , , carton, , , shelf], i) => ({ Warehouse: "WH-DXB", SKU: sku, Batch: `${sku.slice(0, 2)}2611-A${String(i + 1).padStart(2, "0")}`, "Mfg Date": "2026-11-10", "Expiry Date": new Date(Date.UTC(2026, 10, 10) + shelf * 86400000).toISOString().slice(0, 10), Qty: carton * 15, "Unit Cost": cost })),
    { Warehouse: "WH-AUH", SKU: "SN-2001", Batch: "SN2611-B01", "Mfg Date": "2026-11-12", "Expiry Date": "2027-05-11", Qty: 120, "Unit Cost": 2.6 },
    // Invalid: expiry before manufacture, unknown SKU.
    { Warehouse: "WH-DXB", SKU: "XX-0000", Batch: "BAD-1", "Mfg Date": "2026-11-10", "Expiry Date": "2026-01-01", Qty: 10, "Unit Cost": 1 },
  ],
});

write("sample-opening-balances.xlsx", {
  Balances: [
    { "Customer ID": "CUS-0002", Balance: 1840.5, "Balance Date": "2026-09-15" },
    { "Customer ID": "CUS-0007", Balance: 3200, "Balance Date": "2026-08-01" },
    { "Customer ID": "CUS-0016", Balance: 760.25, "Balance Date": "2026-10-20" },
    { "Customer ID": "CUS-0051", Balance: 12450, "Balance Date": "2026-07-31" },
    { "Customer ID": "CUS-9999", Balance: 100, "Balance Date": "2026-10-01" },
  ],
});

write("sample-sales-history.xlsx", {
  "Sales 2026": [
    { "Invoice No": "XL-2026-0412", Date: "2026-09-03", "Customer ID": "CUS-0003", SKU: "RG-1001", Qty: 10, "Unit Price": 39.75, Discount: 0, Payment: "Cash", Salesman: "Arjun Menon" },
    { "Invoice No": "XL-2026-0412", Date: "2026-09-03", "Customer ID": "CUS-0003", SKU: "OL-1009", Qty: 12, "Unit Price": 15.95, Discount: 0, Payment: "Cash", Salesman: "Arjun Menon" },
    { "Invoice No": "XL-2026-0413", Date: "2026-09-05", "Customer ID": "CUS-0031", SKU: "BV-1017", Qty: 20, "Unit Price": 6.5, Discount: 2.5, Payment: "Credit", Salesman: "Joseph Mathew" },
    { "Invoice No": "XL-2026-0413", Date: "2026-09-05", "Customer ID": "CUS-0031", SKU: "SN-1033", Qty: 48, "Unit Price": 5.25, Discount: 2.5, Payment: "Credit", Salesman: "Joseph Mathew" },
    { "Invoice No": "XL-2026-0415", Date: "2026-09-12", "Customer ID": "CUS-0061", SKU: "FS-1073", Qty: 8, "Unit Price": 18.95, Discount: 0, Payment: "Bank transfer", Salesman: "Omar Khalil" },
    { "Invoice No": "XL-2026-0419", Date: "2026-10-02", "Customer ID": "CUS-0081", SKU: "CN-1049", Qty: 96, "Unit Price": 5.95, Discount: 0, Payment: "Credit", Salesman: "Anwar Hussain" },
    { "Invoice No": "XL-2026-0419", Date: "2026-10-02", "Customer ID": "CUS-0081", SKU: "SP-1065", Qty: 48, "Unit Price": 5.5, Discount: 0, Payment: "Credit", Salesman: "Anwar Hussain" },
    { "Invoice No": "XL-2026-0421", Date: "2026-10-09", "Customer ID": "CUS-0012", SKU: "DY-1025", Qty: 24, "Unit Price": 10.5, Discount: 0, Payment: "Cash", Salesman: "Faisal Haddad" },
    // Duplicate line in file.
    { "Invoice No": "XL-2026-0421", Date: "2026-10-09", "Customer ID": "CUS-0012", SKU: "DY-1025", Qty: 24, "Unit Price": 10.5, Discount: 0, Payment: "Cash", Salesman: "Faisal Haddad" },
    // Invalid: unknown SKU and future date.
    { "Invoice No": "XL-2026-0430", Date: "2030-01-01", "Customer ID": "CUS-0012", SKU: "ZZ-9999", Qty: 1, "Unit Price": 1, Discount: 0, Payment: "Cash", Salesman: "" },
  ],
});

write("sample-employees.xlsx", {
  Staff: [
    { "Emp ID": "EMP-0101", Name: "Hamza Iqbal", Email: "hamza.iqbal@pyrex-demo.example", Mobile: "+971 55 222 3344", Designation: "Sales Representative", Territory: "Dubai South", "Joining Date": "2025-02-01" },
    { "Emp ID": "EMP-0102", Name: "Thomas Kurian", Email: "thomas.kurian@pyrex-demo.example", Mobile: "+971 50 909 1122", Designation: "Delivery Driver", Territory: "Dubai North", "Joining Date": "2024-11-15" },
    { "Emp ID": "EMP-0103", Name: "Aisha Rahman", Email: "aisha.rahman@pyrex-demo.example", Mobile: "+971 52 401 7788", Designation: "Accountant", Territory: "", "Joining Date": "2023-06-01" },
    // Duplicate (existing demo employee email).
    { "Emp ID": "EMP-0001", Name: "Arjun Menon", Email: "arjun.menon@pyrex-demo.example", Mobile: "+971 50 111 2222", Designation: "Sales Representative", Territory: "Dubai North", "Joining Date": "2022-01-01" },
    // Invalid: bad email and unknown role.
    { "Emp ID": "EMP-0104", Name: "X", Email: "no-email", Mobile: "123", Designation: "Astronaut", Territory: "", "Joining Date": "yesterday" },
  ],
});

write("sample-vehicles.xlsx", {
  Fleet: [
    { "Plate Number": "DXB T 55102", Vehicle: "Van 11", Type: "Dry goods van", Make: "Toyota", Model: "Hiace", Year: 2024, Capacity: 1300, Depot: "WH-DXB", Territory: "Dubai South", "Sales Rep": "" },
    { "Plate Number": "SHJ 2 70441", Vehicle: "Van 12", Type: "Chiller van", Make: "Nissan", Model: "NV350 Chiller", Year: 2024, Capacity: 1100, Depot: "WH-DXB", Territory: "Sharjah & Ajman", "Sales Rep": "" },
    // Duplicate of existing van.
    { "Plate Number": "DXB K 48213", Vehicle: "Van 01", Type: "Chiller van", Make: "Toyota", Model: "Hiace Chiller", Year: 2022, Capacity: 1200, Depot: "WH-DXB", Territory: "Dubai North", "Sales Rep": "" },
    // Invalid: unknown depot.
    { "Plate Number": "AUH 9 11111", Vehicle: "Van 13", Type: "Pickup", Make: "Isuzu", Model: "D-Max", Year: 2023, Capacity: 900, Depot: "WH-XYZ", Territory: "", "Sales Rep": "" },
  ],
});
