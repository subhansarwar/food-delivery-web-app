import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { AppSettings, Customer, Invoice, Payment } from "@/types/domain";
import { formatMoney } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { invoiceBalance } from "@/lib/domain/invoices";

/** Generates a branded invoice PDF in the browser (demo — not a certified tax invoice). */
export function downloadInvoicePdf(invoice: Invoice, customer: Customer | undefined, settings: AppSettings, payments: Payment[]) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const navy: [number, number, number] = [15, 23, 42];
  const emerald: [number, number, number] = [16, 185, 129];
  const money = (v: number) => formatMoney(v, { currency: invoice.currency });

  doc.setFillColor(...navy);
  doc.rect(0, 0, W, 88, "F");
  doc.setFillColor(...emerald);
  doc.rect(0, 88, W, 4, "F");
  if (settings.company.logoDataUrl) {
    try {
      doc.addImage(settings.company.logoDataUrl, 40, 22, 44, 44);
    } catch {
      /* unsupported image format — skip logo */
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(settings.company.name, settings.company.logoDataUrl ? 96 : 40, 44);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`${settings.company.address.line1}, ${settings.company.address.area}, ${settings.company.address.city}`, settings.company.logoDataUrl ? 96 : 40, 60);
  doc.text(`TRN ${settings.company.trn} · ${settings.company.phone} · ${settings.company.email}`, settings.company.logoDataUrl ? 96 : 40, 73);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(settings.tax.enabled ? "TAX INVOICE" : "INVOICE", W - 40, 44, { align: "right" });
  doc.setFontSize(10);
  doc.text(invoice.invoiceNumber, W - 40, 62, { align: "right" });

  doc.setTextColor(...navy);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("BILL TO", 40, 122);
  doc.setFont("helvetica", "normal");
  const billTo = customer
    ? [customer.businessName, customer.contactPerson, `${customer.address.line1}`, `${customer.address.area}, ${customer.address.city}, ${customer.address.emirate}`, customer.trn ? `TRN ${customer.trn}` : "", customer.phone].filter(Boolean)
    : ["—"];
  doc.text(billTo, 40, 136);

  const meta = [
    ["Issue date", fmtDate(invoice.issueDate)],
    ["Due date", fmtDate(invoice.dueDate)],
    ["Payment", invoice.paymentMethod.replace("_", " ")],
    ["Currency", invoice.currency],
  ];
  meta.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(k, W - 200, 122 + i * 14);
    doc.setFont("helvetica", "normal");
    doc.text(v, W - 40, 122 + i * 14, { align: "right" });
  });

  autoTable(doc, {
    startY: 210,
    head: [["#", "Description", "Qty", "Unit price", "Discount", `${settings.tax.label} %`, settings.tax.label, "Amount"]],
    body: invoice.lines.map((l, i) => [String(i + 1), l.description, String(l.quantity), money(l.unitPrice), money(l.discount), `${l.taxRateBps / 100}%`, money(l.tax), money(l.total)]),
    styles: { fontSize: 8.5, cellPadding: 5, textColor: navy },
    headStyles: { fillColor: [241, 245, 249], textColor: navy, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 22 }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let y = ((doc as any).lastAutoTable?.finalY ?? 260) + 18;
  const totals: [string, string][] = [
    ["Subtotal", money(invoice.subtotal)],
    ["Discounts", `-${money(invoice.discountTotal)}`],
    [`${settings.tax.label} (taxable ${money(invoice.subtotal - invoice.discountTotal)})`, money(invoice.taxTotal)],
    ["Total", money(invoice.total)],
    ["Paid", money(invoice.amountPaid)],
  ];
  if (invoice.amountCredited) totals.push(["Credit notes", `-${money(invoice.amountCredited)}`]);
  totals.push(["Balance due", money(invoiceBalance(invoice))]);
  totals.forEach(([k, v], i) => {
    const bold = k === "Total" || k === "Balance due";
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.text(k, W - 230, y + i * 15);
    doc.text(v, W - 40, y + i * 15, { align: "right" });
  });
  y += totals.length * 15 + 16;

  if (payments.length) {
    doc.setFont("helvetica", "bold");
    doc.text("Payments received", 40, y);
    autoTable(doc, {
      startY: y + 6,
      head: [["Receipt", "Date", "Method", "Amount"]],
      body: payments.map((p) => [p.receiptNumber, fmtDate(p.receivedAt), p.method.replace("_", " "), money(p.amount)]),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [241, 245, 249], textColor: navy },
      columnStyles: { 3: { halign: "right" } },
      margin: { left: 40, right: W / 2 },
    });
  }

  const H = doc.internal.pageSize.getHeight();
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "DEMONSTRATION DOCUMENT — generated by Food Distributions Pro (demo). Not a certified tax invoice; tax settings are configurable and must be validated before production use.",
    W / 2,
    H - 28,
    { align: "center", maxWidth: W - 80 },
  );
  doc.save(`${invoice.invoiceNumber}.pdf`);
}
