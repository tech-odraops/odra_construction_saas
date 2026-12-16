import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { colorSchemes, colors } from "../shared-theme/themePrimitives";

const BRAND = colorSchemes.light.palette.primary.main;
const TEXT = colors.organizationProfileText;
const MUTED = colors.dashboardMutedText;
const BORDER = colors.dashboardBorder;
const ON_BRAND = colorSchemes.light.palette.primary.contrastText;
const MARGIN = 14;
const LINE = 4.6;

// Built-in PDF fonts have no rupee glyph, so amounts use "Rs.".
const money = (value) => `Rs. ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value || 0))}`;
const quantity = (value) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(value || 0));
const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value))
  : "—";
const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value))
  : "—";

const vendorOf = (order) => {
  const populated = order.vendorId && typeof order.vendorId === "object" ? order.vendorId : {};
  return { ...populated, ...Object.fromEntries(Object.entries(order.vendorSnapshot || {}).filter(([, value]) => value)) };
};

// Writes label/value lines in a column and returns the y below the block.
const writeBlock = (doc, x, y, width, title, lines) => {
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(BRAND).text(title, x, y);
  let cursor = y + LINE + 0.6;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(TEXT);
  lines.filter(Boolean).forEach((line) => {
    const wrapped = doc.splitTextToSize(line, width);
    doc.text(wrapped, x, cursor);
    cursor += wrapped.length * LINE;
  });
  return cursor;
};

export function buildPurchaseOrderPdf(order, organizationName) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const half = (pageWidth - MARGIN * 2) / 2;
  const rightX = MARGIN + half + 4;
  const vendor = vendorOf(order);
  const billing = order.billingAddress || {};
  const indent = order.indentId && typeof order.indentId === "object" ? order.indentId : null;

  doc.setFillColor(BRAND).rect(0, 0, pageWidth, 4, "F");
  doc.setFont("helvetica", "bold").setFontSize(24).setTextColor(BRAND).text("PURCHASE ORDER", MARGIN, 18);

  const companyBottom = writeBlock(doc, MARGIN, 28, half, organizationName || "Company", [
    billing.address,
    billing.gstin && `GSTIN: ${billing.gstin}`,
    order.createdBy?.name && `Created By: ${order.createdBy.name} | ${formatDateTime(order.createdAt)}`
  ]);
  const metaBottom = writeBlock(doc, rightX, 28, half - 4, `PO No: ${order.poNumber}`, [
    indent?.indentNumber && `Request No: ${indent.indentNumber}`,
    `Expected Delivery: ${formatDate(order.deliveryDate)}`,
    order.issuedAt && `Issued On: ${formatDate(order.issuedAt)}`
  ]);

  const blocksY = Math.max(companyBottom, metaBottom) + 6;
  const vendorBottom = writeBlock(doc, MARGIN, blocksY, half, "Vendor", [
    vendor.name,
    vendor.contactName && `Contact: ${vendor.contactName}`,
    vendor.phone && `Phone: ${vendor.phone}`,
    vendor.email && `Email: ${vendor.email}`,
    vendor.address && `Address: ${vendor.address}`,
    vendor.taxId && `GSTIN: ${vendor.taxId}`
  ]);
  const shipBottom = writeBlock(doc, rightX, blocksY, half - 4, "Ship To", [
    order.locationId?.name,
    order.deliveryAddress && `Delivery Address: ${order.deliveryAddress}`,
    (billing.label || billing.address) && `Billing Address: ${[billing.label, billing.address].filter(Boolean).join(", ")}`
  ]);

  autoTable(doc, {
    startY: Math.max(vendorBottom, shipBottom) + 4,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Item Details", "Qty", "Unit Price", "Disc %", "GST %", "Total"]],
    body: (order.items || []).map((item) => [
      item.materialName,
      `${quantity(item.orderedQuantity)} ${item.unit}`,
      item.unitPrice == null ? "—" : money(item.unitPrice),
      `${quantity(item.discountPercent)}%`,
      `${quantity(item.gstRate)}%`,
      money(item.taxableValue)
    ]),
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, textColor: TEXT, cellPadding: 2.4, lineColor: BORDER },
    headStyles: { fillColor: BRAND, textColor: ON_BRAND, fontStyle: "bold" },
    bodyStyles: { lineWidth: { bottom: 0.2 } },
    columnStyles: { 0: { fontStyle: "bold" }, 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
    didParseCell: ({ section, column, cell }) => {
      if (section === "head" && column.index > 0) cell.styles.halign = "right";
    }
  });

  const discount = Number(order.totalDiscount || 0) + Number(order.additionalDiscount || 0);
  const totals = [
    ["Sub Total", money(order.subtotal)],
    discount > 0 && ["Discount", `- ${money(discount)}`],
    ["CGST", money(order.totalCgst)],
    ["SGST", money(order.totalSgst)],
    Number(order.shippingCost || 0) > 0 && ["Shipping", money(order.shippingCost)],
    Number(order.roundOffAmount || 0) !== 0 && ["Round Off", money(order.roundOffAmount)]
  ].filter(Boolean);

  const labelX = pageWidth - MARGIN - 70;
  const valueX = pageWidth - MARGIN - 2;
  let y = doc.lastAutoTable.finalY + 8;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(TEXT);
  totals.forEach(([label, value]) => {
    doc.text(label, labelX, y);
    doc.text(value, valueX, y, { align: "right" });
    y += LINE + 0.8;
  });
  doc.setFillColor(BRAND).rect(labelX - 3, y - 3.4, valueX - labelX + 5, 8, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(ON_BRAND);
  doc.text("Total", labelX, y + 1.8);
  doc.text(money(order.totalAmount), valueX, y + 1.8, { align: "right" });

  y += 14;
  const footer = [
    `Remarks: ${order.notes || "—"}`,
    `Linked Indent: ${indent?.indentNumber || "Not linked"}`,
    order.attachments?.length && `Attachment: ${order.attachments.map((attachment) => attachment.name || "Attachment").join(", ")}`,
    order.paymentTerms && `Payment Terms: ${order.paymentTerms}`,
    order.termsAndConditions && `Terms & Conditions: ${order.termsAndConditions}`
  ].filter(Boolean);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(MUTED);
  footer.forEach((line) => {
    doc.splitTextToSize(line, pageWidth - MARGIN * 2).forEach((part) => {
      if (y > doc.internal.pageSize.getHeight() - MARGIN) {
        doc.addPage();
        y = MARGIN + 4;
      }
      doc.text(part, MARGIN, y);
      y += LINE;
    });
  });

  return doc.output("blob");
}

// Opens the share sheet where files can be shared, otherwise downloads the PDF.
// Resolves "shared", "downloaded" or "cancelled".
export async function sharePurchaseOrderPdf(order, organizationName) {
  const fileName = `${[organizationName, order.poNumber].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "-")}.pdf`;
  const blob = buildPurchaseOrderPdf(order, organizationName);
  const file = new File([blob], fileName, { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `Purchase Order ${order.poNumber}` });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      throw error;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return "downloaded";
}
