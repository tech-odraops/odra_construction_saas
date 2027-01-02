import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import usePopup from "../../contexts/usePopup";
import { selectOrganizationName } from "../../redux/slices/authSlice";
import { fetchProjectReport, fetchReportLogo } from "../../services/projectReportService";
import { formatShortDate } from "../../utils/formatShortDate";
import { errorMessage } from "../../utils/labourFormat";
import { hasRecords, REPORT_TYPE_LABELS, reportPeriodLabel, reportSections } from "../../utils/projectReportContent";
import "./ProjectReports.css";
import "./ReportDetails.css";

function Cell({ value }) {
  if (typeof value !== "object") return value;
  if (value.tone) return <StatusChips variant="compact" label={value.text} status={value.text} tone={value.tone} />;
  return (
    <span className="report-detail__cell">
      {value.text}
      {value.sub && <small>{value.sub}</small>}
    </span>
  );
}

// A table on wide screens; below 900px each row becomes a card with labels.
function ReportTable({ title, caption, columns, rows }) {
  return (
    <>
      {title && <h4 className="report-detail__table-title">{title}</h4>}
      <table className="report-detail__table" aria-label={title || caption}>
        <thead>
          <tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            // Saved rows never change or move.
            <tr key={rowIndex}>
              {row.map((value, index) => (
                <td key={columns[index]} data-label={columns[index]}><Cell value={value} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function PhotoGrid({ photos, total }) {
  return (
    <>
      <ul className="report-detail__photos">
        {photos.map((photo, index) => (
          <li key={photo.url || index}>
            {photo.url ? (
              <a href={photo.url} target="_blank" rel="noreferrer">
                <img src={photo.url} alt={photo.name || `Site photo from ${formatShortDate(photo.at)}`} loading="lazy" />
              </a>
            ) : <span className="report-detail__photo-missing">Photo not available</span>}
            <span className="report-detail__photo-date">{formatShortDate(photo.at)}</span>
          </li>
        ))}
      </ul>
      {photos.length < total && <p className="report-detail__muted">Showing {photos.length} of {total} photos.</p>}
    </>
  );
}

// One saved report. `header` comes from the list, or is the full report right after creating it.
export default function ReportDetails({ report: header, onBack }) {
  const { showPopup } = usePopup();
  const organizationName = useSelector(selectOrganizationName);
  const [report, setReport] = useState(header.data ? header : null);
  const [loadError, setLoadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const requestRef = useRef(0);
  const hasContent = Boolean(header.data);

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoadError("");
    try {
      const data = await fetchProjectReport(header._id);
      if (requestRef.current === request) setReport(data);
    } catch (error) {
      if (requestRef.current === request) setLoadError(errorMessage(error, "Could not load the report."));
    }
  }, [header._id]);

  useEffect(() => {
    if (!hasContent) load();
    return () => { requestRef.current += 1; };
  }, [hasContent, load]);

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      // Fresh photo links: the ones on screen may have expired. The PDF code loads only when needed.
      const [{ downloadProjectReportPdf }, latest, logo] = await Promise.all([
        import("../../utils/projectReportPdf"),
        fetchProjectReport(header._id),
        // The report is still useful without the logo, so a failure here doesn't stop the download.
        fetchReportLogo().catch((error) => {
          console.error("Could not load the organization logo:", error);
          return undefined;
        }),
      ]);
      await downloadProjectReportPdf(latest, { organizationName, logo });
      showPopup(logo === undefined
        ? { title: "Report downloaded without logo", message: "Your organization's logo could not be loaded. Download again to try with the logo.", variant: "success" }
        : { title: "Report downloaded", message: "The report was saved as a PDF.", variant: "success" });
    } catch (error) {
      console.error("Could not download the report:", error);
      showPopup({ title: "Report not downloaded", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setDownloading(false);
    }
  };

  const renderContent = () => {
    if (loadError) {
      return (
        <div className="project-reports__state" role="alert">
          <p>{loadError}</p>
          <Button variant="outlined" size="compact" onClick={load}>Try again</Button>
        </div>
      );
    }
    if (!report) {
      return (
        <div className="report-detail" aria-label="Loading report" aria-busy="true">
          {[0, 1, 2].map((key) => <Skeleton key={key} variant="rounded" height="var(--coming-soon-min-height)" />)}
        </div>
      );
    }
    return reportSections(report).map((section) => (
      <DetailSection key={section.id} title={section.title}>
        {section.stats.length > 0 && (
          <dl className="report-detail__stats">
            {section.stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        )}
        {section.note && <p className="report-detail__note">{section.note}</p>}
        {/* A summary's Work Down has no table: its numbers above already say it. */}
        {!hasRecords(section) && (section.photos || section.tables.length > 0) && (
          <p className="report-detail__muted">{section.empty}</p>
        )}
        {section.tables.filter((table) => table.rows.length).map((table) => (
          <ReportTable key={table.columns.join()} caption={section.title} {...table} />
        ))}
        {section.photos?.length > 0 && <PhotoGrid photos={section.photos} total={section.photoTotal} />}
      </DetailSection>
    ));
  };

  return (
    <section className="report-detail" aria-label="Report details">
      <header className="report-detail__header">
        <RoundIconButton icon="arrow-back" aria-label="Back to reports" onClick={onBack} />
        <div className="report-detail__heading">
          <h1>{reportPeriodLabel(header)}</h1>
          <p>{REPORT_TYPE_LABELS[header.type]} report by {header.createdBy?.name || "-"}, {formatShortDate(header.createdAt)}</p>
        </div>
        <Button
          variant="contained"
          size="compact"
          disabled={!report || downloading}
          state={downloading ? "running" : undefined}
          onClick={download}
        >
          Download PDF
        </Button>
      </header>
      {renderContent()}
    </section>
  );
}
