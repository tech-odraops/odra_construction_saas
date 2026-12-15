import React, { useEffect, useState } from "react";
import Footer from "../../Components/Footer";
import { useNavigate } from "react-router-dom";
import axiosInstance from "../../utils/axiosInstance";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import { useRef } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import { popupToast as toast } from "../../utils/popupToast.js";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import { useTranslation } from "react-i18next";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import Button from "../../Components/atoms/Button/Button";
import { Icon } from "../../Components/atoms/Icon/Icon";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import { createAuthenticatedSocket } from "../../utils/socket";
import { useSelector } from "react-redux";
import { selectIsLogin } from "../../redux/slices/authSlice";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";

function ProjectBuildingIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 21V3.5c0-.55.45-1 1-1h9c.55 0 1 .45 1 1V21M15 9h4c.55 0 1 .45 1 1v11M2.5 21h19" />
      <path d="M7 6h1M11 6h1M7 9h1M11 9h1M7 12h1M11 12h1M7 15h1M11 15h1M17 12h1M17 15h1M17 18h1" />
      <path d="M9.5 21v-3h2v3" />
    </svg>
  );
}

export default function MyProjects() {
  const [projects, setProjects] = useState([]);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState(null);
  const socketRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const isLogin = useSelector(selectIsLogin);
  const { t } = useTranslation();

  if (!isLogin) return;
  useEffect(() => {
    const fetchData = async () => {
      try {
        const res = await axiosInstance.get("/projects/my-projects");
        setProjects(res.data.projects); // Fix: Use res instead of fetchData
        setLoading(false);
      } catch (e) {
        setError("Error fetching projects.");
        console.log(e);
      } finally {
        setLoading(false);
      }
    };
    fetchData();

    // socket connection
    socketRef.current = createAuthenticatedSocket();

    if (!socketRef.current) return;

    const handleProjectAssigned = (data) => {
      setProjects((prev) => [...prev, data.newProject]);
      toast.info(
        `New project assigned: ${data.newProject.title} by Founder`,
        {
          onClick: () => {
            if (data.newProject?._id) {
              navigate(`/site-engineer/projects/${data.newProject._id}`);
            }
          },
        },
      );
    };

    const handleProjectDeleted = (data) => {
      setProjects((prev) => prev.filter((pro) => pro._id !== data.project_id));

      toast.info(`Founder deleted the project ${data.project_name}`);
    };

    const handleProjectTitleUpdated = (data) => {
      setProjects((prev) =>
        prev.map((project) =>
          project._id === data.projectId
            ? { ...project, title: data.title }
            : project,
        ),
      );

      toast.info("Title Updated");
    };
    socketRef.current.on("project:assigned", handleProjectAssigned);
    socketRef.current.on("project:deleted", handleProjectDeleted);
    socketRef.current.on("project:titleUpdated", handleProjectTitleUpdated);

    return () => {
      if (socketRef.current) {
        socketRef.current.off("project:assigned", handleProjectAssigned);
        socketRef.current.off("project:deleted", handleProjectDeleted);
        socketRef.current.off("project:titleUpdated", handleProjectTitleUpdated);
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, []);

  const formattedDate = (project) => {
    const date = project.createdAt || project.created_at || project.createdOn;
    if (!date) return "";
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime())
      ? ""
      : `Created on ${parsed.toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })}`;
  };

  return (
    <div className="projects-page">
      <main className="projects-main">
        <header className="projects-header">
          <div>
            <Typography component="h1" className="projects-title">
              {t("project.my_projects")}
            </Typography>
            <Typography component="p" className="projects-subtitle">
              {t("project.track_projects")}
            </Typography>
          </div>
        </header>

        <Tabs
          className="projects-tabs"
          value={tab}
          onChange={(_event, newValue) => setTab(newValue)}
          aria-label="Project status filters"
        >
          <Tab label={t("project.all_projects")} />
          <Tab label={t("project.ongoing")} />
          <Tab label={t("project.completed")} />
        </Tabs>

        {error && (
          <Typography color="error" sx={{ mb: 3 }}>
            {error}
          </Typography>
        )}

        {loading ? (
          <Box className="projects-loading"><CircularProgress sx={{ color: "#F97316" }} /></Box>
        ) : projects.filter((project) => {
          if (tab === 1) return project.status === "Ongoing";
          if (tab === 2) return project.status === "Completed";
          return true;
        }).length ? (
          <section className="projects-grid">
            {projects
              .filter((project) => {
                if (tab === 1) return project.status === "Ongoing";
                if (tab === 2) return project.status === "Completed";
                return true;
              })
              .map((project) => (
                <article
                  className="project-card"
                  key={project._id}
                  onClick={() =>
                    navigate(`/site-engineer/projects/${project._id}`)
                  }
                >
                  <div className="project-card-icon">
                    <ProjectBuildingIcon />
                  </div>
                  <div className="project-card-copy">
                    <Typography
                      component="h2"
                      title={project.title || t("project.untitled_project")}
                    >
                      {project.title || t("project.untitled_project")}
                    </Typography>
                    <span className="project-card-date">
                      {formattedDate(project)}
                    </span>
                    <StatusChips
                      label={project.status || t("project.ongoing")}
                      status={project.status || "ongoing"}
                    />
                  </div>
                  <div
                    className="project-card-actions"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Tooltip title={t("project.open_project")}>
                      <Button
                        iconOnly
                        border={false}
                        style={{
                          width: 48,
                          height: 48,
                          border: "none",
                          borderRadius: 10,
                          color: "#536170",
                          backgroundColor: "#fff",
                        }}
                        aria-label="Open project"
                        onClick={() =>
                          navigate(`/site-engineer/projects/${project._id}`)
                        }
                      >
                        <Icon variant="pencil" size="button" gradient={null} />
                      </Button>
                    </Tooltip>
                  </div>
                </article>
              ))}
          </section>
        ) : (
          <Typography className="projects-empty" sx={{ mt: 2 }}>
            {t("project.no_assigned_projects")}
          </Typography>
        )}
      </main>

    </div>
  );
}
