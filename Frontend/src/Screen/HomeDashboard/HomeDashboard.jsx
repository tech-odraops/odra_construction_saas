import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import BusinessRoundedIcon from "@mui/icons-material/BusinessRounded";
import TaskAltRoundedIcon from "@mui/icons-material/TaskAltRounded";
import axiosInstance from "../../utils/axiosInstance";
import { createAuthenticatedSocket } from "../../utils/socket";
import usePopup from "../../contexts/usePopup";
import { selectRole } from "../../redux/slices/authSlice";
import Button from "../../Components/atoms/Button/Button";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import "./HomeDashboard.css";

const RECENT_LIMIT = 5;
const FOUNDER_PAGE_SIZE = 20;
const FILTERS = [
  { key: "all", status: null },
  { key: "ongoing", status: "Ongoing" },
  { key: "completed", status: "Completed" },
];

const STAT_CARDS = [
  { key: "totalProjects", labelKey: "total_projects", icon: <Icon variant="building" size="lg" gradient={null} />, tone: "total" },
  { key: "ongoingProjects", labelKey: "ongoing_projects", icon: <Icon variant="tower-crane" size="lg" gradient={null} />, tone: "ongoing" },
  { key: "completedProjects", labelKey: "completed_projects", icon: <TaskAltRoundedIcon aria-hidden="true" />, tone: "completed" },
];

// The founder list is paginated, so read every page that matches the search.
const fetchFounderProjects = async (search) => {
  const projects = [];
  for (let page = 1; ; page += 1) {
    const { data } = await axiosInstance.get("/projects", {
      params: { page, limit: FOUNDER_PAGE_SIZE, status: "all", search: search || undefined },
    });
    const pageProjects = data.projects || [];
    projects.push(...pageProjects);
    const total = Number(data.total) || 0;
    if (!pageProjects.length || projects.length >= total) return projects;
  }
};

const ROLE_CONFIG = {
  Founder: {
    i18nGroup: "contractor",
    eyebrow: "Founder",
    titleStart: "Founder",
    titleHighlight: "Dashboard",
    statsEndpoint: "/projects/dashboard",
    loadProjects: fetchFounderProjects,
    projectPath: (id) => `/founder/project/${id}`,
    allProjectsPath: "/founder/project",
    addProjectPath: "/founder/add-project",
  },
  "Site Engineer": {
    i18nGroup: "engineer",
    eyebrow: "Site Engineer",
    titleStart: "Site",
    titleHighlight: "Engineer Dashboard",
    statsEndpoint: "/projects/site-engineer/dashboard",
    loadProjects: async (search) => {
      const { data } = await axiosInstance.get("/projects/my-projects", { params: { search: search || undefined } });
      return data.projects || [];
    },
    projectPath: (id) => `/site-engineer/projects/${id}`,
    allProjectsPath: "/site-engineer/projects",
    addProjectPath: null,
  },
};

const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;

