// End-to-end walkthrough of the client demo script, driven through the UI.
// Usage: (production server running)  node scripts/demo-flow.mjs [baseUrl]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3124";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const step = (n, t) => console.log(`\n[${n}] ${t}`);
const toast = async (re) => {
  const t = page.locator("[data-sonner-toast]").filter({ hasText: re }).first();
  await t.waitFor({ timeout: 20_000 });
  console.log("   ✓", (await t.innerText()).split("\n")[0]);
};
const go = async (path) => {
  await page.goto(`${base}${path}`);
  await page.waitForSelector("main h1", { timeout: 60_000 });
};
/** Opens a Base UI select/picker by its accessible name or placeholder and picks an option. */
const pick = async (trigger, option, search) => {
  await trigger.click();
  if (search) await page.locator("[cmdk-input]:visible").last().fill(search);
  await page.getByRole("option", { name: option }).first().click();
  await page.waitForTimeout(300);
};

// Fresh data for a deterministic run.
await page.goto(`${base}/login`);
await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("pyrex-distribution-pro"); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
await page.reload();
await page.getByText("Super Administrator").first().click({ timeout: 90_000 });
await page.waitForURL(/dashboard/);

step(1, "Import customers, products and opening stock from Excel");
for (const [card, file] of [["Customers", "customers"], ["Products", "products"], ["Opening inventory", "opening inventory"]]) {
  await go("/import-export");
  await page.getByRole("button", { name: new RegExp(`^${card}`) }).first().click();
  await page.getByRole("button", { name: new RegExp(`Use sample ${file} file`, "i") }).click();
  await page.getByRole("button", { name: "Validate rows" }).click();
  const importBtn = page.getByRole("button", { name: /^Import \d+ record/ });
  console.log("   preview:", (await importBtn.innerText()).trim());
  await importBtn.click();
  await toast(/Import complete/);
}

step(2, "Load warehouse stock into Van 03");
await go("/inventory/vans");
await page.getByRole("button", { name: /^Van 03/ }).click();
await page.getByRole("button", { name: /Load \/ replenish/ }).click();
await pick(page.getByRole("combobox").filter({ hasText: "Add product" }), /Cheese Balls/, "Cheese Balls");
await page.getByLabel(/Quantity of Crunchy Dunes Cheese Balls/).fill("48");
await pick(page.getByRole("combobox").filter({ hasText: "Add product" }), /Basmati Rice 5kg/, "Basmati Rice 5kg");
await page.getByLabel(/Quantity of Golden Dune Basmati Rice 5kg/).fill("12");
await page.getByRole("button", { name: "Confirm transfer" }).click();
await toast(/TRF-\d+ completed/);

step(3, "Assign representative and customer route to Van 03");
await go("/routes");
await page.getByRole("button", { name: "New route" }).click();
await pick(page.getByRole("dialog").getByRole("combobox").first(), /^Van 03/);
const boxes = page.getByRole("dialog").getByRole("checkbox");
for (let i = 0; i < 4; i++) await boxes.nth(i).click();
await page.getByRole("button", { name: "Create route" }).click();
await toast(/RT-\d+ created with 4 stops/);

step(4, "Start simulated van tracking");
await go("/fleet/live");
const van3 = page.getByRole("button", { name: /Van 03/ }).first();
await van3.waitFor();
console.log("   ✓ Van 03 in live list:", (await van3.innerText()).replace(/\s+/g, " ").slice(0, 80));
const startBtn = page.getByRole("button", { name: /^(Start|Pause)$/ }).first();
console.log("   ✓ simulation control:", await startBtn.innerText());

step(5, "Create a customer sales order on Van 03 (van sale, cash)");
await go("/sales/orders/new");
await pick(page.getByRole("combobox").filter({ hasText: "Search customers" }), /Palm Breeze Mini Mart/, "Palm Breeze");
await pick(page.getByRole("combobox").filter({ hasText: /^Van \d+/ }).first(), /^Van 03/);
await pick(page.getByRole("combobox").filter({ hasText: "Add product" }), /Cheese Balls/, "Cheese Balls");
await page.getByLabel(/Quantity of Crunchy Dunes Cheese Balls/).fill("10");
await page.getByRole("button", { name: "Confirm order" }).click();

step(6, "Invoice generated");
await toast(/SO-\d+ confirmed and invoiced/);
await page.waitForURL(/sales\/orders\/[0-9a-f-]{36}/);
const invLink = page.getByRole("link", { name: /^INV-\d+/ }).first();
console.log("   ✓ invoice:", await invLink.innerText());

step(7, "Van inventory deducted");
await go("/inventory/vans");
await page.getByRole("button", { name: /^Van 03/ }).click();
const row = page.getByRole("row").filter({ hasText: "Cheese Balls" }).first();
console.log("   ✓ van stock row:", (await row.innerText()).replace(/\s+/g, " "));

step(8, "Record a customer payment (credit invoice collection)");
await go("/payments");
await page.getByRole("button", { name: "Collect" }).first().click();
await page.getByRole("button", { name: "Record payment" }).last().click();
await toast(/Receipt RCPT-\d+ recorded/);

step(9, "Complete a delivery with proof of delivery");
await go("/deliveries");
const complete = page.getByRole("button", { name: /^Complete$/ }).first();
if (await complete.isVisible().catch(() => false)) {
  await complete.click();
} else {
  await page.getByRole("button", { name: /^Dispatch$/ }).first().click();
  await toast(/Out for delivery/);
  await page.getByRole("button", { name: /^Complete$/ }).first().click();
}
await page.getByRole("button", { name: /Confirm delivery|Record partial delivery/ }).click();
await toast(/delivered/);

step(10, "Dashboard metrics updated");
await go("/dashboard");
const todays = page.getByRole("link", { name: /Today's revenue/ });
console.log("   ✓", (await todays.innerText()).replace(/\s+/g, " "));

step(11, "Generate the daily settlement for Van 03");
await go("/settlements");
await page.getByRole("button", { name: "Generate settlement" }).click();
await pick(page.getByRole("dialog").getByRole("combobox").first(), /^Van 03/);
await page.getByRole("button", { name: "Generate", exact: true }).click();
await toast(/STL-\d+ prepared/);
await page.waitForURL(/settlements\/[0-9a-f-]{36}/);
await page.getByRole("button", { name: "Submit for review" }).click();
await toast(/Submitted for review/);

step(12, "Approve the settlement");
await page.getByRole("button", { name: "Approve", exact: true }).click();
await page.getByRole("button", { name: "Approve settlement" }).click();
await toast(/Settlement approved/);

step(13, "Export a sales report");
await go("/reports?report=sales_by_rep");
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export to Excel" }).click()]);
console.log("   ✓ downloaded", download.suggestedFilename());

await browser.close();
if (errors.length) {
  console.error("\nPage errors:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("\nDemo walkthrough completed successfully.");
