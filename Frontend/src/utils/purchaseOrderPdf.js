import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { colorSchemes, colors } from "../shared-theme/themePrimitives";

const DEFAULT_BRAND = colorSchemes.light.palette.primary.main;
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

// WCAG contrast of a hex colour against white, from 1 (white) to 21 (black).
const contrastWithWhite = (hex) => {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

// A pale brand colour can't be read as a heading or behind white text, so those use dark text.
const brandPalette = (brandColor) => {
  if (!brandColor) return { fill: DEFAULT_BRAND, heading: DEFAULT_BRAND, onFill: ON_BRAND };
  const readable = contrastWithWhite(brandColor) >= 3;
  return { fill: brandColor, heading: readable ? brandColor : TEXT, onFill: readable ? ON_BRAND : TEXT };
};

// Writes label/value lines in a column and returns the y below the block.
const writeBlock = (doc, headingColor, x, y, width, title, lines) => {
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(headingColor).text(title, x, y);
  let cursor = y + LINE + 0.6;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(TEXT);
  lines.filter(Boolean).forEach((line) => {
    const wrapped = doc.splitTextToSize(line, width);
    doc.text(wrapped, x, cursor);
    cursor += wrapped.length * LINE;
  });
  return cursor;
};

export function buildPurchaseOrderPdf(order, organizationName, brandColor) {
  const palette = brandPalette(brandColor);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const half = (pageWidth - MARGIN * 2) / 2;
  const rightX = MARGIN + half + 4;
  const vendor = vendorOf(order);
  const billing = order.billingAddress || {};
  const indent = order.indentId && typeof order.indentId === "object" ? order.indentId : null;

  doc.setFillColor(palette.fill).rect(0, 0, pageWidth, 4, "F");
  doc.setFont("helvetica", "bold").setFontSize(24).setTextColor(palette.heading).text("PURCHASE ORDER", MARGIN, 18);

  const companyBottom = writeBlock(doc, palette.heading, MARGIN, 28, half, organizationName || "Company", [
    billing.address,
    billing.gstin && `GSTIN: ${billing.gstin}`,
    order.createdBy?.name && `Created By: ${order.createdBy.name} | ${formatDateTime(order.createdAt)}`
  ]);
  const metaBottom = writeBlock(doc, palette.heading, rightX, 28, half - 4, `PO No: ${order.poNumber}`, [
    indent?.indentNumber && `Request No: ${indent.indentNumber}`,
    `Expected Delivery: ${formatDate(order.deliveryDate)}`,
    order.issuedAt && `Issued On: ${formatDate(order.issuedAt)}`
  ]);

  const blocksY = Math.max(companyBottom, metaBottom) + 6;
  const vendorBottom = writeBlock(doc, palette.heading, MARGIN, blocksY, half, "Vendor", [
    vendor.name,
    vendor.contactName && `Contact: ${vendor.contactName}`,
    vendor.phone && `Phone: ${vendor.phone}`,
    vendor.email && `Email: ${vendor.email}`,
    vendor.address && `Address: ${vendor.address}`,
    vendor.taxId && `GSTIN: ${vendor.taxId}`
  ]);
  const shipBottom = writeBlock(doc, palette.heading, rightX, blocksY, half - 4, "Ship To", [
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
    headStyles: { fillColor: palette.fill, textColor: palette.onFill, fontStyle: "bold" },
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
  doc.setFillColor(palette.fill).rect(labelX - 3, y - 3.4, valueX - labelX + 5, 8, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(palette.onFill);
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

// Characters that file systems refuse are replaced.
const safeFileName = (name) => name.replace(/[\\/:*?"<>|]/g, "-");

const pdfFileName = (order, organizationName) =>
  safeFileName(`${[organizationName, order.poNumber].filter(Boolean).join(" - ")}.pdf`);

export function downloadFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(fileName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// Downloads the PDF and returns it as a File.
export function downloadPurchaseOrderPdf(order, organizationName, brandColor) {
  const fileName = pdfFileName(order, organizationName);
  const blob = buildPurchaseOrderPdf(order, organizationName, brandColor);
  downloadFile(blob, fileName);
  return new File([blob], fileName, { type: "application/pdf" });
}

// Opens the share sheet where files can be shared, otherwise downloads the PDF.
// Resolves "shared", "downloaded" or "cancelled".
export async function sharePurchaseOrderPdf(order, organizationName, brandColor) {
  const fileName = pdfFileName(order, organizationName);
  const blob = buildPurchaseOrderPdf(order, organizationName, brandColor);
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
  downloadFile(blob, fileName);
  return "downloaded";
}