export default function HomeDashboard() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { showPopup } = usePopup();
  const role = useSelector(selectRole);
  const config = ROLE_CONFIG[role] || ROLE_CONFIG.Founder;
  const isFounder = role === "Founder";
  const tr = useCallback((key, fallback) => t(`dashboard.${config.i18nGroup}.${key}`, fallback), [config.i18nGroup, t]);

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState("");
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  useEffect(() => {
    let active = true;
    setStatsLoading(true);
    setStatsError("");
    axiosInstance.get(config.statsEndpoint)
      .then(({ data }) => { if (active) setStats(data); })
      .catch((error) => { if (active) setStatsError(errorMessage(error, tr("stats_error", "Could not load your project totals."))); })
      .finally(() => { if (active) setStatsLoading(false); });
    return () => { active = false; };
  }, [config.statsEndpoint, reloadKey, tr]);

  useEffect(() => {
    let active = true;
    setProjectsLoading(true);
    setProjectsError("");
    config.loadProjects(debouncedSearch)
      .then((list) => { if (active) setProjects(list); })
      .catch((error) => {
        if (!active) return;
        setProjects([]);
        setProjectsError(errorMessage(error, tr("projects_error", "Could not load your projects.")));
      })
      .finally(() => { if (active) setProjectsLoading(false); });
    return () => { active = false; };
  }, [config, debouncedSearch, reloadKey, tr]);

  // Live updates: engineers hear about new assignments, founders about new reports.
  useEffect(() => {
    const socket = createAuthenticatedSocket();
    if (!socket) return undefined;
    const event = isFounder ? "report:new" : "project:assigned";
    const handleEvent = (data) => {
      if (isFounder) {
        showPopup({ variant: "success", title: tr("report_received", "New report received"), message: data?.projectTitle || "" });
        return;
      }
      showPopup({ variant: "success", title: tr("project_assigned", "New project assigned"), message: data?.newProject?.title || "" });
      setReloadKey((key) => key + 1);
    };
    socket.on(event, handleEvent);
    return () => {
      socket.off(event, handleEvent);
      socket.disconnect();
    };
  }, [isFounder, showPopup, tr]);

  const counts = useMemo(() => ({
    all: projects.length,
    ongoing: projects.filter((project) => project.status === "Ongoing").length,
    completed: projects.filter((project) => project.status === "Completed").length,
  }), [projects]);

  const recentProjects = useMemo(() => {
    const status = FILTERS.find((item) => item.key === filter)?.status;
    return projects
      .filter((project) => !status || project.status === status)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, RECENT_LIMIT);
  }, [filter, projects]);

  const retry = () => setReloadKey((key) => key + 1);
  const filterLabels = {
    all: tr("filter_all", "All"),
    ongoing: tr("filter_ongoing", "Ongoing"),
    completed: tr("filter_completed", "Completed"),
  };
  const hasNoProjectsAtAll = !debouncedSearch && filter === "all" && !projects.length;

  return (
    <div className={`home-dashboard${config.addProjectPath ? " home-dashboard--has-fab" : ""}`}>
      <header className="home-dashboard__header">
        <p className="home-dashboard__eyebrow">{tr("eyebrow", config.eyebrow)}</p>
        <h1 className="home-dashboard__title">
          {tr("title_start", config.titleStart)} <span>{tr("title_highlight", config.titleHighlight)}</span>
        </h1>
        <p className="home-dashboard__subtitle">{tr("subtitle")}</p>
      </header>

      <section className="home-dashboard__stats" aria-label={tr("stats_label", "Project totals")} aria-busy={statsLoading}>
        {STAT_CARDS.map((card) => (
          <div key={card.key} className={`home-dashboard__stat home-dashboard__stat--${card.tone}`}>
            <span className="home-dashboard__stat-icon">
              {card.icon}
            </span>
            <span className="home-dashboard__stat-label">{tr(card.labelKey)}</span>
            {statsLoading
              ? <Skeleton variant="rounded" width="var(--dashboard-stat-icon-size)" height="var(--font-dashboard-stat-value-font-size)" />
              : <span className="home-dashboard__stat-value">{statsError ? "–" : stats?.[card.key] ?? 0}</span>}
          </div>
        ))}
      </section>
      {statsError && !statsLoading && (
        <div className="home-dashboard__error" role="alert">
          <span>{statsError}</span>
          <Button variant="outlined" size="compact" onClick={retry}>{tr("retry", "Try again")}</Button>
        </div>
      )}

      <div className="home-dashboard__search">
        <Input
          icon="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={tr("search_placeholder", "Search by project name, description or location...")}
          aria-label={tr("search_label", "Search your projects")}
          maxLength={100}
        />
      </div>

      <div className="home-dashboard__filters" role="group" aria-label={tr("filter_label", "Filter projects by status")}>
        {FILTERS.map(({ key }) => (
          <Button
            key={key}
            size="compact"
            variant={filter === key ? "contained" : "outlined"}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {filterLabels[key]} ({projectsLoading ? "…" : counts[key]})
          </Button>
        ))}
      </div>

      <section className="home-dashboard__projects" aria-labelledby="home-dashboard-recent" aria-busy={projectsLoading}>
        <div className="home-dashboard__section-heading">
          <h2 id="home-dashboard-recent">{tr("recent_projects", "Recent Projects")}</h2>
          <Link to={config.allProjectsPath} className="home-dashboard__view-all">
            {tr("view_all_projects", "View All Projects")} <span aria-hidden="true">→</span>
          </Link>
        </div>

        {projectsLoading ? (
          <ul className="home-dashboard__project-list" aria-label={tr("projects_loading", "Loading projects")}>
            {[0, 1, 2].map((item) => (
              <li key={item} className="home-dashboard__project home-dashboard__project--loading">
                <span className="home-dashboard__project-icon"><BusinessRoundedIcon aria-hidden="true" /></span>
                <span className="home-dashboard__project-body">
                  <Skeleton width="55%" />
                  <Skeleton width="35%" />
                  <Skeleton variant="rounded" width="100%" height="var(--home-dashboard-progress-height)" />
                </span>
              </li>
            ))}
          </ul>
        ) : projectsError ? (
          <div className="home-dashboard__error" role="alert">
            <span>{projectsError}</span>
            <Button variant="outlined" size="compact" onClick={retry}>{tr("retry", "Try again")}</Button>
          </div>
        ) : !recentProjects.length ? (
          <div className="home-dashboard__empty">
            <p>
              {debouncedSearch
                ? tr("no_search_results", "No projects match your search.")
                : filter === "all" ? tr("no_projects") : tr("no_filtered_projects", "No projects with this status.")}
            </p>
            {hasNoProjectsAtAll && config.addProjectPath && (
              <Button icon="plus-math" component={Link} to={config.addProjectPath} variant="contained" size="wide">
                {tr("create_first_project", "Create Your First Project")}
              </Button>
            )}
          </div>
        ) : (
          <ul className="home-dashboard__project-list">
            {recentProjects.map((project) => {
              const progress = project.progress || { completionPercent: 0, completedTasks: 0, totalTasks: 0 };
              const isCompleted = project.status === "Completed";
              return (
                <li key={project._id}>
                  <button
                    type="button"
                    className="home-dashboard__project"
                    onClick={() => navigate(config.projectPath(project._id))}
                  >
                    <span className="home-dashboard__project-icon"><BusinessRoundedIcon aria-hidden="true" /></span>
                    <span className="home-dashboard__project-body">
                      <span className="home-dashboard__project-top">
                        <span className="home-dashboard__project-heading">
                          <span className="home-dashboard__project-title">{project.title}</span>
                          {project.description && <span className="home-dashboard__project-description">{project.description}</span>}
                        </span>
                        <span className="home-dashboard__project-status">
                          <StatusChips status={isCompleted ? "completed" : "ongoing"} label={project.status || filterLabels.ongoing} />
                        </span>
                      </span>
                      <span
                        className={`home-dashboard__progress${isCompleted ? " home-dashboard__progress--completed" : ""}`}
                        role="progressbar"
                        aria-label={tr("progress_label", "Task progress")}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress.completionPercent}
                      >
                        <span style={{ width: `${progress.completionPercent}%` }} />
                      </span>
                      <span className="home-dashboard__project-meta">
                        {progress.completionPercent}% {tr("completed_suffix", "Completed")} • {progress.completedTasks}/{progress.totalTasks} {tr("tasks", "Tasks")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {config.addProjectPath && (
        <Button
          icon="plus-math"
          component={Link}
          to={config.addProjectPath}
          variant="contained"
          className="home-dashboard__fab"
        >
          {tr("add_project", "Add Project")}
        </Button>
      )}
    </div>
  );
}
