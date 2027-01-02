import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { colorSchemes, colors } from "../shared-theme/themePrimitives";
import { formatPaidDate } from "./labourFormat";
import { hasRecords, REPORT_TYPE_LABELS, reportPeriodLabel, reportSections } from "./projectReportContent";
import { downloadFile } from "./purchaseOrderPdf";

const BRAND = colors.buttonPrimary;
const ON_BRAND = colorSchemes.light.palette.primary.contrastText;
const TEXT = colors.organizationProfileText;
const MUTED = colors.dashboardMutedText;
const BORDER = colors.listItemCardBorder;
const SURFACE = colors.dashboardCanvas;

// Page layout in millimetres.
const MARGIN = 12;
const LINE = 4.6;
const RADIUS = 1.2;
const GAP = 3;
const BAR_HEIGHT = 4.4;
const TOP = 13;
const FOOTER_HEIGHT = 18;
const LOGO_WIDTH = 58;
const LOGO_HEIGHT = 34;
const INFO_HEIGHT = 14;
const CARD_HEIGHT = 13;
const NOTICE_HEIGHT = 9;
const PHOTO_NOTICE_WIDTH = 56;
const SIGNATURE_WIDTH = 36;
const PHOTO_COLUMNS = 3;
const PHOTO_HEIGHT = 44;
// Keeps the file small enough to send from a phone.
const MAX_PDF_PHOTOS = 30;
const MAX_PHOTO_EDGE = 900;

// Line icons on a 24 x 24 grid: paths are point lists, circles are [x, y, radius].
const ICONS = {
  taskUpdate: { paths: [[[7.5, 12.5], [11, 16], [17, 9]]], circles: [[12, 12, 10]] },
  photos: {
    paths: [[[1, 20], [1, 7], [6.5, 7], [8.5, 4], [15.5, 4], [17.5, 7], [23, 7], [23, 20], [1, 20]]],
    circles: [[12, 13, 4]],
  },
  issues: { paths: [[[12, 3], [22.5, 21], [1.5, 21], [12, 3]], [[12, 9.5], [12, 14]], [[12, 17.4], [12, 17.6]]] },
  workDown: { paths: [[[1, 12], [6, 12], [9, 3], [15, 21], [18, 12], [23, 12]]] },
  inventory: {
    paths: [
      [[12, 1.5], [21, 6.7], [21, 17.3], [12, 22.5], [3, 17.3], [3, 6.7], [12, 1.5]],
      [[3, 6.7], [12, 12], [21, 6.7]],
      [[12, 12], [12, 22.5]],
      [[7.5, 4.1], [16.5, 9.3]],
    ],
  },
  info: { paths: [[[12, 11], [12, 17]], [[12, 7], [12, 7.2]]], circles: [[12, 12, 10]] },
};

// Built-in PDF fonts have no rupee glyph.
const plain = (text) => String(text).replaceAll("₹", "Rs. ");
const cellText = (cell) => plain(typeof cell === "object" ? [cell.text, cell.sub].filter(Boolean).join("\n") : cell);

// "In progress" -> "In Progress", the style of the PDF's labels.
const titleCase = (text) => text.replace(/(^|[\s-])[a-z]/g, (match) => match.toUpperCase());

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

