import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { colorSchemes, colors } from "../shared-theme/themePrimitives";
import { formatPaidDate } from "./labourFormat";
import { hasRecords, REPORT_TYPE_LABELS, reportPeriodLabel, reportSections } from "./projectReportContent";
import { downloadFile } from "./purchaseOrderPdf";

const { main: BRAND, contrastText: ON_BRAND } = colorSchemes.light.palette.primary;
const TEXT = colors.organizationProfileText;
const MUTED = colors.dashboardMutedText;
const BORDER = colors.dashboardBorder;
const MARGIN = 14;
const LINE = 4.6;
const PHOTO_COLUMNS = 3;
const PHOTO_GAP = 4;
const PHOTO_HEIGHT = 44;
// Keeps the file small enough to send from a phone.
const MAX_PDF_PHOTOS = 30;
const MAX_PHOTO_EDGE = 900;

// Built-in PDF fonts have no rupee glyph.
const plain = (text) => String(text).replaceAll("₹", "Rs. ");
const cellText = (cell) => plain(typeof cell === "object" ? [cell.text, cell.sub].filter(Boolean).join("\n") : cell);

// A photo as a small JPEG, or null when it can't be read.
const loadPhoto = async (url) => {
  try {
    // Skips a copy cached by an <img>, which can lack the cross-origin header.
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return { data: canvas.toDataURL("image/jpeg", 0.8), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  }
};

export async function buildProjectReportPdf(report, organizationName) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageBottom = doc.internal.pageSize.getHeight() - MARGIN;
  const contentWidth = pageWidth - MARGIN * 2;
  let y = 18;

  const ensureSpace = (height) => {
    if (y + height <= pageBottom) return;
    doc.addPage();
    y = MARGIN + LINE;
  };
  const write = (text, { size = 9, color = TEXT, style = "normal" } = {}) => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(color);
    doc.splitTextToSize(plain(text), contentWidth).forEach((line) => {
      ensureSpace(LINE);
      doc.setFont("helvetica", style).setFontSize(size).setTextColor(color).text(line, MARGIN, y);
      y += LINE;
    });
  };

  doc.setFillColor(BRAND).rect(0, 0, pageWidth, 4, "F");
  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(BRAND).text("PROJECT REPORT", MARGIN, y);
  y += 8;
  write(report.data.project?.title || "Project", { size: 12, style: "bold" });
  write([organizationName, `${REPORT_TYPE_LABELS[report.type]} report`, reportPeriodLabel(report)].filter(Boolean).join("  |  "));
  write(`Created by ${report.createdBy?.name || "-"} on ${formatCreated(report.createdAt)}`, { color: MUTED });

  for (const section of reportSections(report)) {
    y += 5;
    ensureSpace(24);
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(BRAND).text(section.title, MARGIN, y);
    y += LINE + 1.5;
    if (section.stats.length) write(section.stats.map(([label, value]) => `${label}: ${value}`).join("   |   "), { style: "bold" });
    if (section.note) write(section.note);
    // A summary's Work Down has no table: its numbers above already say it.
    if (!hasRecords(section) && (section.photos || section.tables.length)) write(section.empty, { color: MUTED });

    section.tables.filter((table) => table.rows.length).forEach((table) => {
      if (table.title) {
        y += 3;
        ensureSpace(16);
        write(table.title, { size: 10, style: "bold" });
      }
      autoTable(doc, {
        startY: y,
        margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN },
        head: [table.columns],
        body: table.rows.map((row) => row.map(cellText)),
        theme: "plain",
        rowPageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 8, textColor: TEXT, cellPadding: 1.8, lineColor: BORDER, overflow: "linebreak" },
        headStyles: { fillColor: BRAND, textColor: ON_BRAND, fontStyle: "bold" },
        bodyStyles: { lineWidth: { bottom: 0.2 } },
      });
      y = doc.lastAutoTable.finalY + LINE;
    });

    if (section.photos?.length) {
      const photos = (await Promise.all(section.photos.slice(0, MAX_PDF_PHOTOS).map((photo) => photo.url && loadPhoto(photo.url)))).filter(Boolean);
      const cellWidth = (contentWidth - PHOTO_GAP * (PHOTO_COLUMNS - 1)) / PHOTO_COLUMNS;
      photos.forEach((photo, index) => {
        const column = index % PHOTO_COLUMNS;
        if (column === 0) ensureSpace(PHOTO_HEIGHT);
        const scale = Math.min(cellWidth / photo.width, PHOTO_HEIGHT / photo.height);
        doc.addImage(photo.data, "JPEG", MARGIN + column * (cellWidth + PHOTO_GAP), y - LINE + 1, photo.width * scale, photo.height * scale);
        if (column === PHOTO_COLUMNS - 1 || index === photos.length - 1) y += PHOTO_HEIGHT + PHOTO_GAP;
      });
      if (photos.length < section.photoTotal) {
        write(`${photos.length} of ${section.photoTotal} photos are in this PDF. Open the report in Odra Ops to see the rest.`, { color: MUTED });
      }
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page).setFont("helvetica", "normal").setFontSize(8).setTextColor(MUTED);
    doc.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageBottom + 7, { align: "right" });
  }
  return doc.output("blob");
}

function formatCreated(value) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export async function downloadProjectReportPdf(report, organizationName) {
  const period = report.from === report.to ? formatPaidDate(report.from) : `${formatPaidDate(report.from)} to ${formatPaidDate(report.to)}`;
  downloadFile(
    await buildProjectReportPdf(report, organizationName),
    `${report.data.project?.title || "Project"} report ${period}.pdf`
  );
}
