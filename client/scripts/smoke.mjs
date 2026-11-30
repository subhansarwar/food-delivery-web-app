// Headless smoke test: signs in as the demo admin, opens every route and a
// sample of detail pages, and fails on uncaught page errors or console errors.
// Usage: npm run build && npx next start -p 3124 &  then  node scripts/smoke.mjs [baseUrl]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3124";
const routes = [
  "/dashboard", "/fleet/live", "/sales/orders", "/sales/orders/new", "/sales/invoices", "/customers", "/payments", "/returns",
  "/fleet", "/deliveries", "/routes", "/visits", "/products", "/inventory/warehouse", "/inventory/vans", "/inventory/transfers",
  "/inventory/batches", "/employees", "/targets", "/settlements", "/reports", "/import-export", "/users", "/notifications", "/settings",
];
const detailPatterns = [/^\/customers\/[0-9a-f-]{36}$/, /^\/sales\/orders\/[0-9a-f-]{36}$/, /^\/sales\/invoices\/[0-9a-f-]{36}$/, /^\/deliveries\/[0-9a-f-]{36}$/, /^\/fleet\/[0-9a-f-]{36}$/, /^\/employees\/[0-9a-f-]{36}$/, /^\/settlements\/[0-9a-f-]{36}$/];

const ignore = [/tile\.openstreetmap/i, /Failed to load resource/i, /favicon/i, /ERR_NAME_NOT_RESOLVED/i, /ERR_INTERNET_DISCONNECTED/i];
const problems = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let current = "";
page.on("pageerror", (e) => problems.push(`[pageerror] ${current}: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error" && !ignore.some((r) => r.test(m.text()))) problems.push(`[console] ${current}: ${m.text().slice(0, 300)}`);
});

current = "/login";
await page.goto(`${base}/login`);
await page.getByText("Super Administrator").first().click({ timeout: 60_000 });
await page.waitForURL(/dashboard/, { timeout: 60_000 });

const found = new Set();
for (const r of routes) {
  current = r;
  await page.goto(`${base}${r}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("main h1, main h2", { timeout: 60_000 }).catch(() => problems.push(`[render] ${r}: no heading rendered`));
  await page.waitForTimeout(1200);
  const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")));
  for (const h of hrefs) for (const p of detailPatterns) if (h && p.test(h)) found.add(p.source + "|" + h);
  console.log("ok", r);
}
const details = new Map();
for (const f of found) {
  const [pattern, href] = f.split("|");
  if (!details.has(pattern)) details.set(pattern, href);
}
for (const href of details.values()) {
  current = href;
  await page.goto(`${base}${href}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("main h1", { timeout: 60_000 }).catch(() => problems.push(`[render] ${href}: no heading`));
  await page.waitForTimeout(1000);
  console.log("ok", href);
}
await browser.close();
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + [...new Set(problems)].join("\n"));
  process.exit(1);
}
console.log("\nSmoke test passed: no runtime errors.");