// `logo` is a PNG data URL. Without one, the organization's name takes its place.
export async function buildProjectReportPdf(report, { organizationName, logo } = {}) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageBottom = pageHeight - FOOTER_HEIGHT;
  const right = pageWidth - MARGIN;
  const contentWidth = pageWidth - MARGIN * 2;
  const projectName = report.data.project?.title || "Project";
  const creator = report.createdBy?.name || "-";
  let y = TOP;

  const ensureSpace = (height) => {
    if (y + height <= pageBottom) return;
    doc.addPage();
    y = TOP;
  };
  const font = (size, color = TEXT, style = "normal") =>
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(color);
  const wrap = (text, width) => doc.splitTextToSize(plain(text), width);
  // One line of text, made smaller when it is too wide.
  const fitLine = (text, x, baseline, width, size) => {
    const line = plain(text);
    const textWidth = doc.setFontSize(size).getTextWidth(line);
    if (textWidth > width) doc.setFontSize((size * width) / textWidth);
    doc.text(line, x, baseline);
  };
  const write = (text, { size = 9, color = TEXT, style = "normal" } = {}) => {
    font(size, color, style);
    wrap(text, contentWidth).forEach((line) => {
      ensureSpace(LINE);
      font(size, color, style).text(line, MARGIN, y + LINE - 1.2);
      y += LINE;
    });
  };
  const box = (x, top, width, height, { dashed = false } = {}) => {
    doc.setFillColor(SURFACE).setDrawColor(BORDER).setLineWidth(dashed ? 0.4 : 0.25);
    if (dashed) doc.setLineDashPattern([1.2, 0.8], 0);
    doc.roundedRect(x, top, width, height, RADIUS, RADIUS, "FD");
    doc.setLineDashPattern([], 0);
  };
  const icon = (name, x, top, size) => {
    const unit = size / 24;
    const { paths, circles = [] } = ICONS[name];
    doc.setDrawColor(MUTED).setLineWidth(0.3).setLineCap("round").setLineJoin("round");
    paths.forEach(([start, ...points]) => {
      const steps = points.map((point, index) => {
        const previous = index ? points[index - 1] : start;
        return [(point[0] - previous[0]) * unit, (point[1] - previous[1]) * unit];
      });
      doc.lines(steps, x + start[0] * unit, top + start[1] * unit, [1, 1], "S");
    });
    circles.forEach(([cx, cy, radius]) => doc.circle(x + cx * unit, top + cy * unit, radius * unit, "S"));
    doc.setLineCap("butt").setLineJoin("miter");
  };

  const drawHeader = () => {
    if (logo) {
      const { width, height } = doc.getImageProperties(logo);
      const scale = Math.min(LOGO_WIDTH / width, LOGO_HEIGHT / height);
      const logoHeight = height * scale;
      doc.addImage(logo, "PNG", MARGIN, y + (LOGO_HEIGHT - logoHeight) / 2, width * scale, logoHeight, undefined, "FAST");
    } else if (organizationName) {
      box(MARGIN, y, LOGO_WIDTH, LOGO_HEIGHT);
      font(13, TEXT, "bold");
      const lines = wrap(organizationName, LOGO_WIDTH - 8).slice(0, 4);
      doc.text(lines, MARGIN + LOGO_WIDTH / 2, y + LOGO_HEIGHT / 2 - ((lines.length - 1) * 5.3) / 2 + 1.6, { align: "center" });
    }

    const headingWidth = contentWidth - LOGO_WIDTH - 10;
    font(23, BRAND, "bold").text("PROJECT REPORT", right, y + 9.5, { align: "right" });
    let baseline = y + 19;
    font(14, TEXT, "bold");
    wrap(projectName, headingWidth).forEach((line) => {
      doc.text(line, right, baseline, { align: "right" });
      baseline += 6;
    });
    font(9.5).text(plain(`${REPORT_TYPE_LABELS[report.type]} report   |   ${reportPeriodLabel(report)}`), right, baseline + 0.3, { align: "right" });
    font(9.5, MUTED);
    wrap(`Created by ${creator} on ${formatCreated(report.createdAt)}`, headingWidth).forEach((line) => {
      baseline += 5.2;
      doc.text(line, right, baseline + 0.3, { align: "right" });
    });
    y = Math.max(y + LOGO_HEIGHT, baseline + 2) + 6;
  };

  const drawInfo = () => {
    const columns = [
      ["Project Name:", projectName],
      ["Report Date:", reportPeriodLabel(report)],
      ["Created By:", creator],
      // Every saved report is a finished snapshot; there is no approval step.
      ["Status:", "Generated"],
    ];
    const width = contentWidth / columns.length;
    font(9, TEXT, "bold");
    const values = columns.map(([, value]) => wrap(value, width - 6));
    const height = INFO_HEIGHT + (Math.max(...values.map((lines) => lines.length)) - 1) * 4;
    box(MARGIN, y, contentWidth, height);
    columns.forEach(([label], index) => {
      const x = MARGIN + index * width;
      if (index) doc.line(x, y + 2.5, x, y + height - 2.5);
      font(8, MUTED).text(label, x + 3, y + 5.4);
      font(9, TEXT, "bold").text(values[index], x + 3, y + 10, { lineHeightFactor: 1.26 });
    });
    y += height;
  };

  const drawStats = (stats) => {
    const width = (contentWidth - GAP * (stats.length - 1)) / stats.length;
    stats.forEach(([label, value], index) => {
      const x = MARGIN + index * (width + GAP);
      box(x, y, width, CARD_HEIGHT);
      font(8, MUTED);
      fitLine(titleCase(label), x + 2.6, y + 4.9, width - 5.2, 8);
      font(12, TEXT, "bold");
      fitLine(value, x + 2.6, y + 10.2, width - 5.2, 12);
    });
    y += CARD_HEIGHT + GAP;
  };

  const drawEmpty = (section) => {
    const isPhotos = Boolean(section.photos);
    box(MARGIN, y, isPhotos ? PHOTO_NOTICE_WIDTH : contentWidth, NOTICE_HEIGHT, { dashed: isPhotos });
    icon(section.id, MARGIN + 2.6, y + 2.6, 3.8);
    font(9).text(plain(section.empty), MARGIN + 8.2, y + 5.6);
    y += NOTICE_HEIGHT + GAP;
  };

  const drawTable = (table) => {
    if (table.title) {
      ensureSpace(20);
      write(table.title, { size: 10, style: "bold" });
      y += 1;
    }
    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: TOP, bottom: FOOTER_HEIGHT },
      head: [table.columns],
      body: table.rows.map((row) => row.map(cellText)),
      theme: "plain",
      rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: 8, textColor: TEXT, cellPadding: 1.8, lineColor: BORDER, overflow: "linebreak" },
      headStyles: { fillColor: SURFACE, textColor: MUTED, fontStyle: "bold", lineWidth: { top: 0.25, bottom: 0.25 } },
      bodyStyles: { lineWidth: { bottom: 0.25 } },
    });
    y = doc.lastAutoTable.finalY + GAP;
  };

  const drawPhotos = async (section) => {
    const photos = (await Promise.all(section.photos.slice(0, MAX_PDF_PHOTOS).map((photo) => photo.url && loadPhoto(photo.url)))).filter(Boolean);
    const cellWidth = (contentWidth - GAP * (PHOTO_COLUMNS - 1)) / PHOTO_COLUMNS;
    photos.forEach((photo, index) => {
      const column = index % PHOTO_COLUMNS;
      if (column === 0) ensureSpace(PHOTO_HEIGHT);
      const scale = Math.min(cellWidth / photo.width, PHOTO_HEIGHT / photo.height);
      doc.addImage(photo.data, "JPEG", MARGIN + column * (cellWidth + GAP), y, photo.width * scale, photo.height * scale);
      if (column === PHOTO_COLUMNS - 1 || index === photos.length - 1) y += PHOTO_HEIGHT + GAP;
    });
    if (photos.length < section.photoTotal) {
      write(`${photos.length} of ${section.photoTotal} photos are in this PDF. Open the report in Odra Ops to see the rest.`, { color: MUTED });
      y += GAP;
    }
  };

  const drawSection = async (section) => {
    y += 3.3;
    // Keeps a heading with its numbers and the start of what follows.
    ensureSpace(section.photos?.length ? 8 + PHOTO_HEIGHT : 8 + CARD_HEIGHT + GAP + NOTICE_HEIGHT);
    doc.setFillColor(BRAND).rect(MARGIN, y, 1, 5.3, "F");
    const title = section.title.toUpperCase();
    font(13, TEXT, "bold").text(title, MARGIN + 3.2, y + 4.3);
    if (section.id === "taskUpdate") icon("info", MARGIN + 5.2 + doc.getTextWidth(title), y + 1, 3.3);
    y += 8;

    if (section.stats.length) drawStats(section.stats);
    if (section.note) {
      write(section.note);
      y += GAP;
    }
    // A summary's Work Down has no table: its numbers above already say it.
    if (!hasRecords(section) && (section.photos || section.tables.length)) drawEmpty(section);
    section.tables.filter((table) => table.rows.length).forEach(drawTable);
    if (section.photos?.length) await drawPhotos(section);
  };

  const drawSignatures = () => {
    y += 4;
    ensureSpace(8);
    const baseline = y + 4;
    const lineStart = right - SIGNATURE_WIDTH;
    font(9).text("Approved By:", lineStart - 2, baseline, { align: "right" });
    const role = report.createdBy?.role;
    const preparedBy = `Prepared By: ${creator}${role ? ` (${role})` : ""}`;
    const preparedWidth = lineStart - 30 - MARGIN - SIGNATURE_WIDTH;
    fitLine(preparedBy, MARGIN, baseline, preparedWidth, 9);
    const preparedEnd = MARGIN + doc.getTextWidth(plain(preparedBy)) + 2;
    doc.setDrawColor(TEXT).setLineWidth(0.25);
    doc.line(lineStart, baseline + 1.5, right, baseline + 1.5);
    doc.line(preparedEnd, baseline + 1.5, preparedEnd + SIGNATURE_WIDTH, baseline + 1.5);
  };

  // The orange bar and the footer, on every page.
  const drawPageFrames = () => {
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page += 1) {
      doc.setPage(page).setFillColor(BRAND).rect(0, 0, pageWidth, BAR_HEIGHT, "F");
      doc.saveGraphicsState().setGState(new doc.GState({ opacity: 0.12 }));
      doc.setFillColor(ON_BRAND).triangle(pageWidth - 42, 0, pageWidth, 0, pageWidth, BAR_HEIGHT, "F");
      doc.restoreGraphicsState();
      doc.setDrawColor(BORDER).setLineWidth(0.25).line(MARGIN, pageHeight - 14, right, pageHeight - 14);
      font(8, MUTED).text(`Page ${page} of ${pages}   |   Generated via ODRAOPS Construction ERP   |   Confidential`, pageWidth / 2, pageHeight - 8.5, { align: "center" });
    }
  };

  drawHeader();
  drawInfo();
  y += GAP;
  for (const section of reportSections(report)) await drawSection(section);
  drawSignatures();
  drawPageFrames();
  return doc.output("blob");
}

function formatCreated(value) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export async function downloadProjectReportPdf(report, branding) {
  const period = report.from === report.to ? formatPaidDate(report.from) : `${formatPaidDate(report.from)} to ${formatPaidDate(report.to)}`;
  downloadFile(
    await buildProjectReportPdf(report, branding),
    `${report.data.project?.title || "Project"} report ${period}.pdf`
  );
}
