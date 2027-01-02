import { useCallback, useEffect, useRef, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import ListItemCard from "../../Components/atoms/ListItemCard/ListItemCard";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import usePopup from "../../contexts/usePopup";
import { fetchProjectReports } from "../../services/projectReportService";
import { formatShortDate } from "../../utils/formatShortDate";
import { errorMessage } from "../../utils/labourFormat";
import { REPORT_TYPE_LABELS, reportPeriodLabel } from "../../utils/projectReportContent";
import ReportDetails from "./ReportDetails";
import Reports from "./Reports";
import "./ProjectReports.css";

const EMPTY_LIST = { items: [], page: 0, pages: 0 };

// Report tab of a project: saved reports, the Create Report form and one open report.
// `initialReport` (a row of the list) opens on that report instead of the list.
export default function ProjectReports({ projectId, projectTitle, initialReport = null }) {
  const { showPopup } = usePopup();
  const [view, setView] = useState(initialReport ? { name: "detail", report: initialReport } : { name: "list" }); // list, create or detail
  const [list, setList] = useState(EMPTY_LIST);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestRef = useRef(0);

  const loadPage = useCallback(async (page) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (page === 1) {
      setLoading(true);
      setLoadingMore(false);
      setLoadError("");
    } else {
      setLoadingMore(true);
    }
    try {
      const data = await fetchProjectReports(projectId, { page });
      if (requestRef.current !== request) return;
      setList((current) => {
        const kept = page === 1 ? [] : current.items;
        const known = new Set(kept.map((report) => report._id));
        return {
          items: [...kept, ...data.reports.filter((report) => !known.has(report._id))],
          page,
          pages: data.pagination.pages,
        };
      });
    } catch (error) {
      if (requestRef.current !== request) return;
      const message = errorMessage(error, "Could not load reports.");
      if (page === 1) setLoadError(message);
      else showPopup({ title: "Reports not loaded", message, variant: "error" });
    } finally {
      if (requestRef.current === request) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [projectId, showPopup]);

  useEffect(() => {
    loadPage(1);
    return () => { requestRef.current += 1; };
  }, [loadPage]);

  const openList = () => setView({ name: "list" });

  if (view.name === "create") {
    return (
      <div className="project-reports-panel">
        <Reports
          projectId={projectId}
          projectTitle={projectTitle}
          onClose={openList}
          onCreated={(report) => {
            setView({ name: "detail", report });
            loadPage(1);
          }}
        />
      </div>
    );
  }

  if (view.name === "detail") {
    return <ReportDetails key={view.report._id} report={view.report} onBack={openList} />;
  }

  const renderList = () => {
    if (loading) {
      return (
        <div className="project-reports__items" aria-label="Loading reports" aria-busy="true">
          {[0, 1, 2].map((key) => <Skeleton key={key} variant="rounded" height="var(--list-item-card-height)" />)}
        </div>
      );
    }
    if (loadError) {
      return (
        <div className="project-reports__state" role="alert">
          <p>{loadError}</p>
          <Button variant="outlined" size="compact" onClick={() => loadPage(1)}>Try again</Button>
        </div>
      );
    }
    if (!list.items.length) {
      return (
        <div className="project-reports__state">
          <strong>No reports yet</strong>
          <p>Create a report to see tasks, photos, issues and stock for the dates you pick.</p>
        </div>
      );
    }
    return (
      <>
        <div className="project-reports__items">
          {list.items.map((report) => (
            <ListItemCard
              key={report._id}
              title={reportPeriodLabel(report)}
              iconVariant="document"
              statuses={[{
                label: REPORT_TYPE_LABELS[report.type],
                tone: report.type === "detailed" ? "blue" : "gray",
                variant: "compact",
              }]}
              details={[
                { label: "Created by", value: report.createdBy?.name || "-" },
                { label: "Created on", value: formatShortDate(report.createdAt) },
              ]}
              onClick={() => setView({ name: "detail", report })}
            />
          ))}
        </div>
        {list.page < list.pages && (
          <Button
            className="project-reports__more"
            variant="outlined"
            size="compact"
            disabled={loadingMore}
            state={loadingMore ? "running" : undefined}
            onClick={() => loadPage(list.page + 1)}
          >
            Load older
          </Button>
        )}
      </>
    );
  };

  return (
    <section className="project-reports" aria-label="Project reports">
      {renderList()}
      <BottomActionBar aria-label="Report actions" floatingOnPhone>
        <Button variant="contained" size="compact" icon="plus-math" onClick={() => setView({ name: "create" })}>
          Create Report
        </Button>
      </BottomActionBar>
    </section>
  );
}
